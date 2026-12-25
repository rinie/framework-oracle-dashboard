import {DuckDBClient} from "npm:@observablehq/duckdb";
import {servers} from "./config.js";

const quote = (value) => `'${value.replaceAll("'", "''")}'`;

// Returns a function that runs a named query on a Quack server. Each server gets
// its own DuckDB, so that a slow one doesn't hold up the other.
function quackServer({address, token}) {
  let client;
  return async (name, params = {}) => {
    const db = await (client ??= DuckDBClient.of());
    const request = `${name} ${JSON.stringify(params)}`;
    const table = await db.query(`FROM quack_query(${quote(address)}, ${quote(request)}, token = ${quote(token)})`);
    return Array.from(table, (row) => ({...row}));
  };
}

const past = quackServer(servers.past);
const live = quackServer(servers.live);

// The pages only use the functions below, so the past can later also be read in
// another way, such as from Parquet files in the browser.

export async function historyStatus() {
  const [{closed_through, refreshed_at}] = await past("history_status");
  return {closedThrough: closed_through, refreshedAt: refreshed_at};
}

export function pastOrders({from, to}) {
  return past("orders_by_day", {p_from: from, p_to: to});
}

export async function liveOrders({after}) {
  const [status] = await live("live_status");
  return {
    rows: await live("orders_since", {p_after: after}),
    from: status.from_day,
    refreshedAt: status.refreshed_at,
    ok: status.ok
  };
}
