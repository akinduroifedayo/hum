import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type AssetWorkView,
  assetWorkScope,
  creditedWords,
  dayLabel,
  estimateText,
  hasUnmetChecks,
  isLocked,
  readinessLine,
  sitePhotoTime,
  type WorkOrder,
  workOrderLists,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import { Toggle } from "@ui-sdk/react/toggle";
import { useEffect, useRef, useState } from "react";
import { placeLink, placeOfLink, STOPS } from "../activity-return-dom.ts";
import { closedText } from "../imported-work-model.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { approvalMark } from "../work-order-approval-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf } from "../work-orders-model.ts";
import { AssetDowntimePanel, StoppedSignal } from "./AssetDowntime.tsx";
import { OrderStatePill } from "./OrderApproval.tsx";
import { pendingSummary, UnmetChecks } from "./QueueControls.tsx";

export interface AssetWorkOrigin {
  assetId: string;
  orderId: string;
  direct: boolean;
  offset: number;
}

export function AssetWork({
  initialDirect = false,
  api,
  assets,
  origin,
  onOpenRow,
  asset,
  timeZone,
  mayCorrect,
  online,
  onDowntimeChanged,
  onOpen,
}: {
  api: WorkOrdersApi;
  initialDirect?: boolean;
  assets: readonly AssetRow[];
  origin: AssetWorkOrigin | null;
  onOpenRow: (from: AssetWorkOrigin) => void;
  asset: AssetRow;
  timeZone: string;
  mayCorrect: boolean;
  online: boolean;
  onDowntimeChanged: () => void;
  onOpen: (id: string) => void;
}) {
  const { id: assetId, version } = asset;
  const [direct, setDirect] = useState(origin?.direct ?? initialDirect);
  const initial = useRef(origin);
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; view: AssetWorkView }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const asked = useRef("");
  useEffect(() => {
    void version;
    const ask = `${assetId} ${tries}`;
    // A new version is another reader's change, so no person asked.
    const automatic = asked.current === ask;
    let live = true;
    void api.forAsset(assetId, automatic).then((result) => {
      if (live && result.ok) asked.current = ask;
      if (live)
        setState(
          result.ok
            ? { kind: "loaded", view: result.value }
            : { kind: "failed" },
        );
    });
    return () => {
      live = false;
    };
  }, [api, assetId, version, tries]);

  useEffect(() => {
    if (!initial.current) return;
    if (state.kind !== "loaded") {
      const cancel = () => {
        initial.current = null;
      };
      for (const event of STOPS)
        window.addEventListener(event, cancel, {
          capture: true,
          passive: true,
        });
      return () => {
        for (const event of STOPS)
          window.removeEventListener(event, cancel, true);
      };
    }
    const { orderId, offset } = initial.current;
    initial.current = null;
    const target = document.getElementById(`asset-work-${orderId}`);
    if (
      !(target instanceof HTMLButtonElement) ||
      (document.activeElement !== document.body &&
        !document.activeElement?.matches("h1"))
    )
      return;
    placeLink(target, offset);
  }, [state]);

  if (state.kind === "failed")
    return (
      <SectionLoadFailed
        title={words.workLoadFailedTitle}
        body={statesCopy.serverBody}
        offlineBody={t("web.work-orders.AssetWork.offlineBody")}
        offline={!online}
        onRetry={() => setTries((n) => n + 1)}
      />
    );
  const view = state.kind === "loaded" ? state.view : null;
  const lists = view ? workOrderLists(view.work_orders) : null;
  const children = view?.child_assets ?? 0;
  const onlyHere = direct && children > 0;
  const work =
    lists &&
    assetWorkScope(
      { open: lists.open, history: lists.closed },
      onlyHere ? assetId : null,
    );
  const childAssets = new Map(assets.map((row) => [row.id, row]));
  const rowFor = (order: WorkOrder) => {
    const child =
      order.asset_id && order.asset_id !== assetId
        ? childAssets.get(order.asset_id)
        : undefined;
    return (
      <WorkRow
        key={order.id}
        order={order}
        reason={view?.cancel_reasons[order.id]}
        timeZone={timeZone}
        child={
          child ? [child.code, child.name].filter(Boolean).join(" · ") : null
        }
        stopped={
          !isLocked(order.status) && stopped && order.asset_id === assetId
        }
        onOpen={(link) =>
          onOpenRow({
            orderId: order.id,
            assetId,
            direct: onlyHere,
            offset: placeOfLink(link).offset,
          })
        }
      />
    );
  };
  const stopped = asset.downtime?.restarted_at === null;
  const recordableIds = view?.downtime_work_order_ids ?? [];
  const options =
    lists?.open.filter((order) => recordableIds.includes(order.id)) ?? [];
  const workOrderId = stopped
    ? asset.downtime?.work_order_id
    : options.length === 1
      ? options[0]?.id
      : undefined;
  const mayRecord =
    asset.state !== "retired" &&
    !!workOrderId &&
    recordableIds.includes(workOrderId);
  return (
    <>
      {asset.downtime || mayRecord || options.length > 1 ? (
        <section className="asset-section">
          <div className="asset-section-title">
            <h2 className="hum-type-title-section">
              {stopped
                ? t("web.work-orders.AssetWork.AssetWork")
                : t("web.work-orders.AssetWork.AssetWork.2")}
            </h2>
          </div>
          <AssetDowntimePanel
            asset={asset}
            interval={asset.downtime}
            siteId={asset.site_id}
            timeZone={timeZone}
            workOrderId={workOrderId}
            mayRecord={mayRecord}
            mayCorrect={asset.state !== "retired" && mayCorrect}
            online={online}
            onChanged={onDowntimeChanged}
            onOpenOrder={onOpen}
          />
          {!stopped &&
          asset.state !== "retired" &&
          online &&
          options.length > 1 ? (
            <div className="asset-downtime-actions">
              <p>{t("web.work-orders.AssetWork.AssetWork.3")}</p>
              {options.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  className="wo-link"
                  onClick={() => onOpen(order.id)}
                >
                  {codeOf(order)} · {order.title}{" "}
                  <WordsBy by={order.title_by} />
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="asset-section wo-asset-work">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">
            {words.openWork}{" "}
            {work ? <span className="at-count">{work.open.length}</span> : null}
          </h2>
          {children ? (
            <Toggle
              className="wo-toggle"
              pressed={onlyHere}
              onPressedChange={setDirect}
            >
              {onlyHere ? <Icon id="check" size={14} /> : null}
              {t("web.work-orders.AssetWork.only")}
            </Toggle>
          ) : null}
          {children && !onlyHere ? (
            <p>{words.includesChildren(children)}</p>
          ) : null}
        </div>
        {work === null ? (
          <span
            className="hum-skeleton wo-skel-row"
            role="status"
            aria-busy="true"
          />
        ) : work.open.length === 0 ? (
          <p className="asset-empty">{words.noOpenWork}</p>
        ) : (
          <ul className="wo-asset-rows">{work.open.map(rowFor)}</ul>
        )}
      </section>
      <section className="asset-section wo-asset-work">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">
            {words.workHistory}{" "}
            {work ? (
              <span className="at-count">{work.history.length}</span>
            ) : null}
          </h2>
          {children && !onlyHere ? (
            <p>{words.includesChildren(children)}</p>
          ) : null}
        </div>
        {work === null ? (
          <span className="hum-skeleton wo-skel-row" aria-hidden="true" />
        ) : work.history.length === 0 ? (
          <p className="asset-empty">{words.noWorkHistory}</p>
        ) : (
          <ul className="wo-asset-rows">{work.history.map(rowFor)}</ul>
        )}
      </section>
    </>
  );
}

function WorkRow({
  order,
  reason,
  onOpen,
  stopped,
  child,
  timeZone,
}: {
  order: WorkOrder;
  child: string | null;
  timeZone: string;
  reason?: string;
  onOpen: (link: HTMLButtonElement) => void;
  stopped?: boolean;
}) {
  const cancelled = order.status === "cancelled";
  const timing = isLocked(order.status)
    ? closedText(order, timeZone)
    : order.scheduled_day
      ? dayLabel(order.scheduled_day)
      : order.finish_by
        ? words.finishBy(sitePhotoTime(order.finish_by, timeZone))
        : null;
  const duration =
    !isLocked(order.status) && order.estimated_hours
      ? estimateText(order.estimated_hours)
      : null;
  const meta = [
    child,
    order.imported ? t("web.imported.mark") : null,
    workTypeLabels[order.work_type],
    cancelled && reason ? words.quoted(reason) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={cancelled ? "is-muted" : undefined}>
      <button
        type="button"
        className="wo-asset-row"
        id={`asset-work-${order.id}`}
        aria-label={[
          words.openWorkOrder(codeOf(order)),
          isLocked(order.status) ? null : words.priority(order.priority),
          workOrderStatusLabels[order.status],
          approvalMark(order)?.spoken,
          creditedWords(order.title, order.title_by),
          stopped ? t("web.work-orders.AssetDowntime.StoppedSignal") : null,
          meta,
          hasUnmetChecks(order) ? pendingSummary(order) : null,
          timing,
          duration,
        ]
          .filter(Boolean)
          .join(" ")}
        aria-description={
          hasUnmetChecks(order) ? readinessLine(order.readiness) : undefined
        }
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span className="wo-row-head">
          <span className="wo-row-title">{order.title}</span>{" "}
          <WordsBy by={order.title_by} /> {stopped ? <StoppedSignal /> : null}
        </span>{" "}
        <OrderStatePill className="pill-start wo-asset-status" order={order} />{" "}
        <span className="wo-code">
          {order.status === "closed" || cancelled ? (
            <Icon id="lock" size={12} />
          ) : null}
          {codeOf(order)}
        </span>{" "}
        <span className="wo-row-facts">
          {isLocked(order.status) ? null : (
            <span className="wo-row-priority" data-level={order.priority}>
              {words.priority(order.priority)}
            </span>
          )}{" "}
          <span className="wo-row-meta">{meta}</span>{" "}
          <UnmetChecks order={order} compact />
        </span>{" "}
        <span className="wo-asset-time">
          {timing} {duration && <span>{duration}</span>}
        </span>
      </button>
    </li>
  );
}
