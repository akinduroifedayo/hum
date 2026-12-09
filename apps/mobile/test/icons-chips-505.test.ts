import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// The #505 icons and chips bundle on phones (#638 #645 #646 #647 #674):
// DESIGN.md Hum accents › One primary action, Icons for every status and
// reason (`timer` marks a running timer; never a text glyph), the
// Asset-tag ID chip, Asset Page › Asset state pill, and People & Roles ›
// Locked badge.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** The source of `function name(` up to the next top-level function. */
function fn(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  const next = source.slice(start + 1).search(/\n(?:export )?function /);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
}

describe("one primary on the work order: Start timer (#638)", () => {
  const strip = fn(
    read("../src/work-orders/HoldSection.tsx"),
    "PhoneTimeStrip",
  );

  it("keeps the Marigold primary out of the Time worked strip", () => {
    assert.doesNotMatch(strip, /ctaPrimaryBg|ctaPrimaryFg/);
  });

  it("draws the strip's buttons with the secondary button look", () => {
    assert.match(strip, /buttonLook\(\s*colors,\s*scheme,\s*"secondary"/);
    const start = strip.indexOf('PhoneTimeStrip.label")');
    assert.ok(start > 0);
    const press = strip.slice(strip.lastIndexOf("<Press", start), start + 400);
    assert.match(press, /secondary\.backgroundColor/);
    assert.match(press, /secondary\.borderColor/);
  });
});

describe("a running timer shows the timer icon (#645)", () => {
  const strip = fn(
    read("../src/work-orders/HoldSection.tsx"),
    "PhoneTimeStrip",
  );
  const chip = read("../src/work-orders/StatusChip.tsx");

  it("defines a running-timer chip on the status chip primitive", () => {
    const running = fn(chip, "TimerRunningChip");
    assert.match(running, /icon="timer"/);
    assert.match(running, /<Chip\b/);
    assert.match(fn(chip, "StatusChip"), /<Chip\b/);
  });

  it("uses that chip for Running instead of cobalt text", () => {
    assert.match(strip, /<TimerRunningChip \/>/);
    assert.doesNotMatch(strip, /colors\.focus/);
  });
});

describe("planner overload uses the warning icon (#646)", () => {
  const planner = read("../src/work-orders/PlannerWeekScreen.tsx");

  it("draws no text triangle", () => {
    assert.equal(planner.includes("▲"), false);
  });

  it("leads the over-capacity line with the Hum warning icon", () => {
    assert.match(
      planner,
      /<Icon\s+name="warning"\s+size=\{iconSize\.compact\}\s+color=\{colors\.redlineText\}\s*\/>\s*<HumText type="meta" mono color=\{colors\.redlineText\}>\s*\{overCapacityText\(agenda\.day\.excessHours\)\}/,
    );
  });
});

describe("work order IDs use RecordTag (#647)", () => {
  it("chips the work order code in the asset cost rollup", () => {
    const row = fn(read("../src/cost/AssetCostRollup.tsx"), "GroupRow");
    assert.match(row, /<RecordTag code=\{group\.workOrder\.code\} \/>/);
  });

  it("chips the code in the Inbox's decided row and row code", () => {
    const inbox = read("../src/inbox/InboxTab.tsx");
    const decided = fn(inbox, "DecidedRow");
    assert.match(decided, /<RecordTag code=\{item\.record\.code\} \/>/);
    assert.doesNotMatch(decided, /item\.record\?\.code, lateName/);
    assert.match(fn(inbox, "RowCode"), /<RecordTag code=\{code\} \/>/);
    assert.match(
      fn(inbox, "RowCode"),
      /table === "work_order" \|\| table === "asset"/,
      "only work order and asset codes are tag chips, as on web",
    );
  });

  it("chips the code on the work order's reading list", () => {
    const list = fn(
      read("../src/documents/WorkOrderDocuments.tsx"),
      "ReadingListScreen",
    );
    assert.match(list, /<RecordTag code=\{code\} \/>/);
  });
});

describe("asset state chips keep their icons (#674)", () => {
  const details = read("../src/assets/AssetDetails.tsx");

  it("draws the asset state with the state pill, not a word-only Tag", () => {
    assert.doesNotMatch(details, /<Tag label=\{assetStateLabels/);
    assert.match(details, /<AssetStatePill state=\{asset\.state\} \/>/);
  });

  it("mirrors the web icon map (power, pause circle, box, archive)", () => {
    const pill = read("../src/assets/AssetStatePill.tsx");
    assert.match(pill, /in_service: "power"/);
    assert.match(pill, /out_of_service: "pause-circle"/);
    assert.match(pill, /in_storage: "cube"/);
    assert.match(pill, /retired: "archive"/);
    assert.match(pill, /size=\{13\}/);
    assert.match(pill, /borderRadius: radius\.sm/);
    assert.match(pill, /minHeight: 26/);
  });

  it("draws power and pause-circle from the web icon paths", () => {
    const icons = read("../src/shell/icons.tsx");
    const web = read("../../web/src/shell/Icon.tsx");
    assert.ok(web.includes('d="M12 3v8M6.5 6a8 8 0 1 0 11 0"'));
    assert.match(icons, /power: \{[^}]*"M12 3v8M6\.5 6a8 8 0 1 0 11 0"/);
    assert.match(
      icons,
      /"pause-circle": \{\s*shapes: \[\s*\{ circle: \[12, 12, 9\] \},\s*\{ d: "M9\.5 9v6M14\.5 9v6" \}/,
    );
  });
});

describe("People badges take the status chip shape (Locked badge)", () => {
  const ui = read("../src/people/ui.tsx");

  it("uses the 6px status radius, a hairline and 22pt height", () => {
    const style = ui.match(/\n {2}badge: \{[^}]*\}/);
    assert.ok(style, "no badge style");
    assert.match(style[0], /borderRadius: radius\.status/);
    assert.doesNotMatch(style[0], /radius\.pill/);
    assert.match(style[0], /borderWidth: StyleSheet\.hairlineWidth/);
    assert.match(style[0], /minHeight: 22/);
  });

  it("draws the hairline and 600 label in the Badge", () => {
    const badge = fn(ui, "Badge");
    assert.match(badge, /borderColor: colors\.hairline/);
    assert.match(badge, /style=\{styles\.badgeLabel\}/);
    assert.match(ui, /badgeLabel: \{ fontWeight: "600" \}/);
  });
});
