import {
  type AllocatedOrderDraft,
  type AllocatedOrderRecord,
  type AllocatedRevision,
  allocatedLineName,
  allocatedOrdersPath,
  allocatedReceiptOrder,
  allocatedRevisionInput,
  directPurchaseCopy,
  type PurchaseDecision,
  parseAllocatedOrder,
  parseAllocatedRevision,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchaseServiceDatePath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { PurchaseDispatchEntry } from "./PurchaseDispatchEntry.tsx";
import { PurchaseReceiving } from "./PurchaseReceiving.tsx";
import { ServiceVendorDate } from "./ServiceVendorDate.tsx";

const call = createCaller(humFetch, () => null);

export function LiveAllocatedOrder({
  site,
  zone,
  id,
  online,
  close,
  onSaved,
  onReceiving,
  onOpenRequest,
  onOpenJob,
}: {
  site: string;
  zone: string;
  id: string;
  online: boolean;
  close: () => void;
  onSaved: () => void;
  onReceiving?: (() => void) | undefined;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [record, setRecord] = useState<AllocatedOrderRecord>();
  const [receivingLines, setReceivingLines] = useState<string[]>([]);
  const [receiptRail, setReceiptRail] = useState<HTMLElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [reason, setReason] = useState("");
  const [attempt, reload] = useState(0);
  const [draft, setDraft] = useState<AllocatedOrderDraft>();
  const [review, setReview] = useState<AllocatedRevision>();
  const [editFailed, setEditFailed] = useState(false);
  const changeDraft = (value: AllocatedOrderDraft | undefined) => {
    setDraft(value);
    setReview(undefined);
    setEditFailed(false);
  };
  useEffect(() => {
    setDraft(undefined);
    setReview(undefined);
    setEditFailed(false);
  }, [site, id]);
  const [busy, setBusy] = useState(false);
  const write = useRef<AbortController | null>(null);
  const path = `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}`;
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setRecord(undefined);
      reload((n) => n + 1);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  useEffect(() => {
    setRecord(undefined);
    if (!online) return;
    const controller = new AbortController();
    void call(path, { method: "GET", signal: controller.signal }, (body) =>
      parseAllocatedOrder(body, site, id),
    ).then((answer) => {
      if (controller.signal.aborted) return;
      setRecord(answer.ok ? answer.value : undefined);
      if (answer.ok)
        setReceivingLines(
          answer.value.lines
            .filter(({ receiving }) => receiving)
            .map(({ id }) => id),
        );
      setFailed(!answer.ok);
      if (!answer.ok || !answer.value.can_edit) changeDraft(undefined);
    });
    return () => controller.abort();
  }, [site, id, online, path, attempt]);
  async function revise(save: boolean) {
    if (
      !draft ||
      !record?.can_edit ||
      !online ||
      write.current ||
      (save && !review)
    )
      return;
    const input = allocatedRevisionInput(draft, record.order.version);
    if (!input) return setEditFailed(true);
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    setEditFailed(false);
    let ok: boolean;
    const endpoint = `${path}/lines/${encodeURIComponent(draft.line)}`;
    if (save && review) {
      const answer = await call(
        endpoint,
        {
          method: "PATCH",
          signal: controller.signal,
          body: { ...input, review_token: review.token },
        },
        (body) => body,
      );
      ok = answer.ok;
    } else {
      const answer = await call(
        `${endpoint}/preview`,
        {
          method: "POST",
          signal: controller.signal,
          body: input,
        },
        parseAllocatedRevision,
      );
      ok = answer.ok;
      if (answer.ok && !controller.signal.aborted) setReview(answer.value);
    }
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    if (!ok) {
      setEditFailed(true);
      setReview(undefined);
      reload((n) => n + 1);
    } else if (save) {
      changeDraft(undefined);
      onSaved();
      reload((n) => n + 1);
    }
  }
  async function decide(decision: PurchaseDecision) {
    if (
      !record ||
      write.current ||
      !online ||
      !record.available_actions.includes(decision)
    )
      return;
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    const result = await call(
      `${path}/decision`,
      {
        method: "POST",
        signal: controller.signal,
        body: {
          version: record.order.version,
          decision,
          reason: reason.trim() || null,
        },
      },
      (body) => body,
    );
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    setRecord(undefined);
    setFailed(!result.ok);
    if (result.ok) onSaved();
    reload((n) => n + 1);
  }
  const lineName = (id: string) => allocatedLineName(record?.lines ?? [], id);
  const detail = (
    <section className="parts-detail-pane purchase-detail purchase-stack">
      <button className="purchase-link" type="button" onClick={close}>
        {w.back}
      </button>
      <h2 className="hum-type-title-page">
        {record?.order.code ? (
          <>
            <span className="wo-code">{record.order.code}</span> ·{" "}
            {record.vendor_name}
          </>
        ) : (
          (record?.vendor_name ?? w.order)
        )}
      </h2>
      {!online && <p role="status">{w.live}</p>}
      {failed && <p role="alert">{w.conflict}</p>}
      {failed && online && (
        <button
          className="hum-btn"
          type="button"
          onClick={() => reload((n) => n + 1)}
        >
          {w.retry}
        </button>
      )}
      {record && online && (
        <>
          <p>
            {w.version} {record.order.version} · {w[record.order.status]}
          </p>
          {record.lines.map((line) => (
            <section className="purchase-section" key={line.id}>
              <h3>
                {line.request_code ? (
                  <>
                    <span className="wo-code">{line.request_code}</span> ·{" "}
                    {line.part_name}
                  </>
                ) : (
                  line.part_name
                )}
              </h3>
              <p>
                {directPurchaseCopy.label(
                  line.destination?.line_kind ?? "stock",
                )}
              </p>
              {line.destination && (
                <button
                  type="button"
                  className="purchase-link"
                  disabled={!onOpenJob}
                  onClick={() =>
                    line.destination &&
                    onOpenJob?.(line.destination.work_order_id)
                  }
                >
                  {directPurchaseCopy.workDestination} ·{" "}
                  {purchaseDestinationLabel(line.destination)}
                </button>
              )}
              {line.destination?.line_kind === "service" && (
                <ServiceVendorDate
                  key={line.service_date?.version ?? 0}
                  path={purchaseServiceDatePath(site, id, line.id)}
                  saved={line.service_date ?? null}
                  dispatched={record.order.status === "dispatched"}
                  editable={online && !!line.can_record_service_date}
                  zone={zone}
                  refresh={() => reload((value) => value + 1)}
                />
              )}
              <p>
                {line.destination ? w.units : w.stockUnits}{" "}
                {line.terms.stock_units} · {w.packs}{" "}
                {line.terms.packs ?? w.unknown} · {line.terms.total_cost}{" "}
                {line.terms.currency}
              </p>
              <p>
                {w.expected} {line.terms.expected_date ?? "–"}
              </p>
              {line.jobs.map((job) => (
                <p key={job.work_order_id}>
                  {purchaseJobLabel(job)} · {w.jobUnits} {job.units}
                </p>
              ))}
              {record.can_edit && !draft && (
                <button
                  className="hum-btn"
                  type="button"
                  onClick={() =>
                    changeDraft({
                      line: line.id,
                      units: String(line.assigned_units),
                      date: line.terms.expected_date ?? "",
                      vendor: "",
                    })
                  }
                >
                  {w.edit}
                </button>
              )}
            </section>
          ))}
          {record.can_edit && draft && (
            <section className="purchase-section purchase-stack">
              <h3>{lineName(draft.line)}</h3>
              <div className="purchase-entry-row">
                <Row label={w.units}>
                  {(control) => (
                    <input
                      {...control}
                      className="hum-input at-input"
                      inputMode="numeric"
                      disabled={busy}
                      value={draft.units}
                      onChange={(event) =>
                        changeDraft({
                          ...draft,
                          units: event.currentTarget.value,
                        })
                      }
                    />
                  )}
                </Row>
                <Row label={w.expected}>
                  {(control) => (
                    <input
                      {...control}
                      className="hum-input at-input"
                      type="date"
                      disabled={busy}
                      value={draft.date}
                      onChange={(event) =>
                        changeDraft({
                          ...draft,
                          date: event.currentTarget.value,
                        })
                      }
                    />
                  )}
                </Row>
                {record.vendors.length > 0 && (
                  <Row label={w.vendor}>
                    {(control) => (
                      <select
                        {...control}
                        className="hum-input at-input"
                        disabled={busy}
                        value={draft.vendor}
                        onChange={(event) =>
                          changeDraft({
                            ...draft,
                            vendor: event.currentTarget.value,
                            date: "",
                          })
                        }
                      >
                        <option value="">{record.vendor_name}</option>
                        {record.vendors.map((vendor) => (
                          <option key={vendor.id} value={vendor.id}>
                            {vendor.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Row>
                )}
              </div>
              {editFailed && <p role="alert">{w.conflict}</p>}
              {review && (
                <>
                  <p>{w[review.preview.status]}</p>
                  {review.preview.lines.map((line) => (
                    <p key={line.id}>
                      {lineName(line.id)} · {w.units} {line.assigned_units} ·{" "}
                      {w.stockUnits} {line.terms.stock_units} · {w.packs}{" "}
                      {line.terms.packs ?? w.unknown} · {w.expected}{" "}
                      {line.terms.expected_date ?? "–"} ·{" "}
                      {line.terms.total_cost} {review.preview.currency}
                    </p>
                  ))}
                </>
              )}
              <button
                className="hum-btn"
                type="button"
                disabled={busy}
                onClick={() => void revise(Boolean(review))}
              >
                {review ? w.save : w.review}
              </button>
              <button
                className="hum-btn"
                type="button"
                disabled={busy}
                onClick={() => changeDraft(undefined)}
              >
                {w.cancel}
              </button>
            </section>
          )}
          {record.order.decision_reason && (
            <p>
              {w.decisionReason} · {record.order.decision_reason}
            </p>
          )}
          {record.available_actions.length > 0 && (
            <>
              <Row label={w.decisionReason}>
                {(control) => (
                  <textarea
                    {...control}
                    className="hum-input at-input at-textarea"
                    value={reason}
                    maxLength={2000}
                    onChange={(event) => setReason(event.currentTarget.value)}
                  />
                )}
              </Row>
              {record.available_actions.map((action) => (
                <button
                  key={action}
                  type="button"
                  className="hum-btn"
                  disabled={busy || (action === "reject" && !reason.trim())}
                  onClick={() => void decide(action)}
                >
                  {w[action]}
                </button>
              ))}
            </>
          )}
        </>
      )}
      {receivingLines.map((lineId) => {
        const line = online && record?.lines.find(({ id }) => id === lineId);
        const order =
          line && record ? allocatedReceiptOrder(record, line) : undefined;
        return (
          <PurchaseReceiving
            key={lineId}
            order={order}
            allocationLine={lineId}
            rail={receiptRail}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            zone={zone}
            refresh={() => {
              setRecord(undefined);
              reload((n) => n + 1);
              onReceiving?.();
            }}
          />
        );
      })}
    </section>
  );
  const dispatch = online ? record?.dispatch : undefined;
  return (
    <div className="purchase-record">
      {detail}
      {(receivingLines.length > 0 || Boolean(dispatch)) && (
        <aside
          className="purchase-activity"
          aria-label={w.activity}
          ref={setReceiptRail}
        >
          <h2 className="hum-type-title-section">{w.activity}</h2>
          {dispatch && (
            <PurchaseDispatchEntry dispatch={dispatch} zone={zone} />
          )}
        </aside>
      )}
    </div>
  );
}
