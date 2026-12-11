// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  ToggleButton as AriaToggleButton,
  ToggleButtonGroup as AriaToggleButtonGroup,
  type ToggleButtonGroupProps as AriaToggleButtonGroupProps,
  type ToggleButtonProps as AriaToggleButtonProps,
  SelectionIndicator,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Single-select segmented control (`Details | Activity`, `US | Metric`,
 * `Unlocked | Locked`), in Hum's look (DESIGN.md › Inputs & Segmented
 * Controls; `.hum-segmented` in primitives.css):
 *   track    recessed tray fill, 1px hairline, 2px padding, 2px gap,
 *            `--radius-md`, 34px tall
 *   segment  12px across, `--radius-sm`, Geist 13px / 600
 *     selected    raised thumb (sheet in light, elevated fill with its
 *                 hairline in dark), `--shadow-sheet`, `--text-primary`
 *     unselected  transparent, `--text-secondary`; hover lifts the text
 *
 * The thumb is React Aria's SelectionIndicator: it moves by the `translate`
 * property only, on `motion-thumb` timing (`--duration-morph`,
 * `--ease-in-out`), and takes the new segment's size at once. BoardUI's
 * measured thumb, which animated width and height, is out. Colour changes
 * are instant. BoardUI's `plain` variant (no track, no thumb) is out: Hum
 * names no such look.
 *
 * Built on React Aria's ToggleButtonGroup with single selection that can't be
 * emptied: arrow keys move focus, Space/Enter selects.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  track: [
    "relative m-0 box-border inline-flex h-(--height-input) max-w-full min-w-0 items-stretch gap-0.5 p-0.5",
    "rounded-md border border-solid border-hairline bg-segmented-control-background",
    "data-disabled:cursor-not-allowed",
  ].join(" "),

  segment: [
    "relative m-0 box-border inline-flex min-w-0 items-center justify-center px-3 py-0 whitespace-nowrap",
    "rounded-sm border-0 bg-transparent font-sans text-body font-semibold text-text-secondary",
    "cursor-pointer select-none outline-none",
    "ui-hover:text-text-primary data-selected:text-text-primary",
    "ui-press:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    "ui-focus:z-10 ui-focus:ui-focus-ring",
    "ui-disabled",
  ].join(" "),

  thumb: [
    "pointer-events-none absolute inset-0 rounded-sm bg-segmented-control-selected-background shadow-sheet",
    "motion-thumb",
  ].join(" "),

  label: "relative min-w-0 truncate",
} as const;

export interface SegmentedControlProps
  extends Omit<
    AriaToggleButtonGroupProps,
    "selectionMode" | "disallowEmptySelection" | "className"
  > {
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function SegmentedControl({
  className,
  children,
  ref,
  ...props
}: SegmentedControlProps) {
  return (
    <AriaToggleButtonGroup
      ref={ref}
      selectionMode="single"
      disallowEmptySelection
      {...props}
      className={cx(styles.track, className)}
    >
      {children}
    </AriaToggleButtonGroup>
  );
}

export interface SegmentedControlItemProps
  extends Omit<AriaToggleButtonProps, "children" | "className"> {
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

export function SegmentedControlItem({
  className,
  children,
  ref,
  ...props
}: SegmentedControlItemProps) {
  return (
    <AriaToggleButton
      ref={ref}
      {...props}
      className={cx(styles.segment, className)}
    >
      <SelectionIndicator className={styles.thumb} />
      <span className={styles.label}>{children}</span>
    </AriaToggleButton>
  );
}

/** Style maps, exported so Tabs draws the same tray and thumb. */
export const segmentedControlStyles = styles;
