import {
  dayIn,
  directPurchaseCopy as direct,
  MAX_PURCHASE_UNITS,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseLineKind,
  type PurchaseOrderRecord,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  parsePurchasePreview,
  parsePurchaseResponse,
  purchaseLineKinds,
  purchaseProjectionText,
  purchaseRequestsPath,
  purchaseTerms,
  type ReplenishmentSuggestion,
  replenishmentRows,
  replenishmentWords,
  type ShortagePurchase,
  type StoreroomSummary,
  shortagePurchaseWords,
  stockTargetWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { useModalDialog } from "./modal-dialog.ts";
import { PurchaseRecordTerms } from "./Purchases.tsx";
import { AddBinDialog } from "./parts/PartDialogs.tsx";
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
  suggestion,
  alertId,
  shortage,
  renderAddBin,
  offline = false,
  onOpenRequest,
  onOpenJob,
}: {
  site: { id: string; currency: string; time_zone: string };
  parts: PartsApi;
  jobs: WorkOrdersApi | undefined;
  record: PurchaseRequestRecord | undefined;
  before: PurchaseOrderRecord | undefined;
  onSave: (record: PurchaseRequestRecord) => void;
  onCancel: () => void;
  suggestion?: ReplenishmentSuggestion | undefined;
  alertId?: string | undefined;
  shortage?: ShortagePurchase;
  renderAddBin?: (part: PartSummary, refresh: () => void) => ReactNode;
  offline?: boolean;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [availableJobs, setAvailableJobs] = useState<
    Pick<WorkOrder, "id" | "code" | "title">[]
  >([]);
  const [kind, setKind] = useState<PurchaseLineKind>(
    record?.destination?.line_kind ?? "stock",
  );
  const [destinationWork, setDestinationWork] = useState(
    record?.destination?.work_order_id ?? "",
  );
  const [work, setWork] = useState<Record<string, string>>({});
  const [part, setPart] = useState(
    record?.part_id ?? suggestion?.part_id ?? shortage?.partId ?? "",
  );
  const [bin, setBin] = useState(
    record?.part_bin_id ?? suggestion?.part_bin_id ?? "",
  );
  const [vendor, setVendor] = useState("");
  const [offers, setOffers] = useState<readonly PartVendorSummary[]>([]);
  const [units, setUnits] = useState(
    before
      ? String(before.terms.stock_units)
      : suggestion?.moreToRequest
        ? String(Math.ceil(suggestion.moreToRequest))
        : "",
  );
  const coverageSource = alertId
    ? { alert_id: alertId }
    : shortage
      ? { pm_work_order_id: shortage.workOrderId }
      : null;
  const coveredDraft = coverageSource !== null;
  const [catalogueReady, setCatalogueReady] = useState(false);
  const [date, setDate] = useState(before?.terms.expected_date ?? "");
  const [failed, setFailed] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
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
    const read = shortage
      ? parts
          .detail(site.id, shortage.partId)
          .then((result) =>
            result.ok
              ? { ...result, value: { parts: [result.value.part] } }
              : result,
          )
      : parts.listParts(site.id);
    void read.then((answer) => {
      if (!current) return;
      if (answer.ok) {
        setCatalogue(answer.value.parts);
        setCatalogueReady(true);
      } else setFailed(true);
    });
    void jobs?.list(site.id).then((answer) => {
      if (current && answer.ok) setAvailableJobs(answer.value.work_orders);
    });
    return () => {
      current = false;
    };
  }, [site.id, parts, jobs, before, shortage, attempt]);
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

  const partRow = catalogue.find((row) => row.id === part);
  const placements = partRow?.storerooms.flatMap((row) => row.bins) ?? [];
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
  const destination =
    kind === "stock"
      ? undefined
      : { line_kind: kind, work_order_id: destinationWork, part_id: part };
  const hasDestination = destination
    ? Boolean(destinationWork && part)
    : Boolean(bin);
  const previewKey = JSON.stringify([
    kind,
    destinationWork,
    part,
    bin,
    vendor,
    quantity,
    alertId,
    shortage?.workOrderId,
    attempt,
    offline,
  ]);
  useEffect(() => {
    if (
      before ||
      offline ||
      !hasDestination ||
      !vendor ||
      (!coveredDraft &&
        (!Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_PURCHASE_UNITS))
    )
      return;
    const abort = new AbortController();
    void call(
      `${purchaseRequestsPath(site.id)}/${destination ? "direct-preview" : "preview"}`,
      {
        method: "POST",
        body: {
          ...(destination ? { destination } : { part_bin_id: bin }),
          part_vendor_id: vendor,
          ...(coverageSource ?? { units: quantity }),
        },
        signal: abort.signal,
      },
      parsePurchasePreview,
    ).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.ok) setLivePreview({ key: previewKey, value: answer.value });
      else setFailed(true);
    });
    return () => abort.abort();
  }, [
    site.id,
    bin,
    vendor,
    quantity,
    kind,
    destinationWork,
    part,
    hasDestination,
    previewKey,
    before,
    alertId,
    shortage,
    coveredDraft,
    offline,
  ]);
  const verified = livePreview?.key === previewKey ? livePreview.value : null;
  const reviewed = verified?.replenishment;
  const currentSuggestion = reviewed?.suggestion ?? suggestion;
  const matchingRequest = currentSuggestion?.matching_request_id;
  const stockUnit = catalogue.find((row) => row.id === part)?.stock_unit ?? "";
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
    if (
      offline ||
      !preview ||
      !hasDestination ||
      (!destination && !validJobs) ||
      busy ||
      (coveredDraft && !reviewed?.review_token)
    )
      return;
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
                ...(destination ? { destination } : { part_bin_id: bin }),
                part_vendor_id: vendor,
                units: reviewed?.units ?? quantity,
                jobs: destination || coveredDraft ? [] : links,
                ...(coverageSource &&
                  reviewed?.review_token && {
                    replenishment: {
                      ...coverageSource,
                      review_token: reviewed.review_token,
                    },
                  }),
              },
            },
            (value) => parsePurchaseResponse(value, site.id),
          );
    if (abort.signal.aborted) return;
    setWrite(null);
    setBusy(false);
    if (answer.ok) onSave(answer.value);
    else if (coveredDraft) {
      setRefreshRequired(true);
      retry((current) => current + 1);
    } else setFailed(true);
  }

  return (
    <form
      className="purchase-record purchase-detail purchase-stack"
      onSubmit={save}
    >
      <h2 className="hum-type-title-page">{before ? w.edit : w.newRequest}</h2>
      {offline && <p role="status">{replenishmentWords.offline()}</p>}
      {refreshRequired && <p role="status">{replenishmentWords.refresh()}</p>}
      {shortage && !currentSuggestion && <p>{shortage.job}</p>}
      {shortage && catalogueReady && placements.length === 0 && (
        <div role="status">
          <p>{shortagePurchaseWords.noBin()}</p>
          {partRow && renderAddBin ? (
            renderAddBin(partRow, () => retry((n) => n + 1))
          ) : (
            <p>{shortagePurchaseWords.askForBin()}</p>
          )}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={offline || busy}
            onClick={() => retry((n) => n + 1)}
          >
            {shortagePurchaseWords.refreshBins()}
          </button>
        </div>
      )}
      {currentSuggestion && (
        <dl>
          {replenishmentRows(currentSuggestion).map(([label, amount]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {stockTargetWords.value(
                  amount ?? null,
                  catalogue.find((row) => row.id === part)?.stock_unit ?? "",
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {currentSuggestion?.moreToRequest === 0 && (
        <p>{replenishmentWords.covered()}</p>
      )}
      {matchingRequest && onOpenRequest && (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={offline}
          onClick={() => onOpenRequest(matchingRequest)}
        >
          {replenishmentWords.matchingRequest()}
        </button>
      )}
      {currentSuggestion?.jobs.map((job) => (
        <button
          key={job.work_order_id}
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={offline || !onOpenJob}
          onClick={() => onOpenJob?.(job.work_order_id)}
        >
          {job.label} · {stockTargetWords.value(job.units, stockUnit)}
        </button>
      ))}
      {!before && (
        <>
          {!coveredDraft && (
            <label className="parts-field">
              {direct.lineKind}
              <select
                value={kind}
                disabled={busy || offline}
                onChange={(event) =>
                  setKind(event.target.value as PurchaseLineKind)
                }
              >
                {purchaseLineKinds.map((value) => (
                  <option key={value} value={value}>
                    {direct.label(value)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="parts-field">
            {w.part}
            <select
              value={part}
              disabled={
                busy || suggestion !== undefined || shortage !== undefined
              }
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
          {destination ? (
            <label className="parts-field">
              {direct.workDestination}
              <select
                value={destinationWork}
                required
                disabled={busy}
                onChange={(event) => setDestinationWork(event.target.value)}
              >
                <option value="">{w.job}</option>
                {availableJobs
                  .filter((job) => job.code)
                  .map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.code} · {job.title}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <label className="parts-field">
              {w.bin}
              <select
                value={bin}
                disabled={busy || suggestion !== undefined}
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
          )}
        </>
      )}
      <label className="parts-field">
        {w.vendor}
        <select
          value={vendor}
          required={!before}
          disabled={busy}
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
          value={
            reviewed
              ? String(reviewed.units)
              : shortage
                ? String(shortage.units)
                : units
          }
          readOnly={coveredDraft}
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
      {!before && !destination && !coveredDraft && availableJobs.length > 0 && (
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
          {purchaseProjectionText(
            verified.projection,
            verified.replenishment?.suggestion.maximum,
          )}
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
        {currentSuggestion?.moreToRequest !== 0 && (
          <button
            type="submit"
            className="hum-btn"
            disabled={
              offline ||
              busy ||
              !preview ||
              !hasDestination ||
              (!destination && !validJobs) ||
              (coveredDraft && !reviewed?.review_token)
            }
          >
            {before ? w.save : w.submit}
          </button>
        )}
      </footer>
    </form>
  );
}

export function ShortagePurchaseDialog({
  site,
  parts,
  shortage,
  offline,
  mayPlace,
  onCancel,
  onSaved,
  onSignedOut,
  onOpenRequest,
}: {
  site: { id: string; name: string; currency: string; time_zone: string };
  parts: PartsApi;
  shortage: ShortagePurchase;
  offline: boolean;
  mayPlace: boolean;
  onCancel: () => void;
  onSaved: (message: string) => void;
  onSignedOut: () => void;
  onOpenRequest: ((id: string) => void) | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [placement, setPlacement] = useState<{
    part: PartSummary;
    refresh: () => void;
    rooms: readonly StoreroomSummary[];
  } | null>(null);
  const [loadingBins, setLoadingBins] = useState(false);
  const [binError, setBinError] = useState(false);
  const read = useRef<AbortController | null>(null);
  useEffect(() => () => read.current?.abort(), []);
  useModalDialog(ref);
  async function addBin(part: PartSummary, refresh: () => void) {
    const pending = new AbortController();
    read.current = pending;
    setLoadingBins(true);
    setBinError(false);
    const result = await parts.listStorerooms(site.id);
    if (pending.signal.aborted) return;
    setLoadingBins(false);
    if (result.ok)
      setPlacement({ part, refresh, rooms: result.value.storerooms });
    else if (
      result.error.error === "signed_out" ||
      result.error.error === "session_ended"
    )
      onSignedOut();
    else setBinError(true);
  }
  return (
    <dialog
      ref={ref}
      className="parts-dialog purchase-shortage-dialog"
      aria-label={w.newRequest}
      onCancel={(event) => event.preventDefault()}
    >
      <LivePurchaseDraft
        site={site}
        parts={parts}
        jobs={undefined}
        record={undefined}
        before={undefined}
        shortage={shortage}
        offline={offline}
        onCancel={onCancel}
        onSave={() => {
          onSaved(w.saved);
          onCancel();
        }}
        onOpenRequest={onOpenRequest}
        {...(mayPlace && {
          renderAddBin: (part: PartSummary, refresh: () => void) => (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={offline || loadingBins}
              onClick={() => void addBin(part, refresh)}
            >
              {shortagePurchaseWords.addBin()}
            </button>
          ),
        })}
      />
      {binError && <p role="alert">{w.conflict}</p>}
      {placement && mayPlace && !offline && (
        <AddBinDialog
          siteId={site.id}
          siteName={site.name}
          part={placement.part}
          storerooms={placement.rooms}
          api={parts}
          online={!offline}
          onSignedOut={onSignedOut}
          onClose={() => setPlacement(null)}
          onSaved={() => {
            placement.refresh();
            setPlacement(null);
          }}
        />
      )}
    </dialog>
  );
}
