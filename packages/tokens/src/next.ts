// The new look (DESIGN.md "New look, behind the switch"), off by default. The
// colours are for web, iPhone and Android. Everything from `nextDepth` down is
// web only: type, sizes, depth and motion. `css.ts` emits the web's share under
// `[data-look="next"]`.
import {
  type ColorTokenName,
  colorTokenNames,
  type PrimitiveName,
  primitives,
  type Scheme,
  type TokenValue,
  type TypeRole,
  tokenValue,
  type WebTypeStyle,
} from "./tokens.ts";

const p = (primitive: PrimitiveName) => ({ primitive }) as const;
const t = (token: string) => ({ token }) as const;

/** Names only the new look has. */
const added = {
  light: {
    "header-rule": "#D0D6E0",
    "link-fg": p("register-blue"),
    "rail-bg": p("register-ink"),
    "rail-count-bg": p("redline-fill"),
    "rail-count-fg": p("white"),
    "data-series-2": "#1A93A3",
    "data-series-3": "#AE3577",
    "data-limit": "#B4690E",
  },
  dark: {
    "header-rule": "#3B475C",
    "link-fg": p("register-glow"),
    "rail-bg": "#0B0F18",
    "rail-count-bg": p("redline-fill"),
    "rail-count-fg": p("white"),
    "data-series-2": "#178695",
    "data-series-3": "#EE82B8",
    "data-limit": p("amber-text-dark"),
  },
} as const satisfies Record<Scheme, Record<string, TokenValue>>;

export type NextAddedName = keyof (typeof added)["light"];
export type NextColorName = ColorTokenName | NextAddedName;

/** Today's names that take another value. */
const changed: Readonly<
  Record<Scheme, Readonly<Partial<Record<ColorTokenName, TokenValue>>>>
> = {
  light: {
    "bg-ground": p("register-paper"),
    "bg-sheet": p("white"),
    "bg-elevated": "#F8F9FC",
    "bg-skeleton": p("register-line"),
    "text-primary": p("register-ink"),
    "text-secondary": "#5A667B",
    "text-muted": t("text-secondary"),
    "border-hairline": p("register-line"),
    "border-strong": "#C2C9D6",
    "border-control": "#838EA3",
    "focus-ring-gap": p("white"),
    "signal-focus-bg": "#EAEFFF",
    "tab-current-bg": t("signal-focus-bg"),
    "signal-amber": t("signal-amber-text"),
    "signal-amber-text": "#8F5000",
    "signal-clear-text": "#057A4F",
    "signal-redline-text": p("redline-text"),
    "data-series-1": p("register-blue"),
    "data-last-period": "#6C86E6",
  },
  dark: {
    "bg-ground": p("register-night"),
    "bg-dock": t("rail-bg"),
    "bg-sheet": p("register-panel"),
    "bg-elevated": "#1C2433",
    "bg-skeleton": p("register-steel"),
    "text-primary": p("register-ice"),
    "text-secondary": p("register-mist"),
    "text-muted": t("text-secondary"),
    "border-hairline": p("register-steel"),
    "border-strong": "#4A566C",
    "border-control": "#6A7893",
    "focus-ring": p("register-glow"),
    "signal-focus-bg": "#20304F",
    "tab-current-bg": t("signal-focus-bg"),
    "signal-amber-text": p("amber-text-dark"),
    "signal-clear-text": p("clear-text-dark"),
    "signal-redline-text": p("redline-text-dark"),
    "data-series-1": p("register-glow"),
    "data-last-period": "#5B78C4",
  },
};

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

/** What the rail, and only the rail, sets for itself and what it holds. */
export const nextRailTokens: Readonly<Record<Scheme, RailColors>> = {
  light: { ...railShared, "tab-current-bg": "#304A94" },
  dark: { ...railShared, "tab-current-bg": "#263A70" },
};

export const nextColorNames = [
  ...colorTokenNames,
  ...(Object.keys(added.light) as NextAddedName[]),
] as readonly NextColorName[];

/** The raw value a token has under the new look: its own, else today's. */
export function nextTokenValue(
  scheme: Scheme,
  name: NextColorName,
): TokenValue {
  if (name in added[scheme]) return added[scheme][name as NextAddedName];
  const token = name as ColorTokenName;
  return changed[scheme][token] ?? tokenValue(scheme, token);
}

function resolve(
  name: NextColorName,
  read: (name: NextColorName) => TokenValue,
): string {
  let value = read(name);
  for (let hops = 0; hops < nextColorNames.length; hops += 1) {
    if (typeof value === "string") return value;
    if ("primitive" in value) return primitives[value.primitive];
    value = read(value.token as NextColorName);
  }
  throw new Error(`Token references loop at ${name}`);
}

/**
 * Every new-look colour as a final value, on the page or inside the rail. A
 * page token keeps its page value in the rail even when it points at a name the
 * rail changes, because CSS resolves it on the page.
 */
export function nextResolvedColors(
  scheme: Scheme,
  scope: "page" | "rail" = "page",
): Readonly<Record<NextColorName, string>> {
  const rail: Partial<Record<NextColorName, TokenValue>> =
    scope === "rail" ? nextRailTokens[scheme] : {};
  const onPage = (name: NextColorName) => nextTokenValue(scheme, name);
  const inRail = (name: NextColorName) => rail[name] ?? onPage(name);
  return Object.fromEntries(
    nextColorNames.map((name) => [
      name,
      resolve(name, name in rail ? inRail : onPage),
    ]),
  ) as Record<NextColorName, string>;
}

/** Panels lie flat on the ground, and the page has no wash. */
export const nextDepth = {
  "shadow-sheet": "none",
  "wash-page": "none",
  "lift-bg": "var(--bg-sheet)",
  "lift-shadow": "0 0 0 1px var(--border-hairline)",
} as const;

export const nextWebType: Readonly<
  Record<Exclude<TypeRole, "telemetry">, WebTypeStyle>
> = {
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
};

/** The page title at `maxWidth` px and narrower. */
export const nextNarrowTitle = {
  maxWidth: 767,
  size: 22,
  lineHeight: 1.2727,
} as const;

/** px */
export const nextSizes = {
  "radius-action": 8,
  "radius-sheet": 10,
  "height-btn-primary": 32,
  "height-btn-secondary": 32,
  "height-input": 36,
  "web-row-height": 40,
} as const;

/** ms: what Reduce Motion leaves of a move, one fade. */
export const nextReducedFade = 150;
