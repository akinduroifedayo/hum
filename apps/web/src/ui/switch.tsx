// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  SwitchButton as AriaSwitchButton,
  SwitchField as AriaSwitchField,
  type SwitchFieldProps as AriaSwitchFieldProps,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Switch, in Hum's look (DESIGN.md › Switches; `.ai-switch` in ai.css):
 *   track  36×20 pill; off `--border-strong`, on Ink (`--text-primary` in
 *          either theme). Never Marigold, cobalt or a platform green or blue.
 *   thumb  16px circle, 2px in, `--shadow-sheet`; off `--text-on-fill`, on
 *          `--bg-sheet`. Slides 16px by transform on `motion-thumb`
 *          timing, mirrored in right-to-left.
 *   row    44px tall, as AiSwitch's target; the label sits beside it in body
 *          type.
 *
 * BoardUI's three sizes and its `rectangle` shape are out (Hum names one
 * switch), as are its gradient track, inset highlight, embossed chip and
 * colour fade: the track colour changes at once.
 *
 * Built on React Aria 1.23's SwitchField and SwitchButton (its Switch is
 * deprecated): native toggle semantics, keyboard support, the label tied to
 * the input. Without `children`, pass `aria-label`.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  // `group/switch`: the track reads hover, press and focus from this label.
  row: [
    "group/switch inline-flex min-h-(--action-tile) min-w-0 items-center gap-2 select-none",
    "font-sans text-body text-text-primary",
    "cursor-pointer ui-disabled",
  ].join(" "),

  track: [
    "relative box-border h-5 w-9 shrink-0 rounded-full",
    "group-ui-hover/switch:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    "group-ui-press/switch:shadow-[inset_0_0_0_999px_var(--border-strong)]",
    "group-ui-focus/switch:ui-focus-ring",
  ].join(" "),
  trackOff: "bg-strong",
  trackOn: "bg-text-primary",

  thumb:
    "pointer-events-none absolute start-0.5 top-0.5 size-4 rounded-full shadow-sheet motion-thumb",
  thumbOff: "bg-on-fill",
  thumbOn:
    "bg-sheet transform-[translateX(16px)] rtl:transform-[translateX(-16px)]",

  text: "min-w-0 [overflow-wrap:anywhere]",
} as const;

export interface SwitchVisualState {
  isSelected: boolean;
}

/**
 * The track and thumb. Pure presentation: the React Aria switch owns the
 * input and passes its state in; hover, press and focus come from the
 * nearest `group/switch` ancestor.
 */
export function SwitchTrack({ state }: { state: SwitchVisualState }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        styles.track,
        state.isSelected ? styles.trackOn : styles.trackOff,
      )}
    >
      <span
        className={cx(
          styles.thumb,
          state.isSelected ? styles.thumbOn : styles.thumbOff,
        )}
      />
    </span>
  );
}

export interface SwitchProps
  extends Omit<AriaSwitchFieldProps, "children" | "className"> {
  /** The switch's own label, beside the track in body type. */
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Switch({ className, children, ref, ...props }: SwitchProps) {
  return (
    <AriaSwitchField
      ref={ref}
      {...props}
      className={cx("flex min-w-0", className)}
    >
      <AriaSwitchButton className={styles.row}>
        {(state) => (
          <>
            <SwitchTrack state={state} />
            {children !== undefined && children !== null ? (
              <span className={styles.text}>{children}</span>
            ) : null}
          </>
        )}
      </AriaSwitchButton>
    </AriaSwitchField>
  );
}
