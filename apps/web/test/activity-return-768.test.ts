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
   * A tab's session history as the browser runs it: each traversal (a
   * press, or Hum's `history.go`) waits in one queue and runs in order,
   * relative to where the tab is when it runs, then fires `popstate`.
   */
  function tab(entries: (Stamp | null)[], start: number, guarded = true) {
    let index = start;
    const queue: { delta: number; by: "reader" | "hum" }[] = [];
    let mostQueued = 0;
    const shown: number[] = [];
    let dialogs = 0;
    let answer: { discard: () => void; stay: () => void } | null = null;
    const nav = createTraversal({
      go: (delta) => {
        queue.push({ delta, by: "hum" });
        mostQueued = Math.max(
          mostQueued,
          queue.filter((q) => q.by === "hum").length,
        );
      },
      guarded: () => guarded,
      ask: (discard, stay) => {
        dialogs += 1;
        answer = { discard, stay };
      },
      show: (to) => shown.push(to.idx),
    });
    nav.moved(entries[start] ?? null);
    const t = {
      back: () => queue.push({ delta: -1, by: "reader" }),
      forward: () => queue.push({ delta: 1, by: "reader" }),
      /** Runs the next waiting traversal. */
      step() {
        const next = queue.shift();
        assert.ok(next, "a traversal is waiting");
        const to = index + next.delta;
        if (to < 0 || to >= entries.length) return;
        index = to;
        nav.popped(entries[index] ?? null);
      },
      settle() {
        while (queue.length) t.step();
      },
      discard: () => answer?.discard(),
      stay: () => answer?.stay(),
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
      get dialogs() {
        return dialogs;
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

  it("a dirty guarded page steps back and asks, both directions", () => {
    for (const press of ["back", "forward"] as const) {
      const t = tab(three(), 1);
      t[press]();
      t.settle();
      assert.equal(t.dialogs, 1);
      assert.equal(t.index, 1, "back where the reader was");
      assert.deepEqual(t.shown, [], "nothing of the destination shows");
    }
  });

  it("Back, the step back, Forward while the dialog is open, then Discard goes Back once", () => {
    const t = tab(three(), 1);
    t.back();
    t.step(); // Back lands on 0; Hum steps back
    t.step(); // the step back lands on 1
    t.forward();
    t.step(); // Forward lands on 2; Hum steps back, the dialog stays
    t.step();
    assert.equal(t.index, 1);
    assert.equal(t.dialogs, 1, "no second dialog");
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [0], "the move the reader confirmed, once");
    assert.equal(t.index, 0);
    assert.equal(t.here, 0);
  });

  it("Discard before the step back has landed waits for it", () => {
    const t = tab(three(), 1);
    t.back();
    t.step(); // on 0; the step back is waiting
    t.discard();
    assert.equal(t.waiting, 1, "no replay queued behind the step back");
    t.step(); // the step back lands on 1, then the replay is queued
    assert.equal(t.waiting, 1);
    t.step();
    assert.deepEqual(t.shown, [0]);
    assert.equal(t.index, 0);
  });

  it("repeated presses while the dialog is open neither stack a dialog nor skip an entry", () => {
    const t = tab([at(0), at(1), at(2), at(3)], 2);
    t.back();
    t.step();
    t.back(); // queued behind Hum's step back
    t.back();
    t.settle();
    t.forward();
    t.settle();
    assert.equal(t.dialogs, 1);
    assert.equal(t.index, 2, "still where the reader was");
    assert.equal(t.mostQueued, 1, "one step back on its way at a time");
    t.discard();
    t.settle();
    assert.deepEqual(t.shown, [1], "the first press's move");
  });

  it("a press that slips in before the step back lands keeps the first move", () => {
    const t = tab(three(), 1);
    t.back();
    t.forward(); // pressed before Hum's step back was queued
    t.step(); // Back lands on 0; Hum's step back queues behind Forward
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
    assert.equal(t.waiting, 0);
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
    assert.match(history, /go: \(delta\) => history\.go\(delta\)/);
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
    const recheck = assets.slice(assets.indexOf("const recheck = () => {"));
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
    assert.match(assets, /rechecking: view === null && selected !== null/);
    assert.match(
      shell,
      /assets\.recheck\(\);\s+openTarget\(\{ kind: "asset", id: source\.recordId \}\)/,
    );
    assert.match(
      shell,
      /source\?\.table === "asset"\) \{\s+assets\.recheck\(\);\s+setPage\("assets"\);/,
    );
    assert.match(
      read("shell/WorkSheet.tsx"),
      /load\.kind === "loading" \|\| assets\.rechecking \? \(\s+<SheetSkeleton \/>/,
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
