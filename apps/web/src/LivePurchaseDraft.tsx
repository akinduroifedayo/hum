import {
  dayIn,
  MAX_PURCHASE_UNITS,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseOrderRecord,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  parsePurchasePreview,
  parsePurchaseResponse,
  purchaseRequestsPath,
  purchaseTerms,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { type FormEvent, useEffect, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { PurchaseRecordTerms } from "./Purchases.tsx";
import { webPartVendorApi } from "./parts/vendor-api.ts";
import type { PartsApi } from "./parts-api.ts";
import type { WorkOrdersApi } from "./work-orders-api.ts";

const call = createCaller(humFetch, () => null);

export function LivePurchaseDraft({
  site,
  parts,
  jobs,
  record,
  before,
  onSave,
  onCancel,
}: {
  site: { id: string; currency: string; time_zone: string };
  parts: PartsApi;
  jobs: WorkOrdersApi | undefined;
  record: PurchaseRequestRecord | undefined;
  before: PurchaseOrderRecord | undefined;
  onSave: (record: PurchaseRequestRecord) => void;
  onCancel: () => void;
}) {
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [availableJobs, setAvailableJobs] = useState<
    Pick<WorkOrder, "id" | "code" | "title">[]
  >([]);
  const [work, setWork] = useState<Record<string, string>>({});
  const [part, setPart] = useState(record?.part_id ?? "");
  const [bin, setBin] = useState(record?.part_bin_id ?? "");
  const [vendor, setVendor] = useState("");
  const [offers, setOffers] = useState<readonly PartVendorSummary[]>([]);
  const [units, setUnits] = useState(
    before ? String(before.terms.stock_units) : "",
  );
  const [date, setDate] = useState(before?.terms.expected_date ?? "");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [livePreview, setLivePreview] = useState<{
    key: string;
    value: PurchaseRequestPreview;
  }>();
  const [write, setWrite] = useState<AbortController | null>(null);
  useEffect(() => () => write?.abort(), [write]);
  useEffect(() => {
    if (before) return;
    let current = true;
    void parts.listParts(site.id).then((answer) => {
      if (!current) return;
      if (answer.ok) setCatalogue(answer.value.parts);
      else setFailed(true);
    });
    void jobs?.list(site.id).then((answer) => {
      if (current && answer.ok) setAvailableJobs(answer.value.work_orders);
    });
    return () => {
      current = false;
    };
  }, [site.id, parts, jobs, before, attempt]);
  useEffect(() => {
    if (!part) return;
    const abort = new AbortController();
    void webPartVendorApi(site.id, part)
      .offers(abort.signal)
      .then((answer) => {
        if (abort.signal.aborted) return;
        if (answer.ok) setOffers(answer.value.vendors);
        else setFailed(true);
      });
    return () => abort.abort();
  }, [site.id, part, attempt]);

  const placements =
    catalogue
      .find((row) => row.id === part)
      ?.storerooms.flatMap((row) => row.bins) ?? [];
  const liveOffer = offers.find((offer) => offer.id === vendor);
  const offer =
    liveOffer && liveOffer.last_price !== null
      ? { ...liveOffer, last_price: liveOffer.last_price }
      : before && !vendor
        ? {
            ...before.terms,
            last_price: before.terms.pack_price,
            lead_time_days: before.lead_days,
          }
        : null;
  const quantity = /^\d+$/.test(units) ? Number(units) : 0;
  const terms =
    offer &&
    purchaseTerms(offer, quantity, dayIn(site.time_zone, new Date()), !before);
  const links = Object.entries(work)
    .filter(([, value]) => value !== "")
    .map(([id, value]) => ({
      work_order_id: id,
      units: /^\d+$/.test(value) ? Number(value) : 0,
    }));
  const validJobs =
    links.every(({ units }) => units > 0 && units <= MAX_PURCHASE_UNITS) &&
    links.reduce((sum, job) => sum + job.units, 0) <= quantity;
  const previewKey = JSON.stringify([bin, vendor, quantity]);
  useEffect(() => {
    if (
      before ||
      !bin ||
      !vendor ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_PURCHASE_UNITS
    )
      return;
    const abort = new AbortController();
    void call(
      `${purchaseRequestsPath(site.id)}/preview`,
      {
        method: "POST",
        body: { part_bin_id: bin, part_vendor_id: vendor, units: quantity },
        signal: abort.signal,
      },
      parsePurchasePreview,
    ).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.ok) setLivePreview({ key: previewKey, value: answer.value });
      else setFailed(true);
    });
    return () => abort.abort();
  }, [site.id, bin, vendor, quantity, previewKey, before, attempt]);
  const verified = livePreview?.key === previewKey ? livePreview.value : null;
  const quoteTerms = before ? terms : verified?.terms;
  const preview =
    quoteTerms &&
    offer &&
    ({
      id: before?.id ?? "",
      site_id: site.id,
      version: before?.version ?? 0,
      part:
        before?.part ?? catalogue.find((row) => row.id === part)?.name ?? "",
      vendor: liveOffer?.vendor_name ?? before?.vendor ?? "",
      status: before?.status ?? "pending",
      currency: site.currency,
      lead_days: offer.lead_time_days,
      terms: {
        ...quoteTerms,
        expected_date:
          before && (!vendor || date !== (before.terms.expected_date ?? ""))
            ? date || null
            : quoteTerms.expected_date,
      },
    } satisfies PurchaseOrderRecord);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!preview || !bin || !validJobs || busy) return;
    const abort = new AbortController();
    setWrite(abort);
    setBusy(true);
    setFailed(false);
    const root = purchaseRequestsPath(site.id);
    const answer =
      before && record
        ? await call(
            `${root}/${encodeURIComponent(record.id)}/order`,
            {
              method: "PATCH",
              signal: abort.signal,
              body: {
                version: before.version,
                units: quantity,
                ...(vendor && { part_vendor_id: vendor }),
                ...(date !== (before.terms.expected_date ?? "") && {
                  expected_date: date || null,
                }),
              },
            },
            (value) => parsePurchaseResponse(value, site.id, record.id),
          )
        : await call(
            root,
            {
              method: "POST",
              signal: abort.signal,
              body: {
                part_bin_id: bin,
                part_vendor_id: vendor,
                units: quantity,
                jobs: links,
              },
            },
            (value) => parsePurchaseResponse(value, site.id),
          );
    if (abort.signal.aborted) return;
    setWrite(null);
    setBusy(false);
    if (answer.ok) onSave(answer.value);
    else setFailed(true);
  }

  return (
    <form
      className="purchase-record purchase-detail purchase-stack"
      onSubmit={save}
    >
      <h2 className="hum-type-title-page">{before ? w.edit : w.newRequest}</h2>
      {!before && (
        <>
          <label className="parts-field">
            {w.part}
            <select
              value={part}
              required
              onChange={(event) => {
                setPart(event.target.value);
                setBin("");
                setVendor("");
                setOffers([]);
              }}
            >
              <option value="">{w.part}</option>
              {catalogue.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="parts-field">
            {w.bin}
            <select
              value={bin}
              required
              onChange={(event) => setBin(event.target.value)}
            >
              <option value="">{w.bin}</option>
              {placements.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.storeroom_name} · {item.bin_name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className="parts-field">
        {w.vendor}
        <select
          value={vendor}
          required={!before}
          onChange={(event) => setVendor(event.target.value)}
        >
          <option value="">{before?.vendor ?? w.vendor}</option>
          {offers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.vendor_name}
              {item.is_preferred ? ` · ${w.preferred}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="parts-field">
        {w.units}
        <input
          inputMode="numeric"
          value={units}
          onChange={(event) => setUnits(event.target.value)}
          required
        />
      </label>
      {before && (
        <label className="parts-field">
          {w.expected}
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
      )}
      {!before && availableJobs.length > 0 && (
        <details>
          <summary>{w.job}</summary>
          {availableJobs.map((job) => (
            <label className="parts-field" key={job.id}>
              {job.code ?? job.title} · {w.jobUnits}
              <input
                inputMode="numeric"
                value={work[job.id] ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  setWork((current) => ({ ...current, [job.id]: value }));
                }}
              />
            </label>
          ))}
        </details>
      )}
      {verified?.demand && (
        <p>
          {w.need} · {verified.demand.needed} / {w.pending} ·{" "}
          {verified.demand.pending} / {w.remaining} ·{" "}
          {verified.demand.remaining}
        </p>
      )}
      {verified?.projection && (
        <p>
          {w.projected} · {verified.projection.projected_available} / {w.excess}{" "}
          · {verified.projection.excess_over_maximum}
        </p>
      )}
      {preview && (
        <PurchaseRecordTerms
          quote={preview}
          approved={before?.status === "approved" ? before : null}
        />
      )}
      {failed && (
        <div role="alert">
          {w.conflict}
          <button
            type="button"
            className="purchase-link"
            onClick={() => {
              setFailed(false);
              retry((n) => n + 1);
            }}
          >
            {w.retry}
          </button>
        </div>
      )}
      <footer className="purchase-actions purchase-line">
        <strong>
          {w.total} ·{" "}
          {preview ? `${preview.terms.total_cost} ${site.currency}` : w.unknown}
        </strong>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {w.cancel}
        </button>
        <button
          type="submit"
          className="hum-btn"
          disabled={busy || !preview || !bin || !validJobs}
        >
          {before ? w.save : w.submit}
        </button>
      </footer>
    </form>
  );
}
