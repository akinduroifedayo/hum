import {
  type AllocationBatch,
  type AllocationFault,
  type AllocationLineDraft,
  type AllocationPreview,
  allocatedOrdersPath,
  allocationApprovalText,
  allocationBalanceText,
  allocationRowText,
  directPurchaseCopy,
  formatMinor,
  groupAllocationDraft,
  type PartVendorSummary,
  type PurchaseRequestRecord,
  parseAllocationPreview,
  parseSavedAllocations,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { webPartVendorApi } from "./parts/vendor-api.ts";

const call = createCaller(humFetch, () => null);
const empty = (): AllocationLineDraft => ({ offer: "", units: "", jobs: {} });

export function LivePurchaseAllocations({
  site,
  sources,
  online,
  onBack,
  onSaved,
  refresh,
  loading,
}: {
  site: string;
  sources: PurchaseRequestRecord[];
  online: boolean;
  onBack: () => void;
  onSaved: (id: string) => void;
  refresh: () => void;
  loading: boolean;
}) {
  const [offers, setOffers] = useState<PartVendorSummary[]>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Record<string, AllocationLineDraft[]>>({});
  const [invalid, setInvalid] = useState<AllocationFault>();
  const [review, setReview] = useState<{
    body: AllocationBatch;
    value: AllocationPreview;
  }>();
  const batch = useRef<{ key: string; id: string } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const parts = JSON.stringify([
    ...new Set(
      sources.flatMap((source) => (source.part_id ? [source.part_id] : [])),
    ),
  ]);
  const versions = JSON.stringify(
    sources.map(({ id, version, allocation_remaining }) => [
      id,
      version,
      allocation_remaining,
    ]),
  );
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    void Promise.all(
      (JSON.parse(parts) as string[]).map((part) =>
        webPartVendorApi(site, part).offers(controller.signal),
      ),
    ).then((answers) => {
      if (controller.signal.aborted) return;
      setOffers(
        answers.every((answer) => answer.ok)
          ? answers.flatMap((answer) => (answer.ok ? answer.value.vendors : []))
          : undefined,
      );
      setFailed(answers.some((answer) => !answer.ok));
    });
    return () => controller.abort();
  }, [parts, site, attempt, online]);
  useEffect(() => {
    if (!online) setOffers(undefined);
    return () => {
      request.current?.abort();
      request.current = undefined;
      setBusy(false);
    };
  }, [versions, online]);
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    if (invalid)
      pane.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [invalid]);
  const fields = (id: string) => draft[id] ?? [empty()];
  function setFields(id: string, rows: AllocationLineDraft[]) {
    setDraft((current) => ({ ...current, [id]: rows }));
    setInvalid(undefined);
    setFailed(false);
  }
  async function submit() {
    if (
      !online ||
      loading ||
      request.current ||
      !offers?.length ||
      !sources.length
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    setBusy(true);
    try {
      if (review) {
        const result = await call(
          allocatedOrdersPath(site),
          {
            method: "POST",
            body: { ...review.body, review_token: review.value.token },
            signal: controller.signal,
          },
          parseSavedAllocations,
        );
        if (controller.signal.aborted) return;
        if (result.ok) onSaved(result.value.orders[0]?.id ?? "");
        else setFailed(true);
        return;
      }
      const grouped = groupAllocationDraft(
        sources,
        draft,
        new Map(offers.map((offer) => [offer.id, offer.vendor_id])),
      );
      if ("invalid" in grouped) {
        setInvalid(grouped);
        return;
      }
      const key = JSON.stringify(grouped.orders);
      if (batch.current?.key !== key)
        batch.current = { key, id: crypto.randomUUID() };
      const body = { batch_id: batch.current.id, orders: grouped.orders };
      const result = await call(
        `${allocatedOrdersPath(site)}/preview`,
        { method: "POST", body, signal: controller.signal },
        parseAllocationPreview,
      );
      if (controller.signal.aborted) return;
      if (result.ok) setReview({ body, value: result.value });
      else setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }
  return (
    <section
      ref={pane}
      className="parts-detail-pane purchase-detail purchase-stack purchase-allocation"
    >
      <button
        type="button"
        className="purchase-link"
        disabled={busy}
        onClick={() => (review ? setReview(undefined) : onBack())}
      >
        {w.back}
      </button>
      <h2 className="hum-type-title-page">
        {review ? w.reviewOrders : sources.length > 1 ? w.combine : w.split}
      </h2>
      {online && !loading && sources.length === 0 && (
        <p role="alert">{w.denied}</p>
      )}
      {!online && <p role="status">{w.live}</p>}
      {failed && (
        <div role="alert">
          <p>{w.allocationRefresh}</p>
          <button
            className="hum-btn"
            type="button"
            onClick={() => {
              setReview(undefined);
              setOffers(undefined);
              setFailed(false);
              setAttempt((n) => n + 1);
              refresh();
            }}
          >
            {w.refreshRequests}
          </button>
        </div>
      )}
      {loading || (!offers && !failed && online) ? (
        <div role="status" className="purchase-section">
          {w.loadingOffers}
          <div aria-hidden="true" className="purchase-allocation-loading">
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
            <span className="hum-skeleton" />
          </div>
        </div>
      ) : null}
      {online && !loading && offers?.length === 0 && <p>{w.noOffers}</p>}
      {review && online && sources.length > 0 && (
        <p role="status">
          {w.total} ·{" "}
          {formatMinor(
            review.value.preview.reduce(
              (sum, order) => sum + BigInt(order.total_minor),
              0n,
            ),
          )}{" "}
          {review.value.preview[0]?.currency}
        </p>
      )}
      {review && online && sources.length > 0
        ? review.value.preview.map((order) => (
            <section key={order.vendor_id} className="purchase-section">
              <h3>
                {
                  offers?.find((offer) => offer.vendor_id === order.vendor_id)
                    ?.vendor_name
                }
              </h3>
              <p>
                {formatMinor(BigInt(order.total_minor))} {order.currency} ·{" "}
                {allocationApprovalText(order)}
              </p>
              {order.lines.map((line) => {
                const source = sources.find(({ id }) => id === line.request_id);
                const destination = source?.destination;
                return (
                  <div key={line.request_id}>
                    <strong>
                      {source?.code ? (
                        <>
                          <span className="wo-code">{source.code}</span> ·{" "}
                          {source.part_name}
                        </>
                      ) : (
                        source?.part_name
                      )}
                    </strong>
                    {destination && (
                      <p>
                        {directPurchaseCopy.label(destination.line_kind)} ·{" "}
                        {purchaseDestinationLabel(destination)}
                      </p>
                    )}
                    <p>
                      {w.assigned} {line.units} · {w.packs}{" "}
                      {line.terms.packs ?? w.unknown} ·{" "}
                      {destination ? w.units : w.stockUnits}{" "}
                      {line.terms.stock_units} · {w.packExcess}{" "}
                      {line.terms.stock_units - line.units}
                    </p>
                    <p>
                      {w.expected} {line.terms.expected_date ?? "–"} ·{" "}
                      {line.terms.total_cost} {order.currency}
                    </p>
                  </div>
                );
              })}
            </section>
          ))
        : sources.map((source) => (
            <section key={source.id} className="purchase-section">
              <h3>
                {source.code ? (
                  <>
                    <span className="wo-code">{source.code}</span> ·{" "}
                    {source.part_name}
                  </>
                ) : (
                  source.part_name
                )}
              </h3>
              {source.destination && (
                <p>
                  {directPurchaseCopy.label(source.destination.line_kind)} ·{" "}
                  {purchaseDestinationLabel(source.destination)}
                </p>
              )}
              <p>
                {w.requested} {source.terms.stock_units} ·{" "}
                {allocationBalanceText(source, fields(source.id))}
              </p>
              {!source.allocation_remaining && <p>{w.noBalance}</p>}
              {fields(source.id).map((row, index, all) => {
                function update(next: AllocationLineDraft) {
                  setFields(
                    source.id,
                    all.map((field, i) => (i === index ? next : field)),
                  );
                }
                const error = (field: string) =>
                  invalid?.invalid === source.id &&
                  invalid.row === index &&
                  invalid.field === field
                    ? w.allocationError
                    : null;
                return (
                  <fieldset
                    key={index}
                    className="purchase-entry-row"
                    disabled={busy || !online || !source.allocation_remaining}
                  >
                    <Row label={w.vendor} error={error("offer")}>
                      {(control) => (
                        <select
                          {...control}
                          className="hum-input at-input"
                          value={row.offer}
                          onChange={(e) =>
                            update({ ...row, offer: e.currentTarget.value })
                          }
                        >
                          <option value="">{w.vendor}</option>
                          {offers
                            ?.filter(
                              (offer) =>
                                offer.part_id === source.part_id &&
                                offer.last_price !== null,
                            )
                            .map((offer) => (
                              <option key={offer.id} value={offer.id}>
                                {offer.vendor_name}
                              </option>
                            ))}
                        </select>
                      )}
                    </Row>
                    <Row label={w.units} error={error("units")}>
                      {(control) => (
                        <input
                          {...control}
                          className="hum-input at-input"
                          inputMode="numeric"
                          value={row.units}
                          onChange={(e) =>
                            update({ ...row, units: e.currentTarget.value })
                          }
                        />
                      )}
                    </Row>
                    {source.allocation_jobs?.map((job) => (
                      <Row
                        key={job.work_order_id}
                        label={`${purchaseJobLabel(job)} · ${w.jobUnits} ${job.units}`}
                        error={error(job.work_order_id)}
                      >
                        {(control) => (
                          <input
                            {...control}
                            className="hum-input at-input"
                            inputMode="numeric"
                            value={row.jobs[job.work_order_id] ?? ""}
                            onChange={(e) =>
                              update({
                                ...row,
                                jobs: {
                                  ...row.jobs,
                                  [job.work_order_id]: e.currentTarget.value,
                                },
                              })
                            }
                          />
                        )}
                      </Row>
                    ))}
                    {allocationRowText(
                      row,
                      sources.flatMap(({ id }) => fields(id)),
                      offers ?? [],
                      Boolean(source.destination),
                    ).map((text) => (
                      <p key={text}>{text}</p>
                    ))}
                    {all.length > 1 && (
                      <button
                        type="button"
                        className="purchase-link"
                        onClick={() =>
                          setFields(
                            source.id,
                            all.filter((_, i) => i !== index),
                          )
                        }
                      >
                        {w.discard}
                      </button>
                    )}
                  </fieldset>
                );
              })}
              <button
                type="button"
                className="purchase-link"
                disabled={busy || !online || !source.allocation_remaining}
                onClick={() =>
                  setFields(source.id, [...fields(source.id), empty()])
                }
              >
                {w.addVendor}
              </button>
            </section>
          ))}
      <button
        type="button"
        className="hum-btn"
        disabled={
          !online || loading || busy || !offers?.length || !sources.length
        }
        onClick={() => void submit()}
      >
        {review ? w.saveOrders : w.reviewOrders}
      </button>
    </section>
  );
}
