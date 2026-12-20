import { t } from "@hum/i18n/mobile";
import {
  allocatedPurchaseRows,
  directPurchaseCopy,
  type PurchaseRequestRecord,
  type parseReceivablePurchaseOrders,
  purchaseDestinationLabel,
  purchaseExceptionCopy,
  purchaseJobLabel,
  purchaseQueueDetail,
  purchaseServiceDatePath,
  type ReplenishmentSuggestion,
  receivingCopy,
  replenishmentRows,
  replenishmentWords,
  transferWords,
  vendorCopy,
  vendorMoney,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AppState, Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  PhoneCommentComposer,
  PhoneCommentRow,
  usePhoneCommentControls,
  usePhoneComments,
} from "../comments/Thread.tsx";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { PhoneAllocatedOrder } from "./PhoneAllocatedOrder.tsx";
import { PhoneDeliveryResolution } from "./PhoneDeliveryResolution.tsx";
import { PhonePurchaseAllocations } from "./PhonePurchaseAllocations.tsx";
import {
  PhonePurchaseReceiving,
  PhoneReceiptSources,
} from "./PhonePurchaseReceiving.tsx";
import { PhoneServiceVendorDate } from "./PhoneServiceVendorDate.tsx";
import { PurchaseDraftScreen } from "./PurchaseDraftScreen.tsx";
import {
  PurchaseChoice,
  PurchaseField,
  PurchaseQuoteView,
} from "./PurchaseFixtureScreen.tsx";
import { withCode } from "./purchase-code.tsx";
import type {
  PhonePurchaseAction,
  PhonePurchaseRecord,
  PhonePurchases,
} from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

export type PurchaseTarget = {
  kind: "request" | "order" | "allocation" | "stockAlert";
  id: string;
  commentId?: string;
};
type ViewData =
  | { kind: "list"; rows: PurchaseRequestRecord[]; next: string | null }
  | { kind: "record"; record: PhonePurchaseRecord }
  | { kind: "unavailable" };

export function PurchaseOrderNotice({
  api,
  target,
  siteId,
  siteName,
  timeZone,
  prepare,
  jobs,
  canReceive,
  renderReceiptFab,
  online,
  onClose,
  onOpenJob,
}: {
  api: PhonePurchases;
  target: PurchaseTarget | null;
  siteId: string;
  siteName: string;
  timeZone: string;
  prepare: PartsApi | undefined;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title">[];
  canReceive: boolean;
  renderReceiptFab: (open: () => void, label: string) => ReactNode;
  online: boolean;
  onClose: () => void;
  onOpenJob?: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const [selection, select] = useState(target);
  const [receiving, setReceiving] = useState(false);
  const [pickingReceipt, setPickingReceipt] = useState(false);
  const [receiptSearch, setReceiptSearch] = useState("");
  const [pickerRevision, refreshPicker] = useState(0);
  const pickerKey = JSON.stringify([
    siteId,
    receiptSearch,
    pickerRevision,
    online,
  ]);
  const [eligible, setEligible] = useState<{
    key: string;
    rows: ReturnType<typeof parseReceivablePurchaseOrders> | null;
  }>();
  const pickerRows = eligible?.key === pickerKey ? eligible.rows : undefined;
  useEffect(() => {
    setEligible(undefined);
    if (!pickingReceipt || selection || !canReceive || !online) return;
    const controller = new AbortController();
    const delay = setTimeout(() => {
      void api
        .receivable(siteId, receiptSearch, controller.signal)
        .then((answer) => {
          if (!controller.signal.aborted)
            setEligible({
              key: pickerKey,
              rows: answer.kind === "ok" ? answer.value : null,
            });
        });
    }, 250);
    return () => {
      clearTimeout(delay);
      controller.abort();
    };
  }, [
    api,
    pickingReceipt,
    pickerKey,
    selection,
    siteId,
    receiptSearch,
    online,
    canReceive,
  ]);
  const [suggestion, setSuggestion] =
    useState<ReplenishmentSuggestion | null>();
  const readAlert = prepare?.stockAlert;
  const alertId = selection?.kind === "stockAlert" ? selection.id : null;
  useEffect(() => {
    if (!alertId || !online || !readAlert) return;
    const controller = new AbortController();
    void readAlert(siteId, alertId, controller.signal).then((answer) => {
      if (!controller.signal.aborted)
        setSuggestion(answer.kind === "ok" ? answer.value : null);
    });
    return () => controller.abort();
  }, [alertId, online, readAlert, siteId]);
  const [editor, setEditor] = useState<"new" | PurchaseRequestRecord | null>(
    null,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [allocation, setAllocation] = useState<string[] | null>(null);
  const [sources, setSources] = useState<PurchaseRequestRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [sourceRevision, refreshSources] = useState(0);
  useEffect(() => {
    if (!allocation || !online) return;
    const controller = new AbortController();
    setRefreshing(true);
    void Promise.all(
      allocation.map((id) =>
        api.record(siteId, { id, kind: "request" }, controller.signal),
      ),
    ).then((answers) => {
      if (controller.signal.aborted) return;
      setSources(
        answers.every((answer) => answer.kind === "ok")
          ? answers.flatMap((answer) =>
              answer.kind === "ok" ? [answer.value] : [],
            )
          : [],
      );
      setRefreshing(false);
    });
    return () => controller.abort();
  }, [api, allocation, online, siteId, sourceRevision]);
  const [orders, showOrders] = useState(false);
  const [cursors, setCursors] = useState<string[]>([]);
  const before = cursors.at(-1);
  const [revision, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; data: ViewData }>();
  const [confirmVersion, setConfirmVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const write = useRef<AbortController | null>(null);
  const key = JSON.stringify([selection, before, revision, online]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        retry((n) => n + 1);
        refreshPicker((n) => n + 1);
      }
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (pickingReceipt && !selection) return;
    if (!online) {
      setConfirmVersion(null);
      return;
    }
    if (selection?.kind === "allocation" || selection?.kind === "stockAlert")
      return;
    const request = selection
      ? api
          .record(
            siteId,
            { id: selection.id, kind: selection.kind },
            controller.signal,
          )
          .then(
            (answer): ViewData =>
              answer.kind === "ok"
                ? { kind: "record", record: answer.value }
                : { kind: "unavailable" },
          )
      : api
          .list(siteId, controller.signal, before)
          .then(
            (answer): ViewData =>
              answer.kind === "ok"
                ? { kind: "list", ...answer.value }
                : { kind: "unavailable" },
          );
    void request.then((data) => {
      if (!controller.signal.aborted) setResult({ key, data });
    });
    return () => controller.abort();
  }, [api, before, key, online, pickingReceipt, selection, siteId]);
  useEffect(() => () => write.current?.abort(), []);

  const listedAllocations =
    orders && result?.key === key && result.data.kind === "list"
      ? allocatedPurchaseRows(result.data.rows)
      : [];

  const cached = result?.data.kind === "record" ? result.data.record : null;
  const hasCachedSelection =
    selection &&
    cached &&
    (selection.kind === "request" ? cached.id : cached.order?.id) ===
      selection.id;
  const current =
    result && (online ? result.key === key : hasCachedSelection)
      ? result.data
      : null;
  const record = current?.kind === "record" ? current.record : null;
  const version = record?.order ?? record;
  const actions = online ? (record?.available_actions ?? []) : [];
  const decisionKey = version
    ? JSON.stringify([key, version.id, version.version])
    : null;
  const confirm = confirmVersion !== null && confirmVersion === decisionKey;
  async function act(action: PhonePurchaseAction) {
    if (!record || write.current || !online) return;
    if (action === "dispatch" && !confirm) {
      setConfirmVersion(decisionKey);
      return;
    }
    const controller = new AbortController();
    write.current = controller;
    setConfirmVersion(null);
    setBusy(true);
    setMessage("");
    const answer = await api.act(record, action, controller.signal);
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    if (answer.kind === "ok") {
      setResult({ key, data: { kind: "record", record: answer.value } });
      setMessage(action === "dispatch" ? w.recorded : w.saved);
    } else {
      setMessage(action === "dispatch" ? w.sendAgain : w.conflict);
      retry((n) => n + 1);
    }
  }

  const receiptShortcut =
    orders && !pickingReceipt && !selection && canReceive && online;
  function openReceiptPicker() {
    setReceiptSearch("");
    refreshPicker((n) => n + 1);
    setPickingReceipt(true);
  }

  const [allocatedReceiptUnconfirmed, setAllocatedReceiptUnconfirmed] =
    useState(false);
  function back() {
    if (allocatedReceiptUnconfirmed) return;
    if (receiving) {
      setReceiving(false);
    } else if (allocation) {
      setAllocation(null);
      setSources([]);
    } else if (editor) {
      setEditor(null);
    } else if (pickingReceipt && !selection) {
      setPickingReceipt(false);
    } else if (!selection || target) {
      onClose();
    } else if (!busy) {
      setConfirmVersion(null);
      setMessage("");
      select(null);
    }
  }

  return (
    <Modal presentationStyle="pageSheet" visible onRequestClose={back}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
        <ScrollView
          key={selection?.id ?? "queue"}
          contentContainerStyle={{
            padding: spacing.md,
            gap: spacing.md,
            ...(receiptShortcut && platform === "android"
              ? { paddingBottom: spacing.md + 72 }
              : {}),
          }}
        >
          <Button onPress={back}>
            {(selection && !target) || pickingReceipt
              ? w.back
              : transferWords.cancel}
          </Button>
          <Note>{siteName}</Note>
          <HumText
            accessibilityRole="header"
            type="title-section"
            color={colors.textPrimary}
          >
            {pickingReceipt && !selection
              ? receivingCopy.chooseOrder
              : selection?.kind === "stockAlert" || (editor === "new" && online)
                ? w.newRequest
                : editor && online
                  ? w.edit
                  : (record?.vendor_name ??
                    (selection?.kind === "order" ? w.order : w.title))}
          </HumText>
          {selection?.kind === "stockAlert" ? (
            suggestion && prepare ? (
              <>
                {!online && <Note>{replenishmentWords.offline()}</Note>}
                <PurchaseDraftScreen
                  api={api}
                  parts={prepare}
                  jobs={jobs}
                  site={{ id: siteId, timeZone }}
                  record={null}
                  suggestion={suggestion}
                  alertId={selection.id}
                  offline={!online}
                  onOpenRequest={(id) => select({ id, kind: "request" })}
                  onOpenJob={onOpenJob}
                  onCancel={onClose}
                  onSave={onClose}
                />
              </>
            ) : online && readAlert && suggestion === undefined ? (
              <View>
                <Note>{replenishmentWords.loading()}</Note>
                {replenishmentRows().map(([label]) => (
                  <Note key={label}>{label} …</Note>
                ))}
              </View>
            ) : (
              <Note>{w.denied}</Note>
            )
          ) : receiving && record?.receivingOrder ? (
            <PhonePurchaseReceiving
              api={api}
              order={record.receivingOrder}
              onOpenRequest={(id) => {
                setReceiving(false);
                select({ kind: "request", id });
              }}
              onOpenJob={onOpenJob}
              online={online}
              onSaved={() => {
                setReceiving(false);
                retry((n) => n + 1);
              }}
            />
          ) : pickingReceipt && !selection ? (
            !canReceive ? (
              <Note>{w.denied}</Note>
            ) : !online ? (
              <Note>{w.live}</Note>
            ) : (
              <>
                <PurchaseField
                  label={receivingCopy.searchOrder}
                  value={receiptSearch}
                  change={setReceiptSearch}
                />
                {pickerRows === null ? (
                  <>
                    <Note>{w.denied}</Note>
                    <Button onPress={() => refreshPicker((n) => n + 1)}>
                      {receivingCopy.refresh}
                    </Button>
                  </>
                ) : pickerRows === undefined ? (
                  <Note>{replenishmentWords.loading()}</Note>
                ) : pickerRows.length === 0 ? (
                  <Note>{receivingCopy.noOrders}</Note>
                ) : (
                  pickerRows.map(({ id, code, kind, vendor, due }) => (
                    <Button key={id} onPress={() => select({ kind, id })}>
                      {`${code ? `${code} · ` : ""}${vendor} · ${receivingCopy.due} ${due}`}
                    </Button>
                  ))
                )}
              </>
            )
          ) : selection?.kind === "allocation" ? (
            <PhoneAllocatedOrder
              key={selection.id}
              api={api}
              site={siteId}
              zone={timeZone}
              id={selection.id}
              online={online}
              revision={revision}
              onReceiptUnconfirmed={setAllocatedReceiptUnconfirmed}
              onOpenRequest={(id) => select({ kind: "request", id })}
              onOpenJob={onOpenJob}
            />
          ) : allocation && prepare ? (
            <PhonePurchaseAllocations
              key={siteId}
              api={api}
              catalogue={prepare}
              site={siteId}
              sources={refreshing || !online ? [] : sources}
              loading={refreshing}
              online={online}
              onBack={back}
              onSaved={(id) => {
                back();
                select({ kind: "allocation", id });
                setPicked([]);
                setMessage(w.allocationSaved);
                retry((n) => n + 1);
              }}
              refresh={() => refreshSources((n) => n + 1)}
            />
          ) : editor && prepare && online ? (
            <PurchaseDraftScreen
              api={api}
              parts={prepare}
              jobs={jobs}
              site={{ id: siteId, timeZone }}
              record={editor === "new" ? null : editor}
              onCancel={() => setEditor(null)}
              onSave={(updated) => {
                const order = updated.order;
                select({
                  kind: order ? "order" : "request",
                  id: order?.id ?? updated.id,
                });
                setEditor(null);
                setMessage(w.saved);
                retry((n) => n + 1);
              }}
            />
          ) : current?.kind === "list" ? (
            <>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: spacing.sm,
                }}
              >
                <PurchaseChoice
                  label={w.requests}
                  selected={!orders}
                  choose={() => showOrders(false)}
                />
                <PurchaseChoice
                  label={w.orders}
                  selected={orders}
                  choose={() => showOrders(true)}
                />
              </View>
              {receiptShortcut && platform === "ios" && (
                <Button onPress={openReceiptPicker}>
                  {receivingCopy.open}
                </Button>
              )}
              {!orders && prepare && online ? (
                <Button onPress={() => setEditor("new")}>{w.newRequest}</Button>
              ) : null}
              {orders &&
              listedAllocations.length === 0 &&
              current.rows.every((row) => row.order === null) ? (
                <Note>{w.empty}</Note>
              ) : null}
              {!orders && prepare && online && picked.length > 0 && (
                <Button
                  onPress={() => setAllocation(picked)}
                >{`${w.combine} · ${picked.length} · ${current.rows.filter((row) => picked.includes(row.id)).reduce((sum, row) => sum + (row.allocation_remaining ?? 0), 0)} ${w.stockUnits}`}</Button>
              )}
              {listedAllocations.map((order) => (
                <Pressable
                  key={order.id}
                  accessibilityRole="button"
                  onPress={() => select({ kind: "allocation", id: order.id })}
                  style={{
                    paddingVertical: spacing.sm,
                    borderTopWidth: 1,
                    borderTopColor: colors.hairline,
                    gap: 2,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: spacing.unit,
                    }}
                  >
                    <HumText type="row-title" color={colors.textPrimary}>
                      {withCode(
                        [order.code, order.vendor_name]
                          .filter(Boolean)
                          .join(" · "),
                        order.code,
                        { type: "row-title", color: colors.textPrimary },
                      )}
                    </HumText>
                    <HumText
                      type="meta"
                      color={colors.textSecondary}
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {vendorMoney(order.total_cost, order.currency)}
                    </HumText>
                  </View>
                  <Note>{`${siteName} · ${w[order.status]}`}</Note>
                  {order.first_part_name ? (
                    <Note>
                      {purchaseQueueDetail({
                        partName: order.first_part_name,
                        quantity: order.first_quantity,
                        unit: order.first_part_unit,
                        lineCount: order.line_count,
                      })}
                    </Note>
                  ) : null}
                </Pressable>
              ))}
              {current.rows.map((row) => {
                const shown = orders ? row.order : row;
                return shown ? (
                  <View key={shown.id}>
                    {!orders &&
                      prepare &&
                      online &&
                      (row.allocation_remaining ?? 0) > 0 && (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{
                            checked: picked.includes(row.id),
                          }}
                          onPress={() =>
                            setPicked((current) =>
                              current.includes(row.id)
                                ? current.filter((id) => id !== row.id)
                                : [...current, row.id],
                            )
                          }
                        >
                          <Note>{`${picked.includes(row.id) ? "✓" : "○"} ${row.part_name}`}</Note>
                        </Pressable>
                      )}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        select({
                          kind: orders ? "order" : "request",
                          id: shown.id,
                        })
                      }
                      style={{
                        paddingVertical: spacing.sm,
                        borderTopWidth: 1,
                        borderTopColor: colors.hairline,
                        gap: 2,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          gap: spacing.unit,
                        }}
                      >
                        <HumText type="row-title" color={colors.textPrimary}>
                          {withCode(
                            [shown.code, row.vendor_name]
                              .filter(Boolean)
                              .join(" · "),
                            shown.code,
                            { type: "row-title", color: colors.textPrimary },
                          )}
                        </HumText>
                        <HumText
                          type="meta"
                          color={colors.textSecondary}
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {vendorMoney(
                            shown.terms.total_cost,
                            shown.terms.currency,
                          )}
                        </HumText>
                      </View>
                      <Note>{`${siteName} · ${w[shown.status]}`}</Note>
                      <Note>
                        {purchaseQueueDetail({
                          partName: row.part_name,
                          quantity: shown.terms.stock_units,
                          unit: row.part_unit,
                        })}
                      </Note>
                    </Pressable>
                  </View>
                ) : null;
              })}
              {before ? (
                <Button onPress={() => setCursors((all) => all.slice(0, -1))}>
                  {t("mobile.documents.DocumentViewer.DocumentViewer.label.4")}
                </Button>
              ) : null}
              {current.next ? (
                <Button
                  onPress={() => {
                    const next = current.next;
                    if (next && next !== before)
                      setCursors((all) => [...all, next]);
                  }}
                >
                  {t("mobile.documents.DocumentViewer.DocumentViewer.label.5")}
                </Button>
              ) : null}
            </>
          ) : record && version ? (
            <>
              <Note>{`${w.version} ${version.version} · ${w[version.status]}`}</Note>
              <HumText type="row-title" color={colors.textPrimary}>
                {withCode(
                  [
                    version.code,
                    record.order ? record.vendor_name : record.part_name,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  version.code,
                  { type: "row-title", color: colors.textPrimary },
                )}
              </HumText>
              {record.order && <Note>{record.part_name}</Note>}
              {prepare &&
                online &&
                !record.order &&
                record.status === "approved" &&
                ((record.allocation_remaining ?? 0) > 0 ? (
                  <Button
                    onPress={() => setAllocation([record.id])}
                  >{`${w.split} · ${w.remaining} ${record.allocation_remaining}`}</Button>
                ) : (
                  <Note>{w.noBalance}</Note>
                ))}
              {online &&
                record.allocation_orders?.map((order) => (
                  <Button
                    key={order.id}
                    onPress={() => select({ kind: "allocation", id: order.id })}
                  >
                    {withCode(
                      [order.code, order.vendor_name, w[order.status]]
                        .filter(Boolean)
                        .join(" · "),
                      order.code,
                      { type: "row-title", color: colors.textPrimary },
                    )}
                  </Button>
                ))}
              <PurchaseQuoteView
                quote={{
                  terms: version.terms,
                  currency: version.terms.currency,
                  vendor: record.vendor_name,
                  lead_days: version.terms.lead_time_days,
                }}
              />
              {online &&
                record.receivingOrder?.receiving &&
                record.receivingOrder.receiving.history.length > 0 && (
                  <PhoneReceiptSources
                    source={record.receivingOrder.receiving}
                    part={record.part_name}
                    onOpenRequest={(id) => select({ kind: "request", id })}
                    onOpenJob={onOpenJob}
                  />
                )}
              {online && record.receivingOrder?.receiving?.enabled && (
                <Button onPress={() => setReceiving(true)}>
                  {record.receivingOrder?.destination?.line_kind === "service"
                    ? directPurchaseCopy.completeService
                    : receivingCopy.open}
                </Button>
              )}
              {online &&
                record.receivingOrder?.receiving?.history.map((receipt) => (
                  <View key={receipt.id}>
                    <Note>
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone,
                      }).format(new Date(receipt.received_at))}
                    </Note>
                    <Note>{`${receivingCopy.accepted} ${receipt.accepted} · ${receivingCopy.damaged} ${receipt.damaged} · ${receivingCopy.held} ${receipt.supplier_return || receipt.amendment?.status === "accepted" ? 0 : receipt.held} · ${receivingCopy.due} ${receipt.due}`}</Note>
                    {receipt.held_acceptance?.actor && (
                      <Note>
                        {record.receivingOrder?.code || record.order?.code
                          ? purchaseExceptionCopy.acceptedByAmendmentTo(
                              receipt.held_acceptance.actor,
                              record.receivingOrder?.code ??
                                record.order?.code ??
                                "",
                            )
                          : purchaseExceptionCopy.acceptedBy(
                              receipt.held_acceptance.actor,
                              receipt.held_acceptance.amendment_id,
                            )}
                      </Note>
                    )}
                  </View>
                ))}
              {record.destination && (
                <Button
                  disabled={!online || !onOpenJob}
                  onPress={() =>
                    record.destination &&
                    onOpenJob?.(record.destination.work_order_id)
                  }
                >
                  {`${directPurchaseCopy.label(record.destination.line_kind)} · ${purchaseDestinationLabel(record.destination)}`}
                </Button>
              )}
              {record.receivingOrder?.destination?.line_kind === "service" && (
                <PhoneServiceVendorDate
                  key={record.receivingOrder.service_date?.version ?? 0}
                  api={api}
                  path={purchaseServiceDatePath(
                    siteId,
                    record.receivingOrder.id,
                  )}
                  saved={record.receivingOrder.service_date ?? null}
                  dispatched={record.receivingOrder.status === "dispatched"}
                  editable={
                    online && !!record.receivingOrder.can_record_service_date
                  }
                  zone={timeZone}
                  refresh={() => retry((value) => value + 1)}
                />
              )}
              {record.receivingOrder && (
                <PhoneDeliveryResolution
                  api={api}
                  order={record.receivingOrder}
                  online={online}
                  reload={() => retry((n) => n + 1)}
                />
              )}
              {record.jobs.map((job) => (
                <Note
                  key={job.work_order_id}
                >{`${purchaseJobLabel(job)} · ${job.units} ${w.units}`}</Note>
              ))}
              {record.order && (
                <PurchaseOrderActivity
                  key={record.order.id}
                  id={record.order.id}
                  siteId={siteId}
                  label={record.part_name}
                  commentId={selection?.commentId}
                />
              )}
              {record.order &&
              prepare &&
              actions.includes("edit") &&
              !confirm ? (
                <Button disabled={busy} onPress={() => setEditor(record)}>
                  {w.edit}
                </Button>
              ) : null}
              {!online && <Note>{w.live}</Note>}
              {confirm && online ? (
                <>
                  <Note>{w.dispatchHelp}</Note>
                  <Button
                    onPress={() => void act("dispatch")}
                    disabled={!actions.includes("dispatch")}
                  >
                    {w.confirm}
                  </Button>
                  <Button onPress={() => setConfirmVersion(null)}>
                    {w.cancel}
                  </Button>
                </>
              ) : (
                (["approve", "reject", "create", "dispatch"] as const)
                  .filter((action) => actions.includes(action))
                  .map((action) => (
                    <Button
                      key={action}
                      onPress={() => void act(action)}
                      disabled={busy}
                    >
                      {w[action]}
                    </Button>
                  ))
              )}
            </>
          ) : (
            <>
              <Note error={current !== null}>
                {!online ? w.live : current ? w.denied : vendorCopy.loading}
              </Note>
              {current ? (
                <Button onPress={() => retry((n) => n + 1)}>{w.retry}</Button>
              ) : null}
            </>
          )}
          {message ? <Note>{message}</Note> : null}
        </ScrollView>
        {receiptShortcut &&
          platform === "android" &&
          renderReceiptFab(openReceiptPicker, receivingCopy.open)}
      </SafeAreaView>
    </Modal>
  );
}

function PurchaseOrderActivity({
  id,
  siteId,
  label,
  commentId,
}: {
  id: string;
  siteId: string;
  label: string;
  commentId?: string | undefined;
}) {
  const { colors } = useShell();
  const [show, setShow] = useState(commentId !== undefined);
  const thread = usePhoneComments(
    { table: "purchase_order", id },
    { siteId, id },
  );
  const controls = usePhoneCommentControls(id);
  if (!thread) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <HumText
        accessibilityRole="header"
        type="title-section"
        color={colors.textPrimary}
      >
        {w.activity}
      </HumText>
      <PurchaseChoice
        label={w.comments}
        selected={show}
        choose={() => setShow(!show)}
      />
      {show && (
        <>
          {thread.views.map((comment) => (
            <PhoneCommentRow
              key={comment.id}
              thread={thread}
              comment={comment}
              controls={controls}
              focused={comment.id === commentId}
            />
          ))}
          {thread.views.length === 0 && <Note>{w.empty}</Note>}
          <PhoneCommentComposer
            label={label}
            thread={thread}
            controls={controls}
          />
        </>
      )}
    </View>
  );
}
