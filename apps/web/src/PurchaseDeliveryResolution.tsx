import {
  allocatedOrdersPath,
  allocatedReceiptOrder,
  formatMinor,
  type PurchaseOrderRecord,
  type PurchaseReceiptEntry,
  parseAllocatedOrder,
  parseHeldAmendmentPreview,
  parsePurchaseOrder,
  purchaseCopy,
  purchaseExceptionPath,
  purchaseOrderPath,
  receivingCopy,
  purchaseExceptionCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { withCode } from "./purchase-code.tsx";
import { purchaseReceivingPanelLabel } from "./purchase-receiving-heading.ts";

const call = createCaller(humFetch, (body) =>
  body &&
  typeof body === "object" &&
  "error" in body &&
  body.error === "amendment_pending"
    ? { error: "amendment_pending" as const }
    : null,
);

type Review =
  | { kind: "close"; due: number }
  | { kind: "return" | "accept"; row: PurchaseReceiptEntry }
  | {
      kind: "amend";
      row: PurchaseReceiptEntry;
      preview: ReturnType<typeof parseHeldAmendmentPreview>;
    };

export function PurchaseDeliveryResolution({
  order,
  line,
  refresh,
}: {
  order: PurchaseOrderRecord;
  line?: string | undefined;
  refresh: () => void;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(false);
  const [otherAmendment, setOtherAmendment] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const operation = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const [fresh, setFresh] = useState<PurchaseOrderRecord | null>();
  const [checked, setChecked] = useState(false);
  const data = fresh === undefined ? order.receiving : fresh?.receiving;
  if (!data) return null;
  const closingJobs = data.close_jobs ?? [];
  const orderCode = data.order_code ?? order.code;

  function path(row?: PurchaseReceiptEntry, amendment = false) {
    return purchaseExceptionPath(
      order.site_id,
      order.id,
      line,
      row?.id,
      amendment,
    );
  }
  function reset(next: Review | null) {
    setReview(next);
    setError(false);
    setChecked(false);
    setReason("");
    operation.current = null;
  }
  async function request(action: (signal: AbortSignal) => Promise<boolean>) {
    if (pending.current || !navigator.onLine) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setOtherAmendment(false);
    const ok = await action(controller.signal);
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    setError(!ok);
  }
  async function preview(row: PurchaseReceiptEntry) {
    await request(async (signal) => {
      const response = await call(
        path(row, true),
        { method: "GET", signal },
        parseHeldAmendmentPreview,
      );
      if (!response.ok) {
        setOtherAmendment(response.error.error === "amendment_pending");
        return false;
      }
      reset({ kind: "amend", row, preview: response.value });
      return true;
    });
  }
  async function readback(signal: AbortSignal) {
    const site = order.site_id;
    const id = order.id;
    const options = { method: "GET" as const, signal };
    if (line) {
      const result = await call(
        `${allocatedOrdersPath(site)}/${encodeURIComponent(id)}`,
        options,
        (body) => parseAllocatedOrder(body, site, id),
      );
      if (result.ok) {
        const selected = result.value.lines.find((row) => row.id === line);
        if (selected) return allocatedReceiptOrder(result.value, selected);
      }
      if (
        !result.ok &&
        result.error.error === "server_error" &&
        [403, 404].includes(result.error.status)
      )
        return null;
      return undefined;
    }
    const result = await call(purchaseOrderPath(site, id), options, (body) =>
      parsePurchaseOrder(body, site, id),
    );
    if (result.ok) return result.value;
    if (
      result.error.error === "server_error" &&
      [403, 404].includes(result.error.status)
    )
      return null;
    return undefined;
  }
  async function checkOutcome(signal: AbortSignal) {
    const current = await readback(signal);
    if (signal.aborted) return false;
    if (current !== undefined) {
      setFresh(current);
      setChecked(true);
    }
    return false;
  }
  async function save(endpoint: string, body: object) {
    await request(async (signal) => {
      const response = await call(
        endpoint,
        { method: "POST", body, signal },
        () => null,
      );
      if (response.ok) {
        reset(null);
        refresh();
        return true;
      }
      if (response.error.error === "amendment_pending") {
        setOtherAmendment(true);
        setChecked(true);
        return false;
      }
      setChecked(false);
      return checkOutcome(signal);
    });
  }
  const recorded =
    operation.current &&
    (data.closure?.operation_id === operation.current ||
      data.history.some(
        (row) =>
          row.supplier_return?.operation_id === operation.current ||
          row.amendment?.operation_id === operation.current ||
          row.amendment?.acceptance_operation_id === operation.current,
      ));

  async function confirm() {
    if (!review) return;
    const operationId = operation.current ?? crypto.randomUUID();
    operation.current = operationId;
    switch (review.kind) {
      case "close":
        await save(path(), {
          operation_id: operationId,
          due_before: review.due,
          reason: reason.trim(),
        });
        break;
      case "return":
        await save(path(review.row), {
          operation_id: operationId,
          held_before: review.row.held,
        });
        break;
      case "amend":
        await save(path(review.row, true), {
          action: "propose",
          operation_id: operationId,
          order_total_minor: review.preview.order_total_minor,
          request_total_minor: review.preview.request_total_minor,
        });
        break;
      case "accept":
        if (review.row.amendment)
          await save(path(review.row, true), {
            action: "accept",
            operation_id: operationId,
            version: review.row.amendment.version,
          });
        break;
    }
  }

  const selected =
    review && review.kind !== "close"
      ? data.history.find((row) => row.id === review.row.id)
      : undefined;
  const stale =
    review?.kind === "close"
      ? data.due !== review.due
      : review?.kind === "accept"
        ? selected?.amendment?.status !== "approved"
        : review?.kind === "return"
          ? !selected || Boolean(selected.supplier_return)
          : review?.kind === "amend" &&
            Boolean(selected?.amendment || selected?.supplier_return);
  return (
    <section className="purchase-stack">
      {data.closure && (
        <p>
          <time dateTime={data.closure.created_at}>
            {new Date(data.closure.created_at).toLocaleDateString()}
          </time>{" "}
          {words.closed(data.closure.units, data.closure.reason)}
        </p>
      )}
      {data.history
        .filter((row) => row.held > 0)
        .map((row) => (
          <div className="purchase-stack" key={row.id}>
            {row.supplier_return && (
              <p>
                <time dateTime={row.supplier_return.created_at}>
                  {new Date(
                    row.supplier_return.created_at,
                  ).toLocaleDateString()}
                </time>{" "}
                {words.returned(row.supplier_return.units)}
              </p>
            )}
            {row.amendment && (
              <div className="purchase-stack">
                {orderCode && (
                  <p>{withCode(words.amendmentTo(orderCode), orderCode)}</p>
                )}
                <p>
                  {words.amendmentSummary(
                    fresh ?? order,
                    row.amendment,
                    data.history,
                  )}
                </p>
              </div>
            )}
            {!review &&
              data.can_resolve &&
              !row.supplier_return &&
              row.amendment?.status !== "accepted" && (
                <button
                  type="button"
                  className="purchase-link"
                  disabled={busy}
                  onClick={() => reset({ kind: "return", row })}
                >
                  {words.returnUnits} ({row.held})
                </button>
              )}
            {!review &&
              data.can_resolve &&
              !row.supplier_return &&
              !row.amendment && (
                <button
                  type="button"
                  className="purchase-link"
                  disabled={busy}
                  onClick={() => void preview(row)}
                >
                  {words.reviewAmendment}
                </button>
              )}
            {!review &&
              data.can_resolve &&
              row.amendment?.status === "approved" && (
                <button
                  type="button"
                  className="hum-btn"
                  disabled={busy}
                  onClick={() => reset({ kind: "accept", row })}
                >
                  {words.acceptHeld} ({row.held})
                </button>
              )}
            {!review &&
              data.can_decide_amendment &&
              row.amendment?.status === "pending" && (
                <>
                  <p>
                    {words.after}{" "}
                    {formatMinor(BigInt(row.amendment.order_total_minor))}{" "}
                    {order.currency}
                  </p>
                  {(["approve", "reject"] as const).map((decision) => (
                    <button
                      type="button"
                      key={decision}
                      className="purchase-link"
                      disabled={busy}
                      onClick={() =>
                        void save(path(row, true), {
                          action: "decide",
                          decision,
                          version: row.amendment?.version,
                        })
                      }
                    >
                      {purchaseCopy[decision]}
                    </button>
                  ))}
                </>
              )}
          </div>
        ))}
      {!review && data.can_close && (
        <button
          type="button"
          className="purchase-link"
          disabled={busy}
          onClick={() => reset({ kind: "close", due: data.due })}
        >
          {purchaseReceivingPanelLabel(
            words.close,
            fresh ?? order,
            data.request_code ?? "",
            line,
          )}
        </button>
      )}
      {error && operation.current && !checked && (
        <button
          type="button"
          className="purchase-link"
          disabled={busy}
          onClick={() => void request(checkOutcome)}
        >
          {receivingCopy.refresh}
        </button>
      )}
      {error && !recorded && (
        <p role="status">
          {otherAmendment
            ? words.amendmentAlreadyOpen
            : receivingCopy.unconfirmed}
        </p>
      )}
      {review && recorded && (
        <button
          type="button"
          className="purchase-link"
          onClick={() => reset(null)}
        >
          {receivingCopy.back}
        </button>
      )}
      {review && !recorded && (
        <form
          className="purchase-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void confirm();
          }}
        >
          {review.kind === "close" && (
            <>
              <h3>{words.close}</h3>
              <p>
                {order.part} · {receivingCopy.due} {review.due}
              </p>
              {closingJobs.length > 0 && <p>{words.notify}</p>}
              {closingJobs.map((job) => (
                <p key={job.id}>
                  {words.workAndLead(job.code, job.title, job.lead)}
                </p>
              ))}
              <Row label={words.reason}>
                {(control) => (
                  <textarea
                    {...control}
                    className="hum-input at-input at-textarea"
                    required
                    maxLength={1000}
                    value={reason}
                    disabled={busy}
                    onChange={(event) => {
                      operation.current = null;
                      setReason(event.currentTarget.value);
                    }}
                  />
                )}
              </Row>
            </>
          )}
          {review.kind === "amend" && (
            <>
              <p>
                {receivingCopy.held} {review.preview.units}
              </p>
              <p>
                {words.before}{" "}
                {formatMinor(BigInt(review.preview.current_order_total_minor))}{" "}
                {review.preview.currency}
              </p>
              <p>
                {words.after}{" "}
                {formatMinor(BigInt(review.preview.order_total_minor))}{" "}
                {review.preview.currency}
              </p>
            </>
          )}
          {(review.kind === "return" || review.kind === "accept") && (
            <p>
              {order.part} · {receivingCopy.held} {review.row.held}{" "}
              {review.kind === "accept" && data.receiving_bin}
            </p>
          )}
          {stale && <p role="status">{receivingCopy.changed}</p>}
          <button
            type="button"
            className="purchase-link"
            disabled={busy}
            onClick={() => reset(null)}
          >
            {receivingCopy.back}
          </button>
          <button
            type="submit"
            className="hum-btn"
            disabled={
              busy ||
              (error && Boolean(operation.current) && !checked) ||
              stale ||
              (review.kind === "close" && !reason.trim())
            }
          >
            {review.kind === "close"
              ? words.closeUnits(review.due)
              : review.kind === "return"
                ? words.returnUnits
                : review.kind === "accept"
                  ? words.acceptHeld
                  : words.submit}
          </button>
        </form>
      )}
    </section>
  );
}
