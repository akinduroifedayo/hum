import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type NativePlatform, nativeType, spacing } from "@hum/tokens";
import type { Node } from "yoga-layout";
import {
  backBar,
  barText,
  chevronOnly,
  frostedBack,
  largeTextScale,
  pill,
  screenBarPillLayout,
  syncPillWidth,
  touchTarget,
} from "../src/shell/layout.ts";
import {
  type BackStep,
  backFace,
  backPillWidth,
  backStep,
} from "../src/sites/back-step.ts";
import { bar } from "../src/sites/copy.ts";
import {
  box,
  type Frame,
  flat,
  frame,
  type Style,
  stylesOf,
  type Text,
  text,
} from "./yoga-style.ts";

// Every shared phone header, laid out by Yoga with the shipped styles
// (#672 #673 #655): ScreenBar as a screen and as a sheet, SheetHeader inline,
// stacked and full screen, and the back pill, on iPhone and Android, at 1×,
// 1.5× and 2×, with short and long words. Each builder below mirrors its
// component's JSX in `sites/ui.tsx` (and `TextButton` in `auth/ui.tsx`);
// the styles are read from those files as shipped.
//
// The iPhone back pill steps down (the design lead's ruling on #717): the app
// measures the bar, its end and the words with onLayout and hands those
// widths to `backStep`; here Yoga lays the bar out once, the same widths go to
// `backStep`, and the bar is laid out again with the step it picked.
//
// What Yoga can't see, left for the device runs: text gravity inside a
// stretched box, real glyph widths and line heights, ellipsis rendering,
// hitSlop hit-testing, the frame drawn before onLayout reports, the long-press
// back menu, and VoiceOver or TalkBack focus order.

const ui = stylesOf("sites/ui.tsx");
const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const auth = stylesOf("auth/ui.tsx");
const style = (sheet: Record<string, Style>, name: string): Style => {
  const found = sheet[name];
  assert.ok(found, `no style ${name}`);
  return found;
};
const s = (name: string) => style(ui, name);

const WIDTH: Record<NativePlatform, number> = { ios: 375, android: 412 };
const SCALES = [1, largeTextScale, 2];
const WORDS = {
  short: "Drawing",
  long: "North Wing Plant Room Level 3 Mechanical Services Riser Cupboard",
};
const PILL = { label: "Offline · 3 waiting", word: "Offline" };

const size = (p: NativePlatform, role: keyof (typeof nativeType)["ios"]) =>
  nativeType[p][role].size;

interface Control {
  name: string;
  node: Node;
  /** The drawn size, when the design fixes it. */
  chrome?: number;
  /** The smallest the touch area may be, each way. */
  hit: number;
  /** How far the touch area reaches past the drawn box. */
  slop?: number;
}

const slop = (frostedBack.hit - frostedBack.height) / 2;

function barIcon(name: string): Control {
  const node = box(s("barIcon"), [box({ width: 24, height: 24 })]);
  return { name, node, chrome: touchTarget.android.size, hit: 48 };
}

interface Back extends Control {
  /** The pill's words, or null for the chevron alone (and on Android). */
  label: Text | null;
  /** What the label wants on one line: the parent's name or `Back`. */
  shown: string | null;
}

/** `BackControl` at one step: the parent's name, `Back`, or the chevron. */
function backControl(
  p: NativePlatform,
  fs: number,
  parent: string,
  step: BackStep = "parent",
): Back {
  if (p !== "ios") return { ...barIcon("back"), label: null, shown: null };
  const icon = box({ width: frostedBack.chevron, height: frostedBack.chevron });
  const shown = backFace(chevronOnly(p, fs) ? "chevron" : step, parent).shown;
  if (shown === null)
    return {
      name: "back",
      node: box(s("round"), [icon]),
      chrome: frostedBack.height,
      hit: frostedBack.hit,
      slop,
      label: null,
      shown,
    };
  // No line clamp: the label wraps rather than ellipsize if it is squeezed,
  // which the tests below catch as a width short of its natural one.
  const words = backWords(p, fs, shown);
  return {
    name: "back",
    node: box(s("frosted"), [icon, words.node]),
    chrome: frostedBack.height,
    hit: frostedBack.hit,
    slop,
    label: words,
    shown,
  };
}

const backWords = (p: NativePlatform, fs: number, words: string) =>
  text(s("backLabel"), {
    chars: words.length,
    size: size(p, "body-large"),
    scale: Math.min(fs, barText.maxScale.ios),
  });

function more(p: NativePlatform): Control {
  if (p !== "ios") return barIcon("more");
  const icon = box({ width: frostedBack.chevron, height: frostedBack.chevron });
  return {
    name: "more",
    node: box(s("round"), [icon]),
    chrome: frostedBack.height,
    hit: frostedBack.hit,
    slop,
  };
}

function barButton(p: NativePlatform, fs: number, label: string): Control {
  const words = text(
    {},
    {
      chars: label.length,
      size: size(p, "body-large"),
      scale: Math.min(fs, barText.maxScale[p]),
    },
  );
  const node = box(
    flat(s("barButton"), s("toStart"), { minHeight: touchTarget[p].size }),
    [words.node],
  );
  return { name: label, node, hit: touchTarget[p].size };
}

function textButton(
  p: NativePlatform,
  fs: number,
  label: string,
  align: "center" | "end",
): Control {
  const words = text(
    {},
    { chars: label.length, size: size(p, "body"), scale: fs },
  );
  const node = box(
    flat(
      style(auth, "textButton"),
      { minHeight: touchTarget[p].size },
      style(auth, align === "center" ? "middle" : "end"),
    ),
    [words.node],
  );
  return { name: label, node, hit: touchTarget[p].size };
}

interface Header {
  root: Node;
  title: Text | null;
  controls: Control[];
  /** One row: the title sits beside the controls. */
  inline: boolean;
  /** The bar's own box: the screen width, inside its caller's padding. */
  bar: Frame;
  /** ScreenBar's back pill and the step it was laid out at. */
  back?: Back;
  step?: BackStep;
  /** The sync pill, on a screen's bar. */
  pill?: Node;
}

/**
 * `ScreenBar`: a screen's bar (back to `parent`, `title`, sync pill, More) or
 * a sheet's (Cancel, `title`, Save), `width` wide.
 */
function screenBar(
  p: NativePlatform,
  fs: number,
  kind: "screen" | "sheet",
  parent: string,
  title: string | null = parent,
  width: number = WIDTH[p],
): Header {
  const ios = p === "ios";
  const sheet = kind === "sheet";
  const layout = sheet
    ? null
    : screenBarPillLayout({
        platform: p,
        fontScale: fs,
        windowWidth: width,
        action: "",
        trailing: true,
        pillLabel: PILL.label,
        pillWord: PILL.word,
        back: parent,
        title,
      });
  const titleType = ios || sheet ? "title-section" : "title-page";
  const draw = (step: BackStep) => {
    const start = sheet
      ? ios
        ? barButton(p, fs, "Cancel")
        : barIcon("close")
      : backControl(p, fs, parent, step);
    const shown =
      title !== null && (!layout || layout.title)
        ? text(
            flat(
              s("titleFill"),
              ios ? s("centre") : sheet ? s("sheetTitle") : s("androidTitle"),
            ),
            {
              chars: title.length,
              size: size(p, titleType),
              scale: ios ? 1 : fs,
              lines: 1,
            },
          )
        : null;
    const end: Control[] = [];
    const endNodes: Node[] = [];
    let pillNode: Node | undefined;
    if (layout) {
      const label = layout.pill === "full" ? PILL.label : PILL.word;
      pillNode = box({
        width: syncPillWidth(p, fs, label),
        height: pill.height,
        flexShrink: pill.shrink,
      });
      endNodes.push(pillNode);
    }
    if (sheet) {
      const save = barButton(p, fs, "Save");
      end.push(save);
      endNodes.push(box(s("actionSlot"), [save.node]));
    } else {
      const control = more(p);
      end.push(control);
      endNodes.push(control.node);
    }
    const endNode = box(
      flat(
        ios ? flat(s("iosSide"), s("end")) : s("androidEnd"),
        layout && s("inlineStatus"),
      ),
      endNodes,
    );
    // useBackStep's hidden words, at their natural width.
    const words = (chars: number, role: "body-large" | "title-section") =>
      text({}, { chars, size: size(p, role), scale: 1 });
    const measured =
      ios && !sheet
        ? {
            parent: words(parent.length, "body-large"),
            back: words(
              (backFace("back", parent).shown ?? "").length,
              "body-large",
            ),
            title: shown && title ? words(title.length, "title-section") : null,
          }
        : null;
    const root = box(
      flat(ios ? s("iosBar") : s("androidBar"), {
        paddingTop: ios ? 0 : spacing.sm,
        width,
      }),
      [
        box(ios ? s("iosLead") : {}, [start.node]),
        shown?.node ?? box(s("titleFill")),
        endNode,
        ...(measured
          ? [
              box(
                s("measure"),
                [measured.parent, measured.back, measured.title]
                  .filter((t): t is Text => t !== null)
                  .map((t) => t.node),
              ),
            ]
          : []),
      ],
    );
    root.calculateLayout(width, undefined);
    const header: Header = {
      root,
      title: shown,
      controls: [start, ...end],
      inline: true,
      bar: { x: 0, y: 0, width, height: frame(root).height },
      ...(pillNode ? { pill: pillNode } : {}),
    };
    if (!sheet) {
      header.back = start as Back;
      header.step = step;
    }
    return { header, endNode, measured };
  };
  const first = draw("parent");
  if (sheet || !ios) return first.header;
  // What useBackStep's onLayout handlers report: the row inside its
  // padding, the end slot, and the hidden words.
  const inset = (s("iosBar").paddingHorizontal as number) * 2;
  const seen = first.measured as NonNullable<typeof first.measured>;
  const step = backStep({
    bar: frame(first.header.root).width - inset,
    end: frame(first.endNode).width,
    title: seen.title ? frame(seen.title.node).width : 0,
    parent: frame(seen.parent.node).width,
    back: frame(seen.back.node).width,
    lead: backBar.lead.minWidth,
    alone: chevronOnly(p, fs),
  });
  return draw(step).header;
}

/** `SheetHeader` as one caller draws it, `caller` being its `style`. */
function sheetHeader(
  p: NativePlatform,
  fs: number,
  fullScreen: boolean,
  caller: Style,
  words: string,
): Header {
  const large = fs >= largeTextScale;
  const android = fullScreen && p !== "ios";
  const stacked = !android && large;
  const title = text(
    flat(s("sheetHeaderTitle"), stacked && ui.sheetHeaderTitleStacked),
    { chars: words.length, size: size(p, "title-section"), scale: fs },
  );
  const controls = android
    ? [barIcon("close")]
    : [textButton(p, fs, "Cancel", large ? "end" : "center")];
  const children = controls.map((c) => c.node);
  const root = android
    ? box(
        flat(s("sheetHeader"), caller, s("sheetHeaderAndroid"), {
          width: WIDTH[p],
        }),
        [...children, title.node],
      )
    : box(
        flat(s("sheetHeader"), stacked && s("sheetHeaderStacked"), caller, {
          width: WIDTH[p],
        }),
        [title.node, ...children],
      );
  root.calculateLayout(WIDTH[p], undefined);
  return {
    root,
    title,
    controls,
    inline: !stacked,
    bar: { x: 0, y: 0, width: WIDTH[p], height: frame(root).height },
  };
}

/** The callers of `SheetHeader` that pass it a style, and how. */
const callers = [
  ["work-orders/WorkOrdersScreen.tsx", "sheetHead", true], // reason sheets
  ["work-orders/AddOtherCostSheet.tsx", "header", true],
  ["cost/CorrectOtherCostSheet.tsx", "header", true],
  ["work-orders/PartsRequired.tsx", "sheetHead", true], // reserve and move
  ["work-orders/PartKit.tsx", "sheetHead", true],
  ["parts/ShortagePurchaseScreen.tsx", "sheetHead", true],
  ["asset-types/NewTypeSheet.tsx", "bar", true], // the drawing picker
  ["locations/MovePicker.tsx", "sheetHead", false],
  ["people/AddPersonSheet.tsx", "sheetHead", false],
] as const;

interface Variant {
  name: string;
  header: () => Header;
}

const variants: Variant[] = [];
for (const p of ["ios", "android"] as const)
  for (const fs of SCALES)
    for (const [length, words] of Object.entries(WORDS)) {
      const at = `${p} ${fs}× ${length}`;
      for (const kind of ["screen", "sheet"] as const)
        variants.push({
          name: `ScreenBar ${kind} · ${at}`,
          header: () => screenBar(p, fs, kind, words),
        });
      for (const [file, name, fullScreen] of callers)
        variants.push({
          name: `SheetHeader ${file} · ${at}`,
          header: () =>
            sheetHeader(p, fs, fullScreen, style(stylesOf(file), name), words),
        });
    }

const centre = (f: Frame) => f.y + f.height / 2;
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

describe("shared phone headers, laid out by Yoga (#672 #673 #655)", () => {
  it("keeps an iPhone sheet's title and Cancel a margin off its sides (#1121)", () => {
    const off: string[] = [];
    for (const fs of SCALES)
      for (const words of Object.values(WORDS))
        for (const [file, name, fullScreen] of callers) {
          const caller = style(stylesOf(file), name);
          const h = sheetHeader("ios", fs, fullScreen, caller, words);
          const title = frame(h.title?.node ?? h.root);
          const cancel = frame(h.controls[0]?.node ?? h.root);
          // At large text Cancel's words sit on the margin and only its touch
          // padding reaches past it.
          const reach = fs >= largeTextScale ? spacing.sm : 0;
          if (
            title.x < spacing.lg - 0.5 ||
            title.x + title.width > WIDTH.ios - spacing.lg + 0.5 ||
            cancel.x + cancel.width > WIDTH.ios - spacing.lg + reach + 0.5
          )
            off.push(`${file} ${fs}×`);
        }
    assert.deepEqual(off, []);
  });

  it("centres a one-row title's glyphs on the controls beside it", () => {
    const off: string[] = [];
    for (const v of variants) {
      const h = v.header();
      if (!h.inline || !h.title) continue;
      const box = frame(h.title.node);
      // Text draws its lines from the top of its box (Android's gravity), so
      // a box stretched taller than its lines puts the glyphs high.
      const glyphs = box.y + h.title.measured() / 2;
      for (const c of h.controls) {
        const want = centre(frame(c.node));
        if (!near(glyphs, want))
          off.push(
            `${v.name}: title glyphs at y=${glyphs}, ${c.name} at ${want}`,
          );
      }
    }
    assert.deepEqual(off, []);
  });

  it("keeps every control and the title inside the bar", () => {
    const out: string[] = [];
    for (const v of variants) {
      const h = v.header();
      const parts = [
        ...h.controls.map((c) => [c.name, frame(c.node)] as const),
        ...(h.title ? [["title", frame(h.title.node)] as const] : []),
      ];
      for (const [name, f] of parts)
        if (f.x < h.bar.x - 0.5 || f.x + f.width > h.bar.x + h.bar.width + 0.5)
          out.push(`${v.name}: ${name} spans x=${f.x}..${f.x + f.width}`);
    }
    assert.deepEqual(out, []);
  });

  it("holds each control's drawn size and touch area", () => {
    const wrong: string[] = [];
    for (const v of variants)
      for (const c of v.header().controls) {
        const f = frame(c.node);
        if (c.chrome !== undefined && !near(f.height, c.chrome))
          wrong.push(
            `${v.name}: ${c.name} drawn ${f.height} tall, not ${c.chrome}`,
          );
        const reach = c.slop ?? 0;
        if (f.height + reach * 2 < c.hit - 0.01)
          wrong.push(`${v.name}: ${c.name} touch ${f.height + reach * 2} tall`);
      }
    assert.deepEqual(wrong, []);
  });

  it("stacks Cancel above a full-width title from 1.5×", () => {
    const wrong: string[] = [];
    for (const v of variants) {
      const h = v.header();
      if (h.inline || !h.title) continue;
      const title = frame(h.title.node);
      const cancel = frame((h.controls[0] as Control).node);
      if (cancel.y + cancel.height > title.y + 0.5)
        wrong.push(`${v.name}: Cancel not above the title`);
      const inner = h.bar.width - spacing.lg * 2;
      if (!near(title.width, inner) || !near(title.x, spacing.lg))
        wrong.push(`${v.name}: title at x=${title.x}, ${title.width} wide`);
      if (cancel.x + cancel.width < h.bar.width - spacing.lg - 0.5)
        wrong.push(`${v.name}: Cancel not at the end`);
    }
    assert.deepEqual(wrong, []);
  });

  it("puts the Android full-screen dialog's × 4dp in, its title on the 72dp keyline", () => {
    for (const [file, name, fullScreen] of callers) {
      if (!fullScreen) continue;
      for (const fs of SCALES) {
        const h = sheetHeader(
          "android",
          fs,
          true,
          style(stylesOf(file), name),
          WORDS.short,
        );
        assert.equal(frame((h.controls[0] as Control).node).x, 4, file);
        assert.equal(frame((h.title as Text).node).x, 72, file);
      }
    }
  });

  it("models a title row the verifier measured: the drawing picker at 1×", () => {
    const h = sheetHeader(
      "android",
      1,
      true,
      style(stylesOf("asset-types/NewTypeSheet.tsx"), "bar"),
      WORDS.short,
    );
    const title = frame((h.title as Text).node);
    const close = frame((h.controls[0] as Control).node);
    assert.equal(close.height, 48);
    assert.ok(
      near(title.y, (48 - (h.title as Text).line) / 2),
      `title at y=${title.y}`,
    );
  });
});

// The design lead's ruling on #717 ("iPhone back label vs. inline title"):
// like the native back button, the title wins. The pill steps from the
// parent's name to `‹ Back`, then to the chevron alone (the AX1 state); its
// label never ellipsizes, the title tail-truncates only once back is the
// chevron alone, and More and the sync pill never leave the bar.
const PARENTS = { short: "Plant", long: WORDS.long };
const TITLES = {
  short: "Notifications",
  long: "Schedule changes for this week",
};

describe("the iPhone back pill gives way to the title (#717 ruling)", () => {
  const iosBars: { name: string; header: () => Header }[] = [];
  for (const fs of SCALES)
    for (const [pk, parent] of Object.entries(PARENTS))
      for (const [tk, title] of Object.entries(TITLES))
        for (const width of [320, 375, 430])
          iosBars.push({
            name: `ios ${fs}× ${width}pt · ${pk} parent, ${tk} title`,
            header: () => screenBar("ios", fs, "screen", parent, title, width),
          });

  it("keeps the title on the bar beside a long parent name", () => {
    const h = screenBar("ios", 1, "screen", WORDS.long, TITLES.short);
    const title = frame((h.title as Text).node);
    assert.ok(title.width > 0, `title ${title.width} wide`);
    assert.ok(
      near(title.width, (h.title as Text).natural) ||
        title.width > (h.title as Text).natural,
      `title ${title.width} wide, wants ${(h.title as Text).natural}`,
    );
  });

  it("never ellipsizes the back label; the title truncates only beside the chevron alone", () => {
    const wrong: string[] = [];
    for (const v of iosBars) {
      const h = v.header();
      const back = h.back as Back;
      if (back.label) {
        const got = frame(back.label.node).width;
        if (got < back.label.natural - 0.5)
          wrong.push(
            `${v.name}: "${back.shown}" ${got} of ${back.label.natural}`,
          );
      }
      if (!h.title) continue;
      const title = frame(h.title.node);
      if (title.width <= 0) wrong.push(`${v.name}: title squeezed to 0`);
      if (title.width < h.title.natural - 0.5 && h.step !== "chevron")
        wrong.push(`${v.name}: title cut beside the ${h.step} step`);
    }
    assert.deepEqual(wrong, []);
  });

  it("draws the back label without a line clamp", () => {
    const code = source("sites/ui.tsx");
    const control = code.slice(
      code.indexOf("export function BackControl("),
      code.indexOf("export function MoreControl("),
    );
    const label = control.slice(control.indexOf("<HumText"));
    const tag = label.slice(0, label.indexOf(">"));
    assert.doesNotMatch(tag, /\blines=|numberOfLines|ellipsizeMode/);
  });

  it("steps parent → Back → chevron as the bar narrows", () => {
    for (const title of Object.values(TITLES)) {
      const seen: BackStep[] = [];
      for (let width = 600; width >= 240; width -= 2) {
        const step = screenBar("ios", 1, "screen", "Mechanical", title, width)
          .step as BackStep;
        if (seen.at(-1) !== step) seen.push(step);
      }
      assert.deepEqual(seen, ["parent", "back", "chevron"], title);
    }
  });

  it("keeps More and the sync pill inside the bar at every step", () => {
    const out: string[] = [];
    for (const v of iosBars) {
      const h = v.header();
      const edge = h.bar.width - spacing.lg;
      const parts = [
        ["more", frame((h.controls[1] as Control).node)],
        ["pill", frame(h.pill as Node)],
        ["back", frame((h.back as Back).node)],
      ] as const;
      for (const [name, f] of parts)
        if (f.x < spacing.lg - 0.5 || f.x + f.width > edge + 0.5)
          out.push(
            `${v.name} (${h.step}): ${name} spans ${f.x}..${f.x + f.width}`,
          );
    }
    assert.deepEqual(out, []);
  });

  it("says Back to the parent at every step, and shows Back at the middle one", () => {
    const parent = WORDS.long;
    for (const step of ["parent", "back", "chevron"] as const)
      assert.equal(backFace(step, parent).spoken, bar.backTo(parent));
    assert.equal(backFace("parent", parent).shown, parent);
    assert.equal(backFace("back", parent).shown, bar.back);
    assert.equal(backFace("chevron", parent).shown, null);
    assert.equal(bar.back, "Back");
    assert.equal(bar.backTo("Plant"), "Back to Plant");
    const code = source("sites/ui.tsx");
    const control = code.slice(
      code.indexOf("export function BackControl("),
      code.indexOf("export function MoreControl("),
    );
    assert.match(control, /label=\{face\.spoken\}/);
    assert.match(control, /largeContentTitle=\{label\}/);
  });
});

describe("backStep, the pure step choice (#717 ruling)", () => {
  // A 343pt row, a 100pt end: 343 - 100 - 16 = 227pt for back and title.
  const at = (title: number, parent: number, back = 37) =>
    backStep({ bar: 343, end: 100, title, parent, back, lead: 72 });

  it("keeps the parent's name while it fits beside the whole title", () => {
    assert.equal(backPillWidth(100), 144);
    assert.equal(backPillWidth(null), frostedBack.height);
    assert.equal(at(83, 100), "parent"); // 144 + 83 = 227
    assert.equal(at(84, 100), "back");
  });

  it("then shows Back, then the chevron alone", () => {
    assert.equal(at(146, 100), "back"); // 81 + 146 = 227
    assert.equal(at(147, 100), "chevron");
    assert.equal(at(400, 100), "chevron");
  });

  it("reserves the leading slot's minimum", () => {
    // A 10pt name makes a 54pt pill, but the slot is 72pt wide.
    assert.equal(at(155, 10), "parent"); // 72 + 155 = 227
    assert.equal(at(156, 10), "chevron");
    assert.equal(
      backStep({ bar: 343, end: 100, title: 156, parent: 10, back: 37 }),
      "parent",
    );
  });

  it("shows the chevron alone from AX1, whatever the room", () => {
    assert.equal(
      backStep({ bar: 999, end: 0, title: 0, parent: 1, back: 1, alone: true }),
      "chevron",
    );
  });
});
