import { t } from "@hum/i18n/mobile";
import {
  allocatedReceiptOrder,
  directPurchaseCopy,
  type PurchaseOrderRecord,
  type PurchaseReceiving,
  purchaseCopy,
  purchaseDestinationLabel,
  receiptQuantities,
  receivedTotalText,
  receivingCopy,
  receivingJobs,
  spokenParts,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { ActionButton } from "../shell/action-button";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import {
  type PurchaseBarAction,
  type PurchaseLeave,
  PurchasePage,
} from "./PurchasePage.tsx";
import {
  PurchaseCodeLine,
  PurchaseFact,
  PurchaseField,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import { changeProblem, nothingDue } from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

/** Where a delivery's units go: the request behind them, and its jobs. */
export function PhoneReceiptSources({
  source,
  part,
  onOpenRequest,
  onOpenJob,
  disabled = false,
}: {
  source: Pick<
    PurchaseReceiving,
    "request_id" | "request_code" | "jobs" | "job_names"
  >;
  part: string | undefined;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
  /** Nothing opens from here while a receipt isn't settled. */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const code = source.request_code;
  const title = part ?? code ?? purchaseCopy.request;
  return (
    <View style={styles.block}>
      <ActionButton
        size="list"
        tone="secondary"
        label={receivingCopy.source}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <Panel>
          <ListRow
            title={title}
            titleLines="wrap"
            under={
              part && code ? (
                <PurchaseCodeLine text={code} code={code} />
              ) : undefined
            }
            label={spokenParts(part && code ? [code, part] : [title])}
            onPress={
              disabled ? undefined : () => onOpenRequest(source.request_id)
            }
          />
          {receivingJobs(source).map(({ id, label }) => (
            <ListRow
              key={id}
              title={label}
              titleLines="wrap"
              label={label}
              onPress={onOpenJob && !disabled ? () => onOpenJob(id) : undefined}
            />
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

/** One delivery of one order line: enter what came, look, then record it. */
export function PhonePurchaseReceiving({
  api,
  leave,
  siteName,
  order,
  allocationLine,
  online,
  onChanged,
  onSaved,
  onOpenRequest,
  onOpenJob,
}: {
  api: PhonePurchases;
  leave: PurchaseLeave;
  siteName: string;
  order: PurchaseOrderRecord;
  allocationLine?: string;
  online: boolean;
  onChanged: (changed: boolean) => void;
  onSaved: () => void;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [live, setLive] = useState<PurchaseOrderRecord | null>(order);
  const [draft, setDraft] = useState({
    packs: "",
    looseUnits: "",
    damagedUnits: "",
  });
  const { changed: entered, setSent } = useSentDraft(draft);
  const [review, setReview] = useState<number | null>(null);
  /** Hum refused the delivery, or nobody knows whether it was recorded. */
  const [failure, setFailure] = useState<"refused" | "unreachable" | null>(
    null,
  );
  const [checked, setChecked] = useState(false);
  /** Someone else received units first, so nothing of this was recorded. */
  const [moved, setMoved] = useState(false);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const operation = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const service = order.destination?.line_kind === "service";
  const receivingTitle = service
    ? directPurchaseCopy.completeService
    : receivingCopy.open;
  const data = live?.receiving;
  const over = nothingDue(data);
  useFormChanged(Boolean(data) && !over && !sending && entered, onChanged);
  if (!live || !data || !online || !(data.enabled || over))
    return (
      <PurchasePage
        leave={leave}
        name={receivingTitle}
        site={siteName}
        offline={online ? undefined : purchaseCopy.live}
      >
        {online ? <PurchaseWords>{purchaseCopy.denied}</PurchaseWords> : null}
      </PurchasePage>
    );

  const delivery = {
    packs: Number(draft.packs),
    looseUnits: Number(draft.looseUnits),
    damagedUnits: Number(draft.damagedUnits),
  };
  const quantities = receiptQuantities(delivery, {
    packSize: live.terms.pack_size,
    outstanding: failure && review !== null ? review : data.due,
    wholePackOnly: live.terms.whole_pack_only,
  });
  const fields = [
    {
      key: "packs",
      label:
        service && live.terms.pack_size === 1
          ? purchaseCopy.units
          : receivingCopy.packs,
    },
    ...(!live.terms.whole_pack_only && (!service || live.terms.pack_size > 1)
      ? [{ key: "looseUnits" as const, label: receivingCopy.loose }]
      : []),
    ...(!service
      ? [{ key: "damagedUnits" as const, label: receivingCopy.damaged }]
      : []),
  ] as const;
  const changed = review !== null && data.due !== review;
  async function record() {
    if (
      !live ||
      !online ||
      pending.current ||
      !quantities ||
      (failure ? !checked : changed) ||
      review === null
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setSending(true);
    setChecked(false);
    operation.current ??= newDeviceId();
    const answer = await api.receive(
      live,
      operation.current,
      review,
      delivery,
      controller.signal,
      allocationLine,
    );
    if (controller.signal.aborted) return;
    if (answer.kind === "ok") {
      onSaved();
      return;
    }
    if (answer.kind === "refused" && answer.error === "version_changed") {
      operation.current = null;
    }
    setSent(answer.kind === "unreachable" ? draft : null);
    setSending(false);
    setFailure(answer.kind === "refused" ? "refused" : "unreachable");
    await reconcile(live, controller);
  }
  async function reconcile(
    order: PurchaseOrderRecord,
    controller: AbortController,
  ) {
    let refreshed: PurchaseOrderRecord | undefined;
    if (allocationLine) {
      const check = await api.allocatedOrder(
        order.site_id,
        order.id,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (check.kind === "refused") setLive(null);
      if (check.kind === "ok") {
        const line = check.value.lines.find(({ id }) => id === allocationLine);
        if (line) refreshed = allocatedReceiptOrder(check.value, line);
      }
    } else {
      const check = await api.record(
        order.site_id,
        { kind: "order", id: order.id },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (check.kind === "refused") setLive(null);
      if (check.kind === "ok") refreshed = check.value.receivingOrder;
    }
    pending.current = null;
    setBusy(false);
    if (!refreshed) return;
    if (
      refreshed.receiving?.history.some(
        (row) => row.operation_id === operation.current,
      )
    ) {
      onSaved();
      return;
    }
    setLive(refreshed);
    setSent(null);
    if (!operation.current) {
      setReview(null);
      setFailure(null);
      setMoved(true);
    }
    setChecked(true);
  }
  const reviewing = review !== null && quantities ? quantities : null;
  const typed = Object.values(draft).some(Boolean);
  const check = () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    void reconcile(live, controller);
  };
  const actions: PurchaseBarAction[] = over
    ? []
    : reviewing
      ? [
          ...(failure && !checked
            ? [
                {
                  id: "refresh",
                  label: receivingCopy.refresh,
                  disabled: busy,
                  onPress: check,
                },
              ]
            : []),
          {
            id: "back",
            label: receivingCopy.back,
            disabled: busy || failure !== null,
            onPress: () => {
              setReview(null);
              setFailure(null);
              setChecked(false);
              if (changed) operation.current = null;
            },
          },
          {
            id: "record",
            label: service
              ? directPurchaseCopy.completeService
              : receivingCopy.record,
            filled: true,
            disabled: busy || (failure ? !checked : changed),
            onPress: () => void record(),
          },
        ]
      : [
          {
            id: "review",
            label: receivingCopy.review,
            filled: true,
            disabled: !quantities,
            onPress: () => {
              setMoved(false);
              setReview(data.due);
            },
          },
        ];
  return (
    <PurchasePage
      leave={leave}
      name={receivingTitle}
      title={live.vendor}
      state={
        live.code ? (
          <PurchaseCodeLine text={live.code} code={live.code} />
        ) : null
      }
      site={siteName}
      busy={busy}
      message={
        over
          ? { text: t("mobile.purchases.nothingDue"), problem: true }
          : reviewing
            ? failure && !sending
              ? {
                  text: changed
                    ? receivingCopy.changed
                    : failure === "refused"
                      ? changeProblem("refused")
                      : receivingCopy.unconfirmed,
                  problem: true,
                }
              : null
            : moved
              ? { text: receivingCopy.changed, problem: true }
              : !quantities && typed
                ? { text: receivingCopy.invalid, problem: true }
                : null
      }
      notes={[
        !over && !reviewing && !typed
          ? t("mobile.purchases.enterDelivery")
          : null,
      ]}
      actions={actions}
    >
      <Panel>
        {live.destination ? (
          <PanelRow>
            <PurchaseWords>
              {`${directPurchaseCopy.label(live.destination.line_kind)} · ${purchaseDestinationLabel(live.destination)}`}
            </PurchaseWords>
          </PanelRow>
        ) : null}
        <PurchaseFact
          label={receivingCopy.packSize}
          value={String(live.terms.pack_size)}
        />
        <PurchaseFact label={receivingCopy.due} value={String(data.due)} />
      </Panel>
      {over ? null : reviewing ? (
        <>
          <Section flush title={receivingCopy.review}>
            <PurchaseFact
              label={receivingCopy.accepted}
              value={String(reviewing.accepted)}
            />
            <PurchaseFact
              label={receivingCopy.damaged}
              value={String(reviewing.damaged)}
              warning={reviewing.damaged > 0}
            />
            <PurchaseFact
              label={receivingCopy.held}
              value={String(reviewing.held)}
            />
            <PurchaseFact
              label={receivingCopy.due}
              value={String(reviewing.due)}
            />
          </Section>
          <PhoneReceiptSources
            source={data}
            part={live.part}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            disabled={busy || failure !== null}
          />
        </>
      ) : (
        <>
          {fields.map(({ key, label }) => (
            <PurchaseField
              key={key}
              label={label}
              value={draft[key]}
              numeric
              change={(value) => {
                operation.current = null;
                setMoved(false);
                setDraft({ ...draft, [key]: value });
              }}
            />
          ))}
          {quantities && !service ? (
            <PurchaseWords>
              {receivedTotalText(quantities, Boolean(live.destination))}
            </PurchaseWords>
          ) : null}
        </>
      )}
    </PurchasePage>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
});
