// The one Hum token source (DESIGN.md "Colors: Three-Layer Token Implementation",
// "Typography", "Shapes", "Elevation & Depth"). Web CSS (`tokens.css`) and the
// Expo theme (`theme.ts`) are both generated from this file. Change values here
// only together with DESIGN.md; `test/design-md.test.ts` fails on any drift.

/** Layer 1: primitives. Emitted as `--hum-<name>`. */
export const primitives = {
  "obsidian-950": "#0B0D11",
  "obsidian-900": "#111317",
  "obsidian-850": "#151921",
  "obsidian-800": "#1C222D",
  "alabaster-100": "#F2F3F6",
  "ios-gray-100": "#F2F2F7",
  white: "#FFFFFF",
  "slate-700": "#4B5563",
  "slate-600": "#636A75",
  "slate-400": "#9CA3AF",
  "cobalt-700": "#1D4ED8",
  "cobalt-600": "#2563EB",
  "cobalt-400": "#60A5FA",
  "cobalt-50": "#EFF6FF",
  "emerald-700": "#0B6E4B",
  "emerald-600": "#0F8A5F",
  "emerald-400": "#34D399",
  "emerald-50": "#ECFDF5",
  "amber-700": "#9A5600",
  "amber-600": "#C26D00",
  "amber-400": "#FBBF24",
  "amber-50": "#FEF7EC",
  "crimson-700": "#B42318",
  "crimson-600": "#D92D20",
  "crimson-400": "#F87171",
  "crimson-50": "#FEF2F2",
} as const;

export type PrimitiveName = keyof typeof primitives;

/** A token value: a literal colour, a primitive, or another semantic token. */
export type TokenValue =
  | string
  | { readonly primitive: PrimitiveName }
  | { readonly token: string };

const p = (primitive: PrimitiveName) => ({ primitive }) as const;
const t = (token: string) => ({ token }) as const;

/** Layers 2 and 3 for Light Daylight. Emitted as `--<name>` on `:root`. */
const light = {
  // Semantic
  "bg-dock": p("obsidian-900"),
  "bg-tray": p("alabaster-100"),
  "bg-sheet": p("white"),
  "bg-ios-canvas": p("ios-gray-100"),
  "bg-elevated": "#F8F9FB",
  "text-primary": p("obsidian-900"),
  "text-secondary": p("slate-700"),
  "text-muted": p("slate-600"),
  "border-hairline": "rgba(17, 19, 23, 0.08)",
  "border-strong": "rgba(17, 19, 23, 0.16)",
  "signal-focus": p("cobalt-700"),
  "signal-focus-bg": p("cobalt-50"),
  "signal-clear": p("emerald-600"),
  "signal-clear-text": p("emerald-700"),
  "signal-clear-bg": p("emerald-50"),
  "signal-amber": p("amber-600"),
  "signal-amber-text": p("amber-700"),
  "signal-amber-bg": p("amber-50"),
  "signal-redline": p("crimson-600"),
  "signal-redline-text": p("crimson-700"),
  "signal-redline-bg": p("crimson-50"),
  // Component
  "btn-primary-bg": p("obsidian-900"),
  "btn-primary-fg": p("white"),
  "btn-ai-bg": t("signal-focus"),
  "interlock-bg": t("bg-tray"),
  "interlock-blocked-bg": t("signal-amber-bg"),
  "interlock-blocked-border": "rgba(194, 109, 0, 0.35)",
} as const satisfies Record<string, TokenValue>;

export type ColorTokenName = keyof typeof light;

/** OLED Dim-Room Dark overrides. Tokens not listed keep their light value. */
const darkOverrides = {
  "bg-dock": p("obsidian-950"),
  "bg-tray": p("obsidian-950"),
  "bg-sheet": p("obsidian-850"),
  "bg-ios-canvas": p("obsidian-950"),
  "bg-elevated": p("obsidian-800"),
  "text-primary": "#F3F4F6",
  "text-secondary": "#D1D5DB",
  "text-muted": p("slate-400"),
  "border-hairline": "rgba(255, 255, 255, 0.08)",
  "border-strong": "rgba(255, 255, 255, 0.16)",
  "signal-focus": p("cobalt-400"),
  "signal-focus-bg": "rgba(37, 99, 235, 0.16)",
  "signal-clear": p("emerald-400"),
  "signal-clear-text": p("emerald-400"),
  "signal-clear-bg": "rgba(15, 138, 95, 0.16)",
  "signal-amber": p("amber-400"),
  "signal-amber-text": p("amber-400"),
  "signal-amber-bg": "rgba(194, 109, 0, 0.18)",
  "signal-redline": p("crimson-400"),
  "signal-redline-text": p("crimson-400"),
  "signal-redline-bg": "rgba(217, 45, 32, 0.18)",
  "btn-primary-bg": p("cobalt-600"),
  "btn-ai-bg": p("cobalt-600"),
  "interlock-bg": p("obsidian-800"),
  "interlock-blocked-border": "rgba(251, 191, 36, 0.42)",
} as const satisfies Partial<Record<ColorTokenName, TokenValue>>;

export type Scheme = "light" | "dark";
export const schemes: readonly Scheme[] = ["light", "dark"];

export const colorTokens: {
  readonly light: Readonly<Record<ColorTokenName, TokenValue>>;
  readonly darkOverrides: Readonly<Partial<Record<ColorTokenName, TokenValue>>>;
} = { light, darkOverrides };

export const colorTokenNames = Object.keys(light) as ColorTokenName[];

/** The raw (unresolved) value a token has in a scheme. */
export function tokenValue(scheme: Scheme, name: ColorTokenName): TokenValue {
  if (scheme === "dark" && name in darkOverrides) {
    return darkOverrides[name as keyof typeof darkOverrides];
  }
  return light[name];
}

/** The final colour string a token has in a scheme, with every reference followed. */
export function resolveColor(scheme: Scheme, name: ColorTokenName): string {
  const seen = new Set<string>();
  let value: TokenValue = tokenValue(scheme, name);
  for (;;) {
    if (typeof value === "string") return value;
    if ("primitive" in value) return primitives[value.primitive];
    if (seen.has(value.token) || !(value.token in light)) {
      throw new Error(`Bad token reference ${value.token} from ${name}`);
    }
    seen.add(value.token);
    value = tokenValue(scheme, value.token as ColorTokenName);
  }
}

/** Every colour token resolved for one scheme. */
export function resolvedColors(
  scheme: Scheme,
): Readonly<Record<ColorTokenName, string>> {
  return Object.fromEntries(
    colorTokenNames.map((name) => [name, resolveColor(scheme, name)]),
  ) as Record<ColorTokenName, string>;
}

// ---------------------------------------------------------------- Typography

export const fontFamilies = {
  sans: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

export type TypeRole =
  | "title-page"
  | "title-section"
  | "body"
  | "meta"
  | "telemetry";

export interface WebTypeStyle {
  readonly family: keyof typeof fontFamilies;
  /** px */
  readonly size: number;
  readonly weight: number;
  /** unitless multiplier, as in DESIGN.md front matter */
  readonly lineHeight: number;
  /** em */
  readonly letterSpacing: number;
  readonly fontFeature?: string;
}

/** Web type scale (DESIGN.md front matter `typography`). */
export const webType: Readonly<Record<TypeRole, WebTypeStyle>> = {
  "title-page": {
    family: "sans",
    size: 20,
    weight: 600,
    lineHeight: 1.3,
    letterSpacing: -0.025,
  },
  "title-section": {
    family: "sans",
    size: 15,
    weight: 600,
    lineHeight: 1.33,
    letterSpacing: -0.015,
  },
  body: {
    family: "sans",
    size: 13,
    weight: 400,
    lineHeight: 1.38,
    letterSpacing: 0,
  },
  meta: {
    family: "sans",
    size: 11,
    weight: 500,
    lineHeight: 1.36,
    letterSpacing: 0.01,
  },
  telemetry: {
    family: "mono",
    size: 14,
    weight: 500,
    lineHeight: 1.25,
    letterSpacing: -0.01,
    fontFeature: "'tnum' 1, 'zero' 1",
  },
};

export interface NativeTypeStyle {
  /** pt on iOS, sp on Android; scaled by the system font size setting */
  readonly size: number;
  readonly weight: 400 | 500 | 600;
  /** The platform text role this maps to (DESIGN.md role table). */
  readonly role: string;
}

export type NativeTypeRole = TypeRole | "body-large" | "large-title";

/**
 * Native text roles (DESIGN.md "1.20 Tight Operate Scale & Native Role Mapping").
 * Sizes DESIGN.md states are used as written. Where it names a role without a
 * size, the platform default for that role is used: iOS `Title 2` = 22pt,
 * Material `Body Large` = 16sp. Weights the table leaves out follow the web role.
 * `large-title` is the root screen title ("`Large Title` on roots"): iOS
 * `Large Title` = 34pt, and Material `Headline Medium` = 28sp as in the
 * approved Android shell screens (#48).
 */
export const nativeType: Readonly<
  Record<"ios" | "android", Readonly<Record<NativeTypeRole, NativeTypeStyle>>>
> = {
  ios: {
    "title-page": { role: "Title 2", size: 22, weight: 600 },
    "title-section": { role: "Headline", size: 17, weight: 600 },
    body: { role: "Subheadline", size: 15, weight: 400 },
    "body-large": { role: "Body", size: 17, weight: 400 },
    "large-title": { role: "Large Title", size: 34, weight: 600 },
    meta: { role: "Caption 1", size: 12, weight: 500 },
    telemetry: { role: "JetBrains Mono (scaled)", size: 14, weight: 500 },
  },
  android: {
    "title-page": { role: "Title Large", size: 22, weight: 600 },
    "title-section": { role: "Title Medium", size: 16, weight: 600 },
    body: { role: "Body Medium", size: 14, weight: 400 },
    "body-large": { role: "Body Large", size: 16, weight: 400 },
    "large-title": { role: "Headline Medium", size: 28, weight: 600 },
    meta: { role: "Label Medium", size: 12, weight: 500 },
    telemetry: { role: "JetBrains Mono (scaled)", size: 14, weight: 500 },
  },
};

// ------------------------------------------------------- Shapes and spacing

/** px (DESIGN.md front matter `rounded`, "Shapes"). */
export const radius = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 10,
  sheet: 14,
  pill: 9999,
} as const;

/** px, on the 4px grid (DESIGN.md front matter `spacing`, "Layout"). */
export const spacing = {
  unit: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
} as const;

/** Control heights in px (web) and pt/dp (native), from "Components: Core Primitives". */
export const controlHeight = {
  web: {
    buttonPrimary: 34,
    buttonAiConfirm: 32,
    buttonSecondary: 32,
    input: 34,
  },
  native: { button: 44, buttonFloor: 50, input: 44 },
} as const;

/** Shared icon sizes in px or dp. */
export const iconSize = {
  compact: 14,
  small: 16,
  standard: 18,
  prominent: 20,
  large: 24,
} as const;

/** Web component dimensions in px. See DESIGN.md, Layout and People & Roles. */
export const webDimensions = {
  "work-sheet-min": 540,
  "people-detail-max": 792,
  "people-form-max": 656,
  "people-empty-max": 480,
  "confirm-width": 440,
  "auth-link-max": 420,
  "select-chip-height": 30,
  "person-row-height": 52,
  "person-avatar-row": 32,
  "person-avatar-detail": 52,
  "site-code-tile": 40,
  "site-role-name-max": 200,
  "action-tile": 44,
  "role-choice-height": 50,
  "checkbox-size": 18,
  "select-inset": 28,
  "select-leading-tile-inset": 56,
  "section-line-height": 20,
  "body-line-height": 18,
  "helper-size": 12,
  "helper-line-height": 16,
  "badge-line-height": 15,
  "avatar-detail-type-size": 17,
  "dialog-title-size": 18,
  "matrix-dash-thickness": 1.8,
  "hairline-width": 1,
  "focus-width": 2,
  "dense-space": 3,
  "compact-space": 6,
  "filter-gutter": 14,
  "compact-gutter": 10,
} as const;

export const peopleStyle = {
  endedOpacity: 0.6,
  submittingOpacity: 0.6,
  emptyTop: "20vh",
  web: {
    narrowMax: 599,
    stackedMax: 899,
    skeleton: {
      rowWidths: [72, 56, 64, 52, 68, 58, 62],
      rowMetaWidthOffset: 24,
      title: { width: 180, height: 14 },
      subtitle: { width: 240 },
      section: { width: 110, height: 10 },
      roles: [120, 104, 140],
      actions: [200, 300, 260, 280],
    },
  },
  native: {
    avatar: { row: 40, detail: 56, added: 64 },
    rowHeight: { ios: 60, android: 72 },
    filterHeight: { ios: 40, android: 56 },
    actionHeight: { ios: 52, android: 56 },
    mark: {
      size: 22,
      roundRadius: 12,
      squareRadius: 3,
      stroke: 2,
      checkStroke: 2.4,
    },
    tileSize: 28,
    fabRadius: 16,
    fabIconStroke: 2,
    largeTitleMaxScale: 1.2,
    outlineWidth: 1,
    skeleton: { widths: [150, 110, 170, 130, 150, 110, 160], lineHeight: 12 },
  },
} as const;

/** Native sheet dimensions in dp. See DESIGN.md, Layout. */
export const nativeSheet = {
  androidRadius: 28,
  handleWidth: 36,
  handleHeight: 4,
  grabberHeight: 5,
} as const;

/** Disabled controls render at 45% opacity. */
export const disabledOpacity = 0.45;

/** Button variants in "Components: Core Primitives". */
export const buttonVariants = ["primary", "ai-confirm", "secondary"] as const;
export type ButtonVariant = (typeof buttonVariants)[number];

/**
 * States every core control implements ("Components: Core Primitives").
 * Hover applies to fine pointers only, so phones skip it.
 */
export const controlStates = {
  button: [
    "default",
    "hover",
    "focus-visible",
    "active",
    "disabled",
    "loading",
  ],
  input: ["default", "focus-visible", "error", "disabled"],
} as const;
export type ButtonState = (typeof controlStates.button)[number];
export type InputState = (typeof controlStates.input)[number];

// ---------------------------------------------------- Elevation and motion

/** DESIGN.md "Shadow Vocabulary". In OLED dark the sheet lift becomes a 1px hairline. */
export const shadows = {
  light: {
    sheet:
      "0 1px 2px rgba(17, 19, 23, 0.05), 0 4px 16px rgba(17, 19, 23, 0.04)",
    float:
      "0 8px 24px rgba(17, 19, 23, 0.12), 0 1px 3px rgba(17, 19, 23, 0.08)",
    modal: "0 20px 48px rgba(17, 19, 23, 0.22)",
  },
  dark: {
    sheet: "0 0 0 1px rgba(255, 255, 255, 0.08)",
  },
  scrim: "rgba(17, 19, 23, 0.36)",
} as const;

/** DESIGN.md "Motion, Spring Physics & Haptics". Durations in ms. */
export const motion = {
  easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
  easeInOut: "cubic-bezier(0.77, 0, 0.175, 1)",
  easeDrawer: "cubic-bezier(0.32, 0.72, 0, 1)",
  /** Snappy detent press, 100–120ms. */
  pressDuration: 120,
  pressScale: 0.97,
  /** Popovers, gate expand, AI diff reveal, 120–180ms. */
  popoverDuration: 180,
  /** Segmented indicator glides, 180–220ms. */
  segmentDuration: 220,
  drawerEdgeDuration: 350,
  drawerFloatDuration: 200,
  /** Under Reduce Motion only opacity and colour fade, at 150ms. */
  reducedFadeDuration: 150,
  /** Expo default UI settle. */
  nativeSettle: { duration: 400, dampingRatio: 1 },
} as const;

export interface MotionSettings {
  readonly pressScale: number;
  readonly pressDuration: number;
  readonly popoverDuration: number;
  readonly segmentDuration: number;
  /** Duration of opacity/colour fades. */
  readonly fadeDuration: number;
  /** Native stack animation. */
  readonly stackAnimation: "default" | "fade";
}

/**
 * Motion to use for the system Reduce Motion setting: when on, drop
 * translations, scaling and springs, keep 150ms opacity/colour fades, and use
 * `fade` for native stacks.
 */
export function motionFor(reduceMotion: boolean): MotionSettings {
  if (reduceMotion) {
    return {
      pressScale: 1,
      pressDuration: 0,
      popoverDuration: 0,
      segmentDuration: 0,
      fadeDuration: motion.reducedFadeDuration,
      stackAnimation: "fade",
    };
  }
  return {
    pressScale: motion.pressScale,
    pressDuration: motion.pressDuration,
    popoverDuration: motion.popoverDuration,
    segmentDuration: motion.segmentDuration,
    fadeDuration: motion.reducedFadeDuration,
    stackAnimation: "default",
  };
}
