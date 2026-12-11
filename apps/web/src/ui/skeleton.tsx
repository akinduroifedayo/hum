// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx.ts";

/**
 * Skeleton: placeholders in the shape of the content that is on its way.
 *
 *   <Skeleton shape="circle" className="size-10" />
 *   <SkeletonText lines={3} />
 *   <Skeleton isLoaded={asset != null}><AssetHeader … /></Skeleton>
 *
 * Hum's look (DESIGN.md › Component sources, theme map: "Skeleton sheen →
 * Hum's still `--bg-skeleton` block"; the `hum-skeleton` style): a still
 * `--bg-skeleton` block that switches with the theme. BoardUI's sweeping
 * sheen and its reduced-motion pulse are out: skeletons never move
 * (Motion limits: no loops, no shimmer).
 *
 * With children, a Skeleton sizes itself to them: it lays the real content
 * out invisibly, then, once `isLoaded`, cross-fades the block away on
 * `--duration-fade`, opacity only. BoardUI's 4px blur-in is out (no blur).
 *
 * Skeletons are hidden from assistive technology; mark the region that is
 * loading with `aria-busy`.
 */

export type SkeletonShape = "rect" | "text" | "circle";

const styles = {
  block: "block bg-skeleton",
  shape: {
    rect: "rounded-md",
    text: "rounded-status",
    circle: "rounded-full",
  },
} as const;

// i18n-ignore: Tailwind classes, not words
const FRAME = "relative block";
// i18n-ignore: Tailwind classes, not words
const FADE = "transition-opacity duration-(--duration-fade) ease-out";

export interface SkeletonProps {
  /** `rect` (radius 8, default), `text` (radius 6, as `hum-skeleton`), or `circle`. */
  shape?: SkeletonShape;
  /** With children: show them once true, fading them in. */
  isLoaded?: boolean;
  /** Size and placement, e.g. `h-3 w-40` or `size-10`. */
  className?: string;
  style?: CSSProperties;
  /** Real content to measure the placeholder from and reveal when loaded. */
  children?: ReactNode;
}

export function Skeleton({
  shape = "rect",
  isLoaded = false,
  className,
  style,
  children,
}: SkeletonProps) {
  if (children === undefined) {
    return (
      <span
        aria-hidden="true"
        className={cx(styles.block, styles.shape[shape], className)}
        style={style}
      />
    );
  }

  return (
    <span className={cx(FRAME, className)} style={style}>
      <span
        aria-hidden={!isLoaded || undefined}
        inert={!isLoaded}
        className={cx("block", FADE, isLoaded ? "opacity-100" : "opacity-0")}
      >
        {children}
      </span>
      <span
        aria-hidden="true"
        className={cx(
          styles.block,
          styles.shape[shape],
          "pointer-events-none absolute inset-0",
          FADE,
          isLoaded && "opacity-0",
        )}
      />
    </span>
  );
}

export interface SkeletonTextProps {
  /** Number of lines. Default 3; the last one runs 60% wide. */
  lines?: number;
  /** Line height. Default `h-3`, the 12px bar of `hum-skeleton`. */
  lineClassName?: string;
  className?: string;
}

export function SkeletonText({
  lines = 3,
  lineClassName = "h-3",
  className,
}: SkeletonTextProps) {
  return (
    <span
      aria-hidden="true"
      className={cx("flex w-full flex-col gap-2", className)}
    >
      {Array.from({ length: lines }, (_, line) => (
        <Skeleton
          key={line}
          shape="text"
          className={cx(
            lineClassName,
            line === lines - 1 && lines > 1 ? "w-3/5" : "w-full",
          )}
        />
      ))}
    </span>
  );
}
