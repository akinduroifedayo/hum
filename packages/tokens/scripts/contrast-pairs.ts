// The rows of DESIGN.md's "Verified WCAG Contrast Matrix". `generate-design-md.ts`
// writes the table from this list and `test/contrast.test.ts` checks it.
import {
  type ColorTokenName,
  type ContrastLevel,
  type PrimitiveName,
  primitives,
  resolveColor,
  type Scheme,
} from "../src/index.ts";

/** A token, or a primitive a component paints directly (`redline-fill`). */
type Colour = ColorTokenName | PrimitiveName;

export interface Pair {
  readonly row: string;
  readonly scheme: Scheme;
  readonly fg: string;
  readonly bg: string;
  readonly level: ContrastLevel;
}

const hex = (scheme: Scheme, name: Colour) =>
  name in primitives
    ? primitives[name as PrimitiveName]
    : resolveColor(scheme, name as ColorTokenName);

const pair = (
  scheme: Scheme,
  row: string,
  fg: Colour,
  bg: Colour,
  level: ContrastLevel = "AA",
): Pair => ({ row, scheme, fg: hex(scheme, fg), bg: hex(scheme, bg), level });

const both = (
  row: string,
  fg: Colour,
  bg: Colour,
  level: ContrastLevel = "AA",
): Pair[] => [
  pair("light", row, fg, bg, level),
  pair("dark", row, fg, bg, level),
];

export const pairs: readonly Pair[] = [
  ...both("--bg-ground w/ ink", "text-primary", "bg-ground"),
  ...both("--bg-dock w/ ink", "text-primary", "bg-dock"),
  ...both("--bg-inverse w/ white", "white", "bg-inverse"),
  ...both("--bg-tray w/ ink", "text-primary", "bg-tray"),
  ...both("--bg-sheet w/ ink", "text-primary", "bg-sheet"),
  ...both("--bg-skeleton on ground", "bg-skeleton", "bg-ground", "skeleton"),
  ...both("--bg-skeleton on sheet", "bg-skeleton", "bg-sheet", "skeleton"),
  ...both(
    "--bg-skeleton on elevated",
    "bg-skeleton",
    "bg-elevated",
    "skeleton",
  ),
  ...both("--bg-elevated w/ ink", "text-primary", "bg-elevated"),
  ...both("--hold-panel-bg w/ ink", "text-primary", "hold-panel-bg"),
  ...both("--text-secondary on sheet", "text-secondary", "bg-sheet"),
  ...both("--text-secondary on tray", "text-secondary", "bg-tray"),
  ...both("--text-muted on sheet", "text-muted", "bg-sheet"),
  ...both("--text-muted on tray", "text-muted", "bg-tray"),
  ...both("--text-muted on elevated", "text-muted", "bg-elevated"),
  ...both("--border-control on sheet", "border-control", "bg-sheet", "AA-UI"),
  ...both("--border-control on tray", "border-control", "bg-tray", "AA-UI"),
  ...both(
    "--border-control on elevated",
    "border-control",
    "bg-elevated",
    "AA-UI",
  ),
  ...both(
    "--border-control on focus tint",
    "border-control",
    "signal-focus-bg",
    "AA-UI",
  ),
  ...both("--focus-ring on sheet", "focus-ring", "bg-sheet", "AA-UI"),
  pair(
    "light",
    "--focus-ring on its gap",
    "focus-ring",
    "focus-ring-gap",
    "AA-UI",
  ),
  ...both("--focus-ring-on-dock", "focus-ring-on-dock", "bg-dock", "AA-UI"),
  ...both("--nav-fg on dock", "nav-fg", "bg-dock"),
  ...both("--nav-current fg on bg", "nav-current-fg", "nav-current-bg"),
  ...both("--tab-current fg on bg", "tab-current-fg", "tab-current-bg"),
  ...both("--signal-focus on sheet", "signal-focus", "bg-sheet"),
  ...both("--signal-focus on focus tint", "signal-focus", "signal-focus-bg"),
  ...both("--btn-primary fg on bg", "btn-primary-fg", "btn-primary-bg"),
  pair(
    "light",
    "--signal-clear UI on sheet",
    "signal-clear",
    "bg-sheet",
    "AA-UI",
  ),
  ...both("--signal-clear-text on sheet", "signal-clear-text", "bg-sheet"),
  ...both(
    "--signal-clear-text on tint",
    "signal-clear-text",
    "signal-clear-bg",
  ),
  pair(
    "light",
    "--signal-amber UI on sheet",
    "signal-amber",
    "bg-sheet",
    "AA-UI",
  ),
  ...both(
    "--signal-amber UI on hold panel",
    "signal-amber",
    "hold-panel-bg",
    "AA-UI",
  ),
  ...both("--signal-amber-text on sheet", "signal-amber-text", "bg-sheet"),
  ...both(
    "--signal-amber-text on tint",
    "signal-amber-text",
    "signal-amber-bg",
  ),
  pair(
    "light",
    "--signal-redline UI on sheet",
    "signal-redline",
    "bg-sheet",
    "AA-UI",
  ),
  ...both("--signal-redline-text on sheet", "signal-redline-text", "bg-sheet"),
  ...both(
    "--signal-redline-text on tint",
    "signal-redline-text",
    "signal-redline-bg",
  ),
  ...both("Destructive label", "white", "redline-fill"),
  ...both("--data-series-2 on sheet", "data-series-2", "bg-sheet", "AA-UI"),
  ...both("--data-series-3 on sheet", "data-series-3", "bg-sheet", "AA-UI"),
];
