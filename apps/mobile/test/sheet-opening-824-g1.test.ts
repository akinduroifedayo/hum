import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as model from "../src/shell/detent-sheet.ts";
import { detentTopsOf } from "../src/shell/detent-sheet.ts";
import {
  copy,
  draftKey,
  draftsFor,
  fieldLabel,
  ipadMini,
  lastLineOf,
  type Phone,
  type Platform,
  partsOf,
  phones,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";

// #824 G1, design ruling (issue #824, comment 7653206868): a sheet opens
// where its first field shows. A kept draft opens it at full. With no draft
// it opens at half only when half shows the first field whole above the
// pinned action, and otherwise at full; it decides before it shows, so it
// never shows at half and then goes full, under Reduce Motion too. Half
// stays a detent. Close-out's first field is its capture row.

type Opening = {
  large: boolean;
  kept: boolean;
  fieldBottom: number | null;
  barHeight: number;
  tops: model.DetentTops;
};
// The decision, read from the module so each case below fails on its own
// until it is there.
const decide = (opening: Opening, rule?: boolean): model.Detent => {
  const openingDetentOf = (
    model as unknown as {
      openingDetentOf?: (o: Opening, rule?: boolean) => model.Detent;
    }
  ).openingDetentOf;
  assert.equal(typeof openingDetentOf, "function", "no openingDetentOf");
  return (openingDetentOf as (o: Opening, rule?: boolean) => model.Detent)(
    opening,
    rule,
  );
};

// An iPhone 17's detents: half's top at 437, so half shows 437pt; a docked
// bar 104pt tall leaves 333pt above it.
const tops = detentTopsOf(874, 62);
const room = tops.closed - tops.half - 104;
const at = (fieldBottom: number | null, more: Partial<Opening> = {}) => ({
  large: false,
  kept: false,
  fieldBottom,
  barHeight: 104,
  tops,
  ...more,
});

describe("where a sheet opens: the decision (#824 G1)", () => {
  it("opens at half when half shows the first field whole above the bar", () => {
    assert.equal(room, 333);
    assert.equal(decide(at(room)), "half");
    assert.equal(decide(at(120)), "half");
  });

  it("opens at full when half can't show the first field whole", () => {
    assert.equal(decide(at(room + 0.5)), "full");
    assert.equal(decide(at(387)), "full");
  });

  it("opens at full at the largest text sizes, as before", () => {
    assert.equal(decide(at(120, { large: true })), "full");
  });

  it("opens a kept draft at full, even where half would show it", () => {
    assert.equal(decide(at(120, { kept: true })), "full");
    assert.equal(decide(at(null, { kept: true })), "full");
  });

  it("opens a sheet with no first field (Comments) at half, as before", () => {
    assert.equal(decide(at(null)), "half");
    assert.equal(decide(at(null, { large: true })), "full");
  });

  it("is one rule, on by default, that flips back to half-first", () => {
    const rule = (model as Record<string, unknown>).HALF_SHOWS_FIRST_FIELD;
    assert.equal(rule, true);
    // Flipped: half again wherever the text size allows, field or not.
    assert.equal(decide(at(387), false), "half");
    assert.equal(decide(at(387, { large: true }), false), "full");
    assert.equal(decide(at(387, { kept: true }), false), "full");
    const source = readFileSync(
      new URL("../src/shell/detent-sheet.ts", import.meta.url),
      "utf8",
    );
    assert.match(source, /export const HALF_SHOWS_FIRST_FIELD = true;/);
    assert.match(source, /halfShowsFirstField = HALF_SHOWS_FIRST_FIELD/);
  });
});

const draft = "Belt slipping on the drive\nSqueal at start-up";

/** Opens Report a problem, types the draft and cancels: the draft is kept. */
const keptDraft = (platform: Platform) => {
  const drafts = draftsFor();
  const first = reportScene({ platform, fontScale: 1, drafts });
  first.show();
  if (first.detent() === "half") first.grabber();
  first.focus(fieldLabel);
  first.keyboardUp();
  first.type(draft);
  first.blur();
  first.keyboardDown();
  first.press(copy.cancel);
  assert.equal(first.closed(), 1, "Cancel closed the sheet");
  assert.equal(drafts.get(draftKey), draft, "the draft is kept");
  return drafts;
};

/** The sheet was never drawn where it shows at half. */
const neverShownAtHalf = (s: Scene, phone: Phone) => {
  const half = detentTopsOf(phone.height, phone.topInset).half;
  const shown = s.placed().filter((p) => p.opacity > 0);
  assert.ok(shown.length > 0, "the sheet showed");
  for (const p of shown)
    assert.notEqual(p.top, half, "the sheet showed at half on its way");
};

/** What's wrong? shows whole between the header and the docked bar. */
const fieldShows = (s: Scene) => {
  const p = partsOf(s.show());
  const field = s.at(p.field);
  const header = s.at(p.header);
  const bar = s.at(p.bar);
  assert.ok(
    field.y >= header.y + header.height - 0.5,
    `the field starts at ${field.y}, the header ends at ${header.y + header.height}`,
  );
  assert.ok(
    field.y + field.height <= bar.y + 0.5,
    `the field at ${field.y}–${field.y + field.height}, the docked bar starts at ${bar.y}`,
  );
  return { field, bar };
};

describe("Report a problem opens where What's wrong? shows (#824 G1)", () => {
  // Pixel 7 at standard text: half's top at 458, What's wrong? ends 413pt
  // below the sheet's top, under the 92pt bar that docks at 823.
  for (const reduceMotion of [false, true])
    it(`opens at full on a Pixel 7 at standard text, never at half first${reduceMotion ? ", under Reduce Motion" : ""}`, () => {
      const s = reportScene({
        platform: "android",
        fontScale: 1,
        reduceMotion,
      });
      s.show();
      assert.equal(s.detent(), "full");
      assert.equal(s.scrollEnabled(), true, "the body scrolls at full");
      neverShownAtHalf(s, phones.android);
      fieldShows(s);
      // Half stays a detent: the grabber takes it there and back.
      s.grabber();
      assert.equal(s.detent(), "half");
      s.grabber();
      assert.equal(s.detent(), "full");
    });

  // iPhone 17 at standard text: half's top at 437, What's wrong? ends 399pt
  // below the sheet's top, under the 104pt bar that docks at 770, so it opens
  // at full too.
  it("opens at full on an iPhone 17 at standard text, never at half first", () => {
    const s = reportScene({ platform: "ios", fontScale: 1 });
    s.show();
    assert.equal(s.detent(), "full");
    neverShownAtHalf(s, phones.ios);
    fieldShows(s);
  });

  // An iPad mini upright: half's top at 567 shows 566pt, so What's wrong?
  // (ending 399pt below the sheet's top) shows whole above the 90pt bar.
  it("still opens at half where half shows What's wrong? whole", () => {
    const s = reportScene({ platform: "ios", fontScale: 1, phone: ipadMini });
    s.show();
    assert.equal(s.detent(), "half");
    assert.equal(s.scrollEnabled(), false, "the body doesn't scroll at half");
    const shown = s.placed().filter((p) => p.opacity > 0);
    const last = shown[shown.length - 1];
    assert.equal(
      last?.top,
      detentTopsOf(ipadMini.height, ipadMini.topInset).half,
    );
    fieldShows(s);
  });

  for (const platform of ["ios", "android"] as const)
    it(`reopens a kept draft at full, the draft whole: ${platform}`, () => {
      const drafts = keptDraft(platform);
      const s = reportScene({ platform, fontScale: 1, drafts });
      const drawn = s.show();
      assert.equal(s.detent(), "full");
      neverShownAtHalf(s, phones[platform]);
      const { field, bar } = fieldShows(s);
      const line = lastLineOf(drawn);
      assert.ok(line.y >= field.y, "the typed line is in the field");
      assert.ok(
        line.y + line.height <= bar.y + 0.5,
        `the draft's last line ends at ${line.y + line.height}, the bar starts at ${bar.y}`,
      );
    });
});

describe("the sheets that open where a first field shows (#824 G1)", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");

  it("Report a problem: What's wrong? is its first field, a kept draft opens full", () => {
    const report = read("../src/requests/ReportProblemSheet.tsx");
    assert.match(report, /<SheetFirstField[\s\S]*?<TextInput/);
    assert.match(report, /kept=\{/);
  });

  // Close-out isn't drawn here (its scene would be the whole close-out); its
  // capture row is the first field it opens around.
  it("Close-out: its capture row is its first field", () => {
    const closeOut = read("../src/work-orders/CloseOutSheet.tsx");
    assert.match(closeOut, /<SheetFirstField[^>]*>\s*<Attachments/);
    assert.match(closeOut, /kept=\{/);
  });

  it("Comments has no first field and opens as it did", () => {
    const thread = read("../src/comments/Thread.tsx");
    assert.doesNotMatch(thread, /SheetFirstField|firstField/);
  });
});
