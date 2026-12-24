// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { cx } from "./cx.ts";
import { Glyph } from "./glyph.tsx";

export interface CheckboxGlyphState {
  isSelected: boolean;
  isIndeterminate: boolean;
  isInvalid?: boolean;
}

/**
 * The 18px checkbox box and its tick (`--checkbox-size`, `--radius-xs`).
 * BoardUI's two sizes (16px, 14px) are out: Hum names one checkbox size.
 *
 * Hum's look: an empty box is the sheet fill with a 1px `--border-control`
 * edge (`--text-secondary` on hover, `--signal-redline-text` when invalid). A
 * ticked or mixed box is filled blue (`--link-fg`) with Hum's `check` or
 * `minus` glyph in the sheet colour, drawn at once: BoardUI's gradient, drop
 * shadow, stroke-draw tick and colour fades are out (no drawn tick
 * animation, 100+ a day).
 *
 * Hover, press and focus come from the nearest `group/checkbox` ancestor (the
 * Checkbox's label), so the proof page can hold them still; selected, mixed
 * and invalid come from `state`.
 */
export function CheckboxGlyph({
  state,
  className,
}: {
  state: CheckboxGlyphState;
  className?: string;
}) {
  const { isSelected, isIndeterminate, isInvalid = false } = state;
  const isMarked = isSelected || isIndeterminate;

  return (
    <span
      aria-hidden="true"
      className={cx(
        // i18n-ignore: Tailwind classes, not words
        "box-border flex size-(--checkbox-size) shrink-0 items-center justify-center rounded-xs border border-solid",
        "group-ui-focus/checkbox:ui-focus-ring",
        isMarked
          ? // A ticked box stays blue under the pointer, as a filled button does.
            // i18n-ignore: Tailwind classes, not words
            "border-link bg-link text-sheet group-ui-hover/checkbox:shadow-[inset_0_0_0_999px_var(--btn-primary-hover-overlay)] group-ui-press/checkbox:shadow-[inset_0_0_0_999px_var(--btn-primary-press-overlay)]"
          : cx(
              "bg-background-primary-default group-ui-press/checkbox:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
              isInvalid
                ? "border-border-error-default"
                : // i18n-ignore: Tailwind classes, not words
                  "border-border-checkbox-default group-ui-hover/checkbox:border-border-checkbox-hover",
            ),
        className,
      )}
    >
      {isIndeterminate ? (
        <Glyph id="minus" size={14} />
      ) : isSelected ? (
        <Glyph id="check" size={14} />
      ) : null}
    </span>
  );
}
