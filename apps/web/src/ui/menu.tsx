// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode } from "react";
import type {
  MenuItemProps as AriaMenuItemProps,
  MenuProps as AriaMenuProps,
  MenuSectionProps as AriaMenuSectionProps,
  MenuTriggerProps as AriaMenuTriggerProps,
  PopoverProps as AriaPopoverProps,
  SeparatorProps as AriaSeparatorProps,
} from "react-aria-components";
import {
  Header as AriaHeader,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  MenuTrigger as AriaMenuTrigger,
  Popover as AriaPopover,
  Separator as AriaSeparator,
  Text as AriaText,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import type { GlyphId } from "./glyph.tsx";
import { Glyph } from "./glyph.tsx";
import {
  MENU_DIVIDER,
  MENU_ITEM,
  MENU_ITEM_INTERACTIVE,
  MENU_ITEMS_CONTAINER,
  MENU_POPOVER_SURFACE,
  MENU_POPOVER_WIDTH,
  MENU_SECTION_HEADER,
} from "./menu-styles.ts";

/**
 * Menu: a list of actions behind a trigger, on React Aria's MenuTrigger,
 * Menu and MenuItem, so arrow keys, typeahead, Escape and focus return come
 * with it. The panel and rows share Select's and Combobox's look from
 * menu-styles.ts: `--bg-elevated`, hairline, `--shadow-float`, `motion-pop`.
 *
 *   <MenuTrigger>
 *     <IconButton icon="more" aria-label="More actions" />
 *     <Menu>
 *       <MenuItem icon="hold" onAction={…}>Put on hold…</MenuItem>
 *       <MenuSeparator />
 *       <MenuItem isDestructive onAction={…}>Cancel work order</MenuItem>
 *     </Menu>
 *   </MenuTrigger>
 *
 * Rows take an optional leading Glyph; a row in a selectable menu or section
 * shows the `check` glyph when it is selected; a destructive row is in the
 * error text colour. Inside a Modal the panel sits above it (z-110), and Esc
 * closes the menu before the dialog.
 */

export function MenuTrigger(props: AriaMenuTriggerProps) {
  return <AriaMenuTrigger {...props} />;
}

export interface MenuProps<T>
  extends AriaMenuProps<T>,
    Pick<AriaPopoverProps, "placement" | "offset" | "crossOffset"> {
  /** Classes on the popover panel, e.g. a fixed width. */
  popoverClassName?: string;
}

/** The menu in its popover. Render it after the trigger in a MenuTrigger. */
export function Menu<T extends object>({
  // i18n-ignore: React Aria placement, not words
  placement = "bottom start",
  offset = 4,
  crossOffset,
  popoverClassName,
  ...props
}: MenuProps<T>) {
  const direction = useDirection();
  return (
    <AriaPopover
      dir={direction}
      placement={placement}
      offset={offset}
      crossOffset={crossOffset}
      // Keyboard-opened menus still pop: React Aria exposes no open modality.
      className={cx(MENU_POPOVER_SURFACE, MENU_POPOVER_WIDTH, popoverClassName)}
    >
      <MenuList {...props} />
    </AriaPopover>
  );
}

/** The rows without a popover: inside Menu, or drawn in place. */
export function MenuList<T extends object>({
  className,
  ...props
}: AriaMenuProps<T>) {
  return (
    <AriaMenu
      {...props}
      className={(state) =>
        cx(
          MENU_ITEMS_CONTAINER,
          typeof className === "function" ? className(state) : className,
        )
      }
    />
  );
}

export interface MenuItemProps<T = object>
  extends Omit<AriaMenuItemProps<T>, "children"> {
  /** A leading glyph. */
  icon?: GlyphId;
  /** A second line in help type under the label. */
  description?: ReactNode;
  /** Ends, removes or cancels something: the row is in the error colour. */
  isDestructive?: boolean;
  children: ReactNode;
}

export function MenuItem<T extends object>({
  icon,
  description,
  isDestructive = false,
  className,
  textValue,
  children,
  ...props
}: MenuItemProps<T>) {
  return (
    <AriaMenuItem
      {...props}
      textValue={
        textValue ?? (typeof children === "string" ? children : undefined)
      }
      className={(state) =>
        cx(
          MENU_ITEM,
          MENU_ITEM_INTERACTIVE,
          isDestructive && "text-text-error-primary",
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {({ isSelected, selectionMode }) => (
        <>
          {icon ? <Glyph id={icon} size={16} /> : null}
          <span className="flex min-w-0 flex-1 flex-col">
            <AriaText slot="label" className="wrap-anywhere">
              {children}
            </AriaText>
            {description ? (
              <AriaText
                slot="description"
                className="font-sans text-help text-text-secondary wrap-anywhere"
              >
                {description}
              </AriaText>
            ) : null}
          </span>
          {selectionMode !== "none" ? (
            <Glyph
              id="check"
              size={16}
              className={cx(!isSelected && "invisible")}
            />
          ) : null}
        </>
      )}
    </AriaMenuItem>
  );
}

export interface MenuSectionProps<T>
  extends Omit<AriaMenuSectionProps<T>, "children"> {
  /** A heading over the group. */
  title?: ReactNode;
  children: ReactNode;
}

export function MenuSection<T extends object>({
  title,
  className,
  children,
  ...props
}: MenuSectionProps<T>) {
  return (
    <AriaMenuSection {...props} className={cx("m-0 p-0", className)}>
      {title ? (
        <AriaHeader className={MENU_SECTION_HEADER}>{title}</AriaHeader>
      ) : null}
      {children}
    </AriaMenuSection>
  );
}

/** A hairline between groups of rows. */
export function MenuSeparator({ className, ...props }: AriaSeparatorProps) {
  return <AriaSeparator {...props} className={cx(MENU_DIVIDER, className)} />;
}

/**
 * The open panel drawn in place, with no trigger or positioning: for the
 * proof page's still captures only. Screens use Menu.
 */
export function MenuStill<T extends object>({
  panelClassName,
  ...props
}: AriaMenuProps<T> & { panelClassName?: string }) {
  return (
    <div
      className={cx(
        MENU_POPOVER_SURFACE,
        "w-60 min-w-0 max-w-full",
        panelClassName,
      )}
    >
      <MenuList {...props} />
    </div>
  );
}
