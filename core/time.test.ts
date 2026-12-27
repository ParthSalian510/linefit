import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTimeFormat, readTime } from "./time.ts";
import { Refused } from "./types.ts";

const now = new Date("2026-12-28T06:00:00Z");
const at = (text: string, format: string, offset = 0) => {
  const r = readTime(text, format, { offset, now });
  return r.ok ? new Date(r.seconds * 1000).toISOString().slice(0, 19) + "." + String(r.nanos).padStart(9, "0") : null;
};

test("web server time with a zone", () => {
  assert.equal(at("27/Dec/2026:10:01:20 +0530", "%d/%b/%Y:%H:%M:%S %z"), "2026-12-27T04:31:20.000000000");
});

test("fractions keep nine digits, then the zone is read", () => {
  assert.equal(at("2026-12-27T10:01:20.5Z", "%Y-%m-%dT%H:%M:%S.%L%z"), "2026-12-27T10:01:20.500000000");
  assert.equal(at("2026-12-27T10:01:20.123456+05:30", "%Y-%m-%dT%H:%M:%S.%L%z"), "2026-12-27T04:31:20.123456000");
  assert.equal(at("2026-12-27T10:01:20.1234567891Z", "%Y-%m-%dT%H:%M:%S.%L%z"), null);
});

test("no year means this year, in UTC", () => {
  assert.equal(at("Dec  7 10:01:20", "%b %d %H:%M:%S"), "2026-12-07T10:01:20.000000000");
});

test("Time_Offset only counts when the format has no zone", () => {
  assert.equal(at("2026-12-27 10:00:00", "%Y-%m-%d %H:%M:%S", 19800), "2026-12-27T04:30:00.000000000");
  assert.equal(at("2026-12-27 10:00:00 +0000", "%Y-%m-%d %H:%M:%S %z", 19800), "2026-12-27T10:00:00.000000000");
});

test("text after the time is ignored, missing text is not", () => {
  assert.equal(at("2026-12-27 10:00:00 extra", "%Y-%m-%d %H:%M:%S"), "2026-12-27T10:00:00.000000000");
  assert.equal(at("2026-12-27 10:00", "%Y-%m-%d %H:%M:%S"), null);
  assert.equal(at("yesterday", "%Y-%m-%d"), null);
});

test("seconds since 1970, twelve hour clocks and two digit years", () => {
  assert.equal(at("1766829680", "%s"), "2025-12-27T10:01:20.000000000");
  assert.equal(at("12/27/26 01:05:00 PM", "%D %I:%M:%S %p"), "2026-12-27T13:05:00.000000000");
});

test("day of the year, also past the end of a short year", () => {
  assert.equal(at("2026 45", "%Y %j"), "2026-02-14T00:00:00.000000000");
  assert.equal(at("2026 366", "%Y %j"), "2027-01-01T00:00:00.000000000");
});

test("%s needs digits", () => {
  assert.equal(at("soon", "%s"), null);
  assert.equal(at("99999999999999999999", "%s"), null);
});

test("refuses codes it does not know", () => {
  for (const format of ["%Q", "%Z", "%c", "%L %L", "%Y%"]) assert.throws(() => checkTimeFormat(format), Refused);
  checkTimeFormat("%Y-%m-%dT%H:%M:%S.%L%z");
});
