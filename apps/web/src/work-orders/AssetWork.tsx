import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type AssetWorkView,
  isLocked,
  type WorkOrder,
  workOrderLists,
  workTypeLabels,
} from "@hum/session";
import { useEffect, useState } from "react";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf } from "../work-orders-model.ts";
import { AssetDowntimePanel, StoppedSignal } from "./AssetDowntime.tsx";
import { StatusPill } from "./WorkOrderStatusPill.tsx";

export function AssetWork({
  api,
  asset,
  timeZone,
  mayCorrect,
  online,
  onDowntimeChanged,
  onOpen,
}: {
  api: WorkOrdersApi;
  asset: AssetRow;
  timeZone: string;
  mayCorrect: boolean;
  online: boolean;
  onDowntimeChanged: () => void;
  onOpen: (id: string) => void;
}) {
  const { id: assetId, version } = asset;
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "loaded"; view: AssetWorkView }
    | { kind: "failed" }
  >({ kind: "loading" });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    void tries;
    void version;
    let live = true;
    void api.forAsset(assetId).then((result) => {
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
  const work = lists && { open: lists.open, history: lists.closed };
  const children = view && view.child_assets > 0 ? view.child_assets : 0;
  const stopped = asset.downtime?.restarted_at === null;
  const recordableIds = view?.downtime_work_order_ids ?? [];
  const options =
    work?.open.filter((order) => recordableIds.includes(order.id)) ?? [];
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
          <h2 className="hum-type-title-section">
            {stopped
              ? t("web.work-orders.AssetWork.AssetWork")
              : t("web.work-orders.AssetWork.AssetWork.2")}
          </h2>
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
                  {codeOf(order)} · {order.title}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="asset-section wo-asset-work">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">
            {words.openWork} {work ? work.open.length : ""}
          </h2>
          {children ? <p>{words.includesChildren(children)}</p> : null}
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
          <ul className="wo-asset-rows">
            {work.open.map((w) => (
              <WorkRow
                key={w.id}
                order={w}
                onOpen={onOpen}
                stopped={stopped && w.asset_id === asset.id}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="asset-section wo-asset-work">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">
            {words.workHistory} {work ? work.history.length : ""}
          </h2>
          {children ? <p>{words.includesChildren(children)}</p> : null}
        </div>
        {work === null ? null : work.history.length === 0 ? (
          <p className="asset-empty">{words.noWorkHistory}</p>
        ) : (
          <ul className="wo-asset-rows">
            {work.history.map((w) => (
              <WorkRow
                key={w.id}
                order={w}
                reason={view?.cancel_reasons[w.id]}
                onOpen={onOpen}
              />
            ))}
          </ul>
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
}: {
  order: WorkOrder;
  reason?: string;
  onOpen: (id: string) => void;
  stopped?: boolean;
}) {
  const cancelled = order.status === "cancelled";
  return (
    <li className={cancelled ? "is-muted" : undefined}>
      <button
        type="button"
        className="wo-asset-row"
        aria-label={words.openWorkOrder(codeOf(order))}
        onClick={() => onOpen(order.id)}
      >
        <span className="wo-code">
          {order.status === "closed" || cancelled ? (
            <Icon id="lock" size={12} />
          ) : null}
          {codeOf(order)}
        </span>
        <span className="wo-asset-row-text">
          <span className="wo-row-title">{order.title}</span>
          {stopped ? <StoppedSignal /> : null}
          <span className="wo-row-meta">
            {workTypeLabels[order.work_type]}
            {cancelled && reason ? ` · ${words.quoted(reason)}` : ""}
          </span>
        </span>
        {isLocked(order.status) ? null : (
          <span className="wo-row-priority">
            {words.priority(order.priority)}
          </span>
        )}
        <StatusPill status={order.status} />
      </button>
    </li>
  );
}
