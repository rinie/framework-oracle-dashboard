# Dashboard with a past and a live Quack server

An Observable Framework page that reads complete days from Hive-partitioned Parquet files and the latest day live, each from its own DuckDB server over [Quack](https://duckdb.org/docs/2.0/quack/overview). The page makes the split between the two.

```
Oracle ──(loader)──┬── nightly ──▶ history/ym=YYYY-MM/data.parquet ──▶ past server :9494 ──┐
                   └── every minute ──▶ small table in memory ───────▶ live server :9495 ──┴─▶ page (DuckDB-Wasm)
```

This folder stands on its own. It uses DuckDB 2.0.1; the rest of the repository uses DuckDB 1.5 and isn't changed.

## Try it with made-up data

You need Node.js 22.22.2 or later (22, 24, or 26) and Git, but not Oracle.

```sh
npm install
npm run framework
```

The second command builds and installs the [Framework fork](https://github.com/rinie/framework) that supports Quack, which takes a few minutes the first time. Run it again after each `npm install`.

Then start the backend and, in a second terminal, the page:

```sh
npm run backend
```

```sh
npm run dev
```

## Use it with Oracle

1. Put [Oracle Instant Client](https://www.oracle.com/database/technologies/instant-client.html) on the `PATH`.
2. Copy `.env.example` to `.env`. Set `SOURCE=oracle`, `ORACLE_CONNECTION`, and `ORACLE_EXTENSION`, the path of the [Oracle extension](https://github.com/rinie/duckdb-oracle) for DuckDB 2.0.1.
3. If you ran the demo before, delete the `history` folder, because it has made-up data.
4. Run `npm run backend`. The first start reads 36 months, so it may take a while.

The queries for Oracle are in [backend/source.mjs](backend/source.mjs). They only read. Oracle does the grouping, so only totals per day and order type leave the database.

**Not tested with a real Oracle database yet.** The tests use the made-up data.

## How the split works

- The nightly refresh records the last complete day in `history/status.json`. The page asks for it, reads the days up to and including it from the past server, and the days after it from the live server. The visitor's clock and time zone play no part.
- When the nightly refresh hasn't run yet, or failed, the live data simply covers more days, up to 7. After that, the page says that days are missing.
- The live server doesn't query Oracle for each visitor. It has a small table that the backend refreshes every minute, so more visitors don't mean more work for Oracle.
- The nightly refresh reads the last two months again, because orders only count once they have shipped. Change `REFRESH_MONTHS` if orders can take longer, or run `npm run refresh -- --full` to read everything again.
- Without the live server, the page still shows the history.

Order lines can be added up over days. Orders can't: an order with lines created on two days counts in both. That is why the page only shows orders per day.

## Named queries

Pages can't send SQL. They send the name of a query and its values:

```
orders_by_day {"p_from": "2026-12-01", "p_to": "2026-12-24"}
```

The queries are in [backend/queries/past.sql](backend/queries/past.sql) and [backend/queries/live.sql](backend/queries/live.sql), as table macros. To add one, add a macro; if its name starts with an underscore, only other macros can use it. [backend/hook.sql](backend/hook.sql) turns each request into a call of the macro with quoted values, and refuses everything else.

This also means that Framework's `{quack: "…"}` source for `DuckDBClient` doesn't work with these servers, because it attaches the whole database.

## Security

- Everyone who can open the page can read the token in [src/components/config.js](src/components/config.js), and can run every named query with any values. Put a login in front of the servers if the results are private.
- The servers only listen on this computer. For other computers, put them behind a [reverse proxy with HTTPS](https://duckdb.org/docs/2.0/quack/setup/reverse_proxy), and change the addresses in `config.js`. That file is also what the backend listens on, so the two will then need separate settings.
- The Oracle password is only in the loader. The Quack servers are separate databases without a connection to Oracle, and can't read files other than the history.

## Later: Parquet in the browser

The past could also be read by the page itself, from Parquet files on a web server, instead of over Quack. The page only uses `historyStatus` and `pastOrders` from [src/components/quack.js](src/components/quack.js) for the past, so that choice stays open.

## Tests

```sh
npm test
```
