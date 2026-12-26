import { t } from "@hum/i18n/mobile";
import {
  allocatedReceiptOrder,
  creditedWords,
  formatMinor,
  type PurchaseOrderRecord,
  type PurchaseReceiptEntry,
  type parseHeldAmendmentPreview,
  purchaseCopy,
  purchaseExceptionPath,
  receivingCopy,
  type WordsBy,
  purchaseExceptionCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, Note } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { AndroidModalFrame, SheetInsets } from "../shell/frame";
import { useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { Panel, PanelRow } from "../work-orders/blocks";
import { PurchaseButtons, PurchasePage } from "./PurchasePage.tsx";
import { PurchaseFact, PurchaseWords } from "./PurchaseParts.tsx";
import { withCode } from "./purchase-code.tsx";
import { changeProblem } from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

type Review =
  | { kind: "close"; due: number }
  | { kind: "return" | "accept"; row: PurchaseReceiptEntry }
  | {
      kind: "amend";
      row: PurchaseReceiptEntry;
      preview: ReturnType<typeof parseHeldAmendmentPreview>;
    };

/**
 * What went wrong: the terms didn't load, another amendment is open, Hum
 * refused the change, or it isn't known whether the change was saved.
 */
type Problem = "load" | "open" | "refused" | "unknown";

/** What is held or still due on an order, and what this person may do with it. */
export function PhoneDeliveryResolution({
  api,
  order,
  line,
  online,
  reload,
}: {
  api: PhonePurchases;
  order: PurchaseOrderRecord;
  line?: string;
  online: boolean;
  reload: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const [review, setReview] = useState<Review | null>(null);
  const [reason, setReason] = useState("");
  const { changed, sent, setSent } = useSentDraft(reason);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const operation = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const [fresh, setFresh] = useState<PurchaseOrderRecord | null>();
  const [checked, setChecked] = useState(false);
  const data = fresh === undefined ? order.receiving : fresh?.receiving;
  const orderCode = data?.order_code ?? order.code;
  const selected =
    review && review.kind !== "close"
      ? data?.history.find((row) => row.id === review.row.id)
      : undefined;
  const recorded =
    operation.current &&
    (data?.closure?.operation_id === operation.current ||
      selected?.supplier_return?.operation_id === operation.current ||
      selected?.amendment?.operation_id === operation.current ||
      selected?.amendment?.acceptance_operation_id === operation.current);
  const leaveForm = useLeaveForm(
    !busy && changed && !recorded,
    sent && (orderCode ?? order.part),
  );
  if (!data) return null;

  function path(row?: PurchaseReceiptEntry, amendment = false) {
    return purchaseExceptionPath(
      order.site_id,
      order.id,
      line,
      row?.id,
      amendment,
    );
  }
  function reset(next: Review | null) {
    setReview(next);
    setProblem(null);
    setChecked(false);
    setReason("");
    setSent(null);
    operation.current = null;
  }
  async function run(action: (signal: AbortSignal) => Promise<Problem | null>) {
    if (!online || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    const found = await action(controller.signal);
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    setProblem(found);
  }
  async function preview(row: PurchaseReceiptEntry) {
    await run(async (signal) => {
      const response = await api.previewHeldAmendment(path(row, true), signal);
      if (response.kind !== "ok")
        return response.kind === "refused" &&
          response.error === "amendment_pending"
          ? "open"
          : "load";
      reset({ kind: "amend", row, preview: response.value });
      return null;
    });
  }
  async function readback(signal: AbortSignal) {
    const site = order.site_id;
    const id = order.id;
    if (line) {
      const result = await api.allocatedOrder(site, id, signal);
      if (result.kind === "ok") {
        const selected = result.value.lines.find((row) => row.id === line);
        if (selected) return allocatedReceiptOrder(result.value, selected);
      }
      return result.kind === "refused" ? null : undefined;
    }
    const result = await api.record(site, { id, kind: "order" }, signal);
    return result.kind === "ok"
      ? result.value.receivingOrder
      : result.kind === "refused"
        ? null
        : undefined;
  }
  /** Reads the order again. What went wrong stays on the page until then. */
  async function checkOutcome(
    signal: AbortSignal,
    found: "refused" | "unknown",
  ): Promise<Problem> {
    const current = await readback(signal);
    if (!signal.aborted && current !== undefined) {
      setFresh(current);
      setChecked(true);
    }
    return found;
  }
  async function save(endpoint: string, body: object) {
    await run(async (signal) => {
      const response = await api.resolveDelivery(endpoint, body, signal);
      if (response.kind === "ok") {
        reset(null);
        reload();
        return null;
      }
      setSent(response.kind === "unreachable" ? reason : null);
      if (
        response.kind === "refused" &&
        response.error === "amendment_pending"
      ) {
        setChecked(true);
        return "open";
      }
      setChecked(false);
      return checkOutcome(
        signal,
        response.kind === "refused" ? "refused" : "unknown",
      );
    });
  }
  async function confirm() {
    if (!review) return;
    const operationId = operation.current ?? newDeviceId();
    operation.current = operationId;
    switch (review.kind) {
      case "close":
        await save(path(), {
          operation_id: operationId,
          due_before: review.due,
          reason: reason.trim(),
        });
        break;
      case "return":
        await save(path(review.row), {
          operation_id: operationId,
          held_before: review.row.held,
        });
        break;
      case "amend":
        await save(path(review.row, true), {
          action: "propose",
          operation_id: operationId,
          order_total_minor: review.preview.order_total_minor,
          request_total_minor: review.preview.request_total_minor,
        });
        break;
      case "accept":
        if (review.row.amendment)
          await save(path(review.row, true), {
            action: "accept",
            operation_id: operationId,
            version: review.row.amendment.version,
          });
        break;
    }
  }
  const stale =
    review?.kind === "close"
      ? data.due !== review.due
      : review?.kind === "accept"
        ? selected?.amendment?.status !== "approved"
        : review?.kind === "return"
          ? !selected || Boolean(selected.supplier_return)
          : review?.kind === "amend" &&
            Boolean(selected?.amendment || selected?.supplier_return);
  const held = data.history.filter((row) => row.held > 0);
  const left =
    held.length > 0
      ? t("mobile.purchases.leftOver")
      : data.due > 0
        ? receivingCopy.due
        : undefined;
  const day = (at: string) => new Date(at).toLocaleDateString();
  const money = (minor: string, currency: string) =>
    `${formatMinor(BigInt(minor))} ${currency}`;
  // Nobody sends it a second time before the order was read again.
  const unread =
    !checked && (problem === "refused" || problem === "unknown")
      ? problem
      : null;
  const unchecked = unread !== null;
  const trouble = problem ? (
    <Note
      tone="redline"
      icon="alert"
      body={
        problem === "load"
          ? t("mobile.purchases.recordFailed")
          : problem === "open"
            ? words.amendmentAlreadyOpen
            : stale
              ? receivingCopy.changed
              : problem === "refused"
                ? changeProblem("refused")
                : receivingCopy.unconfirmed
      }
      action={
        unread ? (
          <ActionButton
            size="list"
            label={receivingCopy.refresh}
            tone="secondary"
            disabled={busy || !online}
            onPress={() => void run((signal) => checkOutcome(signal, unread))}
          />
        ) : null
      }
    />
  ) : null;
  const rows = held.flatMap((row) => {
    const amendment = row.amendment;
    const resolves = online && data.can_resolve;
    const decides =
      online && data.can_decide_amendment && amendment?.status === "pending";
    const actions = [
      resolves && !row.supplier_return && amendment?.status !== "accepted"
        ? {
            id: "return",
            label: `${words.returnUnits} (${row.held})`,
            onPress: () => reset({ kind: "return", row }),
          }
        : null,
      resolves && !row.supplier_return && !amendment
        ? {
            id: "amend",
            label: words.reviewAmendment,
            onPress: () => void preview(row),
          }
        : null,
      resolves && amendment?.status === "approved"
        ? {
            id: "accept",
            label: `${words.acceptHeld} (${row.held})`,
            onPress: () => reset({ kind: "accept", row }),
          }
        : null,
    ].flatMap((action) => (action ? [{ ...action, disabled: busy }] : []));
    return [
      row.supplier_return ? (
        <PanelRow key={`${row.id}-returned`}>
          <PurchaseWords>
            {`${day(row.supplier_return.created_at)} ${words.returned(row.supplier_return.units)}`}
          </PurchaseWords>
        </PanelRow>
      ) : null,
      amendment ? (
        <PanelRow key={`${row.id}-amendment`} style={styles.lines}>
          {orderCode ? (
            <PurchaseWords strong>
              {withCode(words.amendmentTo(orderCode), orderCode, {
                type: "body",
                color: colors.textPrimary,
              })}
            </PurchaseWords>
          ) : null}
          <PurchaseWords>
            {words.amendmentSummary(fresh ?? order, amendment, data.history)}
          </PurchaseWords>
        </PanelRow>
      ) : null,
      actions.length > 0 ? (
        <PanelRow key={`${row.id}-actions`} style={styles.actions}>
          <PurchaseButtons size="list" actions={actions} />
        </PanelRow>
      ) : null,
      decides ? (
        <PurchaseFact
          key={`${row.id}-total`}
          label={words.after}
          value={money(amendment.order_total_minor, order.currency)}
        />
      ) : null,
      decides ? (
        <PanelRow key={`${row.id}-decisions`} style={styles.actions}>
          <PurchaseButtons
            size="list"
            actions={(["approve", "reject"] as const).map((decision) => ({
              id: decision,
              label: purchaseCopy[decision],
              rejects: decision === "reject",
              disabled: busy || unchecked,
              onPress: () =>
                void save(path(row, true), {
                  action: "decide",
                  decision,
                  version: amendment.version,
                }),
            }))}
          />
        </PanelRow>
      ) : null,
    ];
  });
  const shown = [
    data.closure ? (
      <PanelRow key="closed">
        <PurchaseWords>
          {`${day(data.closure.created_at)} ${words.closed(data.closure.units, data.closure.reason)}`}
        </PurchaseWords>
      </PanelRow>
    ) : null,
    ...rows,
    online && data.can_close ? (
      <PanelRow key="close" style={styles.actions}>
        <PurchaseButtons
          size="list"
          actions={[
            {
              id: "close",
              label: words.close,
              disabled: busy,
              onPress: () => reset({ kind: "close", due: data.due }),
            },
          ]}
        />
      </PanelRow>
    ) : null,
  ].filter((row) => row !== null);
  const leave = () => {
    if (!busy) leaveForm(() => reset(null));
  };
  const reviewed = review ? (
    <DeliveryReview
      review={review}
      part={order.part}
      code={orderCode}
      bin={data.receiving_bin}
      jobs={data.close_jobs ?? []}
      online={online}
      busy={busy}
      reason={reason}
      changeReason={(value) => {
        operation.current = null;
        setReason(value);
      }}
      trouble={recorded ? null : trouble}
      changed={stale && !problem && !recorded}
      recorded={Boolean(recorded)}
      locked={unchecked || stale}
      back={leave}
      confirm={() => void confirm()}
    />
  ) : null;
  return (
    <>
      {shown.length > 0 ? (
        <Section flush title={left}>
          {shown}
        </Section>
      ) : null}
      {review ? null : trouble}
      {reviewed ? (
        <Modal
          visible
          animationType={reduceMotion ? "none" : "slide"}
          presentationStyle="pageSheet"
          statusBarTranslucent={platform === "android"}
          navigationBarTranslucent={platform === "android"}
          onRequestClose={leave}
        >
          {platform === "android" ? (
            <AndroidModalFrame style={{ backgroundColor: colors.canvas }}>
              {reviewed}
            </AndroidModalFrame>
          ) : (
            <SheetInsets top={0}>{reviewed}</SheetInsets>
          )}
        </Modal>
      ) : null}
    </>
  );
}

/** One of those changes, read once more before it is sent. */
function DeliveryReview({
  review,
  part,
  code,
  bin,
  jobs,
  online,
  busy,
  reason,
  changeReason,
  trouble,
  changed,
  recorded,
  locked,
  back,
  confirm,
}: {
  review: Review;
  part: string;
  code: string | undefined;
  bin: string | undefined;
  jobs: readonly {
    id: string;
    code: string;
    title: string;
    title_by?: WordsBy | undefined;
    lead: string | null;
  }[];
  online: boolean;
  busy: boolean;
  reason: string;
  changeReason: (reason: string) => void;
  trouble: ReactNode;
  /** The numbers under review are no longer the order's. */
  changed: boolean;
  /** It was saved after all: only the way back is left. */
  recorded: boolean;
  locked: boolean;
  back: () => void;
  confirm: () => void;
}) {
  const money = (minor: string, currency: string) =>
    `${formatMinor(BigInt(minor))} ${currency}`;
  const closes = review.kind === "close";
  const name = {
    close: words.close,
    return: words.returnUnits,
    accept: words.acceptHeld,
    amend: words.reviewAmendment,
  }[review.kind];
  return (
    <PurchasePage
      leave={{ to: code ?? purchaseCopy.order, onPress: back }}
      name={name}
      offline={online ? undefined : purchaseCopy.live}
      busy={busy}
      notes={[
        changed ? receivingCopy.changed : null,
        closes && !recorded && !reason.trim()
          ? t("mobile.purchases.closeReason")
          : null,
      ]}
      actions={
        recorded
          ? [{ id: "back", label: receivingCopy.back, onPress: back }]
          : [
              {
                id: "confirm",
                label: closes
                  ? words.closeUnits(review.due)
                  : review.kind === "return"
                    ? words.returnUnits
                    : review.kind === "accept"
                      ? words.acceptHeld
                      : words.submit,
                filled: true,
                busy,
                disabled:
                  !online ||
                  busy ||
                  locked ||
                  (closes && (!reason.trim() || reason.length > 1000)),
                onPress: confirm,
              },
            ]
      }
    >
      {trouble}
      <Section flush title={part}>
        {closes ? (
          <PurchaseFact label={receivingCopy.due} value={String(review.due)} />
        ) : (
          <PurchaseFact
            label={receivingCopy.held}
            value={String(
              review.kind === "amend" ? review.preview.units : review.row.held,
            )}
          />
        )}
        {review.kind === "accept" && bin ? (
          <PurchaseFact label={purchaseCopy.bin} value={bin} />
        ) : null}
        {review.kind === "amend" ? (
          <PurchaseFact
            label={words.before}
            value={money(
              review.preview.current_order_total_minor,
              review.preview.currency,
            )}
          />
        ) : null}
        {review.kind === "amend" ? (
          <PurchaseFact
            total
            label={words.after}
            value={money(
              review.preview.order_total_minor,
              review.preview.currency,
            )}
          />
        ) : null}
      </Section>
      {closes && jobs.length > 0 ? (
        <View style={styles.actions}>
          <PurchaseWords>{words.notify}</PurchaseWords>
          <Panel>
            {jobs.map((job) => (
              <PanelRow key={job.id}>
                <PurchaseWords>
                  {words.workAndLead(
                    job.code,
                    creditedWords(job.title, job.title_by),
                    job.lead,
                  )}
                </PurchaseWords>
              </PanelRow>
            ))}
          </Panel>
        </View>
      ) : null}
      {closes ? (
        <Field
          label={words.reason}
          value={reason}
          onChangeText={changeReason}
          multiline
          maxLength={1000}
        />
      ) : null}
    </PurchasePage>
  );
}

const styles = StyleSheet.create({
  lines: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
  actions: { flexDirection: "column", alignItems: "stretch", gap: spacing.sm },
});
