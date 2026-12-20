import {
  allocatedReceiptOrder,
  formatMinor,
  type PurchaseOrderRecord,
  type PurchaseReceiptEntry,
  type parseHeldAmendmentPreview,
  purchaseCopy,
  purchaseExceptionPath,
  receivingCopy,
  purchaseExceptionCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newDeviceId } from "../auth/device-id.ts";
import { useShell } from "../shell/ui";
import { PurchaseField } from "./PurchaseFixtureScreen.tsx";
import { withCode } from "./purchase-code.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

type Review =
  | { kind: "close"; due: number }
  | { kind: "return" | "accept"; row: PurchaseReceiptEntry }
  | {
      kind: "amend";
      row: PurchaseReceiptEntry;
      preview: ReturnType<typeof parseHeldAmendmentPreview>;
    };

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
  const { colors } = useShell();
  const [review, setReview] = useState<Review | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(false);
  const [otherAmendment, setOtherAmendment] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const operation = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const [fresh, setFresh] = useState<PurchaseOrderRecord | null>();
  const [checked, setChecked] = useState(false);
  const data = fresh === undefined ? order.receiving : fresh?.receiving;
  if (!data) return null;
  const closingJobs = data.close_jobs ?? [];
  const orderCode = data.order_code ?? order.code;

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
    setError(false);
    setChecked(false);
    setReason("");
    operation.current = null;
  }
  async function run(action: (signal: AbortSignal) => Promise<boolean>) {
    if (!online || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setOtherAmendment(false);
    const ok = await action(controller.signal);
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    setError(!ok);
  }
  async function preview(row: PurchaseReceiptEntry) {
    await run(async (signal) => {
      const response = await api.previewHeldAmendment(path(row, true), signal);
      if (response.kind !== "ok") {
        setOtherAmendment(
          response.kind === "refused" && response.error === "amendment_pending",
        );
        return false;
      }
      reset({ kind: "amend", row, preview: response.value });
      return true;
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
  async function checkOutcome(signal: AbortSignal) {
    const current = await readback(signal);
    if (signal.aborted) return false;
    if (current !== undefined) {
      setFresh(current);
      setChecked(true);
    }
    return false;
  }
  async function save(endpoint: string, body: object) {
    await run(async (signal) => {
      const response = await api.resolveDelivery(endpoint, body, signal);
      if (response.kind === "ok") {
        reset(null);
        reload();
        return true;
      }
      if (
        response.kind === "refused" &&
        response.error === "amendment_pending"
      ) {
        setOtherAmendment(true);
        setChecked(true);
        return false;
      }
      setChecked(false);
      return checkOutcome(signal);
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
  const selected =
    review && review.kind !== "close"
      ? data.history.find((row) => row.id === review.row.id)
      : undefined;
  const recorded =
    operation.current &&
    (data.closure?.operation_id === operation.current ||
      selected?.supplier_return?.operation_id === operation.current ||
      selected?.amendment?.operation_id === operation.current ||
      selected?.amendment?.acceptance_operation_id === operation.current);
  const stale =
    review?.kind === "close"
      ? data.due !== review.due
      : review?.kind === "accept"
        ? selected?.amendment?.status !== "approved"
        : review?.kind === "return"
          ? !selected || Boolean(selected.supplier_return)
          : review?.kind === "amend" &&
            Boolean(selected?.amendment || selected?.supplier_return);
  return (
    <View style={{ gap: spacing.sm }}>
      {data.closure && (
        <Note>
          {new Date(data.closure.created_at).toLocaleDateString()}{" "}
          {words.closed(data.closure.units, data.closure.reason)}
        </Note>
      )}
      {data.history
        .filter((row) => row.held > 0)
        .map((row) => (
          <View key={row.id} style={{ gap: spacing.sm }}>
            {row.supplier_return && (
              <Note>
                {new Date(row.supplier_return.created_at).toLocaleDateString()}{" "}
                {words.returned(row.supplier_return.units)}
              </Note>
            )}
            {row.amendment && (
              <View style={{ gap: 2 }}>
                {orderCode && (
                  <Note>
                    {withCode(words.amendmentTo(orderCode), orderCode, {
                      type: "meta",
                      color: colors.textSecondary,
                    })}
                  </Note>
                )}
                <Note>
                  {words.amendmentSummary(
                    fresh ?? order,
                    row.amendment,
                    data.history,
                  )}
                </Note>
              </View>
            )}
            {online &&
              data.can_resolve &&
              !row.supplier_return &&
              row.amendment?.status !== "accepted" && (
                <Button
                  disabled={busy}
                  onPress={() => reset({ kind: "return", row })}
                >
                  {`${words.returnUnits} (${row.held})`}
                </Button>
              )}
            {online &&
              data.can_resolve &&
              !row.supplier_return &&
              !row.amendment && (
                <Button disabled={busy} onPress={() => void preview(row)}>
                  {words.reviewAmendment}
                </Button>
              )}
            {online &&
              data.can_resolve &&
              row.amendment?.status === "approved" && (
                <Button
                  disabled={busy}
                  onPress={() => reset({ kind: "accept", row })}
                >
                  {`${words.acceptHeld} (${row.held})`}
                </Button>
              )}
            {online &&
              data.can_decide_amendment &&
              row.amendment?.status === "pending" && (
                <>
                  <Note>
                    {words.after}{" "}
                    {formatMinor(BigInt(row.amendment.order_total_minor))}{" "}
                    {order.currency}
                  </Note>
                  {(["approve", "reject"] as const).map((decision) => (
                    <Button
                      key={decision}
                      disabled={busy}
                      onPress={() =>
                        void save(path(row, true), {
                          action: "decide",
                          decision,
                          version: row.amendment?.version,
                        })
                      }
                    >
                      {purchaseCopy[decision]}
                    </Button>
                  ))}
                </>
              )}
          </View>
        ))}
      {online && data.can_close && (
        <Button
          disabled={busy}
          onPress={() => reset({ kind: "close", due: data.due })}
        >
          {words.close}
        </Button>
      )}
      {error && !review && (
        <Note error>
          {otherAmendment
            ? words.amendmentAlreadyOpen
            : receivingCopy.unconfirmed}
        </Note>
      )}
      {review && (
        <Modal
          presentationStyle="pageSheet"
          visible
          onRequestClose={() => {
            if (!busy) reset(null);
          }}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
            >
              <Button disabled={busy} onPress={() => reset(null)}>
                {receivingCopy.back}
              </Button>
              <Note>{order.part}</Note>
              {!online && <Note>{purchaseCopy.live}</Note>}
              {review.kind === "close" && (
                <>
                  <Note>
                    {words.close} · {receivingCopy.due} {review.due}
                  </Note>
                  {closingJobs.length > 0 && <Note>{words.notify}</Note>}
                  {closingJobs.map((job) => (
                    <Note key={job.id}>
                      {words.workAndLead(job.code, job.title, job.lead)}
                    </Note>
                  ))}
                  <PurchaseField
                    label={words.reason}
                    value={reason}
                    change={(value) => {
                      operation.current = null;
                      setReason(value);
                    }}
                  />
                </>
              )}
              {review.kind === "amend" && (
                <>
                  <Note>
                    {receivingCopy.held} {review.preview.units}
                  </Note>
                  <Note>
                    {words.before}{" "}
                    {formatMinor(
                      BigInt(review.preview.current_order_total_minor),
                    )}{" "}
                    {review.preview.currency}
                  </Note>
                  <Note>
                    {words.after}{" "}
                    {formatMinor(BigInt(review.preview.order_total_minor))}{" "}
                    {review.preview.currency}
                  </Note>
                </>
              )}
              {(review.kind === "return" || review.kind === "accept") && (
                <Note>
                  {receivingCopy.held} {review.row.held}{" "}
                  {review.kind === "accept" && data.receiving_bin}
                </Note>
              )}
              {error && !recorded && (
                <Note error>
                  {otherAmendment
                    ? words.amendmentAlreadyOpen
                    : stale
                      ? receivingCopy.changed
                      : receivingCopy.unconfirmed}
                </Note>
              )}
              {error && operation.current && !checked && (
                <Button
                  disabled={busy || !online}
                  onPress={() => void run(checkOutcome)}
                >
                  {receivingCopy.refresh}
                </Button>
              )}
              {recorded ? (
                <Button onPress={() => reset(null)}>
                  {receivingCopy.back}
                </Button>
              ) : (
                <Button
                  disabled={
                    !online ||
                    busy ||
                    (error && Boolean(operation.current) && !checked) ||
                    stale ||
                    (review.kind === "close" &&
                      (!reason.trim() || reason.length > 1000))
                  }
                  onPress={() => void confirm()}
                >
                  {review.kind === "close"
                    ? words.closeUnits(review.due)
                    : review.kind === "return"
                      ? words.returnUnits
                      : review.kind === "accept"
                        ? words.acceptHeld
                        : words.submit}
                </Button>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
