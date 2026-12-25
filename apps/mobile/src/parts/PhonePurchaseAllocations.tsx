import { t } from "@hum/i18n/mobile";
import {
  type AllocationBatch,
  type AllocationFault,
  type AllocationLineDraft,
  type AllocationPreview,
  allocationApprovalText,
  allocationBalanceText,
  allocationRowText,
  directPurchaseCopy,
  formatMinor,
  groupAllocationDraft,
  type PartVendorSummary,
  type PurchaseRequestRecord,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchasePackLine,
  spokenParts,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section, SkeletonRows } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { FieldFrame, Note } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { useShell } from "../shell/ui";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { type PurchaseLeave, PurchasePage } from "./PurchasePage.tsx";
import {
  PurchaseChoice,
  PurchaseFact,
  PurchaseField,
  PurchaseLoadProblem,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import {
  changeProblem,
  purchaseDay,
  purchaseOrderTotal,
} from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

function empty(): AllocationLineDraft {
  return { offer: "", units: "", jobs: {} };
}

/** Requests split over vendors, or put together in one order. */
export function PhonePurchaseAllocations({
  api,
  catalogue,
  leave,
  site,
  siteName,
  sources,
  online,
  onChanged,
  onSaved,
  refresh,
  loading,
  unloaded = false,
}: {
  api: PhonePurchases;
  catalogue: PartsApi;
  leave: PurchaseLeave;
  site: string;
  siteName: string;
  sources: PurchaseRequestRecord[];
  online: boolean;
  onChanged: (changed: boolean) => void;
  onSaved: (id: string) => void;
  refresh: () => void;
  loading: boolean;
  /** The requests didn't arrive, which is not the same as not being allowed. */
  unloaded?: boolean;
}) {
  const [offers, setOffers] = useState<PartVendorSummary[]>();
  const [attempt, setAttempt] = useState(0);
  /** `load`: no offers came. `unreachable`: the orders may have been saved. */
  const [failed, setFailed] = useState<"load" | "refused" | "unreachable">();
  const [draft, setDraft] = useState<Record<string, AllocationLineDraft[]>>({});
  const [invalid, setInvalid] = useState<AllocationFault>();
  const [review, setReview] = useState<{
    body: AllocationBatch;
    value: AllocationPreview;
  }>();
  const batch = useRef<{ key: string; id: string } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const { changed, setSent } = useSentDraft(draft);
  const filled = Object.values(draft)
    .flat()
    .some((row) =>
      [row.offer, row.units, ...Object.values(row.jobs)].some(Boolean),
    );
  const saving = busy && review !== undefined;
  useFormChanged(!saving && filled && changed, onChanged);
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
        catalogue.partVendors(site, part).offers(controller.signal),
      ),
    ).then((answers) => {
      if (controller.signal.aborted) return;
      setOffers(
        answers.every((answer) => answer.ok)
          ? answers.flatMap((answer) => (answer.ok ? answer.value.vendors : []))
          : undefined,
      );
      setFailed(answers.every((answer) => answer.ok) ? undefined : "load");
    });
    return () => controller.abort();
  }, [catalogue, parts, site, attempt, online]);
  useEffect(() => {
    if (!online) setOffers(undefined);
    return () => {
      request.current?.abort();
      request.current = undefined;
      setBusy(false);
    };
  }, [versions, online]);
  const fields = (id: string) => draft[id] ?? [empty()];
  function setFields(id: string, rows: AllocationLineDraft[]) {
    setDraft((current) => ({ ...current, [id]: rows }));
    setInvalid(undefined);
    // What did not load, or may have been saved, still has to be read again.
    setFailed((now) => (now === "refused" ? undefined : now));
  }
  async function submit() {
    if (
      !online ||
      loading ||
      request.current ||
      !offers?.length ||
      !sources.length ||
      failed === "unreachable"
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setFailed(undefined);
    setBusy(true);
    try {
      if (review) {
        const result = await api.saveAllocation(
          site,
          { ...review.body, review_token: review.value.token },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.kind === "ok") {
          onSaved(result.value.orders[0]?.id ?? "");
          return;
        }
        setSent(result.kind === "unreachable" ? draft : null);
        setFailed(result.kind);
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
        batch.current = { key, id: newDeviceId() };
      const body = { batch_id: batch.current.id, orders: grouped.orders };
      const result = await api.previewAllocation(site, body, controller.signal);
      if (controller.signal.aborted) return;
      if (result.kind === "ok") setReview({ body, value: result.value });
      // Nothing is saved by a preview, whatever became of it.
      else setFailed("refused");
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }
  const reviewed = review && online && sources.length > 0;
  const total =
    review &&
    purchaseOrderTotal(review.value.preview.map((terms) => ({ terms })));
  const title = review
    ? w.reviewOrders
    : sources.length > 1
      ? w.combine
      : w.split;
  return (
    <PurchasePage
      leave={leave}
      name={title}
      site={siteName}
      offline={online ? undefined : w.live}
      busy={busy}
      notes={[online && offers?.length === 0 && !unloaded ? w.noOffers : null]}
      foot={
        reviewed && total ? (
          <PurchaseWords strong>
            {`${w.total} · ${total.total} ${total.currency}`}
          </PurchaseWords>
        ) : null
      }
      actions={[
        ...(review
          ? [
              {
                id: "back",
                label: w.back,
                disabled: busy,
                onPress: () => setReview(undefined),
              },
            ]
          : []),
        {
          id: "save",
          label: review ? w.saveOrders : w.reviewOrders,
          filled: true,
          disabled:
            !online ||
            loading ||
            busy ||
            !offers?.length ||
            !sources.length ||
            failed === "unreachable",
          onPress: () => void submit(),
        },
      ]}
    >
      {!online || loading || sources.length > 0 ? null : unloaded ? (
        <PurchaseLoadProblem
          refused={false}
          title={t("mobile.purchases.loadFailed")}
          retry={refresh}
        />
      ) : (
        <PurchaseWords>{w.denied}</PurchaseWords>
      )}
      {failed ? (
        <Note
          tone="redline"
          icon="alert"
          body={
            failed === "load"
              ? t("mobile.purchases.optionsFailed")
              : failed === "unreachable"
                ? changeProblem(failed)
                : w.allocationRefresh
          }
          action={
            <ActionButton
              label={w.refreshRequests}
              tone="secondary"
              size="list"
              onPress={() => {
                setReview(undefined);
                setOffers(undefined);
                setFailed(undefined);
                setAttempt((n) => n + 1);
                refresh();
              }}
            />
          }
        />
      ) : null}
      {loading || (!offers && !failed && online) ? (
        <SkeletonRows flush rows={3} label={w.loadingOffers} />
      ) : null}
      {reviewed
        ? review.value.preview.map((order) => (
            <Section
              key={order.vendor_id}
              flush
              title={
                offers?.find((offer) => offer.vendor_id === order.vendor_id)
                  ?.vendor_name
              }
              foot={allocationApprovalText(order)}
            >
              {order.lines.map((line) => (
                <OrderedLine
                  key={line.request_id}
                  line={line}
                  currency={order.currency}
                  source={sources.find(({ id }) => id === line.request_id)}
                />
              ))}
              <PurchaseFact
                total
                label={w.total}
                value={`${formatMinor(BigInt(order.total_minor))} ${order.currency}`}
              />
            </Section>
          ))
        : sources.map((source) => (
            <View key={source.id} style={styles.fields}>
              <Section
                flush
                title={[source.code, source.part_name]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <PanelRow>
                  <PurchaseWords>
                    {`${w.requested} ${source.terms.stock_units} · ${allocationBalanceText(source, fields(source.id))}`}
                  </PurchaseWords>
                </PanelRow>
              </Section>
              {!source.allocation_remaining ? (
                <PurchaseWords>{w.noBalance}</PurchaseWords>
              ) : null}
              {fields(source.id).map((row, index, all) => (
                <AllocationRow
                  key={index}
                  source={source}
                  row={row}
                  rows={sources.flatMap(({ id }) => fields(id))}
                  offers={offers}
                  fault={
                    invalid?.invalid === source.id && invalid.row === index
                      ? invalid.field
                      : undefined
                  }
                  enabled={online && !busy && !!source.allocation_remaining}
                  change={(value) =>
                    setFields(
                      source.id,
                      all.map((field, i) => (index === i ? value : field)),
                    )
                  }
                  discard={
                    all.length > 1
                      ? () =>
                          setFields(
                            source.id,
                            all.filter((_, i) => i !== index),
                          )
                      : undefined
                  }
                />
              ))}
              <ActionButton
                label={w.addVendor}
                tone="secondary"
                icon="plus"
                size="list"
                disabled={busy || !online || !source.allocation_remaining}
                onPress={() =>
                  setFields(source.id, [...fields(source.id), empty()])
                }
              />
            </View>
          ))}
    </PurchasePage>
  );
}

/** One line of an order before it is saved: what it holds, and its amount. */
function OrderedLine({
  line,
  currency,
  source,
}: {
  line: AllocationPreview["preview"][number]["lines"][number];
  currency: string;
  source: PurchaseRequestRecord | undefined;
}) {
  const { colors } = useShell();
  const destination = source?.destination;
  const name = [source?.code, source?.part_name].filter(Boolean).join(" · ");
  const amount = `${line.terms.total_cost} ${currency}`;
  const under = [
    ...(destination
      ? [
          `${directPurchaseCopy.label(destination.line_kind)} · ${purchaseDestinationLabel(destination)}`,
        ]
      : []),
    `${w.assigned} ${line.units} · ${purchasePackLine(line.terms)} · ${destination ? w.units : w.stockUnits} ${line.terms.stock_units} · ${w.packExcess} ${line.terms.stock_units - line.units}`,
    `${w.expected} ${purchaseDay(line.terms.expected_date)}`,
  ];
  return (
    <ListRow
      title={name}
      titleLines="wrap"
      figure={amount}
      figureColor={colors.textPrimary}
      under={under.map((text) => (
        <PurchaseWords key={text}>{text}</PurchaseWords>
      ))}
      label={spokenParts([name, ...under, amount])}
    />
  );
}

/** One vendor's part of a request: who, how many, and for which jobs. */
function AllocationRow({
  source,
  row,
  rows,
  offers,
  fault,
  enabled,
  change,
  discard,
}: {
  source: PurchaseRequestRecord;
  row: AllocationLineDraft;
  /** Every row on the page: a vendor's order is all of its rows. */
  rows: AllocationLineDraft[];
  offers: PartVendorSummary[] | undefined;
  fault: string | undefined;
  enabled: boolean;
  change: (row: AllocationLineDraft) => void;
  discard: (() => void) | undefined;
}) {
  const priced = offers?.filter(
    (offer) => offer.part_id === source.part_id && offer.last_price !== null,
  );
  const error = (field: string) =>
    fault === field ? w.allocationError : undefined;
  return (
    <View style={styles.fields}>
      <FieldFrame label={w.vendor} named={false} error={error("offer")}>
        {priced && priced.length > 0 ? (
          <Panel>
            {priced.map((offer) => (
              <PurchaseChoice
                key={offer.id}
                label={offer.vendor_name}
                selected={offer.id === row.offer}
                hint={error("offer")}
                disabled={!enabled}
                choose={() => change({ ...row, offer: offer.id })}
              />
            ))}
          </Panel>
        ) : priced ? (
          <PurchaseWords>{w.noOffers}</PurchaseWords>
        ) : null}
      </FieldFrame>
      <PurchaseField
        label={w.units}
        value={row.units}
        numeric
        disabled={!enabled}
        error={error("units")}
        change={(units) => change({ ...row, units })}
      />
      {source.allocation_jobs?.map((job) => (
        <PurchaseField
          key={job.work_order_id}
          label={`${purchaseJobLabel(job)} · ${w.jobUnits} ${job.units}`}
          value={row.jobs[job.work_order_id] ?? ""}
          numeric
          disabled={!enabled}
          error={error(job.work_order_id)}
          change={(value) =>
            change({
              ...row,
              jobs: { ...row.jobs, [job.work_order_id]: value },
            })
          }
        />
      ))}
      {allocationRowText(
        row,
        rows,
        offers ?? [],
        Boolean(source.destination),
      ).map((text) => (
        <PurchaseWords key={text}>{text}</PurchaseWords>
      ))}
      {discard ? (
        <ActionButton
          label={w.discard}
          tone="secondary"
          size="list"
          disabled={!enabled}
          onPress={discard}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.md },
});
