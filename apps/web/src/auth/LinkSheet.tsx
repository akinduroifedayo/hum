import { iconSize } from "@hum/tokens";
import { type FormEvent, useEffect, useId, useRef } from "react";
import { authCopy, joinHelp, setupProblemMessage } from "../auth-copy.ts";
import {
  type AuthEvent,
  type LinkScreen,
  type LinkStep,
  linkKind,
} from "../auth-model.ts";
import { firstName } from "../device.ts";
import { Icon } from "../shell/Icon.tsx";
import { Field, PasswordInput, Primary, SheetNote } from "./Field.tsx";

/** The email the link is for. The hidden field names the account to a password manager. */
function LockedEmail({ value }: { value: string }) {
  const labelId = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: one value with its name, not a set of controls.
    <div className="hum-field" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="hum-label">
        {authCopy.email}
      </span>
      <p className="hum-type-body auth-locked">
        <Icon id="lock" size={iconSize.small} />
        {value}
      </p>
      <input
        type="email"
        name="email"
        autoComplete="username"
        readOnly
        hidden
        value={value}
      />
    </div>
  );
}

function Note({
  note,
}: {
  note: Exclude<LinkStep, { kind: "broken" }>["note"];
}) {
  if (!note) return null;
  return note.kind === "no_connection" ? (
    <SheetNote
      tone="neutral"
      icon="wifi-off"
      title={authCopy.noConnection}
      body={authCopy.linkNoConnectionBody}
    />
  ) : (
    <SheetNote
      tone="neutral"
      title={authCopy.serverErrorTitle}
      body={authCopy.serverErrorBody}
    />
  );
}

/** 49-10 and 49-48: one screen for a used, expired, replaced or unknown link. */
function BrokenSheet({
  invite,
  onLeave,
}: {
  invite: boolean;
  onLeave: () => void;
}) {
  const titleId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => buttonRef.current?.focus(), []);
  return (
    <section className="auth-sheet" aria-labelledby={titleId}>
      <div className="auth-mark is-broken" aria-hidden="true">
        <Icon id="link-off" size={iconSize.prominent} />
      </div>
      <header className="auth-head">
        <h1 id={titleId} className="hum-type-title-page">
          {invite ? authCopy.inviteBrokenTitle : authCopy.resetBrokenTitle}
        </h1>
        <p className="hum-type-body auth-help">
          {invite ? authCopy.inviteBrokenBody : authCopy.resetBrokenBody}
        </p>
      </header>
      <button
        ref={buttonRef}
        type="button"
        className="hum-btn hum-btn--primary auth-primary"
        onClick={onLeave}
      >
        {authCopy.goToSignIn}
      </button>
    </section>
  );
}

/** 49-08, 49-09 and 49-47: set a password from an invite or reset link. */
export function LinkSheet({
  screen,
  dispatch,
  onSubmit,
  onRetry,
}: {
  screen: LinkScreen;
  dispatch: (event: AuthEvent) => void;
  onSubmit: (screen: LinkScreen) => void;
  onRetry: () => void;
}) {
  const titleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { step } = screen;
  const invite = linkKind(screen) === "invite";
  const formShown = step.kind === "form";
  const problem = step.kind === "form" ? step.problem : null;

  useEffect(() => {
    if (formShown) passwordRef.current?.focus();
  }, [formShown]);

  useEffect(() => {
    if (problem)
      (problem.field === "name" ? nameRef : passwordRef).current?.focus();
  }, [problem]);

  if (step.kind === "broken")
    return (
      <BrokenSheet
        invite={invite}
        onLeave={() => dispatch({ type: "link_left" })}
      />
    );

  if (step.kind === "reading")
    return step.note ? (
      <section className="auth-sheet">
        <Note note={step.note} />
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onRetry}
        >
          {authCopy.tryAgain}
        </button>
      </section>
    ) : null;

  const { info, name, password, busy } = step;
  const first = firstName(info.person.name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(screen);
  };

  return (
    <>
      <section
        className={`auth-sheet${invite ? " is-invite" : ""}`}
        aria-labelledby={titleId}
      >
        <header className="auth-head">
          <h1 id={titleId} className="hum-type-title-page">
            {invite
              ? authCopy.joinTitle(info.organisation.name)
              : authCopy.resetTitle}
          </h1>
          <p className="hum-type-body auth-help">
            {invite ? joinHelp(info) : authCopy.resetHelp}
          </p>
        </header>
        <form className="auth-form" onSubmit={submit} noValidate>
          <Note note={step.note} />
          <div className={`auth-fields${busy ? " is-busy" : ""}`}>
            <LockedEmail value={info.person.email} />
            {invite ? (
              <Field
                label={authCopy.yourName}
                error={
                  problem?.field === "name"
                    ? setupProblemMessage("admin.name", problem.problem)
                    : null
                }
              >
                {(control) => (
                  <input
                    {...control}
                    ref={nameRef}
                    className="hum-input auth-input"
                    name="name"
                    autoComplete="name"
                    spellCheck={false}
                    readOnly={busy}
                    value={name}
                    onChange={(e) =>
                      dispatch({
                        type: "link_edited",
                        field: "name",
                        value: e.target.value,
                      })
                    }
                  />
                )}
              </Field>
            ) : null}
            <Field
              label={invite ? authCopy.password : authCopy.newPassword}
              help={
                problem?.field === "password"
                  ? undefined
                  : authCopy.newPasswordHelp
              }
              error={
                problem?.field === "password"
                  ? setupProblemMessage("admin.password", problem.problem)
                  : null
              }
            >
              {(control) => (
                <PasswordInput
                  {...control}
                  inputRef={passwordRef}
                  name="password"
                  autoComplete="new-password"
                  readOnly={busy}
                  value={password}
                  onChange={(e) =>
                    dispatch({
                      type: "link_edited",
                      field: "password",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
          </div>
          <Primary
            busy={busy}
            label={
              invite
                ? authCopy.setPasswordAndJoin
                : authCopy.savePasswordAndSignIn
            }
            busyLabel={authCopy.savingPassword}
          />
        </form>
      </section>
      <p className="auth-foot">
        {invite ? authCopy.notInvitee(first) : authCopy.notResetHolder(first)}
      </p>
    </>
  );
}
