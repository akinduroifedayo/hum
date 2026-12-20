import {
  type AllocatedOrderRecord,
  directPurchaseCopy,
  purchaseCopy,
  purchaseDestinationLabel,
  purchaseReceiptInput,
  receiptQuantities,
  receivedTotalText,
  receivingCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { useShell } from "../shell/ui";
import { PhoneReceiptSources } from "./PhonePurchaseReceiving.tsx";
import { PurchaseField } from "./PurchaseFixtureScreen.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

const empty = { packs: "", looseUnits: "", damagedUnits: "" };

export function PhoneAllocatedReceiving({
  api,
  order,
  online,
  onSaved,
  onOpenRequest,
  onOpenJob,
  onBack,
  onUnconfirmed,
}: {
  api: PhonePurchases;
  order: AllocatedOrderRecord;
  online: boolean;
  onSaved: () => void;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
  onBack: () => void;
  onUnconfirmed: (unconfirmed: boolean) => void;
}) {
  const [live, setLive] = useState<AllocatedOrderRecord | null>(order);
  const { colors } = useShell();
  const [entry, setEntry] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, typeof empty>>({});
  const [review, setReview] = useState<Record<string, number>>();
  const [submitted, setSubmitted] =
    useState<
      {
        allocation_id: string;
        receipt: ReturnType<typeof purchaseReceiptInput>;
      }[]
    >();
  const [status, setStatus] = useState<"check" | "retry" | "changed">();
  const abort = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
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
    const draft = drafts[id] ?? empty;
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
    if (definiteBalanceChange) {
      onUnconfirmed(false);
      setSubmitted(undefined);
      setReview(undefined);
      setEntry(0);
      setStatus("changed");
      return;
    }
    const unchanged = payload.every(({ allocation_id, receipt }) => {
      const receiving = result.value.lines.find(
        ({ id }) => id === allocation_id,
      )?.receiving;
      return receiving?.enabled && receiving.due === receipt.due_before;
    });
    setStatus(unchanged ? "retry" : "check");
  }

  async function operate(refresh: boolean) {
    if (abort.current || !online || !review) return;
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
      const answer = await api.receiveAllocated(
        order.order.site_id,
        order.order.id,
        payload,
        controller.signal,
      );
      if (controller.signal.aborted) return;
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
    !live ||
    !current ||
    !plan ||
    !lines.some(({ receiving }) => receiving?.enabled)
  )
    return <Note>{online ? purchaseCopy.denied : purchaseCopy.live}</Note>;

  const totals = planned.reduce(
    (sum, { quantities }) => ({
      accepted: sum.accepted + (quantities?.accepted ?? 0),
      held: sum.held + (quantities?.held ?? 0),
      due: sum.due + (quantities?.due ?? 0),
    }),
    { accepted: 0, held: 0, due: 0 },
  );

  return (
    <>
      <Note>
        {withCode(
          [w.open, order.order.code, order.vendor_name]
            .filter(Boolean)
            .join(" · "),
          order.order.code,
          { type: "meta", color: colors.textSecondary },
        )}
      </Note>
      {review ? (
        <>
          <Note>{w.review}</Note>
          {lines.map((line, index) => {
            const quantities = planned[index]?.quantities;
            return (
              quantities && (
                <View key={line.id}>
                  <Note>{name(line)}</Note>
                  <Note>{`${w.accepted} ${quantities.accepted} · ${w.damaged} ${quantities.damaged} · ${w.held} ${quantities.held} · ${w.due} ${quantities.due}`}</Note>
                  {line.receiving && (
                    <PhoneReceiptSources
                      source={line.receiving}
                      part={line.part_name}
                      onOpenRequest={onOpenRequest}
                      onOpenJob={onOpenJob}
                      disabled={Boolean(submitted)}
                    />
                  )}
                </View>
              )
            );
          })}
          <Note>{`${w.receiptTotals} · ${w.accepted} ${totals.accepted} · ${w.held} ${totals.held} · ${w.due} ${totals.due}`}</Note>
          {submitted && <Note error>{w.unconfirmed}</Note>}
          {status === "check" && (
            <Button disabled={busy} onPress={() => void operate(true)}>
              {w.refresh}
            </Button>
          )}
          <Button
            disabled={busy || Boolean(submitted)}
            onPress={() => setReview(undefined)}
          >
            {w.back}
          </Button>
          <Button
            disabled={busy || status === "check"}
            onPress={() => void operate(false)}
          >
            {w.record}
          </Button>
        </>
      ) : (
        <>
          <Note>{name(current)}</Note>
          <Note>{`${w.packSize} ${current.terms.pack_size} · ${w.due} ${current.receiving?.due ?? 0}`}</Note>
          {(
            [
              ["packs", w.packs],
              ...(!current.terms.whole_pack_only
                ? [["looseUnits", w.loose] as const]
                : []),
              ["damagedUnits", w.damaged],
            ] as const
          ).map(([key, label]) => (
            <PurchaseField
              key={`${current.id}:${key}`}
              label={label}
              value={plan.draft[key]}
              numeric
              change={(value) =>
                setDrafts({
                  ...drafts,
                  [current.id]: { ...plan.draft, [key]: value },
                })
              }
            />
          ))}
          {plan.quantities && !plan.blank && (
            <Note>
              {receivedTotalText(plan.quantities, Boolean(current.destination))}
            </Note>
          )}
          {!plan.quantities && <Note error>{w.invalid}</Note>}
          {status === "changed" && <Note error>{w.changed}</Note>}
          <Button onPress={() => (entry ? setEntry(entry - 1) : onBack())}>
            {entry ? w.previousItem : purchaseCopy.back}
          </Button>
          <Button
            disabled={next ? !plan.quantities : !canReview}
            onPress={() => {
              if (next) setEntry(entry + 1);
              else
                setReview(
                  Object.fromEntries(planned.map(({ id, due }) => [id, due])),
                );
            }}
          >
            {next ? w.nextItem(name(next)) : w.review}
          </Button>
        </>
      )}
    </>
  );
}
