import {
  BACKLOG_MEASURES,
  type BacklogLimits,
  type BacklogMeasure,
  backlogLimitEdit,
  backlogLimitInput,
  backlogLimitProblemText,
  backlogLimitsCopy,
  backlogLimitText,
} from "@hum/session";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createBacklogApi } from "../backlog-api.ts";
import { pmFailure } from "../pms-model.ts";
import { TryAgain } from "../shell/States.tsx";
import { sitesCopy } from "../sites-copy.ts";

const api = createBacklogApi();

export function SiteBacklogLimits({
  siteId,
  mayEdit,
  online,
  notify,
  onSignedOut,
}: {
  siteId: string;
  mayEdit: boolean;
  online: boolean;
  notify: (message: string) => void;
  onSignedOut: () => void;
}) {
  const [limits, setLimits] = useState<BacklogLimits | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const saves = useRef(0);

  useEffect(() => {
    void attempt;
    if (!online) return;
    let live = true;
    const savesBefore = saves.current;
    setLoadFailed(false);
    void api.limits(siteId).then((result) => {
      // A read sent before a save may answer with the limits it replaced.
      if (!live || savesBefore !== saves.current) return;
      if (result.ok) {
        setLimits(result.value);
        return;
      }
      const kind = pmFailure(result.error);
      if (kind === "signed_out") return onSignedOut();
      if (kind === "access") setLimits(null);
      setLoadFailed(true);
    });
    return () => {
      live = false;
    };
  }, [attempt, online, siteId, onSignedOut]);

  async function save(
    measure: BacklogMeasure,
    value: number | null,
  ): Promise<string | null> {
    saves.current += 1;
    const result = await api.saveLimits(siteId, { [measure]: value });
    if (result.ok) {
      const saved = result.value[measure];
      setLimits((was) => was && { ...was, [measure]: saved });
      notify(backlogLimitsCopy.saved);
      return null;
    }
    switch (pmFailure(result.error)) {
      case "signed_out":
        onSignedOut();
        return null;
      case "access":
        return backlogLimitsCopy.refused;
      case "offline":
        return backlogLimitsCopy.unreachable;
      default:
        return backlogLimitsCopy.failed;
    }
  }

  return (
    <>
      {loadFailed ? (
        <div className="site-limit-failed">
          <p>{backlogLimitsCopy.loadFailed}</p>
          <TryAgain onClick={() => setAttempt((n) => n + 1)} />
        </div>
      ) : null}
      {limits && mayEdit
        ? BACKLOG_MEASURES.map((measure) => (
            <LimitField
              key={measure}
              measure={measure}
              saved={limits[measure]}
              online={online}
              save={(value) => save(measure, value)}
            />
          ))
        : null}
      {limits && !mayEdit ? (
        <dl className="panel-rows">
          {BACKLOG_MEASURES.map((measure) => (
            <div key={measure}>
              <dt>{backlogLimitsCopy.fields[measure].label}</dt>
              <dd>{backlogLimitText(measure, limits[measure])}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

export function LimitField({
  measure,
  saved,
  online,
  save,
}: {
  measure: BacklogMeasure;
  saved: number | null;
  online: boolean;
  /** Answers what went wrong, or null. */
  save: (value: number | null) => Promise<string | null>;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = typed ?? backlogLimitInput(saved);
  const edit = backlogLimitEdit(measure, shown, saved);
  const words = backlogLimitsCopy.fields[measure];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !online || !edit.changed) return;
    if ("problem" in edit) {
      setError(backlogLimitProblemText(measure, edit.problem));
      return;
    }
    setBusy(true);
    setError(null);
    const failed = await save(edit.value);
    setBusy(false);
    if (failed) setError(failed);
    else setTyped(null);
  }

  const id = `site-backlog-limit-${measure}`;
  const help = `${id}-help`;
  const errorId = `${id}-error`;
  const reason =
    busy || error
      ? null
      : !online
        ? sitesCopy.offlineBody
        : edit.changed
          ? null
          : sitesCopy.nothingToSave;
  return (
    <form className="site-limit" noValidate onSubmit={(e) => void submit(e)}>
      <label className="hum-label" htmlFor={id}>
        {words.label}
      </label>
      <div className="site-limit-control">
        <input
          id={id}
          className="hum-input"
          inputMode={measure === "count" ? "numeric" : "decimal"}
          value={shown}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${errorId} ${help}` : help}
          onChange={(e) => {
            setTyped(e.target.value);
            setError(null);
          }}
        />
        <button
          type="submit"
          className="hum-btn hum-btn--secondary"
          aria-busy={busy || undefined}
          disabled={busy || !online || !edit.changed}
        >
          {backlogLimitsCopy.save}
        </button>
        <p className="site-limit-reason" role="status">
          {reason}
        </p>
      </div>
      {error ? (
        <p id={errorId} className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <p id={help} className="site-limit-help">
        {words.help}
      </p>
    </form>
  );
}
