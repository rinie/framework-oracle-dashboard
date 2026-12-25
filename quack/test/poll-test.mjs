import assert from "node:assert/strict";
import {test} from "node:test";
import {poll} from "../src/components/poll.js";

// Loads each of the results in turn, and returns what poll yields.
async function yields(results, count, options) {
  let i = 0;
  const load = async () => {
    const result = results[Math.min(i++, results.length - 1)];
    if (result instanceof Error) throw result;
    return result;
  };
  const values = [];
  for await (const {value, error} of poll(load, 1, options)) {
    values.push(error ? [value, error.message] : [value]);
    if (values.length === count) break;
  }
  return values;
}

const down = new Error("down");

test("poll yields changes only", async () => {
  assert.deepEqual(await yields([1, 1, 2, 2, 3], 3), [[1], [2], [3]]);
});

test("poll yields the initial value first", async () => {
  assert.deepEqual(await yields([1], 2, {initial: null}), [[null], [1]]);
});

test("poll keeps the last value after an error", async () => {
  assert.deepEqual(await yields([1, down, down, 1], 3), [[1], [1, "down"], [1]]);
});

test("quiet poll only reports errors as long as there is no value", async () => {
  assert.deepEqual(await yields([down, 1, down, down, 2], 3, {quiet: true}), [[undefined, "down"], [1], [2]]);
});
