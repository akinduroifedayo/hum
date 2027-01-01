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
import { spacing } from "@hum/tokens";
import { useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, FieldGroup } from "../auth/ui";
import { PmControlSheet } from "../pms/PmSwitchSheet";
import { reasonProblemText } from "../pms/state-controls.ts";
import { FieldWithLine } from "../shell/DetentSheet";
import { largeTextScale } from "../shell/layout.ts";
import { useShell } from "../shell/ui";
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
  right,
  waiting,
  online,
  onRefused,
  onDone,
  onClose,
}: {
  machine: PmCoverageMachine;
  withdrawing: boolean;
  as_of: PmCoverageAnswer["as_of"];
  coverage: Pick<CoverageStore, "write">;
  /** What the form was opened with: once it has ended, nothing is sent. */
  right: object | undefined;
  /** Other roles, and no answer to them yet: nothing may be sent. */
  waiting: boolean;
  online: boolean;
  /** Hum refused the role: the form now only says why. */
  onRefused: () => void;
  /** Null when the right to it went first: the form is closed, and nothing is said. */
  onDone: (said: string | null) => void;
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
  // At large text the box grows only as far as it fits over the keyboard, then
  // scrolls inside, as iPhones and Android then keep the typed line in sight.
  // The help under it may not leave it less than two lines.
  const { fontScale, type } = useShell();
  const large = fontScale >= largeTextScale;
  const input = useRef<TextInputInstance>(null);
  const twoLines = 2 * type.fact.lineHeight * fontScale + 2 * spacing.md;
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
    if (sending.current || waiting || !online || wrong) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    const result = await coverage.write(
      withdrawing && form.editing
        ? pmExceptionWithdraw(form.editing)
        : pmExceptionSave(form, reason),
      onRefused,
      right,
    );
    sending.current = false;
    setBusy(false);
    if (result.ok)
      return onDone(
        result.lost
          ? null
          : withdrawing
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
      ready={!waiting}
      footer
      scrolls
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
          <FieldWithLine line={large} input={input}>
            {({ most, ...fit }) => (
              <Field
                {...fit}
                ref={input}
                most={most === undefined ? undefined : Math.max(most, twoLines)}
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
            )}
          </FieldWithLine>
        </FieldGroup>
      )}
    </PmControlSheet>
  );
}
