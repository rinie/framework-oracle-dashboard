import {readFile} from "node:fs/promises";
import {addDays} from "./days.mjs";
import {openDatabase, quote} from "./duckdb.mjs";
import {closedThrough} from "./refresh.mjs";

const read = (name) => readFile(new URL(name, import.meta.url), "utf8");

async function serve(db, {address, token}) {
  await db.run("INSTALL quack; LOAD quack");
  await db.run(await read("hook.sql")); // before the server starts
  await db.rows(`CALL quack_serve(${quote(address)}, token = ${quote(token)})`);
}

/** Serves the Parquet history. There has to be a history already. */
export async function servePast({history, ...options}) {
  const db = await openDatabase();
  const directory = history.replaceAll("\\", "/");
  await db.run((await read("queries/past.sql")).replaceAll("{{history}}", directory.replaceAll("'", "''")));
  await serve(db, options);
  // From here on, this database can only read the history.
  await db.run(`SET allowed_directories = [${quote(`${directory}/`)}]`);
  await db.run("SET enable_external_access = false");
  await db.run("SET lock_configuration = true");
  return db;
}

/** Serves the days after the history. Call refresh to update them. */
export async function serveLive({history, source, maxDays = 7, ...options}) {
  const db = await openDatabase();
  await db.run("CREATE TABLE live_orders (day DATE, order_type VARCHAR, lines INTEGER, orders INTEGER)");
  await db.run("CREATE TABLE live_state (today DATE, from_day DATE, refreshed_at VARCHAR, ok BOOLEAN)");
  await db.run("INSERT INTO live_state VALUES (NULL, NULL, NULL, false)");
  await db.run(await read("queries/live.sql"));
  await serve(db, options);
  await db.run("SET enable_external_access = false");
  await db.run("SET lock_configuration = true");
  return {
    ...db,
    async refresh() {
      try {
        const today = await source.today();
        // Start at the last complete day, not after it, for pages that still
        // use the previous one. Never go back further than maxDays.
        const closed = await closedThrough(history);
        const limit = addDays(today, -maxDays);
        const from = closed && closed > limit ? closed : limit;
        const rows = await source.db.rows(source.select(from));
        const values = rows.map((d) => `(${quote(d.day)}, ${d.order_type === null ? "NULL" : quote(d.order_type)}, ${Number(d.lines)}, ${Number(d.orders)})`);
        await db.run(`BEGIN;
          DELETE FROM live_orders;
          ${values.length ? `INSERT INTO live_orders VALUES ${values.join(", ")};` : ""}
          UPDATE live_state SET today = ${quote(today)}, from_day = ${quote(from)}, refreshed_at = ${quote(new Date().toISOString())}, ok = true;
          COMMIT`);
        return {today, from, rows: rows.length};
      } catch (error) {
        await db.run("UPDATE live_state SET ok = false"); // keep the last known data
        throw error;
      }
    }
  };
}
