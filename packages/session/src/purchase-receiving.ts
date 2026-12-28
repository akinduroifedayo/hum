import { t } from "@hum/i18n/session";
import {
  type AllocatedOrderRecord,
  allocatedOrdersPath,
} from "./purchase-requests.ts";
import {
  MAX_PURCHASE_UNITS,
  type PurchaseJob,
  type PurchaseOrderRecord,
  purchaseJobLabel,
  purchaseOrderPath,
} from "./purchasing.ts";
import type { TitleBy } from "./words-by.ts";

export interface PurchaseDelivery {
  packs: number;
  looseUnits: number;
  damagedUnits: number;
}

export function receiptQuantities(
  { packs, looseUnits, damagedUnits }: PurchaseDelivery,
  {
    packSize,
    outstanding,
    wholePackOnly = false,
  }: {
    packSize: number;
    outstanding: number;
    wholePackOnly?: boolean;
  },
) {
  if (
    ![packs, looseUnits, damagedUnits, outstanding, packSize].every(
      (quantity) =>
        Number.isSafeInteger(quantity) &&
        quantity >= 0 &&
        quantity <= MAX_PURCHASE_UNITS,
    ) ||
    packSize === 0 ||
    (wholePackOnly && looseUnits > 0)
  )
    return null;

  const delivered = packs * packSize + looseUnits;
  if (
    !Number.isSafeInteger(delivered) ||
    delivered === 0 ||
    damagedUnits > delivered
  )
    return null;

  const usable = delivered - damagedUnits;
  const accepted = Math.min(usable, outstanding);
  return {
    delivered,
    accepted,
    damaged: damagedUnits,
    held: usable - accepted,
    due: outstanding - accepted,
  };
}

export function receivedTotalText(
  {
    delivered,
    damaged,
  }: Pick<
    NonNullable<ReturnType<typeof receiptQuantities>>,
    "delivered" | "damaged"
  >,
  direct: boolean,
) {
  const params = { count: delivered, damaged };
  if (direct)
    return damaged
      ? t("session.purchase-receiving.receivedUnitsDamaged", params)
      : t("session.purchase-receiving.receivedUnits", params);
  return damaged
    ? t("session.purchase-receiving.receivedStockDamaged", params)
    : t("session.purchase-receiving.receivedStock", params);
}

/** The delivery field to correct when `receiptQuantities` finds no answer. */
export function receiptFault(
  delivery: PurchaseDelivery,
  terms: { packSize: number },
): keyof PurchaseDelivery {
  const fields = ["packs", "looseUnits", "damagedUnits"] as const;
  const wrong = fields.find(
    (key) =>
      !Number.isSafeInteger(delivery[key]) ||
      delivery[key] < 0 ||
      delivery[key] > MAX_PURCHASE_UNITS,
  );
  if (wrong) return wrong;
  return delivery.damagedUnits >
    delivery.packs * terms.packSize + delivery.looseUnits
    ? "damagedUnits"
    : "packs";
}

export function allocatedReceiptPath(
  site: string,
  order: string,
  line: string,
) {
  return `${allocatedOrdersPath(site)}/${encodeURIComponent(order)}/lines/${encodeURIComponent(line)}/receipts`;
}

export function allocatedReceiptOrder(
  record: AllocatedOrderRecord,
  line: AllocatedOrderRecord["lines"][number],
): PurchaseOrderRecord | undefined {
  if (!line.receiving) return undefined;
  return {
    ...record.order,
    part: line.part_name ?? line.request_code ?? "",
    ...(line.part_unit && { part_unit: line.part_unit }),
    vendor: record.vendor_name,
    currency: line.terms.currency,
    lead_days: line.terms.lead_time_days,
    terms: line.terms,
    ...(line.destination && { destination: line.destination }),
    ...(line.service_date !== undefined && { service_date: line.service_date }),
    ...(line.can_record_service_date !== undefined && {
      can_record_service_date: line.can_record_service_date,
    }),
    receiving: line.receiving,
  };
}

export function receivablePurchaseOrdersPath(site: string, search: string) {
  return `${purchaseOrderPath(site, "receivable")}?search=${encodeURIComponent(search)}`;
}

export function parseReceivablePurchaseOrders(value: unknown): {
  id: string;
  code?: string;
  kind: "order" | "allocation";
  vendor: string;
  due: number;
}[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("orders" in value) ||
    !Array.isArray(value.orders)
  )
    throw new Error("invalid_receivable_orders");
  return value.orders.map((row: unknown) => {
    if (
      !row ||
      typeof row !== "object" ||
      !("id" in row) ||
      typeof row.id !== "string" ||
      !("kind" in row) ||
      (row.kind !== "order" && row.kind !== "allocation") ||
      !("vendor" in row) ||
      typeof row.vendor !== "string" ||
      !("due" in row) ||
      typeof row.due !== "number" ||
      !Number.isSafeInteger(row.due) ||
      row.due <= 0
    )
      throw new Error("invalid_receivable_order");
    return {
      id: row.id,
      ...("code" in row && typeof row.code === "string" && { code: row.code }),
      kind: row.kind,
      vendor: row.vendor,
      due: row.due,
    };
  });
}

export function purchaseReceiptsPath(site: string, order: string) {
  return `${purchaseOrderPath(site, order)}/receipts`;
}

export function purchaseReceiptInput(
  operation: string,
  dueBefore: number,
  delivery: PurchaseDelivery,
) {
  return {
    operation_id: operation,
    due_before: dueBefore,
    packs: delivery.packs,
    loose_units: delivery.looseUnits,
    damaged_units: delivery.damagedUnits,
  };
}

export interface PurchaseReceiptEntry {
  id: string;
  operation_id: string;
  received_at: string;
  accepted: number;
  damaged: number;
  held: number;
  due: number;
  amendment?: PurchaseHeldAmendment | null;
  held_acceptance?: { amendment_id: string; actor: string | null } | null;
  held_source_receipt_id?: string | null;
  supplier_return?: {
    operation_id: string;
    created_at: string;
    units: number;
  } | null;
}

export interface PurchaseHeldAmendment {
  id: string;
  operation_id: string;
  acceptance_operation_id: string | null;
  version: number;
  status: "pending" | "approved" | "rejected" | "accepted";
  units: number;
  created_at: string;
  created_by: string;
  decided_at: string | null;
  decided_by: string | null;
  accepted_by: string | null;
  order_total_minor: string;
  request_total_minor: string;
}

export interface PurchaseBalanceClosure {
  id: string;
  operation_id: string;
  created_at: string;
  units: number;
  reason: string;
}

export interface PurchaseReceiving {
  enabled: boolean;
  due: number;
  request_id: string;
  request_code?: string;
  order_code?: string;
  jobs: string[];
  /** The same jobs with their codes and titles. */
  job_names?: PurchaseJob[];
  history: PurchaseReceiptEntry[];
  can_close?: boolean;
  receiving_bin?: string;
  close_jobs?: ({
    id: string;
    code: string;
    title: string;
    lead: string | null;
  } & TitleBy)[];
  can_resolve?: boolean;
  can_decide_amendment?: boolean;
  can_return?: boolean;
  closure?: PurchaseBalanceClosure;
}

/** Each linked work order's id, to open it, and the words that name it. */
export function receivingJobs({
  jobs,
  job_names = [],
}: Pick<PurchaseReceiving, "jobs" | "job_names">) {
  const names = new Map(job_names.map((job) => [job.work_order_id, job]));
  return jobs.map((id) => ({
    id,
    label: purchaseJobLabel(names.get(id) ?? {}),
  }));
}

export function parsePurchaseReceiving(value: unknown): PurchaseReceiving {
  const data = value as Partial<PurchaseReceiving> | null;
  const quantity = (n: unknown): boolean =>
    Number.isSafeInteger(n) && Number(n) >= 0;
  if (
    !data ||
    typeof data.enabled !== "boolean" ||
    typeof data.request_id !== "string" ||
    typeof data.due !== "number" ||
    !quantity(data.due) ||
    !Array.isArray(data.jobs) ||
    !data.jobs.every((id) => typeof id === "string") ||
    (data.can_return !== undefined && typeof data.can_return !== "boolean") ||
    (data.can_close !== undefined && typeof data.can_close !== "boolean") ||
    (data.closure !== undefined &&
      (!data.closure ||
        typeof data.closure.id !== "string" ||
        typeof data.closure.operation_id !== "string" ||
        typeof data.closure.created_at !== "string" ||
        !Number.isFinite(Date.parse(data.closure.created_at)) ||
        !quantity(data.closure.units) ||
        data.closure.units <= 0 ||
        typeof data.closure.reason !== "string" ||
        !data.closure.reason.trim())) ||
    !Array.isArray(data.history) ||
    !data.history.every(
      (row) =>
        row &&
        typeof row.id === "string" &&
        typeof row.operation_id === "string" &&
        typeof row.received_at === "string" &&
        Number.isFinite(Date.parse(row.received_at)) &&
        [row.accepted, row.damaged, row.held, row.due].every(quantity) &&
        (row.supplier_return == null ||
          (typeof row.supplier_return.operation_id === "string" &&
            typeof row.supplier_return.created_at === "string" &&
            Number.isFinite(Date.parse(row.supplier_return.created_at)) &&
            row.supplier_return.units === row.held &&
            row.held > 0)),
    )
  )
    throw new Error("invalid_purchase_receiving");
  return {
    enabled: data.enabled,
    request_id: data.request_id,
    ...(typeof data.request_code === "string" && {
      request_code: data.request_code,
    }),
    ...(typeof data.order_code === "string" && {
      order_code: data.order_code,
    }),
    due: data.due,
    jobs: data.jobs,
    history: data.history,
    ...(Array.isArray(data.job_names) &&
      data.job_names.every(
        (job) => job && typeof job.work_order_id === "string",
      ) && { job_names: data.job_names }),
    ...(data.can_return !== undefined && { can_return: data.can_return }),
    ...(typeof data.receiving_bin === "string" && {
      receiving_bin: data.receiving_bin,
    }),
    ...(Array.isArray(data.close_jobs) &&
      data.close_jobs.every(
        (job) =>
          job &&
          typeof job.id === "string" &&
          typeof job.code === "string" &&
          typeof job.title === "string" &&
          (job.lead === null || typeof job.lead === "string"),
      ) && {
        close_jobs: data.close_jobs,
      }),
    ...(typeof data.can_resolve === "boolean" && {
      can_resolve: data.can_resolve,
    }),
    ...(typeof data.can_decide_amendment === "boolean" && {
      can_decide_amendment: data.can_decide_amendment,
    }),
    ...(data.can_close !== undefined && { can_close: data.can_close }),
    ...(data.closure && { closure: data.closure }),
  };
}

export const receivingCopy = {
  get chooseOrder() {
    return t("session.purchase-receiving.chooseOrder");
  },
  get searchOrder() {
    return t("session.purchase-receiving.searchOrderCode");
  },
  get noOrders() {
    return t("session.purchase-receiving.noOrders");
  },
  get open() {
    return t("session.purchase-receiving.open");
  },
  get packs() {
    return t("session.purchase-receiving.packs");
  },
  get loose() {
    return t("session.purchase-receiving.loose");
  },
  get damaged() {
    return t("session.purchase-receiving.damaged");
  },
  get accepted() {
    return t("session.purchase-receiving.accepted");
  },
  get held() {
    return t("session.purchase-receiving.held");
  },
  get due() {
    return t("session.purchase-receiving.due");
  },
  get packSize() {
    return t("session.purchase-receiving.packSize");
  },
  nextItem(item: string) {
    return t("session.purchase-receiving.nextItem", { item });
  },
  get receiptTotals() {
    return t("session.purchase-receiving.receiptTotals");
  },
  get previousItem() {
    return t("session.purchase-receiving.previousItem");
  },
  get review() {
    return t("session.purchase-receiving.review");
  },
  get record() {
    return t("session.purchase-receiving.record");
  },
  get back() {
    return t("session.purchase-receiving.back");
  },
  get invalid() {
    return t("session.purchase-receiving.invalid");
  },
  get changed() {
    return t("session.purchase-receiving.changed");
  },
  get unconfirmed() {
    return t("session.purchase-receiving.unconfirmed");
  },
  get refresh() {
    return t("session.purchase-receiving.refresh");
  },
  get history() {
    return t("session.purchase-receiving.history");
  },
  get source() {
    return t("session.purchase-receiving.source");
  },
};

export function purchaseExceptionPath(
  site: string,
  order: string,
  line: string | undefined,
  receipt?: string,
  amendment = false,
) {
  const base = line
    ? allocatedReceiptPath(site, order, line)
    : purchaseReceiptsPath(site, order);
  if (!receipt) return base.replace(/\/receipts$/, "/balance-closure");
  return `${base}/${encodeURIComponent(receipt)}/${amendment ? "held-amendment" : "supplier-return"}`;
}

export function parseHeldAmendmentPreview(value: unknown) {
  if (!value || typeof value !== "object" || !("preview" in value))
    throw new Error("invalid_held_amendment_preview");
  const data = value.preview as {
    units: number;
    currency: string;
    current_order_total_minor: string;
    order_total_minor: string;
    request_total_minor: string;
  } | null;
  const minor = (amount: unknown) =>
    typeof amount === "string" && /^\d{1,24}$/.test(amount);
  if (
    !data ||
    !Number.isSafeInteger(data.units) ||
    data.units <= 0 ||
    typeof data.currency !== "string" ||
    !minor(data.current_order_total_minor) ||
    !minor(data.order_total_minor) ||
    !minor(data.request_total_minor)
  )
    throw new Error("invalid_held_amendment_preview");
  return data;
}

export const purchaseExceptionCopy = {
  get close() {
    return t("session.purchase-exceptions.close");
  },
  closeUnits(units: number) {
    return t("session.purchase-exceptions.closeUnits", { units });
  },
  get reason() {
    return t("session.purchase-exceptions.reason");
  },
  get notify() {
    return t("session.purchase-exceptions.notify");
  },
  workAndLead(code: string, title: string, lead: string | null) {
    return lead
      ? t("session.purchase-exceptions.workAndLead", { code, title, lead })
      : t("session.purchase-exceptions.workWithoutLead", { code, title });
  },
  acceptedBy(actor: string, reference: string) {
    return t("session.purchase-exceptions.acceptedBy", { actor, reference });
  },
  amendmentTo(code: string) {
    return t("session.purchase-exceptions.amendmentTo", { code });
  },
  acceptedByAmendmentTo(actor: string, code: string) {
    return t("session.purchase-exceptions.acceptedByAmendmentTo", {
      actor,
      code,
    });
  },
  /** The order's units before and after one amendment, whatever later ones did. */
  amendmentSummary(
    order: { part_unit?: string; terms: { stock_units: number } },
    amendment: PurchaseHeldAmendment,
    history: readonly PurchaseReceiptEntry[],
  ) {
    const acceptances = history.filter((row) => row.held_acceptance);
    const accepted = acceptances.find(
      (row) => row.held_acceptance?.amendment_id === amendment.id,
    );
    const rejectedAt =
      amendment.status === "rejected" ? amendment.decided_at : null;
    const since = accepted?.received_at ?? rejectedAt;
    const before =
      order.terms.stock_units -
      acceptances
        .filter(
          (row) =>
            since !== null && Date.parse(row.received_at) >= Date.parse(since),
        )
        .reduce((sum, row) => sum + row.accepted, 0);
    return t("session.purchase-exceptions.amendmentQuantityWithUnit", {
      before,
      after: [before + amendment.units, order.part_unit]
        .filter(Boolean)
        .join(" "),
      status: this.amendmentStatus(amendment.status),
      date: new Date(
        accepted?.received_at ?? amendment.decided_at ?? amendment.created_at,
      ).toLocaleDateString(),
    });
  },
  get amendmentAlreadyOpen() {
    return t("session.purchase-exceptions.amendmentAlreadyOpen");
  },
  get returnUnits() {
    return t("session.purchase-exceptions.return");
  },
  get reviewAmendment() {
    return t("session.purchase-exceptions.reviewAmendment");
  },
  get acceptHeld() {
    return t("session.purchase-exceptions.acceptHeld");
  },
  get before() {
    return t("session.purchase-exceptions.before");
  },
  get after() {
    return t("session.purchase-exceptions.after");
  },
  get submit() {
    return t("session.purchase-exceptions.submit");
  },
  closed(units: number, reason: string) {
    return t("session.purchase-exceptions.closed", { units, reason });
  },
  returned(units: number) {
    return t("session.purchase-exceptions.returned", { units });
  },
  amendmentStatus(status: PurchaseHeldAmendment["status"]) {
    switch (status) {
      case "pending":
        return t("session.purchase-exceptions.pending");
      case "approved":
        return t("session.purchase-exceptions.approved");
      case "rejected":
        return t("session.purchase-exceptions.rejected");
      case "accepted":
        return t("session.purchase-exceptions.accepted");
    }
  },
};
