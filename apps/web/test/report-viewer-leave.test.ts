import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type Stamp, screenStamp } from "../src/activity-return.ts";
import { createTraversal } from "../src/activity-traversal.ts";
import { createReportLeave } from "../src/reports/builder/report-leave.ts";

const settled = () => new Promise((resolve) => setImmediate(resolve));
const at = (idx: number): Stamp =>
  screenStamp(idx, "sample", "site", idx === 0 ? "home" : "reports");

/** A report being edited on entry 1, opened from Home on entry 0. */
function editing() {
  const saves: ((safe: boolean) => void)[] = [];
  const shown: number[] = [];
  const traversed: number[] = [];
  const dialog = { open: false };
  const leave = createReportLeave({
    save: () => new Promise((resolve) => saves.push(resolve)),
    ask: (asking) => {
      dialog.open = asking;
    },
  });
  const nav = createTraversal({
    traverse: (to) => traversed.push(to.idx),
    guarded: () => true,
    ask: (go, stay) => leave.start(go, stay),
    show: (to) => shown.push(to.idx),
  });
  nav.moved(at(1));
  const save = async (safe: boolean) => {
    saves.shift()?.(safe);
    await settled();
  };
  return { nav, leave, save, shown, traversed, dialog };
}

describe("browser Back from a report being edited", () => {
  it("shows the page before only once the save lands, and asks nothing", async () => {
    const { nav, save, shown, dialog } = editing();
    nav.popped(at(0));
    await settled();
    assert.deepEqual(shown, []);
    await save(true);
    assert.deepEqual(shown, [0]);
    assert.equal(dialog.open, false);
  });

  it("asks after a failed save, and Keep editing takes the tab back", async () => {
    const { nav, leave, save, shown, traversed, dialog } = editing();
    nav.popped(at(0));
    await save(false);
    assert.equal(dialog.open, true);
    leave.keep();
    assert.equal(dialog.open, false);
    assert.deepEqual(shown, []);
    assert.deepEqual(traversed, [1]);
  });

  it("stays when the tab comes forward again before the answer", async () => {
    const { nav, save, shown, dialog } = editing();
    nav.popped(at(0));
    nav.popped(at(1));
    await save(false);
    assert.equal(dialog.open, false);
    assert.deepEqual(shown, []);
  });
});

describe("the report pages in the Shell", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const shell = read("shell/Shell.tsx");
  const page = read("reports/viewer/ReportPage.tsx");
  const builder = read("reports/viewer/ReportAuthoringPage.tsx");
  const between = (text: string, start: string, end: string) => {
    const from = text.indexOf(start);
    assert.ok(from >= 0, start);
    const to = text.indexOf(end, from + start.length);
    assert.ok(to >= 0, end);
    return text.slice(from, to);
  };

  it("holds the Shell's moves, sign-out and site switch included", () => {
    assert.match(
      between(shell, "const guard = useCallback(", "asksBeforeLeaving("),
      /if \(reportLeaveGuard\.current\)\s+return reportLeaveGuard\.current\(/,
    );
    assert.match(
      between(shell, "guarded: () =>", "ask: (go, stay)"),
      /reportLeaveGuard\.current !== null/,
    );
    assert.match(
      shell,
      /onSignOut=\{\(\) => guard\(\(\) => leavePage\(onSignOut\)\)\}/,
    );
    assert.match(
      shell,
      /guard\(\(\) => leavePage\(\(\) => sites\.onSwitchSite\(id\)\)\)/,
    );
  });

  it("asks in one dialog, and says when a change was lost", () => {
    for (const [name, end] of [
      ["<ReportPage", "<ReportAuthoringPage"],
      ["<ReportAuthoringPage", "<ReportSnapshotPage"],
    ] as const) {
      const block = between(shell, name, end);
      assert.match(block, /leaveGuard=\{reportLeaveGuard\}/, name);
      assert.match(block, /onUnsaved=\{reportUnsaved\}/, name);
      assert.doesNotMatch(block, /onDirty/, name);
    }
    assert.match(page, /api: reports,\s+onUnsaved,/);
    assert.match(builder, /api: reports, onUnsaved \}/);
    assert.match(builder, /leaveGuard=\{leaveGuard\}/);
  });

  it("asks once: a move the report has settled isn't guarded again", () => {
    const authoring = between(
      shell,
      "<ReportAuthoringPage",
      "<ReportSnapshotPage",
    );
    assert.doesNotMatch(authoring, /guard\(/);
    assert.match(shell, /onOpenBuilder=\{\(id\) => showBuilder\(/);
  });

  it("holds the quick settings' own ways out", () => {
    assert.match(page, /onClose=\{\(\) => leaving\.leave\(onClose\)\}/);
    assert.match(
      page,
      /onOpenBuilder=\{\(\) => leaving\.leave\(onOpenBuilder\)\}/,
    );
    assert.match(page, /if \(leaveGuard\.current\) leaveGuard\.current\(go\);/);
    assert.match(page, /onClick=\{backToReport\}/);
    assert.doesNotMatch(page, /author\.leave\(\)/);
  });

  it("opens Ask's citation after the save without calling it unsaved", () => {
    assert.match(
      shell,
      /else if \(held && reportLeaveGuard\.current\)\s+void showAskedAfterReport\(asked\);\s+else if \(held\)/,
    );
    assert.match(
      between(shell, "const showAskedAfterReport", "\n  };"),
      /await askedStillStands\(/,
    );
  });
});
