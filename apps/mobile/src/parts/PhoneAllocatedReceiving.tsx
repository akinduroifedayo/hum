import { t } from "@hum/i18n/mobile";
import {
  type AllocatedOrderRecord,
  directPurchaseCopy,
  purchaseCopy,
  purchaseDestinationLabel,
  purchaseReceiptInput,
  receiptQuantities,
  receivedTotalText,
  receivingCopy,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { PhoneReceiptSources } from "./PhonePurchaseReceiving.tsx";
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
import { changeProblem, nothingDue, nothingEntered } from "./purchase-look.ts";
import type { PhonePurchases } from "./purchase-order-api.ts";

/** One delivery of an order with several lines: each in turn, then all of it. */
export function PhoneAllocatedReceiving({
  api,
  leave,
  siteName,
  order,
  online,
  instead,
  onSaved,
  onOpenRequest,
  onOpenJob,
  onChanged,
  onUnconfirmed,
}: {
  api: PhonePurchases;
  leave: PurchaseLeave;
  siteName: string;
  order: AllocatedOrderRecord;
  online: boolean;
  /** Stands here while the order is read again. What is entered is kept. */
  instead: ReactNode;
  onSaved: () => void;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
  onChanged: (changed: boolean) => void;
  onUnconfirmed: (unconfirmed: boolean) => void;
}) {
  const [live, setLive] = useState<AllocatedOrderRecord | null>(order);
  const [entry, setEntry] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, typeof nothingEntered>>(
    {},
  );
  const [review, setReview] = useState<Record<string, number>>();
  const [submitted, setSubmitted] =
    useState<
      {
        allocation_id: string;
        receipt: ReturnType<typeof purchaseReceiptInput>;
      }[]
    >();
  const [status, setStatus] = useState<"check" | "retry" | "changed">();
  /** Hum answered no. Without an answer nobody knows if it was recorded. */
  const [refused, setRefused] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => () => abort.current?.abort(), []);

  const lines = order.lines
    .filter(
      ({ destination, receiving }) =>
        receiving?.enabled && destination?.line_kind !== "service",
    )
    .map((line) => ({
      ...line,
      receiving: live?.lines.find(({ id }) => id === line.id)?.receiving,
    }));
  const planned = lines.map(({ id, terms, receiving }) => {
    const draft = drafts[id] ?? nothingEntered;
    const due = review?.[id] ?? receiving?.due ?? 0;
    const delivery = {
      packs: Number(draft.packs),
      looseUnits: Number(draft.looseUnits),
      damagedUnits: Number(draft.damagedUnits),
    };
    const blank = Object.values(delivery).every((value) => value === 0);
    const quantities = blank
      ? { delivered: 0, accepted: 0, damaged: 0, held: 0, due }
      : receiving?.enabled
        ? receiptQuantities(delivery, {
            packSize: terms.pack_size,
            outstanding: due,
            wholePackOnly: terms.whole_pack_only,
          })
        : null;
    return { id, due, delivery, quantities, draft, blank };
  });
  const { changed } = useSentDraft(planned.map(({ draft }) => draft));
  useFormChanged(live !== null && changed, onChanged);
  const current = lines[entry];
  const plan = planned[entry];
  const next = lines[entry + 1];
  const canReview =
    planned.every(({ quantities }) => quantities !== null) &&
    planned.some(({ blank }) => !blank);
  const name = (line: (typeof lines)[number]) =>
    line.destination
      ? `${line.part_name ?? line.request_id} · ${directPurchaseCopy.label(line.destination.line_kind)} · ${purchaseDestinationLabel(line.destination)}`
      : (line.part_name ?? line.request_id);

  async function reconcile(
    payload: NonNullable<typeof submitted>,
    controller: AbortController,
    definiteBalanceChange = false,
  ) {
    const result = await api.allocatedOrder(
      order.order.site_id,
      order.order.id,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    if (result.kind === "refused") {
      onUnconfirmed(false);
      setLive(null);
      return;
    }
    if (result.kind !== "ok") return;
    setLive(result.value);
    const history = payload.map(({ allocation_id, receipt }) =>
      result.value.lines
        .find(({ id }) => id === allocation_id)
        ?.receiving?.history.some(
          ({ operation_id }) => operation_id === receipt.operation_id,
        ),
    );
    if (history.every(Boolean)) {
      onUnconfirmed(false);
      onSaved();
      return;
    }
    if (history.some(Boolean)) return;
    const read = (line: string) =>
      result.value.lines.find(({ id }) => id === line)?.receiving;
    // Refused, or nothing is left that it could still be recorded against.
    if (
      definiteBalanceChange ||
      payload.every(({ allocation_id }) => nothingDue(read(allocation_id)))
    ) {
      onUnconfirmed(false);
      setSubmitted(undefined);
      setReview(undefined);
      setEntry(0);
      setStatus("changed");
      return;
    }
    const unchanged = payload.every(({ allocation_id, receipt }) => {
      const receiving = read(allocation_id);
      return receiving?.enabled && receiving.due === receipt.due_before;
    });
    setStatus(unchanged ? "retry" : "check");
  }

  async function operate(refresh: boolean) {
    if (abort.current || !online || instead || !review) return;
    if (refresh !== (status === "check") || (refresh && !submitted)) return;
    const payload =
      submitted ??
      planned.flatMap(({ blank, delivery, id, due }) =>
        blank
          ? []
          : [
              {
                allocation_id: id,
                receipt: purchaseReceiptInput(newDeviceId(), due, delivery),
              },
            ],
      );
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    onUnconfirmed(true);
    setSubmitted(payload);
    setStatus("check");
    try {
      if (refresh) {
        await reconcile(payload, controller);
        return;
      }
      setSending(true);
      const answer = await api.receiveAllocated(
        order.order.site_id,
        order.order.id,
        payload,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSending(false);
      setRefused(answer.kind === "refused");
      if (answer.kind === "ok") {
        onUnconfirmed(false);
        onSaved();
      } else
        await reconcile(
          payload,
          controller,
          answer.kind === "refused" && answer.error === "version_changed",
        );
    } finally {
      if (!controller.signal.aborted) {
        abort.current = null;
        setBusy(false);
      }
    }
  }

  if (
    !online ||
    instead ||
    !live ||
    !current ||
    !plan ||
    !lines.some(({ receiving }) => receiving?.enabled)
  ) {
    const over = lines.every(({ receiving }) => nothingDue(receiving));
    return (
      <PurchasePage
        leave={leave}
        name={receivingCopy.open}
        site={siteName}
        offline={online ? undefined : purchaseCopy.live}
        message={
          online && !instead && over
            ? { text: t("mobile.purchases.nothingDue"), problem: true }
            : null
        }
      >
        {!online || (over && !instead)
          ? null
          : instead || <PurchaseWords>{purchaseCopy.denied}</PurchaseWords>}
      </PurchasePage>
    );
  }

  const totals = planned.reduce(
    (sum, { quantities }) => ({
      accepted: sum.accepted + (quantities?.accepted ?? 0),
      held: sum.held + (quantities?.held ?? 0),
      due: sum.due + (quantities?.due ?? 0),
    }),
    { accepted: 0, held: 0, due: 0 },
  );

  const entered = planned.some(({ blank }) => !blank);
  const actions: PurchaseBarAction[] = review
    ? [
        ...(status === "check"
          ? [
              {
                id: "refresh",
                label: receivingCopy.refresh,
                disabled: busy,
                onPress: () => void operate(true),
              },
            ]
          : []),
        {
          id: "back",
          label: receivingCopy.back,
          disabled: busy || Boolean(submitted),
          onPress: () => setReview(undefined),
        },
        {
          id: "record",
          label: receivingCopy.record,
          filled: true,
          disabled: busy || status === "check",
          onPress: () => void operate(false),
        },
      ]
    : [
        {
          id: "back",
          label: entry ? receivingCopy.previousItem : purchaseCopy.back,
          onPress: () => (entry ? setEntry(entry - 1) : leave.onPress()),
        },
        {
          id: "next",
          label: next
            ? receivingCopy.nextItem(name(next))
            : receivingCopy.review,
          filled: true,
          disabled: next ? !plan.quantities : !canReview,
          onPress: () => {
            if (next) setEntry(entry + 1);
            else
              setReview(
                Object.fromEntries(planned.map(({ id, due }) => [id, due])),
              );
          },
        },
      ];
  const problem = review
    ? submitted &&
      !sending &&
      (refused ? changeProblem("refused") : receivingCopy.unconfirmed)
    : status === "changed"
      ? receivingCopy.changed
      : !plan.quantities && receivingCopy.invalid;
  return (
    <PurchasePage
      leave={leave}
      name={receivingCopy.open}
      title={order.vendor_name}
      state={
        order.order.code ? (
          <PurchaseCodeLine text={order.order.code} code={order.order.code} />
        ) : null
      }
      site={siteName}
      busy={busy}
      message={problem ? { text: problem, problem: true } : null}
      notes={[
        !review && !next && !entered
          ? t("mobile.purchases.enterDelivery")
          : null,
      ]}
      actions={actions}
    >
      {review ? (
        <>
          <PurchaseWords strong>{receivingCopy.review}</PurchaseWords>
          {lines.map((line, index) => {
            const quantities = planned[index]?.quantities;
            return quantities ? (
              <View key={line.id} style={styles.line}>
                <Section flush title={name(line)}>
                  <PurchaseFact
                    label={receivingCopy.accepted}
                    value={String(quantities.accepted)}
                  />
                  <PurchaseFact
                    label={receivingCopy.damaged}
                    value={String(quantities.damaged)}
                    warning={quantities.damaged > 0}
                  />
                  <PurchaseFact
                    label={receivingCopy.held}
                    value={String(quantities.held)}
                  />
                  <PurchaseFact
                    label={receivingCopy.due}
                    value={String(quantities.due)}
                  />
                </Section>
                {line.receiving ? (
                  <PhoneReceiptSources
                    source={line.receiving}
                    part={line.part_name}
                    onOpenRequest={onOpenRequest}
                    onOpenJob={onOpenJob}
                    disabled={Boolean(submitted)}
                  />
                ) : null}
              </View>
            ) : null;
          })}
          <Section flush title={receivingCopy.receiptTotals}>
            <PurchaseFact
              label={receivingCopy.accepted}
              value={String(totals.accepted)}
            />
            <PurchaseFact
              label={receivingCopy.held}
              value={String(totals.held)}
            />
            <PurchaseFact
              label={receivingCopy.due}
              value={String(totals.due)}
            />
          </Section>
        </>
      ) : (
        <>
          <Section flush title={name(current)}>
            <PurchaseFact
              label={receivingCopy.packSize}
              value={String(current.terms.pack_size)}
            />
            <PurchaseFact
              label={receivingCopy.due}
              value={String(current.receiving?.due ?? 0)}
            />
          </Section>
          {(
            [
              ["packs", receivingCopy.packs],
              ...(!current.terms.whole_pack_only
                ? [["looseUnits", receivingCopy.loose] as const]
                : []),
              ["damagedUnits", receivingCopy.damaged],
            ] as const
          ).map(([key, label]) => (
            <PurchaseField
              key={`${current.id}:${key}`}
              label={label}
              value={plan.draft[key]}
              numeric
              change={(value) => {
                setStatus(undefined);
                setDrafts({
                  ...drafts,
                  [current.id]: { ...plan.draft, [key]: value },
                });
              }}
            />
          ))}
          {plan.quantities && !plan.blank ? (
            <PurchaseWords>
              {receivedTotalText(plan.quantities, Boolean(current.destination))}
            </PurchaseWords>
          ) : null}
        </>
      )}
    </PurchasePage>
  );
}

const styles = StyleSheet.create({
  line: { gap: spacing.md },
});
