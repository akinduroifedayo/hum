import {
  type ColorTokenName,
  depth,
  displayTitleCap,
  liftAndroidRadius,
  liftShadow,
  type NativeTypeRole,
  nativeFontFamilies,
  nativeType,
  primitives,
  resolvedColors,
  type Scheme,
} from "./tokens.ts";

/**
 * Expo theme keys mapped to the web CSS token they share a value with
 * (DESIGN.md contrast matrix columns "Semantic CSS Var" and "Expo theme Key").
 * The first 22 keys are DESIGN.md's `humTheme`; the rest are the keys DESIGN.md
 * lists after it, so phone screens can draw every colour the web CSS has.
 */
export const themeKeyToCssToken = {
  canvas: "bg-ground",
  surface: "bg-sheet",
  surfaceSubtle: "bg-tray",
  surfaceElevated: "bg-elevated",
  dock: "bg-dock",
  textPrimary: "text-primary",
  textSecondary: "text-secondary",
  textMuted: "text-muted",
  hairline: "border-hairline",
  ctaPrimaryBg: "btn-primary-bg",
  ctaPrimaryFg: "btn-primary-fg",
  focus: "signal-focus",
  focusBg: "signal-focus-bg",
  clear: "signal-clear",
  clearText: "signal-clear-text",
  clearBg: "signal-clear-bg",
  amber: "signal-amber",
  amberText: "signal-amber-text",
  amberBg: "signal-amber-bg",
  redline: "signal-redline",
  redlineText: "signal-redline-text",
  redlineBg: "signal-redline-bg",
  // Additions beyond DESIGN.md's theme.ts listing:
  textOnFill: "text-on-fill",
  controlLine: "border-control",
  hairlineStrong: "border-strong",
  focusRing: "focus-ring",
  brandViolet: "brand-violet",
  tabCurrentBg: "tab-current-bg",
  tabCurrentFg: "tab-current-fg",
  holdPanelBg: "hold-panel-bg",
  interlockBlockedBorder: "interlock-blocked-border",
  skeleton: "bg-skeleton",
  inverseBg: "bg-inverse",
  navHairline: "nav-hairline",
  dataSeries1: "data-series-1",
  dataLastPeriod: "data-last-period",
  dataLimit: "data-limit",
  link: "link-fg",
  headerRule: "header-rule",
  railBg: "rail-bg",
} as const satisfies Record<string, ColorTokenName>;

/** What sits on the navy `railBg`: the values the web gives its rail. */
export const railKeyToCssToken = {
  railText: "text-primary",
  railTextQuiet: "nav-fg",
  railSelectedBg: "tab-current-bg",
  railSelectedText: "tab-current-fg",
  railLine: "border-hairline",
  railOutline: "border-strong",
} as const satisfies Record<string, ColorTokenName>;

export type ThemeKey =
  | keyof typeof themeKeyToCssToken
  | keyof typeof railKeyToCssToken;
export type HumColors = Readonly<Record<ThemeKey, string>>;

function buildColors(scheme: Scheme): HumColors {
  const pick = (
    keys: Readonly<Record<string, ColorTokenName>>,
    css: Readonly<Record<ColorTokenName, string>>,
  ) => Object.entries(keys).map(([key, token]) => [key, css[token]]);
  return Object.fromEntries([
    ...pick(themeKeyToCssToken, resolvedColors(scheme)),
    ...pick(railKeyToCssToken, resolvedColors(scheme, "rail")),
  ]) as Record<ThemeKey, string>;
}

/** Expo / React Native 1:1 token map, generated from the same source as tokens.css. */
export const humTheme: Readonly<Record<Scheme, HumColors>> = {
  light: buildColors("light"),
  dark: buildColors("dark"),
};

/**
 * The theme for the system appearance. React Native's `useColorScheme()` can
 * return `null` or `undefined` when unknown; that falls back to light.
 */
export function themeForScheme(scheme: string | null | undefined): HumColors {
  return scheme === "dark" ? humTheme.dark : humTheme.light;
}

export type NativePlatform = "ios" | "android";

/** The page wash for a phone's `react-native-svg` gradient: stops in pt or dp. */
export interface NativeWash {
  readonly color: string;
  /** Where the wash is fully gone. */
  readonly height: number;
  readonly stops: readonly { readonly at: number; readonly alpha: number }[];
}

/** The wash on a main tab root. */
export function nativeWash(scheme: Scheme): NativeWash {
  const { color, stops } = depth[scheme].wash;
  return {
    color: primitives[color],
    height: stops[stops.length - 1]?.at ?? 0,
    stops,
  };
}

export interface NativeLift {
  readonly backgroundColor: string;
  readonly boxShadow: string;
  readonly borderRadius?: number;
}

/**
 * The style for the one lifted card on a phone screen. Android adds its `16dp`
 * radius; iOS keeps the card's own.
 */
export function nativeLift(
  platform: NativePlatform,
  scheme: Scheme,
): NativeLift {
  const style = {
    backgroundColor: resolvedColors(scheme)[depth[scheme].lift.surface],
    boxShadow: liftShadow(scheme, platform),
  };
  return platform === "android"
    ? { ...style, borderRadius: liftAndroidRadius }
    : style;
}

export interface NativeTextStyle {
  fontSize: number;
  fontWeight: "400" | "500" | "600" | "700";
  fontFamily: string;
  fontVariant?: "tabular-nums"[];
}

/**
 * Platform mono face for telemetry until JetBrains Mono is bundled in the app.
 * Both keep `tabular-nums` so ticking digits never jitter.
 */
export const nativeMonoFallback: Readonly<Record<NativePlatform, string>> = {
  ios: "Menlo",
  android: "monospace",
};

/** Barlow draws the title roles, the sizes from 20 up. */
const isDisplay = (size: number) => size >= 20;

/**
 * A React Native text style for a type role. Sizes are base sizes; leave
 * `allowFontScaling` on so Dynamic Type and Android font scale apply.
 * Telemetry and pills (badges, counts) keep tabular figures so a running
 * count never shifts its neighbours (DESIGN.md "The Tabular Figures Rule").
 */
export function nativeTextStyle(
  platform: NativePlatform,
  role: NativeTypeRole,
): NativeTextStyle {
  const s = nativeType[platform][role];
  const style: NativeTextStyle = {
    fontSize: s.size,
    fontWeight: String(s.weight) as NativeTextStyle["fontWeight"],
    fontFamily: isDisplay(s.size)
      ? nativeFontFamilies.display
      : nativeFontFamilies.sans,
  };
  if (role === "telemetry") style.fontFamily = nativeMonoFallback[platform];
  if (role === "telemetry" || role === "pill")
    style.fontVariant = ["tabular-nums"];
  return style;
}

/**
 * The `maxFontSizeMultiplier` that stops a Barlow title at `displayTitleCap`
 * (DESIGN.md "The Display Title Cap"); `undefined` for every other role, which
 * keeps scaling.
 */
export function nativeTitleMaxScale(
  platform: NativePlatform,
  role: NativeTypeRole,
): number | undefined {
  const { size } = nativeType[platform][role];
  return isDisplay(size) ? displayTitleCap / size : undefined;
}

/**
 * The phone record and list sizes of DESIGN.md "Phones": `pt` on iPhone, `dp`
 * on Android, at the standard text size.
 */
export const phoneSizes = {
  sidePadding: 16,
  recordBar: { ios: 48, android: 56 },
  target: { ios: 44, android: 48 },
  statusIcon: 17,
  tabs: { height: { ios: 44, android: 48 }, radius: 12 },
  row: { paddingVertical: 12 },
  card: { radius: 18 },
  panel: { radius: 20, padding: 16 },
  machinePicture: { size: 72, radius: 16, icon: 32 },
  check: { minHeight: 64, buttonHeight: 48, buttonRadius: 12 },
  fact: { minHeight: 40, tappable: { ios: 44, android: 48 } },
  barButton: { height: 56, radius: 14 },
} as const;

export interface PhoneTextStyle extends NativeTextStyle {
  lineHeight: number;
  letterSpacing?: number;
}

export type PhoneTypeRole =
  | "listTitle"
  | "recordTitle"
  | "status"
  | "rowTitle"
  | "rowMeta"
  | "checkTitle"
  | "checkReason"
  | "fact"
  | "barButton";

function text(
  fontSize: number,
  lineHeight: number,
  fontWeight: NativeTextStyle["fontWeight"],
  em?: number,
): PhoneTextStyle {
  return {
    fontFamily: nativeFontFamilies.sans,
    fontSize,
    lineHeight,
    fontWeight,
    // React Native takes points, DESIGN.md gives em.
    ...(em === undefined ? {} : { letterSpacing: fontSize * em }),
  };
}

const sharedType = {
  status: text(15, 20, "400"),
  rowTitle: text(16, 22, "600"),
  rowMeta: text(14, 18, "400"),
  checkTitle: text(16, 21, "600"),
  checkReason: text(14, 18, "400"),
  fact: text(16, 22, "400"),
  barButton: text(17, 22, "600"),
};

export const phoneType: Readonly<
  Record<NativePlatform, Readonly<Record<PhoneTypeRole, PhoneTextStyle>>>
> = {
  ios: {
    ...sharedType,
    listTitle: text(34, 40, "700", -0.03),
    recordTitle: text(28, 33, "700", -0.028),
  },
  android: {
    ...sharedType,
    listTitle: text(26, 33, "700", -0.03),
    recordTitle: text(26, 33, "700", -0.028),
  },
};
