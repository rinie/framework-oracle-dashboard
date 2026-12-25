import assert from "node:assert/strict";
import {test} from "node:test";
import {addMonths, months} from "../backend/days.mjs";
import {addDays, combine, hasGap, splitPeriod} from "../src/components/split.js";

const closed = "2026-12-24";

test("a period up to now is split after the last complete day", () => {
  assert.deepEqual(splitPeriod({from: "2026-12-01"}, closed), {
    past: {from: "2026-12-01", to: closed},
    live: {after: closed, to: null}
  });
});

test("a period in the past has no live part", () => {
  assert.deepEqual(splitPeriod({from: "2026-11-01", to: "2026-11-30"}, closed), {
    past: {from: "2026-11-01", to: "2026-11-30"},
    live: null
  });
  assert.equal(splitPeriod({from: "2026-11-01", to: closed}, closed).live, null);
});

test("a period after the last complete day has no past part", () => {
  assert.deepEqual(splitPeriod({from: "2026-12-25"}, closed), {past: null, live: {after: "2026-12-24", to: null}});
  assert.deepEqual(splitPeriod({from: "2026-12-26", to: "2026-12-26"}, closed), {past: null, live: {after: "2026-12-25", to: "2026-12-26"}});
});

test("each day comes from one part", () => {
  const past = [{day: "2026-12-23"}, {day: "2026-12-24"}, {day: "2026-12-25"}];
  const live = [{day: "2026-12-24"}, {day: "2026-12-25"}, {day: "2026-12-26"}];
  assert.deepEqual(combine(past, live, closed).map((d) => d.day), ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
  assert.deepEqual(combine(past, live, closed, "2026-12-25").map((d) => d.day), ["2026-12-23", "2026-12-24", "2026-12-25"]);
});

test("a gap between the parts is noticed", () => {
  assert.equal(hasGap(closed, "2026-12-24"), false);
  assert.equal(hasGap(closed, "2026-12-25"), false);
  assert.equal(hasGap(closed, "2026-12-26"), true);
});

test("days and months cross year ends", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addMonths("2026-01", -2), "2025-11");
  assert.deepEqual(months("2026-11", "2027-01"), ["2026-11", "2026-12", "2027-01"]);
});
