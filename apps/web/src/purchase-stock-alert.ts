import type { PurchaseSuggestion, ReplenishmentSuggestion } from "@hum/session";
import type { Failure } from "./api-call.ts";

// A stock alert opened from Inbox (#1121). Purchases leaves it as soon as the
// reader opens anything else, and an answer for an alert it left is dropped.
// What an automation rule suggested (#1502) opens and leaves the same way.
export type OpenedSuggestion = ReplenishmentSuggestion | PurchaseSuggestion;
export type StockAlertState =
  | { kind: "none" }
  | { kind: "loading"; alertId: string }
  | { kind: "ready"; alertId: string; suggestion: OpenedSuggestion }
  | { kind: "unavailable"; alertId: string };

export function initStockAlert(stockAlert?: string): StockAlertState {
  return stockAlert
    ? { kind: "loading", alertId: stockAlert }
    : leaveStockAlert();
}

export function leaveStockAlert(): StockAlertState {
  return { kind: "none" };
}

export function resolveStockAlert(
  state: StockAlertState,
  alertId: string,
  suggestion: OpenedSuggestion | null,
): StockAlertState {
  if (state.kind === "none" || state.alertId !== alertId) return state;
  return suggestion
    ? { kind: "ready", alertId, suggestion }
    : { kind: "unavailable", alertId };
}

export function activeStockAlertId(state: StockAlertState): string | undefined {
  return state.kind === "none" ? undefined : state.alertId;
}

// undefined while loading or with no alert; null once the alert is unavailable.
export function activeStockAlertSuggestion(
  state: StockAlertState,
): OpenedSuggestion | null | undefined {
  if (state.kind === "ready") return state.suggestion;
  return state.kind === "unavailable" ? null : undefined;
}

/**
 * Whether a form already open on the suggestion stays when reading it again
 * fails. What was typed waits for another try, unless Hum refuses the reader.
 */
export const keepsOpenDraft = (
  state: StockAlertState,
  error: Failure<null>,
): boolean => state.kind === "ready" && purchaseProblem(error) === "failed";

export const byRule = (
  suggestion: OpenedSuggestion,
): suggestion is PurchaseSuggestion => "suggested_by" in suggestion;

export type PurchasesPane =
  | "allocated"
  | "allocation"
  | "stock-alert"
  | "draft"
  | "legacy-order"
  | "record"
  | "none";

// The one detail pane Purchases shows. `draft` and `record` say the form or
// the record has what it needs to show once it is the open pane.
export function resolvePurchasesPane(input: {
  alert: StockAlertState;
  allocated: boolean;
  allocation: boolean;
  editor: boolean;
  draft: boolean;
  legacyOrder: boolean;
  record: boolean;
}): PurchasesPane {
  if (input.allocated) return "allocated";
  if (input.allocation) return "allocation";
  if (input.editor) return input.draft ? "draft" : "none";
  if (input.alert.kind !== "none") return "stock-alert";
  if (input.legacyOrder) return "legacy-order";
  return input.record ? "record" : "none";
}

// Below the two-column width Purchases shows the list unless this is true. A
// record shows only once the reader opens it; an alert from Inbox at once.
export function purchaseBodyOpen(input: {
  pane: PurchasesPane;
  openedRecord: boolean;
  legacyOrder: boolean;
  editor: boolean;
  allocation: boolean;
  allocated: boolean;
}): boolean {
  return (
    input.pane === "stock-alert" ||
    input.openedRecord ||
    input.legacyOrder ||
    input.editor ||
    input.allocation ||
    input.allocated
  );
}

export function showsUnavailableAlert(
  pane: PurchasesPane,
  alert: StockAlertState,
  canLoad: boolean,
): boolean {
  return pane === "stock-alert" && !(canLoad && alert.kind === "loading");
}

export function openPurchaseRow(input: {
  pane: PurchasesPane;
  shown: string | undefined;
  legacy: string | undefined;
  editing: string | undefined;
}): string | undefined {
  if (input.pane === "record") return input.shown;
  if (input.pane === "legacy-order") return input.legacy;
  return input.pane === "draft" ? input.editing : undefined;
}

type QueueRow = {
  id: string;
  order: { id: string } | null;
  allocation_orders?: readonly { id: string }[] | undefined;
};

export function purchaseRowsOf(
  rows: readonly QueueRow[],
  orderId: string,
): string[] {
  return rows
    .filter(
      (row) =>
        row.order?.id === orderId ||
        row.allocation_orders?.some((order) => order.id === orderId),
    )
    .map((row) => row.id);
}

export function withFreshRows<T extends { id: string }>(
  rows: readonly T[],
  fresh: readonly T[],
): T[] {
  return rows.map((row) => fresh.find((next) => next.id === row.id) ?? row);
}

export function shouldResetPurchasesOnNav(
  page: string,
  next: string,
  alertUnavailable: boolean,
): boolean {
  return page === "purchases" && next === "purchases" && alertUnavailable;
}

export type PurchaseProblem = "failed" | "refused";

const answerStatus = (error: Failure<null>) =>
  error && "status" in error ? error.status : 0;

/** Signed out, or no role that reads purchases: no other purchase may show. */
export const refusesEveryPurchase = (error: Failure<null>) =>
  [401, 403].includes(answerStatus(error));

/** Refused means the reader may no longer see it, so what was loaded goes. */
export function purchaseProblem(error: Failure<null>): PurchaseProblem {
  const status = answerStatus(error);
  return status >= 400 && status < 500 && status !== 408 && status !== 429
    ? "refused"
    : "failed";
}
