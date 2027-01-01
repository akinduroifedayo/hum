// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/8190cb4318307e7c3ed193e2a6bc6c18fcc73517/LICENSE
import { t } from "@hum/i18n/web-ui";
import {
  type AriaAttributes,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Button as AriaButton,
  Header as AriaHeader,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  type ListBoxItemProps as AriaListBoxItemProps,
  ListBoxSection as AriaListBoxSection,
  Popover as AriaPopover,
  Select as AriaSelect,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import { FormCheck } from "./form-check.tsx";
import { Glyph } from "./glyph.tsx";
import { FieldProblem } from "./hint-text.tsx";
import { keepTyping } from "./keep-typing.ts";
import { labelWords, useLabelFocus } from "./label.tsx";
import { dialogAround, popMotion, themeAround } from "./menu.tsx";
import {
  MENU_ITEM,
  MENU_ITEM_INTERACTIVE,
  MENU_ITEMS_CONTAINER,
  MENU_POPOVER_SURFACE,
  MENU_POPOVER_WIDTH,
  MENU_SECTION_HEADER,
} from "./menu-styles.ts";
import { type Choice, chosenChoice, readChoices } from "./select-options.ts";
import { Tooltip, TooltipTrigger } from "./tooltip.tsx";
import {
  useDismissOnOutsidePress,
  useTriggerToggle,
} from "./use-dismiss-on-outside-press.ts";

/**
 * Select: Hum's one picker for a fixed list (DESIGN.md › Forms and fields),
 * with a native `<select>`'s own shape. It takes `<option>` and `<optgroup>`
 * children, a string `value` and an `onChange` whose event reads
 * `event.target.value`, so a screen moves over by changing the tag's name
 * (scripts/move-selects.mjs) and keeps its options, defaults and saved
 * values. `id`, `ref`, `className` and the `aria-*` props land on the
 * closed field, as they did on the native one; the surrounding `<label>`
 * names it and a click on that label moves focus to it without opening it.
 *
 *   <Select {...control} value={site} onChange={(e) => pick(e.target.value)}>
 *     <option value="" disabled>Choose a site</option>
 *     {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
 *   </Select>
 *
 * The closed field wears Input's shell with a 16px `chevron-down`; a name too
 * long for it is cut and shown whole on hover and keyboard focus. The open
 * list shares Hum's menu recipe with Menu and ComboBox (menu-styles.ts):
 * `motion-pop` from the field, no motion from the keyboard, rows lit on hover
 * and focus, a `check` on the chosen one, plain scrolling after six and a
 * half rows. BoardUI's top blur, densities and `sm` size are out.
 */

/** What an `onChange` handler reads of the native event. */
export interface SelectChange {
  target: { value: string; selectedIndex: number };
  currentTarget: { value: string; selectedIndex: number };
}

export interface SelectProps extends AriaAttributes {
  /** `<option>`, `<optgroup>`, or fragments and lists of them. */
  children?: ReactNode;
  value: string | number;
  onChange: (event: SelectChange) => void;
  disabled?: boolean;
  /** Stops a form that checks itself while nothing is chosen. */
  required?: boolean;
  id?: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  autoFocus?: boolean;
  /** Focus came to the field, or left both it and its open list. */
  onFocus?: (event: FocusEvent<Element>) => void;
  onBlur?: (event: FocusEvent<Element>) => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
}

const styles = {
  trigger: [
    "relative m-0 box-border flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 text-start",
    // i18n-ignore: Tailwind classes, not words
    "h-(--height-input) px-3 pointer-coarse:h-11",
    "rounded-md border border-solid border-border-input bg-background-primary-default",
    "font-sans text-body text-text-primary outline-none",
    "ui-focus:ui-focus-ring aria-invalid:border-border-error-default",
    "ui-locked",
  ].join(" "),
  // `relative`: the hidden words a screen reader hears are cut here too, or a
  // long name's would sit past the field and scroll the sheet sideways.
  value: "relative min-w-0 flex-1 truncate text-start",
  chevron: "text-text-tertiary",
} as const;

/** The open list's panel, for a still picture of it (the proof page). */
export const selectPanelClassName = cx(MENU_POPOVER_SURFACE, "flex flex-col");

/** The listbox inside the panel: six and a half 32px rows, then it scrolls. */
export const selectListClassName = cx(
  MENU_ITEMS_CONTAINER,
  "max-h-55 min-h-0 overflow-y-auto overscroll-contain",
);

export function Select({
  children,
  value,
  onChange,
  disabled = false,
  required = false,
  id,
  className,
  style,
  title,
  autoFocus,
  onFocus,
  onBlur,
  onKeyDown,
  ref,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
  "aria-invalid": ariaInvalid,
  "aria-required": ariaRequired,
  ...rest
}: SelectProps) {
  const ownId = useId();
  const triggerId = id ?? ownId;
  const problemId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => triggerRef.current as HTMLButtonElement);
  useLabelFocus(triggerRef);

  const { all, rows } = useMemo(() => readChoices(children), [children]);
  const chosen = chosenChoice(all, value);
  // An example to pick from, in quiet text; "All sites" is a real choice.
  const isPlaceholder =
    chosen?.value === "" &&
    (chosen.isDisabled || required || Boolean(ariaRequired));

  // The popover is `isNonModal`: React Aria's modal scroll lock puts
  // `overflow: hidden` on <html>, which yanks a scrolled page every time a
  // select opens. Non-modal skips the lock, but also drops React Aria's
  // outside-press dismissal, so open state is held here and dismissal
  // restored by hand (use-dismiss-on-outside-press.ts).
  const [isOpen, setOpen] = useState(false);
  useDismissOnOutsidePress(isOpen, () => setOpen(false), [
    triggerRef,
    popoverRef,
  ]);
  // Pressing the trigger while open closes the popover instead of reopening.
  const allowOpenChange = useTriggerToggle(isOpen, triggerRef);
  const direction = useDirection();
  const around = isOpen ? triggerRef.current : undefined;

  // The whole name of a value cut short, once it is hovered or focused.
  const [showsWhole, setShowsWhole] = useState(false);
  const isTipOpen = showsWhole && !isOpen;
  const isCut = () => {
    const text = valueRef.current;
    return text !== null && text.scrollWidth > text.clientWidth;
  };

  const isMissing = required && !disabled && (chosen?.value ?? "") === "";
  const [wasBlocked, setWasBlocked] = useState(false);
  const saysMissing = isMissing && wasBlocked && !ariaInvalid;

  const parts = (
    <>
      <TooltipTrigger
        isOpen={isTipOpen}
        onOpenChange={(next) => setShowsWhole(next && isCut())}
      >
        <AriaButton
          ref={triggerRef}
          className={cx(styles.trigger, className)}
          style={style}
          render={(button) => (
            <button
              {...button}
              {...rest}
              id={triggerId}
              // biome-ignore lint/a11y/useSemanticElements: a select's own role, with its own list
              role="combobox"
              aria-expanded={isOpen}
              title={title}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledby}
              aria-describedby={
                [saysMissing ? problemId : null, ariaDescribedby]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              aria-invalid={ariaInvalid ?? (saysMissing || undefined)}
              aria-required={ariaRequired ?? (required || undefined)}
              onKeyDown={(event) => {
                onKeyDown?.(event);
                if (!event.defaultPrevented) button.onKeyDown?.(event);
              }}
            />
          )}
        >
          <span
            ref={valueRef}
            data-slot="field-value"
            className={cx(styles.value, isPlaceholder && "text-text-tertiary")}
          >
            {chosen?.text}
          </span>
          <Glyph
            id="chevron-down"
            size={16}
            className={cx(styles.chevron, isOpen && "rotate-180")}
          />
        </AriaButton>
        <Tooltip
          UNSTABLE_portalContainer={
            isTipOpen ? dialogAround(triggerRef.current) : undefined
          }
        >
          {chosen?.text}
        </Tooltip>
      </TooltipTrigger>
      {isMissing ? (
        <FormCheck
          onBlocked={() => setWasBlocked(true)}
          focus={() => triggerRef.current?.focus()}
        />
      ) : null}
      {saysMissing ? (
        <FieldProblem id={problemId}>{t("web-ui.select.missing")}</FieldProblem>
      ) : null}
      <AriaPopover
        ref={popoverRef}
        isNonModal
        offset={4}
        dir={direction}
        UNSTABLE_portalContainer={dialogAround(around)}
        data-theme={themeAround(around)}
        className={() =>
          cx(selectPanelClassName, MENU_POPOVER_WIDTH, popMotion())
        }
      >
        <SelectList
          // The field's own name. Pointed at the field, a browser would read
          // out the chosen value instead.
          fieldRef={triggerRef}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledby}
        >
          {rows.map((row, at) =>
            "choices" in row ? (
              <AriaListBoxSection
                // biome-ignore lint/suspicious/noArrayIndexKey: an option is known by its place
                key={`group-${at}`}
                className="flex flex-col gap-0.5 not-first:pt-1"
              >
                <AriaHeader className={MENU_SECTION_HEADER}>
                  {row.label}
                </AriaHeader>
                {row.choices.map(choiceRow)}
              </AriaListBoxSection>
            ) : (
              choiceRow(row)
            ),
          )}
        </SelectList>
      </AriaPopover>
    </>
  );

  return (
    <AriaSelect
      // React Aria points the open panel at the field by this id.
      id={triggerId}
      aria-label={ariaLabel ?? (ariaLabelledby ? undefined : " ")}
      aria-labelledby={ariaLabelledby}
      value={chosen ? String(chosen.index) : null}
      onChange={(key) => {
        const next = all[Number(key)];
        if (!next || next.index === chosen?.index) return;
        const target = { value: next.value, selectedIndex: next.index };
        onChange({ target, currentTarget: target });
      }}
      isDisabled={disabled}
      autoFocus={autoFocus}
      validationBehavior="aria"
      onFocus={onFocus}
      onBlur={(event) => {
        const to = event.relatedTarget;
        if (
          to &&
          (to === triggerRef.current || popoverRef.current?.contains(to))
        )
          return;
        onBlur?.(event);
      }}
      isOpen={isOpen}
      onOpenChange={(next) => allowOpenChange(next) && setOpen(next)}
      // The field itself is the box its form lays out. React Aria adds a hidden
      // native select for autofill and named forms, which Hum has no use for.
      className="contents"
      render={({ children: _, ...root }) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: hears its field's and its list's keys
        <div
          {...root}
          onKeyDown={(event) => {
            root.onKeyDown?.(event);
            keepTyping(event);
          }}
        >
          {parts}
        </div>
      )}
    >
      {parts}
    </AriaSelect>
  );
}

const choiceRow = (choice: Choice) => (
  <SelectItem
    key={choice.index}
    id={String(choice.index)}
    textValue={choice.text}
    isDisabled={choice.isDisabled}
  >
    {choice.text}
  </SelectItem>
);

/**
 * The listbox. Mounted with the popover, so a long list opens with its
 * selected row centred (a list of 40 assets opens on the chosen one, not on
 * its first). React Aria's own scroll on open does not run for a pointer
 * open here; it still keeps the keyboard's row in view.
 */
function SelectList({
  children,
  fieldRef,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
}: {
  children: ReactNode;
  fieldRef: RefObject<HTMLButtonElement | null>;
} & Pick<AriaAttributes, "aria-label" | "aria-labelledby">) {
  const listRef = useRef<HTMLDivElement>(null);
  // Read once, as the list opens: it keeps its name while it closes.
  const [words] = useState(() =>
    fieldRef.current ? labelWords(fieldRef.current, fieldRef.current) : "",
  );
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
    <AriaListBox
      // The field's own name. Pointed at the field, a browser would read out
      // the chosen value instead.
      aria-label={ariaLabelledby ? undefined : (ariaLabel ?? words)}
      aria-labelledby={ariaLabelledby ?? ""}
      ref={listRef}
      className={selectListClassName}
    >
      {children}
    </AriaListBox>
  );
}

export interface SelectItemProps
  extends Omit<AriaListBoxItemProps, "children"> {
  children?: ReactNode;
}

/** A row of the open list: its words, a `check` at its end when chosen. */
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
          "pointer-coarse:min-h-11",
          typeof className === "function" ? className(state) : className,
        )
      }
    >
      {({ isSelected }) => (
        <>
          <span className="min-w-0 flex-1 wrap-break-word">{children}</span>
          {isSelected ? (
            <Glyph id="check" size={16} className="text-text-primary" />
          ) : null}
        </>
      )}
    </AriaListBoxItem>
  );
}
