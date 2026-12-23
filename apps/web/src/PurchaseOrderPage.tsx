import { t } from "@hum/i18n/web";
import {
  type CommentViewer,
  directPurchaseCopy,
  type PurchaseOrderRecord,
  parsePurchaseOrder,
  purchaseDestinationLabel,
  purchaseOrderPath,
  purchaseServiceDatePath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import {
  CommentComposer,
  CommentRow,
  CommentThreadState,
  useCommentControls,
  useCommentThread,
} from "./comments/Thread.tsx";
import { PurchaseBadge } from "./PurchaseBadge.tsx";
import { PurchaseDispatchEntry } from "./PurchaseDispatchEntry.tsx";
import { PurchaseReceiving } from "./PurchaseReceiving.tsx";
import { PurchaseRecordTerms } from "./Purchases.tsx";
import { ServiceVendorDate } from "./ServiceVendorDate.tsx";
import { TryAgain } from "./shell/States.tsx";

const call = createCaller(humFetch, () => null);

export function PurchaseOrderPage({
  id,
  commentId,
  site,
  viewer,
  online,
  onBack,
  embedded = false,
  onReceiving,
  onOpenRequest,
  onOpenJob,
}: {
  id: string;
  commentId: string | null;
  site: { id: string; name: string; time_zone: string };
  viewer: CommentViewer;
  online: boolean;
  onBack: () => void;
  embedded?: boolean;
  onReceiving?: (() => void) | undefined;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [revision, recheck] = useState(0);
  const [result, setResult] = useState<{
    revision: number;
    order: PurchaseOrderRecord | null;
  }>();
  const activity = useRef<HTMLElement>(null);
  const [receiptRail, setReceiptRail] = useState<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const didLand = useRef(false);
  const [highlight, setHighlight] = useState(true);
  const current = online && result?.revision === revision ? result : null;
  const order = current?.order;
  const thread = useCommentThread(
    order ? { table: "purchase_order", id } : null,
    viewer,
    `${site.id}:${viewer.id}:${revision}`,
    online,
    0,
  );
  const controls = useCommentControls(thread);
  const landed =
    !thread?.failed && thread?.comments.some((c) => c.id === commentId);

  useEffect(() => {
    if (!online) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    void call(
      purchaseOrderPath(site.id, id),
      { method: "GET", signal: controller.signal },
      (body) => parsePurchaseOrder(body, site.id, id),
    ).then((answer) => {
      if (!controller.signal.aborted)
        setResult({ revision, order: answer.ok ? answer.value : null });
    });
    return () => controller.abort();
  }, [site.id, id, online, revision]);

  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") recheck((n) => n + 1);
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, []);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!landed || didLand.current) return;
    const row = activity.current?.querySelector<HTMLElement>(
      `#comment-${CSS.escape(commentId ?? "")}`,
    );
    if (!row) return;
    didLand.current = true;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }, [commentId, landed]);

  useEffect(() => {
    if (!landed || !highlight) return;
    const timeout = window.setTimeout(() => setHighlight(false), 10_000);
    return () => window.clearTimeout(timeout);
  }, [landed, highlight]);

  const detail = (
    <div className="purchase-record">
      <section className="parts-detail-pane purchase-detail purchase-stack">
        <button
          type="button"
          className={
            embedded ? "purchase-link purchase-order-back" : "purchase-link"
          }
          onClick={onBack}
        >
          ‹{" "}
          {embedded
            ? t("web.purchases.backToPurchases")
            : t("web.purchases.backToNotifications")}
        </button>
        <header className="purchase-section purchase-line">
          <div className="parts-detail-title-group">
            <small>{site.name}</small>
            <small>
              {order?.code ? (
                <span className="wo-code">{order.code}</span>
              ) : (
                w.order
              )}
              {order && ` · ${w.version} ${order.version}`}
            </small>
            <h1 ref={heading} tabIndex={-1} className="hum-type-title-page">
              {order?.code ? (
                <>
                  <span className="wo-code">{order.code}</span> · {order.vendor}
                </>
              ) : (
                (order?.vendor ?? w.order)
              )}
            </h1>
          </div>
          {order && (
            <PurchaseBadge state={order.status}>
              {order.status === "pending"
                ? t("web.purchases.needsApproval")
                : w[order.status]}
            </PurchaseBadge>
          )}
        </header>
        {order ? (
          <>
            <h2 className="hum-type-title-section">{order.part}</h2>
            {order.destination && (
              <button
                type="button"
                className="purchase-link"
                disabled={!onOpenJob}
                onClick={() =>
                  order.destination &&
                  onOpenJob?.(order.destination.work_order_id)
                }
              >
                {directPurchaseCopy.label(order.destination.line_kind)} ·{" "}
                {purchaseDestinationLabel(order.destination)}
              </button>
            )}
            <PurchaseRecordTerms quote={order} />
            {order.destination?.line_kind === "service" && (
              <ServiceVendorDate
                key={order.service_date?.version ?? 0}
                path={purchaseServiceDatePath(site.id, order.id)}
                saved={order.service_date ?? null}
                dispatched={order.status === "dispatched"}
                editable={online && !!order.can_record_service_date}
                zone={site.time_zone}
                refresh={() => recheck((value) => value + 1)}
              />
            )}
          </>
        ) : !online || current ? (
          <div role="alert">
            <p>{online ? w.denied : w.live}</p>
            {online && <TryAgain onClick={() => recheck((n) => n + 1)} />}
          </div>
        ) : (
          <p role="status">{t("web.purchases.loadingOrder")}</p>
        )}
        <PurchaseReceiving
          order={order}
          rail={receiptRail}
          onOpenRequest={onOpenRequest}
          onOpenJob={onOpenJob}
          zone={site.time_zone}
          refresh={() => {
            recheck((n) => n + 1);
            onReceiving?.();
          }}
        />
      </section>
      {(thread || result?.order?.receiving || result?.order?.dispatch) && (
        <aside
          ref={activity}
          className="purchase-activity"
          aria-label={w.activity}
        >
          <h2 className="hum-type-title-section">{w.activity}</h2>
          {order?.dispatch && (
            <PurchaseDispatchEntry
              dispatch={order.dispatch}
              zone={site.time_zone}
            />
          )}
          <div className="purchase-stack" ref={setReceiptRail} />
          {thread && <CommentThreadState thread={thread} />}
          {thread &&
            !thread.failed &&
            thread.comments.map((comment) => (
              <CommentRow
                key={comment.id}
                comment={comment}
                zone={site.time_zone}
                edit={controls.edit(comment)}
                withdraw={controls.withdraw(comment)}
                landed={comment.id === commentId}
                tinted={highlight && comment.id === commentId}
              />
            ))}
          {controls.withdrawError ? (
            <p className="comment-meta" role="status">
              {t("web.comments.writeFailed")}
            </p>
          ) : null}
          {thread && !thread.failed && (
            <CommentComposer
              key={`${thread.key}:${controls.editing?.id ?? "new"}:${controls.revision}`}
              thread={thread}
              label={w.comments}
              edit={controls.editing}
              closeEdit={controls.clear}
            />
          )}
        </aside>
      )}
    </div>
  );
  return embedded ? (
    detail
  ) : (
    <main className="purchase purchase-order-landing">{detail}</main>
  );
}
