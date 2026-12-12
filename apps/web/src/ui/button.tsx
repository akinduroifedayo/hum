// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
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
 * Button, in Hum's look (DESIGN.md › Buttons; Component sources › Theme map).
 *
 * BoardUI's matrix kept: variant primary | secondary | ghost | danger, an
 * icon-only form, icons drawn by the button so the size is always right.
 * Hum's values replace BoardUI's: a 34px control (28px small) on
 * `--radius-md`, 600 weight, one flat Marigold fill, a hover overlay rather
 * than a new fill, Hum's focus ring, `scale(0.97)` on `--duration-press` and
 * the 0.45 disabled fade. BoardUI's `xs` size (24px, a calendar template) is
 * out: Hum names no 24px button.
 *
 * Built on React Aria's Button, not a native one, so hover, press, focus and
 * busy come from its `data-*` attributes (DESIGN.md › How a component gets
 * built, step 4). Icons are Hum glyph ids:
 *   <Button iconOnly leadingIcon="plus" aria-label={t("…")} />
 */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "medium" | "small";

interface ButtonLook {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  leadingIcon?: GlyphId;
  trailingIcon?: GlyphId;
  children?: ReactNode;
  /** The label while `isPending` (`Adding…`); the width stays the resting one. */
  pendingLabel?: ReactNode;
  className?: string;
}

export interface ButtonProps
  extends ButtonLook,
    Omit<AriaButtonProps, "children" | "className"> {
  ref?: Ref<HTMLButtonElement>;
}

export interface ButtonLinkProps
  extends Omit<ButtonLook, "pendingLabel">,
    Omit<AriaLinkProps, "children" | "className"> {
  ref?: Ref<HTMLAnchorElement>;
}

// i18n-ignore: Tailwind classes, not words
const styles = {
  base: [
    "relative m-0 box-border inline-flex max-w-full items-center justify-center gap-2 py-0 whitespace-nowrap",
    "border border-solid border-transparent font-sans text-body font-semibold no-underline",
    "cursor-pointer select-none outline-none",
    "button-press-motion ui-focus:ui-focus-ring ui-disabled",
    "data-pending:cursor-progress",
  ].join(" "),

  size: {
    medium: "h-(--height-btn-primary) rounded-md px-3",
    small: "h-7 rounded-sm px-2.5",
  },

  // Icon-only: a square of the control height.
  iconOnlySize: {
    medium: "w-(--height-btn-primary) px-0",
    small: "w-7 px-0",
  },

  icon: { medium: 16, small: 14 },

  // The busy layer's side inset, the same as the button's.
  pendingInset: { medium: "px-3", small: "px-2.5" },

  variant: {
    primary: "bg-button-primary",
    danger: "bg-button-danger",
    // The raised fill: the sheet in light, the elevated fill in dark.
    secondary: [
      "bg-raised text-text-primary border-strong",
      "ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    ].join(" "),
    ghost: [
      "bg-transparent text-text-primary",
      "ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
      "ui-press:shadow-[inset_0_0_0_999px_var(--border-strong)]",
    ].join(" "),
  },
} as const;

function content(
  {
    size = "medium",
    iconOnly = false,
    leadingIcon,
    trailingIcon,
    children,
    pendingLabel,
  }: ButtonLook,
  isPending = false,
) {
  const px = styles.icon[size];
  const label = !iconOnly && children !== undefined && children !== null;
  // While busy each resting part is hidden on its own (see below); Glyph is
  // already aria-hidden.
  const hide = isPending ? "invisible" : undefined;
  const rest = (
    <>
      {leadingIcon ? (
        <Glyph id={leadingIcon} size={px} className={hide} />
      ) : null}
      {label ? (
        <span
          className={cx("min-w-0 truncate", hide)}
          aria-hidden={isPending || undefined}
        >
          {children}
        </span>
      ) : null}
      {!iconOnly && trailingIcon ? (
        <Glyph id={trailingIcon} size={px} className={hide} />
      ) : null}
    </>
  );
  if (!isPending) return rest;
  // Busy holds the resting width (DESIGN.md › Dialogs (web), Offline and
  // busy; board 01, busy): the resting content stays in place, unseen, and
  // the spinner and busy label lie over it. A label that doesn't fit beside
  // the spinner wraps to a second line out of view, so the spinner shows
  // alone and the label is still the button's name. The resting parts stay
  // the button's own flex items with no `display: contents` wrapper: WebKit
  // reads text under `contents` into the name even when it is hidden and
  // aria-hidden, so Safari said the label twice (#942).
  return (
    <>
      {rest}
      <span
        className={cx(
          "absolute inset-0 flex flex-wrap content-start justify-center gap-x-2 overflow-hidden",
          iconOnly ? "px-0" : styles.pendingInset[size],
        )}
      >
        <span className="flex h-full items-center">
          <SpinnerGlyph size={size === "small" ? "sm" : "md"} />
        </span>
        {label ? (
          <span className="flex h-full items-center">
            {pendingLabel ?? children}
          </span>
        ) : null}
      </span>
    </>
  );
}

function classes({
  variant = "primary",
  size = "medium",
  iconOnly = false,
  className,
}: ButtonLook) {
  return cx(
    styles.base,
    styles.size[size],
    styles.variant[variant],
    iconOnly && styles.iconOnlySize[size],
    className,
  );
}

export function Button(props: ButtonProps) {
  const {
    variant,
    size,
    iconOnly,
    leadingIcon,
    trailingIcon,
    children,
    pendingLabel,
    className,
    ref,
    ...rest
  } = props;
  const look = {
    variant,
    size,
    iconOnly,
    leadingIcon,
    trailingIcon,
    children,
    pendingLabel,
    className,
  };
  return (
    <AriaButton ref={ref} {...rest} className={classes(look)}>
      {content(look, rest.isPending)}
    </AriaButton>
  );
}

/** Anchor counterpart to Button for navigational actions. */
export function ButtonLink(props: ButtonLinkProps) {
  const {
    variant,
    size,
    iconOnly,
    leadingIcon,
    trailingIcon,
    children,
    className,
    ref,
    ...rest
  } = props;
  const look = {
    variant,
    size,
    iconOnly,
    leadingIcon,
    trailingIcon,
    children,
    className,
  };
  return (
    <AriaLink ref={ref} {...rest} className={classes(look)}>
      {content(look)}
    </AriaLink>
  );
}
