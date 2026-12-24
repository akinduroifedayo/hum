import assert from "node:assert/strict";
import { humTheme, type Scheme } from "@hum/tokens";
import { contrastRatio } from "../../../packages/tokens/src/contrast.ts";
import * as authLook from "../src/auth/look.ts";
import {
  type Look,
  type Part,
  platforms,
  schemes,
  styleOf,
} from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// What the screen tests of #1352 ask of a screen drawn from its shipped
// source: the words, buttons and boxes a person meets, and stand-ins for the
// phone round it.

export const press = () => {};

export const said = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};
export const has = (outer: Part, inner: Part) =>
  inner.path !== outer.path && inner.path.startsWith(outer.path);
export const typeName = (part: Part) =>
  typeof part.type === "function" ? part.type.name : String(part.type);
export const all = (drawn: Drawn, name: string) =>
  drawn.parts.filter((p) => typeName(p) === name);
export const pressable = (drawn: Drawn) => all(drawn, "Press");
export const button = (drawn: Drawn, label: string) => {
  const found = pressable(drawn).find((p) => p.props.label === label);
  assert.ok(
    found,
    `no button ${label} in ${pressable(drawn)
      .map((p) => p.props.label)
      .join(" | ")}`,
  );
  return found;
};
export const tap = (part: Part) => (part.props.onPress as () => unknown)();
export const fieldNamed = (drawn: Drawn, label: string) => {
  const found = all(drawn, "TextInput").find(
    (p) => p.props.accessibilityLabel === label,
  );
  assert.ok(
    found,
    `no field ${label} in ${all(drawn, "TextInput")
      .map((p) => p.props.accessibilityLabel)
      .join(" | ")}`,
  );
  return found;
};
export const write = (part: Part, text: string) =>
  (part.props.onChangeText as (text: string) => void)(text);

export const texts = (drawn: Drawn) => all(drawn, "HumText");
export const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no words ${text} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
/** The closest part round another that a test picks out. */
export const around = (
  drawn: Drawn,
  inner: Part,
  is: (part: Part) => boolean,
) => {
  const found = drawn.parts
    .filter((p) => has(p, inner) && is(p))
    .sort((a, b) => b.path.length - a.path.length)[0];
  assert.ok(found, `nothing round ${said(inner)}`);
  return found;
};
export const right = (box: { x: number; width: number }) => box.x + box.width;
export const isTarget = (part: Part, platform: string) => {
  const { width, height } = frame(part.node);
  const least = (platform === "ios" ? 44 : 48) - 0.01;
  assert.ok(
    height >= least && width >= least,
    `${part.props.label} is ${width} by ${height}`,
  );
};
/** Every word stays between the sides of the phone. */
export const inside = (drawn: Drawn) => {
  for (const part of texts(drawn)) {
    // A title breaks its own words, and measured words aren't on the screen.
    if (/\/(WordWidths|TitleWord)>/.test(part.path)) continue;
    const box = frame(part.node);
    assert.ok(
      box.x >= -0.5 && right(box) <= 390.5,
      `${said(part)} is cut: ${box.x} to ${right(box)}`,
    );
  }
};
export const readable = (ink: unknown, grounds: unknown[], ratio = 4.5) => {
  for (const ground of grounds) {
    const got = contrastRatio(ink as string, ground as string);
    assert.ok(got >= ratio, `${ink} on ${ground} is ${got.toFixed(2)}`);
  }
};
/** Words set at a size and weight. */
export const set = (part: Part, size: string, weight?: string) => {
  const text = part.props.text as Record<string, unknown>;
  assert.equal(`${text.fontSize}/${text.lineHeight}`, size, said(part));
  if (weight) assert.equal(text.fontWeight, weight, said(part));
};
export const looks: Required<
  Pick<Look, "platform" | "scheme" | "fontScale">
>[] = platforms.flatMap((platform) =>
  schemes.flatMap((scheme) =>
    [1, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
  ),
);

/**
 * What a person meets on the screen, top to bottom: words, `[a button]` and
 * `<a field>`, with `on` for the one chosen and `off` for one that does
 * nothing now. What a screen reader is kept from is left out.
 */
export function screen(drawn: Drawn): string[] {
  const hidden = drawn.parts.filter(
    (p) =>
      p.props.accessibilityElementsHidden === true ||
      p.props.importantForAccessibility === "no-hide-descendants",
  );
  const shown = drawn.parts.filter(
    (p) => !hidden.some((outer) => outer === p || has(outer, p)),
  );
  const presses = shown.filter((p) => p.type === "Press");
  const lines = shown.filter((p) => p.type === "HumText");
  // A page's title breaks its own words, and is read as one.
  const titles = shown.filter((p) => typeName(p) === "LargeTitle");
  return shown.flatMap((p) => {
    if (p.type === "Press") {
      const state = (p.props.state ?? {}) as Record<string, unknown>;
      const on = state.selected || state.checked ? ", on" : "";
      const off = state.disabled || !p.props.onPress ? ", off" : "";
      return `[${p.props.label}${on}${off}]`;
    }
    if (typeName(p) === "Switch")
      return `[${p.props.accessibilityLabel}${p.props.value ? ", on" : ""}${p.props.disabled ? ", off" : ""}]`;
    if (typeName(p) === "TextInput") {
      const value = p.props.value ?? p.props.defaultValue;
      return `<${p.props.accessibilityLabel}${value ? `: ${value}` : ""}${p.props.editable === false ? ", locked" : ""}>`;
    }
    if (titles.includes(p)) return [String(p.props.text)];
    if (
      p.type !== "HumText" ||
      [...presses, ...titles].some((outer) => has(outer, p))
    )
      return [];
    // A word set apart inside a line is read with its line.
    if (lines.some((outer) => has(outer, p))) return [];
    return String(p.props.accessibilityLabel ?? said(p));
  });
}

export const slot =
  (style: object = {}) =>
  (props: Record<string, unknown>) =>
    h("View", {
      ...props,
      style: [style, props.style],
      children: props.children,
    });
export const through = { Provider: (p: { children: unknown }) => p.children };

/** The parts of the phone and of React Native that a screen stands in. */
export const device = {
  ...authLook,
  useFormLook: () => authLook.formLook(false),
  useContext: () => undefined,
  FormBusy: through,
  RevealField: through,
  TextScaleOverride: "scale",
  useKeyboardShown: () => false,
  useBottomInset: () => 34,
  AccessibilityInfo: {
    announceForAccessibility: press,
    setAccessibilityFocus: press,
  },
  Keyboard: { dismiss: press },
  ScrollView: (p: Record<string, unknown>) =>
    h("View", {
      style: p.style,
      children: h("View", {
        style: p.contentContainerStyle,
        children: p.children,
      }),
    }),
  TextInput: function TextInput(p: Record<string, unknown>) {
    return h("View", {
      style: p.style,
      children: h("View", { style: { height: 22 } }),
    });
  },
  Switch: function Switch() {
    return h("View", { style: { width: 51, height: 31 } });
  },
};
/** The files of shared parts a screen is drawn from. */
export const more = ["auth/ui.tsx", "asset-types/ui.tsx", "audit/ui.tsx"];

/** How a button is painted, by its tokens: which one leads, and which one ends something. */
export const paint = (drawn: Drawn, label: string, scheme: Scheme) => {
  const part = button(drawn, label);
  const colors = humTheme[scheme];
  const style = styleOf(part);
  const ink = texts(drawn).find((p) => has(part, p))?.props.color;
  const edged = style.borderColor === colors.hairlineStrong;
  if (style.backgroundColor === colors.ctaPrimaryBg) return "filled";
  if (style.backgroundColor === colors.redline) return "red fill";
  if (style.backgroundColor === colors.surface && edged)
    return ink === colors.redlineText ? "outlined, red words" : "outlined";
  if (!style.backgroundColor && ink === colors.link) return "text";
  return `other: ${style.backgroundColor} ${ink}`;
};
