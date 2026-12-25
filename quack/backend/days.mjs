// Days are "YYYY-MM-DD" strings and months are "YYYY-MM" strings, so that time
// zones play no part and they compare in order.

export function checkDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`not a day: ${day}`);
  return day;
}

export function addDays(day, n) {
  const date = new Date(`${checkDay(day)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

export function addMonths(month, n) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function monthOf(day) {
  return checkDay(day).slice(0, 7);
}

/** All months from the first through the last. */
export function months(first, last) {
  const result = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) result.push(month);
  return result;
}
