import { t } from "@hum/i18n/mobile";
import {
  type PurchaseOrderRecord,
  type PurchaseRequestRecord,
  type PurchaseSuggestion,
  type parseReceivablePurchaseOrders,
  type ReplenishmentSuggestion,
  receivingCopy,
  replenishmentRows,
  replenishmentWords,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { SkeletonRows } from "../asset-types/ui";
import { useShell } from "../shell/ui";
import { useWindowLeave, type WindowHandle } from "../shell/window-leave.ts";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Panel } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { PhoneAllocatedOrder } from "./PhoneAllocatedOrder.tsx";
import { PhonePurchaseAllocations } from "./PhonePurchaseAllocations.tsx";
import { PhonePurchaseReceiving } from "./PhonePurchaseReceiving.tsx";
import { PurchaseDraftScreen } from "./PurchaseDraftScreen.tsx";
import { PurchaseList, type PurchaseOpened } from "./PurchaseList.tsx";
import {
  type PurchaseMessage,
  PurchasePage,
  PurchaseWindow,
} from "./PurchasePage.tsx";
import {
  PurchaseFact,
  PurchaseLoadProblem,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import { PurchaseReceiptPicker } from "./PurchaseReceiptPicker.tsx";
import { PurchaseRecord } from "./PurchaseRecord.tsx";
import { changeProblem } from "./purchase-look.ts";
import type {
  PhonePurchaseAction,
  PhonePurchaseRecord,
  PhonePurchases,
} from "./purchase-order-api.ts";
import type { PurchaseTarget } from "./purchase-target.ts";

type ViewData =
  | { kind: "list"; rows: PurchaseRequestRecord[]; next: string | null }
  | { kind: "record"; record: PhonePurchaseRecord }
  | { kind: "failed"; refused: boolean };

export function PurchaseOrderNotice({
  ref,
  api,
  target,
  siteId,
  siteName,
  timeZone,
  currency,
  prepare,
  jobs,
  canReceive,
  renderReceiptFab,
  online,
  onClose,
  onOpenJob,
}: {
  ref?: Ref<WindowHandle>;
  api: PhonePurchases;
  target: PurchaseTarget | null;
  siteId: string;
  siteName: string;
  timeZone: string;
  /** The site's, which an approval limit is in. */
  currency?: string;
  prepare: PartsApi | undefined;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title">[];
  canReceive: boolean;
  renderReceiptFab: (open: () => void, label: string) => ReactNode;
  online: boolean;
  onClose: () => void;
  onOpenJob?: (id: string) => void;
}) {
  const android = useShell().platform === "android";
  const [selection, select] = useState(target);
  /** The order a delivery is entered for. The form outlives a new read of it. */
  const [receiving, setReceiving] = useState<PurchaseOrderRecord | null>(null);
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
    refused: boolean;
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
              refused: answer.kind === "refused",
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
  const [suggestion, setSuggestion] = useState<
    ReplenishmentSuggestion | "refused" | "unreachable"
  >();
  const [alertRevision, refreshAlert] = useState(0);
  const readAlert = prepare?.stockAlert;
  const alertId = selection?.kind === "stockAlert" ? selection.id : null;
  useEffect(() => {
    if (!alertId || !online || !readAlert) return;
    const controller = new AbortController();
    void readAlert(siteId, alertId, controller.signal).then((answer) => {
      if (!controller.signal.aborted)
        setSuggestion(answer.kind === "ok" ? answer.value : answer.kind);
    });
    return () => controller.abort();
  }, [alertId, online, readAlert, siteId, alertRevision]);
  const [editor, setEditor] = useState<"new" | PurchaseRequestRecord | null>(
    null,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [allocation, setAllocation] = useState<string[] | null>(null);
  const [sources, setSources] = useState<PurchaseRequestRecord[]>([]);
  const [unloaded, setUnloaded] = useState(false);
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
      setUnloaded(
        answers.some((answer) => answer.kind === "unreachable") &&
          !answers.some((answer) => answer.kind === "refused"),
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
  const [message, setMessage] = useState<PurchaseMessage | null>(null);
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
    if (
      selection?.kind === "allocation" ||
      selection?.kind === "stockAlert" ||
      selection?.kind === "suggestion"
    )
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
                : { kind: "failed", refused: answer.kind === "refused" },
          )
      : api
          .list(siteId, controller.signal, before)
          .then(
            (answer): ViewData =>
              answer.kind === "ok"
                ? { kind: "list", ...answer.value }
                : { kind: "failed", refused: answer.kind === "refused" },
          );
    void request.then((data) => {
      if (controller.signal.aborted) return;
      setResult({ key, data });
      if (data.kind === "failed" && data.refused) setReceiving(null);
    });
    return () => controller.abort();
  }, [api, before, key, online, pickingReceipt, selection, siteId]);
  useEffect(() => () => write.current?.abort(), []);
  // What an automation rule suggested (#1502). It is read again when the phone
  // is back and after Hum refuses the form, which keeps what was entered.
  const [suggested, setSuggested] = useState<
    PurchaseSuggestion | "refused" | "unreachable"
  >();
  const suggestedId = selection?.kind === "suggestion" ? selection.id : null;
  const mayPrepare = prepare !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` asks for it again.
  useEffect(() => {
    if (!suggestedId || !online || !mayPrepare) return;
    const controller = new AbortController();
    void api
      .suggestion(siteId, suggestedId, controller.signal)
      .then((answer) => {
        if (controller.signal.aborted) return;
        // Someone has submitted it already, so their request is what there is.
        if (answer.kind === "ok" && answer.value.request_id)
          return select({ kind: "request", id: answer.value.request_id });
        setSuggested((now) =>
          answer.kind === "ok"
            ? answer.value
            : answer.kind === "unreachable" && typeof now === "object"
              ? now
              : answer.kind,
        );
      });
    return () => controller.abort();
  }, [api, mayPrepare, online, revision, siteId, suggestedId]);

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
    setMessage(null);
    const answer = await api.act(record, action, controller.signal);
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    if (answer.kind === "ok") {
      setResult({ key, data: { kind: "record", record: answer.value } });
      setMessage({ text: action === "dispatch" ? w.recorded : w.saved });
    } else {
      setMessage({ text: changeProblem(answer.kind), problem: true });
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
  const { modal, leave: leaveFor } = useWindowLeave(onClose);
  useImperativeHandle(ref, () => ({
    dismiss: (then) => !allocatedReceiptUnconfirmed && leaveFor(then),
  }));
  const inner = useRef<(() => void) | null>(null);
  /** Whether the open form holds something leaving it would drop. */
  const [changed, setChanged] = useState(false);
  const orderEdited =
    editor && editor !== "new" ? (editor.order?.code ?? w.order) : null;
  const leaving = useLeaveForm(changed, orderEdited);
  function back() {
    if (!allocatedReceiptUnconfirmed) leaving(goBack);
  }
  function goBack() {
    if (inner.current) return inner.current();
    if (receiving) {
      setReceiving(null);
      // A delivery can be refused because the order moved on.
      reload();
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
      setMessage(null);
      select(null);
    }
  }

  /** What a page below another goes back to, by its name. */
  const recordName = version?.code ?? (record?.order ? w.order : w.title);
  const leave = (to: string | null = null) => ({ to, onPress: back });
  const leavePage = leave(record ? recordName : selection ? null : w.title);
  const leaveSelection = leave(target ? null : w.title);
  const open = (opened: PurchaseOpened) => select(opened);
  const openRequest = (id: string) =>
    leaving(() => {
      setReceiving(null);
      select({ kind: "request", id });
    });
  const openJob = onOpenJob && ((id: string) => leaving(() => onOpenJob(id)));
  const reload = () => retry((n) => n + 1);

  function page(): ReactNode {
    if (selection?.kind === "stockAlert")
      return typeof suggestion === "object" && prepare ? (
        <PurchaseDraftScreen
          api={api}
          parts={prepare}
          jobs={jobs}
          leave={leaveSelection}
          site={{ id: siteId, name: siteName, timeZone }}
          record={null}
          suggestion={suggestion}
          alertId={selection.id}
          offline={!online}
          onOpenRequest={openRequest}
          onOpenJob={openJob}
          onChanged={setChanged}
          onSave={onClose}
        />
      ) : (
        <PurchasePage
          leave={leaveSelection}
          name={w.newRequest}
          site={siteName}
          offline={online ? undefined : w.live}
        >
          {!online ? null : readAlert && suggestion === undefined ? (
            <>
              <PurchaseWords>{replenishmentWords.loading()}</PurchaseWords>
              <Panel>
                {replenishmentRows().map(([label]) => (
                  <PurchaseFact key={label} label={label} value="…" />
                ))}
              </Panel>
            </>
          ) : suggestion === "unreachable" ? (
            <PurchaseLoadProblem
              refused={false}
              title={t("mobile.purchases.optionsFailed")}
              retry={() => {
                setSuggestion(undefined);
                refreshAlert((n) => n + 1);
              }}
            />
          ) : (
            <PurchaseWords>{w.denied}</PurchaseWords>
          )}
        </PurchasePage>
      );
    if (selection?.kind === "suggestion")
      return typeof suggested === "object" && prepare ? (
        <PurchaseDraftScreen
          api={api}
          parts={prepare}
          jobs={jobs}
          leave={leaveSelection}
          site={{ id: siteId, name: siteName, timeZone }}
          record={null}
          fromRule={suggested}
          offline={!online}
          onChanged={setChanged}
          onRefused={reload}
          onSave={(saved) => {
            select({ kind: "request", id: saved.id });
            setMessage({ text: w.saved });
          }}
        />
      ) : (
        <PurchasePage
          leave={leaveSelection}
          name={w.newRequest}
          site={siteName}
          offline={online ? undefined : w.live}
        >
          {!online ? null : prepare && suggested === undefined ? (
            <SkeletonRows flush label={t("mobile.purchases.loadingRecord")} />
          ) : (
            <PurchaseLoadProblem
              refused={suggested !== "unreachable"}
              title={t("mobile.purchases.recordFailed")}
              retry={() => {
                setSuggested(undefined);
                reload();
              }}
            />
          )}
        </PurchasePage>
      );
    if (receiving)
      return (
        <PhonePurchaseReceiving
          api={api}
          leave={leave(receiving.code ?? w.order)}
          siteName={siteName}
          order={receiving}
          onOpenRequest={openRequest}
          onOpenJob={openJob}
          onChanged={setChanged}
          online={online}
          onSaved={() => {
            setReceiving(null);
            reload();
          }}
        />
      );
    if (pickingReceipt && !selection)
      return (
        <PurchaseReceiptPicker
          leave={leave(w.title)}
          siteName={siteName}
          allowed={canReceive}
          online={online}
          search={receiptSearch}
          onSearch={setReceiptSearch}
          rows={pickerRows}
          refused={eligible?.refused ?? false}
          onOpen={open}
          refresh={() => refreshPicker((n) => n + 1)}
        />
      );
    if (selection?.kind === "allocation")
      return (
        <PhoneAllocatedOrder
          key={selection.id}
          api={api}
          leave={leaveSelection}
          inner={inner}
          site={siteId}
          siteName={siteName}
          zone={timeZone}
          currency={currency}
          id={selection.id}
          online={online}
          revision={revision}
          message={message}
          onReceiptUnconfirmed={setAllocatedReceiptUnconfirmed}
          onOpenRequest={openRequest}
          onOpenJob={openJob}
          onChanged={setChanged}
        />
      );
    if (allocation && prepare)
      return (
        <PhonePurchaseAllocations
          key={siteId}
          api={api}
          catalogue={prepare}
          leave={leavePage}
          site={siteId}
          siteName={siteName}
          sources={refreshing || !online ? [] : sources}
          loading={refreshing}
          unloaded={unloaded}
          online={online}
          onChanged={setChanged}
          onSaved={(id) => {
            setAllocation(null);
            setSources([]);
            select({ kind: "allocation", id });
            setPicked([]);
            setMessage({ text: w.allocationSaved });
            reload();
          }}
          refresh={() => refreshSources((n) => n + 1)}
        />
      );
    if (editor && prepare)
      return (
        <PurchaseDraftScreen
          api={api}
          parts={prepare}
          jobs={jobs}
          leave={leave(
            editor === "new" ? w.title : (editor.order?.code ?? w.order),
          )}
          site={{ id: siteId, name: siteName, timeZone }}
          record={editor === "new" ? null : editor}
          offline={!online}
          onChanged={setChanged}
          onUnknown={reload}
          onMoved={() => {
            setEditor(null);
            setMessage({ text: w.sendAgain });
            reload();
          }}
          onSave={(updated) => {
            const order = updated.order;
            select({
              kind: order ? "order" : "request",
              id: order?.id ?? updated.id,
            });
            setEditor(null);
            setMessage({ text: w.saved });
            reload();
          }}
        />
      );
    if (current?.kind === "list") {
      const { rows, next } = current;
      return (
        <PurchaseList
          leave={leave()}
          siteName={siteName}
          rows={rows}
          orders={orders}
          showOrders={showOrders}
          picked={picked}
          room={receiptShortcut && android ? 72 : 0}
          onPick={
            prepare && online
              ? (id) =>
                  setPicked((all) =>
                    all.includes(id)
                      ? all.filter((other) => other !== id)
                      : [...all, id],
                  )
              : null
          }
          onCombine={() => setAllocation(picked)}
          onNew={!orders && prepare && online ? () => setEditor("new") : null}
          onReceive={receiptShortcut && !android ? openReceiptPicker : null}
          onOpen={open}
          onPrevious={
            before ? () => setCursors((all) => all.slice(0, -1)) : null
          }
          onNext={
            next
              ? () => {
                  if (next !== before) setCursors((all) => [...all, next]);
                }
              : null
          }
        />
      );
    }
    if (record)
      return (
        <PurchaseRecord
          key={selection?.id}
          api={api}
          record={record}
          leave={leaveSelection}
          siteId={siteId}
          siteName={siteName}
          timeZone={timeZone}
          currency={currency}
          mayPrepare={prepare !== undefined}
          online={online}
          busy={busy}
          confirming={confirm}
          message={message}
          commentId={selection?.commentId}
          onAct={(action) => void act(action)}
          onCancel={() => setConfirmVersion(null)}
          onEdit={() => setEditor(record)}
          onSplit={() => setAllocation([record.id])}
          onReceive={() => setReceiving(record.receivingOrder ?? null)}
          onOpen={open}
          onOpenJob={onOpenJob}
          onUnknown={() => {
            setMessage({ text: changeProblem("unreachable"), problem: true });
            reload();
          }}
          reload={reload}
        />
      );
    return (
      <PurchasePage
        leave={selection ? leaveSelection : leave()}
        name={selection?.kind === "order" ? w.order : w.title}
        site={siteName}
        offline={online ? undefined : w.live}
        message={message}
      >
        {!online ? null : current?.kind === "failed" ? (
          <PurchaseLoadProblem
            refused={current.refused}
            title={
              selection
                ? t("mobile.purchases.recordFailed")
                : t("mobile.purchases.loadFailed")
            }
            retry={reload}
          />
        ) : (
          <SkeletonRows
            flush
            label={
              selection
                ? t("mobile.purchases.loadingRecord")
                : t("mobile.purchases.loading")
            }
          />
        )}
      </PurchasePage>
    );
  }

  return (
    <PurchaseWindow modal={modal} onBack={back}>
      {page()}
      {receiptShortcut && android
        ? renderReceiptFab(openReceiptPicker, receivingCopy.open)
        : null}
    </PurchaseWindow>
  );
}
