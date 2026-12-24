import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { nativeType, phoneSizes, phoneType } from "@hum/tokens";
import { flagCopy } from "../src/flags/copy.ts";
import {
  flagTipLook,
  flagTipNoteScale,
  type LeadReport,
  leadOn,
} from "../src/flags/tip.ts";
import { assetPageOrder } from "../src/locations/record-page.ts";
import { touchTarget } from "../src/shell/layout.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { frame, stylesOf } from "./yoga-style.ts";

// #979 (look sweep F-C): the first-run flag tip at large text. DESIGN.md ›
// Asset Page & Asset Forms (#53) › The tip at large text:
//   1. up to 200% the bubble stays, anchored to the flag;
//   2. from 200% it is a tray-fill note in the page, under the primary action
//      and above Details | Activity;
//   3. at any size a tip never leaves the safe area, always shows its title
//      and close, and never covers the page's primary action;
//   4. close removes the note and the page moves up; it never shows again.
// The bubble is drawn unseen first and placed only where rule 3 holds; where
// it doesn't fit, the tip is the note at any size.

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const ASSET = "Packaging Line Conveyor CV-12";
const TITLE = flagCopy.flagNotInHum;
const BODY = flagCopy.tipBody(ASSET, "Line 3");

// iPhone 17 (402pt wide, 62pt top inset) and Pixel 7 (412dp, 24dp status).
const PHONES = [
  { platform: "ios", width: 402 },
  { platform: "android", width: 412 },
] as const;
// RN's iOS steps up to AX5, and Android's 200%.
const SCALES = [1, 1.353, 1.5, 1.786, 2, 2.143, 2.643, 3.571];

const worldOf = (
  platform: "ios" | "android",
  width: number,
  fontScale: number,
): World => ({
  platform,
  fontScale,
  width,
  sync: { kind: "synced", ago: "just-now" },
});

describe("where the flag tip goes (rules 1 to 3)", () => {
  it("is the note from 200% text, whatever the room", () => {
    assert.equal(flagTipNoteScale, 2);
    for (const fontScale of [2, 2.143, 2.643, 3.571])
      assert.equal(
        flagTipLook({
          fontScale,
          bubble: { top: 500 },
          lead: { bottom: 200 },
          safeTop: 62,
        }),
        "note",
        `${fontScale}×`,
      );
  });

  it("below 200%, waits for the bubble and the primary action to be measured", () => {
    for (const fontScale of [1, 1.5, 1.786, 1.99]) {
      assert.equal(
        flagTipLook({
          fontScale,
          bubble: null,
          lead: { bottom: 200 },
          safeTop: 62,
        }),
        "measuring",
      );
      assert.equal(
        flagTipLook({
          fontScale,
          bubble: { top: 500 },
          lead: undefined,
          safeTop: 62,
        }),
        "measuring",
      );
    }
  });

  it("below 200%, is the bubble only when it clears the safe area and the primary action", () => {
    const at = (bubble: number, lead: number | null) =>
      flagTipLook({
        fontScale: 1.786,
        bubble: { top: bubble },
        lead: lead === null ? null : { bottom: lead },
        safeTop: 62,
      });
    assert.equal(at(500, 300), "bubble");
    assert.equal(at(300, 300), "bubble", "touching is not covering");
    assert.equal(at(299, 300), "note", "over the primary action");
    assert.equal(at(61, null), "note", "past the safe area");
    assert.equal(at(62, null), "bubble", "a page with no primary action");
  });
});

describe("the primary action is measured for the page now showing", () => {
  // Verifier finding (#984, 7655623075): the Assets list reports "no primary
  // action"; opening an asset with Report a problem must not reuse it, or the
  // bubble shows against the safe area alone and then flips to the note.
  const list: LeadReport = { page: null, frame: null };
  const reported: LeadReport = { page: "a-12", frame: { bottom: 300 } };
  it("ignores another page's report until this page measures", () => {
    assert.equal(leadOn(undefined, "a-12"), undefined);
    assert.equal(leadOn(list, "a-12"), undefined);
    assert.equal(leadOn(reported, "a-13"), undefined);
    assert.deepEqual(leadOn(reported, "a-12"), { bottom: 300 });
    assert.equal(leadOn({ page: "a-13", frame: null }, "a-13"), null);
  });

  it("so a bubble that would cover the primary action never shows, not even once", () => {
    const look = (report: LeadReport) =>
      flagTipLook({
        fontScale: 1.786,
        bubble: { top: 250 },
        lead: leadOn(report, "a-12"),
        safeTop: 62,
      });
    assert.equal(look(list), "measuring", "the list's report is stale here");
    assert.equal(look(reported), "note");
  });
});

// The bubble as shipped, laid out by Yoga (render-bar.ts).
const announced: string[] = [];
const started: number[] = [];
const Animated = {
  View: "View",
  Value: class {
    interpolate() {
      return 0;
    }
  },
  timing: () => ({
    start: () => started.push(1),
    stop: () => {},
  }),
};
const bubbleExtra = (
  platform: "ios" | "android",
  fontScale: number,
): Record<string, unknown> => ({
  Animated,
  useShell: () => ({
    colors: new Proxy({}, { get: () => "#000" }),
    scheme: "light",
    platform,
    fontScale,
    reduceMotion: false,
    motion: { fadeDuration: 1, settle: { popover: { enter: 1 } } },
  }),
  easeOut: 0,
  Svg: "View",
  Path: "View",
  flagCopy,
  AccessibilityInfo: {
    announceForAccessibility: (said: string) => announced.push(said),
  },
});

const named = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
/** The bubble's own view: the one that reports its layout. */
const bubbleOf = (d: Drawn) => {
  const found = d.parts.find(
    (p) => typeof p.type !== "function" && p.props.onLayout,
  );
  assert.ok(found, "the bubble's view");
  return found;
};

describe("the bubble is drawn unseen until it is placed", () => {
  for (const { platform, width } of PHONES)
    it(`${platform}: hidden, silent and still while measuring; seen once placed`, () => {
      announced.length = 0;
      started.length = 0;
      const frames: unknown[] = [];
      const m = mount(
        worldOf(platform, width, 1.786),
        "shell/PhoneShell.tsx",
        "FlagTip",
        bubbleExtra(platform, 1.786),
      );
      const props = (shown: boolean) => () => ({
        title: TITLE,
        body: BODY,
        bottom: 96,
        shown,
        onFrame: (frame: unknown) => frames.push(frame),
        onClose: () => {},
      });
      const measuring = m.show(props(false)).at(-1) as Drawn;
      const root = bubbleOf(measuring);
      assert.equal(root.props.pointerEvents, "none");
      assert.equal(root.props.accessibilityElementsHidden, true);
      assert.equal(root.props.importantForAccessibility, "no-hide-descendants");
      assert.equal(announced.length, 0, "nothing said while measuring");
      assert.equal(started.length, 0, "no fade while measuring");
      assert.equal(typeof root.props.onLayout, "function");
      assert.ok(frames.length > 0, "the bubble reports where it sits");
      assert.deepEqual(Object.keys(frames[0] as object), ["top"]);

      const placed = m.show(props(true)).at(-1) as Drawn;
      const shown = bubbleOf(placed);
      assert.equal(shown.props.pointerEvents, "box-none");
      assert.notEqual(shown.props.accessibilityElementsHidden, true);
      assert.deepEqual(announced, [`${TITLE}. ${BODY}`]);
      assert.equal(started.length, 1);
    });

  it("is taller than an iPhone 17 at AX3 (the F-C capture), so it can't stay a bubble there", () => {
    const m = mount(
      worldOf("ios", 402, 2.643),
      "shell/PhoneShell.tsx",
      "FlagTip",
      bubbleExtra("ios", 2.643),
    );
    const d = m
      .show(() => ({
        title: TITLE,
        body: BODY,
        bottom: 96,
        shown: false,
        onFrame: () => {},
        onClose: () => {},
      }))
      .at(-1) as Drawn;
    const height = bubbleOf(d).node.getComputedLayout().height;
    // 874pt tall, 62 top inset, the bubble's bottom 96 above the screen edge.
    assert.ok(874 - 96 - height < 62 + 120, `${height}pt leaves no room`);
  });
});

// The note as shipped (rule 2 and 4).
const noteExtra = (
  platform: "ios" | "android",
  fontScale: number,
): Record<string, unknown> => ({
  useShell: () => ({
    colors: new Proxy({}, { get: () => "#000" }),
    scheme: "light",
    platform,
    fontScale,
    type: phoneType[platform],
  }),
  flagCopy,
  AccessibilityInfo: {
    announceForAccessibility: (said: string) => announced.push(said),
  },
});

const said = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(said).join("")
    : typeof children === "string"
      ? children
      : "";

describe("from 200% the tip is a note in the page", () => {
  const pageInset = Number(
    stylesOf("locations/AssetsTab.tsx").inset?.paddingHorizontal,
  );
  for (const { platform, width } of PHONES)
    for (const fontScale of SCALES.filter((s) => s >= 2))
      it(`${platform} ${fontScale}×: flag, title, whole sentence and a close at the top right`, () => {
        announced.length = 0;
        let closed = 0;
        const d = mount(
          worldOf(platform, width - 2 * pageInset, fontScale),
          "locations/AssetsTab.tsx",
          "FlagTipNote",
          noteExtra(platform, fontScale),
          ["auth/ui.tsx"],
        )
          .show(() => ({
            title: TITLE,
            body: BODY,
            onClose: () => {
              closed++;
            },
          }))
          .at(-1) as Drawn;
        const texts = d.parts.filter((p) => named(p.type) === "HumText");
        const words = texts.map((p) => said(p.props.children));
        assert.deepEqual(words, [TITLE, BODY], "title first, nothing cut");
        for (const t of texts)
          assert.equal(t.props.lines, undefined, "no line clamp");
        const icons = d.parts.filter((p) => named(p.type) === "Icon");
        assert.equal(icons[0]?.props.name, "flag");

        const note = d.parts.find(
          (p) =>
            named(p.type) === "View" &&
            Object.assign({}, ...[p.props.style].flat(9)).borderRadius ===
              phoneSizes.card.radius,
        );
        assert.ok(note, "the notice's card");
        const close = d.parts.find((p) => named(p.type) === "Press");
        assert.ok(close, "a close");
        assert.equal(close.props.label, flagCopy.close);
        // The words are read as one; the close is outside them, or the
        // screen reader couldn't reach it.
        const group = d.parts.find((p) => p.props.accessibilityLiveRegion);
        assert.equal(group?.props.accessible, true);
        assert.ok(!group?.kids.includes(close.node), "close reachable");
        const box = frame(close.node);
        const slop = close.props.hitSlop as number;
        assert.ok(
          box.width + 2 * slop >= touchTarget[platform].size &&
            box.height + 2 * slop >= touchTarget[platform].size,
          `close target ${box.width + 2 * slop}`,
        );
        // Top right: the close sits in the note's padding corner (16 and 12,
        // and the hairline border), and its reach stays inside the note.
        const n = frame(note.node);
        const pad = phoneSizes.panel.padding;
        const top = phoneSizes.row.paddingVertical;
        assert.ok(Math.abs(box.y - n.y - top) <= 1, `at the top: ${box.y}`);
        assert.ok(
          Math.abs(n.x + n.width - pad - (box.x + box.width)) <= 1,
          `at the right: ${box.x + box.width} of ${n.width}`,
        );
        assert.ok(slop <= top, "its reach stays inside the note");

        const [titleText, bodyText] = texts;
        assert.ok(titleText && bodyText);
        const heading = frame(titleText.node);
        const body = frame(bodyText.node);
        if (platform === "ios" && fontScale === 3.571) {
          // Core Text measures "equipment" at 5125pt in the shipped
          // Geist_600SemiBold.ttf at 1000pt, including kerning.
          const wordWidth = 5.125 * nativeType.ios.body.size * fontScale;
          assert.ok(
            heading.width >= wordWidth,
            `AX5 heading has ${heading.width}pt; equipment needs ${wordWidth.toFixed(2)}pt`,
          );
        }
        const flag = icons[0];
        assert.ok(flag);
        const flagBox = frame(flag.node);
        const closeBox = frame(close.node);
        assert.ok(heading.y >= flagBox.y + flagBox.height);
        assert.ok(heading.y >= closeBox.y + closeBox.height + slop);
        assert.ok(Math.abs(heading.width - (n.width - 2 * (pad + 1))) <= 1);
        assert.deepEqual([heading.x, heading.width], [body.x, body.width]);
        assert.ok(d.parts.indexOf(bodyText) < d.parts.indexOf(close));
        assert.ok(body.y + body.height <= frame(note.node).y + n.height);

        (close.props.onPress as () => void)();
        assert.equal(closed, 1);
        assert.deepEqual(announced, [`${TITLE}. ${BODY}`]);
      });
});

describe("the page order and the shell's wiring", () => {
  it("puts the tip under the primary action and above Details | Activity", () => {
    assert.deepEqual(
      [...assetPageOrder],
      ["nameplate", "exceptions", "lead", "tip", "strip", "tabs", "body"],
    );
    const tab = source("locations/AssetsTab.tsx");
    assert.match(
      tab,
      /tip: flagTip \? \(\s*<View style=\{styles\.inset\}>\s*<FlagTipNote \{\.\.\.flagTip\} \/>/,
    );
  });

  it("measures the primary action for the shell, or says there is none", () => {
    const tab = source("locations/AssetsTab.tsx");
    const lead = tab.slice(
      tab.indexOf("lead:"),
      tab.indexOf("strip: assetCost"),
    );
    assert.match(lead, /onLayout=\{measureLead\}/);
    assert.match(
      tab,
      /measureInWindow\(\(_x, y, _width, height\) =>\s*onLeadFrame\?\.\(\{ page: leadPage, frame: \{ bottom: y \+ height \} \}\)/,
    );
    assert.match(tab, /const leadPage = asset\?\.id \?\? null;/);
    // Each page reports again, with or without a primary action.
    assert.match(
      tab,
      /if \(hasLead\) measureLead\(\);\s*else onLeadFrame\?\.\(\{ page: leadPage, frame: null \}\);\s*\}, \[leadPage, hasLead/,
    );
  });

  it("draws the bubble only when it isn't the note, unseen until placed, and hands the note to the page", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /flagTipLook\(\{\s*fontScale,\s*bubble: bubbleFrame,\s*lead: leadFrame,\s*safeTop: topInset,\s*\}\)/,
    );
    assert.match(
      shell,
      /tipLook !== "note" \? \(\s*<FlagTip\s+shown=\{tipLook === "bubble"\}\s+onFrame=\{measureBubble\}/,
    );
    assert.match(shell, /flagTip=\{\s*tipShowing && tipLook === "note"/);
    assert.match(shell, /onLeadFrame=\{setLeadReport\}/);
    assert.match(
      shell,
      /const leadFrame = leadOn\(leadReport, assets\.asset\?\.id \?\? null\);/,
    );
  });

  it("keeps the one-time rule: seen when it first shows, either look", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /\/\/ Seen once shown: it never shows again for this person\.\s+tipMemory\.markSeen\(\);\s+setTip\("showing"\);/,
    );
    // Both looks close the same way.
    assert.equal(
      shell.match(
        /onClose: \(\) => setTip\("done"\)|onClose=\{\(\) => setTip\("done"\)\}/g,
      )?.length,
      2,
    );
  });
});
