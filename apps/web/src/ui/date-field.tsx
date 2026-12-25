// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/8190cb4318307e7c3ed193e2a6bc6c18fcc73517/LICENSE

import { t } from "@hum/i18n/web-ui";
import {
  type CalendarDate,
  getLocalTimeZone,
  today as todayIn,
} from "@internationalized/date";
import {
  type AriaAttributes,
  type ComponentProps,
  type FocusEvent,
  type Ref,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Button as AriaButton,
  Calendar as AriaCalendar,
  CalendarCell as AriaCalendarCell,
  CalendarGrid as AriaCalendarGrid,
  CalendarGridBody as AriaCalendarGridBody,
  CalendarGridHeader as AriaCalendarGridHeader,
  CalendarHeaderCell as AriaCalendarHeaderCell,
  CalendarHeading as AriaCalendarHeading,
  DateInput as AriaDateInput,
  DatePicker as AriaDatePicker,
  DateSegment as AriaDateSegment,
  Dialog as AriaDialog,
  Group as AriaGroup,
  Popover as AriaPopover,
  DateFieldStateContext,
  I18nProvider,
  useLocale,
} from "react-aria-components";
import { flushSync } from "react-dom";
import { kindOf, toPlainButton, usePressedButton } from "../pressed-button.ts";
import { Button } from "./button.tsx";
import { cx } from "./cx.ts";
import {
  dayProblem,
  isBetween,
  readDay,
  type Typed,
  typedDay,
  typedFrom,
} from "./date-value.ts";
import { useDirection } from "./direction.tsx";
import { FormCheck } from "./form-check.tsx";
import { Glyph } from "./glyph.tsx";
import { FieldProblem } from "./hint-text.tsx";
import { inputFieldClassName } from "./input.tsx";
import { keepTyping } from "./keep-typing.ts";
import { labelWords } from "./label.tsx";
import { dialogAround, popMotion, themeAround } from "./menu.tsx";
import { MENU_POPOVER_SURFACE } from "./menu-styles.ts";
import {
  useDismissOnOutsidePress,
  useTriggerToggle,
} from "./use-dismiss-on-outside-press.ts";

/**
 * DateField: Hum's one date field and calendar (DESIGN.md › Dates and times),
 * with a native `<input type="date">`'s own shape. `value`, `min` and `max`
 * are `YYYY-MM-DD`, an `onChange` reads `event.target.value`, and that is
 * `""` while the field is empty or half typed. No clock or time zone touches
 * a value; `today` is the site's day, for the calendar's mark and its `Today`.
 *
 *   <DateField {...control} value={due} min={today} today={today}
 *     onChange={(e) => setDue(e.target.value)} />
 *
 * React Aria's DatePicker gives the typed parts, the calendar and their keys.
 * The parts' order follows the browser. `id`, `ref` and a surrounding
 * `<label>` land on an unseen input that hands focus to the first part and
 * stands in the browser's form check. BoardUI's month panel keeps its layout;
 * its Apply and Cancel, presets, chip input, blur and month slide are out.
 */

/** What an `onChange` handler reads of the native event. */
export interface DateChange {
  target: { value: string };
  currentTarget: { value: string };
}

export interface DateFieldProps
  extends Pick<
    AriaAttributes,
    | "aria-label"
    | "aria-labelledby"
    | "aria-describedby"
    | "aria-invalid"
    | "aria-required"
  > {
  value: string;
  onChange: (event: DateChange) => void;
  min?: string | undefined;
  max?: string | undefined;
  /** Today at the site. Without one, the browser's own day. */
  today?: string | undefined;
  /** The pair this date belongs to: the calendar fills the days between. */
  from?: string | undefined;
  to?: string | undefined;
  /** Stops a form that checks itself while empty, and drops `Clear`. */
  required?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  autoFocus?: boolean;
  /** Focus came to the field, or left both it and its calendar. */
  onFocus?: (event: FocusEvent<Element>) => void;
  onBlur?: (event: FocusEvent<Element>) => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  ref?: Ref<HTMLInputElement>;
}

// i18n-ignore: Tailwind classes, not words
const styles = {
  field: cx(inputFieldClassName(true), "min-w-44 cursor-text max-md:min-w-48"),
  parts: "flex min-w-0 flex-1 items-center tabular-nums whitespace-pre",
  part: [
    "rounded-[3px] px-px caret-transparent outline-none",
    "data-placeholder:text-text-tertiary",
    "data-focused:bg-link data-focused:text-sheet",
  ].join(" "),
  weekday: "shrink-0 text-meta text-text-tertiary",
  open: [
    "m-0 box-border inline-flex size-8 shrink-0 cursor-pointer items-center justify-center p-0 pointer-coarse:size-10.5",
    "rounded-sm border-0 bg-transparent text-text-secondary outline-none",
    "ui-hover:bg-button-ghost-hover ui-press:bg-button-ghost-active ui-focus:ui-focus-ring-inset",
    "data-disabled:cursor-not-allowed",
  ].join(" "),
  turn: [
    "m-0 box-border inline-flex size-8 shrink-0 cursor-pointer items-center justify-center p-0 pointer-coarse:size-11",
    "rounded-md border-0 bg-transparent text-text-secondary outline-none",
    "ui-hover:bg-button-ghost-hover ui-press:bg-button-ghost-active ui-focus:ui-focus-ring-inset ui-disabled",
  ].join(" "),
  // `!` against the rules every table's header takes from primitives.css.
  weekdays:
    "h-6! bg-transparent! p-0! text-center! font-sans text-meta font-normal! text-text-tertiary! shadow-none!",
  day: [
    "box-border flex size-8 cursor-pointer items-center justify-center pointer-coarse:size-11",
    "rounded-md border border-solid border-transparent font-sans text-body text-text-primary tabular-nums outline-none select-none",
    "ui-hover:bg-button-ghost-hover ui-press:bg-button-ghost-active ui-focus:ui-focus-ring",
    "data-disabled:cursor-default data-disabled:text-control data-outside-month:invisible",
  ].join(" "),
  between: "bg-signal-focus-bg",
  today: "border-link",
  chosen:
    "border-link bg-link font-semibold text-sheet ui-hover:bg-link ui-press:bg-link",
} as const;

/** The calendar's panel, for a still picture of it (the proof page). */
export const calendarPanelClassName = cx(
  MENU_POPOVER_SURFACE,
  // 16px to the days, the panel's own line included.
  "w-64 p-[15px] pointer-coarse:w-85",
);

export function DateField(props: DateFieldProps) {
  const { locale } = useLocale();
  // The browser's order and digits, always in the calendar the values are in.
  const gregorian = new Intl.Locale(locale, { calendar: "gregory" }).toString();
  return (
    <I18nProvider locale={gregorian}>
      <Field {...props} />
    </I18nProvider>
  );
}

function Field({
  value,
  onChange,
  min,
  max,
  today: siteDay,
  from,
  to,
  required = false,
  disabled = false,
  id,
  className,
  autoFocus,
  onFocus,
  onBlur,
  onMouseEnter,
  onMouseLeave,
  ref,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
  "aria-invalid": ariaInvalid,
  "aria-required": ariaRequired,
}: DateFieldProps) {
  const checkRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const pressed = usePressedButton();
  useImperativeHandle(ref, () => checkRef.current as HTMLInputElement);
  const problemId = useId();
  const { locale } = useLocale();
  const direction = useDirection();

  const today = siteDay ?? todayIn(getLocalTimeZone()).toString();
  const mustFill = required || ariaRequired === true || ariaRequired === "true";

  // The parts as they stand, and the day React Aria holds. Both follow `value`,
  // also when the caller keeps its own after a change. Half-typed parts stay
  // until a new day comes from outside.
  const [typed, setTyped] = useState(() => typedFrom(value));
  const [shown, setShown] = useState(() => readDay(value));
  const [lastValue, setLastValue] = useState(value);
  const isNew = value !== lastValue;
  if (isNew) setLastValue(value);
  const given = typedFrom(value);
  if (given.day !== typed.day && (isNew || typed.kind !== "part")) {
    setTyped(given);
    setShown(readDay(value));
  }
  const report = (next: Typed) => {
    if (next.kind === typed.kind && next.day === typed.day) return;
    setTyped(next);
    if (next.day === typed.day) return;
    const target = { value: next.day };
    onChange({ target, currentTarget: target });
  };

  // What the unseen input knows as a native one would: the words of its
  // labels, and whether a disabled fieldset around it locks it.
  const [name, setName] = useState("");
  const [isLocked, setLocked] = useState(disabled);
  useLayoutEffect(() => {
    const input = checkRef.current;
    if (!input) return;
    setName(labelWords(input, fieldRef.current));
    setLocked(input.matches(":disabled"));
  });
  const isDisabled = disabled || isLocked;

  const problem = isDisabled
    ? null
    : dayProblem({ typed, min, max, isRequired: required, today });
  // Said once the field is left or its form is sent, and gone when right.
  const [saysProblem, setSaysProblem] = useState(false);
  if (saysProblem && !problem) setSaysProblem(false);
  const says = saysProblem && !ariaInvalid ? problem : null;
  const isInvalid = Boolean(ariaInvalid && ariaInvalid !== "false") || !!says;

  const focusParts = () =>
    fieldRef.current
      ?.querySelector<HTMLElement>('[role="spinbutton"], [role="textbox"]')
      ?.focus();

  // A form that does its own checking knows nothing of a half-typed date.
  const isHalfTyped = typed.kind === "part" && !isDisabled;
  useEffect(() => {
    const form = checkRef.current?.form;
    if (!form || !isHalfTyped) return;
    const hold = (event: Event) => {
      if (!event.defaultPrevented) focusParts();
      event.preventDefault();
      event.stopPropagation();
      setSaysProblem(true);
    };
    form.addEventListener("submit", hold, true);
    return () => form.removeEventListener("submit", hold, true);
  }, [isHalfTyped]);

  // Enter in a part sends the form, as it does from a native field.
  const send = () => {
    const fields = [...(checkRef.current?.form?.elements ?? [])];
    const button = fields.find(
      (field) => (field as HTMLButtonElement).type === "submit",
    );
    (button as HTMLButtonElement | undefined)?.click();
  };

  // Non-modal, as Select's list: see select.tsx.
  const [isOpen, setOpen] = useState(false);
  useDismissOnOutsidePress(isOpen, () => setOpen(false), [
    buttonRef,
    popoverRef,
  ]);
  const allowOpenChange = useTriggerToggle(isOpen, buttonRef);
  const around = isOpen ? fieldRef.current : undefined;

  // React Aria keeps half-typed parts through a clear, so new ones are drawn.
  const [draw, setDraw] = useState(0);
  const pick = (day: CalendarDate | null) => {
    setShown(day);
    setOpen(false);
    if (day) return;
    setDraw(draw + 1);
    requestAnimationFrame(focusParts);
  };

  const weekday = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }),
    [locale],
  );

  return (
    <AriaDatePicker
      aria-label={ariaLabel ?? (ariaLabelledby ? undefined : name || " ")}
      aria-labelledby={ariaLabelledby}
      aria-describedby={
        [says ? problemId : null, ariaDescribedby].filter(Boolean).join(" ") ||
        undefined
      }
      value={shown}
      onChange={setShown}
      minValue={readDay(min)}
      maxValue={readDay(max)}
      placeholderValue={readDay(today)}
      granularity="day"
      shouldForceLeadingZeros
      firstDayOfWeek="mon"
      isDisabled={isDisabled}
      isRequired={mustFill}
      isInvalid={isInvalid}
      validationBehavior="aria"
      autoFocus={autoFocus}
      isOpen={isOpen}
      onOpenChange={(next) => allowOpenChange(next) && setOpen(next)}
      // The box is the field itself, laid out by its form.
      className="contents"
      render={(root) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: watches its parts' focus and clicks
        // biome-ignore lint/a11y/useKeyWithClickEvents: only keeps a label around it from acting
        <div
          {...root}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          onKeyDown={(event) => {
            root.onKeyDown?.(event);
            keepTyping(event);
          }}
          onFocus={(event) => {
            root.onFocus?.(event);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            const panel = popoverRef.current;
            const stays = next
              ? event.currentTarget.contains(next) || panel?.contains(next)
              : panel?.contains(event.target);
            if (stays) return;
            // A press on a button isn't leaving: an error that pushes the page
            // down would move the button from under the pointer.
            const left = !toPlainButton(kindOf(pressed.current ?? next));
            if (left && typed.kind !== "empty") setSaysProblem(true);
            onBlur?.(event);
          }}
          // A label around the field would send every click to the first part.
          onClickCapture={(event) => event.preventDefault()}
        />
      )}
    >
      <FormCheck
        ref={checkRef}
        id={id}
        disabled={disabled}
        isBlocked={problem !== null}
        onBlocked={() => setSaysProblem(true)}
        focus={focusParts}
      />
      <AriaGroup ref={fieldRef} className={cx(styles.field, className)}>
        <AriaDateInput
          key={draw}
          data-slot="field-value"
          className={cx(
            styles.parts,
            typed.kind === "empty" && "text-text-tertiary",
          )}
          render={(group) => <Parts {...group} report={report} send={send} />}
        >
          {(segment) => (
            <AriaDateSegment segment={segment} className={styles.part} />
          )}
        </AriaDateInput>
        {typed.day ? (
          <span aria-hidden="true" className={styles.weekday}>
            {weekday.format(new Date(`${typed.day}T00:00:00Z`))}
          </span>
        ) : null}
        <AriaButton ref={buttonRef} className={styles.open}>
          <Glyph id="calendar" size={16} />
        </AriaButton>
      </AriaGroup>
      {says ? <FieldProblem id={problemId}>{says}</FieldProblem> : null}
      <AriaPopover
        ref={popoverRef}
        isNonModal
        offset={4}
        dir={direction}
        UNSTABLE_portalContainer={dialogAround(around)}
        data-theme={themeAround(around)}
        className={() => cx(calendarPanelClassName, popMotion())}
      >
        <AriaDialog className="outline-none">
          <AriaCalendar>
            <Month today={today} from={from} to={to} />
          </AriaCalendar>
          <Foot
            onToday={
              (min && today < min) || (max && today > max)
                ? undefined
                : () => pick(readDay(today))
            }
            onClear={
              mustFill || typed.kind === "empty" ? undefined : () => pick(null)
            }
          />
        </AriaDialog>
      </AriaPopover>
    </AriaDatePicker>
  );
}

/** The typed parts. They report themselves as they stand, and send on Enter. */
function Parts({
  report,
  send,
  onKeyDown,
  ...group
}: ComponentProps<"div"> & {
  report: (typed: Typed) => void;
  send: () => void;
}) {
  const state = useContext(DateFieldStateContext);
  useLayoutEffect(() => {
    if (state) report(typedDay(state.segments));
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears its parts' keys
    <div
      {...group}
      onKeyDown={(event) => {
        // React Aria's group would take Enter for a press on itself.
        if (event.key !== "Enter") return onKeyDown?.(event);
        event.preventDefault();
        // The 31st of a shorter month is set right first, as on leaving.
        flushSync(() => state?.confirmPlaceholder());
        send();
      }}
    />
  );
}

/** One month: its name, the way to the others, six rows of days from Monday. */
export function Month({
  today,
  from,
  to,
}: Pick<DateFieldProps, "today" | "from" | "to">) {
  const { locale } = useLocale();
  const words = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }),
    [locale],
  );
  return (
    <>
      <div className="flex items-center gap-1 pb-2">
        <AriaCalendarHeading className="m-0 min-w-0 flex-1 font-sans text-body font-semibold text-text-primary" />
        <AriaButton slot="previous" className={styles.turn}>
          <Glyph id="chevron-left" size={16} />
        </AriaButton>
        <AriaButton slot="next" className={styles.turn}>
          <Glyph id="chevron-right" size={16} />
        </AriaButton>
      </div>
      {/* A month of four or five rows keeps the height of six. */}
      <div className="min-h-54 pointer-coarse:min-h-72">
        <AriaCalendarGrid
          weekdayStyle="narrow"
          className="w-full border-collapse border-spacing-0"
        >
          <AriaCalendarGridHeader>
            {(day) => (
              <AriaCalendarHeaderCell className={styles.weekdays}>
                {day}
              </AriaCalendarHeaderCell>
            )}
          </AriaCalendarGridHeader>
          <AriaCalendarGridBody className="[&_td]:p-0">
            {(date) => {
              const day = date.toString();
              const isToday = day === today;
              return (
                <AriaCalendarCell
                  date={date}
                  className={({ isSelected }) =>
                    cx(
                      styles.day,
                      isBetween(day, from, to) && styles.between,
                      isToday && styles.today,
                      isSelected && styles.chosen,
                    )
                  }
                  // React Aria calls the browser's own day today.
                  render={(cell, { isSelected }) => {
                    const name = words.format(new Date(`${day}T00:00:00Z`));
                    const said = isToday
                      ? t("web-ui.date.isToday", { day: name })
                      : name;
                    return (
                      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: React Aria makes it a button
                      <div
                        {...cell}
                        aria-label={
                          isSelected
                            ? t("web-ui.date.isChosen", { day: said })
                            : said
                        }
                      />
                    );
                  }}
                />
              );
            }}
          </AriaCalendarGridBody>
        </AriaCalendarGrid>
      </div>
    </>
  );
}

/** `Today` when it can be chosen, `Clear` when the date can go. */
export function Foot({
  onToday,
  onClear,
}: {
  onToday?: (() => void) | undefined;
  onClear?: (() => void) | undefined;
}) {
  if (!onToday && !onClear) return null;
  // i18n-ignore: Tailwind classes, not words
  const button = "pointer-coarse:h-11";
  return (
    <div className="-mx-2 -mb-2 flex items-center justify-between pt-2">
      {onToday ? (
        <Button
          size="small"
          variant="ghost"
          className={button}
          onPress={onToday}
        >
          {t("web-ui.date.today")}
        </Button>
      ) : null}
      {onClear ? (
        <Button
          size="small"
          variant="ghost"
          className={cx(button, "ms-auto")}
          onPress={onClear}
        >
          {t("web-ui.date.clear")}
        </Button>
      ) : null}
    </div>
  );
}
