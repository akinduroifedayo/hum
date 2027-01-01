import type { ReactNode } from "react";

/**
 * The 24 parts (#881) and the Work report's ChartEnds (#1707). The gallery must show every one. ButtonGroup
 * and StatusDot stay out (the design lead's #881 targets, section 3).
 */
// i18n-ignore: component names, shown as code on a developer page
export const PARTS = [
  "Button",
  "IconButton",
  "Badge",
  "Chip",
  "SegmentedControl",
  "Tabs",
  "TagGroup",
  "Input",
  "Textarea",
  "NumberField",
  "Checkbox",
  "Radio",
  "Switch",
  "Select",
  "DateField",
  "TimeField",
  "Combobox",
  "Modal",
  "Drawer",
  "Toast",
  "Skeleton",
  "Tooltip",
  "Popover",
  "Menu",
  "ChartEnds",
] as const;
export type PartName = (typeof PARTS)[number];

/**
 * States a part is shown in. `hover`, `focus` and `pressed` are forced by the
 * page (a `data-force` wrapper the parts' `ui-hover`, `ui-focus` and
 * `ui-press` variants read), so a still capture shows them; the rest come from
 * the part's own props. `open` shows an overlay's surface in place.
 */
const STATES = [
  "rest",
  "hover",
  "focus",
  "pressed",
  "selected",
  "open",
  "disabled",
  "busy",
  "error",
  "problem",
  "long",
] as const;
export type StateName = (typeof STATES)[number];

export const FORCED: ReadonlySet<StateName> = new Set([
  "hover",
  "focus",
  "pressed",
]);

export interface GalleryEntry {
  part: PartName;
  states: readonly StateName[];
  render(state: StateName): ReactNode;
}

/** One group file's share of the gallery: entries keyed by part. */
export type GalleryGroup<P extends PartName> = {
  [K in P]: Omit<GalleryEntry, "part">;
};
