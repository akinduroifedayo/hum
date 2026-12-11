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
import { CheckboxGlyph } from "./checkbox-glyph.tsx";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import type { GlyphId } from "./glyph.tsx";
import { Glyph } from "./glyph.tsx";
import {
  ACTION_MENU_ITEM,
  ACTION_MENU_WIDTH,
  MENU_DIVIDER,
  MENU_ITEM,
  MENU_ITEMS_CONTAINER,
  MENU_POPOVER_SURFACE,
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
 * Shell and rows follow DESIGN.md › Menus and action pop-ups (web) (#870).
 * The leading slot holds a 14px icon, the check of a single choice or the
 * checkbox of a multiple choice. A destructive row is in the redline text
 * colour. Inside a Modal the panel sits above it (z-110), and Esc closes the
 * menu before the dialog.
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
      containerPadding={8}
      // Keyboard-opened menus still pop: React Aria exposes no open modality.
      className={cx(MENU_POPOVER_SURFACE, ACTION_MENU_WIDTH, popoverClassName)}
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
          "group/menu",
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
  /** The effect line: what the row does, or why it can't run now. */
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
          ACTION_MENU_ITEM,
          isDestructive && "text-signal-redline-text",
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {({ isSelected, selectionMode }) => (
        <>
          <Lead
            icon={icon}
            isSelected={isSelected}
            selectionMode={selectionMode}
            isDestructive={isDestructive}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <AriaText
              slot="label"
              className={cx(description && "font-semibold")}
            >
              {children}
            </AriaText>
            {description ? (
              <AriaText
                slot="description"
                className="font-sans text-help text-text-secondary"
              >
                {description}
              </AriaText>
            ) : null}
          </span>
        </>
      )}
    </AriaMenuItem>
  );
}

// i18n-ignore: Tailwind classes, not words
const LEAD = "flex size-3.5 shrink-0 items-center justify-center";

/**
 * The leading slot. A row with nothing to put there still keeps an empty
 * slot when another row in the menu has one, so the labels line up.
 */
function Lead({
  icon,
  isSelected,
  selectionMode,
  isDestructive,
}: {
  icon?: GlyphId;
  isSelected: boolean;
  selectionMode: "none" | "single" | "multiple";
  isDestructive: boolean;
}) {
  if (selectionMode === "multiple")
    return (
      <span data-lead className={LEAD}>
        <CheckboxGlyph
          state={{ isSelected, isIndeterminate: false }}
          className="size-3.5 [&_svg]:size-2.5"
        />
      </span>
    );
  if (selectionMode === "single")
    return (
      <span data-lead className={cx(LEAD, "text-text-primary")}>
        {isSelected ? <Glyph id="check" size={14} /> : null}
      </span>
    );
  if (icon)
    return (
      <span
        data-lead
        className={cx(LEAD, !isDestructive && "text-text-secondary")}
      >
        <Glyph id={icon} size={14} />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cx(LEAD, "hidden group-has-[[data-lead]]/menu:flex")}
    />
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
        ACTION_MENU_WIDTH,
        "max-w-[min(320px,100%)]",
        panelClassName,
      )}
    >
      <MenuList {...props} />
    </div>
  );
}
