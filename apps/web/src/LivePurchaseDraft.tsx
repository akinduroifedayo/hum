import { t } from "@hum/i18n/web";
import {
  containsRecordText,
  creditedWords,
  dayIn,
  directPurchaseCopy as direct,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
  type PartSummary,
  type PartVendorSummary,
  type PurchaseLineKind,
  type PurchaseOrderRecord,
  type PurchaseRequestPreview,
  type PurchaseRequestRecord,
  type PurchaseSuggestion,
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
  stockTotals,
  suggestedByWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { DateField } from "@/date-field.tsx";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { useModalDialog } from "./modal-dialog.ts";
import {
  PurchaseFacts,
  PurchaseFoot,
  PurchaseHead,
  PurchasePanel,
} from "./PurchaseRecordParts.tsx";
import { PurchaseRecordTerms } from "./Purchases.tsx";
import { AddBinDialog } from "./parts/PartDialogs.tsx";
import { webPartVendorApi } from "./parts/vendor-api.ts";
import type { PartsApi } from "./parts-api.ts";
import { partsCopy } from "./parts-copy.ts";
import { WordsBy } from "./people/WordsBy.tsx";
import { onChoice } from "./segments.ts";
import { FieldValue } from "./shell/FieldValue.tsx";
import { changed } from "./shell/field-check.ts";
import { Icon } from "./shell/Icon.tsx";
import { RecordPicker } from "./shell/RecordPicker.tsx";
import { RecordSearch } from "./shell/RecordSearch.tsx";
import { TryAgain } from "./shell/States.tsx";
import { useFieldCheck } from "./shell/useFieldCheck.ts";
import { useLeaveAsk } from "./shell/useLeaveAsk.tsx";
import type { WorkOrdersApi } from "./work-orders-api.ts";

const call = createCaller(humFetch, () => null);

function BinFinder({
  parts,
  onPick,
}: {
  parts: readonly PartSummary[];
  onPick: (part: string, bin: string) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = parts.flatMap((part) =>
    part.storerooms.flatMap((room) =>
      room.bins
        .filter((bin) =>
          [bin.bin_name, bin.storeroom_name, part.name, part.code].some(
            (text) => containsRecordText(text, query),
          ),
        )
        .map((bin) => ({ part, bin })),
    ),
  );
  if (!query && !matches.length) return null;
  return (
    <PurchasePanel title={t("web.purchases.pickBin")}>
      <div className="purchase-panel-body">
        <RecordSearch
          label={t("web.purchases.searchBins")}
          query={query}
          onChange={setQuery}
        />
        {matches.length === 0 && <p role="status">{w.noMatches}</p>}
      </div>
      {matches.length > 0 && (
        <div className="purchase-bin-list">
          {matches.map(({ part, bin }) => (
            <button
              key={bin.id}
              type="button"
              onClick={() => onPick(part.id, bin.id)}
            >
              <span className="purchase-source">
                <strong>{part.name}</strong>
                <small>
                  {bin.storeroom_name} · {bin.bin_name} · {part.code}
                </small>
              </span>
              <span className="purchase-free">
                {partsCopy.availableShort(bin.available, part.stock_unit)}
              </span>
              <Icon id="chevron-right" size={16} />
            </button>
          ))}
        </div>
      )}
    </PurchasePanel>
  );
}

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
  fromRule,
  onRefused,
  renderAddBin,
  offline = false,
  source,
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
  /** What an automation rule suggested: its part stays, and the rest is chosen here. */
  fromRule?: PurchaseSuggestion | undefined;
  /** Hum refused what was sent from a rule's suggestion. */
  onRefused?: () => void;
  renderAddBin?: (part: PartSummary, refresh: () => void) => ReactNode;
  offline?: boolean;
  /** Hum's last answer about what this was opened from. It is sent only once that is in. */
  source?:
    | { state: "reading" | "failed" | "done"; readAgain: () => void }
    | undefined;
  onOpenRequest?: ((id: string) => void) | undefined;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [catalogue, setCatalogue] = useState<readonly PartSummary[]>([]);
  const [availableJobs, setAvailableJobs] = useState<
    Pick<WorkOrder, "id" | "code" | "title" | "title_by">[]
  >([]);
  const [kind, setKind] = useState<PurchaseLineKind>(
    record?.destination?.line_kind ?? "stock",
  );
  const [destinationWork, setDestinationWork] = useState(
    record?.destination?.work_order_id ?? "",
  );
  const [work, setWork] = useState<Record<string, string>>({});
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
  const [vendor, setVendor] = useState("");
  const [offers, setOffers] = useState<readonly PartVendorSummary[] | null>(
    null,
  );
  const [jobQuery, setJobQuery] = useState("");
  const unitsField = useRef<HTMLInputElement>(null);
  const offerId = useId();
  const jobsErrorId = useId();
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
  const [failed, setFailed] = useState<"read" | "save">();
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [livePreview, setLivePreview] = useState<{
    key: string;
    value: PurchaseRequestPreview;
  }>();
  const [write, setWrite] = useState<AbortController | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const entered = {
    kind,
    destinationWork,
    part,
    bin,
    vendor,
    units,
    date,
    work: Object.values(work).filter(Boolean),
  };
  const [opened] = useState(entered);
  const leave = useLeaveAsk({
    dirty: changed(entered, opened),
    onClose: onCancel,
  });
  // One per draft, so a second Submit finds what a lost answer already saved.
  // A rule's suggestion has its own, so it makes one request whoever submits it.
  const [operation] = useState(() => fromRule?.id ?? crypto.randomUUID());
  // The covered draft sent last, while nobody knows whether it was saved.
  const [unanswered, setUnanswered] = useState<NewPurchaseRequest>();
  useEffect(() => () => write?.abort(), [write]);
  // Once the connection is back, what it kept from loading is read again.
  useEffect(() => {
    if (!offline)
      setFailed((current) => (current === "read" ? undefined : current));
  }, [offline]);
  useEffect(() => {
    if (before || offline) return;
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
      } else setFailed("read");
    });
    void jobs?.list(site.id).then((answer) => {
      if (current && answer.ok) setAvailableJobs(answer.value.work_orders);
    });
    return () => {
      current = false;
    };
  }, [site.id, parts, jobs, before, shortage, attempt, offline]);
  useEffect(() => {
    if (!part || offline) return;
    const abort = new AbortController();
    void webPartVendorApi(site.id, part)
      .offers(abort.signal)
      .then((answer) => {
        if (abort.signal.aborted) return;
        if (answer.ok) setOffers(answer.value.vendors);
        else setFailed("read");
      });
    return () => abort.abort();
  }, [site.id, part, attempt, offline]);

  function choosePart(id: string | null, placement = "") {
    setPart(id ?? "");
    setBin(placement);
    setVendor("");
    setOffers(null);
  }
  const partRow = catalogue.find((row) => row.id === part);
  const placements = partRow?.storerooms.flatMap((row) => row.bins) ?? [];
  const binRow = placements.find((row) => row.id === bin);
  const liveOffer = offers?.find((offer) => offer.id === vendor);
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
  const linkedUnits = links.reduce((sum, job) => sum + job.units, 0);
  const foundJobs = availableJobs.filter(
    (job) =>
      containsRecordText(job.title, jobQuery) ||
      containsRecordText(job.code ?? "", jobQuery),
  );
  const unitsWrong =
    !coveredDraft &&
    units !== "" &&
    (quantity < 1 || quantity > MAX_PURCHASE_UNITS || Boolean(offer && !terms));
  const validJobs =
    links.every(({ units }) => units > 0 && units <= MAX_PURCHASE_UNITS) &&
    linkedUnits <= quantity;
  const destination =
    kind === "stock"
      ? undefined
      : { line_kind: kind, work_order_id: destinationWork, part_id: part };
  const check = useFieldCheck({
    ...(unitsWrong && { units: t("web.purchases.invalidUnits") }),
    ...(!destination &&
      !validJobs && { jobs: t("web.purchases.invalidJobUnits") }),
  });
  // Submit waits for these to be right, so Enter has nothing to send them with.
  const askOnEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter") check.askAll();
  };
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
    // Dropped, not kept for its key: after a reconnect the key matches again,
    // and the price may have changed since.
    setLivePreview(undefined);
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
      else setFailed("read");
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

  const request: NewPurchaseRequest = {
    operation_id: operation,
    part_bin_id: destination ? null : bin,
    ...(destination && { destination }),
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
  };
  // Once such a draft is saved its need reads as covered and can't be reviewed
  // again, so it goes out as it was sent and Hum answers with the saved request.
  const resend =
    coveredDraft && !reviewed?.review_token ? unanswered : undefined;
  const ready =
    !offline &&
    !busy &&
    (!source || source.state === "done") &&
    Boolean(
      resend ||
        (preview &&
          hasDestination &&
          (destination || validJobs) &&
          (!coveredDraft || reviewed?.review_token)),
    );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const abort = new AbortController();
    setWrite(abort);
    setBusy(true);
    setFailed(undefined);
    const root = purchaseRequestsPath(site.id);
    const body = resend ?? request;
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
            { method: "POST", signal: abort.signal, body },
            (value) => parsePurchaseResponse(value, site.id),
          );
    if (abort.signal.aborted) return;
    setWrite(null);
    setBusy(false);
    if (answer.ok) return onSave(answer.value);
    const refused =
      answer.error?.error === "server_error" &&
      answer.error.status >= 400 &&
      answer.error.status < 500;
    if (coveredDraft && refused) {
      setUnanswered(undefined);
      setRefreshRequired(true);
      retry((current) => current + 1);
    } else {
      if (coveredDraft) setUnanswered(body);
      setFailed("save");
      if (refused) onRefused?.();
    }
  }

  const problem =
    failed ?? (source?.state === "failed" && !offline ? "read" : undefined);
  const incomplete =
    !before && (!hasDestination || !vendor || (!coveredDraft && units === ""));
  const shownUnits = reviewed
    ? String(reviewed.units)
    : shortage
      ? String(shortage.units)
      : units;
  return (
    <>
      <form
        ref={form}
        className="purchase-record purchase-draft"
        aria-busy={busy || undefined}
        onSubmit={save}
      >
        <div className="purchase-scroll">
          <div className="parts-detail-pane purchase-detail">
            <PurchaseHead
              title={
                <h2 className="hum-type-title-page">
                  {before ? w.edit : w.newRequest}
                </h2>
              }
            />
            {fromRule && <p>{suggestedByWords(fromRule.suggested_by)}</p>}
            {refreshRequired && (
              <p role="status">{replenishmentWords.refresh()}</p>
            )}
            {shortage && !currentSuggestion && <p>{shortage.job}</p>}
            {shortage && catalogueReady && placements.length === 0 && (
              <div className="purchase-problem" role="status">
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
              <PurchaseFacts
                figures
                facts={replenishmentRows(currentSuggestion).map(
                  ([label, amount]) => ({
                    label,
                    value: stockTargetWords.value(amount ?? null, stockUnit),
                  }),
                )}
              />
            )}
            {currentSuggestion?.moreToRequest === 0 && (
              <p>{replenishmentWords.covered()}</p>
            )}
            {(matchingRequest && onOpenRequest) ||
            currentSuggestion?.jobs.length ? (
              <div className="purchase-draft-links">
                {matchingRequest && onOpenRequest && (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={offline || busy}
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
                    disabled={offline || busy || !onOpenJob}
                    onClick={() => onOpenJob?.(job.work_order_id)}
                  >
                    {job.label} · {stockTargetWords.value(job.units, stockUnit)}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="purchase-draft-layout">
              <div className="purchase-panel purchase-draft-fields">
                {!before && (
                  <>
                    {!coveredDraft && (
                      <SegmentedControl
                        aria-label={direct.lineKind}
                        selectedKeys={[kind]}
                        isDisabled={busy || offline}
                        onSelectionChange={onChoice<PurchaseLineKind>(setKind)}
                      >
                        {purchaseLineKinds.map((value) => (
                          <SegmentedControlItem id={value} key={value}>
                            {direct.label(value)}
                          </SegmentedControlItem>
                        ))}
                      </SegmentedControl>
                    )}
                    <RecordPicker
                      label={w.part}
                      placeholder={partsCopy.searchPlaceholder}
                      options={catalogue}
                      value={part || null}
                      disabled={
                        busy ||
                        !catalogueReady ||
                        suggestion !== undefined ||
                        shortage !== undefined ||
                        fromRule !== undefined
                      }
                      onChange={choosePart}
                    />
                  </>
                )}
                <div className="purchase-destination">
                  {!before &&
                    (destination ? (
                      <RecordPicker
                        label={direct.workDestination}
                        value={destinationWork || null}
                        disabled={busy}
                        placeholder={t("web.purchases.findWork")}
                        options={availableJobs
                          .filter((job) => job.code)
                          .map((job) => ({
                            id: job.id,
                            code: job.code,
                            name: creditedWords(job.title, job.title_by),
                          }))}
                        onChange={(id) => setDestinationWork(id ?? "")}
                      />
                    ) : (
                      <Row label={w.bin}>
                        {(control) => (
                          <Select
                            {...control}
                            value={bin}
                            disabled={
                              busy ||
                              !placements.length ||
                              suggestion !== undefined
                            }
                            required
                            onChange={(event) => setBin(event.target.value)}
                          >
                            <option value="">{w.bin}</option>
                            {placements.map((item) => (
                              <option value={item.id} key={item.id}>
                                {item.storeroom_name} · {item.bin_name} ·{" "}
                                {partsCopy.availableShort(
                                  item.available,
                                  stockUnit,
                                )}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Row>
                    ))}
                  {coveredDraft ? (
                    <FieldValue label={w.units}>{shownUnits}</FieldValue>
                  ) : (
                    <Row label={w.units} error={check.problems.units ?? null}>
                      {(control) => (
                        <input
                          {...control}
                          ref={unitsField}
                          className="hum-input at-input"
                          inputMode="numeric"
                          disabled={busy}
                          value={units}
                          onChange={(event) => setUnits(event.target.value)}
                          // More units for jobs than in the order shows once
                          // either number is left.
                          onBlur={(event) =>
                            check.leave(
                              unitsWrong ? "units" : "jobs",
                              event,
                              units,
                            )
                          }
                          onKeyDown={askOnEnter}
                          required
                        />
                      )}
                    </Row>
                  )}
                  {before && (
                    <Row label={w.expected}>
                      {(control) => (
                        <DateField
                          {...control}
                          disabled={busy}
                          value={date}
                          onChange={(event) => setDate(event.target.value)}
                        />
                      )}
                    </Row>
                  )}
                </div>
                {partRow &&
                  !placements.length &&
                  !shortage &&
                  !destination &&
                  !before && <p role="status">{partsCopy.noBinsTitle}</p>}
                {part && !offers && !failed && !offline && (
                  <p role="status">{w.loadingOffers}</p>
                )}
                {part &&
                  offers &&
                  !offers.some((option) => option.last_price !== null) && (
                    <p role="status">{w.noOffers}</p>
                  )}
                {before || offers?.length ? (
                  <RadioGroup
                    label={w.vendor}
                    aria-label={w.vendor}
                    name={offerId}
                    value={vendor || (before ? "current" : null)}
                    onChange={(key) => setVendor(key === "current" ? "" : key)}
                    isDisabled={busy}
                    className="purchase-offers"
                    optionsClassName="purchase-offer-list"
                  >
                    {before ? (
                      <RadioChoice value="current" className="purchase-offer">
                        {({ isSelected, isFocusVisible }) => (
                          <>
                            <RadioDot
                              selected={isSelected}
                              focusVisible={isFocusVisible}
                            />
                            <strong>{before.vendor}</strong>
                            <small>{t("web.purchases.currentTerms")}</small>
                          </>
                        )}
                      </RadioChoice>
                    ) : null}
                    {offers?.map((item) => (
                      <RadioChoice
                        value={item.id}
                        key={item.id}
                        isDisabled={item.last_price === null}
                        className="purchase-offer"
                      >
                        {({ isSelected, isFocusVisible }) => (
                          <>
                            <RadioDot
                              selected={isSelected}
                              focusVisible={isFocusVisible}
                            />
                            <span className="purchase-source">
                              <strong>{item.vendor_name}</strong>
                              <small>
                                {[
                                  item.is_preferred ? w.preferred : null,
                                  item.lead_time_days !== null
                                    ? t("web.purchases.leadDays", {
                                        count: item.lead_time_days,
                                      })
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            </span>
                            <span className="purchase-price">
                              <strong>
                                {item.unit_price !== null
                                  ? t("web.purchases.perUnit", {
                                      price:
                                        (item.unit_price_exact ? "" : "≈ ") +
                                        item.unit_price,
                                      currency: item.currency,
                                      unit: stockUnit || w.units,
                                    })
                                  : w.unknown}
                              </strong>
                              {item.pack_size > 1 &&
                              item.last_price !== null ? (
                                <small>
                                  {t(
                                    item.whole_pack_only
                                      ? "web.purchases.wholePack"
                                      : "web.purchases.pack",
                                    {
                                      size: item.pack_size,
                                      price: item.last_price,
                                      currency: item.currency,
                                    },
                                  )}
                                </small>
                              ) : null}
                            </span>
                          </>
                        )}
                      </RadioChoice>
                    ))}
                  </RadioGroup>
                ) : null}
                {!before &&
                  !destination &&
                  !coveredDraft &&
                  availableJobs.length > 0 && (
                    <details className="purchase-link-jobs">
                      <summary>
                        {w.job}{" "}
                        <span>
                          {w.assigned} · {linkedUnits} / {quantity || 0}
                        </span>
                      </summary>
                      <fieldset disabled={busy}>
                        <RecordSearch
                          label={t("web.purchases.findWork")}
                          query={jobQuery}
                          onChange={setJobQuery}
                        />
                        {foundJobs.length ? (
                          <div className="purchase-job-list">
                            {foundJobs.map((job) => (
                              <label key={job.id}>
                                <span>
                                  <span className="hum-tag-id">
                                    {job.code ?? w.job}
                                  </span>{" "}
                                  {job.title} <WordsBy by={job.title_by} />
                                </span>
                                <span className="sr-only">{w.jobUnits}</span>
                                <input
                                  className="hum-input"
                                  inputMode="numeric"
                                  disabled={busy}
                                  aria-invalid={
                                    Boolean(
                                      check.problems.jobs && work[job.id],
                                    ) || undefined
                                  }
                                  aria-describedby={
                                    check.problems.jobs
                                      ? jobsErrorId
                                      : undefined
                                  }
                                  value={work[job.id] ?? ""}
                                  onBlur={(event) =>
                                    check.leave(
                                      "jobs",
                                      event,
                                      event.target.value,
                                    )
                                  }
                                  onKeyDown={askOnEnter}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    setWork((current) => ({
                                      ...current,
                                      [job.id]: value,
                                    }));
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                        ) : (
                          <p role="status">{w.noMatches}</p>
                        )}
                      </fieldset>
                    </details>
                  )}
                {check.problems.jobs && (
                  <p className="hum-field-error" role="alert" id={jobsErrorId}>
                    {check.problems.jobs}
                  </p>
                )}
              </div>
              <div className="purchase-summary-side">
                {catalogueReady &&
                !part &&
                !busy &&
                !before &&
                !destination &&
                !coveredDraft &&
                !shortage ? (
                  <BinFinder
                    parts={catalogue}
                    onPick={(id, bin) => {
                      choosePart(id, bin);
                      unitsField.current?.focus();
                    }}
                  />
                ) : null}
                {!before && !destination && partRow ? (
                  <PurchasePanel
                    title={
                      <>
                        <span className="wo-code">{partRow.code}</span> ·{" "}
                        {partRow.name}
                      </>
                    }
                  >
                    <p className="purchase-panel-body">
                      {binRow
                        ? [binRow.storeroom_name, binRow.bin_name].join(" · ")
                        : t("web.purchases.siteStock")}
                    </p>
                    <PurchaseFacts
                      figures
                      facts={(
                        [
                          [t("web.purchases.onHand"), "on_hand"],
                          [t("web.purchases.free"), "available"],
                          [t("web.purchases.inbound"), "on_order"],
                        ] as const
                      ).map(([label, key]) => ({
                        label,
                        value: stockTargetWords.value(
                          (binRow ?? stockTotals(partRow))[key],
                          stockUnit,
                        ),
                      }))}
                    />
                    {verified?.projection && (
                      <p className="purchase-panel-body">
                        {purchaseProjectionText(
                          verified.projection,
                          verified.replenishment?.suggestion.maximum,
                        )}
                      </p>
                    )}
                  </PurchasePanel>
                ) : null}
                {verified?.demand && (
                  <PurchaseFacts
                    figures
                    facts={[
                      { label: w.need, value: verified.demand.needed },
                      { label: w.pending, value: verified.demand.pending },
                      { label: w.remaining, value: verified.demand.remaining },
                    ]}
                  />
                )}
                {preview && (
                  <PurchaseRecordTerms
                    quote={preview}
                    approved={before?.status === "approved" ? before : null}
                  />
                )}
              </div>
            </div>
            {problem && (
              <div className="purchase-problem" role="alert">
                <p>
                  {t(
                    problem === "save"
                      ? "web.purchases.changeFailed"
                      : "web.purchases.optionsFailed",
                  )}
                </p>
                <TryAgain
                  disabled={busy || offline}
                  onClick={() => {
                    // Through the form, so a send again meets the same checks.
                    if (failed === "save" && ready)
                      return form.current?.requestSubmit();
                    setFailed(undefined);
                    retry((n) => n + 1);
                    if (source?.state === "failed") source.readAgain();
                  }}
                />
              </div>
            )}
          </div>
        </div>
        <PurchaseFoot
          note={
            <>
              <p aria-live="polite" aria-atomic="true">
                {w.total} ·{" "}
                <strong>
                  {preview
                    ? `${preview.terms.total_cost} ${site.currency}`
                    : w.unknown}
                </strong>
              </p>
              {preview &&
                !before &&
                !coveredDraft &&
                preview.terms.stock_units > quantity && (
                  <p role="status">
                    {t("web.purchases.rounding", {
                      ordered: preview.terms.stock_units,
                      extra: preview.terms.stock_units - quantity,
                    })}
                  </p>
                )}
              {offline ? (
                <p role="status">{replenishmentWords.offline()}</p>
              ) : (
                incomplete &&
                currentSuggestion?.moreToRequest !== 0 && (
                  <p>{t("web.purchases.draftIncomplete")}</p>
                )
              )}
            </>
          }
        >
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={leave.close}
          >
            {w.cancel}
          </button>
          {(resend || currentSuggestion?.moreToRequest !== 0) && (
            <button
              type="submit"
              className="hum-btn"
              aria-busy={busy || undefined}
              disabled={!ready}
            >
              {busy && <span className="hum-spinner" aria-hidden="true" />}
              {before ? w.save : w.submit}
            </button>
          )}
        </PurchaseFoot>
      </form>
      {leave.question}
    </>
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
      className="at-dialog purchase-shortage-dialog"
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
      {binError && (
        <p className="purchase-problem" role="alert">
          {t("web.purchases.binsFailed")}
        </p>
      )}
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
