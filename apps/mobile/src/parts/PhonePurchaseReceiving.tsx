import {
  allocatedReceiptOrder,
  directPurchaseCopy,
  type PurchaseOrderRecord,
  type PurchaseReceiving,
  purchaseCopy,
  purchaseDestinationLabel,
  receiptQuantities,
  receivedTotalText,
  receivingJobs,
  receivingCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { useShell } from "../shell/ui";
import { PurchaseField } from "./PurchaseFixtureScreen.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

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
  disabled?: boolean;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Button onPress={() => setOpen(!open)}>{w.source}</Button>
      {open && (
        <>
          <Button
            disabled={disabled}
            onPress={() => onOpenRequest(source.request_id)}
          >
            {source.request_code || part
              ? withCode(
                  [source.request_code, part].filter(Boolean).join(" · "),
                  source.request_code,
                  { type: "row-title", color: colors.textPrimary },
                )
              : purchaseCopy.request}
          </Button>
          {receivingJobs(source).map(({ id, label }) =>
            onOpenJob ? (
              <Button
                key={id}
                disabled={disabled}
                onPress={() => onOpenJob(id)}
              >
                {label}
              </Button>
            ) : (
              <Note key={id}>{label}</Note>
            ),
          )}
        </>
      )}
    </View>
  );
}

export function PhonePurchaseReceiving({
  api,
  order,
  allocationLine,
  online,
  onSaved,
  onOpenRequest,
  onOpenJob,
}: {
  api: PhonePurchases;
  order: PurchaseOrderRecord;
  allocationLine?: string;
  online: boolean;
  onSaved: () => void;
  onOpenRequest: (id: string) => void;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const [live, setLive] = useState<PurchaseOrderRecord | null>(order);
  const { colors } = useShell();
  const [draft, setDraft] = useState({
    packs: "",
    looseUnits: "",
    damagedUnits: "",
  });
  const [review, setReview] = useState<number | null>(null);
  const [failure, setFailure] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const operation = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const data = live?.receiving;
  if (!live || !data || !online || !data.enabled)
    return <Note>{online ? purchaseCopy.denied : purchaseCopy.live}</Note>;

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
  const service = live.destination?.line_kind === "service";
  const receivingTitle = service ? directPurchaseCopy.completeService : w.open;
  const fields = [
    {
      key: "packs",
      label:
        service && live.terms.pack_size === 1 ? purchaseCopy.units : w.packs,
    },
    ...(!live.terms.whole_pack_only && (!service || live.terms.pack_size > 1)
      ? [{ key: "looseUnits" as const, label: w.loose }]
      : []),
    ...(!service ? [{ key: "damagedUnits" as const, label: w.damaged }] : []),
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
    setFailure(true);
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
    if (!operation.current) {
      setReview(null);
      setFailure(false);
    }
    setChecked(true);
  }
  return (
    <>
      <Note>
        {withCode(
          [receivingTitle, live.code, live.vendor].filter(Boolean).join(" · "),
          live.code,
          { type: "meta", color: colors.textSecondary },
        )}
      </Note>
      {live.destination && (
        <Note>
          {directPurchaseCopy.label(live.destination.line_kind)} ·{" "}
          {purchaseDestinationLabel(live.destination)}
        </Note>
      )}
      <Note>{`${w.packSize} ${live.terms.pack_size} · ${w.due} ${data.due}`}</Note>
      {review === null ? (
        <>
          {fields.map(({ key, label }) => (
            <PurchaseField
              key={key}
              label={label}
              value={draft[key]}
              numeric
              change={(value) => {
                operation.current = null;
                setDraft({ ...draft, [key]: value });
              }}
            />
          ))}
          {quantities && !service && (
            <Note>
              {receivedTotalText(quantities, Boolean(live.destination))}
            </Note>
          )}
          {!quantities && Object.values(draft).some(Boolean) && (
            <Note error>{w.invalid}</Note>
          )}
          <Button disabled={!quantities} onPress={() => setReview(data.due)}>
            {w.review}
          </Button>
        </>
      ) : (
        quantities && (
          <>
            <Note>{`${w.accepted} ${quantities.accepted}`}</Note>
            <Note>{`${w.damaged} ${quantities.damaged}`}</Note>
            <Note>{`${w.held} ${quantities.held}`}</Note>
            <Note>{`${w.due} ${quantities.due}`}</Note>
            <PhoneReceiptSources
              source={data}
              part={live.part}
              onOpenRequest={onOpenRequest}
              onOpenJob={onOpenJob}
              disabled={busy || failure}
            />
            {failure && (
              <Note error>{changed ? w.changed : w.unconfirmed}</Note>
            )}
            {failure && !checked && (
              <Button
                disabled={busy}
                onPress={() => {
                  if (pending.current) return;
                  const controller = new AbortController();
                  pending.current = controller;
                  setBusy(true);
                  void reconcile(live, controller);
                }}
              >
                {w.refresh}
              </Button>
            )}
            <Button
              disabled={busy || failure}
              onPress={() => {
                setReview(null);
                setFailure(false);
                setChecked(false);
                if (changed) operation.current = null;
              }}
            >
              {w.back}
            </Button>
            <Button
              disabled={busy || (failure ? !checked : changed)}
              onPress={() => void record()}
            >
              {service ? directPurchaseCopy.completeService : w.record}
            </Button>
          </>
        )
      )}
    </>
  );
}
