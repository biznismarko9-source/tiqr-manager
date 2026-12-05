// Run with `npm test` (Node 22.18+ runs TypeScript directly).
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDateNumeric, formatDateTimeNumeric } from "./format.ts";

test("a saved-at timestamp reads as the local day and time, 24-hour", () => {
  // Built from local time, so the test holds in any time zone.
  const morning = new Date(2026, 10, 20, 9, 5).toISOString();
  assert.equal(formatDateTimeNumeric(morning), "20.11.2026 09:05");
  const evening = new Date(2026, 0, 3, 23, 59).toISOString();
  assert.equal(formatDateTimeNumeric(evening), "03.01.2026 23:59");
});

test("just after midnight is still that day, not the UTC day before", () => {
  const justAfter = new Date(2026, 11, 1, 0, 30).toISOString();
  assert.equal(formatDateNumeric(justAfter), "01.12.2026");
  assert.equal(formatDateTimeNumeric(justAfter), "01.12.2026 00:30");
});

test("a date without a time, nothing, or junk", () => {
  assert.equal(formatDateTimeNumeric("2027-04-29"), "29.04.2027");
  assert.equal(formatDateTimeNumeric(null), "-");
  assert.equal(formatDateTimeNumeric(""), "-");
  assert.equal(formatDateTimeNumeric("not a date"), "not a date");
});
