import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pmDayText } from "../src/pms-model.ts";

describe("drawing the overview's dates", () => {
  it("builds no new date formatter for each date", () => {
    pmDayText("2026-12-14");
    pmDayText("2026-12-14", undefined, true);
    const { DateTimeFormat } = Intl;
    let built = 0;
    Intl.DateTimeFormat = new Proxy(DateTimeFormat, {
      construct(target, args) {
        built += 1;
        return Reflect.construct(target, args);
      },
    });
    try {
      assert.equal(pmDayText("2026-12-15"), "15 Dec");
      assert.equal(pmDayText("2026-09-05"), "5 Sept");
      assert.equal(pmDayText("2025-12-15", "2026-01-01"), "15 Dec 2025");
      assert.equal(pmDayText("2026-12-15", undefined, true), "15 Dec 2026");
    } finally {
      Intl.DateTimeFormat = DateTimeFormat;
    }
    assert.equal(built, 0);
  });
});
