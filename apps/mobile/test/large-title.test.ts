import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { nativeType } from "@hum/tokens";
import {
  largeTextScale,
  recordTextMaxScale,
  rootTitleMaxScale,
  titleWordFloor,
  titleWordMinScale,
} from "../src/shell/layout.ts";
import { type Drawn, render, type World } from "./render-bar.ts";

// #676: every phone page title is one `LargeTitle` (shell/ui.tsx), rendered
// here as shipped (render-bar.ts). Below 1.5× it is one plain header text;
// from 1.5× each word is its own unit that shrinks to fit before it may wrap
// mid-word, so `AI settings` never breaks inside `settings`. Each title role
// keeps its cap (Ink on #783): root large titles 1.5×, record titles 2×.
// #821: a main tab's root title is the `large-title` role (38pt / 36sp); a
// pushed page or record's is `title-page` (28pt / 26sp).
//
// What node can't see, left for the batched iPhone run: real glyph widths,
// iOS's shrink-to-fit itself, and the onTextLayout line count that picks the
// mid-word fallback.

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const world = (fontScale: number): World => ({
  platform: "ios",
  fontScale,
  width: 375,
  sync: { kind: "synced", ago: "just-now" },
});

const title = (fontScale: number, text: string, more = {}) =>
  render(world(fontScale), "shell/ui.tsx", "LargeTitle", () => ({
    text,
    kind: "record",
    ...more,
  })).at(-1) as Drawn;

const texts = (d: Drawn) => d.parts.filter((p) => p.type === "HumText");
/** The words a person sees: not the hidden copies a word measures with. */
const shown = (d: Drawn) =>
  texts(d).filter((p) => p.props.accessible !== false);
const said = (p: Drawn["parts"][number]) =>
  ([] as unknown[]).concat(p.props.children).join("");

const TITLES = ["AI settings", "Assets", "Work orders", "People", "Today"];

describe("LargeTitle (#676)", () => {
  it("below 1.5× is one header text, capped at the record title's 2×", () => {
    for (const scale of [1, 1.2, largeTextScale - 0.01])
      for (const text of TITLES) {
        const d = title(scale, text);
        const all = texts(d);
        assert.equal(all.length, 1, `${text} at ${scale}×: one text`);
        const [only] = all as [Drawn["parts"][number]];
        assert.equal(said(only), text);
        assert.equal(only.props.accessibilityRole, "header");
        assert.equal(only.props.maxScale, recordTextMaxScale);
        assert.notEqual(only.props.adjustsFontSizeToFit, true);
      }
  });

  it("from 1.5× draws one unit per word, each on one line and capped at 2×", () => {
    for (const scale of [largeTextScale, 2, 2.4, 3.1])
      for (const text of TITLES) {
        const d = title(scale, text);
        const words = shown(d);
        assert.deepEqual(
          words.map(said),
          text.split(" "),
          `${text} at ${scale}×: a unit per word`,
        );
        for (const word of words) {
          assert.equal(word.props.maxScale, recordTextMaxScale);
          assert.equal(word.props.adjustsFontSizeToFit, true);
          assert.equal(word.props.minimumFontScale, titleWordMinScale);
          assert.ok(word.props.lines, `${said(word)} keeps its line`);
        }
      }
  });

  it("from 1.5× one header carries the whole title for a screen reader", () => {
    const d = title(3.1, "AI settings");
    const headers = d.parts.filter(
      (p) => p.props.accessibilityRole === "header",
    );
    assert.equal(headers.length, 1);
    const [header] = headers as [Drawn["parts"][number]];
    assert.equal(header.type, "View");
    assert.equal(header.props.accessible, true);
    assert.equal(header.props.accessibilityLabel, "AI settings");
    for (const copy of texts(d).filter((p) => p.props.accessible === false))
      assert.equal(copy.props.importantForAccessibility, "no");
  });

  it("measures each word at the floor, so it wraps mid-word only past it", () => {
    const d = title(3.1, "AI settings");
    const copies = texts(d).filter((p) => p.props.accessible === false);
    assert.deepEqual(copies.map(said), ["AI", "settings"]);
    for (const copy of copies)
      assert.equal(copy.props.maxScale, titleWordFloor(3.1));
  });

  it("takes another cap where a title role keeps one", () => {
    const d = title(3.1, "Today", { maxScale: 1.5 });
    for (const word of shown(d)) assert.equal(word.props.maxScale, 1.5);
    for (const copy of texts(d).filter((p) => p.props.accessible === false))
      assert.equal(copy.props.maxScale, titleWordFloor(3.1, 1.5));
  });
});

describe("LargeTitle's kind sets its size (#821)", () => {
  const types = (d: Drawn) => [...new Set(texts(d).map((p) => p.props.type))];
  it("draws a root title in the large-title role and a pushed one in title-page", () => {
    for (const scale of [1, largeTextScale, 3.1]) {
      assert.deepEqual(types(title(scale, "Assets", { kind: "root" })), [
        "large-title",
      ]);
      assert.deepEqual(types(title(scale, "Main Pump Bay")), ["title-page"]);
    }
  });

  it("is 38pt / 36sp at a root and 28pt / 26sp on a pushed page", () => {
    for (const [platform, root, record] of [
      ["ios", 38, 28],
      ["android", 36, 26],
    ] as const) {
      const size = (kind: string) => {
        const d = render(
          { ...world(1), platform },
          "shell/ui.tsx",
          "LargeTitle",
          () => ({ text: "Work orders", kind }),
        ).at(-1) as Drawn;
        const type = (texts(d)[0] as Drawn["parts"][number]).props
          .type as keyof (typeof nativeType)["ios"];
        return nativeType[platform][type].size;
      };
      assert.equal(size("root"), root);
      assert.equal(size("record"), record);
    }
  });
});

describe("titleWordFloor (#676)", () => {
  it("shrinks the capped size to titleWordMinScale, never below 1×", () => {
    assert.equal(titleWordFloor(3.1), recordTextMaxScale * titleWordMinScale);
    assert.equal(titleWordFloor(1.8), 1.8 * titleWordMinScale);
    assert.equal(titleWordFloor(1.5), 1.5 * titleWordMinScale);
    assert.equal(titleWordFloor(1.2), 1);
    assert.equal(titleWordFloor(3.1, 1.5), 1.5 * titleWordMinScale);
    assert.equal(titleWordFloor(3.1, 1.2), 1);
  });
});

// Each page title, the words it shows, as the screen passes them, and its role.
const PAGE_TITLES: Record<string, { text: RegExp; role: "root" | "record" }> = {
  "ai/AiSettingsScreen.tsx": { text: /text=\{aiCopy\.title\}/, role: "record" },
  "work-orders/TodayScreen.tsx": {
    text: /text=\{t\("mobile\.work-orders\.TodayScreen\.TodayScreen"\)\}/,
    role: "root",
  },
  "shell/PhoneShell.tsx": { text: /text=\{title\}/, role: "root" },
  "people/PeopleScreen.tsx": {
    text: /text=\{peopleScreen\.title\}/,
    role: "record",
  },
  "locations/AssetsTab.tsx": { text: /text=\{title\}/, role: "record" },
  "work-orders/RecordTop.tsx": {
    text: /text=\{unbroken\(title\)\}/,
    role: "record",
  },
  "work-orders/WorkOrdersScreen.tsx": {
    text: /text=\{words\.activity\}/,
    role: "record",
  },
};

describe("page titles go through LargeTitle (#676)", () => {
  it("root large titles stop at 1.5×, under the record title's 2×", () => {
    assert.equal(rootTitleMaxScale, 1.5);
    assert.ok(rootTitleMaxScale < recordTextMaxScale);
  });

  for (const [file, { text, role }] of Object.entries(PAGE_TITLES))
    it(`${file}: its title is a LargeTitle at the ${role} cap`, () => {
      const code = source(file);
      assert.doesNotMatch(code, /type="large-title"/);
      const uses = [...code.matchAll(/<LargeTitle\b[\s\S]*?\/>/g)].map(
        ([use]) => use,
      );
      assert.ok(
        uses.some((use) => text.test(use)),
        `${file}: <LargeTitle ${text} />`,
      );
      for (const use of uses)
        if (role === "root") {
          assert.match(use, /kind="root"/);
          assert.match(use, /maxScale=\{rootTitleMaxScale\}/);
        } else {
          assert.match(use, /kind="record"/);
          assert.doesNotMatch(use, /maxScale/);
        }
    });

  it("Android People draws its large title once the bar drops its own (1.5×)", () => {
    const code = source("people/PeopleScreen.tsx");
    assert.match(
      code,
      /\{ios \|\| !barShowsTitle\(platform, fontScale\) \? \(/,
    );
  });

  it("PhoneShell has no one-word special case and Work orders no copy of its own", () => {
    assert.doesNotMatch(source("shell/PhoneShell.tsx"), /oneWord/);
    const orders = source("work-orders/WorkOrdersScreen.tsx");
    assert.doesNotMatch(orders, /function (RecordTitle|TitleWord)\b/);
  });

  it("no title scale token is left over", () => {
    const tokens = readFileSync(
      new URL("../../../packages/tokens/src/tokens.ts", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(tokens, /largeTitleMaxScale/);
  });
});
