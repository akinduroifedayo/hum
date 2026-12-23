// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { lookIsNext } from "../look.ts";
import { Counter } from "./counter.tsx";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";

/**
 * Badge: Hum's status pill, an icon and a word (`Ready`, `Not ready`,
 * `Needs review`, `Locked`). BoardUI's `badge.tsx` only re-exports its
 * numeric Counter under the old name; Hum's Badge is the pill the fit table
 * names instead ("Status pills, chips, tags: pill anatomy (icon and word)
 * stays"), and its count, where it has one, is a Counter after the word.
 *
 * Hum's look (DESIGN.md › Shapes; the `status-pill` style): 22px tall at
 * default text size, `--radius-status` (6px), 3px top and bottom, 6px start
 * and 8px end padding, 4px gap, Pill type (12px / 600) with tabular
 * figures, 14px icon before the word.
 *
 *   clear   → `--signal-clear-bg` / `-text`, check-circle by default
 *   amber   → `--signal-amber-bg` / `-text`, warning triangle by default
 *   redline → `--signal-redline-bg` / `-text`, alert circle by default
 *   focus   → `--signal-focus-bg` / `--signal-focus`, info by default
 *   neutral → `--bg-tray` fill, hairline, `--text-secondary` (Locked, asset state)
 *   outline → no fill, strong line, ink (Requested, Approved, Planned, Scheduled)
 *
 * The Deutan rule (DESIGN.md › The Deutan Rule): a status is never colour
 * only. A signal colour always carries its icon, so the four shapes stay
 * distinct (check = clear, triangle = amber, circle-bang = redline);
 * override `icon` with another status id where a screen names one.
 *
 * `truncate` cuts the word with `…` and puts it in `title`; only list rows
 * do that (DESIGN.md › Long text). Elsewhere a pill keeps its whole word and
 * moves to its own line when it does not fit; `wrap` lets a long label (a
 * list of checks) wrap inside the pill once it fills that line, rather than
 * being cut.
 *
 * `variant="agent"` is the `Agent` audit badge (DESIGN.md › Outside agents):
 * 20px, `--radius-tag` (5px), `--bg-elevated` fill, inset `--border-strong`
 * line, 11px / 600, no icon.
 *
 * In the new look `look.css` reads `data-badge` and shows a status as its
 * icon and word alone, with no pill and no fill.
 */

export type BadgeColor =
  | "neutral"
  | "outline"
  | "clear"
  | "amber"
  | "redline"
  | "focus";

type BadgeVariant = "status" | "agent";

export interface BadgeProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, "color"> {
  color?: BadgeColor;
  variant?: BadgeVariant;
  /** The 14px icon before the word. Signal colours default to their shape. */
  icon?: GlyphId;
  /** A count after the word, in mono (`Backlog 12`). Never animates. */
  count?: number;
  /** List rows only: cut the word with `…`, full text in `title`. */
  truncate?: boolean;
  /** Long labels only: the words wrap inside the pill once it fills its line. */
  wrap?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLSpanElement>;
}

/** The status shape each signal colour carries unless a screen names another. */
const BADGE_ICONS: Partial<Record<BadgeColor, GlyphId>> = {
  clear: "check-circle",
  amber: "warning",
  redline: "alert",
  focus: "info",
};

const styles = {
  base: "box-border inline-flex max-w-full min-w-0 items-center align-middle whitespace-nowrap font-sans font-semibold tabular-nums",
  variant: {
    status: "min-h-5.5 gap-1 rounded-status py-0.75 ps-1.5 pe-2 text-pill",
    agent:
      "h-5 gap-1 rounded-tag bg-elevated px-1.5 text-meta text-text-primary shadow-[inset_0_0_0_1px_var(--border-strong)]",
  },
  color: {
    neutral:
      "bg-tray text-text-secondary shadow-[inset_0_0_0_1px_var(--border-hairline)]",
    outline:
      "bg-transparent text-text-primary shadow-[inset_0_0_0_1px_var(--border-strong)]",
    clear: "bg-signal-clear-bg text-signal-clear-text",
    amber: "bg-signal-amber-bg text-signal-amber-text",
    redline: "bg-signal-redline-bg text-signal-redline-text",
    focus: "bg-signal-focus-bg text-signal-focus",
  },
} as const;

export function Badge({
  color = "neutral",
  variant = "status",
  icon,
  count,
  truncate = false,
  wrap = false,
  className,
  title,
  children,
  ref,
  ...props
}: BadgeProps) {
  const isAgent = variant === "agent";
  const glyph = isAgent ? undefined : (icon ?? BADGE_ICONS[color]);
  return (
    <span
      ref={ref}
      title={
        title ??
        (truncate && typeof children === "string" ? children : undefined)
      }
      className={cx(
        styles.base,
        styles.variant[variant],
        !isAgent && styles.color[color],
        // A whole pill never shrinks; a truncating one gives way in its row.
        !truncate && "shrink-0",
        className,
      )}
      data-badge={lookIsNext() ? (isAgent ? "agent" : color) : undefined}
      {...props}
    >
      {glyph ? <Glyph id={glyph} size={14} /> : null}
      <span
        className={
          truncate
            ? "min-w-0 truncate"
            : wrap
              ? "min-w-0 whitespace-normal"
              : undefined
        }
      >
        {children}
      </span>
      {count !== undefined ? <Counter color="primary">{count}</Counter> : null}
    </span>
  );
}
