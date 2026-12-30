import type {
  WebhookInstall,
  WebhookLogDetail,
  WebhookLogRow,
} from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import { shortWhen } from "../../audit-model.ts";
import { deliveryLogCopy as log } from "../../delivery-log/copy.ts";
import type { DeliveryRecordTarget } from "../../delivery-log-api.ts";
import { CopyButton, copyText } from "../../people/CopyLink.tsx";
import { WeekSheet } from "../../planner/WeekSheet.tsx";
import type { WebhookLogApi, WebhookLogFailure } from "./api.ts";
import { webhookLogCopy as words } from "./copy.ts";
import {
  answerText,
  emptyTriesText,
  eventText,
  happenedText,
  recordOf,
  resultView,
  tryText,
  webhookName,
} from "./model.ts";
import { RecordLink, ResendStatus, ResultLine } from "./parts.tsx";
import type { ResendState } from "./resend.ts";

type Load =
  | { kind: "loading" }
  | { kind: "loaded"; detail: WebhookLogDetail }
  | { kind: "failed" }
  | { kind: "gone" };

/** One delivery: its times, ID, every try, and `Send again`. */
export function DeliverySheet({
  id,
  row: listed,
  rows,
  api,
  siteId,
  timeZone,
  install,
  online,
  resend,
  reasonFor,
  onSend,
  onAgain,
  onRelease,
  onOpen,
  onOpenRecord,
  onLost,
  onClose,
}: {
  id: string;
  /** Missing when it was opened from a notice and isn't in the loaded list. */
  row: WebhookLogRow | undefined;
  rows: readonly WebhookLogRow[];
  api: Pick<WebhookLogApi, "detail">;
  siteId: string;
  timeZone: string;
  install: WebhookInstall;
  online: boolean;
  resend: ResendState;
  reasonFor: (rows: readonly WebhookLogRow[]) => string | null;
  onSend: () => void;
  onAgain: () => void;
  onRelease: () => void;
  onOpen: (id: string) => void;
  onOpenRecord: ((target: DeliveryRecordTarget) => void) | undefined;
  onLost: (error: WebhookLogFailure) => void;
  onClose: () => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const read = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.detail(siteId, id, signal);
      if (signal?.aborted) return;
      if (result.ok) setLoad({ kind: "loaded", detail: result.value });
      else {
        setLoad({
          kind: result.error.error === "not_found" ? "gone" : "failed",
        });
        onLost(result.error);
      }
    },
    [api, siteId, id, onLost],
  );
  useEffect(() => {
    const request = new AbortController();
    void read(request.signal);
    return () => request.abort();
  }, [read]);
  useEffect(() => {
    const detail =
      resend.kind === "done"
        ? resend.details.find(({ delivery }) => delivery.id === id)
        : undefined;
    if (detail) setLoad({ kind: "loaded", detail });
  }, [resend, id]);

  const now = new Date();
  const when = (at: string) => shortWhen(at, timeZone, now);
  const detail = load.kind === "loaded" ? load.detail : null;
  const row = detail?.delivery ?? listed;
  const gone = load.kind === "gone";
  const waits = row ? reasonFor([row]) : null;
  const sending = resend.kind === "sending";
  const happened = row ? happenedText(row, timeZone, now) : null;
  return (
    <WeekSheet
      labelledBy="whlog-sheet-title"
      title={row ? eventText(row.event) : words.deliveryId()}
      subtitle={row ? webhookName(row) : undefined}
      onClose={onClose}
      footer={
        <div className="whlog-sheet-foot">
          <ResendStatus
            state={resend}
            rows={rows}
            timeZone={timeZone}
            online={online}
            showing={id}
            onAgain={onAgain}
            onRelease={onRelease}
            onOpen={onOpen}
          />
          {row && !row.removed && !gone ? (
            <div className="whlog-chosen">
              {waits ? (
                <span id="whlog-sheet-waits" className="whlog-waits">
                  {waits}
                </span>
              ) : null}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={waits !== null}
                aria-describedby={waits ? "whlog-sheet-waits" : undefined}
                aria-busy={sending || undefined}
                aria-disabled={sending || undefined}
                onClick={sending ? undefined : onSend}
              >
                {sending ? words.sending() : words.sendAgain()}
              </button>
            </div>
          ) : null}
        </div>
      }
    >
      {gone ? (
        <p role="alert">{words.detailGone()}</p>
      ) : (
        <>
          {row ? (
            <>
              <ResultLine view={resultView(row, install)} />
              {row.next_try ? (
                <p className="whlog-line">
                  {words.nextTry(when(row.next_try))}
                </p>
              ) : null}
              <p className="whlog-line">
                {happened ?? (
                  <time dateTime={row.reached_at}>{when(row.reached_at)}</time>
                )}
              </p>
              <RecordLink record={recordOf(row)} onOpen={onOpenRecord} />
            </>
          ) : null}
          <div className="whlog-id">
            <span className="wk-section-title">{words.deliveryId()}</span>
            <code className="is-mono">{id}</code>
            <CopyButton
              label={words.copyId()}
              onCopy={() => copyText(Promise.resolve(id))}
            />
          </div>
          <h3 className="wk-section-title">{words.tries()}</h3>
          {load.kind === "loading" ? (
            <p className="whlog-line" role="status">
              {words.detailLoading()}
            </p>
          ) : load.kind === "failed" ? (
            <div role="alert">
              <p className="whlog-line">
                {words.detailFailed()}
                {online ? null : ` ${words.noConnection()}`}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                onClick={() => {
                  setLoad({ kind: "loading" });
                  void read();
                }}
              >
                {log.tryAgain()}
              </button>
            </div>
          ) : detail?.tries.length ? (
            <ol className="whlog-tries">
              {detail.tries.map((entry, i) => (
                <li key={i}>
                  <span>{tryText(entry, when(entry.at))}</span>
                  <span className="whlog-line">
                    {entry.outcome === "accepted"
                      ? `${words.result.accepted()} · ${answerText(entry, install)}`
                      : answerText(entry, install)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="whlog-line">{emptyTriesText(load.detail.delivery)}</p>
          )}
        </>
      )}
    </WeekSheet>
  );
}
