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
  nearestLink,
  openStamps,
  popStep,
  readStamp,
  restoreStep,
  returnKind,
  type Stamp,
  scrollFor,
  stampState,
} from "../src/activity-return.ts";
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
    entry: { at: "request", requestId: "r", source: ORDER },
  });
  const base = { passing: null, asking: false, guarded: false };

  it("a clean page shows the destination", () => {
    assert.equal(popStep({ ...base, here: 1, to: at(0) }), "apply");
    assert.equal(popStep({ ...base, here: 0, to: at(1) }), "apply");
  });

  it("a dirty guarded page steps back and asks, both directions", () => {
    assert.equal(
      popStep({ ...base, guarded: true, here: 1, to: at(0) }),
      "ask",
    );
    assert.equal(
      popStep({ ...base, guarded: true, here: 0, to: at(1) }),
      "ask",
    );
  });

  it("the step back to where the reader was is not a move", () => {
    assert.equal(
      popStep({ ...base, guarded: true, here: 1, to: at(1) }),
      "ignore",
    );
  });

  it("repeated presses while the dialog is open neither stack a dialog nor skip an entry", () => {
    assert.equal(
      popStep({ ...base, guarded: true, asking: true, here: 1, to: at(0) }),
      "hold",
    );
  });

  it("Discard completes the original move once", () => {
    assert.equal(
      popStep({ ...base, guarded: true, passing: 0, here: 1, to: at(0) }),
      "apply",
    );
  });

  it("an entry Hum didn't stamp stays native", () => {
    assert.equal(popStep({ ...base, here: 1, to: null }), "ignore");
    assert.equal(popStep({ ...base, here: null, to: at(0) }), "ignore");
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

  it("falls back to the nearest link in view, else none", () => {
    const view = { top: 100, bottom: 900 };
    const links = [
      { top: 50, bottom: 70 },
      { top: 300, bottom: 320 },
      { top: 560, bottom: 580 },
    ];
    assert.equal(nearestLink(links, view, 417), 2);
    assert.equal(nearestLink(links, view, 150), 1);
    assert.equal(nearestLink([{ top: 950, bottom: 970 }], view, 0), -1);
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
    assert.match(shell, /ask: \(go\) => guard\(\(\) => leavePage\(go\)\)/);
    assert.match(shell, /asking: leaving !== null/);
    assert.match(history, /history\.go\(at\.idx - to\.idx\)/);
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
