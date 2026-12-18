import { t } from "@hum/i18n/session";
import type { SerialRepairOrder } from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { useModalDialog } from "../modal-dialog.ts";
import { partIssueApi } from "./part-issue-api.ts";

type Selection =
  | { kind: "removal"; row: SerialRepairOrder["installed"][number]; id: string }
  | { kind: "cost"; row: SerialRepairOrder["removed"][number]; id: string };

export function SerialRepair({
  site,
  order,
  code,
  online,
  revision,
}: {
  site: string;
  order: string;
  code: string;
  online: boolean;
  revision: number;
}) {
  const [view, setView] = useState<SerialRepairOrder | null>();
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => {
    if (!online) return;
    const read = new AbortController();
    void partIssueApi
      .serialRepairOrder(site, order, read.signal)
      .then((answer) => {
        if (!read.signal.aborted) setView(answer.ok ? answer.value : null);
      });
    return () => read.abort();
  }, [site, order, online, revision, attempt]);
  const refresh = () => setAttempt((value) => value + 1);
  return (
    <>
      {online && view === null && (
        <button
          className="hum-btn hum-btn--secondary"
          type="button"
          onClick={refresh}
        >
          {t("session.part-issue.retry")}
        </button>
      )}
      {view?.installed.map((row) => (
        <div className="part-issue-fields" key={row.id}>
          <span>
            {row.part} · {row.serial}
          </span>
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            disabled={!online}
            onClick={() =>
              setSelection({ kind: "removal", row, id: crypto.randomUUID() })
            }
          >
            {t("session.serial-spare.removal")}
          </button>
        </div>
      ))}
      {view?.removed.map((row) => (
        <div className="part-issue-fields" key={row.id}>
          <span>
            {t("session.serial-spare.removed")} · {row.part} · {row.serial}
          </span>
          {row.expense && (
            <span>
              {t("session.serial-spare.linkedCost")} · {row.expense}
            </span>
          )}
          {row.can_link && (
            <button
              className="hum-btn hum-btn--secondary"
              type="button"
              disabled={!online}
              onClick={() => setSelection({ kind: "cost", row, id: row.id })}
            >
              {t("session.serial-spare.linkCost")}
            </button>
          )}
        </div>
      ))}
      {view && selection && (
        <RepairDialog
          {...{ site, order, code, online, view, selection, refresh }}
          close={() => setSelection(null)}
        />
      )}
    </>
  );
}

function RepairDialog({
  site,
  order,
  code,
  online,
  view,
  selection,
  refresh,
  close,
}: {
  site: string;
  order: string;
  code: string;
  online: boolean;
  view: SerialRepairOrder;
  selection: Selection;
  refresh: () => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useModalDialog(dialog);
  const titleId = useId();
  const [expense, setExpense] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const removing = selection.kind === "removal";
  const label = t(
    removing ? "session.serial-spare.removal" : "session.serial-spare.linkCost",
  );
  const eligible = removing
    ? view.installed.some((row) => row.id === selection.row.id)
    : view.removed.some((row) => row.id === selection.row.id && row.can_link) &&
      view.expenses.some((row) => row.id === expense);

  async function save() {
    if (!online || !eligible || saving.current) return;
    saving.current = true;
    setBusy(true);
    const answer = await partIssueApi.serialRepair(
      site,
      selection.id,
      removing
        ? { original_issue_id: selection.row.id, repair_work_order_id: order }
        : { repair_cost_id: expense },
    );
    saving.current = false;
    setBusy(false);
    refresh();
    if (answer.ok) close();
    else setError(true);
  }

  return (
    <dialog
      ref={dialog}
      className="parts-dialog part-issue-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className="part-issue-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id={titleId}>{label}</h2>
        <div className="part-issue-fields">
          <strong>
            {selection.row.part} · {selection.row.serial}
          </strong>
          <p>
            {view.asset} · {t("session.part-issue.jobCharge", { code })}
          </p>
          {!removing &&
            (view.expenses.length ? (
              <label>
                {t("session.serial-spare.linkedCost")}
                <select
                  className="hum-input"
                  value={expense}
                  disabled={busy}
                  onChange={(event) => setExpense(event.target.value)}
                >
                  <option value="">{t("session.part-issue.choose")}</option>
                  {view.expenses.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.description}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>{t("session.serial-spare.noCosts")}</p>
            ))}
          {error && <p role="alert">{t("session.part-issue.failed")}</p>}
          {!online && <p role="status">{t("session.part-issue.offline")}</p>}
        </div>
        <div className="parts-dialog-actions">
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            {t("session.part-issue.cancel")}
          </button>
          <button
            className="hum-btn hum-btn--primary"
            type="submit"
            disabled={busy || !online || !eligible}
          >
            {label}
          </button>
        </div>
      </form>
    </dialog>
  );
}
