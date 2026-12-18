import {
  commentPhotoOf,
  commentRowOf,
  commentThread,
  commentVersionRowOf,
} from "./comments.ts";
import {
  purchaseCopy as copy,
  type PurchaseAction,
  type PurchaseClient,
  type PurchaseComment,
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
export type PurchaseCommentPhotoDraft = {
  id: string;
  byte_size: number;
  part_size: number;
  part_count: number;
  digest: string;
  mime_type: string;
};
export type PurchaseFixturePort = {
  comments?: {
    personId: () => string;
    newId: () => string;
    request: (
      path: string,
      body?: object,
    ) => Promise<{
      comments: unknown[];
      versions: unknown[];
      media?: unknown[];
      viewer: { may_comment: boolean; sees_history: boolean };
    }>;
  };
  photos?: {
    putPart: (
      id: string,
      index: number,
      bytes: Uint8Array,
      digest: string,
    ) => Promise<void>;
    content: (id: string) => { uri: string; headers: Record<string, string> };
  };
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
type CommentChange =
  | {
      body: string;
      id?: string;
      postId?: string;
      photo?: PurchaseCommentPhotoDraft;
    }
  | { withdraw: string };

export function purchaseWrites(
  client: PurchaseClient,
  port?: PurchaseFixturePort,
) {
  const ids = new Map<string, string>();
  const orderIds = new Map<string, string>();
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
    if (record.order) orderIds.set(row.id, record.order.id);
    client.rows = client.rows.map((r) => (r === row ? updated : r));
  };
  // An uncertain write is never repeated. Clear the stale snapshot until the
  // owner reopens the isolated fixture and reconciles against the saved order.
  function uncertain() {
    client.rows = [];
    ids.clear();
    orderIds.clear();
    client.online = false;
    client.notice = copy.sendAgain;
  }
  return {
    persistentComments: !!port,
    commentPhotos: port?.photos,
    commentOrderId: (row: PurchaseEntry, siteId: string) =>
      siteId === port?.siteId && client.rows.includes(row) && row.orderId
        ? orderIds.get(row.id)
        : undefined,
    async orderComments(row: PurchaseEntry, change?: CommentChange) {
      const api = port?.comments;
      const orderId = orderIds.get(row.id);
      if (!client.online) throw new Error("offline");
      if (!api || !orderId || !row.orderId || !client.rows.includes(row))
        throw new Error("not_found");
      const personId = api.personId();
      const role = client.role;
      const result = await (change === undefined
        ? api.request(
            `/comments?table=purchase_order&record=${encodeURIComponent(orderId)}`,
          )
        : "withdraw" in change
          ? api.request(
              `/comments/${encodeURIComponent(change.withdraw)}/versions`,
              {
                id: api.newId(),
                kind: "withdraw",
              },
            )
          : change.id
            ? api.request(
                `/comments/${encodeURIComponent(change.id)}/versions`,
                {
                  id: api.newId(),
                  kind: "edit",
                  body: change.body,
                },
              )
            : api.request("/comments", {
                id: change.postId ?? api.newId(),
                ...(change.photo === undefined
                  ? {}
                  : { photos: [change.photo] }),
                table: "purchase_order",
                record: orderId,
                body: change.body,
              }));
      if (
        personId !== api.personId() ||
        role !== client.role ||
        !client.rows.includes(row)
      )
        throw new Error("not_found");
      const comments: PurchaseComment[] = commentThread({
        comments: result.comments
          .map(commentRowOf)
          .filter((comment) => comment !== null)
          .filter(
            (comment) =>
              comment.site_id === port.siteId &&
              comment.record.table === "purchase_order" &&
              comment.record.id === orderId,
          ),
        versions: result.versions
          .map(commentVersionRowOf)
          .filter((version) => version !== null)
          .filter((version) => version.site_id === port.siteId),
        media: (result.media ?? [])
          .map(commentPhotoOf)
          .filter((photo) => photo !== null),
        viewer: { id: personId, name: client.actor, roles: [role] },
        historyAccess: result.viewer.sees_history === true,
        now: Date.now(),
      }).map((comment) => ({
        id: comment.id,
        author: comment.author.name,
        at: comment.madeAt,
        body: comment.body ?? "",
        withdrawn: comment.withdrawn !== null,
        editable: result.viewer.may_comment && comment.mayEdit,
        mine: result.viewer.may_comment && comment.author.id === personId,
        previous: (comment.history?.slice(1) ?? []).flatMap((version) =>
          version.body === null ? [] : [version.body],
        ),
        queued: false,
        photos: comment.photos
          .filter((p) => p.verified && p.durationMs === undefined)
          .map((p) => p.id),
      }));
      return { comments, mayComment: result.viewer.may_comment };
    },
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
