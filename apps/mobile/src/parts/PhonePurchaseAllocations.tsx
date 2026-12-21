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
  spokenText,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { PurchaseChoice } from "./PurchaseFixtureScreen.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

const empty = (): AllocationLineDraft => ({ offer: "", units: "", jobs: {} });

export function PhonePurchaseAllocations({
  api,
  catalogue,
  site,
  sources,
  online,
  onBack,
  onSaved,
  refresh,
  loading,
}: {
  api: PhonePurchases;
  catalogue: PartsApi;
  site: string;
  sources: PurchaseRequestRecord[];
  online: boolean;
  onBack: () => void;
  onSaved: (id: string) => void;
  refresh: () => void;
  loading: boolean;
}) {
  const { colors } = useShell();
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
        catalogue.partVendors(site, part).offers(controller.signal),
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
        const result = await api.saveAllocation(
          site,
          { ...review.body, review_token: review.value.token },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.kind === "ok") onSaved(result.value.orders[0]?.id ?? "");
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
        batch.current = { key, id: newDeviceId() };
      const body = { batch_id: batch.current.id, orders: grouped.orders };
      const result = await api.previewAllocation(site, body, controller.signal);
      if (controller.signal.aborted) return;
      if (result.kind === "ok") setReview({ body, value: result.value });
      else setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }
  const inputStyle = {
    borderWidth: 1,
    borderColor: colors.hairline,
    color: colors.textPrimary,
    padding: spacing.sm,
  };
  return (
    <View style={{ gap: spacing.md }}>
      <Button
        disabled={busy}
        onPress={() => (review ? setReview(undefined) : onBack())}
      >
        {w.back}
      </Button>
      <HumText
        type="title-section"
        accessibilityRole="header"
        color={colors.textPrimary}
      >
        {review ? w.reviewOrders : sources.length > 1 ? w.combine : w.split}
      </HumText>
      {online && !loading && sources.length === 0 && <Note>{w.denied}</Note>}
      {!online && <Note>{w.live}</Note>}
      {failed && (
        <>
          <Note>{w.allocationRefresh}</Note>
          <Button
            onPress={() => {
              setReview(undefined);
              setOffers(undefined);
              setFailed(false);
              setAttempt((n) => n + 1);
              refresh();
            }}
          >
            {w.refreshRequests}
          </Button>
        </>
      )}
      {(loading || (!offers && !failed && online)) && (
        <View accessibilityLiveRegion="polite" style={{ gap: spacing.sm }}>
          <Note>{w.loadingOffers}</Note>
          {["100%", "80%", "95%"].map((width) => (
            <View
              key={width}
              accessible={false}
              style={{
                width: width as `${number}%`,
                height: 28,
                backgroundColor: colors.hairline,
                borderRadius: spacing.unit,
              }}
            />
          ))}
        </View>
      )}
      {online && !loading && offers?.length === 0 && <Note>{w.noOffers}</Note>}
      {review && online && sources.length > 0 && (
        <Note>{`${w.total} · ${formatMinor(review.value.preview.reduce((sum, order) => sum + BigInt(order.total_minor), 0n))} ${review.value.preview[0]?.currency ?? ""}`}</Note>
      )}
      {review && online && sources.length > 0
        ? review.value.preview.map((order) => (
            <View
              key={order.vendor_id}
              style={{
                gap: spacing.sm,
                borderTopWidth: 1,
                borderColor: colors.hairline,
              }}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {
                  offers?.find((offer) => offer.vendor_id === order.vendor_id)
                    ?.vendor_name
                }
              </HumText>
              <Note>{`${formatMinor(BigInt(order.total_minor))} ${order.currency} · ${allocationApprovalText(order)}`}</Note>
              {order.lines.map((line) => {
                const source = sources.find(({ id }) => id === line.request_id);
                const destination = source?.destination;
                return (
                  <View key={line.request_id}>
                    <HumText type="meta" color={colors.textSecondary}>
                      {withCode(
                        [source?.code, source?.part_name]
                          .filter(Boolean)
                          .join(" · "),
                        source?.code,
                        { type: "meta", color: colors.textSecondary },
                      )}
                    </HumText>
                    {destination && (
                      <Note>
                        {directPurchaseCopy.label(destination.line_kind)} ·{" "}
                        {purchaseDestinationLabel(destination)}
                      </Note>
                    )}
                    <Note>{`${w.assigned} ${line.units} · ${purchasePackLine(line.terms)} · ${destination ? w.units : w.stockUnits} ${line.terms.stock_units} · ${w.packExcess} ${line.terms.stock_units - line.units}`}</Note>
                    <Note>{`${w.expected} ${line.terms.expected_date ?? "–"} · ${line.terms.total_cost} ${order.currency}`}</Note>
                  </View>
                );
              })}
            </View>
          ))
        : sources.map((source) => (
            <View
              key={source.id}
              style={{
                gap: spacing.sm,
                borderTopWidth: 1,
                borderColor: colors.hairline,
              }}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {withCode(
                  [source.code, source.part_name].filter(Boolean).join(" · "),
                  source.code,
                  { type: "row-title", color: colors.textPrimary },
                )}
              </HumText>
              <Note>{`${w.requested} ${source.terms.stock_units} · ${allocationBalanceText(source, fields(source.id))}`}</Note>
              {!source.allocation_remaining && <Note>{w.noBalance}</Note>}
              {fields(source.id).map((row, index, all) => {
                const enabled =
                  online && !busy && !!source.allocation_remaining;
                const update = (value: AllocationLineDraft) =>
                  setFields(
                    source.id,
                    all.map((field, i) => (index === i ? value : field)),
                  );
                const error = (field: string) =>
                  invalid?.invalid === source.id &&
                  invalid.row === index &&
                  invalid.field === field
                    ? w.allocationError
                    : undefined;
                const message = (field: string) =>
                  error(field) && (
                    <View accessibilityLiveRegion="polite">
                      <Note>{error(field)}</Note>
                    </View>
                  );
                return (
                  <View key={index} style={{ gap: spacing.sm }}>
                    <Note>{w.vendor}</Note>
                    {offers
                      ?.filter(
                        (offer) =>
                          offer.part_id === source.part_id &&
                          offer.last_price !== null,
                      )
                      .map((offer) => (
                        <PurchaseChoice
                          key={offer.id}
                          label={offer.vendor_name}
                          selected={offer.id === row.offer}
                          hint={error("offer")}
                          choose={() => {
                            if (enabled) update({ ...row, offer: offer.id });
                          }}
                        />
                      ))}
                    {message("offer")}
                    <Note>{w.units}</Note>
                    <TextInput
                      keyboardType="number-pad"
                      accessibilityLabel={spokenText(w.units)}
                      accessibilityHint={error("units")}
                      editable={enabled}
                      style={inputStyle}
                      value={row.units}
                      onChangeText={(units) => update({ ...row, units })}
                    />
                    {message("units")}
                    {source.allocation_jobs?.map((job) => (
                      <View key={job.work_order_id}>
                        <Note>{`${purchaseJobLabel(job)} · ${w.jobUnits} ${job.units}`}</Note>
                        <TextInput
                          keyboardType="number-pad"
                          accessibilityLabel={spokenText(
                            `${w.jobUnits} ${purchaseJobLabel(job)}`,
                          )}
                          accessibilityHint={error(job.work_order_id)}
                          editable={enabled}
                          style={inputStyle}
                          value={row.jobs[job.work_order_id] ?? ""}
                          onChangeText={(value) =>
                            update({
                              ...row,
                              jobs: { ...row.jobs, [job.work_order_id]: value },
                            })
                          }
                        />
                        {message(job.work_order_id)}
                      </View>
                    ))}
                    {allocationRowText(
                      row,
                      sources.flatMap(({ id }) => fields(id)),
                      offers ?? [],
                      Boolean(source.destination),
                    ).map((text) => (
                      <Note key={text}>{text}</Note>
                    ))}
                    {all.length > 1 && (
                      <Button
                        disabled={!enabled}
                        onPress={() =>
                          setFields(
                            source.id,
                            all.filter((_, i) => i !== index),
                          )
                        }
                      >
                        {w.discard}
                      </Button>
                    )}
                  </View>
                );
              })}
              <Button
                disabled={busy || !online || !source.allocation_remaining}
                onPress={() =>
                  setFields(source.id, [...fields(source.id), empty()])
                }
              >
                {w.addVendor}
              </Button>
            </View>
          ))}
      <Button
        disabled={
          !online || loading || busy || !offers?.length || !sources.length
        }
        onPress={() => void submit()}
      >
        {review ? w.saveOrders : w.reviewOrders}
      </Button>
    </View>
  );
}
