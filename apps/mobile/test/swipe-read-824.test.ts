import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { UNDO_MS, withNotificationsRead } from "@hum/session";
import { spacing } from "@hum/tokens";
import { notificationCopy } from "../src/inbox/copy.ts";
import {
  BACK_EDGE,
  inBackEdge,
  readUndo,
  SWIPE_COMMIT,
  SWIPE_LOCK,
  swipeIntentOf,
  swipeOffsetOf,
  swipeReleaseOf,
  type Timers,
} from "../src/inbox/swipe-read.ts";
import { landingOf } from "../src/shell/gestures.ts";

// #824 G2, DESIGN.md › Phone gestures: swipe left on an unread notification
// row in the phone Inbox feed to mark it read, with Undo. Nothing is deleted.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const feed = read("../src/inbox/NotificationFeed.tsx");
const shell = read("../src/shell/PhoneShell.tsx");
const swipe = feed.slice(
  feed.indexOf("function SwipeToRead("),
  feed.indexOf("export function FetchingRecord("),
);
const row = feed.slice(
  feed.indexOf("function FeedRow("),
  feed.indexOf("function SwipeToRead("),
);

describe("swipe to mark read locks sideways (#824 G2)", () => {
  it("waits until the drag is past 12pt", () => {
    assert.equal(SWIPE_LOCK, 12);
    assert.equal(swipeIntentOf(-10, 0), "wait");
    assert.equal(swipeIntentOf(-12, 0), "wait");
    assert.equal(swipeIntentOf(-13, 0), "sideways");
  });

  it("locks only when more than twice as wide as tall", () => {
    assert.equal(swipeIntentOf(-30, 14), "sideways");
    assert.equal(swipeIntentOf(-30, 15), "other");
    assert.equal(swipeIntentOf(-30, -16), "other");
    // A scroll.
    assert.equal(swipeIntentOf(2, 20), "other");
  });

  it("is a swipe left: a swipe right never takes the row", () => {
    assert.equal(swipeIntentOf(30, 0), "other");
  });

  it("never starts within 24pt of either side edge, on both platforms", () => {
    assert.equal(BACK_EDGE, 24);
    assert.equal(BACK_EDGE, spacing["2xl"]);
    assert.match(
      read("../src/inbox/swipe-read.ts"),
      /BACK_EDGE = spacing\["2xl"\]/,
    );
    assert.equal(inBackEdge(10, 390), true);
    assert.equal(inBackEdge(23, 390), true);
    assert.equal(inBackEdge(24, 390), false);
    assert.equal(inBackEdge(200, 390), false);
    assert.equal(inBackEdge(366, 390), false);
    assert.equal(inBackEdge(367, 390), true);
    assert.equal(inBackEdge(385, 390), true);
  });

  it("starts by hand and fails from the edge or a scroll", () => {
    assert.match(swipe, /manualActivation: true/);
    assert.match(
      swipe,
      /if \(inBackEdge\(touch\.absoluteX, screen\)\)\s+GestureStateManager\.fail\(e\.handlerTag\)/,
    );
    assert.match(
      swipe,
      /if \(intent === "sideways"\) GestureStateManager\.activate\(e\.handlerTag\);\s+else if \(intent === "other"\) GestureStateManager\.fail\(e\.handlerTag\);/,
    );
  });
});

describe("swipe to mark read releases (#824 G2)", () => {
  const width = 358;

  it("follows the finger 1:1, left only, never past the row", () => {
    assert.equal(swipeOffsetOf(-100, width), -100);
    assert.equal(swipeOffsetOf(40, width), 0);
    assert.equal(swipeOffsetOf(-500, width), -width);
    assert.match(
      swipe,
      /x\.set\(swipeOffsetOf\(start\.get\(\) \+ e\.translationX, width\)\)/,
    );
  });

  it("marks read past about 60% of the row width; shorter, it returns", () => {
    assert.equal(SWIPE_COMMIT, 0.6);
    const at = (share: number, canceled = false) =>
      swipeReleaseOf({ dx: -width * share, width, canceled });
    assert.equal(at(0.59), "back");
    assert.equal(at(0.6), "read");
    assert.equal(at(0.9, true), "back");
    assert.equal(
      swipeReleaseOf({ dx: -10, width: 0, canceled: false }),
      "back",
    );
  });

  it("comes to rest on the bounce-free spring, or a 150ms fade under Reduce Motion", () => {
    assert.deepEqual(landingOf("settle", false), {
      kind: "spring",
      duration: 400,
      dampingRatio: 1,
      overshootClamping: true,
    });
    assert.deepEqual(landingOf("settle", true), {
      kind: "fade",
      duration: 150,
    });
    assert.match(swipe, /landingOf\("settle", reduceMotion\)/);
    assert.match(
      swipe,
      /if \(reduceMotion\)\s+reveal\.set\(withTiming\(1, \{ duration: motion\.tempo\.label \}\)\)/,
    );
  });

  it("shows Mark read behind the trailing edge, ink on --bg-tray", () => {
    assert.equal(notificationCopy.markRead, "Mark read");
    assert.match(swipe, /\{ backgroundColor: colors\.surfaceSubtle \}/);
    assert.match(
      swipe,
      /color=\{colors\.textPrimary\} style=\{styles\.strong\}>\s*\{copy\.markRead\}/,
    );
    assert.match(feed, /reveal: \{\s*alignItems: "flex-end"/);
  });
});

describe("swipe to mark read on the feed (#824 G2)", () => {
  it("swipes only unread rows, with the ⋯ menu and long-press as backups", () => {
    assert.match(row, /const readable = row\.unread && onRead !== undefined;/);
    assert.match(row, /<SwipeToRead enabled=\{readable\} onRead=\{markRead\}>/);
    assert.match(row, /onLongPress=\{readable \? openMenu : undefined\}/);
    assert.match(
      row,
      /label=\{copy\.rowMenu\(creditedWords\(text\.title, text\.by\)\)\}\s+onPress=\{openMenu\}/,
    );
    assert.match(row, /name="more-horizontal"/);
    assert.match(row, /\{ id: "read", label: copy\.markRead \}/);
    // iOS's action sheet, else the Android bottom sheet.
    assert.match(
      row,
      /!showMenu\(\s*creditedWords\(text\.title, text\.by\),\s*readActions,\s*inboxCopy\.cancel,\s*markRead,?\s*\)\s*\)\s+setMenu\(true\)/,
    );
    assert.match(row, /<OptionSheet/);
  });

  it("keeps Mark all read and opening a row as they were", () => {
    assert.equal(notificationCopy.markAllRead, "Mark all read");
    assert.match(feed, /onPress=\{\(\) => feed\.markRead\(unread\)\}/);
    assert.match(
      feed,
      /const open = \(row: NotificationView\) => \{\s+feed\.markRead\(\[row\.id\]\);/,
    );
  });

  it("hides the unread dot at once: held rows read as read everywhere", () => {
    const rows = [
      { id: "n1", unread: true },
      { id: "n2", unread: true },
    ] as never[];
    const shown = withNotificationsRead(rows, new Set(["n1"])) as {
      unread: boolean;
    }[];
    assert.deepEqual(
      shown.map((r) => r.unread),
      [false, true],
    );
    assert.match(
      feed,
      /const here = withNotificationsRead\(\s*state\.saved\?\.rows \?\? \[\],\s*swipeRead\?\.held \?\? noneHeld,?\s*\);/,
    );
    assert.match(
      shell,
      /countUnread\(\s*withNotificationsRead\(feed\?\.state\.saved\?\.rows \?\? \[\], swipeRead\.held\),?\s*\)/,
    );
  });

  it("names the ⋯ button Actions for <title>, as location rows do", () => {
    assert.equal(
      notificationCopy.rowMenu("Pump P-101 tripped"),
      "Actions for Pump P-101 tripped",
    );
  });

  it("says Marked read. with Undo for 10 seconds, not the row's title", () => {
    assert.equal(notificationCopy.markedRead, "Marked read.");
    assert.equal(UNDO_MS, 10_000);
    assert.match(
      shell,
      /const readHeld = useReadUndo\(feed\?\.markRead, UNDO_MS\);/,
    );
    assert.match(
      shell,
      /mark: \(id\) => \{\s+readHeld\.mark\(id\);\s+setLater\(\{\s+text: notificationCopy\.markedRead,\s+ms: UNDO_MS,/,
    );
    assert.match(
      shell,
      /setTimeout\(\(\) => setLater\(null\), later\.ms \?\? messageDuration\)/,
    );
    assert.doesNotMatch(row, /onRead\?\.\(text\.title\)/);
  });

  it("shows Undo as the platform toast or Snackbar for as long as the mark is held", () => {
    assert.match(
      shell,
      /label: inboxCopy\.undo,\s+onPress: \(\) => \{\s+setLater\(null\);\s+readHeld\.undo\(id\);/,
    );
    assert.match(shell, /swipeRead=\{swipeRead\}/);
  });
});

/** Timers run by hand. */
function handTimers() {
  let next = 0;
  const due = new Map<number, () => void>();
  const timers: Timers = {
    set: (run) => {
      next += 1;
      due.set(next, run);
      return next;
    },
    clear: (handle) => {
      due.delete(handle as number);
    },
  };
  const runAll = () => {
    for (const [id, run] of [...due]) {
      due.delete(id);
      run();
    }
  };
  return { timers, runAll, pending: () => due.size };
}

describe("Undo holds the read mark (#824 G2)", () => {
  const setup = () => {
    const sent: string[][] = [];
    const clock = handTimers();
    const held = readUndo({
      markRead: (ids) => sent.push([...ids]),
      windowMs: UNDO_MS,
      onChange: () => {},
      timers: clock.timers,
    });
    return { sent, clock, held };
  };

  it("holds the mark on the phone and tells Hum when the window ends", () => {
    const { sent, clock, held } = setup();
    held.mark("n1");
    assert.deepEqual([...held.held()], ["n1"]);
    assert.deepEqual(sent, []);
    clock.runAll();
    assert.deepEqual(sent, [["n1"]]);
    assert.deepEqual([...held.held()], []);
  });

  it("Undo tells Hum nothing and brings the dot back", () => {
    const { sent, clock, held } = setup();
    held.mark("n1");
    held.undo("n1");
    assert.deepEqual([...held.held()], []);
    assert.equal(clock.pending(), 0);
    clock.runAll();
    assert.deepEqual(sent, []);
  });

  it("one Undo at a time: a new swipe sends the one before", () => {
    const { sent, held } = setup();
    held.mark("n1");
    held.mark("n2");
    assert.deepEqual(sent, [["n1"]]);
    assert.deepEqual([...held.held()], ["n2"]);
    // The replaced toast's Undo is gone; the new one covers the newest row only.
    held.undo("n1");
    assert.deepEqual([...held.held()], ["n2"]);
    held.undo("n2");
    assert.deepEqual([...held.held()], []);
    assert.deepEqual(sent, [["n1"]]);
  });

  it("Undo brings the dot back at once, in the same change", () => {
    const sent: string[][] = [];
    const seen: string[][] = [];
    const held = readUndo({
      markRead: (ids) => sent.push([...ids]),
      windowMs: UNDO_MS,
      onChange: () => seen.push([...held.held()]),
      timers: handTimers().timers,
    });
    held.mark("n1");
    held.undo("n1");
    assert.deepEqual(seen, [["n1"], []]);
  });

  it("sends what is held when the feed goes away", () => {
    const { sent, clock, held } = setup();
    held.mark("n1");
    held.flush();
    assert.deepEqual(sent, [["n1"]]);
    assert.equal(clock.pending(), 0);
    held.flush();
    assert.deepEqual(sent, [["n1"]]);
  });
});
