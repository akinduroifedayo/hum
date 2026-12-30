import { t } from "@hum/i18n/mobile";
import {
  creditedWords,
  dayIn,
  directPurchaseCopy as direct,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseLineKind,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  type PurchaseSuggestion,
  purchaseLineKinds,
  purchaseProjectionText,
  purchaseTerms,
  type ReplenishmentSuggestion,
  receivingCopy,
  replenishmentRows,
  replenishmentWords,
  type ShortagePurchase,
  shortagePurchaseWords,
  siteToday,
  spokenParts,
  stockTargetWords,
  suggestedByWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet, type SheetOption } from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { newDeviceId } from "../auth/device-id.ts";
import {
  ChoiceField,
  FieldFrame,
  FieldGroup,
  Note,
  PlainField,
  SegmentedField,
} from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { type PurchaseLeave, PurchasePage } from "./PurchasePage.tsx";
import {
  PurchaseChoice,
  PurchaseFact,
  PurchaseField,
  PurchaseQuoteView,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import { type DraftProblem, draftProblem } from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

/** One of a few in a card. More than four stand in a sheet of their own. */
function PurchasePicker({
  title,
  options,
  selected,
  disabled,
  busy = false,
  empty,
  choose,
}: {
  title: string;
  options: readonly SheetOption[];
  selected: string;
  /** Settled already, so there is nothing to choose. */
  disabled: boolean;
  busy?: boolean;
  /** Why there is nothing to choose from. */
  empty?: string | false | undefined;
  choose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.id === selected);
  const chosen = current
    ? [current.label, current.detail].filter(Boolean).join(" · ")
    : t("mobile.option.choose");
  if (options.length <= 4)
    return (
      <FieldFrame label={title} named={false}>
        {options.length > 0 ? (
          <Panel>
            {options.map((option) => (
              <PurchaseChoice
                key={option.id}
                label={option.label}
                detail={option.detail || undefined}
                selected={option.id === selected}
                disabled={disabled || busy}
                choose={() => choose(option.id)}
              />
            ))}
          </Panel>
        ) : null}
        {empty ? <PurchaseWords>{empty}</PurchaseWords> : null}
      </FieldFrame>
    );
  if (disabled) return <PlainField label={title} value={chosen} />;
  return (
    <>
      <ChoiceField label={title} value={chosen} onPress={() => setOpen(true)} />
      {open && !busy ? (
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
      ) : null}
    </>
  );
}

export function PurchaseDraftScreen({
  api,
  parts,
  jobs,
  leave,
  site,
  record,
  onSave,
  onChanged,
  onUnknown,
  onMoved,
  suggestion,
  alertId,
  shortage,
  fromRule,
  onRefused,
  renderAddBin,
  offline = false,
  onOpenRequest,
  onOpenJob,
}: {
  api: PhonePurchases;
  parts: PartsApi;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title" | "title_by">[];
  leave: PurchaseLeave;
  site: { id: string; name: string; timeZone: string };
  record: PurchaseRequestRecord | null;
  onSave: (next: PurchaseRequestRecord) => void;
  onChanged: (changed: boolean) => void;
  /** Nobody knows whether the change to an order was saved. */
  onUnknown?: () => void;
  /** Read again, the order is no longer the version being changed. */
  onMoved?: () => void;
  suggestion?: ReplenishmentSuggestion | undefined;
  alertId?: string | undefined;
  shortage?: ShortagePurchase;
  /** What an automation rule suggested: its part stays, and the rest is chosen here. */
  fromRule?: PurchaseSuggestion;
  /** Hum refused what was sent from a rule's suggestion. */
  onRefused?: () => void;
  renderAddBin?: (part: PartSummary, refresh: () => void) => ReactNode;
  offline?: boolean;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const { id: siteId, timeZone } = site;
  const before = record?.order;
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [part, setPart] = useState(
    record?.part_id ??
      suggestion?.part_id ??
      shortage?.partId ??
      fromRule?.part_id ??
      "",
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
        : fromRule
          ? String(fromRule.units)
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
  const draft = {
    kind,
    destinationWork,
    part,
    bin,
    vendor,
    units,
    date,
    links,
  };
  const { changed, setSent } = useSentDraft(draft);
  const [preview, setPreview] = useState<{
    key: string;
    value: PurchaseRequestPreview;
  }>();
  const [attempt, retry] = useState(0);
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef<AbortController | null>(null);
  // One per draft, so a second Submit finds what a lost answer already saved.
  // A rule's suggestion has its own, so it makes one request whoever submits it.
  const [operation] = useState(() => fromRule?.id ?? newDeviceId());
  // The covered draft sent last, while nobody knows whether it was saved.
  const [unanswered, setUnanswered] = useState<NewPurchaseRequest>();
  const [saving, setSaving] = useState(false);
  useFormChanged(!saving && changed, onChanged);
  useEffect(() => () => writing.current?.abort(), []);
  const onlyPart = shortage?.partId ?? fromRule?.part_id;
  useEffect(() => {
    if (before) return;
    let current = true;
    const read = onlyPart
      ? parts
          .detail(siteId, onlyPart)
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
      } else setProblem("load");
    });
    return () => {
      current = false;
    };
  }, [parts, siteId, before, onlyPart, attempt]);
  useEffect(() => {
    if (!part) return;
    const controller = new AbortController();
    void parts
      .partVendors(siteId, part)
      .offers(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.ok) setOffers({ part, rows: result.value.vendors });
        else setProblem("load");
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
      if (answer.kind !== "ok") return setProblem("load");
      setPreview({ key, value: answer.value });
      setProblem((now) => (now === "load" ? null : now));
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
    problem !== "unknown" &&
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
    setSaving(true);
    setProblem(null);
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
    setSaving(false);
    if (response.kind === "ok") return onSave(response.value);
    setSent(response.kind === "unreachable" ? draft : null);
    if (coveredDraft && response.kind === "refused") {
      setUnanswered(undefined);
      setRefreshRequired(true);
      retry((current) => current + 1);
    } else {
      if (coveredDraft) setUnanswered(body);
      if (response.kind === "refused") {
        setProblem("refused");
        return onRefused?.();
      }
      if (!before) return setProblem("unanswered");
      setProblem("unknown");
      onUnknown?.();
    }
  }

  /** Reads the order again, before anyone sends the same change twice. */
  async function check() {
    if (!before || writing.current) return;
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    const answer = await api.record(
      siteId,
      { id: before.id, kind: "order" },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    writing.current = null;
    setBusy(false);
    if (answer.kind !== "ok") return;
    if (answer.value.order?.version === before.version) {
      setProblem("notSaved");
      setSent(null);
    } else onMoved?.();
  }

  const covered = currentSuggestion?.moreToRequest === 0;
  const stockUnit = partRow?.stock_unit ?? "";
  const unitsWrong =
    !coveredDraft && (before || units !== "") && !validUnits
      ? t("mobile.purchases.unitsInvalid")
      : undefined;
  const incomplete =
    !before &&
    !covered &&
    (!hasDestination || !vendor || (!coveredDraft && units === ""));
  const loadingOffers = part && offers?.part !== part && !problem && !offline;
  const reconnect = offline
    ? coveredDraft
      ? replenishmentWords.offline()
      : w.live
    : null;
  return (
    <PurchasePage
      leave={leave}
      name={before ? w.edit : w.newRequest}
      site={site.name}
      offline={reconnect ?? undefined}
      busy={busy}
      notes={[
        // Over the keyboard too, which leaves the page's top out of sight.
        reconnect ??
          (incomplete ? t("mobile.purchases.draftIncomplete") : null),
        !destination && !validJobs
          ? t("mobile.purchases.jobUnitsInvalid")
          : null,
      ]}
      foot={
        problem ? (
          <Note
            tone="redline"
            icon="alert"
            body={draftProblem(problem)}
            action={
              problem === "unanswered" ? null : (
                <ActionButton
                  size="list"
                  label={
                    problem === "unknown" ? receivingCopy.refresh : w.retry
                  }
                  tone="secondary"
                  disabled={busy || (problem === "unknown" && offline)}
                  onPress={() => {
                    if (problem === "unknown") return void check();
                    setProblem(null);
                    retry((n) => n + 1);
                  }}
                />
              )
            }
          />
        ) : null
      }
      actions={[
        ...(resend || !covered
          ? [
              {
                id: "save",
                label: before ? w.save : w.submit,
                filled: true,
                disabled: !ready,
                busy,
                onPress: () => void save(),
              },
            ]
          : []),
        {
          id: "cancel",
          label: w.cancel,
          disabled: busy,
          onPress: leave.onPress,
        },
      ]}
    >
      {refreshRequired ? (
        <Note tone="amber" icon="alert" body={replenishmentWords.refresh()} />
      ) : null}
      {fromRule ? (
        <PurchaseWords>{suggestedByWords(fromRule.suggested_by)}</PurchaseWords>
      ) : null}
      {shortage && !currentSuggestion ? (
        <PurchaseWords>{shortage.job}</PurchaseWords>
      ) : null}
      {shortage && catalogueReady && placements.length === 0 ? (
        <Note
          tone="amber"
          icon="alert"
          body={
            partRow && renderAddBin
              ? shortagePurchaseWords.noBin()
              : `${shortagePurchaseWords.noBin()} ${shortagePurchaseWords.askForBin()}`
          }
          action={
            <View style={styles.actions}>
              {partRow && renderAddBin
                ? renderAddBin(partRow, () => retry((n) => n + 1))
                : null}
              <ActionButton
                size="list"
                label={shortagePurchaseWords.refreshBins()}
                tone="secondary"
                disabled={offline || busy}
                onPress={() => retry((n) => n + 1)}
              />
            </View>
          }
        />
      ) : null}
      {currentSuggestion ? (
        <Panel>
          {replenishmentRows(currentSuggestion).map(([label, amount]) => (
            <PurchaseFact
              key={label}
              label={label}
              value={stockTargetWords.value(amount ?? null, stockUnit)}
            />
          ))}
        </Panel>
      ) : null}
      {covered ? (
        <PurchaseWords>{replenishmentWords.covered()}</PurchaseWords>
      ) : null}
      {matchingRequest && onOpenRequest ? (
        <ActionButton
          size="list"
          label={replenishmentWords.matchingRequest()}
          tone="secondary"
          disabled={offline}
          onPress={() => onOpenRequest(matchingRequest)}
        />
      ) : null}
      {currentSuggestion?.jobs.length ? (
        <Panel>
          {currentSuggestion.jobs.map((job) => {
            const amount = stockTargetWords.value(job.units, stockUnit);
            return (
              <ListRow
                key={job.work_order_id}
                title={job.label}
                titleLines="wrap"
                figure={amount}
                label={spokenParts([job.label, amount])}
                onPress={
                  offline || !onOpenJob
                    ? undefined
                    : () => onOpenJob(job.work_order_id)
                }
              />
            );
          })}
        </Panel>
      ) : null}
      <FieldGroup>
        {!before && !coveredDraft ? (
          <SegmentedField
            label={direct.lineKind}
            choices={purchaseLineKinds.map((value) => ({
              value,
              label: direct.label(value),
            }))}
            value={kind}
            onChange={setKind}
          />
        ) : null}
        {before ? null : (
          <PurchasePicker
            title={w.part}
            options={catalogue.map((item) => ({
              id: item.id,
              label: item.name,
              detail: item.code,
            }))}
            selected={part}
            disabled={suggestion !== undefined || onlyPart !== undefined}
            busy={busy}
            choose={(id) => {
              setPart(id);
              setBin("");
              setVendor("");
            }}
          />
        )}
        {before ? null : destination ? (
          <PurchasePicker
            title={direct.workDestination}
            options={jobs.map((job) => ({
              id: job.id,
              label: creditedWords(job.title, job.title_by),
              detail: job.code ?? "",
            }))}
            selected={destinationWork}
            disabled={false}
            busy={busy}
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
            disabled={suggestion !== undefined}
            busy={busy}
            choose={setBin}
          />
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
          disabled={false}
          busy={busy}
          empty={
            loadingOffers
              ? w.loadingOffers
              : offers?.part === part &&
                !offerRows.some(({ last_price }) => last_price !== null) &&
                w.noOffers
          }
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
          error={unitsWrong}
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
        ) : null}
        {!before && !coveredDraft && !destination && jobs.length > 0 ? (
          <ActionButton
            size="list"
            label={w.job}
            tone="secondary"
            expanded={showJobs}
            disabled={busy}
            onPress={() => setShowJobs(!showJobs)}
          />
        ) : null}
        {!before && !coveredDraft && !destination && showJobs
          ? jobs.map((job) => (
              <PurchaseField
                key={job.id}
                label={`${job.code ?? creditedWords(job.title, job.title_by)} · ${w.jobUnits}`}
                value={links[job.id] ?? ""}
                change={(value) =>
                  setLinks((current) => ({ ...current, [job.id]: value }))
                }
                disabled={busy}
                numeric
              />
            ))
          : null}
      </FieldGroup>
      {verified?.demand ? (
        <Panel>
          <PurchaseFact label={w.need} value={String(verified.demand.needed)} />
          <PurchaseFact
            label={w.pending}
            value={String(verified.demand.pending)}
          />
          <PurchaseFact
            label={w.remaining}
            value={String(verified.demand.remaining)}
          />
        </Panel>
      ) : null}
      {verified?.projection ? (
        <PurchaseWords>
          {purchaseProjectionText(
            verified.projection,
            verified.replenishment?.suggestion.maximum,
          )}
        </PurchaseWords>
      ) : null}
      {terms ? (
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
      ) : null}
    </PurchasePage>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm },
});
