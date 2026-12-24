import { t } from "@hum/i18n/mobile";
import {
  dayIn,
  directPurchaseCopy as direct,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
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
  siteToday,
  stockTargetWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { InfoRow, OptionSheet, type SheetOption } from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { newDeviceId } from "../auth/device-id.ts";
import { Icon } from "../shell/icons";
import { useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import {
  PurchaseChoice,
  PurchaseField,
  PurchaseQuoteView,
} from "./PurchaseFixtureScreen.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as ui,
} from "./vendor-controls.tsx";

function PurchasePicker({
  title,
  options,
  selected,
  disabled,
  choose,
}: {
  title: string;
  options: readonly SheetOption[];
  selected: string;
  disabled: boolean;
  choose: (id: string) => void;
}) {
  const { platform, colors } = useShell();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.id === selected);
  if (options.length <= 4)
    return (
      <>
        <Note>{title}</Note>
        {options.map((option) => (
          <PurchaseChoice
            key={option.id}
            label={[option.label, option.detail].filter(Boolean).join(" · ")}
            selected={option.id === selected}
            disabled={disabled}
            choose={() => choose(option.id)}
          />
        ))}
      </>
    );
  return (
    <>
      <InfoRow
        label={title}
        detail={
          current
            ? [current.label, current.detail].filter(Boolean).join(" · ")
            : t("mobile.option.choose")
        }
        onPress={disabled ? undefined : () => setOpen(true)}
        plain={disabled}
        trailing={
          platform === "android" && !disabled ? (
            <Icon name="chevron-down" color={colors.textSecondary} size={18} />
          ) : undefined
        }
      />
      {open && !disabled && (
        <OptionSheet
          title={title}
          options={options}
          selected={selected}
          onClose={() => setOpen(false)}
          onPick={(id) => {
            setOpen(false);
            choose(id);
          }}
        />
      )}
    </>
  );
}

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
  // One per draft, so a second Submit finds what a lost answer already saved.
  const [operation] = useState(() => newDeviceId());
  // The covered draft sent last, while nobody knows whether it was saved.
  const [unanswered, setUnanswered] = useState<NewPurchaseRequest>();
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

  const request: NewPurchaseRequest = {
    operation_id: operation,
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
  };
  // Once such a draft is saved its need reads as covered and can't be reviewed
  // again, so it goes out as it was sent and Hum answers with the saved request.
  const resend =
    coveredDraft && !reviewed?.review_token ? unanswered : undefined;
  const ready =
    !offline &&
    !busy &&
    Boolean(
      resend ||
        (terms &&
          hasDestination &&
          (destination || validJobs) &&
          (!coveredDraft || reviewed?.review_token)),
    );

  async function save() {
    if (!ready || writing.current) return;
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    setError("");
    const body = resend ?? request;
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
        : await api.submit(siteId, body, controller.signal);
    if (controller.signal.aborted) return;
    writing.current = null;
    setBusy(false);
    if (response.kind === "ok") return onSave(response.value);
    if (coveredDraft && response.kind === "refused") {
      setUnanswered(undefined);
      setRefreshRequired(true);
      retry((current) => current + 1);
    } else {
      if (coveredDraft) setUnanswered(body);
      setError(
        response.kind === "refused"
          ? w.conflict
          : t("mobile.purchases.notSaved"),
      );
    }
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
          <PurchasePicker
            title={w.part}
            options={catalogue.map((item) => ({
              id: item.id,
              label: item.name,
              detail: item.code,
            }))}
            selected={part}
            disabled={
              busy || suggestion !== undefined || shortage !== undefined
            }
            choose={(id) => {
              setPart(id);
              setBin("");
              setVendor("");
            }}
          />
          {destination ? (
            <PurchasePicker
              title={direct.workDestination}
              options={jobs.map((job) => ({
                id: job.id,
                label: job.title,
                detail: job.code ?? "",
              }))}
              selected={destinationWork}
              disabled={busy}
              choose={setDestinationWork}
            />
          ) : (
            <PurchasePicker
              key={part}
              title={w.bin}
              options={placements.map((item) => ({
                id: item.id,
                label: item.storeroom_name,
                detail: item.bin_name,
              }))}
              selected={bin}
              disabled={busy || suggestion !== undefined}
              choose={setBin}
            />
          )}
        </>
      )}
      <PurchasePicker
        title={w.vendor}
        options={[
          ...(before ? [{ id: "", label: record.vendor_name }] : []),
          ...offerRows.map((item) => ({
            id: item.id,
            label: item.vendor_name,
            detail: item.is_preferred ? w.preferred : "",
          })),
        ]}
        selected={vendor}
        disabled={busy}
        choose={setVendor}
      />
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
        <DateField
          label={w.date}
          value={date}
          empty={w.unknown}
          today={siteToday(new Date(), timeZone)}
          disabled={busy}
          onChange={setDate}
          onClear={() => setDate("")}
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
      {(resend || currentSuggestion?.moreToRequest !== 0) && (
        <Button onPress={() => void save()} disabled={!ready}>
          {coveredDraft ? w.submit : w.save}
        </Button>
      )}
      <Button onPress={onCancel} disabled={busy}>
        {w.cancel}
      </Button>
    </View>
  );
}
