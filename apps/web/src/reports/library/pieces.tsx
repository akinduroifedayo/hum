import { t } from "@hum/i18n/web";
import type { ReportGrantAccess, SitePerson } from "@hum/session";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Select } from "@/select.tsx";
import { focusFirstWrong } from "../../shell/field-check.ts";
import { Icon } from "../../shell/Icon.tsx";
import {
  SectionLoadFailed,
  SkeletonLines,
  TryAgain,
} from "../../shell/States.tsx";
import { useLeftCheck } from "../../shell/useLeftCheck.ts";
import { useSender } from "../../shell/useSender.ts";
import { accessText, libraryErrorText } from "./report-library-model.ts";
import type { LibraryAction } from "./useLibrary.ts";

export function ActionNotice({ action }: { action: LibraryAction }) {
  return (
    <p
      className={`rl-notice${action.notice?.failed ? " is-failed" : ""}`}
      role="status"
    >
      {action.notice?.text}
    </p>
  );
}

export function Loaded<T>({
  read,
  online,
  title,
  loading,
  children,
}: {
  read: {
    saved: { value: T } | undefined;
    failed: string | null;
    busy: boolean;
    reload: () => void;
  };
  online: boolean;
  title: string;
  /** What holds the place of the first read; three still lines without it. */
  loading?: ReactNode;
  children: (value: T) => ReactNode;
}) {
  if (read.saved)
    return (
      <>
        {read.failed ? (
          <div className="rl-stale">
            <p>{t("web.report-library.stale")}</p>
            {online ? (
              <TryAgain onClick={read.reload} busy={read.busy} />
            ) : null}
          </div>
        ) : null}
        {children(read.saved.value)}
      </>
    );
  if (read.failed || !online)
    return (
      <SectionLoadFailed
        title={title}
        body={libraryErrorText(read.failed ?? "no_connection")}
        offlineBody={t("web.report-library.error.offline")}
        offline={!online}
        onRetry={read.reload}
      />
    );
  return loading ?? <SkeletonLines label={t("web.report-library.loading")} />;
}

/** A part of the library that loads only once someone opens it. */
export function Disclosure({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const body = useId();
  return (
    <section className="rl-disclosure">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => setOpen(!open)}
        >
          {title}
          <Icon id="chevron-right" size={16} />
        </button>
      </h3>
      <div id={body} hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
}

/** Something saved that opens on a press, with its own actions behind a button. */
export function ManagedRow({
  name,
  meta,
  onOpen,
  children,
}: {
  name: string;
  meta?: ReactNode;
  onOpen: () => void;
  children: ReactNode;
}) {
  const [managing, setManaging] = useState(false);
  const body = useId();
  return (
    <li>
      <div className="rl-row">
        <button type="button" className="rl-open" onClick={onOpen}>
          <span className="rl-row-text">
            <span className="hum-type-row-title">{name}</span>
            {meta ? <small>{meta}</small> : null}
          </span>
          <Icon id="chevron-right" size={16} />
        </button>
        <button
          type="button"
          className="rl-icon"
          aria-label={t("web.report-library.manage", { name })}
          aria-expanded={managing}
          aria-controls={body}
          onClick={() => setManaging(!managing)}
        >
          <Icon id="more" size={16} />
        </button>
      </div>
      <div id={body} className="rl-manage" hidden={!managing}>
        {managing ? children : null}
      </div>
    </li>
  );
}

export function Confirm({
  label,
  question,
  confirm,
  disabled,
  onConfirm,
}: {
  label: string;
  question: string;
  confirm: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (asked.current) trigger.current?.focus();
    asked.current = asking;
  }, [asking]);
  if (!asking)
    return (
      <button
        ref={trigger}
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  return (
    <div className="rl-confirm">
      <p>{question}</p>
      <div className="rl-actions">
        <button
          ref={cancel}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setAsking(false)}
        >
          {t("web.report-library.cancel")}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirm}
        </button>
      </div>
    </div>
  );
}

export function NameForm({
  label,
  submit,
  initial = "",
  max,
  busy,
  disabled,
  taken,
  onSubmit,
}: {
  label: string;
  submit: string;
  initial?: string;
  max: number;
  /** While the panel is saving. */
  busy: boolean;
  /** Nothing can be saved now: busy, or offline. */
  disabled: boolean;
  taken?: (name: string) => boolean;
  /** Calls `clear` once the name is saved. */
  onSubmit: (name: string, clear: () => void) => void;
}) {
  const [name, setName] = useState(initial);
  const id = useId();
  const clash = name.trim() !== "" && (taken?.(name) ?? false);
  const { error, leave } = useLeftCheck(
    clash ? t("web.report-library.error.nameTaken") : null,
  );
  const { sending, sends } = useSender(busy);
  return (
    <form
      className="rl-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !name.trim()) return;
        if (clash) {
          flushSync(leave);
          focusFirstWrong(event.currentTarget);
          return;
        }
        sends(event.currentTarget);
        onSubmit(name.trim(), () => setName(initial));
      }}
    >
      <label className="hum-label" htmlFor={id}>
        {label}
      </label>
      <div className="rl-inline">
        <input
          id={id}
          className="hum-input"
          value={name}
          maxLength={max}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setName(event.target.value)}
          onBlur={leave}
        />
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={disabled || !name.trim()}
          aria-busy={sending || undefined}
        >
          {submit}
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function Choice({
  label,
  value,
  disabled,
  onChange,
  children,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="rl-field">
      <label className="hum-label" htmlFor={id}>
        {label}
      </label>
      <Select
        id={id}
        className="hum-input"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </Select>
    </div>
  );
}

export function PersonChoice({
  label,
  people,
  value,
  disabled,
  onChange,
}: {
  label: string;
  people: readonly SitePerson[];
  value: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <Choice label={label} value={value} disabled={disabled} onChange={onChange}>
      <option value="">{t("web.report-library.choosePerson")}</option>
      {people.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </Choice>
  );
}

export function AccessChoice({
  value,
  disabled,
  onChange,
}: {
  value: ReportGrantAccess;
  disabled: boolean;
  onChange: (access: ReportGrantAccess) => void;
}) {
  return (
    <Choice
      label={t("web.report-library.access")}
      value={value}
      disabled={disabled}
      onChange={(next) => onChange(next === "editor" ? "editor" : "viewer")}
    >
      <option value="viewer">{accessText("viewer")}</option>
      <option value="editor">{accessText("editor")}</option>
    </Choice>
  );
}

/** A person picked and added at once: a reader, or someone to block. */
export function AddPerson({
  label,
  submit,
  people,
  busy,
  disabled,
  onAdd,
}: {
  label: string;
  submit: string;
  people: readonly SitePerson[];
  /** While the panel is saving. */
  busy: boolean;
  disabled: boolean;
  /** Calls `clear` once the person is in. */
  onAdd: (person: string, clear: () => void) => void;
}) {
  const [picked, setPicked] = useState("");
  const { sending, sends } = useSender(busy);
  const person = people.find(({ id }) => id === picked);
  return (
    <div className="rl-inline">
      <PersonChoice
        label={label}
        people={people}
        value={person?.id ?? ""}
        disabled={busy}
        onChange={setPicked}
      />
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={disabled || !person}
        aria-busy={sending || undefined}
        onClick={(event) => {
          if (!person) return;
          sends(event.currentTarget);
          onAdd(person.id, () => setPicked(""));
        }}
      >
        {submit}
      </button>
    </div>
  );
}
