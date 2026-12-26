// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { Counter } from "./counter.tsx";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";

/**
 * Badge: Hum's status, an icon and a word (`Ready`, `Not ready`,
 * `Needs review`, `Locked`) with no pill and no fill. BoardUI's `badge.tsx`
 * only re-exports its numeric Counter under the old name, and Hum's count,
 * where a status has one, is a Counter after the word.
 *
 * The word is 13px / 500 on an 18px line with tabular figures, 4px after its
 * 14px icon.
 *
 *   clear   → `--signal-clear-text`, check-circle by default
 *   amber   → `--signal-amber-text`, warning triangle by default
 *   redline → `--signal-redline-text`, alert circle by default
 *   focus   → `--signal-focus`, info by default (In progress, Sent)
 *   neutral → `--text-secondary` (Locked, Retired)
 *   outline → `--text-primary`, its icon in `--link-fg` (Requested, Approved, Planned, Scheduled)
 *   ink     → `--text-primary`, its icon too (asset state)
 *
 * The Deutan rule (DESIGN.md › The Deutan Rule): a status is never colour
 * only. A signal colour always carries its icon, so the four shapes stay
 * distinct (check = clear, triangle = amber, circle-bang = redline);
 * override `icon` with another status id where a screen names one.
 *
 * `truncate` cuts the word with `…` and puts it in `title`; only list rows
 * do that (DESIGN.md › Long text). Elsewhere a status keeps its whole word and
 * moves to its own line when it does not fit; `wrap` lets a long label (a
 * list of checks) wrap once it fills that line, rather than being cut.
 *
 * `variant="agent"` is the `Agent` audit badge (DESIGN.md › Outside agents).
 * It names who acted, so it keeps its box: 20px, `--radius-tag` (5px),
 * `--bg-elevated` fill, inset `--border-strong` line, 600, no icon.
 */

export type BadgeColor =
  | "neutral"
  | "outline"
  | "ink"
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
  /** Long labels only: the words wrap once they fill their line. */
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
  base: "box-border inline-flex max-w-full min-w-0 items-center align-middle whitespace-nowrap font-sans tabular-nums",
  variant: {
    status: "min-h-4.5 gap-1 text-[13px]/[18px] font-medium",
    agent:
      "h-5 gap-1 rounded-tag bg-elevated px-1.5 text-meta font-semibold text-text-primary shadow-[inset_0_0_0_1px_var(--border-strong)]",
  },
  color: {
    neutral: "text-text-secondary",
    // i18n-ignore: Tailwind classes, not words
    outline: "text-text-primary [&_svg]:text-link",
    ink: "text-text-primary",
    clear: "text-signal-clear-text",
    amber: "text-signal-amber-text",
    redline: "text-signal-redline-text",
    focus: "text-signal-focus",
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
        // A whole status never shrinks; a truncating one gives way in its row.
        !truncate && "shrink-0",
        className,
      )}
      data-badge={isAgent ? "agent" : color}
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
