import assert from "node:assert/strict";
import {mkdtemp, readdir, stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";
import {openDatabase, quote} from "../backend/duckdb.mjs";
import {closedThrough, refreshHistory} from "../backend/refresh.mjs";
import {serveLive, servePast} from "../backend/server.mjs";
import {createSource, hidePassword, oracleOrdersSql} from "../backend/source.mjs";
import {combine, splitPeriod} from "../src/components/split.js";

const addresses = {past: "quack:localhost:19494", live: "quack:localhost:19495"};
const token = "test";
const env = {SOURCE: "demo", DEMO_TODAY: "2026-12-10", DEMO_TIME: "12:00:00"};
const options = {historyMonths: 6, refreshMonths: 2};
let history, source, past, live, client;

const request = (server, text) => client.rows(`FROM quack_query(${quote(addresses[server])}, ${quote(text)}, token = ${quote(token)})`);
const query = (server, name, params = {}) => request(server, `${name} ${JSON.stringify(params)}`);
const lines = (rows) => rows.reduce((sum, d) => sum + d.lines, 0);

// What a page does.
async function orders(period) {
  const [{closed_through}] = await query("past", "history_status");
  const parts = splitPeriod(period, closed_through);
  return combine(
    parts.past ? await query("past", "orders_by_day", {p_from: parts.past.from, p_to: parts.past.to}) : [],
    parts.live ? await query("live", "orders_since", {p_after: parts.live.after}) : [],
    closed_through,
    parts.live?.to
  );
}

async function onDay(today, time = "12:00:00") {
  const next = await createSource({...env, DEMO_TODAY: today, DEMO_TIME: time});
  Object.assign(source, next);
}

before(async () => {
  history = path.join(await mkdtemp(path.join(tmpdir(), "quack-dashboard-")), "it's history");
  source = await createSource(env);
  await refreshHistory(source, {history, ...options});
  past = await servePast({address: addresses.past, token, history});
  live = await serveLive({address: addresses.live, token, history, source});
  await live.refresh();
  client = await openDatabase();
  await client.run("INSTALL quack; LOAD quack");
});

after(() => {
  for (const db of [client, past, live, source.db]) db.close();
});

test("the first refresh writes complete days only", async () => {
  assert.equal(await closedThrough(history), "2026-12-09");
  assert.deepEqual((await readdir(history)).filter((d) => d.startsWith("ym=")), ["ym=2026-07", "ym=2026-08", "ym=2026-09", "ym=2026-10", "ym=2026-11", "ym=2026-12"]);
  const rows = await query("past", "orders_by_day", {p_from: "2026-12-01", p_to: "2026-12-31"});
  assert.equal(rows[0].day, "2026-12-01");
  assert.equal(rows.at(-1).day, "2026-12-09");
});

test("past and live together equal the source", async () => {
  const expected = await source.db.rows(source.select("2026-11-15"));
  const actual = await orders({from: "2026-11-15"});
  assert.equal(lines(actual), lines(expected));
  assert.equal(actual.length, expected.length);
  assert.equal(new Set(actual.map((d) => d.day)).size, 26);
});

test("queries can filter on the order type, also with quotes", async () => {
  const web = await query("past", "orders_by_day", {p_from: "2026-12-01", p_to: "2026-12-09", p_type: "WEB"});
  assert.deepEqual([...new Set(web.map((d) => d.order_type))], ["WEB"]);
  assert.equal((await query("past", "orders_by_day", {p_from: "2026-12-01", p_to: "2026-12-09", p_type: null})).length, 27);
  assert.deepEqual(await query("live", "orders_since", {p_after: "2026-12-09", p_type: "x' OR 1=1 --"}), []);
  assert.deepEqual(await query("live", "orders_since", {p_after: "2026-12-09", p_type: "x'); CALL quack_stop('quack:localhost:19495'); --"}), []);
});

test("only the needed months are read", async () => {
  const plan = JSON.stringify(await past.rows("EXPLAIN ANALYZE FROM orders_by_day('2026-11-20', '2026-12-09')"));
  assert.match(plan, /Files Read: 2\b/);
});

const refused = [
  "FROM live_orders",
  "SELECT 1",
  "orders_by_day",
  "orders_by_day []",
  "orders_by_day {bad",
  'orders_by_day {"p_from": "2026-12-01", "p_to := 1) --": "x"}',
  '_history {"p_from": "2026-12-01", "p_to": "2026-12-09"}',
  "named_queries {}",
  "duckdb_secrets {}",
  "FROM read_text('package.json')",
  "CALL quack_stop('quack:localhost:19494')",
  "SET GLOBAL quack_authorization_function = 'quack_nop_authorization'",
  "INSERT INTO named_queries VALUES ('x', [])",
  "history_status {}; DROP TABLE named_queries"
];

for (const server of ["past", "live"]) {
  test(`the ${server} server refuses everything but named queries`, async () => {
    for (const text of refused) await assert.rejects(request(server, text), /Authorization failed/, text);
    await assert.rejects(client.run(`ATTACH ${quote(addresses[server])} AS a (TOKEN ${quote(token)})`), /Authorization failed/);
    await assert.rejects(client.rows(`FROM quack_query(${quote(addresses[server])}, 'history_status {}', token = 'wrong')`), /Authentication failed/);
  });
}

test("the past server can't read other files or change its settings", async () => {
  await assert.rejects(past.rows("FROM read_text('package.json')"), /disabled|permission/i);
  await assert.rejects(past.run("SET enable_external_access = true"), /./);
  await assert.rejects(past.run("SET GLOBAL quack_authorization_function = 'quack_nop_authorization'"), /locked/);
  await assert.rejects(live.rows("FROM read_text('package.json')"), /disabled|permission/i);
});

test("a new day before the nightly refresh stays complete", async () => {
  await onDay("2026-12-11");
  await live.refresh();
  const rows = await orders({from: "2026-12-08"});
  assert.deepEqual([...new Set(rows.map((d) => d.day))], ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
  assert.equal(lines(rows), lines(await source.db.rows(source.select("2026-12-08"))));
});

test("the nightly refresh moves the split and only rewrites recent months", async () => {
  const time = async (month) => (await stat(path.join(history, `ym=${month}`, "data.parquet"))).mtimeMs;
  const [september, november] = [await time("2026-09"), await time("2026-11")];
  assert.deepEqual(await refreshHistory(source, {history, ...options}), {closed: "2026-12-10", first: "2026-11"});
  assert.equal(await time("2026-09"), september);
  assert.notEqual(await time("2026-11"), november);
  // Pages that still use the previous last complete day find it in the live data.
  await live.refresh();
  const stale = await query("live", "orders_since", {p_after: "2026-12-09"});
  assert.deepEqual([...new Set(stale.map((d) => d.day))], ["2026-12-10", "2026-12-11"]);
  assert.equal(lines(await orders({from: "2026-12-08"})), lines(await source.db.rows(source.select("2026-12-08"))));
});

test("the refresh works while pages read the history", async () => {
  let busy = true;
  const reading = (async () => {
    let n = 0;
    for (; busy; ++n) assert.equal((await query("past", "orders_by_day", {p_from: "2026-11-01", p_to: "2026-12-10"})).length, 120);
    return n;
  })();
  for (let i = 0; i < 5; ++i) await refreshHistory(source, {history, ...options});
  busy = false;
  assert.ok((await reading) > 0);
});

test("after an outage, the live data is limited and the refresh catches up", async () => {
  await onDay("2027-03-05");
  assert.equal((await live.refresh()).from, "2027-02-26");
  assert.equal((await refreshHistory(source, {history, ...options})).first, "2026-12");
  assert.equal((await live.refresh()).from, "2027-03-04");
  assert.equal(lines(await orders({from: "2026-12-01"})), lines(await source.db.rows(source.select("2026-12-01"))));
});

test("a failing source keeps the last known data", async () => {
  const rows = await query("live", "orders_since", {p_after: "2027-03-04"});
  const {select} = source;
  source.select = () => "SELECT error('source is down')";
  await assert.rejects(live.refresh(), /source is down/);
  assert.deepEqual(await query("live", "orders_since", {p_after: "2027-03-04"}), rows);
  assert.equal((await query("live", "live_status"))[0].ok, false);
  source.select = select;
  await live.refresh();
  assert.equal((await query("live", "live_status"))[0].ok, true);
});

test("the Oracle query only reads, and only accepts a day", () => {
  assert.match(oracleOrdersSql("2026-12-01"), /^SELECT .*DATE '2026-12-01'/s);
  assert.throws(() => oracleOrdersSql("2026-12-01' OR 1=1"), /not a day/);
});

test("errors don't show the Oracle password", async () => {
  const connection = "scott/tiger@localhost:1521/X";
  const db = hidePassword(client, connection);
  for (const sql of [`FROM no_such_function('${connection}')`, `SELECT error('can''t connect to ${connection}')`]) {
    for (const method of [db.rows, db.run]) {
      await assert.rejects(method(sql), (error) => error.message.length > 10 && !error.message.includes("tiger"));
    }
  }
});
