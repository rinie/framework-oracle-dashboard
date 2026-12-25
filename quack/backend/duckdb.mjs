import {DuckDBInstance} from "@duckdb/node-api";

/** Opens an in-memory DuckDB database. */
export async function openDatabase(options) {
  const instance = await DuckDBInstance.create(":memory:", options);
  const connection = await instance.connect();
  return {
    instance, // keep this referenced: DuckDB stops, with its Quack server, when it's garbage collected
    run: async (sql) => void (await connection.run(sql)),
    rows: async (sql) => (await connection.runAndReadAll(sql)).getRowObjectsJson(),
    close: () => {
      connection.closeSync();
      instance.closeSync();
    }
  };
}

export function quote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}
