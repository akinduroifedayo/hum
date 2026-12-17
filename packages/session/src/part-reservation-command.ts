import { isObject } from "./parse.ts";
import type { Action } from "./roles.ts";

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
