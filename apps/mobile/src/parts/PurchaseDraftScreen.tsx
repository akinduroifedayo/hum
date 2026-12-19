import {
  dayIn,
  directPurchaseCopy as direct,
  MAX_PURCHASE_UNITS,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseLineKind,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  purchaseLineKinds,
  purchaseProjectionText,
  purchaseTerms,
  type ReplenishmentSuggestion,
  replenishmentRows,
  replenishmentWords,
  type ShortagePurchase,
  shortagePurchaseWords,
  stockTargetWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type { PartsApi } from "./api.ts";
import {
  PurchaseChoice,
  PurchaseDateField,
  PurchaseField,
  PurchaseQuoteView,
} from "./PurchaseFixtureScreen.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as ui,
} from "./vendor-controls.tsx";

export function PurchaseDraftScreen({
  api,
  parts,
  jobs,
  site,
  record,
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
  api: PhonePurchases;
  parts: PartsApi;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title">[];
  site: { id: string; timeZone: string };
  record: PurchaseRequestRecord | null;
  onSave: (next: PurchaseRequestRecord) => void;
  onCancel: () => void;
  suggestion?: ReplenishmentSuggestion | undefined;
  alertId?: string | undefined;
  shortage?: ShortagePurchase;
  renderAddBin?: (part: PartSummary, refresh: () => void) => ReactNode;
  offline?: boolean;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const { id: siteId, timeZone } = site;
  const before = record?.order;
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [part, setPart] = useState(
    record?.part_id ?? suggestion?.part_id ?? shortage?.partId ?? "",
  );
  const [bin, setBin] = useState(
    record?.part_bin_id ?? suggestion?.part_bin_id ?? "",
  );
  const [kind, setKind] = useState<PurchaseLineKind>(
    record?.destination?.line_kind ?? "stock",
  );
  const [destinationWork, setDestinationWork] = useState(
    record?.destination?.work_order_id ?? "",
  );
  const [vendor, setVendor] = useState("");
  const [offers, setOffers] = useState<{
    part: string;
    rows: readonly PartVendorSummary[];
  }>();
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
  const [links, setLinks] = useState<Record<string, string>>({});
  const [showJobs, setShowJobs] = useState(false);
  const [preview, setPreview] = useState<{
    key: string;
    value: PurchaseRequestPreview;
  }>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);
  useEffect(() => () => writing.current?.abort(), []);
  useEffect(() => {
    if (before) return;
    let current = true;
    const read = shortage
      ? parts
          .detail(siteId, shortage.partId)
          .then((result) =>
            result.kind === "ok"
              ? { ...result, value: { parts: [result.value.part] } }
              : result,
          )
      : parts.listParts(siteId);
    void read.then((result) => {
      if (!current) return;
      if (result.kind === "ok") {
        setCatalogue(result.value.parts);
        setCatalogueReady(true);
      } else setError(w.conflict);
    });
    return () => {
      current = false;
    };
  }, [parts, siteId, before, shortage, attempt]);
  useEffect(() => {
    if (!part) return;
    const controller = new AbortController();
    void parts
      .partVendors(siteId, part)
      .offers(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.ok) setOffers({ part, rows: result.value.vendors });
        else setError(w.conflict);
      });
    return () => controller.abort();
  }, [parts, siteId, part, attempt]);
  const quantity = /^\d+$/.test(units) ? Number(units) : 0;
  const validUnits = quantity > 0 && quantity <= MAX_PURCHASE_UNITS;
  const destination =
    kind === "stock"
      ? undefined
      : { line_kind: kind, work_order_id: destinationWork, part_id: part };
  const hasDestination = destination
    ? Boolean(destinationWork && part)
    : Boolean(bin);
  const key = JSON.stringify([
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
      (!coveredDraft && !validUnits)
    )
      return;
    const controller = new AbortController();
    const read = destination
      ? api.previewDirect(
          siteId,
          {
            destination,
            part_bin_id: null,
            part_vendor_id: vendor,
            units: quantity,
            jobs: [],
          },
          controller.signal,
        )
      : api.preview(
          siteId,
          {
            part_bin_id: bin,
            part_vendor_id: vendor,
            ...(coverageSource ?? { units: quantity }),
          },
          controller.signal,
        );
    void read.then((answer) => {
      if (controller.signal.aborted) return;
      if (answer.kind === "ok") setPreview({ key, value: answer.value });
      else setError(w.conflict);
    });
    return () => controller.abort();
  }, [
    api,
    before,
    bin,
    vendor,
    quantity,
    kind,
    destinationWork,
    part,
    hasDestination,
    validUnits,
    siteId,
    key,
    alertId,
    shortage,
    coveredDraft,
    offline,
  ]);
  const offerRows = offers?.part === part ? offers.rows : [];
  const offer = offerRows.find((item) => item.id === vendor);
  const pricedOffer =
    offer && offer.last_price !== null
      ? { ...offer, last_price: offer.last_price }
      : null;
  const estimate =
    pricedOffer ??
    (before && !vendor
      ? { ...before.terms, last_price: before.terms.pack_price }
      : null);
  const amended =
    before && validUnits && estimate
      ? purchaseTerms(estimate, quantity, dayIn(timeZone, new Date()), false)
      : null;
  const verified = !before && preview?.key === key ? preview.value : null;
  const reviewed = verified?.replenishment;
  const currentSuggestion = reviewed?.suggestion ?? suggestion;
  const matchingRequest = currentSuggestion?.matching_request_id;
  const terms = amended
    ? {
        ...amended,
        expected_date:
          vendor && date === (before?.terms.expected_date ?? "")
            ? amended.expected_date
            : date || null,
      }
    : verified?.terms;
  const partRow = catalogue.find((item) => item.id === part);
  const placements = partRow?.storerooms.flatMap((room) => room.bins) ?? [];
  const jobUnits = Object.entries(links)
    .filter(([, value]) => value !== "")
    .map(([work_order_id, value]) => ({
      work_order_id,
      units: /^\d+$/.test(value) ? Number(value) : 0,
    }));
  const validJobs =
    jobUnits.every(({ units }) => units > 0) &&
    jobUnits.reduce((sum, job) => sum + job.units, 0) <= quantity;

  async function save() {
    if (
      offline ||
      !terms ||
      (!destination && !validJobs) ||
      writing.current ||
      !hasDestination ||
      (coveredDraft && !reviewed?.review_token)
    )
      return;
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    setError("");
    const response =
      before && record
        ? await api.amend(
            record,
            {
              version: before.version,
              units: quantity,
              ...(vendor ? { part_vendor_id: vendor } : {}),
              ...(date !== (before.terms.expected_date ?? "")
                ? { expected_date: date || null }
                : {}),
            },
            controller.signal,
          )
        : await api.submit(
            siteId,
            {
              part_bin_id: destination ? null : bin,
              ...(destination && { destination }),
              part_vendor_id: vendor,
              units: reviewed?.units ?? quantity,
              jobs: destination || coveredDraft ? [] : jobUnits,
              ...(coverageSource &&
                reviewed?.review_token && {
                  replenishment: {
                    ...coverageSource,
                    review_token: reviewed.review_token,
                  },
                }),
            },
            controller.signal,
          );
    if (controller.signal.aborted) return;
    writing.current = null;
    setBusy(false);
    if (response.kind === "ok") onSave(response.value);
    else if (coveredDraft) {
      setRefreshRequired(true);
      retry((current) => current + 1);
    } else setError(w.conflict);
  }

  return (
    <View style={ui.body}>
      {refreshRequired && <Note>{replenishmentWords.refresh()}</Note>}
      {shortage && !currentSuggestion && <Note>{shortage.job}</Note>}
      {shortage && catalogueReady && placements.length === 0 && (
        <>
          <Note>{shortagePurchaseWords.noBin()}</Note>
          {partRow && renderAddBin ? (
            renderAddBin(partRow, () => retry((n) => n + 1))
          ) : (
            <Note>{shortagePurchaseWords.askForBin()}</Note>
          )}
          <Button
            disabled={offline || busy}
            onPress={() => retry((n) => n + 1)}
          >
            {shortagePurchaseWords.refreshBins()}
          </Button>
        </>
      )}
      {currentSuggestion &&
        replenishmentRows(currentSuggestion).map(([label, amount]) => (
          <Note key={label}>
            {label}{" "}
            {stockTargetWords.value(amount ?? null, partRow?.stock_unit ?? "")}
          </Note>
        ))}
      {currentSuggestion?.moreToRequest === 0 && (
        <Note>{replenishmentWords.covered()}</Note>
      )}
      {matchingRequest && onOpenRequest && (
        <Button
          disabled={offline}
          onPress={() => onOpenRequest(matchingRequest)}
        >
          {replenishmentWords.matchingRequest()}
        </Button>
      )}
      {currentSuggestion?.jobs.map((job) => (
        <Button
          key={job.work_order_id}
          disabled={offline || !onOpenJob}
          onPress={() => onOpenJob?.(job.work_order_id)}
        >
          {`${job.label} · ${stockTargetWords.value(job.units, partRow?.stock_unit ?? "")}`}
        </Button>
      ))}
      {!before && (
        <>
          {!coveredDraft && (
            <View style={ui.body}>
              <Note>{direct.lineKind}</Note>
              <View style={ui.actions}>
                {purchaseLineKinds.map((value) => (
                  <PurchaseChoice
                    key={value}
                    label={direct.label(value)}
                    selected={kind === value}
                    disabled={offline || busy}
                    choose={() => setKind(value)}
                  />
                ))}
              </View>
            </View>
          )}
          <Note>{w.part}</Note>
          {catalogue.map((item) => (
            <PurchaseChoice
              key={item.id}
              label={item.name}
              selected={part === item.id}
              disabled={
                busy || suggestion !== undefined || shortage !== undefined
              }
              choose={() => {
                setPart(item.id);
                setBin("");
                setVendor("");
              }}
            />
          ))}
          <Note>{destination ? direct.workDestination : w.bin}</Note>
          {destination
            ? jobs.map((job) => (
                <PurchaseChoice
                  key={job.id}
                  label={`${job.code ?? ""} · ${job.title}`}
                  selected={destinationWork === job.id}
                  disabled={busy}
                  choose={() => setDestinationWork(job.id)}
                />
              ))
            : placements.map((item) => (
                <PurchaseChoice
                  key={item.id}
                  label={`${item.storeroom_name} · ${item.bin_name}`}
                  selected={bin === item.id}
                  disabled={busy || suggestion !== undefined}
                  choose={() => setBin(item.id)}
                />
              ))}
        </>
      )}
      <Note>{w.vendor}</Note>
      {before && (
        <PurchaseChoice
          label={record.vendor_name}
          selected={!vendor}
          disabled={busy}
          choose={() => setVendor("")}
        />
      )}
      {offerRows.map((item) => (
        <PurchaseChoice
          key={item.id}
          label={
            item.is_preferred
              ? `${item.vendor_name} · ${w.preferred}`
              : item.vendor_name
          }
          selected={vendor === item.id}
          disabled={busy}
          choose={() => setVendor(item.id)}
        />
      ))}
      <PurchaseField
        label={w.units}
        value={
          reviewed
            ? String(reviewed.units)
            : shortage
              ? String(shortage.units)
              : units
        }
        change={setUnits}
        disabled={busy || coveredDraft}
        numeric
      />
      {before ? (
        <PurchaseDateField
          value={date}
          change={setDate}
          disabled={busy}
          timeZone={timeZone}
        />
      ) : (
        !coveredDraft &&
        !destination &&
        jobs.length > 0 && (
          <>
            <Button onPress={() => setShowJobs(!showJobs)} disabled={busy}>
              {w.job}
            </Button>
            {showJobs &&
              jobs.map((job) => (
                <PurchaseField
                  key={job.id}
                  label={`${job.code ?? job.title} · ${w.jobUnits}`}
                  value={links[job.id] ?? ""}
                  change={(value) =>
                    setLinks((current) => ({ ...current, [job.id]: value }))
                  }
                  disabled={busy}
                  numeric
                />
              ))}
          </>
        )
      )}
      {verified?.demand && (
        <Note>{`${w.need} · ${verified.demand.needed} / ${w.pending} · ${verified.demand.pending} / ${w.remaining} · ${verified.demand.remaining}`}</Note>
      )}
      {verified?.projection && (
        <Note>
          {purchaseProjectionText(
            verified.projection,
            verified.replenishment?.suggestion.maximum,
          )}
        </Note>
      )}
      {terms && (
        <PurchaseQuoteView
          quote={{
            terms,
            vendor: offer?.vendor_name ?? record?.vendor_name ?? "",
            currency: before?.terms.currency ?? verified?.currency ?? "",
            lead_days:
              offer?.lead_time_days ?? before?.terms.lead_time_days ?? null,
          }}
          approved={
            before?.status === "approved"
              ? {
                  terms: before.terms,
                  vendor: record?.vendor_name ?? "",
                  currency: before.terms.currency,
                  lead_days: before.terms.lead_time_days,
                }
              : undefined
          }
        />
      )}
      {error && (
        <>
          <Note error>{error}</Note>
          <Button
            onPress={() => {
              setError("");
              retry((n) => n + 1);
            }}
            disabled={busy}
          >
            {w.retry}
          </Button>
        </>
      )}
      {currentSuggestion?.moreToRequest !== 0 && (
        <Button
          onPress={() => void save()}
          disabled={
            offline ||
            !terms ||
            (!destination && !validJobs) ||
            !hasDestination ||
            busy ||
            (coveredDraft && !reviewed?.review_token)
          }
        >
          {coveredDraft ? w.submit : w.save}
        </Button>
      )}
      <Button onPress={onCancel} disabled={busy}>
        {w.cancel}
      </Button>
    </View>
  );
}
