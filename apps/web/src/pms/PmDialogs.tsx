import { t } from "@hum/i18n/web";
import {
  moveReasonProblem,
  type PmRowSkipTarget,
  type PmSkipTarget,
  pmSkipBody,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import type { PmAnswer, PmResult } from "../pms-api.ts";
import { pausedStateText } from "../pms-copy.ts";
import { type PmFailure, pmDayText, pmFailure } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

/**
 * Skip a cycle with a reason (DESIGN.md PM list and PM page › Skip a cycle).
 * A failed skip keeps the reason; a refusal that ends the person's access
 * closes the dialog through `onRefused`.
 */
export function SkipDialog({
  target,
  title,
  today,
  online,
  onClose,
  onSkip,
  onSkipped,
  onRefused,
}: {
  target: PmSkipTarget | PmRowSkipTarget;
  /** A meter cycle's title (`Skip cycle due 14,520 hr?`); else the #518 one. */
  title?: string | null;
  today: string;
  online: boolean;
  onClose: () => void;
  onSkip: (body: Record<string, unknown>) => Promise<PmResult<PmAnswer>>;
  onSkipped: (detail: PmAnswer) => void;
  onRefused: (failure: PmFailure) => void;
}) {
  const [reason, setReason] = useState("");
  const [becausePaused, setBecausePaused] = useState(target.pausedBy !== null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<PmFailure | null>(null);
  const problem = moveReasonProblem(reason);
  const check = useFieldCheck({
    reason: problem
      ? problem === "blank"
        ? t("web.pms.skipReasonBlank")
        : t("web.pms.skipReasonTooLong")
      : undefined,
  });
  const leave = useLeaveAsk({
    dirty: reason !== "" || becausePaused !== (target.pausedBy !== null),
    onClose,
  });
  const order = target.order?.code ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (check.askAll() || !online || busy) return;
    setBusy(true);
    setFailure(null);
    const result = await onSkip(pmSkipBody(target, reason, becausePaused));
    setBusy(false);
    if (result.ok) {
      onSkipped(result.value);
      return;
    }
    const kind = pmFailure(result.error);
    if (kind === "access" || kind === "signed_out") onRefused(kind);
    else setFailure(kind);
  }

  const failureText =
    failure === "offline"
      ? t("web.pms.skipOffline")
      : failure === "cycle_changed"
        ? t("web.pms.skipCycleChanged")
        : failure
          ? t("web.pms.skipFailed")
          : null;

  return (
    <>
      <Modal
        width={520}
        className="meter-dialog pm-skip-dialog"
        title={
          title ??
          (target.due_on
            ? t("web.pms.skipTitle", { date: pmDayText(target.due_on, today) })
            : t("web.pms.skipTitleNoDate"))
        }
        intro={
          order
            ? t("web.pms.skipIntroOrder", { code: order })
            : t("web.pms.skipIntroNoOrder")
        }
        busy={busy}
        onClose={leave.close}
        onSubmit={(event) => void submit(event)}
        body={
          <>
            {!online ? (
              <p className="meter-offline" role="status">
                <Icon id="wifi-off" size={16} />
                {t("web.pms.skipOffline")}
              </p>
            ) : null}
            {failureText ? (
              <p className="meter-write-error" role="alert">
                {failureText}
              </p>
            ) : null}
            {target.pausedBy ? (
              <div className="pm-skip-paused">
                <Checkbox
                  isSelected={becausePaused}
                  isDisabled={busy}
                  onChange={setBecausePaused}
                >
                  {t("web.pms.skipBecausePaused")}
                </Checkbox>
                {becausePaused ? (
                  <p className="at-help">
                    {t("web.pms.skipPausedIntro", {
                      state: pausedStateText(target.pausedBy),
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}
            <Row
              label={t("web.pms.skipReason")}
              help={t("web.pms.skipReasonHelp")}
              error={check.problems.reason}
            >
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
              {t("web.pms.cancel")}
            </button>
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              aria-busy={busy || undefined}
              disabled={!online || busy}
            >
              {t("web.pms.skipCycle")}
            </button>
          </>
        }
      />
      {leave.question}
    </>
  );
}
