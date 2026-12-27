import { t } from "@hum/i18n/web";
import { type DecidedApproval, siteDayTime } from "@hum/session";
import { useId } from "react";
import { Icon } from "../shell/Icon.tsx";
import { useSender } from "../shell/useSender.ts";

/**
 * A rejection on the work order (#1488). While it stops the start it says what
 * to do next; one that came after the start only says why.
 */
export function RejectedApproval({
  approval,
  holds,
  mayEdit,
  mayCancel,
  online,
  busy,
  problem,
  timeZone,
  onCheck,
  onSubmitAgain,
  onCancel,
}: {
  approval: DecidedApproval;
  /** It stops the start, so there is something to do about it. */
  holds: boolean;
  mayEdit: boolean;
  mayCancel: boolean;
  online: boolean;
  busy: boolean;
  problem: string | null;
  timeZone: string;
  /** Set while Hum couldn't say what came of the last submission. */
  onCheck: (() => void) | null;
  onSubmitAgain: () => void;
  onCancel: () => void;
}) {
  const headingId = useId();
  const lockedId = useId();
  const { sends } = useSender(busy);
  const { decided, submit_again: again } = approval;
  const locked = again !== null && !again.allowed;
  return (
    <section
      className={`wo-rejected${holds ? " is-holding" : ""}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="hum-type-title-section">
        <Icon id="status-rejected" size={18} />
        {t("web.workOrderApproval.rejectedBy", { who: decided.by.name })}
      </h2>
      <p className="apv-quiet">
        <time dateTime={decided.at}>{siteDayTime(decided.at, timeZone)}</time>
      </p>
      {decided.reason ? (
        <blockquote>
          {t("web.workOrderApproval.quoted", { reason: decided.reason })}
        </blockquote>
      ) : null}
      {holds ? (
        mayEdit ? (
          <p>{t("web.workOrderApproval.whatNext")}</p>
        ) : null
      ) : (
        <p>{t("web.workOrderApproval.carriesOn")}</p>
      )}
      {problem ? (
        <p className="inbox-problem" role="alert">
          {problem}
        </p>
      ) : null}
      {holds && (again || mayCancel) ? (
        <div className="wo-rejected-actions">
          {onCheck ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={(e) => {
                if (busy) return;
                sends(e.currentTarget);
                onCheck();
              }}
            >
              {busy
                ? t("web.approvals.checking")
                : t("web.approvals.checkAgain")}
            </button>
          ) : again ? (
            <button
              type="button"
              className={`hum-btn hum-btn--${locked ? "secondary is-locked" : "primary"}`}
              disabled={!online}
              // Locked, it stays reachable and reads why.
              aria-disabled={locked || busy || undefined}
              aria-busy={busy || undefined}
              aria-describedby={locked ? lockedId : undefined}
              onClick={(e) => {
                if (locked || busy) return;
                sends(e.currentTarget);
                onSubmitAgain();
              }}
            >
              {locked ? <Icon id="lock" size={14} /> : null}
              {busy
                ? t("web.workOrderApproval.submitting")
                : t("web.workOrderApproval.submitAgain")}
            </button>
          ) : null}
          {mayCancel ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy}
              onClick={onCancel}
            >
              {t("web.workOrderApproval.cancelOrder")}
            </button>
          ) : null}
          {locked && !onCheck ? (
            <p id={lockedId} className="apv-quiet">
              {t("web.workOrderApproval.nothingChanged")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
