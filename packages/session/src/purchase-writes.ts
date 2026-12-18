import {
  purchaseCopy as copy,
  type PurchaseAction,
  type PurchaseClient,
  type PurchaseDraft,
  type PurchaseEntry,
} from "./purchase-client.ts";
import type {
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  PurchaseTerms,
} from "./purchasing.ts";

// Only the isolated in-process test harness supplies this port. No URL, credential,
// production fetch fallback, or vendor delivery method belongs to either screen.
type WireRecord = {
  id: string;
  version: number;
  status: PurchaseRequestStatus;
  terms?: PurchaseTerms | undefined;
  order: {
    id: string;
    version: number;
    status: PurchaseOrderStatus;
    terms?: PurchaseTerms | undefined;
  } | null;
};
export type PurchaseFixturePort = {
  siteId: string;
  binId: string;
  jobId: string;
  offerIds: ReadonlyMap<string, string>;
  request: (
    path: string,
    method: "POST" | "PATCH",
    body: object,
  ) => Promise<WireRecord>;
};
export function purchaseWrites(
  client: PurchaseClient,
  port?: PurchaseFixturePort,
) {
  const ids = new Map<string, string>();
  const root = "/sites/" + port?.siteId + "/purchase-requests";
  let writing = false;
  const apply = (record: WireRecord, row: PurchaseEntry) => {
    const source = record.order ?? record;
    const terms = source.terms;
    if (!terms) throw new Error("missing_terms");
    const updated: PurchaseEntry = {
      ...row,
      requestStatus: record.status,
      version: source.version,
      status: source.status,
      quote: {
        ...row.quote,
        terms: { ...terms, vendor_id: row.quote.terms.vendor_id },
      },
    };
    if (!record.order) updated.original = updated.quote;
    if (source.status === "approved") updated.approved = updated.quote;
    ids.set(row.id, record.id);
    client.rows = client.rows.map((r) => (r === row ? updated : r));
  };
  // An uncertain write is never repeated. Clear the stale snapshot until the
  // owner reopens the isolated fixture and reconciles against the saved order.
  function uncertain() {
    client.rows = [];
    ids.clear();
    client.online = false;
    client.notice = copy.sendAgain;
  }
  return {
    async submit(draft: PurchaseDraft) {
      if (!port) return client.submit(draft);
      const offer = port.offerIds.get(draft.offer);
      if (
        writing ||
        !client.online ||
        client.role !== "Storekeeper" ||
        !offer ||
        !client.preview(draft)
      )
        return null;
      writing = true;
      const actor = client.actor;
      try {
        const count = Number(draft.jobUnits);
        const saved = await port.request(root, "POST", {
          part_bin_id: port.binId,
          part_vendor_id: offer,
          units: Number(draft.units),
          jobs: count ? [{ work_order_id: port.jobId, units: count }] : [],
        });
        if (actor !== client.actor || !client.online)
          throw new Error("scope_changed");
        const id = client.submit(draft);
        const row = client.rows.find((r) => r.id === id);
        if (!row) throw new Error("missing_request");
        apply(saved, row);
        return id;
      } catch {
        uncertain();
        return null;
      } finally {
        writing = false;
      }
    },
    async act(
      row: PurchaseEntry,
      action: PurchaseAction,
      draft?: PurchaseDraft,
    ) {
      if (!port) return client.act(row, action, draft);
      const id = ids.get(row.id);
      if (writing || !id || !client.actions(row).includes(action)) return false;
      const path = root + "/" + id;
      const version = row.version;
      let url = path + "/order";
      let body: object = { version };
      if (action === "edit") {
        const offer = draft && port.offerIds.get(draft.offer);
        if (!offer || !draft || !client.preview(draft, row)) return false;
        body = {
          version,
          units: Number(draft.units),
          part_vendor_id: offer,
          ...(draft.date !== (row.quote.terms.expected_date ?? "")
            ? { expected_date: draft.date || null }
            : {}),
        };
      } else if (action === "dispatch") {
        url += "/dispatch-fixture";
        body = { version, confirmed: true };
      } else if (action !== "create") {
        url = (row.orderId ? url : path) + "/decision";
        body = { version, decision: action };
      }
      const actor = client.actor;
      writing = true;
      try {
        const saved = await port.request(
          url,
          action === "edit" ? "PATCH" : "POST",
          body,
        );
        if (
          actor !== client.actor ||
          saved.id !== id ||
          !client.act(row, action, draft)
        )
          throw new Error("scope_changed");
        const next = client.rows.find((r) => r.id === row.id);
        if (!next) throw new Error("missing_order");
        apply(saved, next);
        return true;
      } catch {
        uncertain();
        return false;
      } finally {
        writing = false;
      }
    },
  };
}
