import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type NativePlatform, nativeType, spacing } from "@hum/tokens";
import type { Node } from "yoga-layout";
import {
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
// What Yoga can't see, left for the device runs: text gravity inside a
// stretched box, real glyph widths and line heights, ellipsis rendering,
// hitSlop hit-testing, and VoiceOver or TalkBack focus order.

const ui = stylesOf("sites/ui.tsx");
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

function backControl(p: NativePlatform, fs: number, label: string): Control {
  if (p !== "ios") return barIcon("back");
  const icon = box({ width: frostedBack.chevron, height: frostedBack.chevron });
  if (chevronOnly(p, fs))
    return {
      name: "back",
      node: box(s("round"), [icon]),
      chrome: frostedBack.height,
      hit: frostedBack.hit,
      slop,
    };
  const words = text(s("backLabel"), {
    chars: label.length,
    size: size(p, "body-large"),
    scale: Math.min(fs, barText.maxScale.ios),
    lines: 1,
  });
  return {
    name: "back",
    node: box(s("frosted"), [icon, words.node]),
    chrome: frostedBack.height,
    hit: frostedBack.hit,
    slop,
  };
}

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
}

/** `ScreenBar`: a screen's bar (back, title, sync pill, More) or a sheet's. */
function screenBar(
  p: NativePlatform,
  fs: number,
  kind: "screen" | "sheet",
  words: string,
): Header {
  const ios = p === "ios";
  const sheet = kind === "sheet";
  const layout = sheet
    ? null
    : screenBarPillLayout({
        platform: p,
        fontScale: fs,
        windowWidth: WIDTH[p],
        action: "",
        trailing: true,
        pillLabel: PILL.label,
        pillWord: PILL.word,
        back: words,
      });
  const start = sheet
    ? ios
      ? barButton(p, fs, "Cancel")
      : barIcon("close")
    : backControl(p, fs, words);
  const title =
    !layout || layout.title
      ? text(
          flat(
            s("titleFill"),
            ios ? s("centre") : sheet ? s("sheetTitle") : s("androidTitle"),
          ),
          {
            chars: words.length,
            size: size(p, ios || sheet ? "title-section" : "title-page"),
            scale: ios ? 1 : fs,
            lines: 1,
          },
        )
      : null;
  const end: Control[] = [];
  const endNodes: Node[] = [];
  if (layout) {
    const label = layout.pill === "full" ? PILL.label : PILL.word;
    endNodes.push(
      box({
        width: syncPillWidth(p, fs, label),
        height: pill.height,
        flexShrink: pill.shrink,
      }),
    );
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
  const root = box(
    flat(ios ? s("iosBar") : s("androidBar"), {
      paddingTop: ios ? 0 : spacing.sm,
      width: WIDTH[p],
    }),
    [
      box(ios ? s("iosLead") : {}, [start.node]),
      title?.node ?? box(s("titleFill")),
      box(
        flat(
          ios ? flat(s("iosSide"), s("end")) : s("androidEnd"),
          layout && s("inlineStatus"),
        ),
        endNodes,
      ),
    ],
  );
  root.calculateLayout(WIDTH[p], undefined);
  return {
    root,
    title,
    controls: [start, ...end],
    inline: true,
    bar: { x: 0, y: 0, width: WIDTH[p], height: frame(root).height },
  };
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
