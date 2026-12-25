import {existsSync} from "node:fs";
import {mkdir, readFile, rename, writeFile} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {addDays, addMonths, monthOf, months} from "./days.mjs";
import {quote} from "./duckdb.mjs";
import {createSource} from "./source.mjs";

/** The last complete day in the history, or null when there is no history yet. */
export async function closedThrough(history) {
  const file = path.join(history, "status.json");
  return existsSync(file) ? JSON.parse(await readFile(file, "utf8")).closed_through : null;
}

/**
 * Writes the complete days, so not today, to one Parquet file per month. The
 * first time, and with full, that is the whole history; after that the most
 * recent months, because an order may ship, and start to count, days after it
 * was created. After an outage it goes back to the last complete day.
 */
export async function refreshHistory(source, {history, full = false, historyMonths = 36, refreshMonths = 2}) {
  const closed = addDays(await source.today(), -1);
  const previous = await closedThrough(history);
  let first = addMonths(monthOf(closed), 1 - historyMonths);
  if (previous && !full) {
    first = addMonths(monthOf(closed), 1 - refreshMonths);
    if (monthOf(previous) < first) first = monthOf(previous);
  }
  await mkdir(history, {recursive: true});
  await source.db.run(`CREATE OR REPLACE TEMP TABLE refreshed AS ${source.select(`${first}-01`)}`);
  for (const month of months(first, monthOf(closed))) {
    const directory = path.join(history, `ym=${month}`);
    const file = path.join(directory, "data.parquet");
    await mkdir(directory, {recursive: true});
    await source.db.run(`COPY (
      SELECT day, order_type, lines, orders FROM refreshed
      WHERE strftime(day, '%Y-%m') = '${month}' AND day <= DATE '${closed}'
      ORDER BY ALL
    ) TO ${quote(`${file}.new`)} (FORMAT parquet, COMPRESSION zstd)`);
    await replaceFile(`${file}.new`, file);
  }
  await source.db.run("DROP TABLE refreshed");
  // Last, so that pages only use days that are completely written.
  const status = path.join(history, "status.json");
  await writeFile(`${status}.new`, JSON.stringify({closed_through: closed, refreshed_at: new Date().toISOString()}));
  await replaceFile(`${status}.new`, status);
  return {closed, first};
}

// Windows refuses to replace a file while a query is reading it.
async function replaceFile(from, to) {
  for (let attempt = 1; ; ++attempt) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (attempt === 20 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

export function readOptions(env = process.env) {
  return {
    history: path.resolve(env.HISTORY ?? "history"),
    historyMonths: Number(env.HISTORY_MONTHS || 36),
    refreshMonths: Number(env.REFRESH_MONTHS || 2)
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = await createSource();
  const {closed, first} = await refreshHistory(source, {...readOptions(), full: process.argv.includes("--full")});
  console.log(`history refreshed from ${first} through ${closed}`);
  source.db.close();
}
