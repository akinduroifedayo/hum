import {
  parsePartReservationCommand,
  type ReviewedShortageFill,
} from "./part-reservation-command.ts";
import type { PartBinView, PartSummary } from "./parts.ts";
import {
  isLinkedPlannedPart,
  type LinkedPlannedPart,
  type PlannedPart,
} from "./pm-carries.ts";
import { isReady, type Readiness } from "./work-order-readiness.ts";

export interface ReservationLine {
  id: string;
  work_order_id: string;
  part_bin_id: string;
  requested: number;
  picked: number;
  reserved: number;
  shortage: number;
}

type Bin = Pick<PartBinView, "id" | "bin_name" | "storeroom_name"> &
  Partial<Pick<PartBinView, "bin_id" | "storeroom_id">>;
type CatalogPart = Pick<PartSummary, "id" | "code" | "name" | "stock_unit"> & {
  storerooms: readonly { bins: readonly Bin[] }[];
};

function cover(lines: readonly ReservationLine[]) {
  let required = 0;
  let shortage = 0;
  for (const line of lines) {
    required += Math.round(line.requested * 1000);
    shortage += Math.round(line.shortage * 1000);
  }
  return {
    required: required / 1000,
    covered: (required - shortage) / 1000,
    shortage: shortage / 1000,
  };
}

export function reservationLocations(catalog: readonly CatalogPart[]) {
  return new Map(
    catalog.flatMap((part) =>
      part.storerooms.flatMap((room) =>
        room.bins.map((bin) => [bin.id, { part, bin }] as const),
      ),
    ),
  );
}

/** Compare creation-time needs with any concrete reservations made since. */
export function unplacedPmShortages(
  parts: readonly PlannedPart[],
  placed: readonly { part_id: string; requested: number }[],
) {
  const demand = new Map<string, { part: LinkedPlannedPart; millis: number }>();
  for (const part of parts) {
    if (!isLinkedPlannedPart(part)) continue;
    demand.set(part.part_id, {
      part,
      millis:
        (demand.get(part.part_id)?.millis ?? 0) +
        Math.round(part.quantity * 1000),
    });
  }
  for (const line of placed) {
    const entry = demand.get(line.part_id);
    if (entry) entry.millis -= Math.round(line.requested * 1000);
  }
  return [...demand.values()].flatMap(({ part, millis }) =>
    millis > 0 ? [{ part, shortage: millis / 1000 }] : [],
  );
}

export function partsRequired(
  lines: readonly ReservationLine[] | null,
  catalog: readonly CatalogPart[],
  unplaced: readonly PlannedPart[] = [],
) {
  if (!lines) return null;
  const locations = reservationLocations(catalog);
  const groups = new Map<
    string,
    {
      part: CatalogPart;
      lines: ReservationLine[];
      allocations: {
        id: string;
        storeroom: string;
        bin: string;
        movable: number;
        picked: number;
      }[];
    }
  >();
  for (const line of lines) {
    const location = locations.get(line.part_bin_id);
    if (!location) return null;
    const { part, bin } = location;
    let group = groups.get(part.id);
    if (!group) {
      group = { part, lines: [], allocations: [] };
      groups.set(part.id, group);
    }
    group.lines.push(line);
    group.allocations.push({
      id: line.id,
      storeroom: bin.storeroom_name,
      bin: bin.bin_name,
      movable: line.reserved,
      picked: line.picked,
    });
  }
  const rows = Array.from(groups.values(), ({ part, lines, allocations }) => ({
    id: part.id,
    name: part.name,
    code: part.code,
    unit: part.stock_unit,
    ...cover(lines),
    allocations,
  }));
  const placed = [...groups.values()].flatMap(({ part, lines }) =>
    lines.map(({ requested }) => ({ part_id: part.id, requested })),
  );
  for (const { part, shortage } of unplacedPmShortages(unplaced, placed)) {
    const row = rows.find(({ id }) => id === part.part_id);
    if (row) {
      row.required = Math.round((row.required + shortage) * 1000) / 1000;
      row.shortage = Math.round((row.shortage + shortage) * 1000) / 1000;
    } else {
      rows.push({
        id: part.part_id,
        name: part.name,
        code: part.part_code,
        unit: part.stock_unit,
        covered: 0,
        required: shortage,
        shortage,
        allocations: [],
      });
    }
  }
  return rows;
}

export function reserveReview(
  bin: Pick<PartBinView, "id" | "available">,
  quantity: number,
  reservation_id: string,
) {
  const command = parsePartReservationCommand({
    kind: "reserve_part",
    part_bin_id: bin.id,
    quantity,
    reservation_id,
  });
  if (!command || !Number.isFinite(bin.available) || bin.available < 0)
    return null;
  return {
    command,
    shortage:
      Math.max(
        0,
        Math.round(command.quantity * 1000) - Math.round(bin.available * 1000),
      ) / 1000,
  };
}

interface Job {
  id: string;
  readiness: Readiness;
  reservations: readonly ReservationLine[];
}
interface Snapshot {
  work_orders: readonly Job[];
}

function state(job: Job, bins: Set<string>) {
  return {
    ...cover(job.reservations.filter((r) => bins.has(r.part_bin_id))),
    ready: isReady(job.readiness),
    partsKitted: job.readiness.find((c) => c.check === "parts_kitted")?.met,
  };
}

export function moveReview(
  preview: (Snapshot & { before: Snapshot }) | null,
  part: CatalogPart,
  fromId: string,
  source_id: string,
  destination_work_order_id: string,
  reservation_id: string,
) {
  if (!preview || fromId === destination_work_order_id) return null;
  const before = preview.before.work_orders.find((j) => j.id === fromId);
  const after = preview.work_orders.find((j) => j.id === fromId);
  const target = preview.before.work_orders.find(
    (j) => j.id === destination_work_order_id,
  );
  const next = preview.work_orders.find(
    (j) => j.id === destination_work_order_id,
  );
  if (!before || !after || !target || !next) return null;
  const source = before.reservations.find((r) => r.id === source_id);
  const remaining = after.reservations.find((r) => r.id === source_id);
  const added = next.reservations.find((r) => r.id === reservation_id);
  if (
    !source ||
    !remaining ||
    !added ||
    remaining.reserved !== 0 ||
    remaining.picked !== source.picked ||
    added.reserved !== source.reserved ||
    added.part_bin_id !== source.part_bin_id ||
    target.reservations.some((r) => r.id === reservation_id)
  )
    return null;
  const command = parsePartReservationCommand({
    kind: "move_part_reservation",
    source_id,
    destination_work_order_id,
    reservation_id,
    quantity: source.reserved,
  });
  if (!command) return null;
  const bins = new Set(
    part.storerooms.flatMap((room) => room.bins.map((b) => b.id)),
  );
  if (!bins.has(source.part_bin_id)) return null;
  const from = {
    id: fromId,
    before: state(before, bins),
    after: state(after, bins),
  };
  const to = {
    id: destination_work_order_id,
    before: state(target, bins),
    after: state(next, bins),
  };
  return {
    command,
    from,
    to,
    losesReadiness: from.before.ready && !from.after.ready,
  };
}

const millis = (units: number) => Math.round(units * 1000);

/**
 * What a fill does to both jobs, or null when the answer isn't that fill: the
 * same needs before and after, and only the held units moved (#1704).
 */
export function fillReview(
  preview: (Snapshot & { before: Snapshot }) | null,
  part: CatalogPart,
  demandId: string,
  command: ReviewedShortageFill,
) {
  if (!preview || demandId === command.source_work_order_id) return null;
  const bins = new Set(
    part.storerooms.flatMap((room) => room.bins.map((b) => b.id)),
  );
  const side = (jobId: string, lineId: string, change: number) => {
    const before = preview.before.work_orders.find((j) => j.id === jobId);
    const after = preview.work_orders.find((j) => j.id === jobId);
    const was = before?.reservations.find((r) => r.id === lineId);
    const is = after?.reservations.find((r) => r.id === lineId);
    if (
      !before ||
      !after ||
      !was ||
      !is ||
      !bins.has(was.part_bin_id) ||
      before.reservations.length !== after.reservations.length ||
      is.part_bin_id !== was.part_bin_id ||
      is.requested !== was.requested ||
      is.picked !== was.picked ||
      millis(is.reserved) - millis(was.reserved) !== millis(change)
    )
      return null;
    return {
      id: jobId,
      before: state(before, bins),
      after: state(after, bins),
    };
  };
  const from = side(
    command.source_work_order_id,
    command.source_id,
    -command.quantity,
  );
  const to = side(demandId, command.demand_id, command.quantity);
  return from && to
    ? {
        command,
        from,
        to,
        losesReadiness: from.before.ready && !from.after.ready,
      }
    : null;
}
