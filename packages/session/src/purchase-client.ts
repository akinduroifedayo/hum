import { t } from "@hum/i18n/session";
import {
  COMMENT_BODY_MAX,
  COMMENT_EDIT_MS,
  seesCommentHistory,
} from "./comments.ts";
import type { PurchaseRequestPreview } from "./purchase-requests.ts";
import type {
  PurchaseApprovalReason,
  PurchaseJob,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  PurchaseTerms,
} from "./purchasing.ts";
import { can } from "./roles.ts";

export type PurchaseRole = "Storekeeper" | "Manager" | "Admin";
export type PurchaseDraft = {
  offer: string;
  units: string;
  date: string;
  jobUnits: string;
};
export type PurchaseQuote = {
  terms: PurchaseTerms;
  vendor: string;
  projected: number;
  excess: number;
};
export type PurchaseEntry = {
  id: string;
  orderId: string | null;
  requestStatus: PurchaseRequestStatus;
  status: PurchaseRequestStatus | PurchaseOrderStatus;
  version: number;
  original: PurchaseQuote;
  requester: string;
  editors: string[];
  quote: PurchaseQuote;
  approved: PurchaseQuote | null;
  jobs: PurchaseJob[];
  history: {
    actor: string;
    at: string;
    action: string;
    version: number;
    termsChange?: { before: PurchaseQuote; after: PurchaseQuote };
  }[];
};

export type PurchaseAction =
  | "approve"
  | "reject"
  | "create"
  | "dispatch"
  | "edit";
export type PurchaseComment = {
  id: string;
  author: string;
  at: string;
  body: string;
  withdrawn: boolean;
  editable: boolean;
  mine: boolean;
  previous: string[];
  queued: boolean;
  refusedEdit?: string;
  photos?: readonly string[];
};
type EntryComment = Omit<PurchaseComment, "mine" | "editable"> & {
  orderId: string;
  receivedAt: number;
};
export interface PurchaseClient {
  resolveEdit(row: PurchaseEntry, id: string, post: boolean): void;
  comments(row: PurchaseEntry): PurchaseComment[];
  comment(row: PurchaseEntry, body: string, id?: string): boolean;
  withdraw(row: PurchaseEntry, id: string): boolean;
  site: string;
  part: string;
  bin: string;
  job: string;
  actor: string;
  role: PurchaseRole;
  offers: { id: string; name: string; preferred: boolean }[];
  rows: PurchaseEntry[];
  online: boolean;
  notice: string;
  inbox: string[];
  limit: string;
  escalation: string;
  demand: { needed: number; pending: number; remaining: number };
  draft(row?: PurchaseEntry): PurchaseDraft;
  preview(draft: PurchaseDraft, row?: PurchaseEntry): PurchaseQuote | null;
  actions(row: PurchaseEntry): PurchaseAction[];
  blocked(row: PurchaseEntry): string;
  submit(draft: PurchaseDraft): string | null;
  act(
    row: PurchaseEntry,
    action: PurchaseAction,
    draft?: PurchaseDraft,
  ): boolean;
  configure(limit: string, escalation: string): boolean;
  as(role: PurchaseRole): void;
  escalate(): void;
  onOrder: number;
}

type PackBasis = Pick<PurchaseTerms, "packs" | "whole_pack_only" | "pack_size">;
export function purchaseBasis({
  packs,
  whole_pack_only,
  pack_size,
}: PackBasis): string {
  if (packs != null) return `${packs} × ${pack_size}`;
  if (whole_pack_only !== false) return purchaseCopy.unknown;
  return pack_size > 1
    ? t("session.purchases.byUnitFromPack", { size: pack_size })
    : t("session.purchases.byUnit");
}

export function purchasePackLine(terms: PackBasis): string {
  return terms.packs == null && terms.whole_pack_only === false
    ? purchaseBasis(terms)
    : `${purchaseCopy.packs} ${terms.packs ?? purchaseCopy.unknown}`;
}

export const purchaseCopy = {
  basis: t("session.purchases.basis"),
  changedValue: t("session.purchases.changedValue"),
  decisionReason: t("session.purchases.decisionReason"),
  combine: t("session.purchases.combine"),
  split: t("session.purchases.split"),
  addVendor: t("session.purchases.addVendor"),
  reviewOrders: t("session.purchases.reviewOrders"),
  saveOrders: t("session.purchases.saveOrders"),
  requested: t("session.purchases.requested"),
  assigned: t("session.purchases.assigned"),
  packExcess: t("session.purchases.packExcess"),
  noBalance: t("session.purchases.noBalance"),
  allocationError: t("session.purchases.allocationError"),
  allocationRefresh: t("session.purchases.allocationRefresh"),
  refreshRequests: t("session.purchases.refreshRequests"),
  loadingOffers: t("session.purchases.loadingOffers"),
  allocationSaved: t("session.purchases.allocationSaved"),
  noOffers: t("session.purchases.noOffers"),

  postComment: t("session.purchases.postComment"),
  editComment: t("session.purchases.editComment"),
  withdraw: t("session.purchases.withdraw"),
  discard: t("session.purchases.discard"),
  previous: t("session.purchases.previous"),
  withdrawn: t("session.purchases.withdrawn"),
  queued: t("session.purchases.queued"),
  postNew: t("session.purchases.postNew"),
  late: t("session.purchases.late"),
  badComment: t("session.purchases.badComment"),
  title: t("session.purchases.title"),
  requests: t("session.purchases.requests"),
  orders: t("session.purchases.orders"),
  newRequest: t("session.purchases.newRequest"),
  submit: t("session.purchases.submit"),
  approve: t("session.purchases.approve"),
  reject: t("session.purchases.reject"),
  create: t("session.purchases.create"),
  dispatch: t("session.purchases.dispatch"),
  edit: t("session.purchases.edit"),
  save: t("session.purchases.save"),
  cancel: t("session.purchases.cancel"),
  confirm: t("session.purchases.confirm"),
  back: t("session.purchases.back"),
  search: t("session.purchases.search"),
  clear: t("session.purchases.clear"),
  empty: t("session.purchases.empty"),
  noMatches: t("session.purchases.noMatches"),
  activity: t("session.purchases.activity"),
  comments: t("session.purchases.comments"),
  terms: t("session.purchases.terms"),
  part: t("session.purchases.part"),
  bin: t("session.purchases.bin"),
  vendor: t("session.purchases.vendor"),
  preferred: t("session.purchases.preferred"),
  job: t("session.purchases.job"),
  jobUnits: t("session.purchases.jobUnits"),
  units: t("session.purchases.units"),
  packs: t("session.purchases.packs"),
  stockUnits: t("session.purchases.stockUnits"),
  packPrice: t("session.purchases.packPrice"),
  unitPrice: t("session.purchases.unitPrice"),
  total: t("session.purchases.total"),
  orderTotal: t("session.purchases.orderTotal"),
  expected: t("session.purchases.expected"),
  projected: t("session.purchases.projected"),
  projectionBreakdown: (expected: number, proposed: number) =>
    t("session.purchases.projectionBreakdown", { expected, proposed }),
  excess: t("session.purchases.excess"),
  need: t("session.purchases.need"),
  pending: t("session.purchases.pending"),
  remaining: t("session.purchases.remaining"),
  approved: t("session.purchases.approved"),
  proposed: t("session.purchases.proposed"),
  rejected: t("session.purchases.rejected"),
  dispatched: t("session.purchases.dispatched"),
  dispatchHelp: t("session.purchases.dispatchHelp"),
  afterDispatch: t("session.purchases.afterDispatch"),
  onOrder: t("session.purchases.onOrder"),
  inbox: t("session.purchases.inbox"),
  limit: t("session.purchases.limit"),
  escalation: t("session.purchases.escalation"),
  limitsOff: t("session.purchases.limitsOff"),
  fixture: t("session.purchases.fixture"),
  Storekeeper: t("session.purchases.Storekeeper"),
  Manager: t("session.purchases.Manager"),
  Admin: t("session.purchases.Admin"),
  unknown: t("session.purchases.unknown"),
  offline: t("session.purchases.offline"),
  retry: t("session.purchases.retry"),
  invalid: t("session.purchases.invalid"),
  conflict: t("session.purchases.conflict"),
  over: t("session.purchases.over"),
  stale: t("session.purchases.stale"),
  denied: t("session.purchases.denied"),
  saved: t("session.purchases.saved"),
  submitted: t("session.purchases.submitted"),
  created: t("session.purchases.created"),
  edited: t("session.purchases.edited"),
  recorded: t("session.purchases.recorded"),
  settings: t("session.purchases.settings"),
  live: t("session.purchases.live"),
  required: t("session.purchases.required"),
  refresh: t("session.purchases.refresh"),
  review: t("session.purchases.review"),
  version: t("session.purchases.version"),
  request: t("session.purchases.request"),
  order: t("session.purchases.order"),
  status: t("session.purchases.status"),
  date: t("session.purchases.date"),
  invalidLimit: t("session.purchases.invalidLimit"),
  sendAgain: t("session.purchases.sendAgain"),
  reapproval: t("session.purchases.reapproval"),
  approvalReason: (reason: PurchaseApprovalReason) =>
    t(`session.purchases.approvalReason.${reason}`),
  retained: t("session.purchases.retained"),
};

import {
  purchaseDemand,
  purchaseIncrease,
  purchaseLimitCovers,
  purchaseProjection,
  purchaseTerms,
} from "./purchasing.ts";
import { parsePriceToMinor } from "./vendors.ts";

const offers = [
  {
    id: "north-box",
    name: t("session.purchases.sample.north"),
    preferred: true,
    vendor_id: "north",
    pack_size: 12,
    last_price: "60.00",
    lead_time_days: 3,
    whole_pack_only: true,
  },
  {
    id: "river-box",
    name: t("session.purchases.sample.river"),
    preferred: false,
    vendor_id: "river",
    pack_size: 6,
    last_price: "36.00",
    lead_time_days: 1,
    whole_pack_only: true,
  },
];
const names = {
  Storekeeper: t("session.purchases.sample.buyer"),
  Manager: t("session.purchases.sample.primary"),
  Admin: t("session.purchases.sample.admin"),
};
export const purchaseRoles = Object.keys(names) as PurchaseRole[];
const buyer = { role: "Storekeeper", name: names.Storekeeper } as const;
const manager = { role: "Manager", name: names.Manager } as const;
export function purchaseProjectionText(
  projection: NonNullable<PurchaseRequestPreview["projection"]>,
  maximum: number | null | undefined,
): string {
  const projected = `${purchaseCopy.projected} · ${projection.projected_available}`;
  return maximum === null
    ? projected
    : `${projected} / ${purchaseCopy.excess} · ${projection.excess_over_maximum}`;
}

const c = purchaseCopy;
const day = "2026-12-16";
const maximum = 15;
const available = 7;
function whole(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : NaN;
}
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// Isolated, disposable training data. No session credentials or transport.
// Keep authority snapshots separate from editable terms, as on the server.
class Fixture implements PurchaseClient {
  site = t("session.purchases.sample.site");
  part = t("session.purchases.sample.part");
  bin = "A-07";
  job = "WO-1024";
  actor = buyer.name;
  role: PurchaseRole = buyer.role;
  offers = offers.map(({ id, name, preferred }) => ({ id, name, preferred }));
  rows: PurchaseEntry[] = [];
  private connected = true;
  private thread: EntryComment[] = [];
  get online() {
    return this.connected;
  }
  set online(value: boolean) {
    this.connected = value;
    if (value) this.flush();
  }
  private edits = new Map<string, string[]>();
  private flush() {
    if (!this.online || !can(this.role, "commentOnRecords")) return;
    for (const item of this.thread) {
      if (
        item.author === this.actor &&
        this.rows.some((row) => row.orderId === item.orderId)
      ) {
        if (item.queued) {
          item.queued = false;
          item.receivedAt = Date.now();
        }
        for (const body of this.edits.get(item.id) ?? []) {
          if (Date.now() - item.receivedAt >= COMMENT_EDIT_MS) {
            item.refusedEdit = body;
          } else {
            item.previous.push(item.body);
            item.body = body;
          }
        }
        this.edits.delete(item.id);
      }
    }
  }
  resolveEdit(row: PurchaseEntry, id: string, post: boolean) {
    const item = this.thread.find(
      (i) => i.id === id && i.orderId === row.orderId,
    );
    if (
      !item?.refusedEdit ||
      item.author !== this.actor ||
      !this.rows.includes(row)
    )
      return;
    if (!post || this.comment(row, item.refusedEdit)) delete item.refusedEdit;
  }
  comments(row: PurchaseEntry): PurchaseComment[] {
    if (!row.orderId || !this.rows.includes(row)) return [];
    const history = seesCommentHistory({ roles: [this.role], guest: false });
    return this.thread
      .filter(
        (item) =>
          item.orderId === row.orderId &&
          (!item.queued || item.author === this.actor),
      )
      .map((item) => {
        const mine = item.author === this.actor;
        const pending = mine ? this.edits.get(item.id)?.at(-1) : undefined;
        const { refusedEdit, ...published } = item;
        return {
          ...published,
          ...(mine && refusedEdit ? { refusedEdit } : {}),
          body: pending ?? item.body,
          queued: item.queued || pending !== undefined,
          mine,
          editable:
            mine &&
            !item.withdrawn &&
            (item.queued || Date.now() - item.receivedAt < COMMENT_EDIT_MS),
          previous: history ? [...item.previous] : [],
        };
      });
  }
  comment(row: PurchaseEntry, body: string, id?: string) {
    if (
      !row.orderId ||
      !this.rows.includes(row) ||
      !can(this.role, "commentOnRecords")
    ) {
      this.notice = c.denied;
      return false;
    }
    const clean = body.trim();
    if (!clean || clean.length > COMMENT_BODY_MAX || clean.includes("\0")) {
      this.notice = c.badComment;
      return false;
    }
    if (id !== undefined) {
      const item = this.thread.find(
        (i) => i.id === id && i.orderId === row.orderId,
      );
      if (!item || item.author !== this.actor || item.withdrawn) {
        this.notice = c.denied;
        return false;
      }
      if (!item.queued) {
        if (Date.now() - item.receivedAt >= COMMENT_EDIT_MS) {
          this.notice = c.late;
          return false;
        }
        if (!this.online) {
          this.edits.set(item.id, [...(this.edits.get(item.id) ?? []), clean]);
          this.notice = c.queued;
          return true;
        }
        item.previous.push(item.body);
      }
      item.body = clean;
    } else {
      this.thread.push({
        id: String(this.thread.length + 1),
        orderId: row.orderId,
        author: this.actor,
        body: clean,
        queued: !this.online,
        receivedAt: Date.now(),
        at: new Date().toISOString(),
        previous: [],
        withdrawn: false,
      });
    }
    this.notice = this.online ? c.saved : c.queued;
    return true;
  }
  withdraw(row: PurchaseEntry, id: string) {
    const item = this.thread.find(
      (i) => i.id === id && i.orderId === row.orderId,
    );
    if (
      !item ||
      !this.rows.includes(row) ||
      item.author !== this.actor ||
      item.withdrawn ||
      !can(this.role, "commentOnRecords")
    ) {
      this.notice = c.denied;
      return false;
    }
    if (!item.queued && !this.online) {
      this.notice = c.live;
      return false;
    }
    if (!item.queued) item.previous.push(item.body);
    item.body = "";
    this.edits.delete(item.id);
    delete item.refusedEdit;
    item.withdrawn = true;
    this.notice = c.withdrawn;
    return true;
  }
  notice = "";
  limit = "";
  escalation = t("session.purchases.sample.alternate");
  private receipts = new Map<
    string,
    { request: bigint | null; order: bigint | null; by: string }
  >();
  private sequence = 31;
  private orderSequence = 48;
  get onOrder() {
    return this.quantity("dispatched");
  }
  private quantity(status: PurchaseEntry["status"]) {
    return this.rows.reduce(
      (sum, row) =>
        sum + (row.status === status ? row.quote.terms.stock_units : 0),
      0,
    );
  }
  get demand() {
    return purchaseDemand({
      available,
      onOrder: this.onOrder,
      pending: this.quantity("pending") + this.quantity("approved"),
      shortages: 0,
      minimum: 10,
      maximum,
    });
  }
  private ceiling(actor: string) {
    if (!this.limit) return null;
    return actor === this.escalation
      ? 99999999999999999999n
      : parsePriceToMinor(this.limit);
  }
  private eligible(row: PurchaseEntry, actor: string) {
    return row.requester !== actor && !row.editors.includes(actor);
  }
  private covers(row: PurchaseEntry, actor: string) {
    const enabled = Boolean(this.limit);
    const total = row.original.terms.total_minor;
    return (
      (!row.orderId ||
        purchaseLimitCovers(
          enabled,
          this.receipts.get(row.id)?.request ?? null,
          total,
        )) &&
      purchaseLimitCovers(
        enabled,
        this.ceiling(actor),
        total,
        row.quote.terms.total_minor,
      )
    );
  }
  private dispatchable(row: PurchaseEntry) {
    const saved = this.receipts.get(row.id);
    return (
      !!saved &&
      purchaseLimitCovers(
        !!this.limit,
        saved.request,
        row.original.terms.total_minor,
      ) &&
      purchaseLimitCovers(
        !!this.limit,
        saved.order,
        row.original.terms.total_minor,
        row.quote.terms.total_minor,
      )
    );
  }
  get inbox() {
    if (this.role !== "Manager" || !this.online) return [];
    return this.rows
      .filter(
        (row) =>
          row.status === "pending" &&
          [manager.name, this.escalation].find(
            (actor) => this.eligible(row, actor) && this.covers(row, actor),
          ) === this.actor,
      )
      .map((row) => row.id);
  }
  draft(row?: PurchaseEntry) {
    const units = row?.quote.terms.stock_units ?? this.demand.remaining;
    return {
      offer:
        offers.find((o) => o.vendor_id === row?.quote.terms.vendor_id)?.id ??
        "north-box",
      units: units ? String(units) : "",
      date: row?.quote.terms.expected_date ?? "",
      jobUnits: String(row?.jobs[0]?.units ?? (row ? 0 : Math.min(8, units))),
    };
  }
  preview(d: PurchaseDraft, row?: PurchaseEntry) {
    const offer = offers.find((o) => o.id === d.offer);
    const units = whole(d.units);
    const jobUnits = whole(d.jobUnits || "0");
    if (!offer || (!row && !(jobUnits >= 0 && jobUnits <= units))) return null;
    const terms = purchaseTerms(offer, units, day, !row);
    if (!terms) return null;
    if (
      row &&
      (d.date !== (row.quote.terms.expected_date ?? "") ||
        terms.vendor_id === row.quote.terms.vendor_id)
    ) {
      if (d.date && !validDate(d.date)) return null;
      terms.expected_date = d.date || null;
    }
    const pending =
      this.demand.pending - (row ? row.quote.terms.stock_units : 0);
    const projection = purchaseProjection(
      available,
      this.onOrder,
      pending,
      0,
      maximum,
      terms.stock_units,
    );
    return {
      terms,
      vendor: offer.name,
      projected: projection.projected_available,
      excess: projection.excess_over_maximum,
    };
  }
  actions(row: PurchaseEntry): PurchaseAction[] {
    if (!this.online || !this.rows.includes(row)) return [];
    if (
      this.role === "Manager" &&
      row.status === "pending" &&
      this.eligible(row, this.actor)
    )
      return this.covers(row, this.actor) ? ["approve", "reject"] : ["reject"];
    if (this.role !== "Storekeeper") return [];
    if (!row.orderId) return row.status === "approved" ? ["create"] : [];
    if (row.status === "pending") return ["edit"];
    if (row.status === "approved")
      return this.dispatchable(row) ? ["edit", "dispatch"] : ["edit"];
    return [];
  }
  blocked(row: PurchaseEntry) {
    if (!this.online) return c.live;
    if (!this.rows.includes(row)) return c.stale;
    if (row.status === "approved" && row.orderId && !this.dispatchable(row))
      return c.over;
    if (row.status !== "pending") return "";
    if (!this.eligible(row, this.actor)) return c.conflict;
    if (this.role !== "Manager") return c.required;
    return this.covers(row, this.actor) ? "" : c.over;
  }
  private event(action: string, version: number) {
    return { action, actor: this.actor, version, at: new Date().toISOString() };
  }
  submit(d: PurchaseDraft) {
    const quote = this.preview(d);
    if (!this.online || this.role !== "Storekeeper" || !quote) {
      this.notice = !this.online ? c.live : !quote ? c.invalid : c.denied;
      return null;
    }
    const id = `PR-${String(this.sequence++).padStart(3, "0")}`;
    const units = Number(d.jobUnits);
    this.rows = [
      {
        id,
        orderId: null,
        requestStatus: "pending",
        status: "pending",
        version: 1,
        requester: this.actor,
        editors: [],
        quote,
        original: quote,
        approved: null,
        jobs: units ? [{ work_order_id: this.job, units }] : [],
        history: [this.event(c.submitted, 1)],
      },
      ...this.rows,
    ];
    this.notice = c.submitted;
    return id;
  }
  act(row: PurchaseEntry, action: PurchaseAction, d?: PurchaseDraft) {
    if (!this.actions(row).includes(action)) {
      this.notice = this.blocked(row) || c.denied;
      return false;
    }
    const next = { ...row, version: row.version + 1 };
    const ceiling = this.ceiling(this.actor);
    const saved = this.receipts.get(row.id);
    switch (action) {
      case "approve":
        next.status = "approved";
        if (!row.orderId) next.requestStatus = "approved";
        next.editors = [];
        next.approved = row.quote;
        this.receipts.set(row.id, {
          request: saved ? saved.request : ceiling,
          order: ceiling,
          by: this.actor,
        });
        this.notice = c.approved;
        break;
      case "reject":
        next.status = "rejected";
        if (!row.orderId) next.requestStatus = "rejected";
        this.notice = c.rejected;
        break;
      case "create":
        next.orderId = `PO-${String(this.orderSequence++).padStart(3, "0")}`;
        next.version = 1;
        next.editors = [this.actor];
        if (
          !saved ||
          !this.eligible(next, saved.by) ||
          !this.covers(next, saved.by)
        )
          next.status = "pending";
        this.notice = next.status === "pending" ? c.reapproval : c.created;
        break;
      case "edit": {
        const quote = d && this.preview(d, row);
        if (!quote) {
          this.notice = c.invalid;
          return false;
        }
        if (JSON.stringify(quote.terms) === JSON.stringify(row.quote.terms)) {
          this.notice = "";
          return true;
        }
        next.quote = quote;
        next.editors = [...new Set([...row.editors, this.actor])];
        if (purchaseIncrease(row.quote.terms, quote.terms))
          next.status = "pending";
        this.notice = next.status === "pending" ? c.reapproval : c.retained;
        break;
      }
      case "dispatch":
        next.status = "dispatched";
        this.notice = c.recorded;
        break;
    }
    next.history = [
      {
        ...this.event(action === "edit" ? c.edited : this.notice, next.version),
        ...(action === "edit"
          ? { termsChange: { before: row.quote, after: next.quote } }
          : {}),
      },
      ...row.history,
    ];
    this.rows = this.rows.map((item) => (item === row ? next : item));
    return true;
  }
  configure(limit: string, escalation: string) {
    if (this.role !== "Admin" || !this.online) {
      this.notice = this.online ? c.denied : c.live;
      return false;
    }
    if (
      (limit.trim() && parsePriceToMinor(limit) === null) ||
      escalation.trim() !== t("session.purchases.sample.alternate")
    ) {
      this.notice = c.invalidLimit;
      return false;
    }
    this.limit = limit.trim();
    this.escalation = escalation.trim();
    this.notice = c.saved;
    return true;
  }
  as(role: PurchaseRole) {
    this.actor = names[role];
    this.role = role;
    this.flush();
    this.notice = "";
  }
  escalate() {
    this.role = manager.role;
    this.actor = this.escalation;
    this.notice = "";
    this.flush();
  }
}

export function purchaseFixture(seed = true): PurchaseClient {
  const client = new Fixture();
  if (seed) {
    const draft = client.draft();
    client.submit(draft);
    client.as(manager.role);
    const first = () => client.rows[0] as PurchaseEntry;
    client.act(first(), "approve");
    client.as(buyer.role);
    client.act(first(), "create");
    client.act(first(), "edit", {
      ...client.draft(first()),
      offer: "river-box",
    });
    client.as(manager.role);
  }
  return client;
}
