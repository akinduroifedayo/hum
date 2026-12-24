// The one Hum token source (DESIGN.md "Colors: Three-Layer Token Implementation",
// "Typography", "Shapes", "Elevation & Depth"). Web CSS (`tokens.css`) and the
// Expo theme (`theme.ts`) are both generated from this file. Change values here
// only together with DESIGN.md; `test/design-md.test.ts` fails on any drift.

/** Layer 1: primitives. Emitted as `--hum-<name>`. */
export const primitives = {
  "register-ink": "#192239",
  "register-paper": "#F4F6FA",
  "register-line": "#E3E7ED",
  "register-blue": "#304FD3",
  "register-night": "#10151F",
  "register-panel": "#161D2A",
  "register-steel": "#2D3749",
  "register-mist": "#ADBBD2",
  "register-ice": "#EFF4FF",
  "register-glow": "#9CB6FF",
  "violet-950": "#1A1033",
  "marigold-300": "#F5BD54",
  "porcelain-50": "#F7F3EC",
  "violet-700": "#304FD3",
  "violet-600": "#3658D6",
  "violet-300": "#9CB6FF",
  // The light web rail and footer (DESIGN.md "Web rail and footer")
  "violet-25": "#F4F6FA",
  white: "#FFFFFF",
  // Graphite: the cool neutral that lines and inverse surfaces still use
  "graphite-50": "#F3F4F8",
  "graphite-900": "#14161C",
  "graphite-950": "#090B0F",
  "ink-900": "#17161B",
  // Signals: a fill, a text value per theme and a tint per theme
  "clear-fill": "#067D51",
  "clear-text-dark": "#5ED99E",
  "clear-tint": "#E6F9EE",
  "clear-tint-dark": "#0D2B1C",
  "amber-text-dark": "#FEB674",
  "amber-tint": "#FEF3E9",
  "amber-tint-dark": "#36210D",
  "redline-fill": "#D73431",
  "redline-fill-hover": "#C52C2A",
  "redline-text": "#B32322",
  "redline-text-dark": "#FEA69C",
  "redline-tint": "#FFEDEB",
  "redline-tint-dark": "#391A17",
  // The scale picker
  "cobalt-600": "#2563EB",
  "cobalt-400": "#60A5FA",
  // Capacity hatching (pattern fills, not state colour)
  "crimson-950": "#3A1518",
  "crimson-900": "#4A1A1D",
  "crimson-200": "#FBD5D0",
  "crimson-100": "#FDECEA",
} as const;

export type PrimitiveName = keyof typeof primitives;

/** A token value: a literal colour, a primitive, or another semantic token. */
export type TokenValue =
  | string
  | { readonly primitive: PrimitiveName }
  | { readonly token: string };

const p = (primitive: PrimitiveName) => ({ primitive }) as const;
const t = (token: string) => ({ token }) as const;

/** Layers 2 and 3 for Light Daylight. Emitted as `--<name>`. */
const light = {
  // Semantic
  "bg-ground": p("register-paper"),
  "bg-dock": p("violet-25"),
  "bg-tray": p("register-paper"),
  "bg-sheet": p("white"),
  "bg-elevated": "#F8F9FC",
  "bg-skeleton": p("register-line"),
  "bg-inverse": p("graphite-900"),
  "text-primary": p("register-ink"),
  "text-secondary": "#5A667B",
  "text-muted": t("text-secondary"),
  "text-on-fill": p("white"),
  "link-fg": p("register-blue"),
  "border-hairline": p("register-line"),
  "border-strong": "#C2C9D6",
  "border-control": "#7C879E",
  /** The line under a heading, darker than a hairline. */
  "header-rule": "#D0D6E0",
  "focus-ring": p("register-blue"),
  "focus-ring-gap": p("white"),
  "focus-ring-on-dock": t("focus-ring"),
  "brand-violet": p("violet-700"),
  "signal-focus": p("register-blue"),
  "signal-focus-bg": "#EAEFFF",
  "signal-clear": p("clear-fill"),
  "signal-clear-text": "#057A4F",
  "signal-clear-bg": p("clear-tint"),
  "signal-amber": t("signal-amber-text"),
  "signal-amber-text": "#8F5000",
  "signal-amber-bg": p("amber-tint"),
  "signal-redline": p("redline-fill"),
  "signal-redline-text": p("redline-text"),
  "signal-redline-bg": p("redline-tint"),
  // Component
  "btn-primary-bg": p("register-blue"),
  "btn-primary-fg": p("white"),
  "btn-primary-hover-overlay": "rgba(16, 21, 31, 0.06)",
  "btn-primary-press-overlay": "rgba(16, 21, 31, 0.1)",
  "nav-fg": t("text-secondary"),
  "nav-current-bg": t("brand-violet"),
  "nav-current-fg": t("text-on-fill"),
  "nav-hairline": "rgba(48, 79, 211, 0.1)",
  "nav-hover-bg": "rgba(48, 79, 211, 0.06)",
  "nav-press-bg": "rgba(48, 79, 211, 0.1)",
  "rail-bg": p("register-ink"),
  "rail-count-bg": p("redline-fill"),
  "rail-count-fg": p("white"),
  "tab-current-bg": t("signal-focus-bg"),
  "tab-current-fg": p("violet-700"),
  "hold-panel-bg": p("register-paper"),
  "interlock-blocked-bg": t("signal-amber-bg"),
  "interlock-blocked-border": "rgba(152, 87, 4, 0.35)",
  "capacity-over-a": p("crimson-200"),
  "capacity-over-b": p("crimson-100"),
  "data-series-1": p("register-blue"),
  "data-series-2": "#1A93A3",
  "data-series-3": "#AE3577",
  "data-last-period": "#6C86E6",
  "data-limit": "#B4690E",
} as const satisfies Record<string, TokenValue>;

export type ColorTokenName = keyof typeof light;

const darkOverrides = {
  "bg-ground": p("register-night"),
  "bg-dock": t("rail-bg"),
  "bg-tray": p("register-night"),
  "bg-sheet": p("register-panel"),
  "bg-elevated": "#1C2433",
  "bg-skeleton": p("register-steel"),
  "bg-inverse": p("graphite-950"),
  "text-primary": p("register-ice"),
  "text-secondary": p("register-mist"),
  "link-fg": p("register-glow"),
  "border-hairline": p("register-steel"),
  "border-strong": "#4A566C",
  "border-control": "#6E7C98",
  "header-rule": "#3B475C",
  "focus-ring": p("register-glow"),
  "focus-ring-gap": t("bg-sheet"),
  "brand-violet": p("violet-600"),
  "signal-focus": p("register-glow"),
  "signal-focus-bg": "#20304F",
  "signal-clear": p("clear-text-dark"),
  "signal-clear-text": p("clear-text-dark"),
  "signal-clear-bg": p("clear-tint-dark"),
  "signal-amber-text": p("amber-text-dark"),
  "signal-amber-bg": p("amber-tint-dark"),
  "signal-redline": p("redline-text-dark"),
  "signal-redline-text": p("redline-text-dark"),
  "signal-redline-bg": p("redline-tint-dark"),
  "btn-primary-hover-overlay": "rgba(255, 255, 255, 0.08)",
  "btn-primary-press-overlay": "rgba(255, 255, 255, 0.12)",
  "nav-hairline": "rgba(156, 182, 255, 0.1)",
  "nav-hover-bg": "rgba(255, 255, 255, 0.08)",
  "nav-press-bg": "rgba(255, 255, 255, 0.12)",
  "rail-bg": "#0B0F18",
  "tab-current-fg": p("violet-300"),
  "hold-panel-bg": p("register-panel"),
  "interlock-blocked-border": "rgba(254, 182, 116, 0.42)",
  "capacity-over-a": p("crimson-900"),
  "capacity-over-b": p("crimson-950"),
  "data-series-1": p("register-glow"),
  "data-series-2": "#178695",
  "data-series-3": "#EE82B8",
  "data-last-period": "#5B78C4",
  "data-limit": p("amber-text-dark"),
} as const satisfies Partial<Record<ColorTokenName, TokenValue>>;

const railShared = {
  "nav-fg": "#B9C4DA",
  "text-secondary": t("nav-fg"),
  "text-muted": t("nav-fg"),
  "text-primary": p("white"),
  "tab-current-fg": p("white"),
  "nav-hover-bg": "rgba(255, 255, 255, 0.08)",
  "nav-press-bg": "rgba(255, 255, 255, 0.14)",
  "bg-elevated": "rgba(255, 255, 255, 0.08)",
  "bg-sheet": "rgba(255, 255, 255, 0.08)",
  "nav-hairline": "rgba(255, 255, 255, 0.12)",
  "border-hairline": "rgba(255, 255, 255, 0.12)",
  "border-strong": "rgba(255, 255, 255, 0.2)",
  "focus-ring-on-dock": p("white"),
  "focus-ring-gap": t("rail-bg"),
} as const satisfies Partial<Record<ColorTokenName, TokenValue>>;

type RailColors = Readonly<Partial<Record<ColorTokenName, TokenValue>>>;

export type Scheme = "light" | "dark";
export const schemes: readonly Scheme[] = ["light", "dark"];

/** What the navy rail sets for itself and what it holds, in place of the page's. */
export const railTokens: Readonly<Record<Scheme, RailColors>> = {
  light: { ...railShared, "tab-current-bg": "#304A94" },
  dark: { ...railShared, "tab-current-bg": "#263A70" },
};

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

/** Where a colour is drawn: on the page, or inside the navy rail. */
export type ColorScope = "page" | "rail";

/**
 * The final colour string a token has in a scheme, with every reference
 * followed. A token the rail doesn't set keeps its page value there, even when
 * it points at a name the rail changes, because CSS resolves it on the page.
 */
export function resolveColor(
  scheme: Scheme,
  name: ColorTokenName,
  scope: ColorScope = "page",
): string {
  const rail: RailColors = scope === "rail" ? railTokens[scheme] : {};
  const own = name in rail;
  const read = (token: ColorTokenName) =>
    (own ? rail[token] : undefined) ?? tokenValue(scheme, token);
  const seen = new Set<string>();
  let value: TokenValue = read(name);
  for (;;) {
    if (typeof value === "string") return value;
    if ("primitive" in value) return primitives[value.primitive];
    if (seen.has(value.token) || !(value.token in light)) {
      throw new Error(`Bad token reference ${value.token} from ${name}`);
    }
    seen.add(value.token);
    value = read(value.token as ColorTokenName);
  }
}

/** Every colour token resolved for one scheme. */
export function resolvedColors(
  scheme: Scheme,
  scope: ColorScope = "page",
): Readonly<Record<ColorTokenName, string>> {
  return Object.fromEntries(
    colorTokenNames.map((name) => [name, resolveColor(scheme, name, scope)]),
  ) as Record<ColorTokenName, string>;
}

// ---------------------------------------------------------------- Typography

export const fontFamilies = {
  display:
    "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  sans: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

export const nativeFontFamilies = {
  display: "Geist",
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
 * Web type scale (DESIGN.md front matter `typography`): Geist at a dense desk
 * size, 14px for reading and 12.5px for the smallest text.
 */
export const webType: Readonly<Record<TypeRole, WebTypeStyle>> = {
  "title-page": {
    family: "display",
    size: 24,
    weight: 600,
    lineHeight: 1.3333,
    letterSpacing: -0.022,
  },
  "title-section": {
    family: "sans",
    size: 14,
    weight: 600,
    lineHeight: 1.4286,
    letterSpacing: -0.006,
  },
  "row-title": {
    family: "sans",
    size: 14,
    weight: 500,
    lineHeight: 1.4286,
    letterSpacing: 0,
  },
  body: {
    family: "sans",
    size: 14,
    weight: 400,
    lineHeight: 1.4286,
    letterSpacing: 0,
  },
  meta: {
    family: "sans",
    size: 12.5,
    weight: 400,
    lineHeight: 1.44,
    letterSpacing: 0,
  },
  pill: {
    family: "sans",
    size: 12.5,
    weight: 500,
    lineHeight: 1.44,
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

/** The web page title at `maxWidth` px and narrower. */
export const webNarrowTitle = {
  maxWidth: 767,
  size: 22,
  lineHeight: 1.2727,
} as const;

export interface NativeTypeStyle {
  /** pt on iOS, sp on Android; scaled by the system font size setting */
  readonly size: number;
  readonly weight: 400 | 500 | 600 | 700;
}

/** `readout-total` is drawn mono, with tabular figures. */
export type NativeTypeRole =
  | TypeRole
  | "body-large"
  | "large-title"
  | "readout-total";

export const nativeType: Readonly<
  Record<"ios" | "android", Readonly<Record<NativeTypeRole, NativeTypeStyle>>>
> = {
  ios: {
    "large-title": { size: 38, weight: 700 },
    "readout-total": { size: 30, weight: 700 },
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
    "readout-total": { size: 30, weight: 700 },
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

/**
 * Titles stop growing at this size (px on web, pt on iOS, sp on
 * Android) when the person raises their text size; every other role keeps
 * scaling (DESIGN.md "The Display Title Cap").
 */
export const displayTitleCap = 40;

/** px per rem: the browser default the web title's rem size assumes. */
export const webRootFontSize = 16;

// ------------------------------------------------------- Shapes and spacing

/** px, pt or dp (DESIGN.md front matter `rounded`, "Shapes"). */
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

/** px: the corners the web draws tighter than the phones. */
export const webRadius = { action: 8, sheet: 10 } as const;

/** px, on the 4px grid (DESIGN.md front matter `spacing`, "Layout"). */
export const spacing = {
  unit: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  page: 24,
  "3xl": 32,
} as const;

export const controlHeight = {
  web: {
    buttonPrimary: 32,
    buttonSecondary: 32,
    input: 36,
  },
  native: { button: 50, buttonPinned: 56, input: 44 },
} as const;

/** Shell sizes in px (web) and pt/dp (phone). */
export const enamelLayout = {
  web: {
    sidebar: 76,
    narrowBar: 52,
    statusBar: 30,
    row: 40,
    listPlate: 280,
    plannerSlot: { width: 124, height: 136 },
    pageGutter: 24,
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

/** `sheet` is the phones' only: web panels lie flat (`webFlat`). */
export const shadows = {
  light: {
    sheet:
      "0 1px 2px rgba(20, 22, 28, 0.05), 0 4px 16px rgba(20, 22, 28, 0.04)",
    float:
      "0 8px 24px rgba(20, 22, 28, 0.12), 0 1px 3px rgba(20, 22, 28, 0.08)",
    modal: "0 20px 48px rgba(20, 22, 28, 0.22)",
    scrim: "rgba(20, 22, 28, 0.36)",
  },
  dark: {
    sheet: "0 0 0 1px rgba(255, 255, 255, 0.08)",
    float: "0 0 0 1px rgba(255, 255, 255, 0.08), 0 8px 24px rgba(0, 0, 0, 0.5)",
    modal:
      "0 0 0 1px rgba(255, 255, 255, 0.08), 0 20px 48px rgba(0, 0, 0, 0.56)",
    scrim: "rgba(0, 0, 0, 0.56)",
  },
  scrim: "rgba(20, 22, 28, 0.36)",
} as const;

/** One wash stop: the tint's opacity at a distance from the page top (pt or dp). */
export interface WashStop {
  readonly at: number;
  readonly alpha: number;
}

/** The page wash on a phone's main tabs (DESIGN.md "Pass 2 look › Wash"). */
export interface Wash {
  readonly color: PrimitiveName;
  readonly stops: readonly WashStop[];
}

/** The one lifted card on a phone screen (DESIGN.md "Pass 2 look › Lift"). */
export interface Lift {
  readonly surface: ColorTokenName;
  /** The `1px` ring round the card. */
  readonly ring: string;
  /** The `1px` top edge, or null for none. */
  readonly edge: PrimitiveName | null;
  /** The shadow outside the ring, by platform; null for none. */
  readonly shadow: Readonly<Record<"ios" | "android", string | null>>;
}

/** Wash and lift per scheme, for the phone theme. The web has neither. */
export const depth: Readonly<
  Record<Scheme, { readonly wash: Wash; readonly lift: Lift }>
> = {
  light: {
    wash: {
      color: "violet-700",
      stops: [
        { at: 0, alpha: 0.09 },
        { at: 150, alpha: 0.054 },
        { at: 320, alpha: 0 },
      ],
    },
    lift: {
      surface: "bg-sheet",
      ring: "rgba(48, 79, 211, 0.08)",
      edge: null,
      shadow: {
        ios: "0 1px 2px rgba(20, 22, 28, 0.05), 0 10px 28px rgba(48, 79, 211, 0.08)",
        // Material level 2, violet-tinted, never animated.
        android:
          "0 1px 2px rgba(20, 22, 28, 0.1), 0 2px 6px 2px rgba(48, 79, 211, 0.07)",
      },
    },
  },
  dark: {
    wash: {
      color: "violet-600",
      stops: [
        { at: 0, alpha: 0.22 },
        { at: 150, alpha: 0.12 },
        { at: 340, alpha: 0 },
      ],
    },
    lift: {
      surface: "bg-elevated",
      ring: "rgba(255, 255, 255, 0.1)",
      edge: "violet-300",
      shadow: { ios: null, android: null },
    },
  },
};

/** Android draws the lifted card at this radius (dp); iOS keeps the card's own. */
export const liftAndroidRadius = 16;

/** The web is flat: a panel is a hairline on the ground, and no page has a wash. */
export const webFlat = {
  "shadow-sheet": "none",
  "wash-page": "none",
  "lift-bg": "var(--bg-sheet)",
  "lift-shadow": "0 0 0 1px var(--border-hairline)",
} as const;

/** The lift's whole box shadow (top edge, ring, shadow) for one platform. */
export function liftShadow(
  scheme: Scheme,
  platform: "ios" | "android",
): string {
  const { ring, edge, shadow } = depth[scheme].lift;
  return [
    edge ? `inset 0 1px 0 ${primitives[edge]}` : null,
    `0 0 0 1px ${ring}`,
    shadow[platform],
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
}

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

/** One Settle move: its entrance and, if it leaves, its exit. Durations in ms. */
interface SettleMove {
  readonly enter: number;
  readonly exit?: number;
}

const withExit = (enter: number) =>
  ({ enter, exit: Math.round(enter * tempo.exitRatio) }) as const;

/**
 * DESIGN.md "Settle motion tokens" (#818): every UI transition is one of
 * these four moves. Each becomes `--duration-<name>` and, with an exit,
 * `--duration-<name>-exit`. Press has no exit: release returns on the same
 * token.
 */
export const settle = {
  press: { enter: 120 },
  popover: withExit(160),
  morph: withExit(200),
  drawer: withExit(320),
} as const satisfies Record<string, SettleMove>;

export type SettleName = keyof typeof settle;

/** The Settle table with plain numbers, so Reduce Motion can zero it. */
export type SettleDurations = {
  readonly [K in SettleName]: {
    readonly [P in keyof (typeof settle)[K]]: number;
  };
};

/** DESIGN.md "Motion: plates have mass; facts don't move". Durations in ms. */
export const motion = {
  easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
  easeInOut: "cubic-bezier(0.77, 0, 0.175, 1)",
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
  settle,
  pressScale: 0.97,
  /** Under Reduce Motion everything that moves becomes one opacity fade. */
  reducedFadeDuration: tempo.quick,
  /** The same fade on the web. */
  webReducedFadeDuration: tempo.label,
  nativeSettle: springs.settle,
} as const;

export interface MotionSettings {
  readonly pressScale: number;
  /** Settle durations; all zero under Reduce Motion. */
  readonly settle: SettleDurations;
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
      settle: {
        press: { enter: 0 },
        popover: { enter: 0, exit: 0 },
        morph: { enter: 0, exit: 0 },
        drawer: { enter: 0, exit: 0 },
      },
      fadeDuration: motion.reducedFadeDuration,
      stackAnimation: "fade",
      dragTracks1to1: true,
      dropInstant: true,
    };
  }
  return {
    pressScale: motion.pressScale,
    settle,
    fadeDuration: motion.reducedFadeDuration,
    stackAnimation: "default",
    dragTracks1to1: true,
    dropInstant: false,
  };
}
