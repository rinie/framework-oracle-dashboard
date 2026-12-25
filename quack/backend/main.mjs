import {servers} from "../src/components/config.js";
import {addDays} from "./days.mjs";
import {closedThrough, readOptions, refreshHistory} from "./refresh.mjs";
import {serveLive, servePast} from "./server.mjs";
import {createSource} from "./source.mjs";

const RETRY_MS = 10 * 60 * 1000;
const options = readOptions();
const nightlyHour = Number(process.env.NIGHTLY_HOUR || 2);
const liveSeconds = Number(process.env.LIVE_SECONDS || 60);
const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

const source = await createSource();
log(`source: ${process.env.SOURCE ?? "demo"}`);

async function nightly() {
  const {closed, first} = await refreshHistory(source, options);
  log(`history refreshed from ${first} through ${closed}`);
}

if ((await closedThrough(options.history)) === null) await nightly();

const past = await servePast({...servers.past, history: options.history});
const live = await serveLive({...servers.live, history: options.history, source});
log(`past: ${servers.past.address}, live: ${servers.live.address}`);

let lastAttempt = 0;

async function tick() {
  try {
    const {today, from, rows} = await live.refresh();
    log(`live: ${rows} rows from ${from}`);
    const behind = (await closedThrough(options.history)) < addDays(today, -1);
    if (behind && new Date().getHours() >= nightlyHour && Date.now() - lastAttempt > RETRY_MS) {
      lastAttempt = Date.now();
      await nightly();
    }
  } catch (error) {
    log(`error: ${error.message}`); // pages keep the last known data; try again next time
  }
  timer = setTimeout(tick, liveSeconds * 1000);
}

let timer;
await tick();

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    clearTimeout(timer);
    past.close();
    live.close();
    source.db.close();
    process.exit(0);
  });
}
