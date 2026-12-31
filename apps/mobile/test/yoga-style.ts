import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as tokens from "@hum/tokens";
import ts from "typescript";
import Yoga, {
  Align,
  Display,
  Edge,
  FlexDirection,
  Gutter,
  Justify,
  MeasureMode,
  type Node,
  Overflow,
  PositionType,
  Wrap,
} from "yoga-layout";
import { askTriggerSize } from "../src/ask/session.ts";
import { fieldGap } from "../src/auth/look.ts";
import { STRIP_CELL_PADDING } from "../src/cost/strip.ts";
import * as layout from "../src/shell/layout.ts";
import { pinnedBar } from "../src/shell/pinned-bar-surface.ts";
import { skeletonBar } from "../src/shell/states-model.ts";

// React Native styles through Yoga, the engine React Native lays out with.
// `stylesOf` reads a component file's `StyleSheet.create` object as shipped,
// so a layout test runs the real values rather than a copy of them.

export type Style = Readonly<Record<string, unknown>>;
type Part = Style | false | null | undefined;

/** React Native's style array, flattened: later entries win. */
export const flat = (...parts: Part[]): Style =>
  Object.assign({}, ...parts.filter(Boolean));

/** A stand-in for names a stylesheet uses that no header style reads. */
const inert: unknown = new Proxy(() => inert, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => Number.NaN : inert),
  apply: () => inert,
});

/** `name = StyleSheet.create({...})` in `src/<file>`, evaluated. */
export function stylesOf(file: string, name = "styles"): Record<string, Style> {
  const path = new URL(`../src/${file}`, import.meta.url);
  const tree = ts.createSourceFile(
    file,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let found: ts.Expression | undefined;
  const walk = (n: ts.Node) => {
    if (
      ts.isVariableDeclaration(n) &&
      n.name.getText() === name &&
      n.initializer &&
      ts.isCallExpression(n.initializer) &&
      n.initializer.expression.getText() === "StyleSheet.create"
    )
      found = n.initializer.arguments[0];
    ts.forEachChild(n, walk);
  };
  walk(tree);
  assert.ok(found, `${file}: no ${name} = StyleSheet.create(...)`);
  const js = ts
    .transpileModule(`(${found.getText()})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    })
    .outputText.replace(/^"use strict";/, "")
    .trim()
    .replace(/;$/, "");
  const scope: Record<string, unknown> = {
    ...tokens,
    ...layout,
    // The pinned bar's measures, which its stylesheet reads.
    pinnedBar,
    STRIP_CELL_PADDING,
    fieldGap,
    skeletonBar,
    askTriggerSize,
    StyleSheet: { hairlineWidth: 0.5, absoluteFill: {} },
  };
  const names = new Proxy(scope, {
    has: (_, key) => typeof key === "string" && !(key in globalThis),
    // No `Symbol.unscopables`: `with` would hide every name behind it.
    get: (target, key) =>
      typeof key !== "string" ? undefined : key in target ? target[key] : inert,
  });
  // `with` is sloppy-mode only, so the object is built outside strict mode.
  return new Function("names", `with (names) { return ${js}; }`)(names);
}

const align: Record<string, Align> = {
  center: Align.Center,
  "flex-start": Align.FlexStart,
  "flex-end": Align.FlexEnd,
  stretch: Align.Stretch,
  baseline: Align.Baseline,
};
const justify: Record<string, Justify> = {
  center: Justify.Center,
  "flex-start": Justify.FlexStart,
  "flex-end": Justify.FlexEnd,
  "space-between": Justify.SpaceBetween,
};
const direction: Record<string, FlexDirection> = {
  row: FlexDirection.Row,
  "row-reverse": FlexDirection.RowReverse,
  column: FlexDirection.Column,
  "column-reverse": FlexDirection.ColumnReverse,
};
const position: Record<string, PositionType> = {
  absolute: PositionType.Absolute,
  relative: PositionType.Relative,
};
const wrap: Record<string, Wrap> = { wrap: Wrap.Wrap, nowrap: Wrap.NoWrap };
const overflow: Record<string, Overflow> = {
  visible: Overflow.Visible,
  hidden: Overflow.Hidden,
};
const display: Record<string, Display> = {
  flex: Display.Flex,
  none: Display.None,
};
const edges: Record<string, Edge> = {
  Left: Edge.Left,
  Right: Edge.Right,
  Top: Edge.Top,
  Bottom: Edge.Bottom,
  Horizontal: Edge.Horizontal,
  Vertical: Edge.Vertical,
  "": Edge.All,
};
/** Drawing only: no effect on geometry. */
const paint = new Set([
  "backgroundColor",
  "borderColor",
  "borderRadius",
  "borderStyle",
  "boxShadow",
  "color",
  "fontWeight",
  "opacity",
  "overflow",
  "pointerEvents",
  "textAlign",
  // Drawn after layout: a moved or turned view keeps its layout box.
  "transform",
  // Text styles: a View or a Press drawn with an input's style ignores them.
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "letterSpacing",
  "lineHeight",
  "textAlignVertical",
  "textDecorationLine",
]);

function pick<T>(table: Record<string, T>, value: unknown, key: string): T {
  const found = table[String(value)];
  assert.ok(found !== undefined, `yoga-style: ${key}: ${String(value)}`);
  return found;
}

function apply(node: Node, style: Style) {
  for (const [key, value] of Object.entries(style)) {
    // A style left undefined is no style, as in React Native.
    if (value === undefined) continue;
    // The one that lays out: what scrolls is as tall as it needs to be.
    if (key === "overflow" && value === "scroll") {
      node.setOverflow(Overflow.Scroll);
      continue;
    }
    if (paint.has(key) || /Color$|Radius$/.test(key)) continue;
    const spaced =
      /^(padding|margin)(Left|Right|Top|Bottom|Horizontal|Vertical|)$/.exec(
        key,
      );
    if (key === "flexDirection")
      node.setFlexDirection(pick(direction, value, key));
    else if (key === "alignItems") node.setAlignItems(pick(align, value, key));
    else if (key === "alignSelf") node.setAlignSelf(pick(align, value, key));
    else if (key === "justifyContent")
      node.setJustifyContent(pick(justify, value, key));
    else if (key === "position")
      node.setPositionType(pick(position, value, key));
    else if (key === "flexWrap") node.setFlexWrap(pick(wrap, value, key));
    else if (key === "display") node.setDisplay(pick(display, value, key));
    else if (key === "overflow") node.setOverflow(pick(overflow, value, key));
    else if (key === "maxWidth" && typeof value === "string") {
      assert.match(value, /^\d+%$/, `yoga-style: maxWidth: ${value}`);
      node.setMaxWidth(value as `${number}%`);
    } else if (key === "maxHeight" && typeof value === "string") {
      assert.match(value, /^\d+%$/, `yoga-style: maxHeight: ${value}`);
      node.setMaxHeight(value as `${number}%`);
    } else if (key === "marginLeft" && typeof value === "string") {
      assert.match(
        value,
        /^(auto|-?\d+%)$/,
        `yoga-style: marginLeft: ${value}`,
      );
      node.setMargin(Edge.Left, value as "auto" | `${number}%`);
    } else if (key === "width" && typeof value === "string") {
      assert.match(value, /^\d+(\.\d+)?%$/, `yoga-style: width: ${value}`);
      node.setWidth(value as `${number}%`);
    } else if (key === "height" && typeof value === "string") {
      assert.match(value, /^\d+%$/, `yoga-style: height: ${value}`);
      node.setHeight(value as `${number}%`);
    } else if (key === "flexBasis" && typeof value === "string") {
      assert.match(value, /^\d+%$/, `yoga-style: flexBasis: ${value}`);
      node.setFlexBasis(value as `${number}%`);
    } else {
      assert.equal(
        typeof value,
        "number",
        `yoga-style: ${key} is not a number`,
      );
      const n = value as number;
      if (spaced) {
        const edge = pick(edges, spaced[2], key);
        if (spaced[1] === "padding") node.setPadding(edge, n);
        else node.setMargin(edge, n);
      } else if (key === "gap") node.setGap(Gutter.All, n);
      else if (key === "width") node.setWidth(n);
      else if (key === "height") node.setHeight(n);
      else if (key === "minWidth") node.setMinWidth(n);
      else if (key === "minHeight") node.setMinHeight(n);
      else if (key === "flex") node.setFlex(n);
      else if (key === "flexGrow") node.setFlexGrow(n);
      else if (key === "flexBasis") node.setFlexBasis(n);
      else if (key === "flexShrink") node.setFlexShrink(n);
      else if (key === "left") node.setPosition(Edge.Left, n);
      else if (key === "top") node.setPosition(Edge.Top, n);
      else if (key === "right") node.setPosition(Edge.Right, n);
      else if (key === "bottom") node.setPosition(Edge.Bottom, n);
      else if (key === "maxWidth") node.setMaxWidth(n);
      else if (key === "maxHeight") node.setMaxHeight(n);
      else if (key === "aspectRatio") node.setAspectRatio(n);
      else if (key === "paddingEnd") node.setPadding(Edge.End, n);
      else if (key === "rowGap") node.setGap(Gutter.Row, n);
      else if (key === "columnGap") node.setGap(Gutter.Column, n);
      else if (/^border(Left|Right|Top|Bottom|)Width$/.test(key))
        node.setBorder(
          pick(edges, /^border(\w*)Width$/.exec(key)?.[1], key),
          n,
        );
      else assert.fail(`yoga-style: no Yoga mapping for ${key}`);
    }
  }
}

/** Layout rounds to a 3× screen's pixels, as on a current iPhone or Pixel. */
const config = Yoga.Config.create();
config.setPointScaleFactor(3);
// React Native lays out with every erratum on (YogaLayoutableShadowNode.cpp).
config.setErrata(Yoga.ERRATA_ALL);

export function box(style: Style = {}, children: Node[] = []): Node {
  const node = Yoga.Node.create(config);
  apply(node, style);
  for (const [i, child] of children.entries()) node.insertChild(child, i);
  return node;
}

/** The glyph-width ratio and line height the tests assume for a font. */
const GLYPH = 0.5;
const LEADING = 1.2;

/**
 * Glyph advances in em that aren't uniform, near Geist's and Geist Mono's:
 * W and M about 0.9em, i and l about a quarter. Wide (CJK) glyphs are 1em
 * in either face. A width estimate at a flat ratio falls short of words
 * like `MWM-WMW-MWM` or a translated sync word; measured text doesn't.
 */
const proportional: Record<string, number> = {
  W: 0.95,
  M: 0.85,
  m: 0.8,
  w: 0.75,
  " ": 0.28,
  "-": 0.4,
  ".": 0.27,
  "·": 0.27,
};
for (const glyph of "iljI|'!,:;") proportional[glyph] = 0.25;
for (const glyph of "frt") proportional[glyph] = 0.36;
export function advance(glyph: string, mono = false): number {
  if ((glyph.codePointAt(0) ?? 0) > 0x2e7f) return 1;
  if (mono) return 0.6;
  return (
    proportional[glyph] ??
    (/[A-Z]/.test(glyph) ? 0.66 : /[0-9]/.test(glyph) ? 0.56 : 0.52)
  );
}

/** Real widths in em in place of `advance`, for a scene that needs them. */
export const widths: {
  by: ((said: string, weight?: string) => number) | null;
} = { by: null };

export interface Text {
  node: Node;
  /** One line's height: where the glyphs sit from the box's top. */
  line: number;
  /** The width the text wants on one line. */
  natural: number;
  /** The height of its lines at the width Yoga last gave it. */
  measured: () => number;
}

/**
 * React Native text: `chars` glyphs at `size` × `scale`, one line when
 * `lines` is 1 (tail ellipsis), otherwise wrapped to the width it gets.
 */
export function text(
  style: Style,
  {
    chars,
    said,
    mono = false,
    size,
    scale,
    lines,
  }: {
    size: number;
    scale: number;
    lines?: 1;
    mono?: boolean;
  } & (
    | { chars: number; said?: undefined }
    | { chars?: undefined; said: string }
  ),
): Text {
  const node = box(style);
  const ems =
    said === undefined
      ? (chars ?? 0) * GLYPH
      : widths.by && !mono
        ? widths.by(said, style.fontWeight as string | undefined)
        : [...said].reduce((sum, glyph) => sum + advance(glyph, mono), 0);
  const natural = ems * size * scale;
  const line = size * LEADING * scale;
  node.setMeasureFunc((width, mode) => {
    const fits = mode === MeasureMode.Undefined || natural <= width + 0.01;
    const rows = fits || lines === 1 ? 1 : Math.ceil(natural / width);
    return { width: fits ? natural : width, height: line * rows };
  });
  // Lines of glyphs at the box's final width.
  const measured = () => {
    const width = node.getComputedLayout().width;
    return natural <= width + 0.01 || lines === 1
      ? line
      : line * Math.ceil(natural / width);
  };
  return { node, line, natural, measured };
}

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A node's box in its root's coordinates, after `calculateLayout`. */
export function frame(node: Node): Frame {
  const own = node.getComputedLayout();
  let x = own.left;
  let y = own.top;
  for (let p = node.getParent(); p; p = p.getParent()) {
    x += p.getComputedLayout().left;
    y += p.getComputedLayout().top;
  }
  return { x, y, width: own.width, height: own.height };
}
