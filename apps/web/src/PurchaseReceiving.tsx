import { t } from "@hum/i18n/web";
import {
  allocatedReceiptPath,
  directPurchaseCopy,
  type PurchaseDelivery,
  type PurchaseOrderRecord,
  purchaseCopy,
  purchaseExceptionCopy,
  purchaseReceiptInput,
  purchaseReceiptsPath,
  receiptFault,
  receiptQuantities,
  receivedTotalText,
  receivingJobs,
  receivingCopy as w,
} from "@hum/session";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { PurchaseDeliveryResolution } from "./PurchaseDeliveryResolution.tsx";
import {
  damagedFact,
  PurchaseFacts,
  PurchaseFoot,
  PurchasePanel,
  PurchaseWarning,
} from "./PurchaseRecordParts.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PurchaseHold } from "./purchase-read.ts";
import { purchaseReceivingPanelLabel } from "./purchase-receiving-heading.ts";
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
  activitySlot,
  footSlot,
  filled = true,
  hold,
  zone,
  refresh,
  onOpenRequest,
  onOpenJob,
}: {
  order: PurchaseOrderRecord | null | undefined;
  allocationLine?: string;
  activitySlot?: HTMLElement | null;
  footSlot?: HTMLElement | null;
  filled?: boolean;
  hold?: PurchaseHold | undefined;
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
  const form = useId();
  const step = !open ? "closed" : review === null ? "count" : "review";
  const place = useRef<HTMLElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    place.current?.focus();
  }, [step]);

  const checking = hold === "checking";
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
    if (!order || !data?.enabled || pending.current || hold) return;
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

  const inside = (place: HTMLElement | null | undefined, content: ReactNode) =>
    place ? createPortal(content, place) : content;
  const bar = (note: ReactNode, actions: ReactNode) =>
    inside(
      footSlot,
      <PurchaseFoot inline={!footSlot} note={note}>
        {actions}
      </PurchaseFoot>,
    );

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
  const title = review === null ? receivingTitle : w.review;
  const body = (content: ReactNode) => {
    const part = (
      <section
        ref={place}
        tabIndex={-1}
        aria-label={title}
        className="purchase-panel-body"
      >
        {content}
      </section>
    );
    return allocationLine ? (
      <section className="purchase-part">
        <h3>{title}</h3>
        {part}
      </section>
    ) : (
      <PurchasePanel title={title}>{part}</PurchasePanel>
    );
  };
  return (
    <>
      {data.enabled && open && !recorded && review === null && (
        <>
          {body(
            <>
              <PurchaseFacts
                figures
                facts={[
                  { label: w.packSize, value: order.terms.pack_size },
                  { label: w.due, value: data.due },
                ]}
              />
              <form
                id={form}
                className="purchase-entry-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (quantities && !hold) setReview(data.due);
                }}
              >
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
                        inputMode="numeric"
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
              </form>
              {quantities && !service && (
                <p>{receivedTotalText(quantities, !!order.destination)}</p>
              )}
            </>,
          )}
          {bar(
            !quantities && (
              <p>{fault ? w.invalid : t("web.purchases.enterDelivery")}</p>
            ),
            <>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={close}
              >
                {purchaseCopy.cancel}
              </button>
              <button
                type="submit"
                form={form}
                className="hum-btn"
                disabled={!quantities || !!hold}
                aria-busy={(quantities && checking) || undefined}
              >
                {w.review}
              </button>
            </>,
          )}
        </>
      )}
      {data.enabled && open && !recorded && review !== null && quantities && (
        <>
          {body(
            <>
              <PurchaseFacts
                figures
                facts={[
                  { label: w.accepted, value: quantities.accepted },
                  damagedFact(quantities.damaged),
                  { label: w.held, value: quantities.held },
                  { label: w.due, value: quantities.due },
                ]}
              />
              {sources}
            </>,
          )}
          {bar(
            <div role="status">
              {changed && <PurchaseWarning>{w.changed}</PurchaseWarning>}
              {unconfirmed && (
                <PurchaseWarning>{w.unconfirmed}</PurchaseWarning>
              )}
            </div>,
            <>
              {unconfirmed && (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || !!hold}
                  aria-busy={checking || undefined}
                  onClick={refresh}
                >
                  {w.refresh}
                </button>
              )}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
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
                  !!hold ||
                  (unconfirmed ? recovery?.state !== "retry" : changed)
                }
                aria-busy={busy || undefined}
                onClick={() => void record()}
              >
                {busy && <span className="hum-spinner" aria-hidden="true" />}
                {service ? directPurchaseCopy.completeService : w.record}
              </button>
            </>,
          )}
        </>
      )}
      {!open && (
        <PurchaseDeliveryResolution
          order={order}
          line={allocationLine}
          key={String(checking)}
          hold={hold}
          refresh={refresh}
        />
      )}
      {data.enabled &&
        (!open || recorded) &&
        bar(
          null,
          <button
            type="button"
            className={filled ? "hum-btn" : "hum-btn hum-btn--secondary"}
            disabled={!!hold}
            aria-busy={checking || undefined}
            onClick={() => {
              close();
              setOpen(true);
            }}
          >
            {receivingTitle}
          </button>,
        )}
      {data.history.length > 0 &&
        inside(
          activitySlot,
          <section className="purchase-deliveries">
            <h3>
              {purchaseReceivingPanelLabel(
                w.history,
                order,
                data.request_code ?? "",
                allocationLine,
              )}
            </h3>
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
                <dl>
                  {[
                    [w.accepted, row.accepted],
                    [w.damaged, row.damaged],
                    [
                      w.held,
                      row.supplier_return ||
                      row.amendment?.status === "accepted"
                        ? 0
                        : row.held,
                    ],
                    [w.due, row.due],
                  ].map(([label, units]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{units}</dd>
                    </div>
                  ))}
                </dl>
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
    </>
  );
}
