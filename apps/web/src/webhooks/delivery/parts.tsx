import type { WebhookLogRow, WebhookResult } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { clockText } from "../../audit-model.ts";
import { deliveryLogCopy as log } from "../../delivery-log/copy.ts";
import type { DeliveryRecordTarget } from "../../delivery-log-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import { webhookLogCopy as words } from "./copy.ts";
import {
  eventText,
  type ResultView,
  type recordOf,
  resendNotice,
  resultIcon,
  webhookName,
} from "./model.ts";
import type { ResendState } from "./resend.ts";

const markTone: Record<WebhookResult, string> = {
  accepted: "is-delivered",
  retry: "is-failed",
  failed: "is-failed",
  skipped: "",
};

export function ResultMark({ result }: { result: WebhookResult }) {
  return (
    <span className={`dlog-mark ${markTone[result]}`}>
      <Icon id={resultIcon[result]} size={iconSize.small} />
    </span>
  );
}

export function ResultLine({ view }: { view: ResultView }) {
  return (
    <span className="dlog-outcome">
      <ResultMark result={view.result} />
      <span className="dlog-outcome-text">
        <span className="dlog-outcome-word">{view.word}</span>
        {view.detail ? (
          <span className="dlog-outcome-detail">
            {" · "}
            {view.detail}
          </span>
        ) : null}
        {view.tried ? <span className="dlog-tried"> {view.tried}</span> : null}
      </span>
    </span>
  );
}

export function RecordLink({
  record,
  onOpen,
}: {
  record: ReturnType<typeof recordOf>;
  onOpen: ((target: DeliveryRecordTarget) => void) | undefined;
}) {
  if (!record) return <span className="dlog-muted">{log.noRecord()}</span>;
  const { label, target } = record;
  return target && onOpen ? (
    <button
      type="button"
      className="dlog-record is-link whlog-record"
      aria-label={words.openRecord(label)}
      onClick={() => onOpen(target)}
    >
      <span className="dlog-record-id">{label}</span>
    </button>
  ) : (
    <span className="dlog-record">{label}</span>
  );
}

/** What came of the last send, or that Hum hasn't said yet. */
export function ResendStatus({
  state,
  rows,
  timeZone,
  online,
  showing,
  onAgain,
  onRelease,
  onDismiss,
  onOpen,
}: {
  state: ResendState;
  rows: readonly WebhookLogRow[];
  timeZone: string;
  online: boolean;
  /** The delivery already open beside this. */
  showing?: string;
  onAgain: () => void;
  onRelease: () => void;
  onDismiss: () => void;
  onOpen: (id: string) => void;
}) {
  const notice = resendNotice(state);
  const others = notice?.ids.filter((id) => id !== showing) ?? [];
  return (
    <div className="whlog-notice">
      <div role="status">
        {notice ? (
          <p className="whlog-notice-text">
            <ResultMark
              result={notice.tone === "clear" ? "accepted" : "failed"}
            />
            <span>{notice.text}</span>
          </p>
        ) : null}
      </div>
      {others.length > 0 ? (
        <ul className="whlog-involved" aria-label={words.involved()}>
          {others.map((id) => {
            const row = rows.find((shown) => shown.id === id);
            return (
              <li key={id}>
                <button
                  type="button"
                  className="audit-link"
                  onClick={() => onOpen(id)}
                >
                  {row
                    ? words.row(
                        webhookName(row),
                        eventText(row.event),
                        clockText(row.created_at, timeZone),
                      )
                    : id}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {state.kind === "unknown" ? (
        <div className="whlog-notice-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            onClick={onAgain}
          >
            {state.why === "no_reply" ? log.tryAgain() : words.checkAgain()}
          </button>
          {state.why === "unfinished" ? (
            <button type="button" className="audit-link" onClick={onRelease}>
              {words.checked()}
            </button>
          ) : null}
        </div>
      ) : notice ? (
        <div className="whlog-notice-actions">
          <button type="button" className="audit-link" onClick={onDismiss}>
            {words.dismiss()}
          </button>
        </div>
      ) : null}
    </div>
  );
}
