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
 * `Unlocked | Locked`), in Hum's look (DESIGN.md › Forms and fields):
 *   track    `--bg-elevated` with a 1px line, 2px padding, 2px gap,
 *            `--radius-md`; 32px tall in a toolbar, 36px in a form
 *            (`isField`), 44px under a finger
 *   segment  12px across, `--radius-sm`, body type, tabular figures
 *     selected    `--bg-sheet` with its own `--border-control` outline,
 *                 600 in `--text-primary`
 *     unselected  transparent, 500 in `--text-secondary`; hover lifts it
 *
 * A segment keeps the width of its 600 text, so none moves when the choice
 * does: `data-text` sets that width without drawing. Contents that aren't
 * plain words stay 600 either way.
 *
 * The thumb is React Aria's SelectionIndicator: it moves by the `translate`
 * property only, on `motion-thumb` timing (`--duration-morph`,
 * `--ease-in-out`), and takes the new segment's size at once. BoardUI's
 * measured thumb, which animated width and height, is out. Colour changes
 * are instant. Page navigation keeps the same focus and selection behavior
 * with a narrow indicator under the active destination.
 *
 * Built on React Aria's ToggleButtonGroup with single selection that can't be
 * emptied: arrow keys move focus, Space/Enter selects.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  navigation: [
    "h-auto pointer-coarse:h-auto gap-6 rounded-none border-0 bg-transparent p-0 max-[960px]:gap-4 max-[381px]:gap-3",
    "[&>button]:rounded-none [&>button]:p-0 [&>button]:text-base [&>button]:font-semibold max-[960px]:[&>button]:text-sm max-[381px]:[&>button]:text-[13px]",
    "[&_.motion-thumb]:top-auto [&_.motion-thumb]:h-0.5 [&_.motion-thumb]:rounded-[1px] [&_.motion-thumb]:border-0 [&_.motion-thumb]:bg-text-primary",
  ].join(" "),
  track: [
    "relative m-0 box-border inline-flex h-8 max-w-full min-w-0 items-stretch gap-0.5 p-0.5",
    "rounded-md border border-solid border-hairline bg-segmented-control-background",
    "pointer-coarse:h-11 data-disabled:cursor-not-allowed",
  ].join(" "),
  field: "h-(--height-input)",

  segment: [
    "relative m-0 box-border inline-flex min-w-0 items-center justify-center px-3 py-0 whitespace-nowrap",
    "rounded-sm border-0 bg-transparent font-sans text-body text-text-secondary tabular-nums",
    "cursor-pointer select-none outline-none",
    "ui-hover:text-text-primary data-selected:text-text-primary",
    "ui-press:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    "ui-focus:z-10 ui-focus:ui-focus-ring",
    "ui-disabled",
  ].join(" "),

  thumb: [
    "pointer-events-none absolute inset-0 box-border rounded-sm border border-solid border-control bg-segmented-control-selected-background",
    "motion-thumb",
  ].join(" "),

  words: "font-medium data-selected:font-semibold",
  other: "font-semibold",
  label: "relative min-w-0 truncate",
  fitLabel: "relative min-w-0 whitespace-normal [overflow-wrap:anywhere]",
  // The width of the words at 600, whichever segment is chosen.
  width:
    "after:invisible after:block after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-text)]",
} as const;

export interface SegmentedControlProps
  extends Omit<
    AriaToggleButtonGroupProps,
    "selectionMode" | "disallowEmptySelection" | "className"
  > {
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
  presentation?: "navigation" | "segments";
  /** A field in a form: as tall as the fields beside it. */
  isField?: boolean;
}

export function SegmentedControl({
  presentation = "segments",
  isField = false,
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
      className={cx(
        styles.track,
        isField && styles.field,
        presentation === "navigation" && styles.navigation,
        className,
      )}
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
  fitLabel?: boolean;
}

export function SegmentedControlItem({
  className,
  children,
  fitLabel,
  ref,
  ...props
}: SegmentedControlItemProps) {
  const words = typeof children === "string" ? children : undefined;
  return (
    <AriaToggleButton
      ref={ref}
      {...props}
      className={cx(
        styles.segment,
        words ? styles.words : styles.other,
        fitLabel && "px-2",
        className,
      )}
    >
      <SelectionIndicator className={styles.thumb} />
      <span
        data-text={words}
        className={cx(
          fitLabel ? styles.fitLabel : styles.label,
          words && styles.width,
        )}
      >
        {children}
      </span>
    </AriaToggleButton>
  );
}
