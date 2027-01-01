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
import { useRef, useState } from "react";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, FieldGroup } from "../auth/ui";
import { PmControlSheet } from "../pms/PmSwitchSheet";
import { reasonProblemText } from "../pms/state-controls.ts";
import type { CoverageStore } from "./coverage-store.ts";

/**
 * Writes down why a machine needs no PM, or takes that back. What was typed
 * stays after a refusal, and a second try is the same save, never another.
 */
export function PmExceptionSheet({
  machine,
  withdrawing,
  as_of,
  coverage,
  online,
  onDone,
  onClose,
}: {
  machine: PmCoverageMachine;
  withdrawing: boolean;
  as_of: PmCoverageAnswer["as_of"];
  coverage: Pick<CoverageStore, "write">;
  online: boolean;
  onDone: (said: string) => void;
  onClose: () => void;
}) {
  const was = machine.exception?.reason ?? "";
  const [form, setForm] = useState(() =>
    startPmException(machine, newDeviceId()),
  );
  const [reason, setReason] = useState(was);
  const [problem, setProblem] = useState<ReasonProblem | null>(null);
  const [notice, setNotice] = useState<PmExceptionNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const ended = notice !== null && pmExceptionEnds(notice);
  const { name, code } = machine.asset;
  const title = withdrawing
    ? pmExceptionText.withdraw()
    : machine.exception
      ? pmExceptionText.editTitle()
      : pmExceptionText.document();

  const send = async () => {
    const wrong = withdrawing ? null : pmExceptionProblem(reason);
    setProblem(wrong);
    if (sending.current || !online || wrong) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    const result = await coverage.write(
      withdrawing && form.editing
        ? pmExceptionWithdraw(form.editing)
        : pmExceptionSave(form, reason),
    );
    sending.current = false;
    setBusy(false);
    if (result.ok)
      return onDone(
        withdrawing
          ? pmExceptionText.withdrawn(name)
          : pmExceptionText.saved(name),
      );
    const after = pmExceptionAfter(form, result.error, result.now, newDeviceId);
    if (withdrawing && pmExceptionIsWithdrawn(after.notice))
      return onDone(pmExceptionText.withdrawn(name));
    setForm(after.form);
    if (after.notice.kind === "field") setProblem(after.notice.problem);
    else setNotice(after.notice);
  };

  return (
    <PmControlSheet
      title={title}
      action={withdrawing ? title : pmExceptionText.save()}
      // Android shows no title over it, so the heading says what this is too.
      heading={
        withdrawing
          ? pmExceptionText.withdrawTitle()
          : machine.exception
            ? pmExceptionText.editFor(name)
            : pmExceptionText.documentFor(name)
      }
      named={withdrawing ? `${name} · ${code}` : code}
      body={
        withdrawing
          ? [pmExceptionText.withdrawBody(), ...(was ? [`“${was}”`] : [])]
          : [pmExceptionText.onlyWords()]
      }
      footer
      changed={!withdrawing && reason !== was}
      editing={machine.exception ? pmControlText.reason() : null}
      busy={busy}
      notice={
        notice && notice.kind !== "field"
          ? {
              text: pmExceptionNoticeText(notice, as_of.time_zone, withdrawing),
              order: null,
              closeOnly: ended,
            }
          : null
      }
      offline={online ? null : pmExceptionText.offline()}
      onConfirm={() => void send()}
      onOpenWorkOrder={() => {}}
      onClose={onClose}
    >
      {withdrawing ? null : (
        <FieldGroup>
          <Field
            label={pmControlText.reason()}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setProblem(null);
            }}
            help={pmExceptionText.help()}
            error={problem ? reasonProblemText(problem) : undefined}
            editable={!busy && !ended}
            multiline
            autoFocus
          />
        </FieldGroup>
      )}
    </PmControlSheet>
  );
}
