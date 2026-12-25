/**
 * Loads a value now and after every interval, and yields {value, error} when
 * something changed. After an error it keeps the last value. With an initial
 * value, it yields that first. With quiet, errors are only reported as long as
 * there is no value, so that what depends on the value isn't loaded again.
 */
export async function* poll(load, interval, {initial, quiet = false} = {}) {
  let current = {value: initial, error: null};
  let previous;
  if (initial !== undefined) yield current;
  while (true) {
    try {
      current = {value: await load(), error: null};
    } catch (error) {
      if (!quiet || current.value === undefined) current = {value: current.value, error};
    }
    const next = JSON.stringify([current.value, current.error?.message]);
    if (next !== previous) yield current;
    previous = next;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
