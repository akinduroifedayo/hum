import { isObject } from "./parse.ts";
import type { Action } from "./roles.ts";
import type { TitleBy } from "./words-by.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PartReservationCommand = {
  reservation_id: string;
  quantity: number;
} & (
  | { kind: "reserve_part"; part_bin_id: string }
  | {
      kind: "move_part_reservation";
      source_id: string;
      review_token?: string;
      destination_work_order_id: string;
    }
);

export const partReservationCommandAction = {
  reserve_part: "reserveParts",
  move_part_reservation: "movePartReservations",
} as const satisfies Record<PartReservationCommand["kind"], Action>;

export function parsePartReservationCommand(
  value: unknown,
): PartReservationCommand | null {
  if (!isObject(value)) return null;
  const { kind, quantity } = value;
  if (
    typeof quantity !== "number" ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  )
    return null;
  const rounded = Math.round(quantity * 1000) / 1000;
  if (rounded <= 0 || rounded >= 1e11) return null;
  const id = (key: string) => {
    const v = value[key];
    return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
  };
  const reservation_id = id("reservation_id");
  if (!reservation_id) return null;
  if (kind === "reserve_part" && Object.keys(value).length === 4) {
    const part_bin_id = id("part_bin_id");
    if (part_bin_id)
      return { kind, reservation_id, part_bin_id, quantity: rounded };
  }
  if (kind === "move_part_reservation") {
    const token = value.review_token;
    if (
      token !== undefined &&
      (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
    )
      return null;
    if (Object.keys(value).length !== (token === undefined ? 5 : 6))
      return null;
    const source_id = id("source_id");
    const destination_work_order_id = id("destination_work_order_id");
    if (source_id && destination_work_order_id && source_id !== reservation_id)
      return {
        kind,
        reservation_id,
        source_id,
        ...(token === undefined ? {} : { review_token: token }),
        destination_work_order_id,
        quantity: rounded,
      };
  }
  return null;
}

/**
 * Give another job's unpicked hold to a need this work order already has
 * (#1704). Online only: it is confirmed against figures just reviewed, so it
 * isn't one of the commands a phone may send later.
 */
export interface PartShortageFill {
  /** Made by the client. A retry sends it again. */
  fill_id: string;
  demand_id: string;
  source_id: string;
  quantity: number;
  review_token?: string;
}

export function parsePartShortageFill(value: unknown): PartShortageFill | null {
  if (!isObject(value)) return null;
  const { review_token, quantity, ...ids } = value;
  const { fill_id, demand_id, source_id, ...rest } = ids;
  if (
    Object.keys(rest).length > 0 ||
    typeof quantity !== "number" ||
    !(quantity > 0 && quantity < 1e11) ||
    Math.round(quantity * 1000) / 1000 !== quantity ||
    (review_token !== undefined &&
      (typeof review_token !== "string" ||
        !/^[a-f0-9]{64}$/.test(review_token)))
  )
    return null;
  const uuid = (v: unknown) =>
    typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
  const fill = uuid(fill_id);
  const demand = uuid(demand_id);
  const source = uuid(source_id);
  if (!fill || !demand || !source || demand === source) return null;
  return {
    fill_id: fill,
    demand_id: demand,
    source_id: source,
    quantity,
    ...(review_token === undefined ? {} : { review_token }),
  };
}

/** A place a shortage can be filled from: another open job's unpicked hold in the same bin (#1704). */
export interface PartShortageSource {
  demand_id: string;
  source_id: string;
  part_bin_id: string;
  /** What the other job holds unpicked, and how much of it this need lacks. */
  reserved: number;
  quantity: number;
  work_order: { id: string; code: string | null; title: string } & TitleBy;
}

/** A fill as the review sheet holds it. `reservation_id` is the fill's own id. */
export interface ReviewedShortageFill {
  kind: "fill_part_shortage";
  reservation_id: string;
  demand_id: string;
  source_id: string;
  source_work_order_id: string;
  quantity: number;
}

export const MAX_STAGING_SPOT_LENGTH = 120;

export type PartKitCommand =
  | {
      kind: "pick_part_reservation";
      pick_id: string;
      reservation_id: string;
      quantity: number;
      staging_spot: string;
    }
  | {
      kind: "mark_part_kit_ready";
      staging_spot?: string;
    };

export const partKitCommandAction = {
  pick_part_reservation: "kitPartReservations",
  mark_part_kit_ready: "kitPartReservations",
} as const satisfies Record<PartKitCommand["kind"], Action>;

function parseStagingSpot(value: unknown): string | null {
  if (typeof value !== "string" || value.includes("\0")) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_STAGING_SPOT_LENGTH) return null;
  return trimmed;
}

export function parsePartKitCommand(value: unknown): PartKitCommand | null {
  if (!isObject(value)) return null;
  const { kind } = value;
  const id = (key: string) => {
    const v = value[key];
    return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
  };
  if (kind === "pick_part_reservation" && Object.keys(value).length === 5) {
    const pick_id = id("pick_id");
    const reservation_id = id("reservation_id");
    const { quantity } = value;
    const staging_spot = parseStagingSpot(value.staging_spot);
    if (
      !pick_id ||
      !reservation_id ||
      !staging_spot ||
      typeof quantity !== "number" ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity >= 1e11
    )
      return null;
    const rounded = Math.round(quantity * 1000) / 1000;
    if (rounded <= 0 || rounded !== quantity) return null;
    return {
      kind,
      pick_id,
      reservation_id,
      quantity: rounded,
      staging_spot,
    };
  }
  if (kind === "mark_part_kit_ready") {
    const keys = Object.keys(value);
    if (keys.length === 1) return { kind };
    if (keys.length === 2 && Object.hasOwn(value, "staging_spot")) {
      if (value.staging_spot === undefined) return { kind };
      const staging_spot = parseStagingSpot(value.staging_spot);
      if (!staging_spot) return null;
      return { kind, staging_spot };
    }
  }
  return null;
}
