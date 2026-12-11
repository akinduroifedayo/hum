// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { HTMLAttributes, Ref } from "react";
import { cx } from "./cx.ts";

/**
 * StatusDot: the dot status shape, for sync and progress (`Synced`,
 * `Queued`, `Stopped`). A 12px tinted halo with a 6px solid dot centred on
 * it, BoardUI's anatomy on Hum's signal tokens:
 *   clear   → halo `--signal-clear-bg`,   dot `--signal-clear`
 *   amber   → halo `--signal-amber-bg`,   dot `--signal-amber`
 *   redline → halo `--signal-redline-bg`, dot `--signal-redline`
 *   focus   → halo `--signal-focus-bg`,   dot `--signal-focus`
 *   neutral → halo `--bg-tray`,           dot `--text-muted`
 * Both themes come from the tokens, so BoardUI's dark-mode halo fade is out.
 *
 * Always beside a word, never alone (DESIGN.md › The Deutan Rule: a status
 * is never colour only, and Redline and Amber look alike to many readers).
 * The dot is hidden from assistive technology; the word next to it is what
 * a screen reader hears. It never pulses or blinks.
 *
 *   <span className="inline-flex items-center gap-1.5">
 *     <StatusDot color="redline" />Stopped
 *   </span>
 */

export type StatusDotColor =
  | "clear"
  | "amber"
  | "redline"
  | "focus"
  | "neutral";

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  color?: StatusDotColor;
  ref?: Ref<HTMLSpanElement>;
}

const styles = {
  base: "inline-flex size-3 shrink-0 items-center justify-center rounded-full",
  halo: {
    clear: "bg-signal-clear-bg",
    amber: "bg-signal-amber-bg",
    redline: "bg-signal-redline-bg",
    focus: "bg-signal-focus-bg",
    neutral: "bg-tray",
  },
  dot: {
    clear: "bg-signal-clear",
    amber: "bg-signal-amber",
    redline: "bg-signal-redline",
    focus: "bg-signal-focus",
    neutral: "bg-text-tertiary",
  },
} as const;

export function StatusDot({
  color = "clear",
  className,
  ref,
  ...props
}: StatusDotProps) {
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cx(styles.base, styles.halo[color], className)}
      {...props}
    >
      <span className={cx("size-1.5 rounded-full", styles.dot[color])} />
    </span>
  );
}
