import { t } from "@hum/i18n/mobile";
import {
  type PurchaseRequestRecord,
  transferWords,
  vendorCopy,
  vendorMoney,
  type WorkOrder,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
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
import { PurchaseDraftScreen } from "./PurchaseDraftScreen.tsx";
import { PurchaseChoice, PurchaseQuoteView } from "./PurchaseFixtureScreen.tsx";
import type {
  PhonePurchaseAction,
  PhonePurchases,
} from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

export type PurchaseTarget = {
  kind: "request" | "order";
  id: string;
  commentId?: string;
};
type ViewData =
  | { kind: "list"; rows: PurchaseRequestRecord[]; next: string | null }
  | { kind: "record"; record: PurchaseRequestRecord }
  | { kind: "unavailable" };

export function PurchaseOrderNotice({
  api,
  target,
  siteId,
  siteName,
  timeZone,
  prepare,
  jobs,
  online,
  onClose,
}: {
  api: PhonePurchases;
  target: PurchaseTarget | null;
  siteId: string;
  siteName: string;
  timeZone: string;
  prepare: PartsApi | undefined;
  jobs: readonly Pick<WorkOrder, "id" | "code" | "title">[];
  online: boolean;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [selection, select] = useState(target);
  const [editor, setEditor] = useState<"new" | PurchaseRequestRecord | null>(
    null,
  );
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
      if (state === "active") retry((n) => n + 1);
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (!online) {
      setConfirmVersion(null);
      return;
    }
    const request = selection
      ? api
          .record(siteId, selection, controller.signal)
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
  }, [api, before, key, online, selection, siteId]);
  useEffect(() => () => write.current?.abort(), []);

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

  function back() {
    if (editor) {
      setEditor(null);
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
          contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
        >
          <Button onPress={back}>
            {selection && !target ? w.back : transferWords.cancel}
          </Button>
          <Note>{siteName}</Note>
          <HumText
            accessibilityRole="header"
            type="title-section"
            color={colors.textPrimary}
          >
            {editor === "new" && online
              ? w.newRequest
              : editor && online
                ? w.edit
                : (record?.vendor_name ??
                  (selection?.kind === "order" ? w.order : w.title))}
          </HumText>
          {editor && prepare && online ? (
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
              {!orders && prepare && online ? (
                <Button onPress={() => setEditor("new")}>{w.newRequest}</Button>
              ) : null}
              {current.rows.every((row) => orders && row.order === null) ? (
                <Note>{w.empty}</Note>
              ) : null}
              {current.rows.map((row) => {
                const shown = orders ? row.order : row;
                return shown ? (
                  <Pressable
                    accessibilityRole="button"
                    key={shown.id}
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
                    }}
                  >
                    <HumText type="row-title" color={colors.textPrimary}>
                      {row.vendor_name}
                    </HumText>
                    <Note>{`${shown.id} · ${w[shown.status]} · ${vendorMoney(shown.terms.total_cost, shown.terms.currency)}`}</Note>
                  </Pressable>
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
              <Note>{`${record.order ? w.order : w.request} ${version.id} · ${w.version} ${version.version} · ${w[version.status]}`}</Note>
              <HumText type="row-title" color={colors.textPrimary}>
                {record.part_name}
              </HumText>
              <PurchaseQuoteView
                quote={{
                  terms: version.terms,
                  currency: version.terms.currency,
                  vendor: record.vendor_name,
                  lead_days: version.terms.lead_time_days,
                }}
              />
              {record.jobs.map((job) => (
                <Note
                  key={job.work_order_id}
                >{`${w.job} ${job.work_order_id} · ${job.units} ${w.units}`}</Note>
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
