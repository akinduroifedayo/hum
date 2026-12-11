// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import { ProgressBar as AriaProgressBar } from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Spinner: work of unknown length. BoardUI's orbiting light (blurred conic
 * arcs) is out; this is Hum's spinner, a ring open on one side turning at
 * 700ms, still under reduced motion (`.hum-spinner` in primitives.css).
 *
 * Announced as an indeterminate progress bar. Pass `aria-hidden` where the
 * control around it already says it is busy, e.g. a pending button.
 */
export type SpinnerSize = "sm" | "md" | "lg";

const SIZES: Record<SpinnerSize, string> = {
  sm: "size-3 border-2",
  md: "size-4 border-2",
  lg: "size-6 border-[2.5px]",
};

export interface SpinnerProps {
  /** 12px (default, Hum's button spinner), 16px or 24px. */
  size?: SpinnerSize;
  "aria-label"?: string;
  "aria-hidden"?: boolean;
  /** Colour comes from the text colour. */
  className?: string;
}

export function SpinnerGlyph({
  size = "sm",
  className,
}: Pick<SpinnerProps, "size" | "className">) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-block shrink-0 box-border rounded-full border-current border-r-transparent",
        "animate-spin motion-reduce:animate-none ui-reduce:animate-none",
        SIZES[size],
        className,
      )}
    />
  );
}

export function Spinner({
  size = "sm",
  "aria-label": ariaLabel,
  "aria-hidden": ariaHidden,
  className,
}: SpinnerProps) {
  if (ariaHidden) return <SpinnerGlyph size={size} className={className} />;
  return (
    <AriaProgressBar
      isIndeterminate
      aria-label={ariaLabel ?? t("web-ui.spinner.loading")}
      className="inline-flex shrink-0"
    >
      <SpinnerGlyph size={size} className={className} />
    </AriaProgressBar>
  );
}
