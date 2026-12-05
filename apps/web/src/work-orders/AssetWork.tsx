import {
  type AssetWorkView,
  type WorkOrder,
  workOrderLists,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import { useEffect, useState } from "react";
import { Icon } from "../shell/Icon.tsx";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import { codeOf, statusTone } from "../work-orders-model.ts";

/**
 * An asset page's `Open work N` and `Work history N` (Scope row "Assets",
 * DESIGN `144-14`): the work on the asset and its child assets, Closed and
 * Cancelled ones with a lock, a Cancelled one muted with its reason.
 */
export function AssetWork({
  api,
  assetId,
  version,
  onOpen,
}: {
  api: WorkOrdersApi;
  assetId: string;
  /** The asset's version: a change to it asks again. */
  version: number;
  onOpen: (id: string) => void;
}) {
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
      <div className="loc-failed" role="alert">
        <p>{words.workLoadFailed}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setTries((n) => n + 1)}
        >
          {words.tryAgain}
        </button>
      </div>
    );
  const view = state.kind === "loaded" ? state.view : null;
  const lists = view ? workOrderLists(view.work_orders) : null;
  const work = lists && { open: lists.open, history: lists.closed };
  const children = view && view.child_assets > 0 ? view.child_assets : 0;
  return (
    <>
      <section className="asset-section wo-asset-work">
        <div className="asset-section-title">
          <h2 className="hum-type-title-section">
            {words.openWork} {work ? work.open.length : ""}
          </h2>
          {children ? <p>{words.includesChildren(children)}</p> : null}
        </div>
        {work === null ? (
          <span
            className="skeleton wo-skel-row"
            role="status"
            aria-busy="true"
          />
        ) : work.open.length === 0 ? (
          <p className="asset-empty">{words.noOpenWork}</p>
        ) : (
          <ul className="wo-asset-rows">
            {work.open.map((w) => (
              <WorkRow key={w.id} order={w} onOpen={onOpen} />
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
}: {
  order: WorkOrder;
  reason?: string;
  onOpen: (id: string) => void;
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
          <span className="wo-row-meta">
            {workTypeLabels[order.work_type]}
            {cancelled && reason ? ` · ${words.quoted(reason)}` : ""}
          </span>
        </span>
        <span className={`wo-pill is-${statusTone(order.status)}`}>
          {workOrderStatusLabels[order.status]}
        </span>
      </button>
    </li>
  );
}
