import { t } from "@hum/i18n/web";
import {
  type CommentViewer,
  directPurchaseCopy,
  parsePurchaseOrder,
  purchaseOrderPath,
  purchaseServiceDatePath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import {
  PurchaseHead,
  PurchasePanel,
  PurchaseQuantityFacts,
  PurchaseReadNote,
  PurchaseTerms,
} from "./PurchaseRecordParts.tsx";
import { usePurchaseRead } from "./purchase-read.ts";
import { purchaseQuantities } from "./purchase-record.ts";
import { ServiceVendorDate } from "./ServiceVendorDate.tsx";
import { SkeletonLines } from "./shell/States.tsx";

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
  const activity = useRef<HTMLElement>(null);
  const [receiptRail, setReceiptRail] = useState<HTMLDivElement | null>(null);
  const [footSlot, setFootSlot] = useState<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const didLand = useRef(false);
  const [highlight, setHighlight] = useState(true);
  const read = usePurchaseRead(
    purchaseOrderPath(site.id, id),
    parsePurchaseOrder,
    { site: site.id, id, online },
  );
  const { value: order, hold, reload } = read;
  const thread = useCommentThread(
    order ? { table: "purchase_order", id } : null,
    viewer,
    `${site.id}:${viewer.id}`,
    online,
    read.attempt,
  );
  const controls = useCommentControls(thread);
  const landed =
    !thread?.failed && thread?.comments.some((c) => c.id === commentId);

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

  const quantities = order && purchaseQuantities(order);
  const Title = embedded ? "h2" : "h1";
  const detail = (
    <div className="purchase-record">
      <div className="purchase-scroll">
        <section className="parts-detail-pane purchase-detail">
          <PurchaseHead
            back={
              <button type="button" className="purchase-back" onClick={onBack}>
                {embedded
                  ? t("web.purchases.backToPurchases")
                  : t("web.purchases.backToNotifications")}
              </button>
            }
            title={
              <Title ref={heading} tabIndex={-1}>
                {order?.code && (
                  <span className="sr-only">{order.code} · </span>
                )}
                {order?.vendor ?? w.order}
              </Title>
            }
            total={order?.terms.total_cost}
            currency={order?.currency}
          >
            {order && (
              <>
                {order.code && <span className="wo-code">{order.code}</span>}
                <PurchaseBadge state={order.status}>
                  {order.status === "pending"
                    ? t("web.purchases.needsApproval")
                    : w[order.status]}
                </PurchaseBadge>
              </>
            )}
            <span>{site.name}</span>
            {order && (
              <span>
                {w.version} {order.version}
              </span>
            )}
          </PurchaseHead>
          <PurchaseReadNote online={online} read={read} />
          {order && (
            <PurchasePanel title={w.order}>
              <PurchaseTerms quote={order} showTotal onOpenJob={onOpenJob} />
            </PurchasePanel>
          )}
          {quantities && <PurchaseQuantityFacts quantities={quantities} />}
          {order?.destination?.line_kind === "service" && (
            <PurchasePanel title={directPurchaseCopy.vendorDate}>
              <ServiceVendorDate
                key={order.service_date?.version ?? 0}
                path={purchaseServiceDatePath(site.id, order.id)}
                saved={order.service_date ?? null}
                dispatched={order.status === "dispatched"}
                editable={!!order.can_record_service_date}
                hold={hold}
                zone={site.time_zone}
                refresh={reload}
              />
            </PurchasePanel>
          )}
          <PurchaseReceiving
            key={`${site.id}:${id}`}
            order={order}
            activitySlot={receiptRail}
            footSlot={footSlot}
            hold={hold}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            zone={site.time_zone}
            refresh={() => {
              reload();
              onReceiving?.();
            }}
          />
        </section>
        {(read.loading || thread || order?.receiving || order?.dispatch) && (
          <aside
            ref={activity}
            className="purchase-activity"
            aria-label={w.activity}
          >
            <h2>{w.activity}</h2>
            {read.loading && (
              <div aria-hidden="true">
                <SkeletonLines label={t("web.purchases.loadingOrder")} />
              </div>
            )}
            {order?.dispatch && (
              <PurchaseDispatchEntry
                dispatch={order.dispatch}
                zone={site.time_zone}
              />
            )}
            <div className="purchase-rail" ref={setReceiptRail} />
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
            {thread && (!thread.failed || thread.gone) && (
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
      <div className="purchase-foot-slot" ref={setFootSlot} />
    </div>
  );
  return embedded ? (
    detail
  ) : (
    <main className="purchase purchase-order-landing">{detail}</main>
  );
}
