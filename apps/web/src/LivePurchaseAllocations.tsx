import { t } from "@hum/i18n/web";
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
import { Select } from "@/select.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import {
  PurchaseFoot,
  PurchaseHead,
  PurchaseLines,
  PurchasePanel,
} from "./PurchaseRecordParts.tsx";
import { webPartVendorApi } from "./parts/vendor-api.ts";
import { purchaseDay, purchaseLine } from "./purchase-record.ts";
import { changed, focusFirstWrong } from "./shell/field-check.ts";
import { SkeletonLines, TryAgain } from "./shell/States.tsx";
import { useLeaveAsk } from "./shell/useLeaveAsk.tsx";

const call = createCaller(humFetch, () => null);
const empty = (): AllocationLineDraft => ({ offer: "", units: "", jobs: {} });

function AllocationRow({
  source,
  row,
  rows,
  offers,
  fault,
  locked,
  onChange,
  onDiscard,
}: {
  source: PurchaseRequestRecord;
  row: AllocationLineDraft;
  rows: AllocationLineDraft[];
  offers: PartVendorSummary[];
  fault: AllocationFault["field"] | undefined;
  locked: boolean;
  onChange: (next: AllocationLineDraft) => void;
  onDiscard: (() => void) | undefined;
}) {
  const error = (field: string) => (fault === field ? w.allocationError : null);
  return (
    <fieldset className="purchase-entry-row" disabled={locked}>
      <Row label={w.vendor} error={error("offer")}>
        {(control) => (
          <Select
            {...control}
            disabled={locked}
            value={row.offer}
            onChange={(e) => onChange({ ...row, offer: e.target.value })}
          >
            <option value="">{w.vendor}</option>
            {offers
              .filter(
                (offer) =>
                  offer.part_id === source.part_id && offer.last_price !== null,
              )
              .map((offer) => (
                <option key={offer.id} value={offer.id}>
                  {offer.vendor_name}
                </option>
              ))}
          </Select>
        )}
      </Row>
      <Row label={w.units} error={error("units")}>
        {(control) => (
          <input
            {...control}
            className="hum-input at-input"
            inputMode="numeric"
            value={row.units}
            onChange={(e) => onChange({ ...row, units: e.currentTarget.value })}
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
                onChange({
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
      {allocationRowText(row, rows, offers, Boolean(source.destination)).map(
        (text) => (
          <p key={text}>{text}</p>
        ),
      )}
      {onDiscard && (
        <button type="button" className="purchase-link" onClick={onDiscard}>
          {w.discard}
        </button>
      )}
    </fieldset>
  );
}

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
    if (invalid) focusFirstWrong(pane.current);
  }, [invalid]);
  const fields = (id: string) => draft[id] ?? [empty()];
  const leave = useLeaveAsk({
    dirty: Object.values(draft).some((rows) => changed(rows, [empty()])),
    onClose: onBack,
  });
  function setFields(id: string, rows: AllocationLineDraft[]) {
    setDraft((current) => ({ ...current, [id]: rows }));
    setInvalid(undefined);
    setFailed(false);
  }
  const reading = online && (loading || (!offers && !failed));
  const stopped = !online
    ? w.live
    : reading
      ? null
      : sources.length === 0
        ? w.denied
        : offers?.length === 0
          ? w.noOffers
          : !review && sources.some((source) => !source.allocation_remaining)
            ? w.noBalance
            : null;
  async function submit() {
    if (stopped || reading || request.current || !offers) return;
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
  const requestName = (source: PurchaseRequestRecord | undefined) =>
    source?.code ? (
      <>
        <span className="wo-code">{source.code}</span> · {source.part_name}
      </>
    ) : (
      source?.part_name
    );
  const destinationText = ({
    destination,
  }: Pick<PurchaseRequestRecord, "destination">) =>
    destination
      ? `${directPurchaseCopy.label(destination.line_kind)} · ${purchaseDestinationLabel(destination)}`
      : null;
  const reviewed = online && sources.length > 0 ? review?.value.preview : null;
  return (
    <div className="purchase-record" aria-busy={busy || undefined}>
      <div className="purchase-scroll">
        <section
          ref={pane}
          className="parts-detail-pane purchase-detail purchase-allocation"
        >
          <PurchaseHead
            back={
              <button
                type="button"
                className="purchase-back"
                disabled={busy}
                onClick={() => (review ? setReview(undefined) : leave.close())}
              >
                {w.back}
              </button>
            }
            title={
              <h2 className="hum-type-title-page">
                {review
                  ? w.reviewOrders
                  : sources.length > 1
                    ? w.combine
                    : w.split}
              </h2>
            }
          />
          {failed && (
            <div className="purchase-problem" role="alert">
              <p>{w.allocationRefresh}</p>
              <TryAgain
                label={w.refreshRequests}
                onClick={() => {
                  setReview(undefined);
                  setOffers(undefined);
                  setFailed(false);
                  setAttempt((n) => n + 1);
                  refresh();
                }}
              />
            </div>
          )}
          {reading && (
            <div className="purchase-panel purchase-loading">
              <SkeletonLines label={w.loadingOffers} />
            </div>
          )}
          {reviewed
            ? reviewed.map((order) => (
                <PurchasePanel
                  key={order.vendor_id}
                  title={
                    offers?.find((offer) => offer.vendor_id === order.vendor_id)
                      ?.vendor_name
                  }
                >
                  <PurchaseLines
                    unitsLabel={t("web.purchases.ordered")}
                    lines={order.lines.map((line) => {
                      const source = sources.find(
                        ({ id }) => id === line.request_id,
                      );
                      return {
                        ...purchaseLine({
                          id: line.request_id,
                          part: [source?.code, source?.part_name]
                            .filter(Boolean)
                            .join(" · "),
                          currency: order.currency,
                          terms: line.terms,
                        }),
                        notes: [
                          (source && destinationText(source)) ?? "",
                          `${w.assigned} ${line.units} · ${w.packExcess} ${line.terms.stock_units - line.units}`,
                          `${w.expected} ${purchaseDay(line.terms.expected_date)}`,
                        ].filter(Boolean),
                      };
                    })}
                    total={`${formatMinor(BigInt(order.total_minor))} ${order.currency}`}
                  />
                  <p className="purchase-panel-body">
                    {allocationApprovalText(order)}
                  </p>
                </PurchasePanel>
              ))
            : sources.map((source) => (
                <PurchasePanel key={source.id} title={requestName(source)}>
                  <div className="purchase-panel-body">
                    {source.destination && <p>{destinationText(source)}</p>}
                    <p>
                      {w.requested} {source.terms.stock_units} ·{" "}
                      {allocationBalanceText(source, fields(source.id))}
                    </p>
                    {!source.allocation_remaining && <p>{w.noBalance}</p>}
                    {source.allocation_remaining
                      ? fields(source.id).map((row, index, all) => (
                          <AllocationRow
                            key={index}
                            source={source}
                            row={row}
                            rows={sources.flatMap(({ id }) => fields(id))}
                            offers={offers ?? []}
                            fault={
                              invalid?.invalid === source.id &&
                              invalid.row === index
                                ? invalid.field
                                : undefined
                            }
                            locked={busy || !online}
                            onChange={(next) =>
                              setFields(
                                source.id,
                                all.map((field, i) =>
                                  i === index ? next : field,
                                ),
                              )
                            }
                            onDiscard={
                              all.length > 1
                                ? () =>
                                    setFields(
                                      source.id,
                                      all.filter((_, i) => i !== index),
                                    )
                                : undefined
                            }
                          />
                        ))
                      : null}
                    {source.allocation_remaining ? (
                      <button
                        type="button"
                        className="purchase-link"
                        disabled={busy || !online}
                        onClick={() =>
                          setFields(source.id, [...fields(source.id), empty()])
                        }
                      >
                        {w.addVendor}
                      </button>
                    ) : null}
                  </div>
                </PurchasePanel>
              ))}
        </section>
      </div>
      <PurchaseFoot
        note={
          <>
            {reviewed && (
              <p role="status">
                {w.total} ·{" "}
                <strong>
                  {formatMinor(
                    reviewed.reduce(
                      (sum, order) => sum + BigInt(order.total_minor),
                      0n,
                    ),
                  )}{" "}
                  {reviewed[0]?.currency}
                </strong>
              </p>
            )}
            {stopped && <p role="status">{stopped}</p>}
          </>
        }
      >
        <button
          type="button"
          className="hum-btn"
          disabled={Boolean(stopped) || reading || busy || !offers}
          aria-busy={busy || undefined}
          onClick={() => void submit()}
        >
          {busy && <span className="hum-spinner" aria-hidden="true" />}
          {review ? w.saveOrders : w.reviewOrders}
        </button>
      </PurchaseFoot>
      {leave.question}
    </div>
  );
}
