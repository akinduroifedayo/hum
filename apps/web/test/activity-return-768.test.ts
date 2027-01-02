import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type ActivityPlace,
  type AnchorLine,
  anchorFor,
  clearOf,
  entryShows,
  findAnchor,
  findMark,
  focusMark,
  hasAnchor,
  leaveStep,
  linksTo,
  movedOn,
  nearestEntry,
  openStamps,
  readStamp,
  restoreStep,
  returnInput,
  returnKind,
  type Stamp,
  screenOf,
  screenStamp,
  scrollFor,
  sourceCrumb,
  sourceStamp,
  stampState,
} from "../src/activity-return.ts";
import { createTraversal } from "../src/activity-traversal.ts";
import { pendingAssetStep } from "../src/notifications-model.ts";
import type { RequestSource } from "../src/request-ways-in-model.ts";

// DESIGN.md › Ways into a request from a work order or an asset (#764) ›
// Going back (web, #768). The rules are tested on the plain module; the
// wiring reads the source, since tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const shell = read("shell/Shell.tsx");
const history = read("shell/activity-history.ts");
const activity = read("audit/RecordActivity.tsx");
const view = read("requests/RequestViewPage.tsx");

const ORDER: RequestSource = {
  table: "work_order",
  recordId: "wo-1",
  label: "WO-1053",
};
const carriedRun = (requestId: string, ...ids: string[]): AnchorLine => ({
  kind: "carried",
  from: { request_id: requestId },
  comments: ids.map((id) => ({ id })),
});
const decision = (id: string, requestId: string): AnchorLine => ({
  kind: "entry",
  entry: { id, request: { id: requestId } },
});
const plainEntry = (id: string): AnchorLine => ({
  kind: "entry",
  entry: { id, request: null },
});
const comment: AnchorLine = { kind: "comment" };

const PLACE = {
  kind: "Comments",
  anchor: {
    kind: "carried" as const,
    requestId: "r2",
    commentIds: ["c3", "c4"],
  },
  offset: 417,
  scrollTop: 2584,
} satisfies ActivityPlace;

describe("history entries (one request entry per open)", () => {
  it("an open stamps the source in place, by id, then adds one request entry after it", () => {
    const { source, request } = openStamps(
      null,
      "tok",
      "site-a",
      ORDER,
      PLACE,
      "r2",
    );
    const ref = { table: "work_order", recordId: "wo-1" };
    assert.deepEqual(source, {
      token: "tok",
      siteId: "site-a",
      idx: 0,
      entry: { at: "source", source: ref, place: PLACE },
    });
    assert.equal(request.idx, 1);
    assert.deepEqual(request.entry, {
      at: "request",
      requestId: "r2",
      source: ref,
    });
  });

  it("an open from a later entry stamps that entry and the one after it", () => {
    const { source, request } = openStamps(
      3,
      "tok",
      "site-a",
      ORDER,
      PLACE,
      "r9",
    );
    assert.equal(source.idx, 3);
    assert.equal(request.idx, 4);
  });

  it("reads back what it wrote, through the browser's structured clone", () => {
    const { source, request } = openStamps(
      0,
      "tok",
      "site-a",
      ORDER,
      PLACE,
      "r2",
    );
    for (const stamp of [source, request])
      assert.deepEqual(
        readStamp(structuredClone(stampState(stamp)), "tok", "site-a"),
        stamp,
      );
  });

  it("a record or page opened after Back is stamped by its screen name only", () => {
    for (const shows of [
      "work_order:wo-4",
      "work_order:",
      "asset:a-2",
      "location:l-1",
      "request:r9",
      "notification-settings",
    ]) {
      const stamp = screenStamp(3, "tok", "site-a", shows);
      assert.deepEqual(stamp.entry, { at: "screen", shows });
      assert.deepEqual(
        readStamp(structuredClone(stampState(stamp)), "tok", "site-a"),
        stamp,
      );
      assert.equal(entryShows(stamp), shows);
    }
    const bad = (shows: unknown) =>
      readStamp(
        {
          humReturn: {
            token: "tok",
            siteId: "site-a",
            idx: 1,
            entry: { at: "screen", shows },
          },
        },
        "tok",
        "site-a",
      );
    for (const shows of ["Drive Motor M-304", "label:x", 7, null])
      assert.equal(bad(shows), null);
    assert.equal(
      readStamp(
        stampState(screenStamp(1, "tok", "site-a", "priority")),
        "tok",
        "site-b",
      ),
      null,
      "another site's never reopens",
    );
  });

  it("reads a screen name back as a record by id or a page", () => {
    assert.deepEqual(screenOf("work_order:wo-4"), {
      kind: "work_order",
      id: "wo-4",
    });
    assert.deepEqual(screenOf("work_order:"), { kind: "work_order", id: "" });
    assert.deepEqual(screenOf("asset:a-2"), { kind: "asset", id: "a-2" });
    assert.deepEqual(screenOf("location:"), { kind: "location", id: "" });
    assert.deepEqual(screenOf("request:r9"), { kind: "request", id: "r9" });
    assert.deepEqual(screenOf("priority"), { kind: "page", page: "priority" });
    assert.equal(screenOf("person:p-1"), null);
    assert.equal(screenOf("Priority"), null);
  });

  it("a stale entry never reopens anything: another sign-in, another site, or not Hum's", () => {
    const { request } = openStamps(0, "tok", "site-a", ORDER, PLACE, "r2");
    const state = stampState(request);
    assert.equal(readStamp(state, "other-token", "site-a"), null);
    assert.equal(readStamp(state, "tok", "site-b"), null);
    assert.equal(readStamp(null, "tok", "site-a"), null);
    assert.equal(readStamp({ usr: 1 }, "tok", "site-a"), null);
    assert.equal(
      readStamp(
        { humReturn: { ...request, entry: { at: "request" } } },
        "tok",
        "site-a",
      ),
      null,
    );
    assert.equal(
      readStamp(
        {
          humReturn: {
            ...request,
            entry: { ...request.entry, source: { table: "site" } },
          },
        },
        "tok",
        "site-a",
      ),
      null,
    );
  });
});

describe("browser Back and Forward with the leave checks", () => {
  const at = (idx: number): Stamp => ({
    token: "tok",
    siteId: "s",
    idx,
    entry: { at: "request", requestId: `r${idx}`, source: ORDER },
  });

  /**
   * A tab's session history as the browser runs it: each traversal waits in
   * one queue and runs in order. A press is relative to where the tab is
   * when it runs; Hum's goes to one entry (Navigation API `traverseTo`) and
   * fires nothing if the tab is already there.
   */
  function tab(entries: (Stamp | null)[], start: number, guarded = true) {
    let index = start;
    const queue: (
      | { by: "reader"; delta: number }
      | {
          by: "hum";
          idx: number;
          missed: () => void;
        }
    )[] = [];
    const shown: number[] = [];
    const landed: number[] = [];
    let dialogs = 0;
    let open = 0;
    let mostOpen = 0;
    let trips = 0;
    let discarded = false;
    let shownWhileOpen = 0;
    let shownOffTab = 0;
    let answer: { discard: () => void; stay: () => void } | null = null;
    const nav = createTraversal({
      traverse: (to, missed) => {
        trips += 1;
        queue.push({ by: "hum", idx: to.idx, missed });
      },
      guarded: () => guarded,
      ask: (discard, stay) => {
        dialogs += 1;
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        let showing = true;
        const close = () => {
          if (showing) open -= 1;
          showing = false;
          answer = null;
        };
        answer = {
          discard: () => {
            close();
            discarded = true;
            discard();
          },
          stay: () => {
            close();
            stay();
          },
        };
        return close;
      },
      show: (to) => {
        // A draft is still mounted until its page is left.
        if (discarded) guarded = false;
        if (open > 0) shownWhileOpen += 1;
        if (to.idx !== index) shownOffTab += 1;
        shown.push(to.idx);
      },
    });
    nav.moved(entries[start] ?? null);
    const t = {
      back: () => queue.push({ by: "reader", delta: -1 }),
      /** The browser can run two queued Forwards as one landing. */
      forward: (by = 1) => queue.push({ by: "reader", delta: by }),
      /**
       * Runs the next waiting traversal. `committed` runs once the tab has
       * moved, before Hum hears of it (`currententrychange`, then `popstate`).
       */
      step(committed?: () => void) {
        const next = queue.shift();
        assert.ok(next, "a traversal is waiting");
        const to = next.by === "hum" ? next.idx : index + next.delta;
        if (to < 0 || to >= entries.length || to === index) return;
        index = to;
        landed.push(index);
        committed?.();
        nav.popped(entries[to] ?? null);
      },
      miss() {
        const next = queue.shift();
        assert.ok(next?.by === "hum", "Hum's traversal is waiting");
        next.missed();
      },
      settle() {
        while (queue.length) t.step();
      },
      discard: () => answer?.discard(),
      stay: () => answer?.stay(),
      /**
       * The reader opens a record or page of their own, as Going back's
       * history writes it: one entry replaces the forward path, an entry
       * added that way is renamed, else the entry is marked left.
       */
      leave(shows = "work_order:wo-9") {
        const step = leaveStep({
          on: entries[index] ?? null,
          here: nav.here,
          ahead: index < entries.length - 1,
        });
        if (step === "mark") return nav.left();
        const idx = step === "push" ? index + 1 : index;
        const stamp = screenStamp(idx, "tok", "s", shows);
        entries.splice(idx, entries.length, stamp);
        index = idx;
        nav.moved(stamp);
      },
      /** What the tab's entry `idx` holds. */
      entry: (idx: number) => entries[idx]?.entry,
      /** Whether the tab has an entry ahead: the browser's `canGoForward`. */
      get canGoForward() {
        return index < entries.length - 1;
      },
      get length() {
        return entries.length;
      },
      /** The reader opens a request from Activity on entry `idx`, adding `idx + 1`. */
      openFrom(idx: number) {
        entries.splice(idx + 1, entries.length, at(idx + 1));
        index = idx + 1;
        nav.moved(entries[idx + 1] ?? null);
      },
      get index() {
        return index;
      },
      get waiting() {
        return queue.length;
      },
      get here() {
        return nav.here?.idx;
      },
      shown,
      landed,
      get dialogs() {
        return dialogs;
      },
      get open() {
        return open;
      },
      get mostOpen() {
        return mostOpen;
      },
      /** Hum's own traversals. */
      get trips() {
        return trips;
      },
      /** A page shown while a dialog was open, or by a landing on another entry. */
      get shownWrong() {
        return shownWhileOpen + shownOffTab;
      },
      guard(on: boolean) {
        guarded = on;
      },
    };
    return t;
  }
  const three = () => [at(0), at(1), at(2)];
  const stamped = (n: number) => Array.from({ length: n }, (_, i) => at(i));

  it("a clean page shows the destination", () => {
    const t = tab(three(), 1, false);
    t.back();
    t.settle();
    assert.deepEqual(t.shown, [0]);
    t.forward();
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [0, 1, 2]);
    assert.equal(t.dialogs, 0);
  });

  it("a dirty guarded page asks where the tab landed and shows nothing of it, both directions", () => {
    for (const press of ["back", "forward"] as const) {
      const t = tab(three(), 1);
      t[press]();
      t.settle();
      assert.equal(t.dialogs, 1);
      assert.equal(t.index, press === "back" ? 0 : 2, "the tab stays put");
      assert.deepEqual(t.shown, [], "nothing of the destination shows");
      assert.equal(t.trips, 0, "Hum moves nothing up front");
    }
  });

  it("one Back then Discard shows the destination without another traversal", () => {
    const t = tab(three(), 1);
    t.back();
    t.settle();
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [0]);
    assert.equal(t.index, 0);
    assert.equal(t.here, 0);
    assert.equal(t.trips, 0);
  });

  for (const press of ["back", "forward"] as const) {
    it(`two ${press} landings before Discard show the page the tab is on`, () => {
      const start = press === "back" ? 2 : 0;
      const t = tab(three(), start);
      t[press]();
      t[press]();
      t.settle();
      assert.deepEqual(t.landed, [1, 2 - start]);
      assert.deepEqual(t.shown, []);
      assert.equal(t.open, 1);
      t.discard();
      assert.deepEqual(t.shown, [2 - start], "at once, and no page between");
      t.settle();
      assert.equal(t.index, 2 - start);
      assert.equal(t.here, t.index);
      assert.equal(t.trips, 0, "Hum never moves the tab for Discard");
      assert.equal(t.dialogs, 1);
      assert.equal(t.shownWrong, 0);
    });

    it(`a ${press} queued before Discard that lands after it shows as a new move`, () => {
      const start = press === "back" ? 2 : 0;
      const t = tab(three(), start);
      t[press]();
      t.step();
      t[press]();
      t.discard();
      t.settle();
      assert.deepEqual(t.shown, [1, 2 - start]);
      assert.equal(t.index, 2 - start);
      assert.equal(t.dialogs, 1);
      assert.equal(t.trips, 0);
    });
  }

  it("a Back queued at Discard after an extra landing is a move from where the tab is", () => {
    const t = tab(stamped(4), 3);
    t.back();
    t.back();
    t.settle(); // 2 and 1 before Discard
    t.back(); // lands after it
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [1, 0]);
    assert.equal(t.index, 0);
    assert.equal(t.dialogs, 1);
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [1, 0, 1]);
  });

  // Two Forwards around the second Back's landing. Whenever they are pressed,
  // any move Hum sent for Discard would land after them and undo them (#768).
  const pressedWhen: Record<string, (t: ReturnType<typeof tab>) => void> = {
    "before the second Back lands": (t) => {
      t.forward();
      t.forward();
      t.step();
    },
    "as it lands, before Hum hears of it": (t) =>
      t.step(() => {
        t.forward();
        t.forward();
      }),
    "after Hum hears of it": (t) => {
      t.step();
      t.forward();
      t.forward();
    },
  };
  for (const [when, press] of Object.entries(pressedWhen)) {
    it(`Forwards pressed ${when} each count after Discard, and none is undone`, () => {
      const t = tab(stamped(5), 3);
      t.back();
      t.step();
      t.back();
      press(t);
      assert.deepEqual(t.landed, [2, 1]);
      t.discard();
      assert.deepEqual(t.shown, [1], "the page the tab is on, at once");
      t.step();
      assert.deepEqual(t.shown, [1, 2], "the first Forward is no dead press");
      t.settle();
      assert.deepEqual(t.landed, [2, 1, 2, 3]);
      assert.deepEqual(t.shown, [1, 2, 3]);
      assert.equal(t.index, 3);
      assert.equal(t.trips, 0);
      assert.equal(t.dialogs, 1);
      assert.equal(t.shownWrong, 0);
    });

    it(`Forwards pressed ${when} are passed over by Keep editing`, () => {
      const t = tab(stamped(5), 3);
      t.back();
      t.step();
      t.back();
      press(t);
      t.stay();
      t.settle();
      assert.deepEqual(t.shown, [], "the draft stays");
      assert.equal(t.index, 3, "back where the reader was");
      assert.equal(t.trips, 1);
      assert.equal(t.dialogs, 1);
      assert.equal(t.open, 0);
    });
  }

  it("Discard leaves the page at once, so a Forward landing back on it first opens it without the edits", () => {
    const t = tab(three(), 2);
    t.back();
    t.back();
    t.settle(); // 1, then 0
    t.forward(2);
    t.discard();
    assert.deepEqual(t.shown, [0], "the edited page is left");
    t.settle();
    assert.deepEqual(t.shown, [0, 2], "and opened again");
    assert.equal(t.index, 2);
    assert.equal(t.dialogs, 1);
  });

  it("after two Backs and Discard, each next press moves one page from the one shown", () => {
    const t = tab(stamped(4), 3);
    t.back();
    t.back();
    t.settle();
    t.discard();
    assert.deepEqual(t.shown, [1]);
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [1, 2], "Forward is no dead press");
    t.back();
    t.back();
    t.settle();
    assert.deepEqual(t.shown, [1, 2, 1, 0], "Back skips nothing");
    assert.equal(t.dialogs, 1);
    assert.equal(t.trips, 0);
  });

  it("edits on the page Discard showed: the next press asks, and Keep editing returns there", () => {
    const t = tab(stamped(4), 3);
    t.back();
    t.back();
    t.settle();
    t.discard();
    t.guard(true); // page 1 edited
    t.back();
    t.settle();
    assert.equal(t.dialogs, 2);
    t.stay();
    t.settle();
    assert.deepEqual(t.shown, [1]);
    assert.equal(t.index, 1);
  });

  it("a record opened from the page Discard showed after two Backs is one Back away from it", () => {
    const t = tab(stamped(4), 3);
    t.back();
    t.back();
    t.settle();
    t.discard();
    t.leave("work_order:wo-4");
    assert.equal(t.index, 2, "one entry after the page shown");
    assert.equal(t.length, 3);
    t.back();
    t.settle();
    assert.deepEqual(t.shown, [1, 1]);
  });

  it("Keep editing's way back failing holds no later move", () => {
    const t = tab(three(), 2);
    t.back();
    t.settle();
    t.stay();
    t.miss();
    t.back();
    t.settle();
    assert.equal(t.dialogs, 2);
    t.discard();
    assert.deepEqual(t.shown, [0]);
  });

  it("Keep editing with Backs queued: the draft stays, Hum's one way back lands last, where the reader was", () => {
    for (const queued of [1, 2, 3]) {
      for (let before = 0; before <= queued; before++) {
        const why = `${queued} queued, ${before} landed before Keep editing`;
        const t = tab(stamped(6), 5);
        t.back();
        t.step();
        for (let n = 0; n < queued; n++) t.back();
        for (let n = 0; n < before; n++) t.step();
        t.stay(); // Hum's one way back queues behind the rest
        t.settle();
        assert.equal(t.index, 5, why);
        assert.equal(t.here, 5, why);
        assert.deepEqual(t.shown, [], `the draft stays, ${why}`);
        assert.equal(t.trips, 1, `one way back, ${why}`);
        assert.equal(t.dialogs, 1, why);
        assert.equal(t.open, 0, why);
      }
    }
  });

  it("a Back pressed after Keep editing's way back is queued asks again, one dialog at a time", () => {
    const t = tab(stamped(4), 3);
    t.back();
    t.settle();
    t.stay();
    t.back(); // queued behind Hum's way back
    t.settle();
    assert.equal(t.index, 2, "an ordinary move on the guarded page");
    assert.equal(t.dialogs, 2);
    assert.equal(t.mostOpen, 1);
    assert.deepEqual(t.shown, []);
    t.stay();
    t.settle();
    assert.equal(t.index, 3);
  });

  it("a press that brings the tab back to where the reader was closes the dialog; the draft stays", () => {
    const t = tab(three(), 1);
    t.back();
    t.forward();
    t.settle();
    assert.equal(t.index, 1);
    assert.equal(t.open, 0, "the question is moot");
    assert.deepEqual(t.shown, []);
    t.discard();
    assert.deepEqual(t.shown, [], "a closed dialog answers nothing");
    t.back();
    t.settle();
    assert.equal(t.dialogs, 2, "the next press asks afresh");
    assert.equal(t.mostOpen, 1);
  });

  it("the same Back pressed after Discard has landed is the reader's next move", () => {
    const t = tab(stamped(4), 2);
    t.back();
    t.settle();
    t.discard();
    t.settle();
    t.back();
    t.settle();
    assert.equal(t.index, 0);
    assert.deepEqual(t.shown, [1, 0]);
  });

  it("presses both ways before the answer show only where they end", () => {
    const t = tab(stamped(4), 2);
    t.back();
    t.back();
    t.back();
    t.forward();
    t.settle(); // 1, 0, nowhere, then 1
    assert.equal(t.dialogs, 1);
    assert.equal(t.index, 1);
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [1]);
    assert.equal(t.trips, 0);
  });

  it("Keep editing stays, keeps the Forward path, and the next press asks afresh", () => {
    const t = tab(three(), 1);
    t.back();
    t.settle();
    t.stay();
    t.settle();
    assert.equal(t.index, 1);
    assert.equal(t.trips, 1, "one way back");
    t.forward();
    t.settle();
    assert.equal(t.dialogs, 2);
    assert.equal(t.index, 2);
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [2], "Forward, the move asked about this time");
  });

  it("a Discard from a dialog that was cancelled does nothing", () => {
    const t = tab(three(), 1);
    t.back();
    t.settle();
    t.stay();
    t.discard();
    t.settle();
    assert.equal(t.index, 1);
    assert.deepEqual(t.shown, []);
  });

  it("a record of the reader's own after Back replaces the forward path: Forward has nowhere to go, one Back returns", () => {
    const t = tab(stamped(2), 1, false);
    t.back();
    t.settle();
    assert.deepEqual(t.shown, [0]);
    t.leave("work_order:wo-4"); // another work order
    assert.equal(t.index, 1);
    assert.equal(t.length, 2, "one entry, in place of the old request's");
    assert.deepEqual(t.entry(1), { at: "screen", shows: "work_order:wo-4" });
    assert.equal(t.canGoForward, false, "no entry ahead");
    t.forward();
    t.settle();
    assert.equal(t.index, 1, "Forward is a no-op");
    assert.deepEqual(t.shown, [0]);
    t.back();
    t.settle();
    assert.equal(t.index, 0);
    assert.deepEqual(t.shown, [0, 0], "one Back is the source again");
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [0, 0, 1], "Forward is that work order again");
  });

  it("each record or page after that renames the entry added for it; nothing more is added", () => {
    const t = tab(stamped(2), 1, false);
    t.back();
    t.settle();
    t.leave("work_order:wo-4");
    t.leave("priority");
    assert.equal(t.length, 2);
    assert.equal(t.index, 1);
    assert.deepEqual(t.entry(1), { at: "screen", shows: "priority" });
    t.back();
    t.settle();
    assert.deepEqual(t.shown, [0, 0], "one Back is the source");
  });

  it("a record of the reader's own with nothing ahead adds nothing", () => {
    const t = tab(stamped(2), 1, false);
    t.leave();
    assert.equal(t.length, 2);
    assert.deepEqual(t.entry(1)?.at, "request");
  });

  it("a dirty page the reader opened after Back: Forward neither asks nor leaves it, Back asks", () => {
    const t = tab(stamped(2), 1, false);
    t.back();
    t.settle();
    t.leave("notification-settings");
    t.guard(true);
    t.forward();
    t.settle();
    assert.equal(t.dialogs, 0, "Forward has nowhere to go");
    assert.equal(t.index, 1);
    assert.deepEqual(t.shown, [0]);
    t.back();
    t.settle();
    assert.equal(t.dialogs, 1);
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [0, 0]);
    assert.equal(t.index, 0);
  });

  it("Keep editing on a page opened after Back puts the tab back on the entry the reader was on", () => {
    const t = tab(stamped(2), 1, false);
    t.back();
    t.settle();
    t.leave("notification-settings");
    t.guard(true);
    t.back();
    t.settle();
    assert.equal(t.dialogs, 1);
    assert.equal(t.index, 0);
    t.stay();
    t.settle();
    assert.equal(t.index, 1, "back where the reader was");
    assert.deepEqual(t.shown, [0], "the draft stays");
    t.back();
    t.settle();
    assert.equal(t.dialogs, 2, "the next press asks afresh");
  });

  it("on a dirty page opened after Back, a Forward while the dialog is open comes back to it and closes the dialog", () => {
    const t = tab(stamped(3), 2, false);
    t.back();
    t.settle();
    t.leave("notification-settings"); // in place of entry 2
    assert.equal(t.length, 3);
    t.guard(true);
    t.back();
    t.settle();
    assert.equal(t.index, 1);
    t.forward();
    t.settle();
    assert.equal(t.index, 2);
    assert.equal(t.open, 0);
    assert.equal(t.dialogs, 1);
    assert.deepEqual(t.shown, [1], "the draft stays");
  });

  it("an open from the record opened after Back goes after its entry", () => {
    const t = tab(stamped(3), 2, false);
    t.back();
    t.settle();
    t.leave();
    t.openFrom(2);
    assert.equal(t.length, 4);
    t.back();
    t.settle();
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [1, 2, 3]);
  });

  it("leaving from the request keeps both: Back to the source, then Forward to the request", () => {
    const t = tab(stamped(2), 1, false);
    t.leave();
    t.back();
    t.settle();
    t.forward();
    t.settle();
    assert.deepEqual(t.shown, [0, 1]);
  });

  it("an entry Hum didn't stamp stays native", () => {
    const t = tab([null, at(1), at(2)], 1);
    t.back();
    t.settle();
    assert.equal(t.dialogs, 0);
    assert.equal(t.index, 0);
    assert.deepEqual(t.shown, []);
  });

  // Such an entry opens no page in Hum, guarded or not: Hum's last one stays.
  for (const [what, entries, start, press, shows] of [
    ["an entry Hum didn't stamp", [null, at(1), at(2), at(3)], 3, "back", 1],
    ["two entries Hum didn't stamp", [null, null, at(2), at(3)], 3, "back", 2],
    ["an entry Hum didn't stamp ahead", [at(0), at(1), null], 0, "forward", 1],
  ] as const) {
    it(`Discard with the tab on ${what} leaves the edited page for the last of Hum's the tab reached`, () => {
      const t = tab([...entries], start);
      for (let n = 0; n < entries.length - 1; n++) t[press]();
      t.settle();
      assert.equal(entries[t.index], null);
      assert.equal(t.open, 1);
      t.discard();
      t.settle();
      assert.deepEqual(t.shown, [shows], "never stuck on the edited page");
      assert.equal(t.trips, 0);
      assert.equal(t.open, 0);
      // As with no edits to ask about.
      const clean = tab([...entries], start, false);
      for (let n = 0; n < entries.length - 1; n++) clean[press]();
      clean.settle();
      assert.equal(t.here, clean.here);
      assert.equal(t.index, clean.index);
    });
  }

  it("however presses and the answer interleave: one dialog at a time, nothing shows before Discard, each landing after it shows as its own move", () => {
    // A small seeded generator, so a failure names its run.
    let seed = 768;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let run = 0; run < 20000; run++) {
      const begin = 2 + Math.floor(next() * 2);
      const t = tab(stamped(6), begin);
      const first = next() < 0.5 ? "back" : "forward";
      t[first]();
      const discard = next() < 0.5;
      let presses = Math.floor(next() * 5);
      let answered = false;
      let shownAtAnswer = 0;
      let landingCountAtAnswer = 0;
      let destination: number | undefined;
      const trace: string[] = [first];
      const answer = () => {
        answered = true;
        shownAtAnswer = t.shown.length;
        landingCountAtAnswer = t.landed.length;
        destination = t.index;
        t[discard ? "discard" : "stay"]();
        trace.push(discard ? "discard" : "stay");
      };
      for (let n = 0; n < 200 && !(answered && t.waiting === 0); n++) {
        const roll = next();
        if (!answered && presses > 0 && roll < 0.3) {
          const press = next() < 0.5 ? "back" : "forward";
          t[press]();
          presses -= 1;
          trace.push(press);
        } else if (!answered && t.open > 0 && roll < 0.45) {
          answer();
        } else if (t.waiting) {
          t.step();
          trace.push("step");
        } else if (!answered && t.open > 0) {
          answer();
        } else if (!answered) break; // the tab came back: nothing to answer
      }
      const why = `run ${run} from ${begin}: ${trace.join(" ")}`;
      assert.equal(t.waiting, 0, why);
      assert.ok(t.mostOpen <= 1, `never two dialogs at once, ${why}`);
      assert.equal(t.shownWrong, 0, `only the entry the tab is on, ${why}`);
      const moves = answered && !discard ? 1 : 0;
      assert.ok(t.trips <= moves, `only Keep editing moves the tab, ${why}`);
      assert.equal(shownAtAnswer, 0, `nothing before the answer, ${why}`);
      if (answered && discard) {
        assert.equal(t.open, 0, why);
        const after = t.landed.slice(landingCountAtAnswer);
        const expected = [destination, ...after].filter(
          (idx, i, all) => i === 0 || idx !== all[i - 1],
        );
        assert.deepEqual(t.shown, expected, `one show per move, ${why}`);
        assert.equal(t.here, t.index, `the page the tab is on, ${why}`);
      } else {
        assert.deepEqual(t.shown, [], `the draft stays, ${why}`);
        assert.equal(t.here, begin, why);
        if (t.open === 0)
          assert.equal(t.index, begin, `back where the reader was, ${why}`);
      }
    }
  });
});

describe("the anchor: by event and carried run, never row or label", () => {
  const lines = [
    comment,
    carriedRun("r1", "c1", "c2"),
    plainEntry("e0"),
    carriedRun("r2", "c3", "c4"),
    decision("e1", "r3"),
  ];

  it("only carried runs and decided requests are links, in reading order", () => {
    assert.deepEqual(lines.map(linksTo), [false, true, false, true, true]);
  });

  it("a carried run is anchored by its request and comments; an entry by its event", () => {
    assert.deepEqual(anchorFor(lines[3] as AnchorLine), {
      kind: "carried",
      requestId: "r2",
      commentIds: ["c3", "c4"],
    });
    assert.deepEqual(anchorFor(lines[4] as AnchorLine), {
      kind: "entry",
      requestId: "r3",
      entryId: "e1",
    });
    assert.equal(anchorFor(comment), null);
    assert.equal(anchorFor(plainEntry("e0")), null);
  });

  it("finds the second of two identically labelled runs after a newer entry is added", () => {
    const anchor = anchorFor(carriedRun("r2", "c3", "c4"));
    assert.ok(anchor);
    const newer = [comment, comment, ...lines];
    assert.equal(findAnchor(newer, anchor), 1);
  });

  it("two runs from the same request stay apart by their comments", () => {
    const anchor = anchorFor(carriedRun("r1", "c7"));
    assert.ok(anchor);
    const split = [
      carriedRun("r1", "c1"),
      comment,
      carriedRun("r1", "c7", "c8"),
    ];
    assert.equal(findAnchor(split, anchor), 1);
  });

  it("a run that lost a withdrawn comment is still found", () => {
    const anchor = anchorFor(carriedRun("r2", "c3", "c4"));
    assert.ok(anchor);
    assert.equal(findAnchor([carriedRun("r2", "c4")], anchor), 0);
  });

  it("a gone event is not found, so the return falls back", () => {
    const anchor = anchorFor(decision("e1", "r3"));
    assert.ok(anchor);
    assert.equal(findAnchor([decision("e2", "r3")], anchor), -1);
  });
});

describe("restoring Activity", () => {
  const idle = {
    found: false,
    loading: false,
    failed: false,
    hasMore: false,
    more: "idle" as const,
  };

  it("waits for the list, then puts the link back", () => {
    assert.equal(restoreStep({ ...idle, loading: true, found: true }), "wait");
    assert.equal(restoreStep({ ...idle, found: true }), "place");
  });

  it("loads through the original event, older pages included", () => {
    assert.equal(restoreStep({ ...idle, hasMore: true }), "more");
    assert.equal(
      restoreStep({ ...idle, hasMore: true, more: "loading" }),
      "wait",
    );
  });

  it("a failed load waits at Activity's head for Try again or the connection", () => {
    assert.equal(restoreStep({ ...idle, failed: true }), "failed");
    assert.equal(
      restoreStep({ ...idle, hasMore: true, more: "failed" }),
      "failed",
    );
    // Try again loads again: the return waits, then goes on.
    assert.equal(restoreStep({ ...idle, failed: true, loading: true }), "wait");
  });

  it("a return waiting on a failed load ends at the Activity heading, once, and stays for Try again", () => {
    assert.match(
      activity,
      /if \(step === "failed"\) \{\s+\/\/[^\n]+\s+if \(failedAt\.current !== target\.id\) placeHead\(head\);\s+failedAt\.current = target\.id;\s+return;\s+\}/,
    );
    const dom = read("activity-return-dom.ts");
    const place = dom.slice(dom.indexOf("export function placeHead"));
    assert.match(
      place.slice(0, place.indexOf("\n}")),
      /scrollLinkTo\(head, area, 0\);\s+clearSticky\(head, area\);\s+focusActivityHeading\(head\);/,
    );
    // No `onReturned`: the return is still pending, so Try again resumes it.
    assert.doesNotMatch(
      activity.slice(
        activity.indexOf('if (step === "failed")'),
        activity.indexOf('if (step === "more")'),
      ),
      /onReturned/,
    );
  });

  it("pressing Activity's own Try again keeps the return; moving on ends it", () => {
    const on = (type: string, key?: string) =>
      returnInput({ type, key, onRetry: true });
    const off = (type: string, key?: string) =>
      returnInput({ type, key, onRetry: false });
    for (const type of ["pointerdown", "touchstart"])
      assert.equal(on(type), "keep", type);
    assert.equal(on("keydown", "Enter"), "keep");
    assert.equal(on("keydown", " "), "keep");
    // Tab may be on its way to Try again: where focus lands decides.
    assert.equal(off("keydown", "Tab"), "focus");
    assert.equal(on("keydown", "Tab"), "focus");
    // A scroll, an arrow key or a press anywhere else ends it.
    assert.equal(on("wheel"), "end");
    assert.equal(on("keydown", "ArrowDown"), "end");
    for (const type of ["pointerdown", "touchstart", "wheel"])
      assert.equal(off(type), "end", type);
    assert.equal(off("keydown", "Enter"), "end");
  });

  it("falls back once the whole list is in and the link is gone", () => {
    assert.equal(restoreStep(idle), "fallback");
  });

  it("keeps the Kind even at a zero count, else All", () => {
    assert.equal(returnKind("Comments", ["Comments", "Work"]), "Comments");
    assert.equal(returnKind("Meters", ["Comments", "Work"]), null);
    assert.equal(returnKind(null, ["Comments"]), null);
  });

  it("puts the link back at its offset, within the scroll bounds", () => {
    const at = {
      scrollTop: 0,
      linkTop: 3001,
      linkHeight: 20,
      offset: 417,
      clientHeight: 800,
      scrollHeight: 6000,
    };
    assert.equal(scrollFor(at), 2584);
    assert.equal(scrollFor({ ...at, scrollHeight: 3000 }), 2200);
    assert.equal(scrollFor({ ...at, linkTop: 100 }), 0);
  });

  it("a shorter view keeps the whole link in view", () => {
    assert.equal(
      scrollFor({
        scrollTop: 0,
        linkTop: 1000,
        linkHeight: 44,
        offset: 700,
        clientHeight: 500,
        scrollHeight: 6000,
      }),
      1000 - 456,
    );
  });

  it("scrolls the link out from under a sticky bar", () => {
    const link = { top: 700, bottom: 744 };
    assert.equal(clearOf(link, { top: 690, bottom: 800 }), 744 - 690 + 8);
    assert.equal(clearOf(link, { top: 600, bottom: 720 }), -(720 - 700 + 8));
    assert.equal(clearOf(link, { top: 800, bottom: 900 }), 0);
  });

  it("falls back to the nearest entry in view, link or not, else none", () => {
    const view = { top: 100, bottom: 900 };
    // A request link at 300, a comment at 500, an event at 700.
    const entries = [
      { top: 20, bottom: 90 },
      { top: 300, bottom: 360 },
      { top: 500, bottom: 640 },
      { top: 700, bottom: 760 },
    ];
    assert.equal(nearestEntry(entries, view, 417), 2, "the comment");
    assert.equal(nearestEntry(entries, view, 150), 1, "the link");
    assert.equal(nearestEntry(entries, view, 620), 3, "the event");
    assert.equal(nearestEntry([{ top: 950, bottom: 970 }], view, 0), -1);
  });

  it("an entry cut by the top of the view counts from where it shows", () => {
    const view = { top: 100, bottom: 900 };
    const entries = [
      { top: 40, bottom: 260 },
      { top: 400, bottom: 440 },
    ];
    assert.equal(nearestEntry(entries, view, 0), 0);
    assert.equal(nearestEntry(entries, view, 280), 1);
  });
});

describe("the request on a repeat visit", () => {
  const controls = [
    { tag: "BUTTON", role: "", label: "WO-1053" },
    { tag: "BUTTON", role: "", label: "Edit" },
    { tag: "BUTTON", role: "", label: "Edit" },
    { tag: "TEXTAREA", role: "", label: "Comment" },
  ];

  it("finds the control that had focus among look-alikes", () => {
    const mark = focusMark(controls, 2);
    assert.ok(mark);
    assert.equal(findMark(controls, mark), 2);
  });

  it("a control that is gone is not found, so the heading takes focus", () => {
    const mark = focusMark(controls, 2);
    assert.ok(mark);
    assert.equal(findMark(controls.slice(0, 2), mark), -1);
  });
});

describe("Forward after the reader moves on", () => {
  const S: Stamp = {
    token: "tok",
    siteId: "s",
    idx: 0,
    entry: { at: "source", source: ORDER, place: PLACE },
  };
  const R: Stamp = {
    token: "tok",
    siteId: "s",
    idx: 1,
    entry: { at: "request", requestId: "r1", source: ORDER },
  };
  const was = (armed: boolean, shows: string, settling = false) =>
    movedOn(armed, { shows, expected: entryShows(S), settling });

  it("names an entry as Shell names the screen", () => {
    assert.equal(entryShows(S), `work_order:${ORDER.recordId}`);
    assert.equal(entryShows(R), "request:r1");
  });

  it("another record or page the reader opens ends Forward, once", () => {
    const on = `work_order:${ORDER.recordId}`;
    assert.deepEqual(was(false, on), { armed: true, left: false });
    assert.deepEqual(was(true, on), { armed: true, left: false });
    assert.deepEqual(was(true, "work_order:wo-2"), {
      armed: false,
      left: true,
    });
    assert.deepEqual(was(true, "notification-settings"), {
      armed: false,
      left: true,
    });
    assert.deepEqual(was(true, "request:r9"), { armed: false, left: true });
    assert.deepEqual(was(false, "work_order:wo-3"), {
      armed: false,
      left: false,
    });
  });

  it("Hum's own move counts only once it settles", () => {
    assert.deepEqual(was(false, "work_order:", true), {
      armed: false,
      left: false,
    });
    assert.deepEqual(was(true, "asset:", true), { armed: true, left: false });
    // Still on its way: the screen shows the page it is leaving.
    assert.deepEqual(was(false, "work_order:wo-2"), {
      armed: false,
      left: false,
    });
    // An asset gone or refused lands on no record at all.
    assert.deepEqual(was(false, "location:"), { armed: true, left: false });
  });

  it("with nothing stamped there is nothing to end", () => {
    assert.deepEqual(
      movedOn(true, { shows: "settings", expected: null, settling: false }),
      { armed: true, left: false },
    );
  });

  it("Shell names the screen by record and page, never by filter or scroll", () => {
    const named = shell.slice(shell.indexOf("    shows: requestView"));
    assert.match(
      named.slice(0, named.indexOf("  });")),
      /shows: requestView\s+\? `request:\$\{[^`]+\}`\s+: page === "work-orders"\s+\? `work_order:\$\{orderShown \?\? ""\}`\s+: page === "assets"\s+\? assets\.activeAsset\s+\? `asset:\$\{assets\.activeAsset\.id\}`\s+: `location:\$\{locations\.state\.selected \?\? ""\}`\s+: page === "parts" && activePartActivitySource\s+\? "part-activity"\s+: page === "automation-rules" && ruleOpening\.rule\s+\? `automation_rule:\$\{ruleOpening\.rule\}`\s+: showsCost\s+\? "cost-report"\s+: showsWorkReport\s+\? "work-report"\s+: page,\s+settling:\s+workOrderOpening !== null \|\| pendingAsset !== null \|\| assets\.rechecking,/,
    );
    assert.match(shell, /onSelected=\{setOrderShown\}/);
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /useEffect\(\(\) => onSelected\?\.\(selected\), \[selected, onSelected\]\);/,
    );
  });

  it("a new navigation after Back adds one entry only with entries ahead, else renames its own or marks left", () => {
    const S: Stamp = {
      token: "tok",
      siteId: "s",
      idx: 0,
      entry: { at: "source", source: ORDER, place: PLACE },
    };
    const R: Stamp = {
      token: "tok",
      siteId: "s",
      idx: 1,
      entry: { at: "request", requestId: "r1", source: ORDER },
    };
    const X = screenStamp(1, "tok", "s", "work_order:wo-4");
    assert.equal(leaveStep({ on: S, here: S, ahead: true }), "push");
    assert.equal(leaveStep({ on: X, here: X, ahead: true }), "push");
    assert.equal(leaveStep({ on: X, here: X, ahead: false }), "rename");
    assert.equal(leaveStep({ on: R, here: R, ahead: false }), "mark");
    assert.equal(leaveStep({ on: S, here: S, ahead: false }), "mark");
    // Not on the entry Hum shows, or not Hum's: the tab is left alone.
    assert.equal(leaveStep({ on: R, here: S, ahead: true }), "mark");
    assert.equal(leaveStep({ on: null, here: S, ahead: true }), "mark");
    assert.equal(leaveStep({ on: S, here: null, ahead: true }), "mark");
  });

  it("only a record or page the reader opens writes history: filters and scroll never do", () => {
    // Every history write in Going back: the two open paths, and the one for a
    // new navigation after Back, reached only through `movedOn`'s `left`,
    // which a change of filter or scroll never gives (Shell's `shows`).
    assert.equal(history.match(/history\.pushState\(/g)?.length, 3);
    assert.equal(history.match(/history\.replaceState\(/g)?.length, 3);
    const effect = history.slice(
      history.indexOf("const next = movedOn("),
      history.indexOf("}, [nav, shows, settling]);"),
    );
    assert.match(
      effect,
      /if \(!next\.left\) return;[\s\S]*const step = leaveStep\(\{\s+on,\s+here,\s+ahead: tabNavigation\(\)\?\.canGoForward \?\? false,\s+\}\);\s+if \(step === "mark" \|\| !on\) return nav\.left\(\);/,
    );
    assert.match(
      effect,
      /const idx = step === "push" \? on\.idx \+ 1 : on\.idx;\s+const stamp = screenStamp\(idx, token\.current, siteId, shows\);\s+if \(step === "push"\) history\.pushState\(stampState\(stamp\), ""\);\s+else history\.replaceState\(stampState\(stamp\), ""\);\s+nav\.moved\(stamp\);\s+armed\.current = true;/,
    );
    assert.equal(shell.match(/history\.pushState\(/g), null);
    // Shell's one replace is the email link's address, cleared once on load.
    assert.deepEqual(shell.match(/history\.replaceState\([^)]*\)/g), [
      'history.replaceState(null, "", "/")',
    ]);
    assert.equal(
      shell.match(/navigation\.navigate\(/g),
      null,
      "Shell writes no history of its own",
    );
  });

  it("Forward to a record or page opened after Back opens it again by name, with its own checks", () => {
    assert.match(
      history,
      /if \(to\.entry\.at === "screen"\) \{\s+setReturning\(null\);\s+now\.showScreen\(to\.entry\.shows\);/,
    );
    const replay = shell.slice(
      shell.indexOf("showScreen: (shows) => {"),
      shell.indexOf("showRequest:"),
    );
    // A work order, or the list with none, mounts the page afresh.
    assert.match(
      replay,
      /screen\?\.kind === "work_order"\) \{\s+replayWorkOrder\(screen\.id\);/,
    );
    // An asset is read again, access first, as a return to one is.
    assert.match(
      replay,
      /screen\?\.kind === "asset"\) reopenAsset\(screen\.id\);/,
    );
    assert.match(
      replay,
      /setPage\("assets"\);\s+assets\.recheckPlace\(screen\.id \|\| null\);/,
    );
    // A request goes through the usual route: Triage, the read-only view or S5.
    assert.match(replay, /openTarget\(\{ kind: "request", id: screen\.id \}\)/);
    assert.match(
      replay,
      /screen\.page !== "request" &&\s+Object\.hasOwn\(pageSection, screen\.page\)\s+\)\s+setPage\(screen\.page as ShellPage\);/,
    );
  });

  it("a new open starts after the entry the tab is on", () => {
    const opened = history.slice(history.indexOf("const opened = useCallback"));
    assert.match(
      opened,
      /openStamps\(\s+on\?\.idx \?\? nav\.here\?\.idx \?\? null,/,
    );
    // The open is `moved`, which lifts the ceiling (tested on the traversal).
    assert.match(opened, /nav\.moved\(stamps\.request\);/);
    // Hum's own moves re-arm only once they show their entry.
    assert.match(
      history,
      /const show = \(to: Stamp, from: Stamp\) => \{\s+const now = latest\.current;\s+armed\.current = false;/,
    );
  });
});

describe("the crumb on a request Back or Forward reopens", () => {
  const now = {
    live: null,
    replay: true,
    shown: false,
    loading: true,
    fresh: undefined,
  };

  it("names the source only from what is read again, once the request may be seen", () => {
    assert.deepEqual(sourceCrumb(now), { kind: "bar" }, "S1: the loading bar");
    assert.deepEqual(
      sourceCrumb({ ...now, loading: false }),
      { kind: "back" },
      "S2, S3",
    );
    assert.deepEqual(
      sourceCrumb({ ...now, shown: true }),
      { kind: "bar" },
      "the request is in, the source's read isn't",
    );
    assert.deepEqual(sourceCrumb({ ...now, shown: true, fresh: "WO-1053" }), {
      kind: "name",
      name: "WO-1053",
    });
    assert.deepEqual(
      sourceCrumb({ ...now, shown: true, loading: false, fresh: "WO-1053" }),
      { kind: "name", name: "WO-1053" },
      "S2 over a request already shown",
    );
    assert.deepEqual(
      sourceCrumb({ ...now, shown: true, fresh: null }),
      { kind: "back" },
      "a source no longer there",
    );
  });

  it("a first open from Activity names its source from the page just left", () => {
    const first = { ...now, live: "WO-1053", replay: false };
    const name = { kind: "name", name: "WO-1053" };
    assert.deepEqual(sourceCrumb(first), name);
    assert.deepEqual(sourceCrumb({ ...first, loading: false }), name);
  });

  it("a request opened from Notifications keeps Notifications", () => {
    assert.deepEqual(sourceCrumb({ ...now, replay: false }), {
      kind: "notifications",
    });
  });

  it("the request view reads the source's name again: a work order's code, an asset's name", () => {
    const named = view.slice(view.indexOf("const named = ()"));
    const body = named.slice(0, named.indexOf("const first = "));
    assert.match(body, /if \(replay === undefined\) return undefined;/);
    // An asset's name comes from the view's own read of it, not Shell's rows.
    assert.match(
      body,
      /if \(replay\.table === "asset"\) return replayed\.name;/,
    );
    assert.match(body, /orders\.kind === "loading"\) return undefined;/);
    assert.match(body, /return order \? codeOf\(order\) : null;/);
    assert.match(
      view,
      /live: source \?\? null,\s+replay: replay !== undefined,\s+shown: kept !== null,\s+loading: view\.kind === "loading",\s+fresh: named\(\),/,
    );
    // Every sheet the request view draws takes its crumb from the gate.
    assert.equal(
      view.match(/<CrumbSource\.Provider value=\{first\}>/g)?.length,
      3,
    );
    assert.match(view, /const first = useContext\(CrumbSource\);/);
  });

  it("only Back and Forward mark the open as a replay, by id; S5 says only Back", () => {
    const shows = shell.slice(shell.indexOf("showRequest: (requestId"));
    assert.match(
      shows.slice(0, shows.indexOf("onRequest:")),
      /arrival,\s+replay: true,/,
    );
    assert.equal(shell.match(/replay: true/g)?.length, 1);
    assert.match(
      shell,
      /\{\.\.\.\(requestView\.replay && requestView\.source\s+\? \{ replay: requestView\.source \}\s+: \{\}\)\}/,
    );
    // A first open's name is the page's own, kept apart from the source.
    assert.match(shell, /label: way\.source\.label,/);
    assert.match(
      shell,
      /\{\.\.\.\(requestView\.label \? \{ source: requestView\.label \} : \{\}\)\}/,
    );
    assert.match(view, /if \(refused\)\s+return <RequestRefused onBack/);
  });
});

describe("an automation rule, opened from its name in Activity (#1501)", () => {
  const NAMED = {
    kind: null,
    anchor: { kind: "rule", entryId: "e7" },
    offset: 120,
    scrollTop: 640,
  } as const satisfies ActivityPlace;

  it("reads back a work order, an asset or a place, by the entry the name sat in", () => {
    for (const table of ["work_order", "asset", "location"] as const) {
      const stamp = sourceStamp(
        2,
        "tok",
        "site-a",
        { table, recordId: "r-1" },
        NAMED,
      );
      assert.deepEqual(
        readStamp(structuredClone(stampState(stamp)), "tok", "site-a"),
        stamp,
      );
      assert.equal(entryShows(stamp), `${table}:r-1`);
    }
    const stamp = sourceStamp(0, "tok", "site-a", ORDER, {
      ...NAMED,
      anchor: { kind: "rule" } as never,
    });
    assert.equal(readStamp(stampState(stamp), "tok", "site-a"), null);
  });

  it("finds the entry again among newer ones, and not once it is gone", () => {
    const lines = [comment, plainEntry("e9"), plainEntry("e7")];
    assert.equal(hasAnchor(lines, NAMED.anchor), true);
    assert.equal(hasAnchor(lines.slice(0, 2), NAMED.anchor), false);
    assert.equal(hasAnchor([decision("d1", "r2")], PLACE.anchor), false);
    assert.equal(hasAnchor([carriedRun("r2", "c4")], PLACE.anchor), true);
  });

  it("Back shows the record, and Forward the rules, one entry apart", () => {
    const shown: string[] = [];
    const nav = createTraversal({
      traverse: () => {},
      guarded: () => false,
      ask: () => () => {},
      show: (to) => shown.push(entryShows(to)),
    });
    const source = sourceStamp(0, "tok", "site-a", ORDER, NAMED);
    const rules = screenStamp(1, "tok", "site-a", "automation_rule:rule-1");
    nav.moved(rules);
    nav.popped(source);
    nav.popped(rules);
    assert.deepEqual(shown, ["work_order:wo-1", "automation_rule:rule-1"]);
    assert.deepEqual(screenOf("automation_rule:rule-1"), {
      kind: "automation_rule",
      id: "rule-1",
    });
  });

  it("the shell stamps the open, and focuses the rule's heading then and on Forward", () => {
    const open = shell.slice(shell.indexOf("onOpenRule: automation.builds"));
    assert.match(
      open.slice(0, open.indexOf(": undefined,")),
      /openedScreens\([\s\S]+`automation_rule:\$\{rule\}`,\s+undefined,\s+from,\s+\);\s+openAutomationRules\(rule\);\s+setLanding\(document\.body\);/,
    );
    assert.match(
      shell,
      /screen\?\.kind === "automation_rule"\) \{\s+openAutomationRules\(screen\.id\);\s+setLanding\(document\.body\);/,
    );
  });

  it("a return past the short list keeps the whole list open, so focus stays", () => {
    assert.match(
      activity,
      /focusedEntry\(head\) >= limit\) onUnfold\?\.\(\);\s+activity\.onReturned\(target\.id\);/,
    );
    assert.match(
      read("work-orders/RecordPanels.tsx"),
      /limit=\{all \? undefined : LATEST\}\s+onUnfold=\{\(\) => setAll\(true\)\}/,
    );
  });

  it("the name is not one of the links to requests, which Back counts", () => {
    const entry = read("audit/AuditEntry.tsx");
    const link = entry.slice(entry.indexOf("export function RuleLink"));
    const tag = link.slice(0, link.indexOf("</button>"));
    assert.match(tag, /className="rule-way-in"\s+data-entry=\{entryId\}/);
    assert.doesNotMatch(tag, /request-way-in/);
  });
});

describe("wiring", () => {
  it("an open from Activity adds one history entry and lands on the heading", () => {
    const open = shell.slice(shell.indexOf("onOpenRequest: hasRequestView"));
    const body = open.slice(0, open.indexOf(": undefined,"));
    assert.match(body, /openedFromActivity\(way, place\)/);
    assert.match(body, /arrival: \{ kind: "heading" \}/);
    assert.match(
      history,
      /history\.replaceState\(stampState\(stamps\.source\), ""\)/,
    );
    assert.match(
      history,
      /history\.pushState\(stampState\(stamps\.request\), ""\)/,
    );
  });

  it("the crumb and S5 Back traverse history, not a second entry", () => {
    assert.match(shell, /if \(activityHistory\.back\(\)\) return;/);
    assert.match(history, /history\.back\(\);/);
    assert.doesNotMatch(shell, /pushState/);
  });

  it("browser moves go through the page's own leave checks", () => {
    assert.match(
      shell,
      /ask: \(go, stay\) => \{\s+let closePage[^;]*;\s+const closeReport = guard\(\(\) => \{\s+closePage = leavePage\(go, stay\);\s+\}, stay\);/,
    );
    // The tab back on the page closes whichever dialog asked, draft kept.
    assert.match(
      shell,
      /return \(\) => \{\s+setLeaving\(null\);\s+leaveStay\.current = null;\s+closeReport\?\.\(\);\s+closePage\?\.\(\);\s+\};/,
    );
    assert.match(
      read("requests/RequestLinksPage.tsx"),
      /setLeaving\(\(\) => leave\);\s+return \(\) => \{\s+setLeaving\(null\);\s+leaveStay\.current = null;\s+\};/,
    );
    // Only Keep editing traverses, straight to a stamped entry.
    assert.doesNotMatch(history, /setTimeout\(then|wait:/);
    assert.match(history, /traverseTo\(entry\.key\);/);
    assert.match(
      history,
      /nav\.popped\(readStamp\(event\.state, token\.current, latest\.current\.siteId\)\)/,
    );
  });

  it("each leave dialog's cancel ends the held move, Request links' own included", () => {
    // Shell's dialog (settings pages) and Request links' own Confirm both
    // hear `stay`, so neither keeps a move the other has dropped.
    assert.match(
      shell,
      /onStay=\{\(\) => \{[^}]*leaveStay\.current\?\.\(\);\s+leaveStay\.current = null;/,
    );
    assert.match(shell, /requestLinksLeaveGuard\.current\(leave, stay\)/);
    const links = read("requests/RequestLinksPage.tsx");
    assert.match(links, /leaveStay\.current = stay \?\? null;/);
    assert.match(
      links,
      /onCancel=\{\(\) => \{\s+setLeaving\(null\);\s+leaveStay\.current\?\.\(\);/,
    );
  });

  it("the leave dialog opens on Keep editing", () => {
    const page = read("priority/PrioritySettingsPage.tsx");
    const dialog = page.slice(page.indexOf("export function LeaveDialog"));
    assert.match(
      dialog,
      /\/\/ biome-ignore lint\/a11y\/noAutofocus: [^\n]+\s+autoFocus\s+className="hum-btn hum-btn--secondary"\s+onClick=\{onStay\}\s+>\s+\{words\.keepEditing\}/,
    );
    // Request links asks with its own dialog; only that one opens on cancel.
    const links = read("requests/RequestLinksPage.tsx");
    assert.match(links, /cancel=\{words\.keepEditing\}\s+stayFirst\s/);
    assert.equal(links.match(/^\s+stayFirst$/gm)?.length, 1);
    assert.match(links, /noAutofocus: [^\n]+\s+autoFocus=\{stayFirst\}/);
    // The dialog opens before Keep editing's autoFocus runs (#881).
    assert.match(read("asset-types/TypeDialogs.tsx"), /ref=\{openFirst\}/);
  });

  it("a return to an asset reads it again before it or its Activity shows", () => {
    const assets = read("locations/useAssets.ts");
    const recheck = assets.slice(
      assets.indexOf("const recheck = (id: string) => {"),
    );
    const body = recheck.slice(0, recheck.indexOf("};"));
    for (const forget of [
      "setView(null)",
      "setDetail(null)",
      "setActivity(null)",
      "reload()",
      "reloadDetail()",
      "reloadActivity()",
    ])
      assert.ok(body.includes(forget), forget);
    assert.match(
      shell,
      /const reopenAsset = \(id: string\) => \{\s+assets\.recheck\(id\);\s+openTarget\(\{ kind: "asset", id \}\);/,
    );
    assert.match(shell, /else \{\s+reopenAsset\(source\.recordId\);/);
    assert.match(
      shell,
      /source\?\.table === "asset"\)\s+reopenAsset\(source\.recordId\);/,
    );
    assert.match(
      read("shell/WorkSheet.tsx"),
      /assets\.replayLoad === "loading" \? \(\s+<SheetSkeleton \/>/,
    );
  });

  it("an asset selected before the return never shows: only the one returned to, or its refusal or absence", () => {
    const assets = read("locations/useAssets.ts");
    const recheck = assets.slice(
      assets.indexOf("const recheck = (id: string) => {"),
    );
    const body = recheck.slice(0, recheck.indexOf("};"));
    // The old asset and its place are let go, and the one returned to waits.
    assert.match(body, /openLocation\(null\);\s+setReopening\(id\);/);
    const openLocation = assets.slice(assets.indexOf("const openLocation"));
    assert.match(
      openLocation.slice(0, openLocation.indexOf("};")),
      /setSelected\(null\);\s+setReopening\(null\);/,
    );
    assert.match(
      assets,
      /const activeAsset = selected === null \? undefined : tree\.get\(selected\);/,
    );
    // Until it opens, Assets shows its loading state; a refusal shows as usual.
    assert.match(
      assets,
      /const replay = replayLoad\(\{\s+reopening,\s+place: placing,\s+view,[\s\S]*?rechecking: replay === "loading"/,
    );
    const reveal = assets.slice(assets.indexOf("const revealAsset"));
    assert.match(
      reveal.slice(0, reveal.indexOf("};")),
      /setSelected\(asset\.id\);\s+setReopening\(null\);/,
    );
    // Not on the fresh list: the open is dropped and nothing stays open.
    assert.match(
      shell,
      /if \(step\.kind === "open"\) openAssetRef\.current\(step\.row\);\s+\/\/[^\n]*\n\s+else reopenedRef\.current\(\);/,
    );
    assert.match(assets, /reopened: \(\) => setReopening\(null\)/);
    // The wide rail shows its own loading state, not a place's Details or Activity.
    assert.match(
      shell,
      /<Rail\s+assets=\{assets\}\s+state=\{locations\.state\}\s+loading=\{assets\.rechecking\}/,
    );
    const rail = read("shell/Rail.tsx");
    assert.match(rail, /const tabs = assets && selected !== null && !loading;/);
    assert.match(rail, /load\.kind === "loaded" && !loading \? \(/);
    assert.match(
      rail,
      /load\.kind === "loading" \|\| loading \? \(\s+<div className="loc-rail-skeleton"/,
    );
  });

  it("the asset opens only once its fresh list is in, and never from a refusal", () => {
    const pending = { siteId: "s", id: "a1" };
    const now = {
      siteId: "s",
      onAssets: true,
      locationsReady: true,
      row: { site_id: "s" },
    };
    assert.deepEqual(pendingAssetStep(pending, { ...now, list: "loading" }), {
      kind: "wait",
    });
    assert.deepEqual(
      pendingAssetStep(pending, { ...now, list: "failed", row: undefined }),
      { kind: "drop" },
    );
    assert.equal(
      pendingAssetStep(pending, { ...now, list: "loaded" }).kind,
      "open",
    );
  });

  it("Try again in each of Activity's failed states is the one that keeps a return", () => {
    const dom = read("activity-return-dom.ts");
    const states = dom.match(/el\.closest\(\s*'([^']+)'/)?.[1]?.split(", ");
    assert.deepEqual(states, [
      ".at-rail-failed",
      '.audit-activity-more[role="alert"]',
      ".comment-state",
      ".state-failed",
    ]);
    assert.match(dom, /querySelector\(":scope > \.audit-activity-head"\)/);
    // Each sits beside Activity's head: the list, older entries, comments.
    assert.match(activity, /className="at-rail-failed" role="alert"/);
    assert.match(activity, /className="audit-activity-more" role="alert"/);
    assert.equal(
      activity.match(
        /\{head\}\s*\{(thread|showComments) \? <CommentThreadState/g,
      )?.length,
      2,
    );
    const thread = read("comments/Thread.tsx");
    assert.match(
      thread,
      /<div className="comment-state">\s*<div role="alert">/,
    );
    assert.match(read("shell/States.tsx"), /className=\{`state-failed\$/);
    assert.match(history, /onRetry: inActivityRetry\(event\.target\)/);
    assert.match(
      history,
      /else if \(input === "focus"\)\s*setTimeout\(\(\) => \{\s*if \(!inActivityRetry\(document\.activeElement\)\) end\(\);/,
    );
  });

  it("a failed Activity list shows its error and Try again beside a thread, Work's hidden one included", () => {
    // Asset Activity has a thread even under Work, which hides comments: the
    // list's failure still shows there, so a return never waits on one unseen.
    assert.match(
      activity,
      /const entriesFailed = entriesShown && state\.status === "failed";/,
    );
    assert.match(
      activity,
      /const entriesFailure = entriesFailed \? \(\s+<div className="at-rail-failed" role="alert">\s+<p>\{words\.activityFailed\}<\/p>\s+\{activity\.online \? \(\s+<button[^>]+onClick=\{activity\.retry\}/,
    );
    assert.match(
      activity,
      /if \(entriesFailed && !thread\)\s+return \(\s+<>\s+\{head\}\s+\{entriesFailure\}/,
    );
    assert.match(
      activity,
      /\{showComments \? <CommentThreadState thread=\{thread\} \/> : null\}\s+\{\/\*[^*]+\*\/\}\s+\{entriesFailure\}\s+\{controls\.withdrawError/,
    );
    // The return waits on exactly that failure, which loads again by Try
    // again or, offline, on reconnect.
    assert.match(
      activity,
      /failed:\s+\(threadShown[^)]+\) \|\|\s+entriesFailed,/,
    );
    assert.match(
      activity,
      /if \(online && !wasOnline\.current\) readAgain\(\);/,
    );
  });

  it("the fallback focuses the nearest entry, else the Activity tab or heading", () => {
    const dom = read("activity-return-dom.ts");
    assert.match(dom, /":scope > \.activity-group > \.audit-activity > li"/);
    assert.match(activity, /kind === "Comments" \? \[\] : state.entries/);
    assert.match(
      activity,
      /days\.map[\s\S]+?<section className="activity-group"[\s\S]+?<ol\s+className="audit-activity"[\s\S]+?day\.entries\.map/,
    );
    assert.match(
      activity,
      /<li key=\{line\.comment\.id\}>\{commentRow\(line\.comment\)\}<\/li>/,
    );
    assert.match(
      activity,
      /<li key=\{line\.comments\[0\]\?\.id\}>\s+\{carriedLabel\(line\)\}\s+\{line\.comments\.map\(commentRow\)\}\s+<\/li>/,
    );
    assert.match(read("comments/Thread.tsx"), /className=\{`comment-row\$\{/);
    assert.match(activity, /<p className="comment-carried">/);
    assert.match(
      dom,
      /focusOn\(entry\.querySelector<HTMLElement>\("\.request-way-in"\) \?\? entry\)/,
    );
  });

  it("scroll restoration is Hum's only while Going back runs, and handed back after", () => {
    assert.match(
      history,
      /useEffect\(\(\) => \{\s+if \(!tabNavigation\(\)\) return;\s+const was = history\.scrollRestoration;\s+history\.scrollRestoration = "manual";\s+return \(\) => \{\s+history\.scrollRestoration = was;/,
    );
    assert.equal(history.match(/scrollRestoration = /g)?.length, 2);
  });

  it("navigation state is this sign-in's and this site's only", () => {
    assert.match(history, /token\.current = crypto\.randomUUID\(\)/);
    assert.match(history, /visits\.current\.clear\(\)/);
  });

  it("Activity restores before paint and gives focus to the link without scrolling", () => {
    assert.match(
      activity,
      /useLayoutEffect\(\(\) => \{\s+const head = headRef\.current;/,
    );
    assert.match(
      activity,
      /setKind\(returnKind\(returning\.kind, activityKinds\(table\)\)\)/,
    );
    assert.match(
      read("activity-return-dom.ts"),
      /link\.focus\(\{ preventScroll: true \}\)/,
    );
  });

  it("the request view lands on its heading, S2 on the crumb, S5 on Back", () => {
    assert.match(view, /focusCrumb=\{!commentId && !arrival\}/);
    assert.match(view, /return landRequest\(arrival, phase === "shown"\)/);
    assert.match(view, /useEffect\(\(\) => back\.current\?\.focus\(\), \[\]\)/);
  });
});
