import { t } from "@hum/i18n/web";
import {
  type IntervalDecisionRefusal,
  type IntervalNextDue,
  type IntervalProposalView,
  intervalApprovalComparison,
  intervalDismissDialog,
  intervalOffline,
  intervalReadingDetails,
  moveReasonProblem,
  pmControlText,
  type ReasonProblem,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import {
  type IntervalDecided,
  type IntervalDecision,
  type IntervalReads,
  intervalRefusedText,
  runIntervalDecision,
} from "../pm-interval-model.ts";
import type { IntervalDecisionResult, PmDetail } from "../pms-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

import {
  IntervalReadingLinks,
  type OpenReading,
  type ReadingFocus,
} from "./IntervalReadingLinks.tsx";

type Stays = Extract<
  IntervalDecisionRefusal,
  { kind: "pm_refused" | "reason" }
>;
export type IntervalLeft =
  | Extract<IntervalDecided, { kind: "done" | "signed_out" }>
  | { kind: "refused"; refusal: Exclude<IntervalDecisionRefusal, Stays> };
type Shown =
  | Extract<IntervalDecided, { kind: "lost" | "failed" }>
  | { kind: "refused"; refusal: Stays };

function shownText(
  shown: Shown | null,
  online: boolean,
  busy: boolean,
): string | null {
  if (!online) {
    if (shown?.kind === "failed") return t("web.pms.intervalFailedOffline");
    if (shown?.kind === "lost") return t("web.pms.intervalUncertainOffline");
    return intervalOffline().body;
  }
  if (busy) return null;
  if (shown?.kind === "failed") return pmControlText.failed();
  if (shown?.kind === "lost")
    return shown.read ? pmControlText.uncertain() : t("web.pms.controlUnread");
  return shown?.refusal.kind === "pm_refused"
    ? intervalRefusedText(shown.refusal)
    : null;
}

/** `Save Version 4 of this PM?`, and `Dismiss this proposal?` with its reason. */
export function PmIntervalDialog({
  decision,
  proposal,
  nextDue,
  pmName,
  onOpenReading,
  focusReading,
  online,
  send,
  reads,
  onLeft,
  onClose,
}: {
  decision: IntervalDecision;
  proposal: IntervalProposalView;
  nextDue: IntervalNextDue | null;
  pmName: string;
  onOpenReading: OpenReading;
  focusReading?: ReadingFocus;
  online: boolean;
  send: (reason: string) => Promise<IntervalDecisionResult<PmDetail | null>>;
  reads: IntervalReads;
  onLeft: (answer: IntervalLeft) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const approving = decision === "approve";
  const dismissal = approving ? null : intervalDismissDialog(proposal);
  const approval = approving
    ? intervalApprovalComparison(proposal, online ? nextDue : null)
    : null;
  const readings = approval
    ? intervalReadingDetails(proposal.evidence.reading)
    : null;
  const reasonText = (problem: ReasonProblem | null) =>
    problem
      ? problem === "blank"
        ? pmControlText.reasonBlank()
        : pmControlText.reasonTooLong()
      : undefined;
  const check = useFieldCheck({
    reason: reasonText(approving ? null : moveReasonProblem(reason)),
  });
  const leave = useLeaveAsk({ dirty: reason !== "", onClose });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (check.askAll() || !online || busy) return;
    setBusy(true);
    const answer = await runIntervalDecision({
      decision,
      proposal,
      unread: shown?.kind === "lost" && !shown.read,
      send: () => send(reason.trim()),
      reads,
    });
    setBusy(false);
    if (answer.kind === "lost" || answer.kind === "failed")
      return setShown(answer);
    if (answer.kind !== "refused") return onLeft(answer);
    const { refusal } = answer;
    if (refusal.kind === "pm_refused" || refusal.kind === "reason")
      return setShown({ kind: "refused", refusal });
    onLeft({ kind: "refused", refusal });
  }

  return (
    <>
      <Modal
        width={520}
        className={`meter-dialog pm-control-dialog ${dismissal ? "" : "at-confirm-sheet"}`}
        title={approval?.title ?? dismissal?.title ?? ""}
        intro={approval ? pmName : (dismissal?.body ?? "")}
        busy={busy}
        onClose={leave.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {approval ? (
              <div className="pm-interval-comparison">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{approval.schedule}</th>
                      <th scope="col">{approval.current}</th>
                      <th scope="col">{approval.version}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {approval.rows.map(({ label, from, to }) => (
                      <tr key={label}>
                        <th scope="row">{label}</th>
                        <td>{from}</td>
                        <td>
                          <strong>{to}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {approval.dueNote ? <p>{approval.dueNote}</p> : null}
                {approval.opens ? <p>{approval.opens}</p> : null}
                {readings ? (
                  <section>
                    <h3>{readings.title}</h3>
                    <p>{readings.summary}</p>
                    <IntervalReadingLinks
                      readings={readings}
                      onOpen={onOpenReading}
                      focus={focusReading}
                    />
                  </section>
                ) : null}
                <p>
                  <strong>{approval.keepsOrders}</strong>
                </p>
                <p>{approval.saved}</p>
              </div>
            ) : null}
            {dismissal ? (
              <Row
                label={dismissal.reason}
                error={
                  check.problems.reason ??
                  reasonText(
                    shown?.kind === "refused" && shown.refusal.kind === "reason"
                      ? shown.refusal.problem
                      : null,
                  )
                }
              >
                {(field) => (
                  <textarea
                    {...field}
                    className="hum-input pm-skip-reason"
                    rows={3}
                    required
                    value={reason}
                    disabled={busy}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (shown?.kind === "refused") setShown(null);
                    }}
                    onBlur={(e) => check.leave("reason", e, reason)}
                  />
                )}
              </Row>
            ) : null}
          </>
        }
        note={shownText(shown, online, busy)}
        actions={
          <>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={leave.close}
            >
              {pmControlText.cancel()}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--secondary"
              aria-busy={busy || undefined}
              disabled={!online || busy}
            >
              {approving ? <Icon id="check" size={16} /> : null}
              {approval?.confirm ?? dismissal?.confirm}
            </button>
          </>
        }
      />
      {leave.question}
    </>
  );
}
