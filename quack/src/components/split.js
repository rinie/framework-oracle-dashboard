// Splits a period into complete days, which come from the history, and later
// days, which are live. Days are "YYYY-MM-DD" strings. The backend decides which
// day is the last complete one; the visitor's clock and time zone play no part.

export function addDays(day, n) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** Without to, the period runs up to now. A part that isn't needed is null. */
export function splitPeriod({from, to = null}, closedThrough) {
  const pastTo = to !== null && to < closedThrough ? to : closedThrough;
  return {
    past: from <= closedThrough ? {from, to: pastTo} : null,
    live: to === null || to > closedThrough ? {after: from > closedThrough ? addDays(from, -1) : closedThrough, to} : null
  };
}

/** The rows of both parts. Each day comes from one part only. */
export function combine(past, live, closedThrough, to = null) {
  return [
    ...past.filter((d) => d.day <= closedThrough),
    ...live.filter((d) => d.day > closedThrough && (to === null || d.day <= to))
  ];
}

/** Whether days are missing between the history and the live data. */
export function hasGap(closedThrough, liveFrom) {
  return liveFrom > addDays(closedThrough, 1);
}
