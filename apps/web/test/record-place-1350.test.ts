import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  pageTop,
  recordPlace,
  returnToRecord,
  toPageTop,
} from "../src/reports/record-place.ts";

/** A scrolling page of 40px rows, with as much of the DOM as a return reads. */
function pageOf(records: string[], scrollTop = 0) {
  const focused: string[] = [];
  const page = {
    scrollTop,
    scrollHeight: 400,
    clientHeight: 100,
    parentElement: null,
    scrollBy({ top }: { top: number }) {
      page.scrollTop += top;
    },
    scrollTo({ top }: { top: number }) {
      page.scrollTop = top;
    },
    querySelector(selector: string) {
      const at = records.findIndex((r) => selector === `[data-record="${r}"]`);
      return at < 0
        ? null
        : {
            parentElement: page,
            getBoundingClientRect: () => ({ top: at * 40 - page.scrollTop }),
            querySelector: () => ({
              focus: () => focused.push(records[at] ?? ""),
            }),
          };
    },
  };
  return { page: page as unknown as HTMLElement, focused };
}

describe("coming back from a record", () => {
  // Node has neither of these.
  beforeEach(() => {
    Object.assign(globalThis, {
      CSS: { escape: (text: string) => text },
      getComputedStyle: () => ({ overflowY: "auto" }),
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "CSS");
    Reflect.deleteProperty(globalThis, "getComputedStyle");
  });

  it("puts the row where it was on screen, with focus on it", () => {
    const left = pageOf(["a", "b", "c", "d"], 60);
    const place = recordPlace(left.page, "d");
    const back = pageOf(["a", "b", "c", "d"]);
    assert.equal(returnToRecord(back.page, place), true);
    assert.equal(pageTop(back.page), 60);
    assert.deepEqual(back.focused, ["d"]);
  });

  it("follows the row when the list above it changed", () => {
    const place = recordPlace(pageOf(["a", "b", "c", "d"], 60).page, "d");
    const back = pageOf(["b", "c", "d"]);
    returnToRecord(back.page, place);
    assert.equal(pageTop(back.page), 20);
  });

  it("leaves the page alone when the record is gone or none was opened", () => {
    const place = recordPlace(pageOf(["a", "b"], 10).page, "b");
    const back = pageOf(["a"]);
    assert.equal(returnToRecord(back.page, place), false);
    assert.equal(returnToRecord(back.page, null), false);
    assert.equal(pageTop(back.page), 0);
    assert.deepEqual(back.focused, []);
  });

  it("goes back to a page's own position", () => {
    const { page } = pageOf(["a", "b"]);
    toPageTop(page, 35);
    assert.equal(pageTop(page), 35);
  });
});
