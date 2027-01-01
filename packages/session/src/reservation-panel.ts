import { t } from "@hum/i18n/session";
import type { KitRead, PartKit, PartKitClient } from "./part-kit-client.ts";
import {
  type PartKitCommand,
  type PartReservationCommand,
  type PartShortageSource,
  parsePartReservationCommand,
  type ReviewedShortageFill,
} from "./part-reservation-command.ts";
import type { PartSummary } from "./parts.ts";
import type { PlannedPart } from "./pm-carries.ts";
import {
  fillReview,
  moveReview,
  partsRequired,
  type ReservationLine,
  reserveReview,
} from "./reservation-view.ts";
import type { Action } from "./roles.ts";
import { creditedWords, type TitleBy } from "./words-by.ts";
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
/**
 * What came of a change. `unknown`: no answer. `refused`: Hum answered, but not
 * whether it was saved, as an older Hum or a site they lost does. It is as open
 * as `unknown`.
 */
export type ChangeAnswer = "saved" | "stale" | "unknown" | "refused";
type Move = Extract<PartReservationCommand, { kind: "move_part_reservation" }>;
/** Where this job's shortages can be filled from, and how (#1704). */
export interface ShortageFills {
  sources: readonly PartShortageSource[];
  /** The sources couldn't be read, so none are known. */
  failed: boolean;
  /** Reads the sources alone again. A failure is in the answer, never thrown. */
  reread: () => Promise<ShortageFills>;
  preview: (command: ReviewedShortageFill) => Promise<Preview | null>;
  commit: (
    command: ReviewedShortageFill,
    reviewedToken?: string,
  ) => Promise<ChangeAnswer>;
  outcome: (command: ReviewedShortageFill) => Promise<ChangeAnswer>;
}
export type ReservationChange = PartReservationCommand | ReviewedShortageFill;
type Allowed = (command: ReservationChange) => boolean;
export interface ReservationSource {
  /** Absent for a reader who can't fill a shortage. */
  fills?: ShortageFills;
  /** Reads who can give a part again, and nothing else. */
  refreshFills?: () => Promise<void>;
  siteId: string;
  orderId: string;
  revision: string;
  viewerId?: string;
  /** Where a page that hides its parts for a while keeps a change in doubt. */
  kept?: { current: ReservationEditor | null };
  failed?: boolean;
  /** The site catalog is no longer visible to this reader. */
  lostSite?: boolean;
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
  ) => Promise<ChangeAnswer>;
  outcome: (command: PartReservationCommand) => Promise<ChangeAnswer>;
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
  /** A job whose parts can't change here now, so nothing is taken from it. */
  blocked?: (id: string) => boolean;
};
export function reservationAccess({
  order,
  source,
  may,
  online,
  destinations = () => source.accessibleOrders,
  blocked = () => false,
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
  const move = enabled && may("movePartReservations");
  return {
    rows,
    catalog,
    purchase: enabled && Boolean(order.pm) && may("preparePurchases"),
    reserve: enabled && may("reserveParts"),
    move,
    fills: move
      ? (source.fills?.sources ?? []).filter((f) => !blocked(f.work_order.id))
      : [],
    fillsFailed: move && !!source.fills?.failed,
    destinations: destinations().filter(
      (j) =>
        j.site_id === order.site_id && j.id !== order.id && !isLocked(j.status),
    ),
  };
}
/**
 * One job's parts panel, for one person. It leaves out what they may do: a role
 * that changes must not take a change that isn't settled off the page (#1766).
 */
export const partsPanelKey = (order: Job, source: ReservationSource) =>
  [order.id, source.siteId, source.viewerId ?? source.revision].join("-");
/** What they may do here. When it changes, the panel starts over around that. */
export const partsRights = (may: ReservationHost["may"]) =>
  [
    may("kitPartReservations"),
    may("reserveParts"),
    may("movePartReservations"),
  ].join("-");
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
type Review =
  | NonNullable<ReturnType<typeof moveReview>>
  | NonNullable<ReturnType<typeof fillReview>>;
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

/** A fill or move as it left: the exact change, and the sheet that showed it. */
interface Sent {
  readonly command: Readonly<
    (Move | ReviewedShortageFill) & { review_token: string }
  >;
  readonly view: SheetView;
}
interface SheetView {
  title: string;
  field: string;
  options: readonly { value: string; label: string }[];
  unit: string | undefined;
  details: readonly string[];
  sides: readonly {
    id: string;
    heading: string;
    job: string;
    open: string;
    lines: readonly string[];
  }[];
  part: ReservationSource["catalog"][number] | undefined;
  command: ReservationChange | null | undefined;
  warning: boolean;
  warningText: string;
  refreshedText: string;
  action: string;
}
export class ReservationEditor {
  readonly host: ReservationHost;
  readonly sourceId: string | null;
  /** The part this fills a shortage of; null when it moves or reserves. */
  readonly fillPart: string | null;
  readonly id: string;
  choice = "";
  quantity = "";
  busy = false;
  uncertain = false;
  stale = false;
  refreshed = false;
  // Carry only the valid choice across a stock refresh. Never reuse the approval.
  // A change whose answer isn't known moves over whole, to be checked by its own
  // id: the shortage or hold it was about, the button that opened it, and the
  // right to make another may be gone. So does one Hum said wasn't saved, when
  // there is nothing left to review: its sheet still says so.
  recover(host: ReservationHost) {
    const access = reservationAccess(host);
    if (
      !(this.stale || this.sent) ||
      this.kind === "reserve" ||
      !access ||
      !host.online ||
      !host.source.current() ||
      host.source.revision === this.host.source.revision ||
      !this.sameAs(host)
    )
      return null;
    const carry = () => {
      const same = new ReservationEditor(
        host,
        this.sourceId,
        this.fillPart,
        this.id,
      );
      same.choice = this.choice;
      same.review = this.review;
      same.sent = this.sent;
      same.stale = this.stale;
      same.uncertain = !this.stale;
      return same;
    };
    if (this.inDoubt) return carry();
    if (!access.move) return this.sent && carry();
    const next = new ReservationEditor(host, this.sourceId, this.fillPart);
    if (next.view?.options.some(({ value }) => value === this.choice))
      next.select(this.choice);
    next.refreshed = true;
    return next.view ? next : this.sent && carry();
  }
  async refreshReview(): Promise<undefined> {
    const source = this.host.source;
    if (this.busy || !this.stale || !source.current()) return;
    if (this.kind === "reserve" || !source.refreshReview) {
      source.refresh();
      return;
    }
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
  private closed = false;
  /**
   * The fill or move that left, as it left (#1766). What the sheet shows and
   * checks is this, whatever the parts say since. Once Hum has said it wasn't
   * saved the editor is `stale`, and this stays until a new review or `Cancel`.
   */
  private sent: Sent | null = null;
  constructor(
    host: ReservationHost,
    sourceId: string | null,
    fillPart: string | null = null,
    id = host.source.newId(),
  ) {
    this.host = host;
    this.sourceId = sourceId;
    this.fillPart = fillPart;
    this.id = id;
  }
  /** A fill or move left, and what came of it isn't known. */
  get inDoubt() {
    return !!this.sent && !this.stale;
  }
  /** A fill or move left, and this sheet still shows it or what came of it. */
  get holds() {
    return !!this.sent;
  }
  /** The other job picked, reviewed or not. "" for new demand or no pick. */
  get otherJob(): string {
    if (this.kind === "reserve") return "";
    if (this.sent) return reservationOther(this.sent.command);
    if (this.kind === "move") return this.choice;
    const from = this.host.source.fills?.sources.find(
      (f) => f.source_id === this.choice,
    );
    return from?.work_order.id ?? "";
  }
  get kind() {
    return this.fillPart ? "fill" : this.sourceId ? "move" : "reserve";
  }
  /** The same job, site and person as this sheet's. */
  private sameAs({ order, source }: ReservationHost) {
    return (
      order.id === this.host.order.id &&
      order.site_id === this.host.order.site_id &&
      source.siteId === this.host.source.siteId &&
      source.viewerId === this.host.source.viewerId
    );
  }
  /**
   * The sheet can be shown over this load. One with a change that left needs no
   * right to make another: the job may be closed, or the person's role gone.
   */
  readyFor(host: ReservationHost) {
    const access = reservationAccess(host);
    if (!access || !this.sameAs(host)) return false;
    if (this.sent && this.stale) return true;
    if (host.source.revision !== this.host.source.revision) return false;
    if (this.sent) return host.online;
    return this.kind === "reserve" ? access.reserve : access.move;
  }
  /**
   * A fill or move left and its answer isn't known, for this same job, site and
   * person. The sheet then stays through an outage or a reload still coming.
   */
  awaits(host: ReservationHost) {
    return this.inDoubt && this.sameAs(host) && host.may("readSiteRecords");
  }
  /** Filling a shortage: both jobs, what each holds before and after. */
  private fillView(access: NonNullable<ReturnType<typeof reservationAccess>>) {
    const { order } = this.host;
    const part = access.catalog.find((p) => p.id === this.fillPart);
    if (!access.move || !part) return null;
    const bins = new Set(
      part.storerooms.flatMap((r) => r.bins.map((b) => b.id)),
    );
    const sources = access.fills.filter((f) => bins.has(f.part_bin_id));
    const from = sources.find((f) => f.source_id === this.choice);
    const review = from && this.review;
    const credited = (job: PartShortageSource["work_order"]) =>
      [job.code ?? job.id, creditedWords(job.title, job.title_by)].join(" · ");
    const command: ReviewedShortageFill | null = from
      ? {
          kind: "fill_part_shortage",
          reservation_id: this.id,
          demand_id: from.demand_id,
          source_id: from.source_id,
          source_work_order_id: from.work_order.id,
          quantity: from.quantity,
        }
      : null;
    const details = from
      ? [
          [
            part.name,
            part.code,
            t("session.shortage-fill.giving", {
              count: from.quantity,
              unit: part.stock_unit,
            }),
          ].join(" · "),
        ]
      : sources.length
        ? []
        : [t("session.shortage-fill.none")];
    return {
      title: t("session.shortage-fill.title"),
      field: t("session.shortage-fill.field"),
      options: sources.map((f) => ({
        value: f.source_id,
        label: t("session.shortage-fill.option", {
          job: credited(f.work_order),
          count: f.reserved,
        }),
      })),
      unit: undefined,
      details: this.stale ? [] : details,
      sides:
        from && review
          ? (
              [
                [
                  t("session.reservations.source"),
                  credited(from.work_order),
                  review.from,
                ],
                [t("session.reservations.target"), credited(order), review.to],
              ] as const
            ).map(([heading, job, change]) => ({
              id: change.id,
              heading,
              job,
              open: t("session.shortage-fill.openJob", { job }),
              lines: [
                [t("session.reservations.before"), describe(change.before)],
                [t("session.reservations.after"), describe(change.after)],
              ].map((line) => line.join(" · ")),
            }))
          : [],
      part,
      command,
      warning: !!review?.losesReadiness,
      warningText: from
        ? t("session.shortage-fill.warning", {
            job: from.work_order.code ?? from.work_order.title,
          })
        : "",
      refreshedText: t("session.shortage-fill.refreshed"),
      action: review
        ? t("session.shortage-fill.title")
        : t("session.shortage-fill.review"),
    };
  }
  get view(): SheetView | null {
    if (!this.sent) return this.viewNow;
    const { view } = this.sent;
    return this.stale
      ? { ...view, details: [], sides: [], warning: false }
      : view;
  }
  /** The sheet by what the parts and access are now. */
  private get viewNow() {
    const access = reservationAccess(this.host);
    if (!access) return null;
    const { order } = this.host;
    if (this.kind === "fill") return this.fillView(access);
    const words = {
      part: undefined,
      sides: [],
      warningText: t("session.reservations.warning"),
      refreshedText: t("session.reservations.refreshed"),
    };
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
        ...words,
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
    const { destinations } = access;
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
      ...words,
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
   * What the sheet's button does when there is no review to confirm. A screen
   * asks as it draws the button, so a press does what that button said.
   */
  get step(): "refresh" | "check" | "reserve" | "review" {
    if (this.stale) return "refresh";
    if (this.uncertain) return "check";
    return this.kind === "reserve" ? "reserve" : "review";
  }
  /** The sheet was left: a press on what is still drawn sends nothing. */
  close() {
    this.closed = true;
  }
  /**
   * Shows what a move or fill would change. It never writes, whatever it finds:
   * with a review already here it does nothing. `allowed` is asked about the
   * command itself before each send: a job can stop taking parts meanwhile.
   */
  async reviewChange(allowed: Allowed = () => true): Promise<undefined> {
    const { source, order } = this.host;
    const view = this.view;
    const command = view?.command;
    const part = view?.part;
    if (!command || command.kind === "reserve_part" || !part) return;
    if (this.uncertain || this.review) return;
    await this.run(command, async () => {
      if (!allowed(command)) return;
      const fill = command.kind === "fill_part_shortage";
      const preview = fill
        ? ((await source.fills?.preview(command)) ?? null)
        : await source.preview(command);
      const review = fill
        ? fillReview(preview, part, order.id, command)
        : moveReview(
            preview,
            part,
            order.id,
            command.source_id,
            command.destination_work_order_id,
            this.id,
          );
      if (
        !source.current() ||
        !review ||
        !preview?.review_token ||
        review.command.quantity !== command.quantity
      ) {
        this.stale = true;
        return;
      }
      this.reviewedToken = preview.review_token;
      this.review = review;
    });
  }
  /**
   * Writes the move or fill this review shows. The caller passes the review its
   * button was drawn with, and only the one still current is written.
   */
  async confirmReview(
    review: Review | null,
    allowed: Allowed = () => true,
  ): Promise<ReservationChange | undefined> {
    const { source } = this.host;
    const view = this.view;
    const token = this.reviewedToken;
    if (!view?.command || view.command.kind === "reserve_part") return;
    if (this.uncertain || !token || !review || review !== this.review) return;
    const command = Object.freeze({ ...view.command, review_token: token });
    return this.send(command, () => {
      if (!allowed(command)) return;
      this.sent = Object.freeze({
        command,
        view: Object.freeze({ ...view, command }),
      });
      return command.kind === "fill_part_shortage"
        ? source.fills?.commit(command, token)
        : source.commit(command, token);
    });
  }
  /** Reserves a part for this job, which needs no review. */
  async reserveNow(
    allowed: Allowed = () => true,
  ): Promise<ReservationChange | undefined> {
    const command = this.view?.command;
    if (command?.kind !== "reserve_part" || this.uncertain) return;
    return this.send(command, () =>
      allowed(command) ? this.host.source.commit(command) : undefined,
    );
  }
  /** Asks what came of a write already sent. It never sends it again. */
  async checkOutcome(): Promise<ReservationChange | undefined> {
    const { source } = this.host;
    const command = this.sent?.command ?? this.view?.command;
    if (!command || !this.uncertain) return;
    return this.send(command, async () => {
      if (command.kind !== "fill_part_shortage") return source.outcome(command);
      // With nobody to ask, there is no answer.
      return (await source.fills?.outcome(command)) ?? "unknown";
    });
  }
  /** Sends a write, or asks after one, and keeps what came of it. */
  private async send(
    command: ReservationChange,
    ask: () => ReturnType<ReservationSource["commit"]> | undefined,
  ): Promise<ReservationChange | undefined> {
    let saved = false;
    await this.run(command, async () => {
      let result: Awaited<ReturnType<typeof ask>>;
      try {
        result = await ask();
      } catch {
        this.uncertain = true;
        return;
      }
      this.uncertain = result === "unknown" || result === "refused";
      this.stale = result === "stale";
      saved = result === "saved";
      // The site may be closed to them, which the page learns by reading again.
      if (result === "refused") this.host.source.refresh();
    });
    if (!saved) return;
    this.close();
    return command;
  }
  /** One step at a time, and none once the sheet is stale or closed. */
  private async run(command: ReservationChange, step: () => Promise<void>) {
    if (this.busy || this.stale || this.closed) return;
    this.busy = true;
    try {
      // A newer load is coming: a sent change waits for it, still unchecked.
      if (this.host.source.current()) await step();
      else if (!this.sent) this.stale = true;
    } catch {
      this.stale = true;
    } finally {
      this.busy = false;
      if (!this.uncertain && !this.stale) this.sent = null;
      if (this.stale && command.kind !== "reserve_part") {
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
  const binsOf = new Map(
    access.catalog.map((p) => [
      p.id,
      new Set(p.storerooms.flatMap((r) => r.bins.map((b) => b.id))),
    ]),
  );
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
    fill:
      row.shortage > 0 &&
      access.fills.some((f) => binsOf.get(row.id)?.has(f.part_bin_id))
        ? t("session.shortage-fill.open", { part: row.name })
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

/** The other job a saved change touched, for the link under the parts. */
export const reservationOther = (change: ReservationChange) =>
  change.kind === "reserve_part"
    ? ""
    : change.kind === "fill_part_shortage"
      ? change.source_work_order_id
      : change.destination_work_order_id;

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

/** The job and navigation bars sit under the same sheet but in separate trees.
 * Release the guard if the owning panel leaves before the deadline. */
let blockedUntil = 0;
export function guardPartsBars(duration = 500) {
  const until = performance.now() + duration;
  blockedUntil = until;
  return () => {
    if (blockedUntil === until) blockedUntil = 0;
  };
}

export function partsBarBlocked(at = performance.now()) {
  return at < blockedUntil;
}
