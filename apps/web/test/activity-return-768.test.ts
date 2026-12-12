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
  findAnchor,
  findMark,
  focusMark,
  linksTo,
  nearestEntry,
  openStamps,
  readStamp,
  restoreStep,
  returnInput,
  returnKind,
  type Stamp,
  scrollFor,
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

const PLACE: ActivityPlace = {
  kind: "Comments",
  anchor: { kind: "carried", requestId: "r2", commentIds: ["c3", "c4"] },
  offset: 417,
  scrollTop: 2584,
};

describe("history entries (one request entry per open)", () => {
  it("an open stamps the source in place, then adds one request entry after it", () => {
    const { source, request } = openStamps(
      null,
      "tok",
      "site-a",
      ORDER,
      PLACE,
      "r2",
    );
    assert.deepEqual(source, {
      token: "tok",
      siteId: "site-a",
      idx: 0,
      entry: { at: "source", source: ORDER, place: PLACE },
    });
    assert.equal(request.idx, 1);
    assert.deepEqual(request.entry, {
      at: "request",
      requestId: "r2",
      source: ORDER,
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
   * when it runs; Hum's goes to one entry (Navigation API `traverseTo`), is
   * skipped if the tab is already there, and is done early when a press
   * lands there first. Each `done` is a task of its own, after `popstate`.
   */
  function tab(entries: (Stamp | null)[], start: number, guarded = true) {
    let index = start;
    const queue: (
      | { by: "reader"; delta: number }
      | { by: "hum"; idx: number }
    )[] = [];
    const upcoming = new Map<number, (() => void)[]>();
    const tasks: (() => void)[] = [];
    let mostQueued = 0;
    const shown: number[] = [];
    let dialogs = 0;
    let open = 0;
    let mostOpen = 0;
    let answer: { discard: () => void; stay: () => void } | null = null;
    const land = (idx: number) => {
      index = idx;
      nav.popped(entries[idx] ?? null);
      const due = upcoming.get(idx);
      upcoming.delete(idx);
      if (due) tasks.push(...due);
    };
    const nav = createTraversal({
      traverse: (to, done) => {
        if (to.idx === index) return void tasks.push(done);
        const due = upcoming.get(to.idx);
        if (due) return void due.push(done);
        upcoming.set(to.idx, [done]);
        queue.push({ by: "hum", idx: to.idx });
        mostQueued = Math.max(
          mostQueued,
          queue.filter((q) => q.by === "hum").length,
        );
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
        };
        answer = {
          discard: () => {
            close();
            // Discard drops the draft.
            guarded = false;
            discard();
          },
          stay: () => {
            close();
            stay();
          },
        };
      },
      show: (to) => shown.push(to.idx),
    });
    nav.moved(entries[start] ?? null);
    const t = {
      back: () => queue.push({ by: "reader", delta: -1 }),
      forward: () => queue.push({ by: "reader", delta: 1 }),
      /** Runs the next waiting traversal. */
      step() {
        const next = queue.shift();
        assert.ok(next, "a traversal is waiting");
        const to = next.by === "hum" ? next.idx : index + next.delta;
        if (to < 0 || to >= entries.length || to === index) return;
        land(to);
      },
      /** Runs Hum's next due `done`. */
      task() {
        const next = tasks.shift();
        assert.ok(next, "a task is due");
        next();
      },
      settle() {
        while (tasks.length || queue.length) {
          if (tasks.length) t.task();
          else t.step();
        }
      },
      discard: () => answer?.discard(),
      stay: () => answer?.stay(),
      get index() {
        return index;
      },
      get waiting() {
        return queue.length;
      },
      get due() {
        return tasks.length;
      },
      get here() {
        return nav.here?.idx;
      },
      shown,
      get dialogs() {
        return dialogs;
      },
      get open() {
        return open;
      },
      get mostOpen() {
        return mostOpen;
      },
      get mostQueued() {
        return mostQueued;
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

  it("a dirty guarded page goes back and asks, both directions", () => {
    for (const press of ["back", "forward"] as const) {
      const t = tab(three(), 1);
      t[press]();
      t.settle();
      assert.equal(t.dialogs, 1);
      assert.equal(t.index, 1, "back where the reader was");
      assert.deepEqual(t.shown, [], "nothing of the destination shows");
    }
  });

  it("Back, the way back, Forward while the dialog is open, then Discard goes Back once", () => {
    const t = tab(three(), 1);
    t.back();
    t.step(); // Back lands on 0; Hum goes back to 1
    t.settle();
    t.forward();
    t.settle(); // Forward lands on 2 and is undone; the dialog stays
    assert.equal(t.index, 1);
    assert.equal(t.dialogs, 1, "no second dialog");
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [0], "the move the reader confirmed, once");
    assert.equal(t.index, 0);
    assert.equal(t.here, 0);
  });

  it("Discard before the way back has landed waits for it", () => {
    const t = tab(three(), 1);
    t.back();
    t.step(); // on 0; Hum's way back is waiting
    t.discard();
    assert.equal(t.waiting, 1, "nothing queued behind the way back");
    t.step(); // the way back lands on 1
    t.task(); // then the move is replayed
    assert.equal(t.waiting, 1);
    t.settle();
    assert.deepEqual(t.shown, [0]);
    assert.equal(t.index, 0);
  });

  it("a Back queued before Discard lands on the move, and Hum goes no further", () => {
    const t = tab(stamped(4), 2);
    t.back();
    t.settle();
    t.back(); // pressed while the dialog is open, still in the browser's queue
    t.discard(); // Hum's move to 1 queues behind it
    t.settle();
    assert.equal(t.index, 1, "the confirmed move, not one past it");
    assert.equal(t.here, 1);
    assert.deepEqual(t.shown, [1]);
    assert.equal(t.waiting + t.due, 0);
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

  it("a Back still in the browser's queue at Keep editing asks again when it lands; the reader stays", () => {
    // Hum can't see a press before its `popstate`, and a traversal to the
    // entry the tab is on never queues, so nothing of Hum's runs after it.
    const t = tab(stamped(4), 2);
    t.back();
    t.settle();
    t.back();
    t.stay();
    t.settle();
    assert.equal(t.index, 2);
    assert.deepEqual(t.shown, []);
    assert.equal(t.dialogs, 2);
    assert.equal(t.mostOpen, 1, "one after the other, never two at once");
  });

  it("repeated presses while the dialog is open neither stack a dialog nor skip an entry", () => {
    const t = tab(stamped(4), 2);
    t.back();
    t.step();
    t.back(); // queued behind Hum's way back
    t.back();
    t.settle();
    t.forward();
    t.settle();
    assert.equal(t.dialogs, 1);
    assert.equal(t.index, 2, "still where the reader was");
    assert.equal(
      t.mostQueued,
      1,
      "one traversal of Hum's on its way at a time",
    );
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [1], "the first press's move");
  });

  it("a press that slips in before the way back lands keeps the first move", () => {
    const t = tab(three(), 1);
    t.back();
    t.forward(); // pressed before Hum's way back was queued
    t.step(); // Back lands on 0; Hum's way back queues behind Forward
    t.settle();
    assert.equal(t.index, 1);
    assert.equal(t.dialogs, 1);
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [0]);
  });

  it("Keep editing stays, keeps the Forward path, and the next press asks afresh", () => {
    const t = tab(three(), 1);
    t.back();
    t.settle();
    t.stay();
    t.settle();
    assert.equal(t.index, 1);
    t.forward();
    t.settle();
    assert.equal(t.dialogs, 2);
    assert.equal(t.index, 1);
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

  it("an entry Hum didn't stamp stays native", () => {
    const t = tab([null, at(1), at(2)], 1);
    t.back();
    t.settle();
    assert.equal(t.dialogs, 0);
    assert.equal(t.index, 0);
    assert.deepEqual(t.shown, []);
  });

  it("however presses, Hum's traversals and the answer interleave, it ends on the start or the confirmed move", () => {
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
      const held = first === "back" ? begin - 1 : begin + 1;
      t[first]();
      const discard = next() < 0.5;
      let presses = Math.floor(next() * 5);
      let answered = false;
      const trace: string[] = [first];
      for (let n = 0; n < 200 && !(answered && t.waiting + t.due === 0); n++) {
        const roll = next();
        if (!answered && presses > 0 && roll < 0.3) {
          const press = next() < 0.5 ? "back" : "forward";
          t[press]();
          presses -= 1;
          trace.push(press);
        } else if (!answered && t.dialogs > 0 && roll < 0.45) {
          answered = true;
          t[discard ? "discard" : "stay"]();
          trace.push(discard ? "discard" : "stay");
        } else if (t.due && (roll < 0.7 || !t.waiting)) {
          t.task();
          trace.push("task");
        } else if (t.waiting) {
          t.step();
          trace.push("step");
        } else if (!answered && t.dialogs > 0) {
          answered = true;
          t[discard ? "discard" : "stay"]();
          trace.push(discard ? "discard" : "stay");
        }
      }
      const why = `run ${run} from ${begin}: ${trace.join(" ")}`;
      assert.ok(answered, why);
      assert.equal(t.waiting + t.due, 0, why);
      const end = discard ? held : begin;
      assert.equal(t.index, end, `the tab ends on ${end}, ${why}`);
      assert.equal(t.here, end, `Hum shows ${end}, ${why}`);
      assert.equal(t.mostOpen, 1, `never two dialogs at once, ${why}`);
      if (discard) {
        assert.equal(t.dialogs, 1, `one dialog, ${why}`);
        // With two presses queued around Hum's own, one of Hum's can land
        // after a press reached the same entry first, so another entry can
        // show on the way; the move shows first and last.
        assert.equal(t.shown[0], held, `the move shows first, ${why}`);
        assert.equal(t.shown.at(-1), held, `and last, ${why}`);
      } else {
        // A press still queued at Keep editing may ask again (see above).
        assert.deepEqual(t.shown, [], `the draft stays, ${why}`);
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

  it("a failed load waits for Try again or the connection", () => {
    assert.equal(restoreStep({ ...idle, failed: true }), "wait");
    assert.equal(
      restoreStep({ ...idle, hasMore: true, more: "failed" }),
      "wait",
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
      /ask: \(go, stay\) => guard\(\(\) => leavePage\(go, stay\), stay\)/,
    );
    assert.match(history, /traverseTo\(entry\.key\)/);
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
      /load\.kind === "loading" \|\| assets\.rechecking \? \(\s+<SheetSkeleton \/>/,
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
      /rechecking: reopening !== null && view\?\.ok !== false/,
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

  it("the fallback focuses the nearest entry, else the Activity tab or heading", () => {
    const dom = read("activity-return-dom.ts");
    // One entry per line in both layouts: the list's items, and under
    // Comments the rows and carried runs beside the head.
    assert.match(
      dom,
      /"\.audit-activity > li, :scope > \.comment-row, :scope > div:has\(> \.comment-carried\)"/,
    );
    assert.match(
      activity,
      /kind === "Comments"\)[\s\S]+?commentRow\(line\.comment\)[\s\S]+?<div key=\{line\.comments\[0\]\?\.id\}>\s+\{carriedLabel\(line\)\}/,
    );
    assert.match(read("comments/Thread.tsx"), /className=\{`comment-row\$\{/);
    assert.match(activity, /<p className="comment-carried">/);
    assert.match(
      dom,
      /focusOn\(entry\.querySelector<HTMLElement>\("\.request-way-in"\) \?\? entry\)/,
    );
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
