import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { motion, spacing } from "@hum/tokens";
import { detentSheet } from "../src/shell/copy.ts";
import {
  DRAG_LOCK,
  detentTopsOf,
  openDetentOf,
  scrimOf,
  sheetDrafts,
  sheetDragOf,
  sheetReleaseOf,
  sheetTopOf,
} from "../src/shell/detent-sheet.ts";
import { landingOf } from "../src/shell/gestures.ts";

// #824 G1, DESIGN.md › Phone gestures: Close-out, Report a problem and
// Comments open as a sheet with a half and a full detent.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const sheet = read("../src/shell/DetentSheet.tsx");
const week = read("../src/work-orders/WeekParts.tsx");
const closeOut = read("../src/work-orders/CloseOutSheet.tsx");
const report = read("../src/requests/ReportProblemSheet.tsx");
const thread = read("../src/comments/Thread.tsx");
const composer = thread.slice(
  thread.indexOf("function ComposerSheet("),
  thread.indexOf("export function PhoneRequesterMessages("),
);
const tops = detentTopsOf(844, 47);

describe("detent sheet detents (#824 G1)", () => {
  it("opens at half; at the largest text sizes, at full", () => {
    assert.equal(openDetentOf(false), "half");
    assert.equal(openDetentOf(true), "full");
    assert.match(
      sheet,
      /const opening = openDetentOf\(fontScale >= largeTextScale\);/,
    );
  });

  it("stops full under the status bar and half at 50% of the window", () => {
    assert.deepEqual(tops, { full: 55, half: 422, closed: 844 });
    // Half shows the lower 50% of the window.
    assert.equal(tops.closed - tops.half, 844 / 2);
    assert.equal(detentTopsOf(915, 24).half, 458);
    // A short window never puts half above full.
    assert.equal(detentTopsOf(60, 47).half, 55);
  });

  it("follows the finger 1:1, never above full or below closed", () => {
    assert.equal(sheetTopOf(300, tops), 300);
    assert.equal(sheetTopOf(10, tops), tops.full);
    assert.equal(sheetTopOf(900, tops), tops.closed);
    assert.match(
      sheet,
      /top\.set\(sheetTopOf\(start\.get\(\) \+ e\.translationY, tops\)\)/,
    );
  });

  it("drops the scrim in as it rises to half", () => {
    assert.equal(scrimOf(tops.closed, tops), 0);
    assert.equal(scrimOf(tops.half, tops), 1);
    assert.equal(scrimOf(tops.full, tops), 1);
    assert.equal(scrimOf(633, tops), 0.5);
  });
});

describe("detent sheet drags only from the top of its content (#824 G1)", () => {
  const drag = (
    dx: number,
    dy: number,
    detent: "half" | "full",
    atTop: boolean,
  ) => sheetDragOf({ dx, dy, detent, atTop });

  it("waits until the drag is past 12pt (spacing.md)", () => {
    assert.equal(DRAG_LOCK, 12);
    assert.equal(DRAG_LOCK, spacing.md);
    assert.match(
      read("../src/shell/detent-sheet.ts"),
      /export const DRAG_LOCK = spacing\.md;/,
    );
    assert.equal(drag(0, 12, "half", true), "wait");
    assert.equal(drag(0, 13, "half", true), "sheet");
  });

  it("at half, any upright drag moves the sheet", () => {
    assert.equal(drag(0, -30, "half", true), "sheet");
    assert.equal(drag(0, 30, "half", false), "sheet");
    assert.match(sheet, /scrollEnabled: detent === "full"/);
  });

  it("at full, a drag down moves it only with the content at its top", () => {
    assert.equal(drag(0, 30, "full", true), "sheet");
    // A drag from scrolled content scrolls.
    assert.equal(drag(0, 30, "full", false), "other");
    // Up scrolls the content.
    assert.equal(drag(0, -30, "full", true), "other");
  });

  it("leaves a sideways drag to the control under it (slide to complete)", () => {
    assert.equal(drag(30, 10, "half", true), "other");
    assert.equal(drag(-30, 30, "full", true), "other");
  });

  it("starts by hand from the touch and reads the content's offset", () => {
    assert.match(sheet, /manualActivation: true/);
    assert.match(
      sheet,
      /if \(drag === "sheet"\) GestureStateManager\.activate\(e\.handlerTag\);\s+else if \(drag === "other"\) GestureStateManager\.fail\(e\.handlerTag\);/,
    );
    assert.match(
      sheet,
      /onScroll: \(event\) => atTop\.set\(event\.nativeEvent\.contentOffset\.y <= 0\)/,
    );
  });
});

describe("detent sheet release (#824 G1)", () => {
  const release = (top: number, velocityY = 0) =>
    sheetReleaseOf({ top, velocityY, tops });
  const travel = tops.closed - tops.half;

  it("lands on the nearest detent", () => {
    assert.equal(release(200), "full");
    assert.equal(release(300), "half");
    assert.equal(release(tops.half + 10), "half");
  });

  it("closes past 45% of its travel below half, or at 500px/s down", () => {
    assert.equal(motion.springs.sheet.dismissOffset, 0.45);
    assert.equal(motion.springs.sheet.dismissVelocityPxPerS, 500);
    assert.equal(release(tops.half + 0.44 * travel), "half");
    assert.equal(release(tops.half + Math.ceil(0.45 * travel)), "close");
    assert.equal(release(tops.half + 20, 500), "close");
    assert.equal(release(tops.half + 20, 499), "half");
  });

  it("a flick above half goes on to the detent it points at", () => {
    assert.equal(release(150, 600), "half");
    assert.equal(release(400, -600), "full");
  });

  it("lands with the sheet spring and no overshoot, or a 200ms fade under Reduce Motion", () => {
    assert.deepEqual(landingOf("sheet", false), {
      kind: "spring",
      duration: motion.springs.sheet.duration,
      dampingRatio: motion.springs.sheet.dampingRatio,
      overshootClamping: true,
    });
    assert.deepEqual(landingOf("sheet", true), { kind: "fade", duration: 200 });
    assert.match(sheet, /const landing = landingOf\("sheet", reduceMotion\);/);
    // Reduce Motion: the drag still tracks, then fades in where it lands.
    assert.match(
      sheet,
      /top\.set\(y\);\s+shown\.set\(0\);\s+shown\.set\(withTiming\(1, \{ duration: landing\.duration \}\)\);/,
    );
  });

  it("gives a Light haptic on a detent change, not on every release", () => {
    assert.match(
      sheet,
      /if \(next !== at\.current\) \{\s+void impactAsync\(ImpactFeedbackStyle\.Light\)/,
    );
  });
});

describe("detent sheet buttons and keyboard (#824 G1)", () => {
  it("makes the grabber a button: Show all fields, then Show fewer fields", () => {
    assert.equal(detentSheet.showAll, "Show all fields");
    assert.equal(detentSheet.showFewer, "Show fewer fields");
    assert.match(
      sheet,
      /accessibilityRole="button"\s+accessibilityLabel=\{spokenText\(\s*detent === "half" \? words\.showAll : words\.showFewer,\s*\)\}/,
    );
    // A sheet says those unless it names its own, as one with no fields does.
    assert.match(sheet, /\n {2}words = copy,\n/);
    assert.match(sheet, /onPress=\{toggle\}/);
  });

  it("gives screen readers expand and collapse actions", () => {
    assert.match(sheet, /\{ name: "expand", label: words\.showAll \}/);
    assert.match(sheet, /\{ name: "collapse", label: words\.showFewer \}/);
    assert.match(
      sheet,
      /accessibilityState=\{\{ expanded: detent === "full" \}\}/,
    );
    assert.match(sheet, /accessibilityViewIsModal/);
  });

  it("goes full when a field is focused, and half lets the keyboard go", () => {
    assert.match(sheet, /if \(keyboard \|\| full\) goNow\.current\("full"\);/);
    assert.match(sheet, /if \(next === "half"\) Keyboard\.dismiss\(\);/);
  });

  it("closes on Back (Android predictive back) and the scrim, as Cancel does", () => {
    assert.match(sheet, /onRequestClose=\{\(\) => go\("close"\)\}/);
    assert.match(sheet, /onPress=\{\(\) => go\("close"\)\}/);
    assert.match(sheet, /<GestureHandlerRootView style=\{styles\.fill\}>/);
  });

  it("on Android, has the planner's WeekOptionsSheet scrim and top corners", () => {
    // The scrim: the scheme's own, as WeekOptionsSheet's backdrop.
    assert.match(week, /<SheetScrim/);
    assert.match(
      sheet,
      /style=\{\[styles\.fill, \{ backgroundColor: shadows\[scheme\]\.scrim \}\]\}/,
    );
    // The top corners: radius.sheet, as WeekOptionsSheet's card.
    assert.match(
      week,
      /card: \{\s+borderTopLeftRadius: radius\.sheet,\s+borderTopRightRadius: radius\.sheet,/,
    );
    assert.match(
      sheet,
      /androidCorners: \{\s+borderTopLeftRadius: radius\.sheet,\s+borderTopRightRadius: radius\.sheet,/,
    );
    assert.match(sheet, /platform === "android" && styles\.androidCorners/);
    // An app-drawn Modal, no new dependency.
    assert.match(
      sheet,
      /<Modal\s+visible=\{!away\}\s+onDismiss=\{over\}\s+transparent/,
    );
    assert.doesNotMatch(sheet, /@expo\/ui/);
  });

  it("keeps the draft on every close: Back, the scrim, a drag and Cancel all end in onClose", () => {
    // Drawn and closed in sheet-leaves-first-1362.test.ts.
    assert.match(
      sheet,
      /closed\.current = onClose;[\s\S]*const over = \(\) => \{\s+closed\.current\(\);/,
    );
    assert.match(sheet, /else over\(\);/);
    assert.match(sheet, /land\(tops\.closed, finish\);/);
  });

  it("asks before it leaves and stays when told no", () => {
    assert.match(
      sheet,
      /if \(to === "close" && \(mayClose\?\.\(\) \?\? true\)\)/,
    );
    assert.match(sheet, /const next = to === "close" \? at\.current : to;/);
  });
});

describe("the three sheets use it (#824 G1)", () => {
  it("Close-out: Cancel and Back leave the sheet, then keep what was typed", () => {
    assert.match(
      closeOut,
      /const cancel = \(\) => \{\s+keepTyped\(\);\s+onClose\(\);/,
    );
    assert.match(closeOut, /useBack\(leave\);/);
    assert.match(closeOut, /label=\{words\.cancel\}\s+onPress=\{leave\}/);
    assert.match(
      closeOut,
      /<DetentSheet\s+ref=\{sheetRef\}\s+full=\{picking !== null && !ios\}\s+mayClose=\{mayClose\}\s+onClose=\{cancel\}/,
    );
    assert.match(closeOut, /<SheetScrollView\s+ref=\{scroll\}/);
  });

  it("Report a problem: kept unless it is sending, and its text kept unsent", () => {
    assert.match(report, /mayClose=\{\(\) => !busy\.current\}/);
    assert.match(report, /onClose=\{onClose\}/);
    assert.match(
      report,
      /label=\{workOrderCopy\.cancel\}\s+tone="neutral"\s+onPress=\{close\}/,
    );
    assert.match(report, /reportDrafts\.get\(draftKey\) \?\? ""/);
    assert.match(report, /reportDrafts\.drop\(draftKey\);\s+onClose\(\);/);
    assert.match(report, /<SheetScrollView/);
  });

  it("Comments: Cancel leaves, the text is kept, sending drops it", () => {
    assert.match(
      composer,
      /label=\{t\("mobile\.comments\.cancel"\)\}\s+onPress=\{leave\}/,
    );
    assert.match(composer, /onClose=\{close\}/);
    assert.match(
      composer,
      /useState\(kept\?\.body \?\? edit\?\.body \?\? ""\)/,
    );
    assert.match(
      composer,
      /const purchaseAttachment = recording\?\.uri \?\? photos\[0\];\s+if \(purchasePhoto && purchaseAttachment\) \{[\s\S]*?if \(problem\) setProblem\(problem\);\s+else sent\(\);\s+return;/,
    );
    assert.equal((composer.match(/\bsent\(\);/g) ?? []).length, 3);
    assert.doesNotMatch(composer, /<Modal/);
  });
});

describe("sheet drafts (#824 G1)", () => {
  it("keeps one draft per place and drops it on send", () => {
    const drafts = sheetDrafts<string>();
    drafts.keep("a", "Leak at the pump seal");
    drafts.keep("b", "Belt squeal");
    assert.equal(drafts.get("a"), "Leak at the pump seal");
    drafts.drop("a");
    assert.equal(drafts.get("a"), undefined);
    assert.equal(drafts.get("b"), "Belt squeal");
  });
});

describe("a detent sheet keeps its pinned action above the keyboard (#824 G1)", () => {
  it("pads its own content by the keyboard's height", () => {
    assert.match(
      sheet,
      /const keyboardInset = useSheetKeyboardInset\(ios, height\)/,
    );
    assert.match(sheet, /const ios = platform === "ios"/);
    assert.match(sheet, /paddingBottom: sheetPaddingOf\(/);
    assert.match(
      sheet,
      /followSheetKeyboardTop\(Keyboard, ios, setKeyboardTop\)/,
    );
    assert.match(sheet, /formSheetKeyboardInset\(height, keyboardTop\)/);
  });

  it("wraps no sheet in a KeyboardAvoidingView, which measures from the sheet's top", () => {
    // Inside the sheet it under-pads by the sheet's offset and the
    // keyboard covers Slide to complete (verifier FAIL on #919).
    for (const [name, file] of [
      ["Close-out", closeOut.slice(closeOut.indexOf("const body = ("))],
      ["Report a problem", report.slice(report.indexOf("<DetentSheet"))],
      ["Comments", thread.slice(thread.indexOf("<DetentSheet ref={sheet}"))],
    ] as const)
      assert.doesNotMatch(
        file.slice(0, file.indexOf("</DetentSheet>") + 1 || undefined),
        /<KeyboardAvoidingView/,
        name,
      );
  });
});
