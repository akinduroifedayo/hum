import { type FormEvent, useEffect, useId, useRef } from "react";
import { authCopy } from "../auth-copy.ts";
import {
  type AuthEvent,
  canSignIn,
  type SignInNote,
  type SignInScreen,
  signInText,
} from "../auth-model.ts";
import type { Remembered } from "../device.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  Field,
  FieldError,
  PasswordInput,
  Primary,
  SheetNote,
} from "./Field.tsx";

function Note({
  note,
  onRetry,
}: {
  note: SignInNote | null;
  onRetry: () => void;
}) {
  switch (note?.kind) {
    case "paused":
      return (
        <SheetNote
          tone="redline"
          icon="lock"
          title={authCopy.pausedTitle}
          body={authCopy.pausedBody}
          action={
            <button type="button" className="auth-link" onClick={onRetry}>
              {authCopy.tryAgain}
            </button>
          }
        />
      );
    case "no_connection":
      return (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          title={authCopy.noConnection}
          body={authCopy.noConnectionBody}
        />
      );
    case "server_error":
      return (
        <SheetNote
          tone="neutral"
          title={authCopy.serverErrorTitle}
          body={authCopy.serverErrorBody}
        />
      );
    default:
      return null;
  }
}

export function SignInSheet({
  screen,
  remembered,
  dispatch,
  onSubmit,
}: {
  screen: SignInScreen;
  remembered: Remembered | null;
  dispatch: (event: AuthEvent) => void;
  onSubmit: (screen: SignInScreen) => void;
}) {
  const titleId = useId();
  const errorId = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const text = signInText(screen, remembered);
  const wrong = screen.note?.kind === "wrong_details";
  const { arrival, note } = screen;

  useEffect(() => {
    (arrival === "session_ended" ? passwordRef : emailRef).current?.focus();
  }, [arrival]);

  useEffect(() => {
    if (note?.kind === "wrong_details") passwordRef.current?.focus();
  }, [note]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (screen.email.trim() === "") emailRef.current?.focus();
    else if (screen.password === "") passwordRef.current?.focus();
    else onSubmit(screen);
  };

  return (
    <>
      <section className="auth-sheet" aria-labelledby={titleId}>
        <header className="auth-head">
          <h1 id={titleId} className="hum-type-title-page">
            {text.title}
          </h1>
          <p className="hum-type-body auth-help">{text.help}</p>
        </header>
        <form className="auth-form" onSubmit={submit} noValidate>
          <Note
            note={screen.note}
            onRetry={() => {
              dispatch({ type: "paused_sign_in_retried" });
              passwordRef.current?.focus();
            }}
          />
          <div className={`auth-fields${screen.busy ? " is-busy" : ""}`}>
            <Field label={authCopy.email} errorId={wrong ? errorId : undefined}>
              {(control) => (
                <input
                  {...control}
                  ref={emailRef}
                  className="hum-input auth-input"
                  type="email"
                  name="email"
                  placeholder={authCopy.emailExample}
                  autoComplete="username"
                  spellCheck={false}
                  readOnly={screen.busy}
                  value={screen.email}
                  onChange={(e) =>
                    dispatch({
                      type: "sign_in_edited",
                      field: "email",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
            <div className="auth-field-group">
              <Field
                label={authCopy.password}
                errorId={wrong ? errorId : undefined}
                aside={
                  <button
                    type="button"
                    className="auth-link"
                    onClick={() => dispatch({ type: "forgot_opened" })}
                  >
                    {authCopy.forgotLink}
                  </button>
                }
              >
                {(control) => (
                  <PasswordInput
                    {...control}
                    inputRef={passwordRef}
                    name="password"
                    autoComplete="current-password"
                    readOnly={screen.busy}
                    value={screen.password}
                    onChange={(e) =>
                      dispatch({
                        type: "sign_in_edited",
                        field: "password",
                        value: e.target.value,
                      })
                    }
                  />
                )}
              </Field>
              <FieldError
                id={errorId}
                text={wrong ? authCopy.wrongDetails : null}
              />
            </div>
          </div>
          <Primary
            busy={screen.busy}
            disabled={!screen.busy && !canSignIn(screen)}
            label={authCopy.signIn}
            busyLabel={authCopy.signingIn}
          />
        </form>
      </section>
      <p className="auth-foot">
        {text.foot.text}
        {text.foot.action ? (
          <>
            {" "}
            <button
              type="button"
              className="auth-link"
              onClick={() => dispatch({ type: "different_email" })}
            >
              {text.foot.action}
            </button>
          </>
        ) : null}
      </p>
    </>
  );
}

export function ForgotSheet({
  dispatch,
}: {
  dispatch: (event: AuthEvent) => void;
}) {
  const titleId = useId();
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => backRef.current?.focus(), []);
  return (
    <>
      <section className="auth-sheet" aria-labelledby={titleId}>
        <div className="auth-mark" aria-hidden="true">
          <Icon id="key" size={20} />
        </div>
        <header className="auth-head">
          <h1 id={titleId} className="hum-type-title-page">
            {authCopy.forgotTitle}
          </h1>
          <p className="hum-type-body auth-help">{authCopy.forgotBody}</p>
        </header>
        <button
          ref={backRef}
          type="button"
          className="hum-btn hum-btn--primary auth-primary"
          onClick={() => dispatch({ type: "forgot_closed" })}
        >
          {authCopy.backToSignIn}
        </button>
      </section>
      <p className="auth-foot">{authCopy.forgotNote}</p>
    </>
  );
}

/** A signed-in person with no site to open yet (#65 and #66 add sites). */
export function NoSiteSheet({
  email,
  message,
  onSignOut,
}: {
  email: string;
  message: string | null;
  onSignOut: () => void;
}) {
  const titleId = useId();
  return (
    <>
      <section className="auth-sheet" aria-labelledby={titleId}>
        <header className="auth-head">
          <h1 id={titleId} className="hum-type-title-page">
            {authCopy.noSiteTitle}
          </h1>
          <p className="hum-type-body auth-help">{authCopy.noSiteBody}</p>
        </header>
        <button
          type="button"
          className="hum-btn hum-btn--primary auth-primary"
          onClick={onSignOut}
        >
          {authCopy.signOut}
        </button>
        {message ? (
          <p className="hum-type-meta auth-note-line" role="alert">
            {message}
          </p>
        ) : null}
      </section>
      <p className="auth-foot">{authCopy.signedInAs(email)}</p>
    </>
  );
}
