import { pushModes } from "@hum/session";
import { useEffect, useReducer, useRef } from "react";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import {
  createPushModeApi,
  type PushMode,
  pushModeStart,
  readPushModeAnswer,
  stepPushMode,
} from "../push-mode-api.ts";
import { pushModeCopy as words } from "../push-mode-copy.ts";

const pushApi = createPushModeApi();

export function PushModeSection({
  online,
  onNotice,
  onSessionChanged,
}: {
  online: boolean;
  onNotice?: (text: string) => void;
  onSessionChanged: () => void;
}) {
  const [state, dispatch] = useReducer(stepPushMode, pushModeStart);
  const radios = useRef(new Map<PushMode, HTMLInputElement>());
  const keepButton = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const callbacks = useRef({ onNotice, onSessionChanged });
  callbacks.current = { onNotice, onSessionChanged };

  const loading = state.kind === "loading";
  useEffect(() => {
    if (!online || !loading) return;
    const request = new AbortController();
    void pushApi.get(request.signal).then((result) => {
      if (request.signal.aborted) return;
      const answer = readPushModeAnswer(result);
      if (answer.kind === "signed_out") callbacks.current.onSessionChanged();
      dispatch({ kind: "answered", answer, saving: false });
    });
    return () => request.abort();
  }, [online, loading]);

  const pending = state.kind === "ready" ? state.pending : null;
  useEffect(() => {
    if (pending === null) return;
    const request = new AbortController();
    void pushApi.set(pending, request.signal).then((result) => {
      if (request.signal.aborted) return;
      const answer = readPushModeAnswer(result);
      if (answer.kind === "signed_out") callbacks.current.onSessionChanged();
      if (answer.kind === "mode")
        callbacks.current.onNotice?.(words.done[answer.mode]);
      dispatch({ kind: "answered", answer, saving: true });
    });
    return () => request.abort();
  }, [pending]);

  const confirming = state.kind === "ready" && state.confirming;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!confirming || !dialog) return;
    if (!dialog.open) dialog.showModal();
    keepButton.current?.focus();
    return () => radios.current.get("off")?.focus();
  }, [confirming]);

  if (state.kind === "loading" || state.kind === "hidden") return null;

  const heading = (
    <div className="form-panel-head">
      <h2 id="notif-push-title">{words.title}</h2>
      <p>{words.selfHosted}</p>
    </div>
  );

  if (state.kind === "failed")
    return (
      <section
        className="form-panel notif-push"
        aria-labelledby="notif-push-title"
      >
        {heading}
        <div role="alert">
          <p className="ai-row-detail">{words.loadFailed}</p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            onClick={() => dispatch({ kind: "retry" })}
          >
            {words.tryAgain}
          </button>
        </div>
      </section>
    );

  const busy = state.pending !== null;
  const disabled = !online || busy || state.confirming;
  const shown = state.pending ?? state.mode;
  return (
    <section
      className="form-panel notif-push"
      aria-labelledby="notif-push-title"
    >
      {heading}
      <RadioGroup
        aria-labelledby="notif-push-title"
        name="push-from-server"
        value={shown}
        onChange={(mode) => dispatch({ kind: "pick", mode: mode as PushMode })}
        aria-describedby="notif-push-scope"
        isBusy={busy}
        isDisabled={!online}
        optionsClassName=""
      >
        <fieldset
          role="presentation"
          className="notif-push-cards"
          disabled={!online}
        >
          {pushModes.map((mode) => (
            <RadioChoice
              key={mode}
              inputRef={(input) => {
                if (input) radios.current.set(mode, input);
                else radios.current.delete(mode);
              }}
              className="notif-push-card"
              value={mode}
              isDisabled={disabled && shown !== mode}
            >
              {({ isSelected, isFocusVisible }) => (
                <>
                  <RadioDot
                    selected={isSelected}
                    focusVisible={isFocusVisible}
                  />
                  <span className="notif-push-card-text">
                    <span className="notif-push-card-title">
                      {words.modes[mode].title}
                    </span>
                    <span className="notif-push-card-body">
                      {words.modes[mode].body}
                    </span>
                  </span>
                </>
              )}
            </RadioChoice>
          ))}
        </fieldset>
      </RadioGroup>
      <p id="notif-push-scope" className="ai-row-detail">
        {words.scope}
      </p>
      {!online ? (
        <p className="ai-row-detail" role="status">
          {words.noConnection}
        </p>
      ) : null}
      {busy && !state.confirming ? (
        <p className="ai-row-detail" role="status">
          {words.saving}
        </p>
      ) : null}
      {state.saveFailed && !state.confirming ? (
        <p className="hum-field-error" role="alert">
          {words.saveFailed}
        </p>
      ) : null}
      <p className="ai-row-detail">{words.relayNote}</p>
      {state.confirming ? (
        <dialog
          ref={dialogRef}
          className="notif-push-dialog"
          aria-labelledby="notif-push-off-title"
          aria-describedby="notif-push-off-body"
          onCancel={(event) => {
            event.preventDefault();
            dispatch({ kind: "cancel" });
          }}
        >
          <h2
            id="notif-push-off-title"
            className="hum-type-title-section notif-push-dialog-title"
          >
            {words.offTitle}
          </h2>
          <p id="notif-push-off-body" className="notif-push-dialog-body">
            {words.offBody}
          </p>
          {state.saveFailed ? (
            <p className="notif-push-dialog-error hum-field-error" role="alert">
              {words.saveFailed}
            </p>
          ) : null}
          <div className="notif-push-dialog-actions">
            <button
              ref={keepButton}
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => dispatch({ kind: "cancel" })}
            >
              {words.keep}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy}
              onClick={() => dispatch({ kind: "confirm" })}
            >
              {busy ? words.turningOff : words.turnOff}
            </button>
          </div>
        </dialog>
      ) : null}
    </section>
  );
}
