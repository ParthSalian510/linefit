import assert from "node:assert/strict";
import { test } from "node:test";
import { flatten } from "./flatten.ts";

test("nested objects get a column per key, named by their path", () => {
  assert.deepEqual(flatten({ level: "info", http: { method: "GET", status: 200, headers: { "user-agent": "curl" } } }), [
    { name: "level", accessor: "$level", value: "info" },
    { name: "http.method", accessor: "$http['method']", value: "GET" },
    { name: "http.status", accessor: "$http['status']", value: 200 },
    { name: "http.headers.user-agent", accessor: "$http['headers']['user-agent']", value: "curl" },
  ]);
});

test("lists of plain values stay in one cell, lists of objects open up", () => {
  assert.deepEqual(flatten({ tags: ["a", 1], hops: [{ ip: "192.0.2.1" }, { ip: "192.0.2.2" }] }).map((c) => [c.name, c.accessor]), [
    ["tags", "$tags"], ["hops[0].ip", "$hops[0]['ip']"], ["hops[1].ip", "$hops[1]['ip']"]]);
});

test("empty objects and odd keys are shown safely", () => {
  assert.deepEqual(flatten({ a: {}, b: [], c: { "x.y": 1, "it's": 2 }, "d e": { f: 3 } }), [
    { name: "a", accessor: "$a", value: {} },
    { name: "b", accessor: "$b", value: [] },
    { name: 'c["x.y"]', accessor: "$c['x.y']", value: 1 },
    { name: `c["it's"]`, accessor: null, value: 2 },
    { name: "d e.f", accessor: null, value: 3 },
  ]);
});
