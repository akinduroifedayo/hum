import { t } from "@hum/i18n/web-ui";
import {
  type ComponentProps,
  type FocusEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cx } from "./cx.ts";
import {
  type DateChange,
  DateField,
  type DateFieldProps,
} from "./date-field.tsx";
import { joinDateTime, splitDateTime } from "./date-value.ts";
import { labelWords } from "./label.tsx";

/**
 * TimeField: the browser's own time input, in the field's look (DESIGN.md ›
 * Dates and times). The browser shows 12 or 24 hours, so nothing here reads
 * or writes a time any other way. `isNextDay` says `next day` beside an end
 * that falls after midnight, and with the field's own words when spoken.
 */
export function TimeField({
  isNextDay = false,
  className,
  "aria-describedby": describedBy,
  ...input
}: Omit<ComponentProps<"input">, "type"> & { isNextDay?: boolean }) {
  const noteId = useId();
  return (
    // One tree with or without the note, so the input keeps its focus.
    <span className="flex w-full min-w-0 items-center gap-2">
      <input
        {...input}
        type="time"
        className={cx("hum-input min-w-0 tabular-nums", className)}
        aria-describedby={
          [isNextDay ? noteId : null, describedBy].filter(Boolean).join(" ") ||
          undefined
        }
      />
      {isNextDay ? (
        <span
          id={noteId}
          className="shrink-0 font-sans text-meta text-text-tertiary"
        >
          {t("web-ui.date.nextDay")}
        </span>
      ) : null}
    </span>
  );
}

/**
 * DateTimeField: a date and a time in one row under one label, in place of a
 * native `<input type="datetime-local">` and with its value
 * (`YYYY-MM-DDTHH:MM`, `""` until both are whole).
 */
export function DateTimeField({
  value,
  onChange,
  required = false,
  disabled,
  className,
  onBlur,
  ...date
}: Omit<DateFieldProps, "min" | "max" | "from" | "to" | "ref">) {
  const rowRef = useRef<HTMLSpanElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);

  // The two halves as they stand. The caller's value has no half-filled form,
  // so one half alone stays until a new value comes from outside.
  const [halves, setHalves] = useState(() => splitDateTime(value));
  const [lastValue, setLastValue] = useState(value);
  const isNew = value !== lastValue;
  if (isNew) setLastValue(value);
  const given = splitDateTime(value);
  const joined = joinDateTime(halves);
  if (joinDateTime(given) !== joined && (isNew || joined !== ""))
    setHalves(given);
  const change = (next: Partial<typeof halves>) => {
    const both = { ...halves, ...next };
    setHalves(both);
    const target = { value: joinDateTime(both) };
    if (target.value === joined) return;
    onChange({ target, currentTarget: target } satisfies DateChange);
  };

  // Going from one half to the other isn't leaving the field.
  const left = (event: FocusEvent<Element>) => {
    if (!rowRef.current?.contains(event.relatedTarget)) onBlur?.(event);
  };

  const [label, setLabel] = useState("");
  useLayoutEffect(() => {
    if (dateRef.current) setLabel(labelWords(dateRef.current, rowRef.current));
  });

  return (
    <span
      ref={rowRef}
      className={cx("flex w-full min-w-0 flex-wrap gap-2", className)}
    >
      <span className="min-w-44 flex-3 max-md:min-w-48">
        <DateField
          {...date}
          ref={dateRef}
          value={halves.day}
          onChange={(event) => change({ day: event.target.value })}
          onBlur={left}
          // One half alone is not a value: the other one is then wanted too.
          required={required || halves.time !== ""}
          disabled={disabled}
        />
      </span>
      <span className="min-w-38 flex-2">
        <TimeField
          aria-label={t("web-ui.date.time", {
            label: date["aria-label"] ?? label,
          })}
          aria-invalid={date["aria-invalid"]}
          aria-describedby={date["aria-describedby"]}
          value={halves.time}
          onChange={(event) => change({ time: event.target.value })}
          onBlur={left}
          required={required || halves.day !== ""}
          disabled={disabled}
        />
      </span>
    </span>
  );
}
