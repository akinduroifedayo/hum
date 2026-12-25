import { t } from "@hum/i18n/web";
import { pmPercent, pmShareOf } from "@hum/session";
import { type FormEvent, useEffect, useState } from "react";
import { createPmsApi } from "../pms-api.ts";
import { problemText } from "../pms-copy.ts";
import { pmFailure } from "../pms-model.ts";
import { TryAgain } from "../shell/States.tsx";
import { sitesCopy } from "../sites-copy.ts";

const api = createPmsApi();

/**
 * The site's default PM tolerance in Site settings (#518). Everyone who reads
 * the site sees the value; an Admin changes it here.
 */
export function SiteTolerance({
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
  const [share, setShare] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void attempt;
    if (!online) return;
    let live = true;
    setLoadFailed(false);
    void api.tolerance(siteId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setShare(result.value);
        setTyped(String(pmPercent(result.value)));
        return;
      }
      if (pmFailure(result.error) === "signed_out") onSignedOut();
      else setLoadFailed(true);
    });
    return () => {
      live = false;
    };
  }, [attempt, online, siteId, onSignedOut]);

  if (share === null)
    return loadFailed ? (
      <div className="site-limit-failed">
        <p>{t("web.pms.siteToleranceLoadFailed")}</p>
        <TryAgain onClick={() => setAttempt((n) => n + 1)} />
      </div>
    ) : null;

  if (!mayEdit)
    return (
      <dl className="panel-rows">
        <div>
          <dt>{t("web.pms.siteTolerance")}</dt>
          <dd className="is-mono">
            {t("web.pms.siteToleranceValue", { percent: pmPercent(share) })}
          </dd>
        </div>
      </dl>
    );

  const next = pmShareOf(typed);
  const changed = next !== null && next !== share;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !online) return;
    if (next === null) {
      setError(problemText("tolerance_share", "share_out_of_range", null));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api.saveTolerance(siteId, next);
    setBusy(false);
    if (result.ok) {
      setShare(result.value);
      setTyped(String(pmPercent(result.value)));
      notify(t("web.pms.siteToleranceSaved"));
      return;
    }
    const kind = pmFailure(result.error);
    if (kind === "signed_out") onSignedOut();
    else if (kind === "field")
      setError(problemText("tolerance_share", "share_out_of_range", null));
    else setError(t("web.pms.siteToleranceFailed"));
  }

  const help = "pm-site-tolerance-help";
  const errorId = "pm-site-tolerance-error";
  const reason =
    busy || error
      ? null
      : !online
        ? sitesCopy.offlineBody
        : next === null
          ? problemText("tolerance_share", "share_out_of_range", null)
          : changed
            ? null
            : sitesCopy.nothingToSave;
  return (
    <form className="site-limit" noValidate onSubmit={(e) => void save(e)}>
      <label className="hum-label" htmlFor="pm-site-tolerance">
        {t("web.pms.siteTolerance")}
      </label>
      <div className="site-limit-control">
        <input
          id="pm-site-tolerance"
          className="hum-input"
          inputMode="decimal"
          value={typed}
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
          disabled={busy || !online || !changed}
        >
          {t("web.pms.saveDefault")}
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
        {t("web.pms.siteToleranceHelp")}
      </p>
    </form>
  );
}
