import assert from "node:assert/strict";
import { test } from "node:test";
import { partUsagePeriod, siteInstantOf } from "../src/index.ts";

const zone = "America/Santiago";

for (const [day, start, end] of [
  ["2026-09-05", "2026-09-05T04:00:00.000Z", "2026-09-06T04:00:00.000Z"],
  ["2026-09-06", "2026-09-06T04:00:00.000Z", "2026-09-07T03:00:00.000Z"],
  ["2026-09-07", "2026-09-07T03:00:00.000Z", "2026-09-08T03:00:00.000Z"],
] as const) {
  test(`Santiago usage on ${day} opens and closes at local date boundaries`, () => {
    assert.deepEqual(partUsagePeriod(day, day, zone), {
      from: start,
      until: end,
    });
  });
}

test("usage starts at the first occurrence of a repeated midnight", () => {
  const day = "2026-11-01";
  const zone = "America/Havana";
  assert.deepEqual(partUsagePeriod(day, day, zone), {
    from: "2026-11-01T04:00:00.000Z",
    until: "2026-11-02T05:00:00.000Z",
  });
  assert.equal(siteInstantOf(`${day}T00:00`, zone), null);
});

test("usage keeps date validation and exact-time entry still rejects gaps", () => {
  assert.equal(partUsagePeriod("2026-09-06", "2026-09-05", zone), null);
  assert.equal(partUsagePeriod("2026-02-30", "2026-03-01", zone), null);
  assert.equal(partUsagePeriod("", "2026-09-06", zone), null);
  assert.equal(siteInstantOf("2026-09-06T00:00", zone), null);
});
