import {
  type PmCoverageAnswer,
  type PmCoverageMachine,
  type PmExceptionNotice,
  pmControlText,
  pmExceptionAfter,
  pmExceptionEnds,
  pmExceptionIsWithdrawn,
  pmExceptionNoticeText,
  pmExceptionProblem,
  pmExceptionSave,
  pmExceptionText,
  pmExceptionWithdraw,
  type ReasonProblem,
  startPmException,
} from "@hum/session";
import { type FormEvent, type RefObject, useState } from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { Icon } from "../shell/Icon.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { useHadFocus } from "./pm-focus.ts";
import type { PmCoverage } from "./usePmCoverage.ts";
import "../pm-state.css";

const newId = () => crypto.randomUUID();

const reasonText = (problem: ReasonProblem | null) =>
  problem === null
    ? undefined
    : problem === "blank"
      ? pmControlText.reasonBlank()
      : pmControlText.reasonTooLong();

/**
 * Writes down why a machine needs no PM, or takes that back. What was typed
 * stays after a refusal, and a second try is the same save, never another.
 */
export function PmExceptionDialog({
  machine,
  withdrawing,
  as_of,
  coverage,
  hadFocus,
  onRefused,
  onDone,
  onClose,
}: {
  machine: PmCoverageMachine;
  withdrawing: boolean;
  as_of: PmCoverageAnswer["as_of"];
  coverage: Pick<PmCoverage, "online" | "waiting" | "write">;
  /** Set as the form goes: whether focus was still in it. */
  hadFocus: RefObject<boolean>;
  /** Hum refused the role: the form now only says why. */
  onRefused: () => void;
  /** Null when the right to it went first: the form is closed, and nothing is said. */
  onDone: (said: string | null) => void;
  onClose: () => void;
}) {
  useHadFocus(hadFocus);
  const was = machine.exception?.reason ?? "";
  const [form, setForm] = useState(() => startPmException(machine, newId()));
  const [reason, setReason] = useState(was);
  const [notice, setNotice] = useState<PmExceptionNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useFieldCheck({
    reason: withdrawing ? undefined : reasonText(pmExceptionProblem(reason)),
  });
  const leave = useLeaveAsk({
    dirty: !withdrawing && reason !== was,
    onClose,
  });
  const ended = notice !== null && pmExceptionEnds(notice);
  const held = !coverage.online || coverage.waiting;
  const { name, code } = machine.asset;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (ended) return onClose();
    if (busy || held || check.askAll()) return;
    setBusy(true);
    const result = await coverage.write(
      withdrawing && form.editing
        ? pmExceptionWithdraw(form.editing)
        : pmExceptionSave(form, reason),
      onRefused,
    );
    setBusy(false);
    if (result.ok)
      return onDone(
        result.lost
          ? null
          : withdrawing
            ? pmExceptionText.withdrawn(name)
            : pmExceptionText.saved(name),
      );
    const after = pmExceptionAfter(form, result.error, result.now, newId);
    if (withdrawing && pmExceptionIsWithdrawn(after.notice))
      return onDone(pmExceptionText.withdrawn(name));
    setForm(after.form);
    setNotice(after.notice);
  }

  return (
    <>
      <Modal
        width={520}
        className={`meter-dialog pm-control-dialog${withdrawing || ended ? " at-confirm-sheet" : ""}`}
        title={
          withdrawing
            ? pmExceptionText.withdrawTitle()
            : machine.exception
              ? pmExceptionText.editTitle()
              : pmExceptionText.document()
        }
        intro={`${name} · ${code}`}
        busy={busy}
        onClose={ended ? onClose : leave.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {coverage.online || ended ? null : (
              <p className="meter-offline" role="status">
                <Icon id="wifi-off" size={16} />
                {pmExceptionText.offline()}
              </p>
            )}
            {withdrawing ? (
              <>
                <p className="pm-control-words">
                  {pmExceptionText.withdrawBody()}
                </p>
                {was ? <p className="pm-control-words">{`“${was}”`}</p> : null}
              </>
            ) : (
              <>
                <p className="pm-control-words">
                  {pmExceptionText.onlyWords()}
                </p>
                <Row
                  label={pmControlText.reason()}
                  help={pmExceptionText.help()}
                  error={
                    check.problems.reason ??
                    reasonText(notice?.kind === "field" ? notice.problem : null)
                  }
                >
                  {(field) => (
                    <textarea
                      {...field}
                      className="hum-input pm-skip-reason"
                      rows={3}
                      value={reason}
                      disabled={busy}
                      readOnly={ended}
                      onChange={(e) => {
                        setReason(e.target.value);
                        if (notice?.kind === "field") setNotice(null);
                      }}
                      onBlur={(e) => check.leave("reason", e, reason)}
                    />
                  )}
                </Row>
              </>
            )}
          </>
        }
        note={
          notice && notice.kind !== "field" ? (
            <span className="hum-field-error" role="alert">
              {pmExceptionNoticeText(notice, as_of.time_zone, withdrawing)}
            </span>
          ) : (
            ""
          )
        }
        actions={
          <>
            {ended ? null : (
              <button
                type="button"
                className="hum-btn hum-btn--ghost meter-dialog-cancel"
                disabled={busy}
                onClick={leave.close}
              >
                {pmControlText.cancel()}
              </button>
            )}
            {/* One button throughout, and never `disabled`: that drops focus to the page. */}
            <button
              type="submit"
              className={`hum-btn hum-btn--${ended ? "secondary" : "primary"}${!ended && !busy && held ? " is-locked" : ""}`}
              aria-busy={busy || undefined}
              aria-disabled={(!ended && (busy || held)) || undefined}
            >
              {ended
                ? pmExceptionText.close()
                : withdrawing
                  ? pmExceptionText.withdraw()
                  : pmExceptionText.save()}
            </button>
          </>
        }
      />
      {leave.question}
    </>
  );
}
