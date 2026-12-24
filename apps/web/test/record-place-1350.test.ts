import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  openerPlace,
  pageTop,
  recordPlace,
  returnToOpener,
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

  /** The same page, of buttons by what each opens. */
  function buttonsOf(opens: string[], scrollTop = 0, hidden: number[] = []) {
    const { page } = pageOf([], scrollTop);
    const buttons = opens.map((key, at) => ({
      at,
      key,
      closest: () => null,
      getClientRects: () => (hidden.includes(at) ? [] : [1]),
      getBoundingClientRect: () => ({ top: at * 40 - pageTop(page) }),
    }));
    Object.assign(page, {
      querySelectorAll: (selector: string) =>
        buttons.filter(({ key }) => selector === `[data-opens="${key}"]`),
    });
    return { page, buttons: buttons as unknown as HTMLElement[] };
  }

  it("finds the button that opened a sheet among those that open the same", () => {
    const left = buttonsOf(["due", "late", "due", "due"], 50);
    const place = openerPlace(left.page, "due", left.buttons[2] ?? null);
    const back = buttonsOf(["due", "late", "due", "due"]);
    assert.equal(returnToOpener(back.page, place), back.buttons[2]);
    assert.equal(pageTop(back.page), 50);
  });

  it("follows that button when the page above it changed", () => {
    const left = buttonsOf(["x", "x", "late"], 60);
    const place = openerPlace(left.page, "late", left.buttons[2] ?? null);
    const back = buttonsOf(["x", "x", "x", "x", "late"]);
    returnToOpener(back.page, place);
    assert.equal(pageTop(back.page), 140);
  });

  it("passes over buttons that are not shown", () => {
    const left = buttonsOf(["due", "due"], 0, [0]);
    const place = openerPlace(left.page, "due", left.buttons[1] ?? null);
    const back = buttonsOf(["due", "due"], 0, [0]);
    assert.equal(returnToOpener(back.page, place), back.buttons[1]);
  });

  it("leaves the page alone when the button is gone or none was kept", () => {
    const left = buttonsOf(["due"], 10);
    const place = openerPlace(left.page, "due", left.buttons[0] ?? null);
    const back = buttonsOf(["late"], 30);
    assert.equal(returnToOpener(back.page, place), null);
    assert.equal(returnToOpener(back.page, null), null);
    assert.equal(openerPlace(back.page, "due", null), null);
    assert.equal(pageTop(back.page), 30);
  });
});
