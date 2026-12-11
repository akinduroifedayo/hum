// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
  Group as AriaGroup,
  ToggleButton as AriaToggleButton,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";

/**
 * Button group: a row of secondary buttons fused into one control, items
 * split by hairlines and only the outer corners rounded. The toolbar or
 * filter pattern ("Left | Center | Right"). For a switch between views, use
 * SegmentedControl.
 *
 * Hum's skin: the secondary Button's raised fill and strong border on
 * `--radius-md`, 34px (28px small), 600 weight, 16px icons (14px small).
 * BoardUI's colour fade on hover is out (transform and opacity only); hover
 * lays the hairline overlay over the fill, as Button does.
 *
 * An item given `isSelected` is a React Aria ToggleButton (`aria-pressed`,
 * `data-selected`) and keeps the pressed overlay while on. Without it, the
 * item is a plain action.
 */

type ButtonGroupSize = "medium" | "small";

// i18n-ignore: Tailwind classes, not words
const styles = {
  group: [
    "isolate inline-flex items-stretch overflow-hidden",
    "rounded-md border border-solid border-strong bg-raised",
  ].join(" "),

  item: [
    "relative m-0 box-border inline-flex items-center justify-center gap-1 py-0 whitespace-nowrap",
    "border-0 border-solid border-strong bg-transparent font-sans text-body font-semibold text-text-primary",
    // The divider between items: an item's own end border, since its
    // `border-0` would beat the group's zero-specificity `divide-x`.
    "not-last:border-e",
    "cursor-pointer select-none outline-none",
    "ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    "ui-press:shadow-[inset_0_0_0_999px_var(--border-strong)]",
    "data-selected:shadow-[inset_0_0_0_999px_var(--border-strong)]",
    "ui-focus:z-10 ui-focus:ui-focus-ring",
    "ui-disabled",
  ].join(" "),

  size: {
    medium: "h-(--height-btn-primary) px-3",
    small: "h-7 px-2.5",
  },

  iconOnlySize: {
    medium: "w-(--height-btn-primary) px-0",
    small: "w-7 px-0",
  },

  icon: { medium: 16, small: 14 },
} as const;

/* ------------------------------------------------------------------- group */

export interface ButtonGroupProps {
  /** ButtonGroupItem children. */
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
  ref?: Ref<HTMLDivElement>;
}

export function ButtonGroup({
  children,
  className,
  ref,
  ...props
}: ButtonGroupProps) {
  return (
    <AriaGroup ref={ref} className={cx(styles.group, className)} {...props}>
      {children}
    </AriaGroup>
  );
}

/* -------------------------------------------------------------------- item */

// What a plain item and a toggle item both take.
export interface ButtonGroupItemProps
  extends Pick<
    AriaButtonProps,
    | "id"
    | "isDisabled"
    | "onPress"
    | "autoFocus"
    | "aria-label"
    | "aria-labelledby"
    | "aria-describedby"
  > {
  size?: ButtonGroupSize;
  /** Makes the item a toggle: on keeps the pressed overlay, sets aria-pressed. */
  isSelected?: boolean;
  onChange?: (isSelected: boolean) => void;
  iconOnly?: boolean;
  leadingIcon?: GlyphId;
  trailingIcon?: GlyphId;
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

export function ButtonGroupItem({
  size = "medium",
  isSelected,
  onChange,
  iconOnly = false,
  leadingIcon,
  trailingIcon,
  children,
  className,
  ref,
  ...props
}: ButtonGroupItemProps) {
  const px = styles.icon[size];
  const look = cx(
    styles.item,
    styles.size[size],
    iconOnly && styles.iconOnlySize[size],
    className,
  );
  const inner = (
    <>
      {leadingIcon ? <Glyph id={leadingIcon} size={px} /> : null}
      {!iconOnly && children !== undefined && children !== null ? (
        <span className="min-w-0 truncate">{children}</span>
      ) : null}
      {!iconOnly && trailingIcon ? <Glyph id={trailingIcon} size={px} /> : null}
    </>
  );
  if (isSelected === undefined) {
    return (
      <AriaButton ref={ref} {...props} className={look}>
        {inner}
      </AriaButton>
    );
  }
  return (
    <AriaToggleButton
      ref={ref}
      {...props}
      isSelected={isSelected}
      onChange={onChange}
      className={look}
    >
      {inner}
    </AriaToggleButton>
  );
}
