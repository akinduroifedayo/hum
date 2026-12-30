import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type AssetStop,
  assetStopOf,
  creditedWords,
  plannedLabel,
  siteDayTime,
  stopLasted,
  stopSpan,
  stopStart,
  type WorkOrder,
} from "@hum/session";
import { useEffect, useState } from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
import { stopRights } from "../stop-form.ts";
import { codeOf } from "../work-orders-model.ts";
import {
  callDowntime,
  DowntimeDialog,
  type StopMode,
  StoppedSignal,
} from "./AssetDowntime.tsx";

function readStops(body: unknown): AssetStop[] {
  const rows =
    typeof body === "object" && body !== null && "stops" in body
      ? body.stops
      : null;
  if (!Array.isArray(rows)) throw new Error("Stops answer has no list");
  return rows.flatMap((row) => assetStopOf(row) ?? []);
}

type Stops = AssetStop[] | "loading" | "failed";

/** Every stop of one machine, read again when `changed` does. */
function useStops(assetId: string, changed: string) {
  const [stops, setStops] = useState<Stops>("loading");
  const [tries, setTries] = useState(0);
  // `changed` and `tries` ask again.
  useEffect(() => {
    let live = true;
    void callDowntime(
      `/api/assets/${encodeURIComponent(assetId)}/downtime`,
      { method: "GET" },
      readStops,
    ).then((answer) => {
      if (live)
        setStops((was) =>
          answer.ok ? answer.value : Array.isArray(was) ? was : "failed",
        );
    });
    return () => {
      live = false;
    };
  }, [assetId, changed, tries]);
  return { stops, reload: () => setTries((n) => n + 1) };
}

type Open =
  | { kind: "stop"; id: string }
  /** The stop as it was when the form opened, so a later one can't be changed unseen. */
  | { kind: "form"; mode: StopMode; stop: AssetStop | null };

const orderName = (order: { code: string | null; title: string }) =>
  `${codeOf(order)} · ${order.title}`;

/** Rows before `Show all`, so a long history leaves the open work in reach. */
const ROWS_FIRST = 5;

/**
 * A machine's stops, on or off a work order (#1734). A work order this person
 * can't open leaves its cell empty: the page says nothing about it.
 */
export function AssetStops({
  asset,
  timeZone,
  recordable,
  linkable,
  mayRecordHere,
  mayCorrect,
  online,
  onChanged,
  onOpenOrder,
}: {
  asset: AssetRow;
  timeZone: string;
  /** Unfinished work here this person is assigned, which they record stops on. */
  recordable: readonly WorkOrder[];
  /** The work orders they may add a stop to. */
  linkable: readonly WorkOrder[];
  /** The permission to record one with no work order. */
  mayRecordHere: boolean;
  mayCorrect: boolean;
  online: boolean;
  onChanged: () => void;
  onOpenOrder: (id: string) => void;
}) {
  const latest = asset.latest_stop;
  const { stops, reload } = useStops(
    asset.id,
    `${asset.version} ${latest?.id} ${latest?.version}`,
  );
  const [open, setOpen] = useState<Open | null>(null);
  const [all, setAll] = useState(false);
  const rows = Array.isArray(stops) ? stops : [];
  const listed = all ? rows : rows.slice(0, ROWS_FIRST);
  const [only] = recordable;
  const may = stopRights({
    state: asset.state,
    stops: rows,
    recordable,
    mayRecordHere,
  });
  const { running, several } = may;
  const live = may.active && online;
  const form = open?.kind === "form" ? open : null;
  // What is typed stays until the person saves or cancels, whatever they may
  // still do here: Hum checks that again when they save.
  if (!form) {
    if (stops === "loading" && !latest && !may.record) return null;
    if (Array.isArray(stops) && rows.length === 0 && !may.record && !several)
      return null;
  }
  const shown =
    open?.kind === "stop"
      ? (rows.find(({ id }) => id === open.id) ?? null)
      : null;
  return (
    <section className="asset-section">
      <div className="asset-section-title">
        <h2 className="hum-type-title-section">{t("web.stops.title")}</h2>
        {running ? <StoppedSignal /> : null}
        {online && running && may.restart(running) ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() =>
              setOpen({ kind: "form", mode: "restart", stop: running })
            }
          >
            {t("web.work-orders.AssetDowntime.AssetDowntimePanel.3")}
          </button>
        ) : online && may.record ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setOpen({ kind: "form", mode: "stop", stop: null })}
          >
            {t("web.work-orders.AssetDowntime.AssetDowntimePanel.4")}
          </button>
        ) : null}
      </div>
      {stops === "loading" ? (
        <SkeletonLines label={t("web.stops.loading")} />
      ) : stops === "failed" ? (
        <div role="alert">
          <p>{t("web.stops.failed")}</p>
          <TryAgain onClick={reload} />
        </div>
      ) : rows.length > 0 ? (
        <table className="pm-history-table stops-table">
          <thead>
            <tr>
              <th scope="col">{t("web.stops.stopped")}</th>
              <th scope="col">{t("web.stops.planned")}</th>
              <th scope="col">{t("web.stops.workOrder")}</th>
              <th scope="col">{t("web.stops.lasted")}</th>
            </tr>
          </thead>
          <tbody>
            {listed.map((stop) => (
              <tr key={stop.id}>
                <td>
                  <button
                    type="button"
                    className="wo-link"
                    aria-label={t("web.stops.openStop", {
                      start: stopStart(stop, timeZone),
                    })}
                    onClick={() => setOpen({ kind: "stop", id: stop.id })}
                  >
                    {stopStart(stop, timeZone)}
                  </button>
                </td>
                <td data-label={t("web.stops.planned")}>
                  {plannedLabel(stop.planned)}
                </td>
                <td>
                  {stop.work_order ? (
                    <OrderLink order={stop.work_order} onOpen={onOpenOrder} />
                  ) : null}
                </td>
                <td>{stopLasted(stop, Date.now())}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="asset-empty">{t("web.stops.none")}</p>
      )}
      {rows.length > listed.length ? (
        <button
          type="button"
          className="route-show-all stops-show-all"
          onClick={() => setAll(true)}
        >
          {t("web.stops.showAll", { count: rows.length })}
        </button>
      ) : null}
      {several ? (
        <div className="asset-downtime-actions">
          <p>{t("web.work-orders.AssetWork.AssetWork.3")}</p>
          {recordable.map((order) => (
            <OrderLink key={order.id} order={order} onOpen={onOpenOrder} />
          ))}
        </div>
      ) : null}
      {shown ? (
        <StopDialog
          name={asset.name}
          stop={shown}
          timeZone={timeZone}
          onOpenOrder={onOpenOrder}
          onClose={() => setOpen(null)}
          actions={[
            ...(live && may.restart(shown) ? (["restart"] as const) : []),
            ...(live && !shown.work_order_id && linkable.length > 0
              ? (["link"] as const)
              : []),
            ...(live && mayCorrect ? (["correct"] as const) : []),
            ...(live && mayCorrect && shown.work_order
              ? (["unlink"] as const)
              : []),
          ]}
          onAction={(mode) => setOpen({ kind: "form", mode, stop: shown })}
        />
      ) : null}
      {form ? (
        <DowntimeDialog
          mode={form.mode}
          asset={asset}
          interval={form.stop}
          siteId={asset.site_id}
          timeZone={timeZone}
          workOrderId={mayRecordHere ? undefined : only?.id}
          orders={linkable.map((order) => ({
            id: order.id,
            label: `${codeOf(order)} · ${creditedWords(order.title, order.title_by)}`,
          }))}
          online={online}
          onClose={() => {
            setOpen(null);
            // A save whose answer was lost may have landed.
            reload();
          }}
          onChanged={() => {
            setOpen(null);
            reload();
            onChanged();
          }}
        />
      ) : null}
    </section>
  );
}

function OrderLink({
  order,
  onOpen,
}: {
  order: { id: string; code: string | null; title: string };
  onOpen: (id: string) => void;
}) {
  return (
    <button type="button" className="wo-link" onClick={() => onOpen(order.id)}>
      {orderName(order)}
    </button>
  );
}

const actionWords = {
  restart: t("web.work-orders.AssetDowntime.AssetDowntimePanel.3"),
  link: t("web.stops.link"),
  correct: t("web.work-orders.AssetDowntime.AssetDowntimePanel.5"),
  unlink: t("web.stops.unlink"),
};
type StopAction = keyof typeof actionWords;

/** One stop: how long, when, and who recorded it. */
function StopDialog({
  name,
  stop,
  timeZone,
  actions = [],
  onAction,
  onOpenOrder,
  onClose,
}: {
  name: string;
  stop: AssetStop;
  timeZone: string;
  actions?: readonly StopAction[];
  onAction?: (action: StopAction) => void;
  onOpenOrder?: ((id: string) => void) | undefined;
  onClose: () => void;
}) {
  const facts: [string, React.ReactNode][] = [
    [t("web.stops.lasted"), stopLasted(stop, Date.now())],
    [t("web.stops.planned"), plannedLabel(stop.planned)],
    [t("web.stops.recordedBy"), stop.recorded_by ?? "–"],
    [t("web.stops.reachedHum"), siteDayTime(stop.reached_at, timeZone)],
  ];
  if (stop.work_order)
    facts.push([
      t("web.stops.workOrder"),
      onOpenOrder ? (
        <OrderLink key="order" order={stop.work_order} onOpen={onOpenOrder} />
      ) : (
        orderName(stop.work_order)
      ),
    ]);
  return (
    <Modal
      width={520}
      title={t("web.work-orders.AssetDowntime.DowntimeDialog.title", { name })}
      intro={stopSpan(stop, timeZone)}
      busy={false}
      onClose={onClose}
      onSubmit={(event) => event.preventDefault()}
      bodyDescribes
      body={
        <dl className="asset-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      }
      note={null}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {t("web.stops.close")}
          </button>
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => onAction?.(action)}
            >
              {actionWords[action]}
            </button>
          ))}
        </>
      }
    />
  );
}

/** A stop behind a report's figure, which has no work order to open instead. */
export function ReportedStop({
  assetId,
  stopId,
  name,
  timeZone,
  onOpenOrder,
  onClose,
}: {
  assetId: string;
  stopId: string;
  name: string;
  timeZone: string;
  onOpenOrder?: ((id: string) => void) | undefined;
  onClose: () => void;
}) {
  const { stops, reload } = useStops(assetId, stopId);
  const stop = Array.isArray(stops) && stops.find(({ id }) => id === stopId);
  if (stop)
    return (
      <StopDialog
        name={name}
        stop={stop}
        timeZone={timeZone}
        onOpenOrder={onOpenOrder}
        onClose={onClose}
      />
    );
  return (
    <Modal
      width={520}
      title={t("web.work-orders.AssetDowntime.DowntimeDialog.title", { name })}
      intro=""
      busy={false}
      onClose={onClose}
      onSubmit={(event) => event.preventDefault()}
      body={
        stops === "loading" ? (
          <SkeletonLines label={t("web.stops.loading")} />
        ) : (
          <p role="alert">{t("web.stops.failed")}</p>
        )
      }
      note={null}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {t("web.stops.close")}
          </button>
          {stops === "loading" ? null : <TryAgain onClick={reload} />}
        </>
      }
    />
  );
}
