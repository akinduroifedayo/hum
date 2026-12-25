import { t } from "@hum/i18n/web";
import {
  type FocusEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { DateField } from "@/date-field.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { onChoice } from "../../segments.ts";
import { useLeftCheck } from "../../shell/useLeftCheck.ts";

const PAUSE_MS = 500;

/** For lists whose items have no id and may repeat: the place is what tells them apart. */
export const inOrder = <T,>(list: readonly T[]) =>
  list.map((item, at) => ({ item, at, key: `at-${at}` }));

/** Keeps typing local and hands it over at a pause, so undo takes back words, not letters. */
function useTyped(value: string, commit: (text: string) => void) {
  const [text, setText] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(commit);
  latest.current = commit;

  useEffect(() => {
    clearTimeout(timer.current);
    pending.current = null;
    setText((typed) => (typed.trim() === value ? typed : value));
  }, [value]);

  const send = () => {
    clearTimeout(timer.current);
    const typed = pending.current;
    pending.current = null;
    if (typed !== null) latest.current(typed.trim());
  };
  const flush = useRef(send);
  flush.current = send;
  useEffect(() => () => flush.current(), []);

  return {
    text,
    type(next: string) {
      setText(next);
      pending.current = next;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush.current(), PAUSE_MS);
    },
    flush: send,
  };
}

function Field({
  id,
  label,
  hideLabel = false,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  hideLabel?: boolean;
  help?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="hum-field rb-field">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "hum-label"}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
      {help ? (
        <p id={`${id}-help`} className="hum-field-help">
          {help}
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string, error: unknown, help: unknown) =>
  [error ? `${id}-error` : "", help ? `${id}-help` : ""]
    .filter(Boolean)
    .join(" ") || undefined;

export function TextField({
  label,
  hideLabel,
  value,
  placeholder,
  maxLength,
  rows,
  disabled = false,
  help,
  error,
  onCommit,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  placeholder?: string;
  maxLength: number;
  /** More than one line of text. */
  rows?: number;
  disabled?: boolean;
  help?: ReactNode;
  error?: string | null;
  onCommit: (text: string) => void;
}) {
  const id = useId();
  const typed = useTyped(value, onCommit);
  const shared = {
    id,
    className: "hum-input",
    value: typed.text,
    placeholder,
    maxLength,
    disabled,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy(id, error, help),
    onBlur: typed.flush,
  };
  return (
    <Field
      id={id}
      label={label}
      hideLabel={hideLabel}
      help={help}
      error={error}
    >
      {rows ? (
        <textarea
          {...shared}
          rows={rows}
          onChange={(event) => typed.type(event.target.value)}
        />
      ) : (
        <input
          {...shared}
          type="text"
          autoComplete="off"
          onChange={(event) => typed.type(event.target.value)}
        />
      )}
    </Field>
  );
}

/** Commits only a number in range; an empty box is null where that is allowed. */
export function NumberField({
  label,
  hideLabel,
  value,
  min,
  max,
  whole = false,
  optional = false,
  placeholder,
  disabled = false,
  help,
  onCommit,
}: {
  label: string;
  hideLabel?: boolean;
  value: number | null;
  min: number;
  max: number;
  whole?: boolean;
  optional?: boolean;
  placeholder?: string;
  disabled?: boolean;
  help?: ReactNode;
  onCommit: (value: number | null) => void;
}) {
  const id = useId();
  const read = (text: string): number | null | undefined => {
    if (text.trim() === "") return optional ? null : undefined;
    const given = Number(text);
    return Number.isFinite(given) &&
      given >= min &&
      given <= max &&
      (!whole || Number.isInteger(given))
      ? given
      : undefined;
  };
  const typed = useTyped(value === null ? "" : String(value), (text) => {
    const given = read(text);
    if (given !== undefined) onCommit(given);
  });
  const { error, leave } = useLeftCheck(
    read(typed.text) === undefined
      ? t("web.report-builder.numberBetween", { min, max })
      : null,
  );
  return (
    <Field
      id={id}
      label={label}
      hideLabel={hideLabel}
      help={help}
      error={error}
    >
      <input
        id={id}
        className="hum-input"
        type="text"
        inputMode={whole ? "numeric" : "decimal"}
        autoComplete="off"
        value={typed.text}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, help)}
        onChange={(event) => typed.type(event.target.value)}
        onBlur={() => {
          typed.flush();
          leave();
        }}
      />
    </Field>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  /** The heading a select lists it under. */
  group?: string;
}

export function SelectField<T extends string>({
  label,
  hideLabel,
  value,
  choices,
  disabled = false,
  help,
  error,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: T;
  choices: readonly Choice<T>[];
  disabled?: boolean;
  help?: ReactNode;
  error?: string | null;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const optionsIn = (group: string | undefined) =>
    choices
      .filter((choice) => choice.group === group)
      .map((choice) => (
        <option
          key={choice.value}
          value={choice.value}
          disabled={choice.disabled}
        >
          {choice.label}
        </option>
      ));
  const groups = new Set(choices.flatMap(({ group }) => group ?? []));
  return (
    <Field
      id={id}
      label={label}
      hideLabel={hideLabel}
      help={help}
      error={error}
    >
      <Select
        id={id}
        className="hum-input"
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, help)}
        onChange={(event) => {
          const picked = choices.find(
            (choice) => choice.value === event.target.value,
          );
          if (picked) onChange(picked.value);
        }}
      >
        {optionsIn(undefined)}
        {[...groups].map((group) => (
          <optgroup key={group} label={group}>
            {optionsIn(group)}
          </optgroup>
        ))}
      </Select>
    </Field>
  );
}

export function SegmentField<T extends string>({
  label,
  value,
  choices,
  disabled = false,
  onChange,
}: {
  label: string;
  value: T;
  choices: readonly Choice<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="hum-field rb-field">
      <span id={id} className="hum-label">
        {label}
      </span>
      <SegmentedControl
        aria-labelledby={id}
        selectedKeys={[value]}
        isDisabled={disabled}
        onSelectionChange={onChoice<T>(onChange)}
      >
        {choices.map((choice) => (
          <SegmentedControlItem
            key={choice.value}
            id={choice.value}
            isDisabled={choice.disabled}
            fitLabel
          >
            {choice.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

/** Two days, handed over once both are there and in order. */
export function DaysField({
  label,
  value,
  disabled = false,
  onCommit,
}: {
  label: string;
  value: { from: string; to: string };
  disabled?: boolean;
  onCommit: (days: { from: string; to: string }) => void;
}) {
  const id = useId();
  const [days, setDays] = useState(value);
  const { from, to } = value;
  useEffect(() => setDays({ from, to }), [from, to]);
  const { error, leave } = useLeftCheck(
    days.from !== "" && days.to !== "" && days.from > days.to
      ? t("web.report-builder.period.wrongOrder")
      : null,
  );
  const change = (next: { from: string; to: string }) => {
    setDays(next);
    if (next.from !== "" && next.to !== "" && next.from <= next.to)
      onCommit(next);
  };
  // Going on to the end leaves only half of the pair.
  const pair = useRef<HTMLFieldSetElement>(null);
  const left = (event: FocusEvent<Element>) => {
    if (!pair.current?.contains(event.relatedTarget)) leave();
  };
  return (
    <fieldset ref={pair} className="rb-days" disabled={disabled}>
      <legend className="sr-only">{label}</legend>
      <Field id={`${id}-from`} label={t("web.report-builder.period.from")}>
        <DateField
          id={`${id}-from`}
          required
          value={days.from}
          from={days.from}
          to={days.to}
          onChange={(event) => change({ ...days, from: event.target.value })}
          onBlur={left}
        />
      </Field>
      <Field
        id={`${id}-to`}
        label={t("web.report-builder.period.to")}
        error={error}
      >
        <DateField
          id={`${id}-to`}
          required
          value={days.to}
          from={days.from}
          to={days.to}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(`${id}-to`, error, null)}
          onChange={(event) => change({ ...days, to: event.target.value })}
          onBlur={left}
        />
      </Field>
    </fieldset>
  );
}

export function Section({
  title,
  open = false,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="rb-section" open={open}>
      <summary>{title}</summary>
      <div className="rb-section-body">{children}</div>
    </details>
  );
}
