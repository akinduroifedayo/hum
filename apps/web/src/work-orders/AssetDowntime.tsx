import { t } from "@hum/i18n/web";
import {
  type AssetDowntime,
  assetDowntimeOf,
  type DowntimeCommand,
  downtimeTimesOf,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  siteClock,
  siteDateTimeInput,
  siteInstantOf,
  siteStepTime,
  spokenText,
} from "@hum/session";
import { useState } from "react";
import { DateTimeField } from "@/time-field.tsx";
import { createCaller, humFetch } from "../api-call.ts";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { FieldValue } from "../shell/FieldValue.tsx";
import { Icon } from "../shell/Icon.tsx";

const call = createCaller(humFetch, (body) =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string"
    ? { error: body.error }
    : null,
);

function read(body: unknown): AssetDowntime {
  const downtime =
    typeof body === "object" && body !== null && "downtime" in body
      ? assetDowntimeOf(body.downtime)
      : null;
  if (!downtime) throw new Error("Downtime answer has no record");
  return downtime;
}

const problems: Readonly<Record<string, string>> = {
  downtime_already_stopped: t(
    "web.work-orders.AssetDowntime.problems.downtime_already_stopped",
  ),
  downtime_already_restarted: t(
    "web.work-orders.AssetDowntime.problems.downtime_already_restarted",
  ),
  downtime_changed: t(
    "web.work-orders.AssetDowntime.problems.downtime_changed",
  ),
  downtime_not_assigned: t(
    "web.work-orders.AssetDowntime.problems.downtime_not_assigned",
  ),
  role_refused: t("web.work-orders.AssetDowntime.problems.role_refused"),
  no_connection: t("web.work-orders.AssetDowntime.problems.no_connection"),
};

export function StoppedSignal() {
  return (
    <span className="asset-stopped">
      <Icon id="warning" size={14} />
      {t("web.work-orders.AssetDowntime.StoppedSignal")}
    </span>
  );
}

type Mode = "stop" | "restart" | "correct";

export function AssetDowntimePanel({
  asset,
  interval,
  siteId,
  timeZone,
  workOrderId,
  mayRecord,
  mayCorrect,
  online,
  onChanged,
  onOpenOrder,
}: {
  asset: { id: string; name: string };
  interval?: AssetDowntime | null;
  siteId: string;
  timeZone: string;
  workOrderId?: string;
  mayRecord: boolean;
  mayCorrect: boolean;
  online: boolean;
  onChanged: (row: AssetDowntime) => void;
  onOpenOrder?: (id: string) => void;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const stopped = interval?.restarted_at === null;
  const canRecordHere = mayRecord && !!workOrderId;
  const mayRestart = canRecordHere && interval?.work_order_id === workOrderId;
  if (!interval && !canRecordHere) return null;
  return (
    <div className="asset-downtime">
      {stopped ? <StoppedSignal /> : null}
      {interval ? (
        <p className="hum-type-mono-meta">
          <span aria-hidden="true">
            {t("web.work-orders.AssetDowntime.AssetDowntimePanel", {
              siteStepTime: siteStepTime(interval.stopped_at, timeZone),
              value: interval.restarted_at
                ? siteStepTime(interval.restarted_at, timeZone)
                : "–",
            })}
          </span>
          <span className="sr-only">
            {spokenText(
              t("web.work-orders.AssetDowntime.AssetDowntimePanel", {
                siteStepTime: siteStepTime(interval.stopped_at, timeZone),
                value: interval.restarted_at
                  ? siteStepTime(interval.restarted_at, timeZone)
                  : t(
                      "web.work-orders.AssetDowntime.AssetDowntimePanel.notYet",
                    ),
              }),
            )}
          </span>
        </p>
      ) : null}
      {stopped && !mayRestart && onOpenOrder ? (
        <button
          type="button"
          className="wo-link"
          onClick={() => onOpenOrder(interval.work_order_id)}
        >
          {t("web.work-orders.AssetDowntime.AssetDowntimePanel.2")}
        </button>
      ) : null}
      <div className="asset-downtime-actions">
        {online && (stopped ? mayRestart : canRecordHere) ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setMode(stopped ? "restart" : "stop")}
          >
            {stopped
              ? t("web.work-orders.AssetDowntime.AssetDowntimePanel.3")
              : t("web.work-orders.AssetDowntime.AssetDowntimePanel.4")}
          </button>
        ) : null}
        {online && interval && mayCorrect ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setMode("correct")}
          >
            {t("web.work-orders.AssetDowntime.AssetDowntimePanel.5")}
          </button>
        ) : null}
      </div>
      {mode ? (
        <DowntimeDialog
          mode={mode}
          asset={asset}
          interval={interval ?? null}
          siteId={siteId}
          timeZone={timeZone}
          workOrderId={workOrderId}
          onClose={() => setMode(null)}
          onChanged={(saved) => {
            setMode(null);
            onChanged(saved);
          }}
        />
      ) : null}
    </div>
  );
}

function DowntimeDialog({
  mode,
  asset,
  interval,
  siteId,
  timeZone,
  workOrderId,
  onClose,
  onChanged,
}: {
  mode: Mode;
  asset: { id: string; name: string };
  interval: AssetDowntime | null;
  siteId: string;
  timeZone: string;
  workOrderId?: string;
  onClose: () => void;
  onChanged: (row: AssetDowntime) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [initialStop] = useState(() =>
    mode === "stop"
      ? new Date().toISOString()
      : (interval?.stopped_at ?? new Date().toISOString()),
  );
  const [stop, setStop] = useState(() =>
    siteDateTimeInput(initialStop, timeZone),
  );
  const [restart, setRestart] = useState(() =>
    mode === "correct" && interval?.restarted_at
      ? siteDateTimeInput(interval.restarted_at, timeZone)
      : "",
  );
  const [restartNow, setRestartNow] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = siteDateTimeInput(new Date().toISOString(), timeZone).slice(
    0,
    10,
  );
  const submit = async () => {
    const stoppedAt =
      stop === siteDateTimeInput(initialStop, timeZone)
        ? initialStop
        : siteInstantOf(stop, timeZone);
    const restartedAt =
      restartNow ?? (restart ? siteInstantOf(restart, timeZone) : null);
    const times =
      stoppedAt &&
      downtimeTimesOf({ stopped_at: stoppedAt, restarted_at: restartedAt });
    if (!times || (!restartedAt && (restart || mode === "restart"))) {
      setProblem(t("web.work-orders.AssetDowntime.DowntimeDialog.submit"));
      return;
    }
    if (mode === "correct" && moveReasonProblem(reason)) {
      setProblem(
        t("web.work-orders.AssetDowntime.DowntimeDialog.submit.2", {
          MAX_WORK_ORDER_REASON_LENGTH,
        }),
      );
      return;
    }
    setProblem(null);
    setBusy(true);
    const change = (command: DowntimeCommand) =>
      call(
        `/api/asset-downtime/${encodeURIComponent(interval?.id ?? "")}/command`,
        { method: "POST", body: command },
        read,
      );
    const answer =
      mode === "stop" && workOrderId
        ? await call(
            `/api/sites/${encodeURIComponent(siteId)}/asset-downtime`,
            {
              method: "POST",
              body: {
                id,
                asset_id: asset.id,
                work_order_id: workOrderId,
                ...times,
              },
            },
            read,
          )
        : mode === "correct" && interval
          ? await change({
              kind: "downtime_correct",
              ...times,
              from_version: interval.version,
              reason,
            })
          : restartedAt && interval
            ? await change({
                kind: "downtime_restart",
                restarted_at: restartedAt,
              })
            : null;
    if (answer?.ok) {
      onChanged(answer.value);
      return;
    }
    setBusy(false);
    setProblem(
      problems[answer?.error.error ?? ""] ??
        t("web.work-orders.AssetDowntime.DowntimeDialog.submit.3"),
    );
  };
  return (
    <Modal
      width={520}
      title={t("web.work-orders.AssetDowntime.DowntimeDialog.title", {
        name: asset.name,
      })}
      intro={`Enter the actual stop and restart in the site’s time zone (${timeZone}).`}
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void submit();
      }}
      body={
        <>
          {mode === "restart" ? (
            <FieldValue
              label={t(
                "web.work-orders.AssetDowntime.DowntimeDialog.body.label",
              )}
            >
              {siteStepTime(initialStop, timeZone)}
            </FieldValue>
          ) : (
            <Row
              label={t(
                "web.work-orders.AssetDowntime.DowntimeDialog.body.label",
              )}
            >
              {(control) => (
                <DateTimeField
                  {...control}
                  today={today}
                  value={stop}
                  onChange={(event) => setStop(event.target.value)}
                  disabled={busy}
                  required
                />
              )}
            </Row>
          )}
          <Row
            label={t(
              "web.work-orders.AssetDowntime.DowntimeDialog.body.label.2",
            )}
            help={
              !restart
                ? t("web.work-orders.AssetDowntime.DowntimeDialog.body.help")
                : null
            }
          >
            {(control) => (
              <DateTimeField
                {...control}
                today={today}
                value={restart}
                onChange={(event) => {
                  setRestart(event.target.value);
                  setRestartNow(null);
                }}
                disabled={busy}
              />
            )}
          </Row>
          <button
            type="button"
            className="wo-link"
            disabled={busy}
            onClick={() => {
              const now = new Date().toISOString();
              setRestart(siteDateTimeInput(now, timeZone));
              setRestartNow(now);
            }}
          >
            {t("web.work-orders.AssetDowntime.DowntimeDialog.body", {
              siteClock: siteClock(new Date(), timeZone),
            })}
          </button>
          {mode === "correct" ? (
            <Row
              label={t(
                "web.work-orders.AssetDowntime.DowntimeDialog.body.label.3",
              )}
            >
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  readOnly={busy}
                  required
                />
              )}
            </Row>
          ) : null}
        </>
      }
      note={
        problem ? (
          <span role="alert">{problem}</span>
        ) : !restart ? (
          <span className="asset-stopped">
            {t("web.work-orders.AssetDowntime.DowntimeDialog.note", {
              name: asset.name,
            })}
          </span>
        ) : null
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("web.work-orders.AssetDowntime.DowntimeDialog.actions")}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy
              ? t("web.work-orders.AssetDowntime.DowntimeDialog.actions.2")
              : t("web.work-orders.AssetDowntime.DowntimeDialog.actions.3")}
          </button>
        </>
      }
    />
  );
}
