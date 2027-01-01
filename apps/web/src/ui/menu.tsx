// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import {
  Children,
  createContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useLayoutEffect,
} from "react";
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
  PopoverContext as AriaPopoverContext,
  Separator as AriaSeparator,
  Text as AriaText,
  Pressable,
  RootMenuTriggerStateContext,
  setInteractionModality,
  useSlottedContext,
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

/**
 * Whether the latest press was a key. A keyboard open or close moves nothing
 * (DESIGN.md › Component sources › Motion limits); React Aria keeps its own
 * record private, so this keeps one the same way, at the document.
 */
let byKeyboard = false;
if (typeof document !== "undefined") {
  document.addEventListener("keydown", () => (byKeyboard = true), true);
  document.addEventListener("pointerdown", () => (byKeyboard = false), true);
}

export const openedByKeyboard = () => byKeyboard;

/** For a panel's class: the pop on a pointer open or close, none by key. */
// i18n-ignore: Tailwind classes, not words
export const popMotion = () => (byKeyboard ? "transition-none!" : undefined);

/**
 * The same rule for a panel that is not one of these parts. It is marked as it
 * opens, and again as it closes if it has a way out to animate: a panel opened
 * by mouse can close by Escape. Its own sheet gives a marked panel no motion.
 */
export const markMotion = (panel: Element | null) => {
  panel?.toggleAttribute("data-instant", byKeyboard);
};

// i18n-ignore: Tailwind classes, not words
const DIALOG_LAYER =
  "pointer-events-none fixed inset-0 m-0 size-full overflow-visible border-0 bg-transparent p-0 text-inherit *:pointer-events-auto";

/**
 * Hum's dialogs are native `<dialog>`s in the top layer, where a panel in
 * `document.body` would sit underneath, inert. A trigger inside one portals
 * its panel into the dialog instead: into a manual popover the size of the
 * window, so a small dialog cuts no panel off at its own edge. The same holds
 * in a quick view, a popover that a press outside it would shut.
 */
export const dialogAround = (trigger: Element | null | undefined) => {
  const dialog = trigger?.closest('dialog, [popover="auto"]');
  if (!dialog) return undefined;
  let layer = dialog.querySelector<HTMLElement>(":scope > [data-panels]");
  if (!layer) {
    layer = document.createElement("div");
    layer.dataset.panels = "";
    layer.className = DIALOG_LAYER;
    layer.popover = "manual";
    dialog.append(layer);
  }
  // A dialog that was shut and opened again is above its old layer.
  if (!layer.hasChildNodes()) {
    layer.hidePopover();
    layer.showPopover();
  }
  return layer;
};

/**
 * A trigger in a region drawn in the other theme (the document page's dark
 * header) keeps its panel in that theme, wherever the panel is portalled.
 */
export const themeAround = (trigger: Element | null | undefined) =>
  trigger?.closest<HTMLElement>("[data-theme]")?.dataset.theme;

/**
 * Where focus goes back to when the menu closes: its trigger, or for a
 * context menu what had focus when it opened.
 */
export const MenuReturnContext = createContext<
  () => Element | null | undefined
>(() => undefined);

/**
 * The trigger, then the Menu. React Aria opens a menu only from its own
 * pressables, so a plain `<button>` first child is wrapped in one: screens
 * keep their `hum-btn` buttons, and Hum's Button and IconButton parts open
 * it as they are.
 */
export function MenuTrigger({ children, ...props }: AriaMenuTriggerProps) {
  const [trigger, ...rest] = Children.toArray(children);
  return (
    <AriaMenuTrigger {...props}>
      {isValidElement(trigger) && typeof trigger.type === "string" ? (
        <Pressable>{trigger as ReactElement<object, string>}</Pressable>
      ) : (
        trigger
      )}
      {rest}
    </AriaMenuTrigger>
  );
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
  const trigger = useSlottedContext(AriaPopoverContext)?.triggerRef;
  // Read on each open, once the trigger is in the page.
  const isOpen = useContext(RootMenuTriggerStateContext)?.isOpen ?? false;
  return (
    <AriaPopover
      dir={direction}
      placement={placement}
      offset={offset}
      crossOffset={crossOffset}
      containerPadding={8}
      UNSTABLE_portalContainer={
        isOpen ? dialogAround(trigger?.current) : undefined
      }
      data-theme={isOpen ? themeAround(trigger?.current) : undefined}
      className={() =>
        cx(
          MENU_POPOVER_SURFACE,
          ACTION_MENU_WIDTH,
          popMotion(),
          popoverClassName,
        )
      }
    >
      <MenuReturnContext.Provider value={() => trigger?.current}>
        <MenuList {...props} />
      </MenuReturnContext.Provider>
    </AriaPopover>
  );
}

/** The rows without a popover: inside Menu, or drawn in place. */
export function MenuList<T extends object>({
  className,
  ...props
}: AriaMenuProps<T>) {
  // Enter or Space on a plain button reaches React Aria as a click it counts
  // as virtual, and it then focuses the list, not the first row. A key open
  // highlights the first row (DESIGN.md › Menus and action pop-ups (web) ›
  // Keys and focus). A layout effect runs before React Aria's own.
  const autoFocus = props.autoFocus;
  useLayoutEffect(() => {
    if (autoFocus && openedByKeyboard()) setInteractionModality("keyboard");
  }, [autoFocus]);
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
  /** At the row's end: the keys that do the same, or a glyph for a next step. */
  trailing?: { keys: string } | { icon: GlyphId };
  children: ReactNode;
}

export function MenuItem<T extends object>({
  icon,
  description,
  isDestructive = false,
  trailing,
  className,
  textValue,
  children,
  onAction,
  ...props
}: MenuItemProps<T>) {
  const returnTo = useContext(MenuReturnContext);
  return (
    <AriaMenuItem
      {...props}
      onAction={
        onAction &&
        (() => {
          // The row runs once the menu has shut and the page is no longer
          // inert, with focus back on the trigger: a dialog the row opens
          // then returns focus to the trigger, not to this row, which is
          // gone by the time the dialog closes.
          const back = returnTo();
          if (!(back instanceof HTMLElement)) return onAction();
          requestAnimationFrame(() => {
            back.focus({ preventScroll: true });
            onAction();
          });
        })
      }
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
            <AriaText slot="label" className="flex flex-col">
              <span className={cx(description && "font-semibold")}>
                {children}
              </span>
              {description ? (
                <span className="font-sans text-help text-text-secondary">
                  {description}
                </span>
              ) : null}
            </AriaText>
          </span>
          {trailing ? (
            <span
              aria-hidden="true"
              className="shrink-0 font-sans text-meta text-text-secondary"
            >
              {"keys" in trailing ? (
                trailing.keys
              ) : (
                <Glyph id={trailing.icon} size={14} />
              )}
            </span>
          ) : null}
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
