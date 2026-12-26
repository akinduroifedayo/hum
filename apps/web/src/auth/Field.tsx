import {
  type InputHTMLAttributes,
  type KeyboardEventHandler,
  type ReactNode,
  type Ref,
  useId,
  useState,
} from "react";
import { authCopy } from "../auth-copy.ts";
import type { SetupStep } from "../auth-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  resolveTimeZone,
  type TimeZoneOption,
  timeZoneLabel,
} from "../site-fields.ts";

export function FieldError({ id, text }: { id: string; text: string | null }) {
  return (
    <p id={id} className="hum-field-error auth-error" aria-live="polite">
      {text ? (
        <span key={text}>
          <Icon id="alert" size={14} />
          {text}
        </span>
      ) : null}
    </p>
  );
}

/** Label above, the control, then the inline error and help beneath (DESIGN.md › Forms and fields). */
export function Field({
  label,
  aside,
  help,
  helpBeside = false,
  error,
  errorId,
  children,
}: {
  label: string;
  aside?: ReactNode;
  help?: string;
  /** Help to the right of a narrow control (the site's short code). */
  helpBeside?: boolean;
  error?: string | null;
  /** Another field's error this one is described by (wrong details). */
  errorId?: string;
  children: (control: {
    id: string;
    "aria-invalid": boolean | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  const ownErrorId = `${id}-error`;
  const describedBy = [
    error ? ownErrorId : null,
    errorId ?? null,
    help ? helpId : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={`hum-field auth-field${helpBeside ? " is-beside" : ""}`}>
      <div className="auth-label-row">
        <label className="hum-label auth-label" htmlFor={id}>
          {label}
        </label>
        {aside}
      </div>
      {children({
        id,
        "aria-invalid": error || errorId ? true : undefined,
        "aria-describedby": describedBy || undefined,
      })}
      {error !== undefined ? <FieldError id={ownErrorId} text={error} /> : null}
      {help ? (
        <p id={helpId} className="auth-help-text">
          {help}
        </p>
      ) : null}
    </div>
  );
}

/** A control drawn as a select: the chevron sits where the native arrow was. */
export function Chevron({ children }: { children: ReactNode }) {
  return (
    <div className="auth-input-wrap auth-chevron">
      {children}
      <Icon id="chevron-down" size={14} />
    </div>
  );
}

/** A password input with the `Show password` eye button (`showLabel` names it otherwise). */
export function PasswordInput({
  inputRef,
  showLabel = authCopy.showPassword,
  onShowKeyDown,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  inputRef?: Ref<HTMLInputElement>;
  showLabel?: string;
  /** Key handler for the show button, e.g. `keepArrowKeys` in a RadioGroup. */
  onShowKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="auth-input-wrap">
      <input
        {...input}
        ref={inputRef}
        type={shown ? "text" : "password"}
        className="hum-input auth-input has-trailing"
        spellCheck={false}
      />
      <button
        type="button"
        className="auth-eye"
        aria-label={showLabel}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
        onKeyDown={onShowKeyDown}
      >
        <Icon id={shown ? "eye-off" : "eye"} size={16} />
      </button>
    </div>
  );
}

export function SheetNote({
  tone,
  icon,
  title,
  body,
  action,
}: {
  tone: "neutral" | "redline";
  icon?: "lock" | "wifi-off" | "alert";
  /** Bold first line; leave it out for a one-line note. */
  title?: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className={`auth-note tone-${tone}`}>
      {icon ? <Icon id={icon} size={16} /> : null}
      <div role="status">
        {title ? <p className="auth-note-title">{title}</p> : null}
        <p>{body}</p>
      </div>
      {action ? <div className="auth-note-action">{action}</div> : null}
    </div>
  );
}

/** `Step 1 of 3` and its three bars, above the title. */
export function StepLine({ step }: { step: SetupStep }) {
  return (
    <div className="auth-steps">
      <p className="hum-type-meta auth-step">{authCopy.stepOf(step)}</p>
      <div className="auth-bars" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={n <= step ? "is-done" : undefined} />
        ))}
      </div>
    </div>
  );
}

export function Primary({
  busy,
  disabled,
  label,
  busyLabel,
}: {
  busy: boolean;
  disabled?: boolean;
  label: string;
  busyLabel: string;
}) {
  return (
    <button
      type="submit"
      className="hum-btn hum-btn--primary auth-primary"
      aria-busy={busy}
      disabled={disabled}
    >
      {busy ? (
        <>
          <span className="hum-spinner" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        label
      )}
    </button>
  );
}

export function TimeZoneInput({
  control,
  value,
  options,
  readOnly,
  onChange,
}: {
  control: object;
  value: string;
  options: readonly TimeZoneOption[];
  readOnly: boolean;
  onChange: (zone: string) => void;
}) {
  const listId = useId();
  const [text, setText] = useState(() =>
    value ? timeZoneLabel(value, options) : "",
  );
  return (
    <>
      <input
        {...control}
        className="hum-input auth-input has-trailing"
        list={listId}
        autoComplete="off"
        spellCheck={false}
        readOnly={readOnly}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(resolveTimeZone(e.target.value, options) ?? "");
        }}
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o.id} value={o.label}>
            {o.detail}
          </option>
        ))}
      </datalist>
    </>
  );
}
