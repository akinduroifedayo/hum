// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ComponentProps, ReactNode } from "react";
import type { TooltipProps as AriaTooltipProps } from "react-aria-components";
import {
  Tooltip as AriaTooltip,
  TooltipTrigger as AriaTooltipTrigger,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";

/**
 * Tooltip: a short label for a control, in Hum's dark-scoped dock surface
 * (DESIGN.md › Component sources, Surfaces: tooltips and toasts use
 * `--bg-dock` and paint its dark value):
 *   surface  `--bg-dock` under `data-theme="dark"`, 1px hairline,
 *            `--radius-lg` (10px), `--shadow-float`, light `--text-primary`.
 *   type     12/17 help type, medium, at most 240px wide.
 *   motion   `motion-pop` (scale 0.95 and opacity from the trigger).
 *
 * Behaviour comes from React Aria's TooltipTrigger / Tooltip: hover and focus
 * open, Escape closes, positioning and collision flipping, and the
 * `aria-describedby` wiring onto the trigger. We only dress the surface.
 *
 *   <TooltipTrigger>
 *     <IconButton icon="info" aria-label="About this asset" />
 *     <Tooltip>Case Packer CP-04</Tooltip>
 *   </TooltipTrigger>
 *
 * The trigger's single child must be focusable (a React Aria Button, or any
 * component built on `useFocusable`). The surface is non-interactive, so
 * moving off the trigger never keeps it open.
 */

export const TOOLTIP_SURFACE = [
  // Over a modal (z-100) and its menus (z-110).
  "pointer-events-none z-120 box-border max-w-60 select-none",
  "rounded-lg border border-solid border-hairline bg-dock px-2.5 py-1.5 shadow-float",
  "font-sans text-help font-medium text-text-primary wrap-break-word",
  "motion-pop",
].join(" ");

// BoardUI's sm/md sizes are dropped: Hum's tooltip is one size.
export interface TooltipProps extends Omit<AriaTooltipProps, "children"> {
  children?: ReactNode;
}

// BoardUI's caret is dropped: its drop shadow is a colour literal and Hum's
// floating surfaces have no arrows.
export function Tooltip({
  children,
  className,
  offset = 8,
  ...props
}: TooltipProps) {
  const direction = useDirection();
  return (
    <AriaTooltip
      dir={direction}
      offset={offset}
      data-theme="dark"
      {...props}
      className={(state) =>
        cx(
          TOOLTIP_SURFACE,
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {children}
    </AriaTooltip>
  );
}

export type TooltipTriggerProps = ComponentProps<typeof AriaTooltipTrigger>;

/** React Aria's default open delay (and close delay) stay: BoardUI's 0 is gone. */
export function TooltipTrigger(props: TooltipTriggerProps) {
  return <AriaTooltipTrigger {...props} />;
}

/**
 * The tooltip drawn in place, with no trigger or positioning: for the proof
 * page's still captures only. Screens use Tooltip.
 */
export function TooltipStill({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="tooltip"
      data-theme="dark"
      className={cx(TOOLTIP_SURFACE, "w-max", className)}
    >
      {children}
    </div>
  );
}
