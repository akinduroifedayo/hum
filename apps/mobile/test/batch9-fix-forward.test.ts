import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Fix-forward for iPhone batch 9 (#505): the gaps the session found in #175,
// #282, #298 and #416, checked against DESIGN.md.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const messages = read("../../../packages/i18n/src/messages/en/mobile.ts");

describe("iPhone batch 9 fix-forward (#505)", () => {
  it("the main photo picker's primary says Use this photo (#298)", () => {
    // DESIGN.md › Asset picture: primary `Use this photo`.
    assert.match(
      messages,
      /"mobile\.assets\.copy\.assetCopy\.useMainPhoto": "Use this photo"/,
    );
  });

  it("the rate editor's date field says Applies from (#416)", () => {
    // DESIGN.md › Manage › Labour and cost: `Applies from` (today or later).
    assert.match(messages, /"mobile\.labour\.appliesFrom": "Applies from"/);
    const screen = read("../src/labour/LabourSettingsScreen.tsx");
    assert.match(screen, /t\("mobile\.labour\.appliesFrom"\)/);
    // The export period keeps From / Through.
    assert.match(screen, /label=\{t\("mobile\.labour\.from"\)\}/);
  });

  it("at large text the voice note time stays on the button's line (#282)", () => {
    // DESIGN.md › Recording waveform › 200% text and AX sizes: the button and
    // time stay on the first line, and the waveform takes the full width.
    const src = read("../src/work-orders/Attachments.tsx");
    const row = src.slice(src.indexOf("function RecordingRow"));
    const fill = row.indexOf("<View style={styles.fill}>");
    // #802: `banded` is `wave !== null && large`.
    const beside = row.indexOf("{banded ? (");
    assert.ok(beside > 0 && beside < fill, "time sits before the label column");
    assert.match(row, /style=\{styles\.timeBeside\}/);
    assert.match(row, /\{row\.playRestricted \|\| wave \? null : \(/);
  });

  it("the site and Locked line wraps at the largest text (#175)", () => {
    const src = read("../src/work-orders/PlannerWeekScreen.tsx");
    assert.match(
      src,
      /metaLine: \{\s*flexDirection: "row",\s*flexWrap: "wrap",/,
    );
    // The lock and its word are one shared piece (#1359), so they wrap together.
    assert.match(src, /<Tag icon="lock" label=\{weekCopy\.locked\} \/>/);
  });

  it("the keyboard takes the unlock sheet to the large detent (#175)", () => {
    // DESIGN.md › Unlock with a reason: on phone, the keyboard expands the
    // sheet to the large detent, with the actions pinned above the keyboard.
    const src = read("../src/work-orders/WeekParts.tsx");
    const dialog = src.slice(src.indexOf("export function WeekDialog"));
    assert.match(dialog, /const keyboard = useKeyboardShown\(\);/);
    assert.match(dialog, /keyboard && \[\s*styles\.cardLarge,/);
    assert.match(src, /cardLarge: \{ flex: 1, maxHeight: "100%" \}/);
    assert.match(src, /cardScrollLarge: \{ flex: 1 \}/);
  });
});
