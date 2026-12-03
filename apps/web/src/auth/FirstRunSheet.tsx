import { type SetupField, UNITS, type Units } from "@hum/session";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { authCopy, setupProblemMessage } from "../auth-copy.ts";
import type {
  AuthEvent,
  FirstRunScreen,
  SetupTextField,
} from "../auth-model.ts";
import {
  resolveTimeZone,
  type SiteChoices,
  type TimeZoneOption,
  timeZoneLabel,
} from "../site-fields.ts";
import {
  Chevron,
  Field,
  FieldError,
  PasswordInput,
  Primary,
  SheetNote,
} from "./Field.tsx";

function TimeZoneInput({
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

/** `US | Metric` as native radios, so arrow keys move the choice. */
function UnitsField({
  value,
  error,
  onPick,
}: {
  value: Units;
  error: string | null;
  onPick: (units: Units) => void;
}) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : null, `${id}-help`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="hum-field auth-field">
      <div className="auth-label-row">
        <span id={`${id}-label`} className="auth-label">
          {authCopy.units}
        </span>
      </div>
      <fieldset
        className="hum-segmented auth-units"
        aria-labelledby={`${id}-label`}
      >
        {UNITS.map((units) => (
          <label key={units}>
            <input
              type="radio"
              name={id}
              value={units}
              checked={value === units}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              onChange={() => onPick(units)}
            />
            {authCopy[units]}
          </label>
        ))}
      </fieldset>
      <p id={`${id}-help`} className="auth-help-text">
        {authCopy.unitsHelp}
      </p>
      <FieldError id={`${id}-error`} text={error} />
    </div>
  );
}

export function FirstRunSheet({
  screen,
  choices,
  dispatch,
  onNext,
}: {
  screen: FirstRunScreen;
  choices: SiteChoices;
  dispatch: (event: AuthEvent) => void;
  onNext: (screen: FirstRunScreen) => void;
}) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const { step, form, busy, problem } = screen;

  // Each step mounts afresh (keyed in AuthApp): focus its first field, then
  // the field with a problem whenever one is shown.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input, select")?.focus();
  }, []);
  useEffect(() => {
    if (problem)
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [problem]);

  const errorFor = (field: SetupField) =>
    problem?.field === field
      ? setupProblemMessage(problem.field, problem.problem)
      : null;
  const edit = (field: SetupTextField) => (value: string) =>
    dispatch({ type: "setup_edited", field, value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onNext(screen);
  };

  const text = (
    field: SetupField,
    key: SetupTextField,
    label: string,
    extra: {
      help?: string;
      helpBeside?: boolean;
      placeholder?: string;
      type?: string;
      autoComplete?: string;
      maxLength?: number;
      /** A site code: typed in upper case, in mono. */
      code?: boolean;
    } = {},
  ) => (
    <Field
      label={label}
      help={extra.help}
      helpBeside={extra.helpBeside}
      error={errorFor(field)}
    >
      {(control) => (
        <input
          {...control}
          className={`hum-input auth-input${extra.code ? " is-code" : ""}`}
          type={extra.type ?? "text"}
          placeholder={extra.placeholder}
          autoComplete={extra.autoComplete ?? "off"}
          maxLength={extra.maxLength}
          autoCapitalize={extra.code ? "characters" : undefined}
          spellCheck={false}
          readOnly={busy}
          value={form[key]}
          onChange={(e) =>
            edit(key)(
              extra.code ? e.target.value.toUpperCase() : e.target.value,
            )
          }
        />
      )}
    </Field>
  );

  return (
    <section className="auth-sheet is-wide" aria-labelledby={titleId}>
      <header className="auth-head">
        <div className="auth-steps">
          <p className="hum-type-meta auth-step">{authCopy.stepOf(step)}</p>
          <div className="auth-bars" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <span key={n} className={n <= step ? "is-done" : undefined} />
            ))}
          </div>
        </div>
        <h1 id={titleId} className="hum-type-title-page">
          {authCopy.setupTitles[step - 1]}
        </h1>
        <p className="hum-type-body auth-help">
          {step === 1
            ? authCopy.setupIntro
            : step === 2
              ? authCopy.adminIntro(form.organisation.trim())
              : authCopy.siteIntro}
        </p>
      </header>
      <form ref={formRef} className="auth-form" onSubmit={submit} noValidate>
        {screen.note ? (
          <SheetNote
            tone="neutral"
            icon={screen.note.kind === "no_connection" ? "wifi-off" : undefined}
            title={
              screen.note.kind === "no_connection"
                ? authCopy.noConnection
                : authCopy.serverErrorTitle
            }
            body={
              screen.note.kind === "no_connection"
                ? authCopy.setupNoConnectionBody
                : authCopy.serverErrorBody
            }
          />
        ) : null}
        <div className={`auth-fields${busy ? " is-busy" : ""}`}>
          {step === 1 ? (
            <>
              {text(
                "organisation.name",
                "organisation",
                authCopy.organisationName,
                {
                  help: authCopy.organisationHelp,
                  placeholder: authCopy.organisationExample,
                  autoComplete: "organization",
                },
              )}
              <UnitsField
                value={form.units}
                error={errorFor("organisation.units")}
                onPick={(units) => dispatch({ type: "units_picked", units })}
              />
            </>
          ) : null}
          {step === 2 ? (
            <>
              {text("admin.name", "name", authCopy.name, {
                autoComplete: "name",
              })}
              {text("admin.email", "email", authCopy.email, {
                type: "email",
                placeholder: authCopy.emailExample,
                autoComplete: "username",
              })}
              <Field
                label={authCopy.password}
                help={authCopy.newPasswordHelp}
                error={errorFor("admin.password")}
              >
                {(control) => (
                  <PasswordInput
                    {...control}
                    autoComplete="new-password"
                    readOnly={busy}
                    value={form.password}
                    onChange={(e) => edit("password")(e.target.value)}
                  />
                )}
              </Field>
            </>
          ) : null}
          {step === 3 ? (
            <>
              {text("site.name", "siteName", authCopy.siteName, {
                placeholder: authCopy.siteNameExample,
              })}
              {text("site.code", "siteCode", authCopy.shortCode, {
                help: authCopy.shortCodeHelp,
                helpBeside: true,
                placeholder: authCopy.shortCodeExample,
                maxLength: 4,
                code: true,
              })}
              <div className="auth-pair">
                <Field
                  label={authCopy.timeZone}
                  error={errorFor("site.time_zone")}
                >
                  {(control) => (
                    <Chevron>
                      <TimeZoneInput
                        control={control}
                        value={form.timeZone}
                        options={choices.timeZones}
                        readOnly={busy}
                        onChange={edit("timeZone")}
                      />
                    </Chevron>
                  )}
                </Field>
                <Field
                  label={authCopy.currency}
                  error={errorFor("site.currency")}
                >
                  {(control) => (
                    <Chevron>
                      <select
                        {...control}
                        className="hum-input auth-input has-trailing"
                        disabled={busy}
                        value={form.currency}
                        onChange={(e) => edit("currency")(e.target.value)}
                      >
                        {form.currency === "" ? (
                          <option value="">{authCopy.chooseCurrency}</option>
                        ) : null}
                        {choices.currencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </Chevron>
                  )}
                </Field>
              </div>
            </>
          ) : null}
        </div>
        <Primary
          busy={busy}
          label={step === 3 ? authCopy.createOrganisation : authCopy.continue}
          busyLabel={authCopy.creating(form.organisation.trim())}
        />
        {step > 1 ? (
          <button
            type="button"
            className="auth-link auth-back"
            disabled={busy}
            onClick={() => dispatch({ type: "setup_back" })}
          >
            {authCopy.back}
          </button>
        ) : null}
      </form>
    </section>
  );
}
