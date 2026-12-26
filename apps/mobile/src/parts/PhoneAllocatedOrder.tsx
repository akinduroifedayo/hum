import { t } from "@hum/i18n/mobile";
import {
  type AllocatedOrderDraft,
  type AllocatedOrderRecord,
  type AllocatedRevision,
  allocatedLineName,
  allocatedReceiptOrder,
  allocatedRevisionInput,
  directPurchaseCopy,
  type PurchaseDecision,
  type PurchaseOrderRecord,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchasePackLine,
  purchaseServiceDatePath,
  receivingCopy,
  siteToday,
  spokenParts,
  purchaseCopy as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { Section, SectionTitle, SkeletonRows } from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { Field, FieldFrame } from "../auth/ui";
import { useProblemFocus } from "../pms/problem-focus.ts";
import { ActionButton } from "../shell/action-button";
import { useShell } from "../shell/ui";
import {
  useFormChanged,
  useLeaveForm,
  useSentDraft,
} from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { PhoneAllocatedReceiving } from "./PhoneAllocatedReceiving.tsx";
import { PhoneDeliveryResolution } from "./PhoneDeliveryResolution.tsx";
import { PhoneOrderActivity } from "./PhoneOrderActivity.tsx";
import {
  PhonePurchaseReceiving,
  PhoneReceiptSources,
} from "./PhonePurchaseReceiving.tsx";
import { PhoneServiceVendorDate } from "./PhoneServiceVendorDate.tsx";
import {
  type PurchaseBarAction,
  PurchaseButtons,
  type PurchaseLeave,
  type PurchaseMessage,
  PurchasePage,
} from "./PurchasePage.tsx";
import {
  PurchaseChoice,
  PurchaseCodeLine,
  PurchaseDelivery,
  PurchaseFact,
  PurchaseField,
  PurchaseLoadProblem,
  PurchaseStatus,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import {
  changeProblem,
  filledPurchaseAction,
  purchaseDay,
  purchaseDecisionNote,
  purchaseOrderTotal,
} from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

/** An order made from several requests: its lines, and what each still needs. */
export function PhoneAllocatedOrder({
  api,
  leave,
  inner,
  site,
  siteName,
  zone,
  currency,
  id,
  online,
  revision,
  message,
  onOpenRequest,
  onOpenJob,
  onChanged,
  onReceiptUnconfirmed,
}: {
  api: PhonePurchases;
  leave: PurchaseLeave;
  /** Set while a delivery is open over the order: the way back closes it first. */
  inner: RefObject<(() => void) | null>;
  site: string;
  siteName: string;
  zone: string;
  /** The site's, which an approval limit is in. */
  currency: string | undefined;
  id: string;
  online: boolean;
  revision: number;
  /** What brought the person here, until something is done to the order. */
  message: PurchaseMessage | null;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
  onChanged: (changed: boolean) => void;
  onReceiptUnconfirmed: (unconfirmed: boolean) => void;
}) {
  const [record, setRecord] = useState<AllocatedOrderRecord>();
  const [receipt, setReceipt] = useState<AllocatedOrderRecord>();
  const [service, setService] = useState<{
    line: string;
    order: PurchaseOrderRecord;
  }>();
  const [reason, setReason] = useState("");
  const { changed: reasoned, setSent: setSentReason } = useSentDraft(reason);
  const [failed, setFailed] = useState<"refused" | "unreachable">();
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((n) => n + 1);
  const [draft, setDraft] = useState<AllocatedOrderDraft>();
  const [openedAt, setOpenedAt] = useState<AllocatedOrderDraft>();
  /** What a save Hum never answered held. */
  const [sent, setSent] = useState<AllocatedOrderDraft>();
  const amended =
    draft !== undefined &&
    [openedAt, sent].every(
      (known) => JSON.stringify(known) !== JSON.stringify(draft),
    );
  const [review, setReview] = useState<AllocatedRevision>();
  const at = useProblemFocus<"review">();
  const [outcome, setOutcome] = useState<PurchaseMessage | null>();
  const changeDraft = (value: AllocatedOrderDraft | undefined) => {
    setDraft(value);
    setReview(undefined);
    setOutcome(null);
  };
  const openDraft = (value: AllocatedOrderDraft | undefined) => {
    setOpenedAt(value);
    setSent(undefined);
    changeDraft(value);
  };
  useEffect(() => {
    setDraft(undefined);
    setReview(undefined);
  }, [site, id]);
  const [busy, setBusy] = useState(false);
  /** What is being saved, where Hum isn't only checking the new terms. */
  const [saving, setSaving] = useState<"terms" | "decision" | null>(null);
  const write = useRef<AbortController | null>(null);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    setRecord(undefined);
    setFailed(undefined);
    void api.allocatedOrder(site, id, controller.signal).then((answer) => {
      if (controller.signal.aborted) return;
      setRecord(answer.kind === "ok" ? answer.value : undefined);
      setFailed(answer.kind === "ok" ? undefined : answer.kind);
      if (answer.kind === "refused") setService(undefined);
      if (answer.kind !== "ok" || !answer.value.can_edit) {
        setDraft(undefined);
        setReview(undefined);
      }
    });
    return () => controller.abort();
  }, [api, site, id, online, revision, attempt]);
  const over = Boolean(receipt || service);
  /** Whether the delivery open over the order has changed. */
  const [delivered, setDelivered] = useState(false);
  // While the order is read again the reason is still here to be lost.
  const decides = record
    ? record.available_actions.length > 0
    : failed !== "refused";
  useFormChanged(
    over
      ? delivered
      : (amended && saving !== "terms") ||
          (decides && reasoned && saving !== "decision"),
    onChanged,
  );
  const leaveForm = useLeaveForm(amended && saving !== "terms", null);
  useEffect(() => {
    if (!over) return;
    inner.current = () => {
      setReceipt(undefined);
      setService(undefined);
      setAttempt((n) => n + 1);
    };
    return () => {
      inner.current = null;
    };
  }, [inner, over]);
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
    if (!input) return setOutcome({ text: w.invalid, problem: true });
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    setSaving(save ? "terms" : null);
    setOutcome(null);
    let problem: string | null = null;
    if (save && review) {
      const answer = await api.saveAllocatedRevision(
        site,
        id,
        draft.line,
        { ...input, review_token: review.token },
        controller.signal,
      );
      if (answer.kind !== "ok") problem = changeProblem(answer.kind);
      setSent(answer.kind === "unreachable" ? draft : undefined);
    } else {
      const answer = await api.previewAllocatedRevision(
        site,
        id,
        draft.line,
        input,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (answer.kind === "ok") {
        setReview(answer.value);
        // It is drawn after the form, which the keyboard or the bar covers.
        at.focus("review");
      } else
        problem =
          answer.kind === "refused"
            ? changeProblem("refused")
            : t("mobile.purchases.notSaved");
    }
    if (controller.signal.aborted) return;
    write.current = null;
    setBusy(false);
    setSaving(null);
    if (problem) {
      setOutcome({ text: problem, problem: true });
      setReview(undefined);
      reload();
    } else if (save) {
      openDraft(undefined);
      reload();
    }
  }
  async function act(decision: PurchaseDecision) {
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
    setSaving("decision");
    setOutcome(null);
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
    setSaving(null);
    if (answer.kind === "ok") setReason("");
    else setOutcome({ text: changeProblem(answer.kind), problem: true });
    setSentReason(answer.kind === "unreachable" ? reason : null);
    reload();
  }
  const code = record?.order.code;
  const problem = failed ? (
    <PurchaseLoadProblem
      refused={failed === "refused"}
      title={t("mobile.purchases.recordFailed")}
      retry={reload}
    />
  ) : null;
  const loading = (
    <SkeletonRows flush label={t("mobile.purchases.loadingRecord")} />
  );
  const toOrder = (name: string | undefined): PurchaseLeave => ({
    to: name ?? w.order,
    onPress: leave.onPress,
  });
  const finish = () => {
    setReceipt(undefined);
    setService(undefined);
    reload();
  };
  if (receipt)
    return (
      <PhoneAllocatedReceiving
        api={api}
        leave={toOrder(receipt.order.code)}
        siteName={siteName}
        order={receipt}
        online={online}
        instead={online && !record ? (problem ?? loading) : null}
        onOpenRequest={onOpenRequest}
        onOpenJob={onOpenJob}
        onChanged={setDelivered}
        onUnconfirmed={onReceiptUnconfirmed}
        onSaved={finish}
      />
    );
  if (service)
    return (
      <PhonePurchaseReceiving
        api={api}
        leave={toOrder(service.order.code)}
        siteName={siteName}
        order={service.order}
        allocationLine={service.line}
        online={online}
        onChanged={setDelivered}
        onOpenRequest={onOpenRequest}
        onOpenJob={onOpenJob}
        onSaved={finish}
      />
    );
  const said = outcome === undefined ? message : outcome;
  if (!online || !record)
    return (
      <PurchasePage
        leave={leave}
        name={w.order}
        site={siteName}
        offline={online ? undefined : w.live}
        message={said}
      >
        {online ? (problem ?? loading) : null}
      </PurchasePage>
    );

  const decisions = record.available_actions;
  const receives = record.lines.some(
    ({ destination, receiving }) =>
      receiving?.enabled && destination?.line_kind !== "service",
  );
  const filled = filledPurchaseAction([
    ...decisions,
    ...(receives ? (["receive"] as const) : []),
  ]);
  const receive = {
    label: receivingCopy.open,
    onPress: () => setReceipt(record),
  };
  const lineName = (line: string) => allocatedLineName(record.lines, line);
  const amending = record.can_edit ? draft : undefined;
  const decide = decisions.map((action) => ({
    id: action,
    label: w[action],
    // The bar's button is filled, and an amendment has the bar to itself.
    filled: action === filled && !amending,
    rejects: action === "reject",
    disabled: busy || (action === "reject" && !reason.trim()),
    onPress: () => void act(action),
  }));
  const note = purchaseDecisionNote({
    status: record.order.status,
    actions: decisions,
    sameCurrency: record.lines.every(
      ({ terms }) => terms.currency === currency,
    ),
  });
  const reasonBox =
    decisions.length > 0 ? (
      <Field
        label={w.decisionReason}
        help={
          decisions.includes("reject") && !reason.trim()
            ? t("mobile.purchases.rejectReason")
            : undefined
        }
        multiline
        maxLength={2000}
        value={reason}
        onChangeText={setReason}
      />
    ) : null;
  const bar: PurchaseBarAction[] = amending
    ? [
        {
          id: "save",
          label: review ? w.save : w.review,
          filled: true,
          disabled: busy,
          onPress: () => void revise(Boolean(review)),
        },
        {
          id: "cancel",
          label: w.cancel,
          disabled: busy,
          onPress: () => leaveForm(() => openDraft(undefined)),
        },
      ]
    : [
        ...(filled === "receive"
          ? [{ id: "receive", filled: true, ...receive }]
          : []),
        ...decide,
      ];
  return (
    <PurchasePage
      leave={leave}
      scroll={at.scroll}
      name={code ?? w.order}
      title={record.vendor_name}
      state={
        <PurchaseStatus
          status={record.order.status}
          version={record.order.version}
        />
      }
      site={siteName}
      busy={busy}
      message={said}
      notes={[amending ? null : note]}
      foot={amending ? null : reasonBox}
      actions={bar}
    >
      {record.order.decision_reason ? (
        <PurchaseWords>{`${w.decisionReason} · ${record.order.decision_reason}`}</PurchaseWords>
      ) : null}
      {receives && (amending || filled !== "receive") ? (
        <ActionButton size="list" tone="secondary" {...receive} />
      ) : null}
      <OrderLines record={record} />
      {record.lines.map((line) => {
        const order = allocatedReceiptOrder(record, line);
        const destination = line.destination;
        const toDo = destination?.line_kind === "service";
        return (
          <View key={line.id} style={styles.line}>
            <Section flush title={lineName(line.id)}>
              {destination ? (
                <ListRow
                  title={purchaseDestinationLabel(destination)}
                  titleLines="wrap"
                  label={purchaseDestinationLabel(destination)}
                  onPress={
                    onOpenJob
                      ? () => onOpenJob(destination.work_order_id)
                      : undefined
                  }
                />
              ) : null}
              <PurchaseFact
                label={w.expected}
                value={purchaseDay(line.terms.expected_date)}
              />
              {line.jobs.map((job) => (
                <PanelRow key={job.work_order_id}>
                  <PurchaseWords>
                    {`${purchaseJobLabel(job)} · ${w.jobUnits} ${job.units}`}
                  </PurchaseWords>
                </PanelRow>
              ))}
            </Section>
            {toDo ? (
              <PhoneServiceVendorDate
                key={line.service_date?.version ?? 0}
                api={api}
                path={purchaseServiceDatePath(site, id, line.id)}
                saved={line.service_date ?? null}
                dispatched={record.order.status === "dispatched"}
                editable={Boolean(line.can_record_service_date)}
                zone={zone}
                onUnknown={() => {
                  setOutcome({
                    text: changeProblem("unreachable"),
                    problem: true,
                  });
                  reload();
                }}
                refresh={reload}
              />
            ) : null}
            {toDo && order?.receiving?.enabled ? (
              <ActionButton
                size="list"
                tone="secondary"
                label={directPurchaseCopy.completeService}
                onPress={() => setService({ line: line.id, order })}
              />
            ) : null}
            {line.receiving && line.receiving.history.length > 0 ? (
              <PhoneReceiptSources
                source={line.receiving}
                part={line.part_name}
                onOpenRequest={onOpenRequest}
                onOpenJob={onOpenJob}
              />
            ) : null}
            {line.receiving?.history.map((entry) => (
              <PurchaseDelivery
                key={entry.id}
                entry={entry}
                code={code}
                zone={zone}
              />
            ))}
            {order ? (
              <PhoneDeliveryResolution
                api={api}
                order={order}
                line={line.id}
                online={online}
                reload={reload}
              />
            ) : null}
            {record.can_edit && !draft ? (
              <ActionButton
                size="list"
                tone="secondary"
                label={w.edit}
                spoken={spokenParts([w.edit, lineName(line.id)])}
                onPress={() =>
                  openDraft({
                    line: line.id,
                    units: String(line.assigned_units),
                    date: line.terms.expected_date ?? "",
                    vendor: "",
                  })
                }
              />
            ) : null}
            {amending?.line === line.id ? (
              <AmendLine
                record={record}
                draft={amending}
                review={review}
                reviewed={at.choice("review")}
                busy={busy}
                zone={zone}
                change={changeDraft}
              />
            ) : null}
          </View>
        );
      })}
      {amending && (note || reasonBox) ? (
        <View style={styles.line}>
          {note ? <PurchaseWords>{note}</PurchaseWords> : null}
          {reasonBox}
          <PurchaseButtons size="list" actions={decide} />
        </View>
      ) : null}
      {record.dispatch ? (
        <PhoneOrderActivity dispatch={record.dispatch} timeZone={zone} />
      ) : null}
    </PurchasePage>
  );
}

/** The lines with their amounts, and the total when they add up. */
function OrderLines({ record }: { record: AllocatedOrderRecord }) {
  const { colors } = useShell();
  const total = purchaseOrderTotal(record.lines);
  return (
    <Panel>
      {record.lines.map((line) => {
        const kind = directPurchaseCopy.label(
          line.destination?.line_kind ?? "stock",
        );
        const about = [line.request_code, kind].filter(Boolean).join(" · ");
        const units = `${line.destination ? w.units : w.stockUnits} ${line.terms.stock_units} · ${purchasePackLine(line.terms)}`;
        const amount = `${line.terms.total_cost} ${line.terms.currency}`;
        const part = line.part_name ?? line.request_code ?? w.unknown;
        return (
          <ListRow
            key={line.id}
            title={part}
            titleLines="wrap"
            figure={amount}
            figureColor={colors.textPrimary}
            under={
              <>
                <PurchaseCodeLine text={about} code={line.request_code} />
                <PurchaseWords>{units}</PurchaseWords>
              </>
            }
            label={spokenParts([part, about, units, amount])}
          />
        );
      })}
      {total ? (
        <PurchaseFact
          label={w.orderTotal}
          value={`${total.total} ${total.currency}`}
          total
        />
      ) : null}
    </Panel>
  );
}

/** New terms for one line, and what they come to before they are saved. */
function AmendLine({
  record,
  draft,
  review,
  reviewed,
  busy,
  zone,
  change,
}: {
  record: AllocatedOrderRecord;
  draft: AllocatedOrderDraft;
  review: AllocatedRevision | undefined;
  /** Where the page goes once the change was reviewed. */
  reviewed: (node: HostInstance | null) => void;
  busy: boolean;
  zone: string;
  change: (draft: AllocatedOrderDraft) => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.line}>
      <SectionTitle title={w.edit} />
      <PurchaseField
        label={w.units}
        value={draft.units}
        numeric
        disabled={busy}
        change={(units) => change({ ...draft, units })}
      />
      <DateField
        label={w.expected}
        value={draft.date}
        empty={w.unknown}
        today={siteToday(new Date(), zone)}
        disabled={busy}
        onChange={(date) => change({ ...draft, date })}
        onClear={() => change({ ...draft, date: "" })}
      />
      {record.vendors.length > 0 ? (
        <FieldFrame label={w.vendor} named={false}>
          <Panel>
            {[{ id: "", name: record.vendor_name }, ...record.vendors].map(
              (vendor) => (
                <PurchaseChoice
                  key={vendor.id}
                  label={vendor.name}
                  selected={draft.vendor === vendor.id}
                  disabled={busy}
                  choose={() => {
                    if (draft.vendor !== vendor.id)
                      change({ ...draft, vendor: vendor.id, date: "" });
                  }}
                />
              ),
            )}
          </Panel>
        </FieldFrame>
      ) : null}
      {review ? (
        <>
          <View ref={reviewed} accessible>
            <PurchaseStatus size="row" status={review.preview.status} />
          </View>
          <Panel>
            {review.preview.lines.map((line) => {
              const name = allocatedLineName(record.lines, line.id);
              const amount = `${line.terms.total_cost} ${review.preview.currency}`;
              const terms = `${w.units} ${line.assigned_units} · ${w.stockUnits} ${line.terms.stock_units} · ${purchasePackLine(line.terms)} · ${w.expected} ${purchaseDay(line.terms.expected_date)}`;
              return (
                <ListRow
                  key={line.id}
                  title={name}
                  titleLines="wrap"
                  figure={amount}
                  figureColor={colors.textPrimary}
                  under={<PurchaseWords>{terms}</PurchaseWords>}
                  label={spokenParts([name, terms, amount])}
                />
              );
            })}
          </Panel>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { gap: spacing.md },
});
