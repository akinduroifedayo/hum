import assert from "node:assert/strict";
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

// What the screen tests of #1363 ask of a screen drawn from its shipped
// source: the words, buttons and boxes a person meets, and stand-ins for the
// phone round it.

export const press = () => {};
export const never = () => new Promise<never>(press);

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
export const named = (drawn: Drawn, name: string) => {
  const found = drawn.parts.find((p) => typeName(p) === name);
  assert.ok(found, `no ${name}`);
  return found;
};
export const pressable = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Press");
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

export const texts = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "HumText");
export const words = (drawn: Drawn, text: string) => {
  const found = texts(drawn).find((p) => said(p) === text);
  assert.ok(found, `no words ${text} in ${texts(drawn).map(said).join(" | ")}`);
  return found;
};
export const icons = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.type === "Icon");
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
export const filled = (part: Part) =>
  styleOf(part).backgroundColor !== undefined;
export const right = (box: { x: number; width: number }) => box.x + box.width;
export const isTarget = (part: Part, platform: string) => {
  const { width, height } = frame(part.node);
  const least = (platform === "ios" ? 44 : 48) - 0.01;
  assert.ok(
    height >= least && width >= least,
    `${part.props.label} is ${width} by ${height}`,
  );
};
export const inside = (drawn: Drawn) => {
  const sideways = drawn.parts.filter((p) => p.props.horizontal);
  for (const part of texts(drawn)) {
    // Words set out only to be measured aren't on the screen, and those in a
    // row that scrolls sideways can go past its edge.
    if (part.path.includes("/WordWidths>")) continue;
    if (sideways.some((p) => has(p, part))) continue;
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
    [1, 1.5, 3.1].map((fontScale) => ({ platform, scheme, fontScale })),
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
  return shown.flatMap((p) => {
    if (p.type === "Press") {
      const state = (p.props.state ?? {}) as Record<string, unknown>;
      const on = state.selected || state.checked ? ", on" : "";
      const off = state.disabled || !p.props.onPress ? ", off" : "";
      return `[${p.props.label}${on}${off}]`;
    }
    if (typeName(p) === "Switch")
      return `[${p.props.accessibilityLabel}${p.props.value ? ", on" : ""}]`;
    if (typeName(p) === "TextInput") {
      const value = p.props.value ?? p.props.defaultValue;
      return `<${p.props.accessibilityLabel}${value ? `: ${value}` : ""}>`;
    }
    if (p.type !== "HumText" || presses.some((outer) => has(outer, p)))
      return [];
    return said(p);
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
  useBack: press,
  AccessibilityInfo: {
    announceForAccessibility: press,
    setAccessibilityFocus: press,
  },
  Keyboard: { dismiss: press },
  Linking: { openSettings: press },
  FlatList: (p: Record<string, unknown>) => {
    const rows = p.data as unknown[];
    const draw = p.renderItem as (row: {
      item: unknown;
      index: number;
    }) => unknown;
    return h("View", {
      children: [
        p.ListHeaderComponent,
        rows.length
          ? rows.map((item, index) => draw({ item, index }))
          : p.ListEmptyComponent,
        p.ListFooterComponent,
      ],
    });
  },
  Modal: slot({ width: 390, height: 800 }),
  FullScreenTask: slot({ width: 390, height: 800 }),
  Screen: slot(),
  KeyboardAvoidingView: slot(),
  ScrollView: (p: Record<string, unknown>) =>
    h("View", {
      style: p.style,
      children: h("View", {
        style: p.contentContainerStyle,
        children: p.children,
      }),
    }),
  PinnedActionBar: slot({ paddingHorizontal: 16, gap: 12 }),
  PinnedBarScope: (p: {
    bar: unknown;
    children: (clearance: number | null) => unknown;
  }) => h("View", { children: [p.children(null), p.bar] }),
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
