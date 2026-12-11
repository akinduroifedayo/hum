// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { HTMLAttributes, Ref } from "react";
import { cx } from "./cx.ts";

/**
 * Counter: a count beside a word (`Not ready 18`, `All agents 4`, a Badge's
 * `Backlog 12`). A plain number: it changes at 0ms, never counts up or rolls
 * (DESIGN.md › Component sources, Motion limits: counts never animate).
 *
 * Hum's look (DESIGN.md › Tabular Figures Rule; the `inbox-count` chip
 * count): JetBrains Mono 11px with tabular figures, no fill. BoardUI's
 * filled pill (12/16 semibold on a blue or grey fill, 4px radius) is out:
 * Hum's counts are bare mono figures, and a count is never coloured.
 *   - neutral → `--text-muted` (a chip's count)
 *   - primary → the colour it sits in (a Badge's count, a selected chip's)
 */

export type CounterColor = "primary" | "neutral";

export interface CounterProps extends HTMLAttributes<HTMLSpanElement> {
  color?: CounterColor;
  ref?: Ref<HTMLSpanElement>;
}

const styles = {
  base: "inline-flex items-center font-mono text-meta font-medium tabular-nums whitespace-nowrap",
  color: {
    primary: "text-current",
    neutral: "text-text-tertiary",
  },
} as const;

export function Counter({
  color = "neutral",
  className,
  ref,
  ...props
}: CounterProps) {
  return (
    <span
      ref={ref}
      className={cx(styles.base, styles.color[color], className)}
      {...props}
    />
  );
}
