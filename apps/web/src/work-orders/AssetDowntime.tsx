import { t } from "@hum/i18n/web";
import {
  type AssetDowntime,
  assetDowntimeOf,
  type DowntimeCommand,
  type DowntimeTimes,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  openStopDraft,
  type Planned,
  plannedChoices,
  plannedLabel,
  readStopDraft,
  restartedAt,
  type StopDraft,
  siteClock,
  siteToday,
  spokenText,
  stopLine,
  stopStart,
} from "@hum/session";
import { useId, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { DateTimeField } from "@/time-field.tsx";
import { createCaller, humFetch } from "../api-call.ts";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { FieldValue } from "../shell/FieldValue.tsx";
import { Icon } from "../shell/Icon.tsx";
import { type OrderChoice, offeredOrders } from "../stop-form.ts";

export const callDowntime = createCaller(humFetch, (body) =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string"
    ? { error: body.error }
    : null,
);

function readStop(body: unknown): AssetDowntime {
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
  // The first save landed, its answer was lost, and the draft changed since.
  downtime_id_taken: t(
    "web.work-orders.AssetDowntime.problems.downtime_changed",
  ),
  downtime_not_assigned: t(
    "web.work-orders.AssetDowntime.problems.downtime_not_assigned",
  ),
  downtime_already_linked: t("web.stops.problem.linked"),
  downtime_restart_before_stop: t("web.stops.problem.beforeStop"),
  downtime_asset_retired: t("web.stops.problem.retired"),
  not_found: t("web.stops.problem.notFound"),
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

export type StopMode = "stop" | "restart" | "correct" | "link" | "unlink";

/** A stop in one line, its dash said in words. */
function StopLine({
  stop,
  timeZone,
}: {
  stop: AssetDowntime;
  timeZone: string;
}) {
  const line = stopLine(stop, timeZone);
  return (
    <p className="hum-type-mono-meta">
      <span aria-hidden="true">{line.shown}</span>
      <span className="sr-only">{spokenText(line.spoken)}</span>
    </p>
  );
}

/** A machine's current or last stop on a work order's page. */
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
  const [mode, setMode] = useState<StopMode | null>(null);
  const stopped = interval?.restarted_at === null;
  const canRecordHere = mayRecord && !!workOrderId;
  const elsewhere = interval?.work_order_id ?? null;
  // A stop with no work order here can be ended from any work on the machine.
  const mayRestart =
    canRecordHere && (elsewhere === null || elsewhere === workOrderId);
  if (!interval && !canRecordHere) return null;
  return (
    <div className="asset-downtime">
      {stopped ? <StoppedSignal /> : null}
      {interval ? <StopLine stop={interval} timeZone={timeZone} /> : null}
      {stopped && !mayRestart && elsewhere && onOpenOrder ? (
        <button
          type="button"
          className="wo-link"
          onClick={() => onOpenOrder(elsewhere)}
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
          online={online}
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

const joined = (day: string, time: string) =>
  day && time ? `${day}T${time}` : "";

/** One stop recorded, ended, corrected, or put on or taken off a work order (#1734). */
export function DowntimeDialog({
  mode,
  asset,
  interval: opened,
  siteId,
  timeZone,
  workOrderId: openedOn,
  orders = [],
  online,
  onClose,
  onChanged,
}: {
  mode: StopMode;
  asset: { id: string; name: string };
  interval: AssetDowntime | null;
  siteId: string;
  timeZone: string;
  /** The work order it is recorded on, from that work order's own page. */
  workOrderId?: string | undefined;
  /** Else the ones this person may add it to: none shows no field. */
  orders?: readonly OrderChoice[];
  online: boolean;
  onClose: () => void;
  onChanged: (row: AssetDowntime) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  // Both as they were when the form opened: a stop somebody changed since, or
  // rights that did, must not turn this draft into another one.
  const [interval] = useState(opened);
  const [workOrderId] = useState(openedOn);
  const [exact, setExact] = useState<DowntimeTimes>(() =>
    interval && mode !== "stop"
      ? interval
      : { stopped_at: new Date().toISOString(), restarted_at: null },
  );
  const [draft, setDraft] = useState(() => openStopDraft(exact, timeZone));
  const [chosen, setChosen] = useState<OrderChoice | null>(null);
  const order = chosen?.id ?? "";
  const offered = offeredOrders(orders, chosen);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  /** They pressed Save with no connection. */
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const plannedId = useId();
  const today = siteToday(new Date(), timeZone);
  const reasoned = mode === "correct" || mode === "unlink";
  const facts = mode === "stop" || mode === "correct";
  const timed = facts || mode === "restart";
  const set = (next: Partial<StopDraft>) =>
    setDraft((was) => ({ ...was, ...next }));
  const command = (read: ReturnType<typeof readStopDraft>) => {
    const from_version = interval?.version ?? 0;
    const at = read?.restarted_at;
    const sent: Record<StopMode, DowntimeCommand | null> = {
      stop: null,
      restart: at ? { kind: "downtime_restart", restarted_at: at } : null,
      correct: read && {
        kind: "downtime_correct",
        ...read,
        from_version,
        reason,
      },
      link: { kind: "downtime_link", work_order_id: order },
      unlink: { kind: "downtime_unlink", from_version, reason },
    };
    return sent[mode];
  };
  const submit = async () => {
    setHeld(!online);
    if (!online) {
      setProblem(null);
      return;
    }
    const read = readStopDraft(draft, timeZone, exact);
    if (timed && (!read || (mode === "restart" && !read.restarted_at))) {
      setProblem(t("web.work-orders.AssetDowntime.DowntimeDialog.submit"));
      return;
    }
    if (reasoned && moveReasonProblem(reason)) {
      setProblem(
        t("web.work-orders.AssetDowntime.DowntimeDialog.submit.2", {
          MAX_WORK_ORDER_REASON_LENGTH,
        }),
      );
      return;
    }
    if (mode === "link" && !order) {
      setProblem(t("web.stops.pickOrder"));
      return;
    }
    setProblem(null);
    setBusy(true);
    const change = command(read);
    const answer =
      mode === "stop"
        ? await callDowntime(
            `/api/sites/${encodeURIComponent(siteId)}/asset-downtime`,
            {
              method: "POST",
              body: {
                id,
                asset_id: asset.id,
                work_order_id: workOrderId ?? (order || null),
                ...read,
              },
            },
            readStop,
          )
        : interval && change
          ? await callDowntime(
              `/api/asset-downtime/${encodeURIComponent(interval.id)}/command`,
              { method: "POST", body: change },
              readStop,
            )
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
  const said = held && !online ? problems.no_connection : problem;
  const orderField = (label: string, none: string) => (
    <Row label={label}>
      {(control) => (
        <Select
          {...control}
          disabled={busy}
          value={order}
          onChange={(event) =>
            setChosen(
              offered.find((each) => each.id === event.target.value) ?? null,
            )
          }
        >
          <option value="">{none}</option>
          {offered.map((each) => (
            <option key={each.id} value={each.id}>
              {each.label}
            </option>
          ))}
        </Select>
      )}
    </Row>
  );
  return (
    <Modal
      width={520}
      title={
        mode === "link"
          ? t("web.stops.linkTitle", { name: asset.name })
          : mode === "unlink"
            ? t("web.stops.unlinkTitle", { name: asset.name })
            : t("web.work-orders.AssetDowntime.DowntimeDialog.title", {
                name: asset.name,
              })
      }
      intro={
        mode === "link"
          ? t("web.stops.linkIntro")
          : mode === "unlink"
            ? t("web.stops.unlinkIntro")
            : t("web.stops.intro", { timeZone })
      }
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void submit();
      }}
      body={
        <>
          {mode === "restart" && interval ? (
            <FieldValue
              label={t(
                "web.work-orders.AssetDowntime.DowntimeDialog.body.label",
              )}
            >
              {stopStart(interval, timeZone)}
            </FieldValue>
          ) : facts ? (
            <>
              <Row
                label={t(
                  "web.work-orders.AssetDowntime.DowntimeDialog.body.label",
                )}
              >
                {(control) => (
                  <DateTimeField
                    {...control}
                    today={today}
                    value={joined(draft.stopDay, draft.stopTime)}
                    onChange={(event) => {
                      const [stopDay = "", stopTime = ""] =
                        event.target.value.split("T");
                      set({ stopDay, stopTime });
                    }}
                    disabled={busy}
                    required
                  />
                )}
              </Row>
              <Checkbox
                isSelected={draft.uncertain}
                isDisabled={busy}
                onChange={(uncertain) => set({ uncertain })}
              >
                {t("web.stops.uncertain")}
              </Checkbox>
            </>
          ) : null}
          {timed ? (
            <>
              <Row
                label={t(
                  "web.work-orders.AssetDowntime.DowntimeDialog.body.label.2",
                )}
                help={
                  !draft.restartTime
                    ? t(
                        "web.work-orders.AssetDowntime.DowntimeDialog.body.help",
                      )
                    : null
                }
              >
                {(control) => (
                  <DateTimeField
                    {...control}
                    today={today}
                    value={joined(draft.restartDay, draft.restartTime)}
                    onChange={(event) => {
                      const [restartDay = "", restartTime = ""] =
                        event.target.value.split("T");
                      set({ restartDay, restartTime });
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
                  setExact({ ...exact, restarted_at: now });
                  setDraft((was) => restartedAt(was, now, timeZone));
                }}
              >
                {t("web.work-orders.AssetDowntime.DowntimeDialog.body", {
                  siteClock: siteClock(new Date(), timeZone),
                })}
              </button>
            </>
          ) : null}
          {facts ? (
            <div className="at-row-field">
              <span className="hum-label" id={plannedId}>
                {t("web.stops.wasPlanned")}
              </span>
              <SegmentedControl
                isField
                aria-labelledby={plannedId}
                isDisabled={busy}
                selectedKeys={[draft.planned]}
                onSelectionChange={(keys) => {
                  const [planned] = keys;
                  if (planned) set({ planned: planned as Planned });
                }}
              >
                {plannedChoices.map((choice) => (
                  <SegmentedControlItem key={choice} id={choice}>
                    {plannedLabel(choice)}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          ) : null}
          {mode === "stop" && !workOrderId && offered.length > 0
            ? orderField(t("web.stops.workOrder"), t("web.stops.noWorkOrder"))
            : null}
          {mode === "link"
            ? orderField(t("web.stops.workOrder"), t("web.stops.choose"))
            : null}
          {reasoned ? (
            <Row
              label={
                mode === "correct"
                  ? t(
                      "web.work-orders.AssetDowntime.DowntimeDialog.body.label.3",
                    )
                  : t("web.stops.unlinkReason")
              }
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
        said ? (
          <span role="alert">{said}</span>
        ) : timed && !draft.restartTime ? (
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
              : mode === "link"
                ? t("web.stops.link")
                : mode === "unlink"
                  ? t("web.stops.unlink")
                  : t("web.work-orders.AssetDowntime.DowntimeDialog.actions.3")}
          </button>
        </>
      }
    />
  );
}
