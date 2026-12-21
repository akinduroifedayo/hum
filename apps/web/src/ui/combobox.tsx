// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import type { ReactNode, Ref } from "react";
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  type ComboBoxProps as AriaComboBoxProps,
  type FieldErrorProps as AriaFieldErrorProps,
  Header as AriaHeader,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  type ListBoxItemProps as AriaListBoxItemProps,
  ListBoxSection as AriaListBoxSection,
  type ListBoxSectionProps as AriaListBoxSectionProps,
  Popover as AriaPopover,
  PopoverContext,
  useSlottedContext,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import { Glyph, type GlyphId } from "./glyph.tsx";
import {
  FieldErrorLine,
  FieldHelp,
  fieldStackClassName,
  InputBase,
  useFieldHelp,
} from "./input.tsx";
import { Label } from "./label.tsx";
import { dialogAround, popMotion, themeAround } from "./menu.tsx";
import {
  MENU_ITEM,
  MENU_ITEM_INTERACTIVE,
  MENU_ITEMS_CONTAINER,
  MENU_POPOVER_SURFACE,
  MENU_POPOVER_WIDTH,
  MENU_SECTION_HEADER,
} from "./menu-styles.ts";

/**
 * ComboBox — a text field that filters a list as you type: pick an asset,
 * a person, a reason. Built on React Aria's ComboBox, so the list is a real
 * listbox with arrow-key navigation, typeahead filtering, and screen-reader
 * announcements.
 *
 *   <ComboBox label="Asset" placeholder="Search assets" defaultItems={assets}>
 *     {(asset) => <ComboBoxItem textValue={asset.name}>…</ComboBoxItem>}
 *   </ComboBox>
 *
 * The field is Input's own InputBase (34px, 1px `--border-control` edge,
 * Hum's focus ring, `--signal-redline` edge while invalid, the 0.45 disabled
 * fade), with a 28px toggle in its trailing slot whose name ("Show
 * suggestions") is React Aria's own, localized. The list is Select's: Hum's
 * menu panel and `motion-pop`, rows lit on hover and keyboard focus, a
 * `check` on the selected one, six and a half rows before it scrolls
 * plainly. React Aria anchors it under the whole field at the field's
 * width.
 *
 * Single select only. Hum's asset, people and reason pickers pick one, so
 * BoardUI's `selectionMode="multiple"` path (a checkbox per row, picks as
 * removable tags in a growing field, `renderTag`, `tagColor`,
 * `removeTagLabel`) is out; it needs Chip and the checkbox glyph and comes
 * back with its own ticket if a picker needs several. BoardUI's progressive
 * top blur (ScrollFade) is out (Hum's motion rules forbid blur), and so is
 * its 32px `small` size.
 *
 * Field layout follows *Field labels (web)*: label, field, error, help.
 */

export interface ComboBoxProps<T extends object>
  extends Omit<
    AriaComboBoxProps<T>,
    "children" | "className" | "selectionMode"
  > {
  label?: ReactNode;
  /** Adds `(optional)` after the label (*Optional fields*). */
  isOptional?: boolean;
  /** The help line under the field (and under the error while invalid). */
  hint?: ReactNode;
  /** The error line while the field is invalid (React Aria's FieldError). */
  errorMessage?: AriaFieldErrorProps["children"];
  placeholder?: string;
  leadingIcon?: GlyphId;
  /** Shown in the list when nothing matches. */
  emptyMessage?: ReactNode;
  className?: string;
  /** Classes on the list's popover. */
  popoverClassName?: string;
  children: ReactNode | ((item: T) => ReactNode);
  ref?: Ref<HTMLDivElement>;
}

const TOGGLE = [
  "m-0 box-border flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm p-0",
  "border-0 bg-transparent text-foreground-icon-secondary outline-none",
  "ui-hover:not-data-disabled:text-text-primary ui-hover:not-data-disabled:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
  "data-disabled:cursor-not-allowed",
].join(" ");

/** The open list's panel, for a still picture of it (the proof page). */
export const comboBoxPanelClassName = cx(MENU_POPOVER_SURFACE, "flex flex-col");

/** The listbox inside the panel: six and a half 32px rows, then it scrolls. */
export const comboBoxListClassName = cx(
  MENU_ITEMS_CONTAINER,
  "max-h-55 min-h-0 overflow-y-auto overscroll-contain",
);

function ComboBoxPanel({
  isOpen,
  className,
  children,
}: {
  isOpen: boolean;
  className?: string;
  children: ReactNode;
}) {
  const direction = useDirection();
  const trigger = useSlottedContext(PopoverContext)?.triggerRef;
  const field = isOpen ? trigger?.current : undefined;
  return (
    <AriaPopover
      dir={direction}
      offset={4}
      UNSTABLE_portalContainer={dialogAround(field)}
      data-theme={themeAround(field)}
      className={() =>
        cx(comboBoxPanelClassName, MENU_POPOVER_WIDTH, popMotion(), className)
      }
    >
      {children}
    </AriaPopover>
  );
}

export function ComboBox<T extends object>({
  label,
  isOptional,
  hint,
  errorMessage,
  placeholder,
  leadingIcon,
  emptyMessage,
  className,
  popoverClassName,
  children,
  ref,
  "aria-describedby": ariaDescribedBy,
  ...props
}: ComboBoxProps<T>) {
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);

  return (
    <AriaComboBox
      ref={ref}
      allowsEmptyCollection
      {...props}
      aria-describedby={describedBy}
      className={cx(fieldStackClassName, className)}
    >
      {({ isOpen, isReadOnly }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <InputBase
            placeholder={placeholder}
            leadingIcon={leadingIcon}
            isReadOnly={isReadOnly}
            trailingAddon={
              <AriaButton className={TOGGLE}>
                <Glyph
                  id="chevron-down"
                  size={16}
                  className={cx(isOpen && "rotate-180")}
                />
              </AriaButton>
            }
          />
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          <FieldHelp id={helpId}>{hint}</FieldHelp>
          <ComboBoxPanel isOpen={isOpen} className={popoverClassName}>
            <AriaListBox
              renderEmptyState={() => (
                <div className={cx(MENU_ITEM, "text-text-tertiary")}>
                  {emptyMessage ?? t("web-ui.combobox.noResults")}
                </div>
              )}
              className={comboBoxListClassName}
            >
              {children}
            </AriaListBox>
          </ComboBoxPanel>
        </>
      )}
    </AriaComboBox>
  );
}

/* -------------------------------------------------------------------- rows */

export interface ComboBoxItemProps
  extends Omit<AriaListBoxItemProps, "children"> {
  children?: ReactNode;
}

/**
 * A row in the list. Content is free-form: an asset's icon and name, a
 * person's initials and name. The chosen row carries a `check` at its end.
 */
export function ComboBoxItem({
  className,
  children,
  ...props
}: ComboBoxItemProps) {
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

export interface ComboBoxSectionProps<T extends object>
  extends Omit<AriaListBoxSectionProps<T>, "className" | "children"> {
  /** Muted heading above the section's rows. */
  title?: ReactNode;
  className?: string;
  /** ComboBoxItems, or a React Aria Collection for a dynamic section. */
  children: ReactNode;
}

export function ComboBoxSection<T extends object>({
  title,
  className,
  children,
  ...props
}: ComboBoxSectionProps<T>) {
  return (
    <AriaListBoxSection
      {...props}
      className={cx("flex flex-col gap-0.5 not-first:pt-1", className)}
    >
      {title ? (
        <AriaHeader className={MENU_SECTION_HEADER}>{title}</AriaHeader>
      ) : null}
      {children}
    </AriaListBoxSection>
  );
}
