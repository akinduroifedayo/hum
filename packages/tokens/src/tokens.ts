// The one Hum token source (DESIGN.md "Colors: Three-Layer Token Implementation",
// "Typography", "Shapes", "Elevation & Depth"). Web CSS (`tokens.css`) and the
// Expo theme (`theme.ts`) are both generated from this file. Change values here
// only together with DESIGN.md; `test/design-md.test.ts` fails on any drift.

/** Layer 1: primitives. Emitted as `--hum-<name>`. */
export const primitives = {
  "violet-950": "#1A1033",
  "marigold-300": "#F5BD54",
  "porcelain-50": "#F7F3EC",
  "violet-700": "#3D2594",
  "violet-600": "#4A30AE",
  "violet-300": "#C9B8FF",
  white: "#FFFFFF",
  "obsidian-950": "#0B0D11",
  "obsidian-900": "#111317",
  "obsidian-850": "#151921",
  "obsidian-800": "#1C222D",
  "alabaster-200": "#E5E7EB",
  "alabaster-100": "#F2F3F6",
  "alabaster-50": "#F8F9FB",
  "ios-gray-100": "#F2F2F7",
  "porcelain-100": "#F4F2ED",
  "ink-900": "#17161B",
  "slate-700": "#4B5563",
  "slate-600": "#5B626D",
  "slate-400": "#9CA3AF",
  "slate-300": "#A3AAB5",
  "gray-300": "#D1D5DB",
  "gray-100": "#F3F4F6",
  "mist-500": "#857D90",
  "night-500": "#7E7790",
  // Status
  "cobalt-950": "#172554",
  "cobalt-700": "#1D4ED8",
  "cobalt-600": "#2563EB",
  "cobalt-400": "#60A5FA",
  "cobalt-50": "#EFF6FF",
  "emerald-950": "#0E2A20",
  "emerald-700": "#0B6E4B",
  "emerald-600": "#0F8A5F",
  "emerald-400": "#34D399",
  "emerald-50": "#ECFDF5",
  "amber-950": "#33240A",
  "amber-700": "#9A5600",
  "amber-600": "#C26D00",
  "amber-400": "#FBBF24",
  "amber-50": "#FEF7EC",
  "crimson-950": "#3A1518",
  "crimson-900": "#4A1A1D",
  "crimson-700": "#B42318",
  "crimson-650": "#C4251A",
  "crimson-600": "#D92D20",
  "crimson-400": "#F87171",
  "crimson-200": "#FBD5D0",
  "crimson-100": "#FDECEA",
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
  "bg-ground": p("ios-gray-100"),
  "bg-dock": p("obsidian-900"),
  "bg-tray": p("alabaster-100"),
  "bg-sheet": p("white"),
  "bg-elevated": p("alabaster-50"),
  "bg-skeleton": p("alabaster-200"),
  "text-primary": p("obsidian-900"),
  "text-secondary": p("slate-700"),
  "text-muted": p("slate-600"),
  "text-on-fill": p("white"),
  "border-hairline": "rgba(17, 19, 23, 0.08)",
  "border-strong": "rgba(17, 19, 23, 0.16)",
  "border-control": p("mist-500"),
  "focus-ring": p("ink-900"),
  "focus-ring-gap": p("porcelain-100"),
  "focus-ring-on-dock": p("cobalt-400"),
  "brand-violet": p("violet-700"),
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
  "btn-primary-bg": p("marigold-300"),
  "btn-primary-fg": p("violet-950"),
  "btn-primary-hover-overlay": "rgba(26, 16, 51, 0.06)",
  "nav-fg": p("slate-300"),
  "nav-current-bg": t("brand-violet"),
  "nav-current-fg": t("text-on-fill"),
  "tab-current-bg": "rgba(61, 37, 148, 0.12)",
  "tab-current-fg": p("violet-700"),
  "hold-panel-bg": p("porcelain-100"),
  "interlock-blocked-bg": t("signal-amber-bg"),
  "interlock-blocked-border": "rgba(194, 109, 0, 0.35)",
  "capacity-over-a": p("crimson-200"),
  "capacity-over-b": p("crimson-100"),
} as const satisfies Record<string, TokenValue>;

export type ColorTokenName = keyof typeof light;

const darkOverrides = {
  "bg-ground": p("obsidian-950"),
  "bg-dock": p("obsidian-950"),
  "bg-tray": p("obsidian-950"),
  "bg-sheet": p("obsidian-850"),
  "bg-elevated": p("obsidian-800"),
  "bg-skeleton": p("obsidian-800"),
  "text-primary": p("gray-100"),
  "text-secondary": p("gray-300"),
  "text-muted": p("slate-400"),
  "border-hairline": "rgba(255, 255, 255, 0.08)",
  "border-strong": "rgba(255, 255, 255, 0.16)",
  "border-control": p("night-500"),
  "focus-ring": p("cobalt-400"),
  "focus-ring-gap": t("bg-sheet"),
  "brand-violet": p("violet-600"),
  "signal-focus": p("cobalt-400"),
  "signal-focus-bg": p("cobalt-950"),
  "signal-clear": p("emerald-400"),
  "signal-clear-text": p("emerald-400"),
  "signal-clear-bg": p("emerald-950"),
  "signal-amber": p("amber-400"),
  "signal-amber-text": p("amber-400"),
  "signal-amber-bg": p("amber-950"),
  "signal-redline": p("crimson-400"),
  "signal-redline-text": p("crimson-400"),
  "signal-redline-bg": p("crimson-950"),
  "btn-primary-bg": p("porcelain-50"),
  "btn-primary-hover-overlay": "rgba(255, 255, 255, 0.08)",
  "tab-current-bg": "rgba(201, 184, 255, 0.12)",
  "tab-current-fg": p("violet-300"),
  "hold-panel-bg": p("obsidian-800"),
  "interlock-blocked-border": "rgba(251, 191, 36, 0.42)",
  "capacity-over-a": p("crimson-900"),
  "capacity-over-b": p("crimson-950"),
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
  display:
    "'Barlow Semi Condensed', Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  sans: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

export const nativeFontFamilies = {
  display: "Barlow Semi Condensed",
  sans: "Geist",
} as const;

export type TypeRole =
  | "title-page"
  | "title-section"
  | "row-title"
  | "body"
  | "meta"
  | "pill"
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

/**
 * Web type scale (DESIGN.md front matter `typography` and "1.20 Tight Operate
 * Scale"): Barlow on page titles only, Geist's dense desk scale for the rest.
 */
export const webType: Readonly<Record<TypeRole, WebTypeStyle>> = {
  "title-page": {
    family: "display",
    size: 26,
    weight: 700,
    lineHeight: 1.15,
    letterSpacing: 0,
  },
  "title-section": {
    family: "sans",
    size: 15,
    weight: 600,
    lineHeight: 1.33,
    letterSpacing: -0.015,
  },
  "row-title": {
    family: "sans",
    size: 13,
    weight: 600,
    lineHeight: 1.38,
    letterSpacing: 0,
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
  pill: {
    family: "sans",
    size: 12,
    weight: 600,
    lineHeight: 1.33,
    letterSpacing: 0,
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
  readonly weight: 400 | 500 | 600 | 700;
}

export type NativeTypeRole = TypeRole | "body-large" | "large-title";

export const nativeType: Readonly<
  Record<"ios" | "android", Readonly<Record<NativeTypeRole, NativeTypeStyle>>>
> = {
  ios: {
    "large-title": { size: 38, weight: 700 },
    "title-page": { size: 28, weight: 700 },
    "title-section": { size: 17, weight: 600 },
    "row-title": { size: 16, weight: 600 },
    body: { size: 15, weight: 400 },
    "body-large": { size: 17, weight: 400 },
    meta: { size: 13, weight: 500 },
    pill: { size: 13, weight: 600 },
    telemetry: { size: 16, weight: 500 },
  },
  android: {
    "large-title": { size: 36, weight: 700 },
    "title-page": { size: 26, weight: 700 },
    "title-section": { size: 16, weight: 600 },
    "row-title": { size: 16, weight: 600 },
    body: { size: 15, weight: 400 },
    "body-large": { size: 16, weight: 400 },
    meta: { size: 12, weight: 500 },
    pill: { size: 12, weight: 600 },
    telemetry: { size: 16, weight: 500 },
  },
};

// ------------------------------------------------------- Shapes and spacing

/** px (DESIGN.md front matter `rounded`, "Shapes"). */
export const radius = {
  xs: 4,
  tag: 5,
  status: 6,
  sm: 6,
  md: 8,
  lg: 10,
  action: 12,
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
  page: 28,
  "3xl": 32,
} as const;

export const controlHeight = {
  web: {
    buttonPrimary: 34,
    buttonSecondary: 34,
    input: 34,
  },
  native: { button: 50, buttonPinned: 56, input: 44 },
} as const;

/** Shell sizes in px (web) and pt/dp (phone). */
export const enamelLayout = {
  web: {
    sidebar: 76,
    narrowBar: 52,
    statusBar: 30,
    row: 48,
    listPlate: 280,
    plannerSlot: { width: 124, height: 136 },
    pageGutter: 28,
    plateGap: 16,
  },
  phone: {
    row: 64,
    tabBar: {
      height: 64,
      cell: { width: 64, height: 56 },
      current: { width: 72, height: 56 },
      insetSide: 16,
      insetBottom: 26,
    },
    plusPlate: 64,
    pageGutter: 16,
    plateGap: 12,
  },
} as const;

export const workOrderStatusIcon = {
  requested: "status-requested",
  approved: "status-approved",
  planned: "status-planned",
  scheduled: "status-scheduled",
  in_progress: "status-started",
  on_hold: "hold",
  complete: "status-complete",
  closed: "status-closed",
  cancelled: "lock",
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
    outlineWidth: 1,
    skeleton: { widths: [150, 110, 170, 130, 150, 110, 160], lineHeight: 12 },
  },
} as const;

/**
 * DESIGN.md "Asset picture (#298)": each surface's slot, corner and icon,
 * in px on web and pt on phones.
 */
export const assetPicture = {
  fadeDuration: 150,
  web: {
    header: { size: 88, radius: 16, icon: 40 },
    plate: { size: 64, radius: 16, icon: 32 },
    work: { size: 56, radius: 12, icon: 28 },
    row: { size: 40, radius: 12, icon: 24 },
  },
  native: {
    header: { size: 72, radius: 16, icon: 32 },
    card: { size: 72, radius: 16, icon: 32 },
    plate: { size: 64, radius: 16, icon: 32 },
    work: { size: 48, radius: 12, icon: 24 },
    row: { size: 48, radius: 12, icon: 24 },
  },
  iconTileRatio: 0.62,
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
export const buttonVariants = ["primary", "secondary"] as const;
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

export const shadows = {
  light: {
    sheet:
      "0 1px 2px rgba(17, 19, 23, 0.05), 0 4px 16px rgba(17, 19, 23, 0.04)",
    float:
      "0 8px 24px rgba(17, 19, 23, 0.12), 0 1px 3px rgba(17, 19, 23, 0.08)",
    modal: "0 20px 48px rgba(17, 19, 23, 0.22)",
    scrim: "rgba(17, 19, 23, 0.36)",
  },
  dark: {
    sheet: "0 0 0 1px rgba(255, 255, 255, 0.08)",
    float: "0 0 0 1px rgba(255, 255, 255, 0.08), 0 8px 24px rgba(0, 0, 0, 0.5)",
    modal:
      "0 0 0 1px rgba(255, 255, 255, 0.08), 0 20px 48px rgba(0, 0, 0, 0.56)",
    scrim: "rgba(0, 0, 0, 0.56)",
  },
  scrim: "rgba(17, 19, 23, 0.36)",
} as const;

/** DESIGN.md tempo (from BRAND.md). Durations in ms. */
const tempo = {
  instant: 0,
  press: 120,
  label: 150,
  quick: 200,
  base: 280,
  open: 320,
  back: 240,
  slow: 500,
  reveal: 900,
  /** Exits run at this share of their entry duration. */
  exitRatio: 0.75,
} as const;

/** Expo / Reanimated springs (`r9/handoff/motion-spec.json`). */
const springs = {
  settle: { duration: 400, dampingRatio: 1 },
  sheet: {
    duration: 300,
    dampingRatio: 0.8,
    overshootClamping: true,
    dismissOffset: 0.45,
    dismissVelocityPxPerS: 500,
  },
  drop: { duration: 280, dampingRatio: 0.9 },
  snapBack: {
    duration: 300,
    dampingRatio: 0.85,
    commitAt: 0.82,
  },
} as const;

/** DESIGN.md "Motion: plates have mass; facts don't move". Durations in ms. */
export const motion = {
  easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
  easeInOut: "cubic-bezier(0.65, 0, 0.35, 1)",
  easeDrawer: "cubic-bezier(0.32, 0.72, 0, 1)",
  tempo,
  springs,
  lift: { duration: 150, scale: 1.03, rotateDeg: -2 },
  drop: {
    colourBack: 200,
    placeholderCollapse: { duration: 200, toScale: 0.94 },
  },
  openRecord: {
    duration: tempo.open,
    whiteToViolet: 160,
    contentFade: 160,
    contentDelay: 80,
    oldScreenOut: 120,
    back: tempo.back,
    swipeBackCommit: 0.4,
  },
  toast: { in: 200, out: 150, holdMs: 4000, replaceDelay: 80 },
  pressDuration: tempo.press,
  pressScale: 0.97,
  popoverDuration: tempo.quick,
  segmentDuration: 220,
  drawerEdgeDuration: 350,
  drawerFloatDuration: 200,
  /** Under Reduce Motion everything that moves becomes one opacity fade. */
  reducedFadeDuration: tempo.quick,
  nativeSettle: springs.settle,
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
  /** A held plate follows the finger or pointer 1:1, Reduce Motion or not. */
  readonly dragTracks1to1: true;
  /** A dropped plate lands at once instead of springing into its slot. */
  readonly dropInstant: boolean;
}

/**
 * Motion to use for the system Reduce Motion setting: when on, drop
 * translations, scaling and springs, keep 200ms opacity/colour fades, land
 * drops at once, and use `fade` for native stacks.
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
      dragTracks1to1: true,
      dropInstant: true,
    };
  }
  return {
    pressScale: motion.pressScale,
    pressDuration: motion.pressDuration,
    popoverDuration: motion.popoverDuration,
    segmentDuration: motion.segmentDuration,
    fadeDuration: motion.reducedFadeDuration,
    stackAnimation: "default",
    dragTracks1to1: true,
    dropInstant: false,
  };
}
