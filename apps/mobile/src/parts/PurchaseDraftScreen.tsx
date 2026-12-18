import {
  dayIn,
  MAX_PURCHASE_UNITS,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  purchaseTerms,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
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
}: {
  api: PhonePurchases;
  parts: PartsApi;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title">[];
  site: { id: string; timeZone: string };
  record: PurchaseRequestRecord | null;
  onSave: (next: PurchaseRequestRecord) => void;
  onCancel: () => void;
}) {
  const { id: siteId, timeZone } = site;
  const before = record?.order;
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [part, setPart] = useState(record?.part_id ?? "");
  const [bin, setBin] = useState(record?.part_bin_id ?? "");
  const [vendor, setVendor] = useState("");
  const [offers, setOffers] = useState<{
    part: string;
    rows: readonly PartVendorSummary[];
  }>();
  const [units, setUnits] = useState(
    before ? String(before.terms.stock_units) : "",
  );
  const [date, setDate] = useState(before?.terms.expected_date ?? "");
  const [links, setLinks] = useState<Record<string, string>>({});
  const [showJobs, setShowJobs] = useState(false);
  const [preview, setPreview] = useState<{
    key: string;
    value: PurchaseRequestPreview;
  }>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);
  useEffect(() => () => writing.current?.abort(), []);
  useEffect(() => {
    if (before) return;
    let current = true;
    void parts.listParts(siteId).then((result) => {
      if (!current) return;
      if (result.kind === "ok") setCatalogue(result.value.parts);
      else setError(w.conflict);
    });
    return () => {
      current = false;
    };
  }, [parts, siteId, before, attempt]);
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
  const key = JSON.stringify([bin, vendor, quantity]);
  useEffect(() => {
    if (before || !bin || !vendor || !validUnits) return;
    const controller = new AbortController();
    void api
      .preview(
        siteId,
        { part_bin_id: bin, part_vendor_id: vendor, units: quantity },
        controller.signal,
      )
      .then((answer) => {
        if (controller.signal.aborted) return;
        if (answer.kind === "ok") setPreview({ key, value: answer.value });
        else setError(w.conflict);
      });
    return () => controller.abort();
  }, [api, before, bin, vendor, quantity, validUnits, siteId, key, attempt]);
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
    if (!terms || !validJobs || writing.current || !bin) return;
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
              part_bin_id: bin,
              part_vendor_id: vendor,
              units: quantity,
              jobs: jobUnits,
            },
            controller.signal,
          );
    if (controller.signal.aborted) return;
    writing.current = null;
    setBusy(false);
    if (response.kind === "ok") onSave(response.value);
    else setError(w.conflict);
  }

  return (
    <View style={ui.body}>
      {!before && (
        <>
          <Note>{w.part}</Note>
          {catalogue.map((item) => (
            <PurchaseChoice
              key={item.id}
              label={item.name}
              selected={part === item.id}
              disabled={busy}
              choose={() => {
                setPart(item.id);
                setBin("");
                setVendor("");
              }}
            />
          ))}
          <Note>{w.bin}</Note>
          {partRow?.storerooms
            .flatMap((room) => room.bins)
            .map((item) => (
              <PurchaseChoice
                key={item.id}
                label={`${item.storeroom_name} · ${item.bin_name}`}
                selected={bin === item.id}
                disabled={busy}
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
        value={units}
        change={setUnits}
        disabled={busy}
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
        <Note>{`${w.projected} · ${verified.projection.projected_available} / ${w.excess} · ${verified.projection.excess_over_maximum}`}</Note>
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
      <Button
        onPress={() => void save()}
        disabled={!terms || !validJobs || busy}
      >
        {w.save}
      </Button>
      <Button onPress={onCancel} disabled={busy}>
        {w.cancel}
      </Button>
    </View>
  );
}
