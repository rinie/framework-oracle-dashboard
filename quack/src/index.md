---
toc: false
---

# Orders

```js
import {combine, addDays, hasGap, splitPeriod} from "./components/split.js";
import {poll} from "./components/poll.js";
import {historyStatus, liveOrders, pastOrders} from "./components/quack.js";
```

```js
const history = poll(historyStatus, 60_000, {quiet: true});
```

```js
if (!history.value) throw new Error(`The history isn’t available. Is the backend running? (${history.error.message})`);
const {closedThrough} = history.value;
```

```js
const month = closedThrough.slice(0, 7);
const period = view(
  Inputs.select(
    new Map([
      ["Last 30 days", {from: addDays(closedThrough, -29)}],
      ["Last 90 days", {from: addDays(closedThrough, -89)}],
      ["Last 365 days", {from: addDays(closedThrough, -364)}],
      ["Previous month", {from: `${addDays(`${month}-01`, -1).slice(0, 7)}-01`, to: addDays(`${month}-01`, -1)}]
    ]),
    {label: "Period"}
  )
);
```

```js
const parts = splitPeriod(period, closedThrough);
```

```js
// Complete days: read once, and again when the history was refreshed.
const past = history.value.refreshedAt && parts.past ? await pastOrders(parts.past) : [];
```

```js
// Later days: read every minute, unless the period is entirely in the past.
const live = parts.live
  ? poll(() => liveOrders(parts.live), 60_000, {initial: null})
  : {value: null, error: null};
```

```js
const orders = combine(past, live.value?.rows ?? [], closedThrough, parts.live?.to).map((d) => ({...d, date: new Date(d.day)}));
```

```js
const time = (date) => new Date(date).toLocaleTimeString([], {timeStyle: "short"});
const problem = !parts.live
  ? null
  : live.error
  ? "The live data isn’t available, so the latest days are missing or out of date."
  : live.value && !live.value.ok
  ? "The live data couldn’t be refreshed, so it may be out of date."
  : live.value && hasGap(closedThrough, live.value.from)
  ? `The history is behind: days between ${closedThrough} and ${live.value.from} are missing.`
  : null;
```

<div class="small muted" id="status">
  Complete days through ${closedThrough}. ${!parts.live ? "This period has no live data." : live.value?.refreshedAt ? `Live data from ${time(live.value.refreshedAt)}.` : live.error ? "" : "Loading live data…"}
</div>

${problem ? html`<div class="warning">${problem}</div>` : ""}

<div class="grid grid-cols-2">
  <div class="card">
    <h2>Order lines in this period</h2>
    <span class="big" id="lines">${d3.sum(orders, (d) => d.lines).toLocaleString("en-US")}</span>
  </div>
  <div class="card">
    <h2>Order lines since ${closedThrough}</h2>
    <span class="big" id="live-lines">${parts.live && live.value ? d3.sum(orders.filter((d) => d.day > closedThrough), (d) => d.lines).toLocaleString("en-US") : "–"}</span>
  </div>
</div>

<div class="card">${resize((width) => Plot.plot({
  title: "Order lines per day",
  width,
  height: 320,
  x: {label: null},
  y: {label: "Order lines", grid: true},
  color: {legend: true},
  marks: [
    Plot.rectY(orders, {x: "date", interval: "day", y: "lines", fill: "order_type", fillOpacity: (d) => (d.day > closedThrough ? 0.5 : 1), tip: true}),
    Plot.ruleY([0])
  ]
}))}</div>

<div class="card" style="padding: 0;">

```js
Inputs.table(orders, {
  columns: ["day", "order_type", "lines", "orders"],
  header: {day: "Day", order_type: "Type", lines: "Order lines", orders: "Orders that day"},
  sort: "day",
  reverse: true
})
```

</div>
