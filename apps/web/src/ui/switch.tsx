// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import {
  type ReactNode,
  type Ref,
  type RefCallback,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  SwitchButton as AriaSwitchButton,
  SwitchField as AriaSwitchField,
  type SwitchFieldProps as AriaSwitchFieldProps,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Switch, in Hum's look (DESIGN.md › Forms and fields):
 *   track  36×20 pill; off `--border-control`, on blue (`--link-fg`).
 *   thumb  16px circle, 2px in, `--shadow-sheet`; off `--text-on-fill`, on
 *          `--bg-sheet`. Slides 16px by transform in `--duration-press`,
 *          mirrored in right-to-left; it jumps with reduced motion.
 *   row    44px tall, the switch's target; the label sits beside it in body
 *          type. With `labelPlacement="start"` the label comes first and
 *          the track sits at the row's far end (a settings row that is all
 *          one label). Without a label the row is a 44px square with the
 *          track in the middle, for rows that name it from elsewhere.
 *
 * BoardUI's three sizes and its `rectangle` shape are out (Hum names one
 * switch), as are its gradient track, inset highlight, embossed chip and
 * colour fade: the track colour changes at once.
 *
 * Built on React Aria 1.23's SwitchField and SwitchButton (its Switch is
 * deprecated): native toggle semantics, keyboard support, the label tied to
 * the input. Without `children`, pass `aria-label` or `aria-labelledby`.
 * `id`, `aria-describedby` and `inputRef` reach the input. React Aria keeps
 * `aria-busy` off the input, so `isBusy` sets it there.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  // `group/switch`: the track reads hover, press and focus from this label.
  // `relative`: the hidden input stays in its own row. Without it, tabbing to
  // a switch far down a list scrolls the whole app out of view.
  row: [
    "group/switch relative inline-flex min-h-(--action-tile) min-w-0 items-center gap-2 select-none",
    "font-sans text-body text-text-primary",
    "cursor-pointer ui-disabled",
  ].join(" "),
  rowStart: "w-full justify-between gap-3",
  rowBare: "min-w-(--action-tile) justify-center",

  track: [
    "relative box-border h-5 w-9 shrink-0 rounded-full",
    // Both tracks keep their colour under the pointer, as a filled button
    // does: a grey veil would make on look like off.
    "group-ui-hover/switch:shadow-[inset_0_0_0_999px_var(--btn-primary-hover-overlay)]",
    "group-ui-press/switch:shadow-[inset_0_0_0_999px_var(--btn-primary-press-overlay)]",
    "group-ui-focus/switch:ui-focus-ring",
  ].join(" "),
  trackOff: "bg-control",
  trackOn: "bg-link",

  thumb:
    "pointer-events-none absolute start-0.5 top-0.5 size-4 rounded-full shadow-sheet motion-thumb [--thumb-duration:var(--duration-press)]",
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
  /** `start` puts the label first and the track at the row's far end. */
  labelPlacement?: "end" | "start";
  /** Marks the input `aria-busy` while its change is saving. */
  isBusy?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Switch({
  className,
  children,
  labelPlacement = "end",
  isBusy = false,
  inputRef,
  ref,
  ...props
}: SwitchProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const setInput: RefCallback<HTMLInputElement> = useCallback(
    (node) => {
      input.current = node;
      if (typeof inputRef === "function") inputRef(node);
      else if (inputRef) inputRef.current = node;
    },
    [inputRef],
  );
  useEffect(() => {
    if (isBusy) input.current?.setAttribute("aria-busy", "true");
    else input.current?.removeAttribute("aria-busy");
  }, [isBusy]);
  const hasText = children !== undefined && children !== null;
  const text = hasText ? <span className={styles.text}>{children}</span> : null;
  return (
    <AriaSwitchField
      ref={ref}
      {...props}
      inputRef={setInput}
      className={cx("flex min-w-0", className)}
    >
      <AriaSwitchButton
        className={cx(
          styles.row,
          !hasText && styles.rowBare,
          hasText && labelPlacement === "start" && styles.rowStart,
        )}
      >
        {(state) =>
          labelPlacement === "start" ? (
            <>
              {text}
              <SwitchTrack state={state} />
            </>
          ) : (
            <>
              <SwitchTrack state={state} />
              {text}
            </>
          )
        }
      </AriaSwitchButton>
    </AriaSwitchField>
  );
}
