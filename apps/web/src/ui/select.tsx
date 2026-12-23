// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Button as AriaButton,
  type FieldErrorProps as AriaFieldErrorProps,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  type ListBoxItemProps as AriaListBoxItemProps,
  Popover as AriaPopover,
  Select as AriaSelect,
  type SelectProps as AriaSelectProps,
  SelectValue as AriaSelectValue,
  type SelectValueRenderProps as AriaSelectValueRenderProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import { Glyph } from "./glyph.tsx";
import {
  FieldErrorLine,
  FieldHelp,
  fieldStackClassName,
  useFieldHelp,
} from "./input.tsx";
import { Label } from "./label.tsx";
import { popMotion } from "./menu.tsx";
import {
  MENU_ITEM,
  MENU_ITEM_INTERACTIVE,
  MENU_ITEMS_CONTAINER,
  MENU_POPOVER_SURFACE,
  MENU_POPOVER_WIDTH,
} from "./menu-styles.ts";
import {
  useDismissOnOutsidePress,
  useTriggerToggle,
} from "./use-dismiss-on-outside-press.ts";

/**
 * Select: the custom picker DESIGN.md wanted for Hum's asset, people and
 * reason pickers (*Component sources*, fit table). Native `<select>`
 * elements elsewhere stay as they are.
 *
 * The trigger wears Input's field look: 34px, a 1px `--border-control` edge
 * on the sheet fill, `--radius-md`, 13px body type, a 16px `chevron-down`
 * in `--text-muted`, as today's field chevron is. Hover takes the
 * `--text-secondary` edge, keyboard focus and the open state the
 * `--text-primary` edge (focus adds Hum's ring), an invalid select the
 * `--signal-redline` edge, and a disabled one the 0.45 fade.
 *
 * The open list shares Hum's menu recipe with Menu and ComboBox
 * (menu-styles.ts): the elevated panel with its hairline and float shadow,
 * `motion-pop` from the trigger, as wide as the trigger and never narrower
 * than 200px, rows lit on hover and keyboard focus, a `check` on the
 * selected row. A long list scrolls plainly at six and a half rows, so it
 * reads as one that scrolls. BoardUI's progressive top blur (ScrollFade) is
 * out (Hum's motion rules forbid blur), and so are its `compact` /
 * `comfortable` densities and `sm` size (Hum's menus have one density and
 * its fields one size).
 *
 * Field layout follows *Field labels (web)*: `label` renders above the
 * trigger through React Aria's Label, which names the select; `hint` and
 * `errorMessage` (Hum's additions) render the help and error lines under it.
 * Without a label, pass `aria-label`. `placeholder` is React Aria's: the
 * trigger shows it until something is selected.
 */

export interface SelectProps<T extends object>
  extends Omit<AriaSelectProps<T>, "children" | "className"> {
  /** Visible label above the trigger; React Aria wires it as the select's accessible name. */
  label?: ReactNode;
  /** Adds `(optional)` after the label (*Optional fields*). */
  isOptional?: boolean;
  /** The help line under the trigger (and under the error while invalid). */
  hint?: ReactNode;
  /** The error line while the select is invalid (React Aria's FieldError). */
  errorMessage?: AriaFieldErrorProps["children"];
  /** Classes on the field stack (e.g. its width). */
  className?: string;
  triggerClassName?: string;
  /** Classes for the open popover (e.g. constrain its width). */
  popoverClassName?: string;
  children: ReactNode | ((item: T) => ReactNode);
  items?: Iterable<T>;
  /** Customise the trigger's rendered value. Falls back to the selected
   *  item's own content when omitted. */
  renderValue?:
    | ReactNode
    | ((values: AriaSelectValueRenderProps<T>) => ReactNode);
  ref?: Ref<HTMLDivElement>;
}

const styles = {
  trigger: [
    "relative m-0 box-border flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 px-3 text-start",
    "rounded-md border border-solid border-border-input bg-background-primary-default",
    "font-sans text-body text-text-primary outline-none",
    "ui-focus:ui-focus-ring",
    "ui-disabled",
  ].join(" "),
  // Input's 34px control.
  size: "h-(--height-input)",
  // Not while invalid: the red edge stays.
  triggerLive: [
    "ui-hover:border-border-button-hover",
    // React Aria marks the trigger pressed while the list is open.
    "ui-press:border-text-primary ui-focus:border-text-primary",
  ].join(" "),
  triggerInvalid: "border-border-error-default",
  value:
    "min-w-0 flex-1 truncate text-start data-placeholder:text-text-placeholder",
  chevron: "text-text-tertiary",
} as const;

/** The open list's panel, for a still picture of it (the proof page). */
export const selectPanelClassName = cx(MENU_POPOVER_SURFACE, "flex flex-col");

/** The listbox inside the panel: six and a half 32px rows, then it scrolls. */
export const selectListClassName = cx(
  MENU_ITEMS_CONTAINER,
  "max-h-55 min-h-0 overflow-y-auto overscroll-contain",
);

export function Select<T extends object>({
  label,
  isOptional,
  hint,
  errorMessage,
  className,
  triggerClassName,
  popoverClassName,
  children,
  items,
  renderValue,
  ref,
  isOpen: isOpenProp,
  defaultOpen,
  onOpenChange,
  "aria-describedby": ariaDescribedBy,
  ...props
}: SelectProps<T>) {
  // The popover is `isNonModal`: React Aria's modal scroll lock puts
  // `overflow: hidden` on <html>, which yanks a scrolled page every time a
  // select opens. Non-modal skips the lock, but also drops React Aria's
  // outside-press dismissal, so open state is held here and dismissal
  // restored by hand (use-dismiss-on-outside-press.ts).
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    defaultOpen ?? false,
  );
  const isOpen = isOpenProp ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isOpenProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  useDismissOnOutsidePress(isOpen, () => setOpen(false), [
    triggerRef,
    popoverRef,
  ]);
  // Pressing the trigger while open closes the popover instead of reopening.
  const allowOpenChange = useTriggerToggle(isOpen, triggerRef);
  const direction = useDirection();
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);

  return (
    <AriaSelect
      ref={ref}
      {...props}
      aria-describedby={describedBy}
      isOpen={isOpen}
      onOpenChange={(next) => allowOpenChange(next) && setOpen(next)}
      className={cx(fieldStackClassName, className)}
    >
      {({ isOpen, isInvalid }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <AriaButton
            ref={triggerRef}
            className={cx(
              styles.trigger,
              styles.size,
              isInvalid ? styles.triggerInvalid : styles.triggerLive,
              triggerClassName,
            )}
          >
            <AriaSelectValue className={styles.value}>
              {renderValue as never /* RAC accepts node or render-prop */}
            </AriaSelectValue>
            <Glyph
              id="chevron-down"
              size={16}
              className={cx(styles.chevron, isOpen && "rotate-180")}
            />
          </AriaButton>
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          <FieldHelp id={helpId}>{hint}</FieldHelp>
          <AriaPopover
            ref={popoverRef}
            isNonModal
            offset={4}
            dir={direction}
            className={() =>
              cx(
                selectPanelClassName,
                MENU_POPOVER_WIDTH,
                popMotion(),
                popoverClassName,
              )
            }
          >
            <SelectList items={items}>{children}</SelectList>
          </AriaPopover>
        </>
      )}
    </AriaSelect>
  );
}

/**
 * The listbox. Mounted with the popover, so a long list opens with its
 * selected row centred (a list of 40 assets opens on the chosen one, not on
 * its first). React Aria's own scroll on open does not run for a pointer
 * open here; it still keeps the keyboard's row in view.
 */
function SelectList<T extends object>({
  items,
  children,
}: {
  items?: Iterable<T>;
  children: ReactNode | ((item: T) => ReactNode);
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector<HTMLElement>(
      '[role="option"][aria-selected="true"]',
    );
    if (!list || !selected || list.scrollHeight <= list.clientHeight) return;
    // Layout offsets, not client rects: the panel is still scaled while it enters.
    const top = selected.offsetTop - list.offsetTop;
    list.scrollTop = top - (list.clientHeight - selected.offsetHeight) / 2;
  }, []);
  return (
    <AriaListBox ref={listRef} items={items} className={selectListClassName}>
      {children}
    </AriaListBox>
  );
}

export interface SelectItemProps
  extends Omit<AriaListBoxItemProps, "children"> {
  children?: ReactNode;
}

/** A row: free-form content, a `check` at its end when selected. */
export function SelectItem({ className, children, ...props }: SelectItemProps) {
  return (
    <AriaListBoxItem
      // Type to select reads the label when it is plain words.
      textValue={typeof children === "string" ? children : undefined}
      {...props}
      className={(state) =>
        cx(
          MENU_ITEM,
          MENU_ITEM_INTERACTIVE,
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {({ isSelected }) => (
        <>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {children}
          </span>
          {isSelected ? (
            <Glyph id="check" size={16} className="text-text-primary" />
          ) : null}
        </>
      )}
    </AriaListBoxItem>
  );
}
