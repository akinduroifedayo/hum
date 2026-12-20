import {
  allocatedReceiptPath,
  directPurchaseCopy,
  type PurchaseDelivery,
  type PurchaseOrderRecord,
  purchaseCopy,
  purchaseDestinationLabel,
  purchaseExceptionCopy,
  purchaseReceiptInput,
  purchaseReceiptsPath,
  receiptFault,
  receiptQuantities,
  receivedTotalText,
  receivingJobs,
  receivingCopy as w,
} from "@hum/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { PurchaseDeliveryResolution } from "./PurchaseDeliveryResolution.tsx";
import { withCode } from "./purchase-code.tsx";
import {
  purchaseReceivingHeading,
  purchaseReceivingPanelLabel,
} from "./purchase-receiving-heading.ts";
import { recoverPurchaseReceipt } from "./purchase-receiving-recovery.ts";

const call = createCaller(humFetch, (body) =>
  body &&
  typeof body === "object" &&
  "error" in body &&
  body.error === "version_changed"
    ? { error: "version_changed" as const }
    : null,
);
const initial = { packs: 0, looseUnits: 0, damagedUnits: 0 };

export function PurchaseReceiving({
  order,
  allocationLine,
  rail,
  zone,
  refresh,
  onOpenRequest,
  onOpenJob,
}: {
  order: PurchaseOrderRecord | null | undefined;
  allocationLine?: string;
  rail?: HTMLElement | null;
  zone: string;
  refresh: () => void;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PurchaseDelivery>(initial);
  const [review, setReview] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<ReturnType<
    typeof purchaseReceiptInput
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const data = order?.receiving;
  if (!order || !data) return null;
  const recovery = submitted && recoverPurchaseReceipt(submitted, data);
  const recorded = recovery?.state === "recorded";
  const unconfirmed = Boolean(submitted && !recorded);
  const quantities = receiptQuantities(draft, {
    packSize: order.terms.pack_size,
    outstanding: submitted?.due_before ?? data.due,
    wholePackOnly: order.terms.whole_pack_only,
  });
  const fault =
    !quantities && Object.values(draft).some(Boolean)
      ? receiptFault(draft, { packSize: order.terms.pack_size })
      : null;
  const changed = review !== null && review !== data.due;
  const service = order.destination?.line_kind === "service";
  const receivingTitle = service ? directPurchaseCopy.completeService : w.open;
  const fields = [
    {
      key: "packs",
      label:
        service && order.terms.pack_size === 1 ? purchaseCopy.units : w.packs,
    },
    ...(!order.terms.whole_pack_only && (!service || order.terms.pack_size > 1)
      ? [{ key: "looseUnits" as const, label: w.loose }]
      : []),
    ...(!service ? [{ key: "damagedUnits" as const, label: w.damaged }] : []),
  ] as const;
  function close() {
    setOpen(false);
    setReview(null);
    setDraft(initial);
    setSubmitted(null);
  }
  async function record() {
    if (!order || !data?.enabled || pending.current) return;
    const input = submitted
      ? recovery?.state === "retry"
        ? recovery.input
        : null
      : review !== null && !changed && quantities
        ? purchaseReceiptInput(crypto.randomUUID(), review, draft)
        : null;
    if (!input) return;

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    const answer = await call(
      allocationLine
        ? allocatedReceiptPath(order.site_id, order.id, allocationLine)
        : purchaseReceiptsPath(order.site_id, order.id),
      { method: "POST", signal: controller.signal, body: input },
      () => null,
    );
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    if (answer.ok) close();
    else if (answer.error.error === "version_changed") setSubmitted(null);
    else setSubmitted(input);
    refresh();
  }

  function inRail(content: ReactNode) {
    return rail ? createPortal(content, rail) : content;
  }

  const sourceLink = (
    id: string,
    label: ReactNode,
    openSource?: (id: string) => void,
  ) =>
    openSource ? (
      <button
        type="button"
        className="purchase-link"
        onClick={() => openSource(id)}
      >
        {label}
      </button>
    ) : (
      label
    );
  const requestLabel =
    [data.request_code, order.part].filter(Boolean).join(" · ") ||
    data.request_code ||
    order.part;
  const orderCode = data.order_code ?? order.code ?? "";
  const sources = (
    <details>
      <summary>{w.source}</summary>
      <p>
        {sourceLink(
          data.request_id,
          withCode(requestLabel, data.request_code),
          onOpenRequest,
        )}
      </p>
      {receivingJobs(data).map(({ id, label }) => (
        <p key={id}>{sourceLink(id, label, onOpenJob)}</p>
      ))}
    </details>
  );
  return (
    <section className="purchase-section purchase-stack">
      {allocationLine && (
        <h3>{purchaseReceivingHeading(order, data.request_code ?? "")}</h3>
      )}
      {order.destination && (
        <p>
          {directPurchaseCopy.label(order.destination.line_kind)} ·{" "}
          {purchaseDestinationLabel(order.destination)}
        </p>
      )}
      {data.enabled && (!open || recorded) && (
        <button
          type="button"
          className="hum-btn"
          onClick={() => {
            close();
            setOpen(true);
          }}
        >
          {receivingTitle}
        </button>
      )}
      {data.enabled && open && !recorded && (
        <>
          <h2 className="hum-type-title-section">{receivingTitle}</h2>
          <p>
            {w.packSize} {order.terms.pack_size} · {w.due} {data.due}
          </p>
          {review === null ? (
            <form
              className="purchase-stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (quantities) setReview(data.due);
              }}
            >
              <div className="purchase-entry-row">
                {fields.map(({ key, label }) => (
                  <Row
                    key={key}
                    label={label}
                    error={fault === key ? w.invalid : null}
                  >
                    {(control) => (
                      <input
                        {...control}
                        className="hum-input at-input"
                        type="number"
                        min={0}
                        step={1}
                        value={Number.isNaN(draft[key]) ? "" : draft[key]}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            [key]: event.currentTarget.valueAsNumber,
                          })
                        }
                      />
                    )}
                  </Row>
                ))}
              </div>
              {quantities && !service && (
                <p>
                  {receivedTotalText(quantities, Boolean(order.destination))}
                </p>
              )}
              <button type="submit" className="hum-btn" disabled={!quantities}>
                {w.review}
              </button>
            </form>
          ) : (
            quantities &&
            inRail(
              <section className="purchase-section purchase-stack">
                <h3 className="hum-type-title-section">
                  {purchaseReceivingPanelLabel(
                    w.review,
                    order,
                    data.request_code ?? "",
                    allocationLine,
                  )}
                </h3>
                {sources}
                <dl className="purchase-receipt-quantities">
                  <dt>{w.accepted}</dt>
                  <dd>{quantities.accepted}</dd>
                  <dt>{w.damaged}</dt>
                  <dd>{quantities.damaged}</dd>
                  <dt>{w.held}</dt>
                  <dd>{quantities.held}</dd>
                  <dt>{w.due}</dt>
                  <dd>{quantities.due}</dd>
                </dl>
                {changed && <p role="status">{w.changed}</p>}
                {unconfirmed && (
                  <div>
                    <p role="status">{w.unconfirmed}</p>
                    <button
                      type="button"
                      className="purchase-link"
                      onClick={refresh}
                    >
                      {w.refresh}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="purchase-link"
                  disabled={busy || unconfirmed}
                  onClick={() => {
                    if (!pending.current && !unconfirmed) setReview(null);
                  }}
                >
                  {w.back}
                </button>
                <button
                  type="button"
                  className="hum-btn"
                  disabled={
                    busy ||
                    (unconfirmed ? recovery?.state !== "retry" : changed)
                  }
                  onClick={() => void record()}
                >
                  {service ? directPurchaseCopy.completeService : w.record}
                </button>
              </section>,
            )
          )}
        </>
      )}
      {!open &&
        inRail(
          <PurchaseDeliveryResolution
            order={order}
            line={allocationLine}
            refresh={refresh}
          />,
        )}
      {data.history.length > 0 &&
        inRail(
          <section className="purchase-section purchase-stack">
            <h2 className="hum-type-title-section">
              {purchaseReceivingPanelLabel(
                w.history,
                order,
                data.request_code ?? "",
                allocationLine,
              )}
            </h2>
            {sources}
            {data.history.map((row) => (
              <article key={row.id}>
                <time dateTime={row.received_at}>
                  {new Intl.DateTimeFormat(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: zone,
                  }).format(new Date(row.received_at))}
                </time>
                <p>
                  {w.accepted} {row.accepted} · {w.damaged} {row.damaged} ·{" "}
                  {w.held}{" "}
                  {row.supplier_return || row.amendment?.status === "accepted"
                    ? 0
                    : row.held}{" "}
                  · {w.due} {row.due}
                </p>
                {row.held_acceptance?.actor && (
                  <p>
                    {orderCode
                      ? withCode(
                          purchaseExceptionCopy.acceptedByAmendmentTo(
                            row.held_acceptance.actor,
                            orderCode,
                          ),
                          orderCode,
                        )
                      : purchaseExceptionCopy.acceptedBy(
                          row.held_acceptance.actor,
                          row.held_acceptance.amendment_id,
                        )}
                  </p>
                )}
              </article>
            ))}
          </section>,
        )}
    </section>
  );
}
