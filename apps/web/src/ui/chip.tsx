// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  ToggleButton as AriaToggleButton,
  ToggleButtonGroup as AriaToggleButtonGroup,
  type ToggleButtonGroupProps as AriaToggleButtonGroupProps,
  type ToggleButtonProps as AriaToggleButtonProps,
} from "react-aria-components";
import { Counter } from "./counter.tsx";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";

/**
 * Chip: a filter chip that turns on and off (`All 58`, `Ready 40`,
 * `Not ready 18`, `Down 2`; `Status: Planned, Scheduled`).
 *
 *   <ChipGroup aria-label="Readiness" defaultSelectedKeys={["all"]}>
 *     <Chip id="all" count={58}>All</Chip>
 *     <Chip id="ready" count={40}>Ready</Chip>
 *   </ChipGroup>
 *
 * BoardUI's Chip is a coloured label span; Hum's coloured label is Badge
 * (icon and word, never colour only), so this Chip is Hum's filter chip
 * instead, built on React Aria's ToggleButton (`aria-pressed`, or a radio in
 * a single-select ChipGroup).
 *
 * Hum's look (DESIGN.md › Filters are one control everywhere; the shipped
 * `triage-chip` and `inbox-chip`; the design lead's #881 target, board 01):
 * 36px tall, a full pill, `--bg-sheet` fill with the control border,
 * 11px / 600 ink, an optional 14px icon before the word and a mono
 * `--text-muted` count after it. Selected is an ink fill with sheet-coloured
 * text and a tick in the icon's place, never Marigold or violet. Hover lays
 * the hairline overlay over the fill, as Button does; press is Hum's
 * `scale(0.97)`; colour changes are instant. BoardUI's bold / subtle /
 * caption sizes and its ten colours are out: Hum has one filter chip, and
 * colour belongs to status (Badge).
 */

export interface ChipProps
  extends Omit<AriaToggleButtonProps, "children" | "className"> {
  /** The 14px icon before the word (a filter's own icon). */
  icon?: GlyphId;
  /** A count after the word, in mono. Never animates. */
  count?: number;
  children: ReactNode;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

// i18n-ignore: Tailwind classes, not words
const styles = {
  base: [
    "group relative m-0 box-border inline-flex h-9 max-w-full min-w-0 shrink-0 items-center gap-1.5 px-3",
    "rounded-full border border-solid border-control bg-sheet",
    "font-sans text-meta font-semibold whitespace-nowrap text-text-primary",
    "cursor-pointer select-none outline-none",
    "not-data-selected:ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    "data-selected:border-transparent data-selected:bg-text-primary data-selected:text-sheet",
    "button-press-motion ui-focus:ui-focus-ring ui-disabled",
  ].join(" "),
  label: "min-w-0 truncate",
  count: "group-data-selected:text-current",
} as const;

export function Chip({
  icon,
  count,
  children,
  className,
  ref,
  ...props
}: ChipProps) {
  return (
    <AriaToggleButton
      ref={ref}
      {...props}
      className={cx(styles.base, className)}
    >
      {({ isSelected }) => (
        <>
          {isSelected ? (
            <Glyph id="check" size={14} />
          ) : icon ? (
            <Glyph id={icon} size={14} />
          ) : null}
          <span className={styles.label}>{children}</span>
          {count !== undefined ? (
            <Counter className={styles.count}>{count}</Counter>
          ) : null}
        </>
      )}
    </AriaToggleButton>
  );
}

export interface ChipGroupProps
  extends Omit<AriaToggleButtonGroupProps, "children" | "className"> {
  /** Chip children, each with an `id`. */
  children: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A row of filter chips that wraps, 6px apart. Single select by default,
 * with one chip always on (`All` or a filter), as Hum's tray chips work.
 */
export function ChipGroup({
  selectionMode = "single",
  disallowEmptySelection = selectionMode === "single",
  children,
  className,
  ref,
  ...props
}: ChipGroupProps) {
  return (
    <AriaToggleButtonGroup
      ref={ref}
      selectionMode={selectionMode}
      disallowEmptySelection={disallowEmptySelection}
      {...props}
      className={cx("flex min-w-0 flex-wrap items-center gap-1.5", className)}
    >
      {children}
    </AriaToggleButtonGroup>
  );
}
