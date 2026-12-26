import { t } from "@hum/i18n/web";
import {
  allocatedOrdersPath,
  allocatedReceiptOrder,
  creditedWords,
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
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import {
  PurchaseFacts,
  PurchasePanel,
  PurchaseWarning,
} from "./PurchaseRecordParts.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PurchaseHold } from "./purchase-read.ts";
import { purchaseReceivingPanelLabel } from "./purchase-receiving-heading.ts";

const call = createCaller(humFetch, (body) =>
  body &&
  typeof body === "object" &&
  "error" in body &&
  body.error === "amendment_pending"
    ? { error: "amendment_pending" as const }
    : null,
);

const day = (at: string) =>
  new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });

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
  hold,
  refresh,
}: {
  order: PurchaseOrderRecord;
  line?: string | undefined;
  hold?: PurchaseHold | undefined;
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
    if (pending.current || hold || !navigator.onLine) return;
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
  const held = data.history.filter((row) => row.held > 0);
  if (
    !data.closure &&
    held.length === 0 &&
    !data.can_close &&
    !review &&
    !error
  )
    return null;
  const locked = busy || !!hold;
  const working = busy || hold === "checking" || undefined;
  const button = (key: string, label: ReactNode, onClick: () => void) => (
    <button
      type="button"
      key={key}
      className="hum-btn hum-btn--secondary"
      disabled={locked}
      aria-busy={working}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const actions = (buttons: ReactNode[]) =>
    buttons.some(Boolean) && (
      <div className="purchase-panel-actions">{buttons}</div>
    );
  const total = (minor: string, currency: string) =>
    `${formatMinor(BigInt(minor))} ${currency}`;
  const title = t("web.purchases.leftOver");
  const content = (
    <div className="purchase-panel-body">
      {data.closure && (
        <p>
          <time dateTime={data.closure.created_at}>
            {day(data.closure.created_at)}
          </time>{" "}
          {words.closed(data.closure.units, data.closure.reason)}
        </p>
      )}
      {held.map((row) => (
        <div className="purchase-held" key={row.id}>
          <p>
            <strong>
              {receivingCopy.held} · {row.held}
            </strong>{" "}
            <time dateTime={row.received_at}>{day(row.received_at)}</time>
          </p>
          {row.supplier_return && (
            <p>
              <time dateTime={row.supplier_return.created_at}>
                {day(row.supplier_return.created_at)}
              </time>{" "}
              {words.returned(row.supplier_return.units)}
            </p>
          )}
          {row.amendment && (
            <p>
              {orderCode && (
                <>{withCode(words.amendmentTo(orderCode), orderCode)} · </>
              )}
              {words.amendmentSummary(
                fresh ?? order,
                row.amendment,
                data.history,
              )}
            </p>
          )}
          {!review &&
            data.can_decide_amendment &&
            row.amendment?.status === "pending" && (
              <p>
                {words.after}{" "}
                {total(row.amendment.order_total_minor, order.currency)}
              </p>
            )}
          {!review &&
            actions([
              data.can_resolve &&
                !row.supplier_return &&
                row.amendment?.status !== "accepted" &&
                button("return", `${words.returnUnits} (${row.held})`, () =>
                  reset({ kind: "return", row }),
                ),
              data.can_resolve &&
                !row.supplier_return &&
                !row.amendment &&
                button("amend", words.reviewAmendment, () => void preview(row)),
              data.can_resolve &&
                row.amendment?.status === "approved" &&
                button("accept", `${words.acceptHeld} (${row.held})`, () =>
                  reset({ kind: "accept", row }),
                ),
              ...(data.can_decide_amendment &&
              row.amendment?.status === "pending"
                ? (["approve", "reject"] as const).map((decision) =>
                    button(
                      decision,
                      purchaseCopy[decision],
                      () =>
                        void save(path(row, true), {
                          action: "decide",
                          decision,
                          version: row.amendment?.version,
                        }),
                    ),
                  )
                : []),
            ])}
        </div>
      ))}
      {error && !recorded && (
        <div role="status">
          <PurchaseWarning>
            {otherAmendment
              ? words.amendmentAlreadyOpen
              : receivingCopy.unconfirmed}
          </PurchaseWarning>
        </div>
      )}
      {actions([
        !review &&
          data.can_close &&
          button(
            "close",
            purchaseReceivingPanelLabel(
              words.close,
              fresh ?? order,
              data.request_code ?? "",
              line,
            ),
            () => reset({ kind: "close", due: data.due }),
          ),
        error &&
          operation.current &&
          !checked &&
          button(
            "refresh",
            receivingCopy.refresh,
            () => void request(checkOutcome),
          ),
        review &&
          recorded &&
          button("back", receivingCopy.back, () => reset(null)),
      ])}
      {review && !recorded && (
        <form
          className="purchase-resolve"
          aria-busy={busy || undefined}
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
                  {words.workAndLead(
                    job.code,
                    creditedWords(job.title, job.title_by),
                    job.lead,
                  )}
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
                    readOnly={busy}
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
            <PurchaseFacts
              facts={[
                { label: receivingCopy.held, value: review.preview.units },
                {
                  label: words.before,
                  value: total(
                    review.preview.current_order_total_minor,
                    review.preview.currency,
                  ),
                },
                {
                  label: words.after,
                  value: total(
                    review.preview.order_total_minor,
                    review.preview.currency,
                  ),
                },
              ]}
            />
          )}
          {(review.kind === "return" || review.kind === "accept") && (
            <p>
              {order.part} · {receivingCopy.held} {review.row.held}{" "}
              {review.kind === "accept" && data.receiving_bin}
            </p>
          )}
          {stale && (
            <div role="status">
              <PurchaseWarning>{receivingCopy.changed}</PurchaseWarning>
            </div>
          )}
          {review.kind === "close" && !reason.trim() && (
            <p>{t("web.purchases.closeReason")}</p>
          )}
          <div className="purchase-panel-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => reset(null)}
            >
              {receivingCopy.back}
            </button>
            <button
              type="submit"
              className="hum-btn"
              aria-busy={working}
              disabled={
                locked ||
                (error && Boolean(operation.current) && !checked) ||
                stale ||
                (review.kind === "close" && !reason.trim())
              }
            >
              {busy && <span className="hum-spinner" aria-hidden="true" />}
              {review.kind === "close"
                ? words.closeUnits(review.due)
                : review.kind === "return"
                  ? words.returnUnits
                  : review.kind === "accept"
                    ? words.acceptHeld
                    : words.submit}
            </button>
          </div>
        </form>
      )}
    </div>
  );
  return line ? (
    <section className="purchase-part">
      <h3>{title}</h3>
      {content}
    </section>
  ) : (
    <PurchasePanel title={title}>{content}</PurchasePanel>
  );
}
