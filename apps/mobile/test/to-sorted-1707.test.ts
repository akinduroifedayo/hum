import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { workDaysAt } from "@hum/session/work-report-words";
import { fillToSorted } from "../src/to-sorted.ts";
import { asked, reportOf } from "./work-report-1707-samples.ts";

it("the Work report reads where the engine has no toSorted", () => {
  const own = Array.prototype.toSorted;
  const read = reportOf(asked("days=30"), { recorded: "2026-12-03" });
  const expected = workDaysAt(read);
  try {
    Reflect.deleteProperty(Array.prototype, "toSorted");
    assert.throws(() => workDaysAt(read), TypeError);
    fillToSorted(Array.prototype);
    assert.deepEqual(workDaysAt(read), expected);
    const list = [3, 1, 2];
    assert.deepEqual(
      list.toSorted((a, b) => b - a),
      [3, 2, 1],
    );
    assert.deepEqual(list, [3, 1, 2], "the list itself stays");
    assert.deepEqual(Object.keys(Array.prototype), []);
  } finally {
    Object.defineProperty(Array.prototype, "toSorted", {
      configurable: true,
      writable: true,
      value: own,
    });
  }
});

it("is filled in before anything else runs", () => {
  const [first] =
    readFileSync(new URL("../index.ts", import.meta.url), "utf8").match(
      /import "[^"]+"/,
    ) ?? [];
  assert.equal(first, 'import "./src/to-sorted"');
});
