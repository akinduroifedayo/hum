import { t } from "@hum/i18n/web";
import type { ReportExportFormat, ReportRunSource } from "@hum/session";
import { useEffect, useState } from "react";
import { momentText } from "../../audit-model.ts";
import { Icon } from "../../shell/Icon.tsx";
import type {
  DeliveryProblem,
  DeliverySession,
  DeliveryState,
} from "./delivery-session.ts";
import { sourceKey } from "./follow.ts";

export function formatName(format: ReportExportFormat): string {
  switch (format) {
    case "pdf":
      return t("web.report-delivery.pdf");
    case "summary_csv":
      return t("web.report-delivery.summaryCsv");
    case "detail_csv":
      return t("web.report-delivery.detailCsv");
  }
}

function problemText(problem: DeliveryProblem): string {
  switch (problem) {
    case "busy":
      return t("web.report-delivery.problem.busy");
    case "empty":
      return t("web.report-delivery.problem.empty");
    case "failed":
      return t("web.report-delivery.problem.failed");
    case "stale":
      return t("web.report-delivery.problem.stale");
    case "server_error":
      return t("web.report-delivery.problem.server");
  }
}

function headline(
  state: Exclude<DeliveryState, { kind: "idle" | "finding" }>,
): string {
  switch (state.kind) {
    case "working":
      return state.cancelling
        ? t("web.report-delivery.cancelling")
        : state.step === "figures"
          ? t("web.report-delivery.preparingFigures")
          : t("web.report-delivery.makingFile", {
              format: formatName(state.ask.format),
            });
    case "ready":
      return state.saved
        ? t("web.report-delivery.downloaded", {
            format: formatName(state.file.format),
          })
        : t("web.report-delivery.ready", {
            format: formatName(state.file.format),
          });
    case "cancelled":
      return t("web.report-delivery.cancelled");
    case "problem":
      return problemText(state.problem);
    case "unknown":
      return t("web.report-delivery.unknown");
    case "gone":
      return t("web.report-delivery.gone");
  }
}

function PdfPreview({ file }: { file: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url ? (
    <iframe
      className="rdel-preview"
      title={t("web.report-delivery.previewTitle")}
      src={`${url}#view=FitH&navpanes=0`}
    />
  ) : null;
}

/** How the person's file is going, and what they can do about it. */
export function DeliveryStatus({
  state,
  session,
  source,
  timeZone,
  online,
  inSheet = false,
  onOpenPreview,
}: {
  state: DeliveryState;
  session: DeliverySession;
  /** The report as it is filtered now, to say when the file is behind it. */
  source: ReportRunSource | null;
  timeZone: string;
  online: boolean;
  /** Only the sheet has room to show the PDF itself. */
  inSheet?: boolean;
  onOpenPreview: () => void;
}) {
  if (state.kind === "idle" || state.kind === "finding") return null;
  const working = state.kind === "working";
  const ask =
    state.kind === "gone" || state.kind === "unknown" ? null : state.ask;
  const isHandover = ask !== null && ask.handover !== null;
  // One found again later may be of another report, so it says which.
  const foundOf = ask && ask.source === null ? (ask.run?.name ?? null) : null;
  const behind =
    state.kind === "ready" &&
    source !== null &&
    state.ask.source !== null &&
    sourceKey(source) !== sourceKey(state.ask.source);
  const isPreview = state.kind === "ready" && state.ask.handoff === "preview";
  return (
    <section
      className={`rdel-status${inSheet ? " is-inset" : " wash-card"}`}
      aria-label={t("web.report-delivery.statusLabel")}
    >
      <div className="rdel-status-row">
        <span
          className={`rdel-status-icon${state.kind === "ready" ? " is-ready" : state.kind === "problem" || state.kind === "gone" ? " is-problem" : ""}`}
        >
          <Icon
            id={
              state.kind === "ready"
                ? "check-circle"
                : state.kind === "problem" || state.kind === "gone"
                  ? "alert"
                  : state.kind === "cancelled"
                    ? "ban"
                    : state.kind === "unknown"
                      ? "info"
                      : "clock"
            }
            size={16}
          />
        </span>
        <div className="rdel-status-words">
          <p className="hum-type-row-title" role="status">
            {headline(state)}
          </p>
          {foundOf ? (
            <p className="hum-type-meta">
              {t("web.report-delivery.fromReport", { report: foundOf })}
            </p>
          ) : null}
          {working ? (
            <p className="hum-type-meta">
              {state.offline
                ? t("web.report-delivery.workingOffline")
                : t("web.report-delivery.keepWorking")}
            </p>
          ) : null}
          {state.kind === "ready" ? (
            <p className="hum-type-meta">
              {t("web.report-delivery.fileFacts", {
                count: state.file.record_count,
                time: momentText(
                  state.run.finished_at ?? state.run.started_at,
                  timeZone,
                ),
              })}
            </p>
          ) : null}
          {behind ? (
            <p className="hum-type-meta rdel-warn">
              {isHandover
                ? t("web.report-delivery.handoverBehind")
                : t("web.report-delivery.behind")}
            </p>
          ) : null}
          {state.kind === "ready" && state.fetchProblem ? (
            <p className="wk-inline-error" role="alert">
              {state.fetchProblem === "offline"
                ? t("web.report-delivery.fetchOffline")
                : t("web.report-delivery.fetchFailed")}
            </p>
          ) : null}
        </div>
        <div className="wk-row-actions rdel-status-actions">
          {behind && !isHandover && source ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => void session.renew(source)}
            >
              {t("web.report-delivery.prepareAgain")}
            </button>
          ) : null}
          {isPreview && !(inSheet && state.preview) ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || state.fetching}
              aria-busy={state.fetching || undefined}
              onClick={onOpenPreview}
            >
              {t("web.report-delivery.openPreview")}
            </button>
          ) : null}
          {state.kind === "ready" ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || state.fetching}
              aria-busy={state.fetching || undefined}
              onClick={() => void session.download()}
            >
              <Icon id="download" size={14} />
              {state.saved
                ? t("web.report-delivery.downloadAgain")
                : t("web.report-delivery.download")}
            </button>
          ) : null}
          {(state.kind === "problem" &&
            state.problem !== "empty" &&
            !(
              state.problem === "stale" &&
              (isHandover || state.ask.source === null)
            )) ||
          state.kind === "cancelled" ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() =>
                void (state.kind === "problem" &&
                state.problem === "stale" &&
                source
                  ? session.renew(source)
                  : session.retry())
              }
            >
              {state.kind === "cancelled"
                ? t("web.report-delivery.startAgain")
                : t("web.report-delivery.tryAgain")}
            </button>
          ) : null}
          <button
            key="end"
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-disabled={(working && state.cancelling) || undefined}
            onClick={working ? session.cancel : session.dismiss}
          >
            {working
              ? t("web.report-delivery.cancel")
              : t("web.report-delivery.dismiss")}
          </button>
        </div>
      </div>
      {working && state.progress && state.progress.total > 0 ? (
        <div className="rdel-progress">
          <progress
            aria-label={t("web.report-delivery.progressLabel")}
            max={state.progress.total}
            value={state.progress.done}
          />
          <span className="hum-type-meta">
            {t("web.report-delivery.progress", {
              done: state.progress.done,
              total: state.progress.total,
            })}
          </span>
        </div>
      ) : null}
      {inSheet && state.kind === "ready" && state.preview ? (
        <PdfPreview file={state.preview} />
      ) : null}
    </section>
  );
}
