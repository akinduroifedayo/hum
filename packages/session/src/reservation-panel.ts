import { t } from "@hum/i18n/session";
import type { KitRead, PartKit, PartKitClient } from "./part-kit-client.ts";
import {
  type PartKitCommand,
  type PartReservationCommand,
  parsePartReservationCommand,
} from "./part-reservation-command.ts";
import type { PartSummary } from "./parts.ts";
import type { PlannedPart } from "./pm-carries.ts";
import {
  moveReview,
  partsRequired,
  type ReservationLine,
  reserveReview,
} from "./reservation-view.ts";
import type { Action } from "./roles.ts";
import type { TitleBy } from "./words-by.ts";
import { isLocked, type WorkOrderStatus } from "./work-order-lifecycle.ts";

type Job = TitleBy & {
  id: string;
  site_id: string;
  status: WorkOrderStatus;
  title: string;
  code: string | null;
  pm?: { id: string };
  pm_unplaced_parts?: readonly PlannedPart[];
};
type Preview = NonNullable<Parameters<typeof moveReview>[0]> & {
  review_token?: string;
};
type Move = Extract<PartReservationCommand, { kind: "move_part_reservation" }>;
export interface ReservationSource {
  siteId: string;
  orderId: string;
  revision: string;
  viewerId?: string;
  failed?: boolean;
  refreshing?: boolean;
  kit?: { api: PartKitClient; result: KitRead };
  acceptKit?: (kit: PartKit) => void;
  lines: readonly ReservationLine[] | null;
  catalog: readonly Pick<
    PartSummary,
    "name" | "code" | "id" | "stock_unit" | "storerooms" | "site_id"
  >[];
  accessibleOrders: readonly Job[];
  newId: () => string;
  preview: (command: Move) => Promise<Preview | null>;
  current: () => boolean;
  commit: (
    command: PartReservationCommand,
    reviewedToken?: string,
  ) => Promise<"saved" | "stale" | "unknown">;
  outcome: (
    command: PartReservationCommand,
  ) => Promise<"saved" | "stale" | "unknown">;
  refresh: () => void;
  refreshReview?: () => Promise<void>;
}
export type ReservationHost = {
  order: Job;
  source: ReservationSource;
  online: boolean;
  may: (action: Action) => boolean;
  open: (id: string) => void;
  timeZone?: string;
  people?: readonly { id: string; name: string }[];
  kitQueued?: boolean;
  queueKit?: (command: PartKitCommand) => boolean;
  /** The jobs a move may go to now, for a sheet that stays open across syncs. */
  destinations?: () => readonly Job[];
};
export function reservationAccess({
  order,
  source,
  may,
  online,
  destinations = () => source.accessibleOrders,
}: ReservationHost) {
  if (
    !may("readSiteRecords") ||
    order.site_id !== source.siteId ||
    order.id !== source.orderId
  )
    return null;
  const catalog = source.catalog.filter(
    (p) => !p.site_id || p.site_id === source.siteId,
  );
  const rows = partsRequired(
    source.lines?.filter((l) => l.work_order_id === order.id) ?? null,
    catalog,
    order.pm_unplaced_parts,
  );
  const enabled = !!rows && online && !isLocked(order.status);
  return {
    rows,
    catalog,
    purchase: enabled && Boolean(order.pm) && may("preparePurchases"),
    reserve: enabled && may("reserveParts"),
    move: enabled && may("movePartReservations"),
    destinations: destinations().filter(
      (j) =>
        j.site_id === order.site_id && j.id !== order.id && !isLocked(j.status),
    ),
  };
}
const label = (j: Job) => [j.code ?? j.id, j.title].join(" · ");
export function coverText(row: {
  covered: number;
  required: number;
  shortage: number;
}) {
  return [
    t("session.reservations.covered", {
      held: row.covered,
      required: row.required,
    }),
    t("session.reservations.short", { count: row.shortage }),
  ].join(" · ");
}
type Review = NonNullable<ReturnType<typeof moveReview>>;
function describe(s: Review["from"]["before"]) {
  return [
    coverText(s),
    s.partsKitted === undefined
      ? null
      : [
          t("session.reservations.kit"),
          s.partsKitted
            ? t("session.reservations.met")
            : t("session.reservations.unmet"),
        ].join(" · "),
    s.ready
      ? t("session.reservations.ready")
      : t("session.reservations.unready"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export class ReservationEditor {
  readonly host: ReservationHost;
  readonly sourceId: string | null;
  readonly id: string;
  choice = "";
  quantity = "";
  busy = false;
  uncertain = false;
  stale = false;
  refreshed = false;
  // Carry only the valid choice across a stock refresh. Never reuse the approval.
  recover(host: ReservationHost) {
    const access = reservationAccess(host);
    if (
      !this.stale ||
      !this.sourceId ||
      !access?.move ||
      !host.source.current() ||
      host.source.revision === this.host.source.revision ||
      host.source.siteId !== this.host.source.siteId ||
      host.source.viewerId !== this.host.source.viewerId ||
      host.order.id !== this.host.order.id
    )
      return null;
    const next = new ReservationEditor(host, this.sourceId);
    if (access.destinations.some((job) => job.id === this.choice))
      next.select(this.choice);
    next.refreshed = true;
    return next.view ? next : null;
  }
  async refreshReview() {
    const source = this.host.source;
    if (this.busy || !this.stale || !source.current()) return;
    if (!this.sourceId || !source.refreshReview) return source.refresh();
    this.busy = true;
    try {
      await source.refreshReview();
    } catch {
      /* Leave Refresh available without restoring the rejected token. */
    } finally {
      this.busy = false;
    }
  }
  review: Review | null = null;
  private reviewedToken?: string;
  /** The jobs offered when a write left, until its answer is known. */
  private sentAmong: readonly Job[] | null = null;
  constructor(host: ReservationHost, sourceId: string | null) {
    this.host = host;
    this.sourceId = sourceId;
    this.id = host.source.newId();
  }
  get view() {
    const access = reservationAccess(this.host);
    if (!access) return null;
    const { order } = this.host;
    if (this.sourceId === null) {
      if (!access.reserve) return null;
      const bins = access.catalog.flatMap((p) =>
        p.storerooms.flatMap((r) =>
          r.bins.map((bin) => ({
            value: bin.id,
            label: [p.name, p.code, r.name, bin.bin_name].join(" · "),
            bin,
            unit: p.stock_unit,
          })),
        ),
      );
      const selected = bins.find((b) => b.value === this.choice);
      const q = this.quantity.trim().replace(",", ".");
      const draft =
        selected && /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(q)
          ? reserveReview(selected.bin, Number(q), this.id)
          : null;
      return {
        title: t("session.reservations.reserve"),
        field: t("session.reservations.part"),
        options: bins,
        unit: selected?.unit,
        details: selected
          ? [
              t("session.reservations.available", {
                count: selected.bin.available,
              }),
              draft
                ? t("session.reservations.gap", { count: draft.shortage })
                : t("session.reservations.invalid"),
            ]
          : [],
        command: draft?.command,
        warning: false,
        action: t("session.reservations.save"),
      };
    }
    if (!access.move) return null;
    const line = this.host.source.lines?.find(
      (l) => l.id === this.sourceId && l.work_order_id === order.id,
    );
    const part = access.catalog.find((p) =>
      p.storerooms.some((r) => r.bins.some((b) => b.id === line?.part_bin_id)),
    );
    if (!line || !part || line.reserved <= 0) return null;
    const destinations = this.sentAmong ?? access.destinations;
    const dest = destinations.find((d) => d.id === this.choice);
    const command = dest
      ? parsePartReservationCommand({
          kind: "move_part_reservation",
          source_id: line.id,
          reservation_id: this.id,
          destination_work_order_id: dest.id,
          quantity: line.reserved,
        })
      : null;
    const details = [
      [
        part.name,
        part.code,
        t("session.reservations.moving", {
          count: line.reserved,
          unit: part.stock_unit,
        }),
      ].join(" · "),
    ];
    if (!destinations.length) details.push(t("session.reservations.none"));
    const review = this.review;
    if (dest && review && review.to.id === dest.id) {
      for (const [heading, job, change] of [
        [t("session.reservations.source"), order, review.from],
        [t("session.reservations.target"), dest, review.to],
      ] as const) {
        details.push(
          [heading, label(job)].join(" · "),
          [t("session.reservations.before"), describe(change.before)].join(
            " · ",
          ),
          [t("session.reservations.after"), describe(change.after)].join(" · "),
        );
      }
    }
    return {
      title: t("session.reservations.move"),
      field: t("session.reservations.destination"),
      options: destinations.map((j) => ({
        value: j.id,
        label: label(j),
      })),
      unit: undefined,
      details: this.stale ? [] : details,
      part,
      command,
      warning: !!review?.losesReadiness,
      action: review
        ? t("session.reservations.move")
        : t("session.reservations.review"),
    };
  }
  select(value: string) {
    if (this.busy || this.uncertain) return;
    this.choice = value;
    this.reviewedToken = undefined;
    this.review = null;
  }
  /**
   * Reviews, then writes. `allowed` is asked about the command itself, before
   * each send: a job can stop taking parts while a review is on its way.
   */
  async submit(
    allowed: (command: PartReservationCommand) => boolean = () => true,
  ) {
    const { source, order } = this.host;
    const view = this.view;
    const command = view?.command;
    if (!command || this.busy || this.stale) return;
    this.busy = true;
    let writing = false;
    try {
      if (!source.current()) {
        this.stale = true;
        return;
      }
      if (!this.uncertain && !allowed(command)) return;
      if (
        command.kind === "move_part_reservation" &&
        !this.uncertain &&
        !this.reviewedToken
      ) {
        if (!view.part) return;
        const preview = await source.preview(command);
        const review = moveReview(
          preview,
          view.part,
          order.id,
          command.source_id,
          command.destination_work_order_id,
          this.id,
        );
        if (
          !source.current() ||
          !review ||
          review.command.quantity !== command.quantity
        ) {
          this.stale = true;
          return;
        }
        if (
          !this.review ||
          JSON.stringify(review) !== JSON.stringify(this.review)
        ) {
          this.reviewedToken = preview?.review_token;
          this.refreshed = false;
          this.review = review;
          return;
        }
      }
      if (!this.uncertain) {
        if (!this.view?.command || !allowed(command)) return;
        this.sentAmong = reservationAccess(this.host)?.destinations ?? null;
      }
      writing = true;
      const result = await (this.uncertain
        ? source.outcome(command)
        : source.commit(command, this.reviewedToken));
      this.uncertain = result === "unknown";
      this.stale = result === "stale";
      if (result === "saved") return command;
    } catch {
      if (writing) this.uncertain = true;
      else this.stale = true;
    } finally {
      this.busy = false;
      if (!this.uncertain) this.sentAmong = null;
      if (this.stale && command.kind === "move_part_reservation") {
        this.review = null;
        this.reviewedToken = undefined;
        await this.refreshReview();
      }
    }
  }
}

export function reservationRows(
  access: NonNullable<ReturnType<typeof reservationAccess>>,
) {
  return access.rows?.map((row) => ({
    id: row.id,
    name: [row.name, row.code, row.unit].join(" · "),
    part: row.name,
    code: row.code,
    unit: row.unit,
    cover: t("session.reservations.covered", {
      held: row.covered,
      required: row.required,
    }),
    quantities: [
      { label: t("session.reservations.requiredCount"), value: row.required },
      {
        label: t("session.reservations.heldCount"),
        value:
          row.allocations.reduce(
            (n, a) => n + Math.round(a.movable * 1000),
            0,
          ) / 1000,
      },
      {
        label: t("session.reservations.pickedCount"),
        value:
          row.allocations.reduce((n, a) => n + Math.round(a.picked * 1000), 0) /
          1000,
      },
      {
        label: t("session.reservations.shortCount"),
        value: row.shortage,
        warning: row.shortage > 0,
      },
    ],
    purchase:
      access.purchase && row.shortage > 0
        ? { partId: row.id, units: row.shortage }
        : null,
    allocations: row.allocations.map((a) => ({
      id: a.id,
      place: [a.storeroom, a.bin].join(" · "),
      text: [
        a.storeroom,
        a.bin,
        t("session.reservations.held", { count: a.movable }),
        t("session.reservations.picked", { count: a.picked }),
      ].join(" · "),
      move:
        access.move && a.movable > 0
          ? [
              t("session.reservations.move"),
              a.storeroom,
              a.bin,
              t("session.reservations.moving", {
                count: a.movable,
                unit: row.unit,
              }),
            ].join(" · ")
          : null,
    })),
  }));
}

export function reservationResultLink(
  host: ReservationHost,
  id: string | null,
) {
  const dest = host.source.accessibleOrders.find(
    (d) => d.id === id && d.site_id === host.order.site_id,
  );
  return dest ? label(dest) : null;
}

export type ShortagePurchase = {
  partId: string;
  workOrderId: string;
  job: string;
  units: number;
};

export const shortagePurchaseWords = {
  open: () => t("session.reservations.purchase"),
  noBin: () => t("session.reservations.purchase.noBin"),
  askForBin: () => t("session.reservations.purchase.askForBin"),
  addBin: () => t("session.reservations.purchase.addBin"),
  refreshBins: () => t("session.reservations.purchase.refreshBins"),
};
