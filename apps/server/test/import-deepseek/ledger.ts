import type { Feature } from "./envelope.ts";

/**
 * The bench's own spending cap, in whole nano-dollars so nothing is rounded.
 * It can't stop what the account is charged elsewhere: limit its balance too.
 */

/** Peak prices in nano-dollars a token: $0.30, $0.006 and $1.20 a million. */
export const PRICES = {
  input_miss: 300,
  input_hit: 6,
  output: 1200,
} as const;
export const PRICES_CHECKED_ON = "2026-12-30";

/** Asked for in every request, so no answer can cost more than was reserved. A list of ids is short. */
export const MAX_OUTPUT_TOKENS: Readonly<Record<Feature, number>> = {
  import_matching: 8_192,
  ask_hum: 2_048,
};
/** The provider's own words around the messages, which the body doesn't show. */
export const TEMPLATE_TOKENS = 1_024;

/** A plain dollar amount above zero as nano-dollars, or null. */
export function readUsd(text: string): number | null {
  const read = /^(\d{1,6})(?:\.(\d{1,9}))?$/.exec(text);
  if (!read) return null;
  const nano =
    Number(read[1]) * 1e9 + Number((read[2] ?? "").padEnd(9, "0") || 0);
  return nano > 0 ? nano : null;
}

export const usdOf = (nano: number): string =>
  `${Math.floor(nano / 1e9)}.${String(nano % 1e9).padStart(9, "0")}`;

/** No token is shorter than a byte, so the bytes bound the tokens from above. */
export const inputBound = (bodyBytes: number): number =>
  bodyBytes + TEMPLATE_TOKENS;

/** The most one request can cost: no cache, and the longest answer. */
export const reservationOf = (feature: Feature, bodyBytes: number): number =>
  inputBound(bodyBytes) * PRICES.input_miss +
  MAX_OUTPUT_TOKENS[feature] * PRICES.output;

export interface Usage {
  hit: number;
  miss: number;
  output: number;
}

export const costOf = ({ hit, miss, output }: Usage): number =>
  hit * PRICES.input_hit + miss * PRICES.input_miss + output * PRICES.output;

export interface Reservation {
  /** Spends what the usage costs and frees the rest. False when it cost more than was reserved. */
  settle(usage: Usage): boolean;
  /** Spends all of it: nobody can say what a failed call cost. */
  keep(): void;
}

export interface Ledger {
  /** Null when it would pass the cap, or the ledger has stopped. */
  reserve(amount: number): Reservation | null;
  totals(): { spent: number; held: number; stopped: boolean };
}

export function openLedger(
  cap: number,
  planned: readonly number[],
):
  | Ledger
  | { refused: "no_cap" }
  | { refused: "plan_exceeds_cap"; needed: number } {
  if (!Number.isSafeInteger(cap) || cap <= 0) return { refused: "no_cap" };
  const needed = planned.reduce((sum, amount) => sum + amount, 0);
  if (!(needed <= cap)) return { refused: "plan_exceeds_cap", needed };

  let spent = 0;
  let held = 0;
  let stopped = false;
  return {
    totals: () => ({ spent, held, stopped }),
    // No await between the check and the hold, so two calls can't both pass it.
    reserve(amount) {
      if (stopped || !(amount > 0) || spent + held + amount > cap) return null;
      held += amount;
      let open = true;
      const close = (cost: number) => {
        if (!open) throw new Error("this reservation is closed");
        open = false;
        held -= amount;
        spent += cost;
      };
      return {
        settle(usage) {
          const cost = costOf(usage);
          close(cost);
          stopped ||= cost > amount;
          return cost <= amount;
        },
        keep: () => close(amount),
      };
    },
  };
}
