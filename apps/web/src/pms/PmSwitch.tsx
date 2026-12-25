import { t } from "@hum/i18n/web";
import {
  moveReasonProblem,
  type PmPausedBy,
  type PmScheduleRow,
  type PmSwitchMove,
  type PmView,
  pmControlRefusalText,
  pmControlText,
  pmNamed,
  pmOrderFlagText,
  pmPointsText,
  pmSwitchConfirm,
  pmSwitchLabel,
  type ReasonProblem,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { pointFormat } from "../pm-meter-copy.ts";
import {
  type PmControl,
  type PmControlAnswer,
  pmStateNotes,
  runPmControl,
} from "../pm-state-model.ts";
import type { PmAnswer, PmResult } from "../pms-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import "../pm-state.css";

interface OpenOrderProps {
  order: { id: string; code: string | null };
  onOpen: (id: string) => void;
}

function OpenOrder({ order, onOpen }: OpenOrderProps) {
  return (
    <button
      type="button"
      className="audit-link"
      onClick={() => onOpen(order.id)}
    >
      {pmControlText.openOrder(order.code)}
    </button>
  );
}

export function PmStateNotes({
  view,
  timeZone,
  onOpenWorkOrder,
}: {
  view: PmView<PmScheduleRow>;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  return pmStateNotes(view, timeZone).map((note) => (
    <div
      key={note.kind}
      className={`pm-state-note is-${note.kind}`}
      role="note"
    >
      <Icon id={note.icon} size={16} />
      <div>
        <p>
          {note.title ? <strong>{note.title}. </strong> : null}
          {note.body}
        </p>
        {note.order ? (
          <OpenOrder order={note.order} onOpen={onOpenWorkOrder} />
        ) : null}
      </div>
    </div>
  ));
}

export function PmOrderFlag({ by }: { by: PmPausedBy | null }) {
  const flag = pmOrderFlagText(by);
  return (
    <div className="wo-plan-wide pm-order-flag">
      <dt>
        <Icon id="flag" size={14} />
        {flag.title}
      </dt>
      <dd>{flag.body}</dd>
    </div>
  );
}

export function PmRefusalNote({
  answer,
  onOpenWorkOrder,
}: {
  answer: Extract<PmControlAnswer, { kind: "refused" }>;
  onOpenWorkOrder: (id: string) => void;
}) {
  const open = answer.now?.open;
  return (
    <div className="pm-form-note is-alert" role="alert">
      <Icon id="alert" size={16} />
      <div>
        <p>{pmControlRefusalText(answer.refusal)}</p>
        {open ? <OpenOrder order={open} onOpen={onOpenWorkOrder} /> : null}
      </div>
    </div>
  );
}

export function PmControlDialog({
  control,
  pm,
  words,
  submitLabel,
  online,
  send,
  read,
  onDone,
  onRead,
  onLeft,
  onOpenWorkOrder,
  onClose,
}: {
  control: PmControl;
  pm: Pick<PmScheduleRow, "title" | "code">;
  words: { title: string; body: string[] };
  submitLabel: string;
  online: boolean;
  send: (reason: string) => Promise<PmResult<PmAnswer>>;
  read: () => Promise<PmResult<PmAnswer>>;
  onDone: (detail: PmAnswer) => void;
  onRead: (detail: PmAnswer) => void;
  onLeft: (
    answer: Extract<PmControlAnswer, { kind: "signed_out" | "access" }>,
  ) => void;
  onOpenWorkOrder: (id: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<PmControlAnswer | null>(null);
  const reasonText = (problem: ReasonProblem | null) =>
    problem
      ? problem === "blank"
        ? pmControlText.reasonBlank()
        : pmControlText.reasonTooLong()
      : undefined;
  const check = useFieldCheck({
    reason: reasonText(control === "off" ? moveReasonProblem(reason) : null),
  });
  const leave = useLeaveAsk({ dirty: reason !== "", onClose });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (answer?.kind === "refused") return onClose();
    if (check.askAll() || !online || busy) return;
    setBusy(true);
    setAnswer(null);
    const next = await runPmControl(control, () => send(reason.trim()), read);
    setBusy(false);
    if (next.kind === "done") return onDone(next.detail);
    if (next.kind === "signed_out" || next.kind === "access")
      return onLeft(next);
    setAnswer(next);
    if ((next.kind === "refused" || next.kind === "lost") && next.now)
      onRead(next.now);
  }

  if (answer?.kind === "refused") {
    return (
      <Modal
        width={520}
        className="meter-dialog pm-control-dialog at-confirm-sheet"
        title={words.title}
        intro={pmNamed(pm)}
        busy={false}
        onClose={onClose}
        onSubmit={(event) => void submit(event)}
        body={
          <PmRefusalNote answer={answer} onOpenWorkOrder={onOpenWorkOrder} />
        }
        note=""
        actions={
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            // biome-ignore lint/a11y/noAutofocus: the dialog's one action
            autoFocus
          >
            {t("web.pm-contents.done")}
          </button>
        }
      />
    );
  }

  const failed =
    answer?.kind === "failed"
      ? pmControlText.failed()
      : answer?.kind === "lost"
        ? answer.now
          ? pmControlText.uncertain()
          : t("web.pms.controlUnread")
        : null;

  return (
    <>
      <Modal
        width={520}
        className={`meter-dialog pm-control-dialog ${control === "off" ? "" : "at-confirm-sheet"}`}
        title={words.title}
        intro={pmNamed(pm)}
        busy={busy}
        onClose={leave.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {!online ? (
              <p className="meter-offline" role="status">
                <Icon id="wifi-off" size={16} />
                {pmControlText.offline(control)}
              </p>
            ) : null}
            {failed ? (
              <p className="meter-write-error" role="alert">
                {failed}
              </p>
            ) : null}
            {words.body.map((paragraph) => (
              <p key={paragraph} className="pm-control-words">
                {paragraph}
              </p>
            ))}
            {control === "off" ? (
              <Row
                label={pmControlText.reason()}
                help={pmControlText.reasonHelp()}
                error={
                  check.problems.reason ??
                  reasonText(answer?.kind === "reason" ? answer.problem : null)
                }
              >
                {(field) => (
                  <textarea
                    {...field}
                    className="hum-input pm-skip-reason"
                    rows={3}
                    value={reason}
                    disabled={busy}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (answer?.kind === "reason") setAnswer(null);
                    }}
                    onBlur={(e) => check.leave("reason", e, reason)}
                  />
                )}
              </Row>
            ) : null}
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
              {pmControlText.cancel()}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy || undefined}
              disabled={!online || busy}
            >
              {submitLabel}
            </button>
          </>
        }
      />
      {leave.question}
    </>
  );
}

export function SwitchDialog({
  move,
  view,
  today,
  ...rest
}: {
  move: PmSwitchMove;
  view: PmView<PmScheduleRow>;
  today: string;
} & Omit<
  Parameters<typeof PmControlDialog>[0],
  "control" | "pm" | "words" | "submitLabel"
>) {
  const { pm, open, pausedBy } = view;
  return (
    <PmControlDialog
      {...rest}
      control={move}
      pm={pm}
      words={pmSwitchConfirm(move, {
        order: open && {
          code: open.code,
          status: open.status,
          due:
            pmPointsText(open, pointFormat(today, pm.meter?.unit ?? "")) ?? "",
        },
        pausedBy,
        startsToday: pm.start_on_chosen === false,
      })}
      submitLabel={pmSwitchLabel(move)}
    />
  );
}
