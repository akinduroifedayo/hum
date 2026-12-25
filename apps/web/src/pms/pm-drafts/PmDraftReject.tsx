import { t } from "@hum/i18n/web";
import {
  moveReasonProblem,
  type PmDraftError,
  type PmDraftView,
  pmDraftReviewCopy,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import type { Failure } from "../../api-call.ts";
import { Modal, Row } from "../../asset-types/TypeDialogs.tsx";
import { Icon } from "../../shell/Icon.tsx";
import { useFieldCheck } from "../../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../../shell/useLeaveAsk.tsx";
import type { Pms } from "../usePms.ts";
import type { PmDraftsApi } from "./pm-drafts-api.ts";
import { pmDraftFailure } from "./pm-drafts-model.ts";

/**
 * `Reject draft`: a required reason that goes in the audit trail. A failed
 * reject keeps the reason; a refusal the review answers closes the dialog.
 */
export function PmDraftRejectDialog({
  pms,
  api,
  view,
  onClose,
  onRejected,
  onRefused,
}: {
  pms: Pms;
  api: PmDraftsApi;
  view: PmDraftView;
  onClose: () => void;
  onRejected: () => void;
  onRefused: (failure: Failure<PmDraftError>) => void;
}) {
  const copy = pmDraftReviewCopy;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { online } = pms;
  const problem = moveReasonProblem(reason);
  const check = useFieldCheck({
    reason: problem
      ? problem === "blank"
        ? t("web.pm-drafts.reasonBlank")
        : t("web.pm-drafts.reasonTooLong")
      : undefined,
  });
  const leave = useLeaveAsk({ dirty: reason !== "", onClose });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (check.askAll() || !online || busy) return;
    setBusy(true);
    setFailed(false);
    const result = await api.reject(
      pms.siteId,
      view.id,
      view.revision,
      reason.trim(),
    );
    setBusy(false);
    if (result.ok) return onRejected();
    const answer = pmDraftFailure(result.error);
    if (answer.kind === "failed" || answer.kind === "offline") setFailed(true);
    else onRefused(result.error);
  }

  return (
    <>
      <Modal
        width={520}
        className="meter-dialog"
        title={copy.rejectTitle}
        intro={copy.rejectBody}
        busy={busy}
        onClose={leave.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {!online ? (
              <p className="meter-offline" role="status">
                <Icon id="wifi-off" size={16} />
                {copy.offlineBody}
              </p>
            ) : null}
            {failed ? (
              <p className="meter-write-error" role="alert">
                {t("web.pm-drafts.rejectFailed")}
              </p>
            ) : null}
            <Row label={copy.rejectReason} error={check.problems.reason}>
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input pm-skip-reason"
                  rows={3}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                  onBlur={(e) => check.leave("reason", e, reason)}
                />
              )}
            </Row>
          </>
        }
        note=""
        actions={
          <>
            <button
              type="button"
              className="hum-btn hum-btn--ghost meter-dialog-cancel"
              disabled={busy}
              onClick={leave.close}
            >
              {copy.keepReviewing}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy || undefined}
              disabled={!online || busy}
            >
              {busy ? t("web.pm-drafts.rejecting") : copy.reject}
            </button>
          </>
        }
      />
      {leave.question}
    </>
  );
}
