import { t } from "@hum/i18n/session";
import type { KitAttempt, KitScope, PartKit } from "./part-kit-client.ts";
import { parsePartKitCommand } from "./part-reservation-command.ts";
import type {
  ReservationHost,
  ReservationSource,
} from "./reservation-panel.ts";
import { reservationLocations } from "./reservation-view.ts";
import { siteDayTime } from "./sites.ts";
import { isLocked } from "./work-order-lifecycle.ts";

export const kitWords = {
  title: t("session.part-kit.title"),
  pick: t("session.part-kit.pick"),
  picked: t("session.part-kit.picked"),
  ready: t("session.part-kit.ready"),
  spot: t("session.part-kit.spot"),
  consolidate: t("session.part-kit.consolidate"),
  split: t("session.part-kit.split"),
  queued: t("session.part-kit.queued"),
  offline: t("session.part-kit.offline"),
  unavailable: t("session.part-kit.unavailable"),
  failed: t("session.part-kit.failed"),
  check: t("session.reservations.check"),
  refresh: t("session.reservations.refresh"),
  cancel: t("session.reservations.cancel"),
  retry: t("session.part-kit.retry"),
  location: (room: string, bin: string) =>
    t("session.part-kit.location", { room, bin }),
  maximum: (count: number) => t("session.part-kit.maximum", { count }),
  quantity: (unit: string) => t("session.reservations.qty", { unit }),
  progress: (held: number, picked: number, short: number) =>
    t("session.part-kit.progress", { held, picked, short }),
  readyBy: (name: string, time: string) =>
    t("session.part-kit.readyBy", { name, time }),
  atSpot: (spot: string, count: number, unit: string) =>
    t("session.part-kit.atSpot", { spot, count, unit }),
  openPick: (part: string, bin: string) =>
    t("session.part-kit.openPick", { part, bin }),
};

export function partKitBlockers(kit: PartKit) {
  const lines = kit.reservations;
  return [
    ...(lines.length === 0 ? [t("session.reservations.empty")] : []),
    ...(lines.some((line) => line.shortage > 0)
      ? [t("session.part-kit.shortage")]
      : []),
    ...(lines.some((line) => line.reserved > 0)
      ? [t("session.part-kit.unpicked")]
      : []),
    ...(kit.non_stock_pending ? [t("session.part-kit.nonStock")] : []),
  ];
}

export function partKitView(
  kit: PartKit,
  catalog: ReservationSource["catalog"],
) {
  type Row = {
    id: string;
    name: string;
    unit: string;
    held: number;
    picked: number;
    shortage: number;
    location: string;
    bin: string;
  };
  type Placement = { id: string; name: string; rows: Row[] };
  const locations = reservationLocations(catalog);
  const rooms = new Map<string, Map<string, Placement>>();
  const rows = new Map<string, Row>();
  for (const line of kit.reservations) {
    const location = locations.get(line.part_bin_id);
    if (!location) return null;
    const { part, bin } = location;
    const roomId = bin.storeroom_id ?? bin.storeroom_name;
    const binId = bin.bin_id ?? bin.id;
    let bins = rooms.get(roomId);
    if (!bins) {
      bins = new Map();
      rooms.set(roomId, bins);
    }
    let placement = bins.get(binId);
    if (!placement) {
      placement = {
        id: binId,
        name: kitWords.location(bin.storeroom_name, bin.bin_name),
        rows: [],
      };
      bins.set(binId, placement);
    }
    const row = {
      id: line.id,
      name: [part.name, part.code, part.stock_unit].filter(Boolean).join(" · "),
      unit: part.stock_unit,
      held: line.reserved,
      picked: line.picked,
      shortage: line.shortage,
      location: placement.name,
      bin: bin.bin_name,
    };
    rows.set(line.id, row);
    placement.rows.push(row);
  }
  const spots = new Map<string, Map<string, number>>();
  for (const pick of kit.picks) {
    const unit = rows.get(pick.reservation_id)?.unit;
    if (!unit) continue;
    let atSpot = spots.get(pick.staging_spot);
    if (!atSpot) {
      atSpot = new Map();
      spots.set(pick.staging_spot, atSpot);
    }
    atSpot.set(
      unit,
      (atSpot.get(unit) ?? 0) + Math.round(pick.quantity * 1000),
    );
  }
  return {
    placements: Array.from(rooms.values()).flatMap((bins) =>
      Array.from(bins.values()),
    ),
    rows,
    spots: Array.from(spots, ([spot, units]) =>
      Array.from(units, ([unit, count]) => ({
        spot,
        unit,
        text: kitWords.atSpot(spot, count / 1000, unit),
      })),
    ).flat(),
    blockers: partKitBlockers(kit),
    autoCovered:
      kit.policy.allow_reserved_as_kitted &&
      !kit.policy.has_storekeeper &&
      !kit.kit_marked_ready &&
      kit.readiness.some(
        (check) => check.check === "parts_kitted" && check.met,
      ),
    nothingHeld:
      kit.reservations.length > 0 &&
      kit.reservations.every(
        (line) => line.reserved === 0 && line.picked === 0,
      ),
    split: kit.staging_spot === null && kit.picks.length > 0,
  };
}

export function kitVerifier(kit: PartKit, host: ReservationHost) {
  if (!kit.kit_marked_ready || !kit.kit_ready_at) return null;
  const time = siteDayTime(kit.kit_ready_at, host.timeZone ?? "UTC");
  const verifier = host.people?.find(
    (person) => person.id === kit.kit_ready_by,
  );
  return verifier
    ? kitWords.readyBy(verifier.name, time)
    : t("session.part-kit.readyAt", { time });
}

export function kitScope(host: ReservationHost): KitScope {
  return {
    siteId: host.source.siteId,
    orderId: host.order.id,
    viewerId: host.source.viewerId ?? "",
  };
}

export function mayWorkOnKit(host: ReservationHost) {
  return (
    host.may("readSiteRecords") &&
    host.order.id === host.source.orderId &&
    host.order.site_id === host.source.siteId &&
    host.may("kitPartReservations") &&
    !!host.source.viewerId &&
    !isLocked(host.order.status)
  );
}

type Draft =
  | { kind: "pick"; reservationId: string; quantity: string; spot: string }
  | { kind: "ready"; consolidate: boolean; spot: string };

export function pickDraft(kit: PartKit, reservationId: string): Draft {
  return {
    kind: "pick",
    reservationId,
    quantity: "",
    spot: kit.staging_spot ?? "",
  };
}

export function readyDraft(kit: PartKit): Draft {
  return { kind: "ready", consolidate: kit.staging_spot === null, spot: "" };
}

export function kitCommand(draft: Draft, kit: PartKit, newId: () => string) {
  if (draft.kind === "ready") {
    if (kit.kit_marked_ready || partKitBlockers(kit).length > 0) return null;
    const consolidate = draft.consolidate || kit.staging_spot === null;
    return parsePartKitCommand({
      kind: "mark_part_kit_ready",
      ...(consolidate && { staging_spot: draft.spot }),
    });
  }
  const text = draft.quantity.trim();
  if (!/^\d*(?:[.,]\d{0,3})?$/.test(text)) return null;
  const quantity = Number(text.replace(",", "."));
  const max =
    kit.reservations.find((line) => line.id === draft.reservationId)
      ?.reserved ?? 0;
  if (!Number.isFinite(quantity) || quantity > max || quantity <= 0)
    return null;
  return parsePartKitCommand({
    kind: "pick_part_reservation",
    pick_id: newId(),
    reservation_id: draft.reservationId,
    quantity,
    staging_spot: draft.spot,
  });
}

const validateId = () => "00000000-0000-0000-0000-000000000000";

export function partKitRefusal(detail?: string | null) {
  switch (detail) {
    case "part_reservation_unpicked_quantity":
      return t("session.part-kit.stale");
    case "part_kit_incomplete":
      return t("session.part-kit.incomplete");
    case "part_kit_staging_spot_required":
      return t("session.part-kit.spotRequired");
    default:
      return null;
  }
}

export class PartKitEditor {
  draft: Draft;
  busy = false;
  outcome: KitAttempt | null = null;
  waitForRevision: string | null = null;

  constructor(draft: Draft) {
    this.draft = draft;
  }

  get title() {
    return this.draft.kind === "pick" ? kitWords.pick : kitWords.ready;
  }

  get message() {
    switch (this.outcome) {
      case "uncertain":
        return t("session.part-kit.uncertain");
      case "retry":
        return t("session.part-kit.retrySame");
      case "denied":
        return t("session.part-kit.denied");
      case "unavailable":
        return kitWords.unavailable;
      case "locked":
        return t("session.part-kit.locked");
      case "consolidate":
        return t("session.part-kit.spotRequired");
      case "stale":
        return t("session.part-kit.stale");
      case "invalid":
        return t("session.part-kit.invalid");
      case "collision":
        return t("session.part-kit.collision");
      default:
        return null;
    }
  }

  async submit(
    host: ReservationHost,
    kit: PartKit,
  ): Promise<"saved" | "queued" | undefined> {
    const service = host.source.kit?.api;
    if (!service || !this.canSubmit(host, kit)) return;
    const scope = kitScope(host);
    const pending = service.pending(scope);
    this.busy = true;
    try {
      if (pending && pending.phase !== "retry") {
        this.outcome = await service.reconcile(scope, host.source.acceptKit);
      } else {
        const command =
          pending?.command ?? kitCommand(this.draft, kit, host.source.newId);
        if (!command) return;
        if (!host.online) {
          if (host.queueKit?.(command)) return "queued";
          this.outcome = "invalid";
          return;
        }
        const spot = command.staging_spot ?? kit.staging_spot;
        this.outcome = await service.submit(
          scope,
          command,
          spot,
          host.source.acceptKit,
        );
      }
      if (this.outcome === "saved") {
        host.source.refresh();
        return "saved";
      }
      if (this.outcome === "consolidate" && this.draft.kind === "ready") {
        this.draft = { ...this.draft, consolidate: true };
      }
      if (
        this.outcome === "stale" ||
        this.outcome === "locked" ||
        this.outcome === "denied" ||
        this.outcome === "unavailable" ||
        this.outcome === "consolidate" ||
        this.outcome === "collision"
      ) {
        this.waitForRevision = host.source.revision;
        host.source.refresh();
      }
    } finally {
      this.busy = false;
    }
  }

  canSubmit(host: ReservationHost, kit: PartKit) {
    if (
      this.busy ||
      (host.online && host.source.refreshing) ||
      this.waitForRevision === host.source.revision ||
      host.kitQueued ||
      !mayWorkOnKit(host) ||
      this.outcome === "denied" ||
      this.outcome === "locked" ||
      this.outcome === "unavailable"
    )
      return false;
    const pending = host.source.kit?.api.pending(kitScope(host));
    if (pending) return host.online;
    return (
      (host.online || !!host.queueKit) &&
      kitCommand(this.draft, kit, validateId) !== null
    );
  }
}

export function recoverKitEditor(host: ReservationHost, kit: PartKit) {
  const pending = host.source.kit?.api.pending(kitScope(host));
  if (!pending) return null;
  const command = pending.command;
  if (command.kind === "pick_part_reservation")
    return new PartKitEditor({
      kind: "pick",
      reservationId: command.reservation_id,
      quantity: String(command.quantity),
      spot: command.staging_spot,
    });
  return new PartKitEditor({
    ...readyDraft(kit),
    kind: "ready",
    consolidate: command.staging_spot !== undefined,
    spot: command.staging_spot ?? "",
  });
}
