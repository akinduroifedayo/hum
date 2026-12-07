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
} from "@hum/session";
import { useState } from "react";
import { createCaller, humFetch } from "../api-call.ts";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";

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
  downtime_already_stopped:
    "Another stop is already open on this asset. Open it and record the restart there.",
  downtime_already_restarted:
    "Someone else has already recorded the restart. Reopen the asset to see it.",
  downtime_changed: "This record changed. Reopen it to see the latest times.",
  downtime_not_assigned:
    "Only a technician assigned to the linked work order can record downtime.",
  role_refused: "Your role doesn’t allow this downtime change.",
  no_connection: "Reconnect before saving downtime here.",
};

export function StoppedSignal() {
  return (
    <span className="asset-stopped">
      <span aria-hidden="true">● </span>Stopped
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
          Stopped {siteStepTime(interval.stopped_at, timeZone)} · Restarted{" "}
          {interval.restarted_at
            ? siteStepTime(interval.restarted_at, timeZone)
            : "–"}
        </p>
      ) : null}
      {stopped && !mayRestart && onOpenOrder ? (
        <button
          type="button"
          className="wo-link"
          onClick={() => onOpenOrder(interval.work_order_id)}
        >
          Open linked work order
        </button>
      ) : null}
      <div className="asset-downtime-actions">
        {online && (stopped ? mayRestart : canRecordHere) ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setMode(stopped ? "restart" : "stop")}
          >
            {stopped ? "Record restart" : "Record downtime"}
          </button>
        ) : null}
        {online && interval && mayCorrect ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setMode("correct")}
          >
            Correct downtime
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
      setProblem(
        "Enter a valid stop and a later restart in the site’s time zone.",
      );
      return;
    }
    if (mode === "correct" && moveReasonProblem(reason)) {
      setProblem(
        `Enter a reason for the correction, up to ${MAX_WORK_ORDER_REASON_LENGTH} characters.`,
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
        "Hum couldn’t save the downtime. Check the times and try again.",
    );
  };
  return (
    <Modal
      width={520}
      title={`Downtime on ${asset.name}`}
      intro={`Enter the actual stop and restart in the site’s time zone (${timeZone}).`}
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void submit();
      }}
      body={
        <>
          <Row label="Stopped">
            {(control) => (
              <input
                {...control}
                className="hum-input"
                type="datetime-local"
                value={stop}
                onChange={(event) => setStop(event.target.value)}
                readOnly={mode === "restart"}
                required
              />
            )}
          </Row>
          <Row
            label="Restarted"
            help={!restart ? "Not yet. Still stopped." : null}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input"
                type="datetime-local"
                value={restart}
                onChange={(event) => {
                  setRestart(event.target.value);
                  setRestartNow(null);
                }}
              />
            )}
          </Row>
          <button
            type="button"
            className="wo-link"
            onClick={() => {
              const now = new Date().toISOString();
              setRestart(siteDateTimeInput(now, timeZone));
              setRestartNow(now);
            }}
          >
            Restarted now? Set it to {siteClock(new Date(), timeZone)}.
          </button>
          {mode === "correct" ? (
            <Row label="Reason for correction">
              {(control) => (
                <textarea
                  {...control}
                  className="hum-input"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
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
            {asset.name} shows Stopped until a restart time is saved.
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
            Cancel
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy}
          >
            {busy ? "Saving…" : "Save downtime"}
          </button>
        </>
      }
    />
  );
}
