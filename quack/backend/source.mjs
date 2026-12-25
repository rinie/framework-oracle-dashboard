import {openDatabase, quote} from "./duckdb.mjs";
import {checkDay} from "./days.mjs";

// A source reads orders per day and order type:
//
//   today()        the source's own date, as YYYY-MM-DD
//   select(from)   a DuckDB query with the columns day, order_type, lines, and
//                  orders, from the given day up to now
//   db             the DuckDB database to run it in
//
// This database is separate from the Quack servers, so that those never hold
// the Oracle password or a connection to Oracle.

export async function createSource(env = process.env) {
  const kind = env.SOURCE ?? "demo";
  if (kind === "oracle") return createOracleSource(env);
  if (kind === "demo") return createDemoSource(env);
  throw new Error(`unknown SOURCE: ${kind}`);
}

// Runs in Oracle, and only reads. An order with lines created on two days
// counts in both, so orders per day can't be added up to orders per month.
export function oracleOrdersSql(from) {
  return `SELECT TRUNC(dtcreate) AS day,
  CAST(ordertype AS VARCHAR2(100)) AS order_type,
  CAST(COUNT(*) AS NUMBER(18)) AS lines,
  CAST(COUNT(DISTINCT conumber) AS NUMBER(18)) AS orders
FROM cohist
WHERE dtcreate >= DATE '${checkDay(from)}' AND ordershippedmoment IS NOT NULL
GROUP BY TRUNC(dtcreate), ordertype`;
}

// DuckDB's errors quote the query, which has the password in it. Only keep the
// message itself.
export function hidePassword(db, connection) {
  const hide = (method) => async (sql) => {
    try {
      return await method(sql);
    } catch (error) {
      throw new Error(error.message.split("\n\nLINE ")[0].replaceAll(connection, "(connection)"));
    }
  };
  return {...db, run: hide(db.run), rows: hide(db.rows)};
}

async function createOracleSource({ORACLE_CONNECTION, ORACLE_EXTENSION}) {
  if (!ORACLE_CONNECTION) throw new Error("missing ORACLE_CONNECTION");
  if (!ORACLE_EXTENSION) throw new Error("missing ORACLE_EXTENSION");
  const db = hidePassword(await openDatabase({allow_unsigned_extensions: "true"}), ORACLE_CONNECTION);
  await db.run(`LOAD ${quote(ORACLE_EXTENSION)}`);
  const oracle = (sql) => `oracle_query(${quote(ORACLE_CONNECTION)}, ${quote(sql)})`;
  return {
    db,
    today: async () => {
      const [{today}] = await db.rows(`SELECT CAST(today AS DATE) AS today FROM ${oracle("SELECT TRUNC(SYSDATE) AS today FROM dual")}`);
      return today;
    },
    select: (from) => `SELECT CAST(day AS DATE) AS day, CAST(order_type AS VARCHAR) AS order_type, CAST(lines AS INTEGER) AS lines, CAST(orders AS INTEGER) AS orders
      FROM ${oracle(oracleOrdersSql(from))}`
  };
}

// Made-up orders that are the same on every run. Today fills up as the day goes on.
async function createDemoSource({DEMO_TODAY, DEMO_TIME}) {
  const db = await openDatabase();
  const today = async () => DEMO_TODAY ?? (await db.rows("SELECT CAST(localtimestamp AS DATE) AS today"))[0].today;
  const time = DEMO_TIME ? `CAST(${quote(DEMO_TIME)} AS TIME)` : "CAST(localtimestamp AS TIME)";
  await db.run(`CREATE MACRO demo_orders(p_from, p_today) AS TABLE
    SELECT CAST(created AS DATE) AS day, order_type, CAST(count(*) AS INTEGER) AS lines, CAST(count(DISTINCT order_no) AS INTEGER) AS orders
    FROM (
      SELECT d + to_seconds(i * 86400 // 300) AS created, i // 3 AS order_no,
        ['WEB', 'WEB', 'STORE', 'PHONE'][1 + CAST(hash(d, i // 3) % 4 AS INTEGER)] AS order_type
      FROM range(CAST(p_from AS TIMESTAMP), CAST(p_today AS TIMESTAMP) + INTERVAL 1 DAY, INTERVAL 1 DAY) days(d),
        range(300) lines(i)
      WHERE hash(d, i) % 100 < CASE WHEN dayofweek(d) IN (0, 6) THEN 40 ELSE 80 END
    )
    WHERE created <= CAST(p_today AS DATE) + ${time}
    GROUP BY ALL`);
  let known = await today();
  return {
    db,
    today: async () => (known = await today()),
    select: (from) => `SELECT * FROM demo_orders(DATE '${checkDay(from)}', DATE '${known}')`
  };
}
