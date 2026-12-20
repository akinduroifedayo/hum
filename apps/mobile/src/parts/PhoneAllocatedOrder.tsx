import {
  type AllocatedOrderDraft,
  type AllocatedOrderRecord,
  type AllocatedRevision,
  allocatedLineName,
  allocatedReceiptOrder,
  allocatedRevisionInput,
  directPurchaseCopy,
  type PurchaseDecision,
  purchaseDestinationLabel,
  purchaseExceptionCopy,
  purchaseJobLabel,
  purchaseServiceDatePath,
  receivingCopy,
  spokenText,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { HumText, useShell } from "../shell/ui";
import { PhoneAllocatedReceiving } from "./PhoneAllocatedReceiving.tsx";
import { PhoneDeliveryResolution } from "./PhoneDeliveryResolution.tsx";
import { PhoneOrderActivity } from "./PhoneOrderActivity.tsx";
import {
  PhonePurchaseReceiving,
  PhoneReceiptSources,
} from "./PhonePurchaseReceiving.tsx";
import { PhoneServiceVendorDate } from "./PhoneServiceVendorDate.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

export function PhoneAllocatedOrder({
  api,
  site,
  zone,
  id,
  online,
  revision,
  onOpenRequest,
  onOpenJob,
  onReceiptUnconfirmed,
}: {
  api: PhonePurchases;
  site: string;
  zone: string;
  id: string;
  online: boolean;
  revision: number;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
  onReceiptUnconfirmed: (unconfirmed: boolean) => void;
}) {
  const { colors } = useShell();
  const [record, setRecord] = useState<AllocatedOrderRecord>();
  const [receipt, setReceipt] = useState<AllocatedOrderRecord>();
  const [serviceReceipt, setServiceReceipt] = useState<string>();
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, reload] = useState(0);
  const [draft, setDraft] = useState<AllocatedOrderDraft>();
  const [review, setReview] = useState<AllocatedRevision>();
  const [editFailed, setEditFailed] = useState(false);
  const changeDraft = (value: AllocatedOrderDraft | undefined) => {
    setDraft(value);
    setReview(undefined);
    setEditFailed(false);
  };
  useEffect(() => {
    setDraft(undefined);
    setReview(undefined);
    setEditFailed(false);
  }, [site, id]);
  const [busy, setBusy] = useState(false);
  const write = useRef<AbortController | null>(null);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    setRecord(undefined);
    void api.allocatedOrder(site, id, controller.signal).then((answer) => {
      if (controller.signal.aborted) return;
      setRecord(answer.kind === "ok" ? answer.value : undefined);
      setFailed(answer.kind !== "ok");
      if (answer.kind !== "ok" || !answer.value.can_edit)
        changeDraft(undefined);
    });
    return () => controller.abort();
  }, [api, site, id, online, revision, attempt]);
  async function revise(save: boolean) {
    if (
      !draft ||
      !record?.can_edit ||
      !online ||
      write.current ||
      (save && !review)
    )
      return;
    const input = allocatedRevisionInput(draft, record.order.version);
    if (!input) return setEditFailed(true);
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    setEditFailed(false);
    let ok: boolean;
    if (save && review) {
      const answer = await api.saveAllocatedRevision(
        site,
        id,
        draft.line,
        { ...input, review_token: review.token },
        controller.signal,
      );
      ok = answer.kind === "ok";
    } else {
      const answer = await api.previewAllocatedRevision(
        site,
        id,
        draft.line,
        input,
        controller.signal,
      );
      ok = answer.kind === "ok";
      if (answer.kind === "ok" && !controller.signal.aborted)
        setReview(answer.value);
    }
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    if (!ok) {
      setEditFailed(true);
      setReview(undefined);
      reload((n) => n + 1);
    } else if (save) {
      changeDraft(undefined);
      reload((n) => n + 1);
    }
  }
  async function decide(decision: PurchaseDecision) {
    if (
      !record ||
      write.current ||
      !online ||
      !record.available_actions.includes(decision)
    )
      return;
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    const answer = await api.decideAllocation(
      site,
      id,
      {
        version: record.order.version,
        decision,
        reason: reason.trim() || null,
      },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    setFailed(answer.kind !== "ok");
    reload((n) => n + 1);
  }
  const lineName = (id: string) => allocatedLineName(record?.lines ?? [], id);
  return (
    <View style={{ gap: spacing.md }}>
      {!online && <Note>{w.live}</Note>}
      {failed && <Note>{w.conflict}</Note>}
      {failed && online && (
        <Button onPress={() => reload((n) => n + 1)}>{w.retry}</Button>
      )}
      {receipt && (
        <PhoneAllocatedReceiving
          api={api}
          order={receipt}
          online={Boolean(online && record)}
          onOpenRequest={onOpenRequest}
          onOpenJob={onOpenJob}
          onUnconfirmed={onReceiptUnconfirmed}
          onBack={() => setReceipt(undefined)}
          onSaved={() => {
            setReceipt(undefined);
            reload((n) => n + 1);
          }}
        />
      )}
      {!receipt && online && record && (
        <>
          <HumText
            type="title-section"
            accessibilityRole="header"
            color={colors.textPrimary}
          >
            {withCode(
              [record.order.code, record.vendor_name]
                .filter(Boolean)
                .join(" · "),
              record.order.code,
              { type: "title-section", color: colors.textPrimary },
            )}
          </HumText>
          <Note>{`${w.version} ${record.order.version} · ${w[record.order.status]}`}</Note>
          {record.lines.some(
            ({ destination, receiving }) =>
              receiving?.enabled && destination?.line_kind !== "service",
          ) && (
            <Button onPress={() => setReceipt(record)}>
              {receivingCopy.open}
            </Button>
          )}
          {record.lines.map((line) => {
            const receivingOrder = allocatedReceiptOrder(record, line);
            return (
              <View key={line.id}>
                <HumText type="meta" color={colors.textSecondary}>
                  {withCode(
                    [line.request_code, line.part_name]
                      .filter(Boolean)
                      .join(" · "),
                    line.request_code,
                    { type: "meta", color: colors.textSecondary },
                  )}{" "}
                  ·{" "}
                  {directPurchaseCopy.label(
                    line.destination?.line_kind ?? "stock",
                  )}
                </HumText>
                {line.destination && (
                  <Button
                    disabled={!onOpenJob}
                    onPress={() =>
                      line.destination &&
                      onOpenJob?.(line.destination.work_order_id)
                    }
                  >
                    {purchaseDestinationLabel(line.destination)}
                  </Button>
                )}
                {line.destination?.line_kind === "service" && (
                  <>
                    <PhoneServiceVendorDate
                      key={line.service_date?.version ?? 0}
                      api={api}
                      path={purchaseServiceDatePath(site, id, line.id)}
                      saved={line.service_date ?? null}
                      dispatched={record.order.status === "dispatched"}
                      editable={online && !!line.can_record_service_date}
                      zone={zone}
                      refresh={() => reload((value) => value + 1)}
                    />
                    {receivingOrder?.receiving?.enabled &&
                      (serviceReceipt === line.id ? (
                        <PhonePurchaseReceiving
                          api={api}
                          order={receivingOrder}
                          allocationLine={line.id}
                          online={online}
                          onOpenRequest={onOpenRequest}
                          onOpenJob={onOpenJob}
                          onSaved={() => {
                            setServiceReceipt(undefined);
                            reload((value) => value + 1);
                          }}
                        />
                      ) : (
                        <Button
                          disabled={!online}
                          onPress={() => setServiceReceipt(line.id)}
                        >
                          {directPurchaseCopy.completeService}
                        </Button>
                      ))}
                  </>
                )}
                <Note>{`${line.destination ? w.units : w.stockUnits} ${line.terms.stock_units} · ${w.packs} ${line.terms.packs ?? w.unknown} · ${line.terms.total_cost} ${line.terms.currency}`}</Note>
                <Note>{`${w.expected} ${line.terms.expected_date ?? "–"}`}</Note>
                {line.jobs.map((job) => (
                  <Note
                    key={job.work_order_id}
                  >{`${purchaseJobLabel(job)} · ${w.jobUnits} ${job.units}`}</Note>
                ))}
                {line.receiving && line.receiving.history.length > 0 && (
                  <PhoneReceiptSources
                    source={line.receiving}
                    part={line.part_name}
                    onOpenRequest={onOpenRequest}
                    onOpenJob={onOpenJob}
                  />
                )}
                {line.receiving?.history.map((row) => (
                  <View key={row.id}>
                    <Note>
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: zone,
                      }).format(new Date(row.received_at))}
                    </Note>
                    <Note>{`${receivingCopy.accepted} ${row.accepted} · ${receivingCopy.damaged} ${row.damaged} · ${receivingCopy.held} ${row.supplier_return || row.amendment?.status === "accepted" ? 0 : row.held} · ${receivingCopy.due} ${row.due}`}</Note>
                    {row.held_acceptance?.actor && (
                      <Note>
                        {record.order.code
                          ? withCode(
                              purchaseExceptionCopy.acceptedByAmendmentTo(
                                row.held_acceptance.actor,
                                record.order.code,
                              ),
                              record.order.code,
                              { type: "meta", color: colors.textSecondary },
                            )
                          : purchaseExceptionCopy.acceptedBy(
                              row.held_acceptance.actor,
                              row.held_acceptance.amendment_id,
                            )}
                      </Note>
                    )}
                  </View>
                ))}
                {receivingOrder && (
                  <PhoneDeliveryResolution
                    api={api}
                    order={receivingOrder}
                    line={line.id}
                    online={online}
                    reload={() => reload((n) => n + 1)}
                  />
                )}
                {record.can_edit && !draft && (
                  <Button
                    onPress={() =>
                      changeDraft({
                        line: line.id,
                        units: String(line.assigned_units),
                        date: line.terms.expected_date ?? "",
                        vendor: "",
                      })
                    }
                  >
                    {w.edit}
                  </Button>
                )}
              </View>
            );
          })}
          {record.can_edit && draft && (
            <View style={{ gap: spacing.sm }}>
              <Note>{lineName(draft.line)}</Note>
              <Note>{w.units}</Note>
              <TextInput
                accessibilityLabel={spokenText(w.units)}
                keyboardType="number-pad"
                editable={!busy}
                value={draft.units}
                onChangeText={(units) => changeDraft({ ...draft, units })}
                style={{ color: colors.textPrimary, padding: spacing.sm }}
              />
              <Note>{w.expected}</Note>
              <TextInput
                accessibilityLabel={spokenText(w.expected)}
                // i18n-ignore: ISO 8601 date input format
                placeholder="YYYY-MM-DD"
                editable={!busy}
                value={draft.date}
                onChangeText={(date) => changeDraft({ ...draft, date })}
                style={{ color: colors.textPrimary, padding: spacing.sm }}
              />
              {record.vendors.length > 0 && (
                <>
                  <Note>{w.vendor}</Note>
                  {[
                    { id: "", name: record.vendor_name },
                    ...record.vendors,
                  ].map((vendor) => (
                    <Button
                      key={vendor.id}
                      disabled={busy || draft.vendor === vendor.id}
                      onPress={() =>
                        changeDraft({ ...draft, vendor: vendor.id, date: "" })
                      }
                    >
                      {vendor.name}
                    </Button>
                  ))}
                </>
              )}
              {editFailed && <Note>{w.conflict}</Note>}
              {review && (
                <>
                  <Note>{w[review.preview.status]}</Note>
                  {review.preview.lines.map((line) => (
                    <Note
                      key={line.id}
                    >{`${lineName(line.id)} · ${w.units} ${line.assigned_units} · ${w.stockUnits} ${line.terms.stock_units} · ${w.packs} ${line.terms.packs ?? w.unknown} · ${w.expected} ${line.terms.expected_date ?? "–"} · ${line.terms.total_cost} ${review.preview.currency}`}</Note>
                  ))}
                </>
              )}
              <Button
                disabled={busy}
                onPress={() => void revise(Boolean(review))}
              >
                {review ? w.save : w.review}
              </Button>
              <Button disabled={busy} onPress={() => changeDraft(undefined)}>
                {w.cancel}
              </Button>
            </View>
          )}
          {record.order.decision_reason && (
            <Note>{`${w.decisionReason} · ${record.order.decision_reason}`}</Note>
          )}
          {record.available_actions.length > 0 && (
            <>
              <Note>{w.decisionReason}</Note>
              <TextInput
                accessibilityLabel={spokenText(w.decisionReason)}
                multiline
                maxLength={2000}
                value={reason}
                onChangeText={setReason}
                style={{
                  color: colors.textPrimary,
                  borderColor: colors.hairline,
                  borderWidth: 1,
                  padding: spacing.sm,
                }}
              />
              {record.available_actions.map((action) => (
                <Button
                  key={action}
                  disabled={busy || (action === "reject" && !reason.trim())}
                  onPress={() => void decide(action)}
                >
                  {w[action]}
                </Button>
              ))}
            </>
          )}
          {record.dispatch && (
            <PhoneOrderActivity dispatch={record.dispatch} timeZone={zone} />
          )}
        </>
      )}
    </View>
  );
}
