// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { Ref } from "react";
import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
  Link as AriaLink,
  type LinkProps as AriaLinkProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";
import { SpinnerGlyph } from "./spinner.tsx";

/**
 * Square icon-only button (DESIGN.md › Buttons). BoardUI's one bordered look
 * becomes two in Hum's skin:
 *
 *            container   radius        icon
 *   medium   34×34       --radius-md   16
 *   small    28×28       --radius-sm   16
 *
 *   secondary  the raised fill and strong border of a secondary Button
 *   ghost      no fill, secondary text: Hum's × and tray buttons
 *
 * Press, focus and the disabled fade are Button's. The name is required:
 * there is no visible label.
 */

type IconButtonSize = "medium" | "small";
type IconButtonVariant = "secondary" | "ghost";

interface IconButtonLook {
  icon: GlyphId;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
  className?: string;
  /** The accessible name: there is no visible label. */
  "aria-label": string;
}

export interface IconButtonProps
  extends IconButtonLook,
    Omit<AriaButtonProps, "children" | "className" | "aria-label"> {
  ref?: Ref<HTMLButtonElement>;
}

export interface IconLinkButtonProps
  extends IconButtonLook,
    Omit<AriaLinkProps, "children" | "className" | "aria-label"> {
  ref?: Ref<HTMLAnchorElement>;
}

// i18n-ignore: Tailwind classes, not words
const styles = {
  base: [
    "relative m-0 box-border inline-flex shrink-0 items-center justify-center p-0",
    "border border-solid border-transparent no-underline",
    "cursor-pointer select-none outline-none",
    "button-press-motion ui-focus:ui-focus-ring ui-disabled",
    "data-pending:cursor-progress",
  ].join(" "),
  size: {
    medium: "size-(--height-btn-primary) rounded-md",
    small: "size-7 rounded-sm",
  },
  variant: {
    secondary: [
      "bg-raised text-text-primary border-strong",
      "ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    ].join(" "),
    ghost: [
      "bg-transparent text-text-secondary",
      "ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)] ui-hover:text-text-primary",
      "ui-press:shadow-[inset_0_0_0_999px_var(--border-strong)]",
    ].join(" "),
  },
} as const;

function classes({
  size = "medium",
  variant = "secondary",
  className,
}: Pick<IconButtonLook, "size" | "variant" | "className">) {
  return cx(styles.base, styles.size[size], styles.variant[variant], className);
}

export function IconButton({
  icon,
  size,
  variant,
  className,
  ref,
  ...props
}: IconButtonProps) {
  return (
    <AriaButton
      ref={ref}
      {...props}
      className={classes({ size, variant, className })}
    >
      {props.isPending ? (
        <SpinnerGlyph size="md" />
      ) : (
        <Glyph id={icon} size={16} />
      )}
    </AriaButton>
  );
}

/** Anchor counterpart to IconButton for navigational actions. */
export function IconLinkButton({
  icon,
  size,
  variant,
  className,
  ref,
  ...props
}: IconLinkButtonProps) {
  return (
    <AriaLink
      ref={ref}
      {...props}
      className={classes({ size, variant, className })}
    >
      <Glyph id={icon} size={16} />
    </AriaLink>
  );
}
