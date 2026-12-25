import { t } from "@hum/i18n/session";
import type { SerialRepairOrder } from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Select } from "@/select.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { restoreFocus } from "../focus-return.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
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
  // The button that opened the dialog goes once Hum has the answer, so focus
  // goes to the row of the serial it was about.
  const rows = useId();
  const acted = useRef<string | null>(null);
  useEffect(() => {
    if (!view || acted.current === null) return;
    const row = document.getElementById(`${rows}${acted.current}`);
    acted.current = null;
    restoreFocus(row, document);
  }, [view, rows]);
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
        <div
          className="part-issue-fields"
          key={row.id}
          id={`${rows}${row.serial}`}
          tabIndex={-1}
        >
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
        <div
          className="part-issue-fields"
          key={row.id}
          id={`${rows}${row.serial}`}
          tabIndex={-1}
        >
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
          onSaved={() => {
            acted.current = selection.row.serial;
          }}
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
  onSaved,
  close,
}: {
  site: string;
  order: string;
  code: string;
  online: boolean;
  view: SerialRepairOrder;
  selection: Selection;
  refresh: () => void;
  onSaved: () => void;
  close: () => void;
}) {
  const [expense, setExpense] = useState("");
  const leaving = useLeaveAsk({ dirty: expense !== "", onClose: close });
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
    if (answer.ok) {
      onSaved();
      close();
    } else setError(true);
  }

  return (
    <>
      <Modal
        width={480}
        className={`part-dialog${removing ? " at-confirm-sheet" : ""}`}
        title={label}
        intro={`${selection.row.part} · ${selection.row.serial}`}
        busy={busy}
        onClose={leaving.close}
        onSubmit={() => void save()}
        body={
          <div className="part-issue-form">
            <p>
              {view.asset} · {t("session.part-issue.jobCharge", { code })}
            </p>
            {!removing &&
              (view.expenses.length ? (
                <Row label={t("session.serial-spare.linkedCost")}>
                  {(control) => (
                    <Select
                      {...control}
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
                    </Select>
                  )}
                </Row>
              ) : (
                <p>{t("session.serial-spare.noCosts")}</p>
              ))}
            {error && (
              <p className="hum-field-error" role="alert">
                {t("session.part-issue.failed")}
              </p>
            )}
            {!online && <p role="status">{t("session.part-issue.offline")}</p>}
          </div>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={busy}
              label={t("session.part-issue.cancel")}
              onClick={leaving.close}
            />
            <Primary
              busy={busy}
              online={online}
              disabled={!eligible}
              label={label}
              busyLabel={label}
            />
          </>
        }
      />
      {leaving.question}
    </>
  );
}
