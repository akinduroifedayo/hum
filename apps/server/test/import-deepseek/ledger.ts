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

/** Asked for in every request. That the provider keeps to it is trusted. A list of ids is short. */
export const MAX_OUTPUT_TOKENS: Readonly<Record<Feature, number>> = {
  import_matching: 8_192,
  ask_hum: 2_048,
};
/** A guess at the provider's own words around the messages, which nobody outside it can bound. */
export const TEMPLATE_TOKENS = 1_024;
/** The longest context the provider documents (1M), taken as 2^20. No request can hold more than its model reads. */
export const HARD_CONTEXT_TOKENS = 1_048_576;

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

/** A token a byte, and the template on top. An estimate: usually far too high, but no bound. */
export const inputEstimate = (bodyBytes: number): number =>
  bodyBytes + TEMPLATE_TOKENS;

/** What a request is planned at: no cache, and the longest answer. */
export const estimateOf = (feature: Feature, bodyBytes: number): number =>
  inputEstimate(bodyBytes) * PRICES.input_miss +
  MAX_OUTPUT_TOKENS[feature] * PRICES.output;

/** What is held while a request is out: a full context without a cache, and the longest answer. */
export const hardReservationOf = (feature: Feature): number =>
  HARD_CONTEXT_TOKENS * PRICES.input_miss +
  MAX_OUTPUT_TOKENS[feature] * PRICES.output;

export interface Usage {
  hit: number;
  miss: number;
  output: number;
}

export const costOf = ({ hit, miss, output }: Usage): number =>
  hit * PRICES.input_hit + miss * PRICES.input_miss + output * PRICES.output;

/** A plan needs its whole estimate, and one hard reservation on top for its last request. */
export function minimumCap(
  requests: readonly { feature: Feature; estimate: number }[],
): number {
  const estimate = requests.reduce((sum, each) => sum + each.estimate, 0);
  return (
    estimate +
    Math.max(0, ...requests.map(({ feature }) => hardReservationOf(feature)))
  );
}

export interface Reservation {
  /** Spends what a call really cost, less or more than was held. False when it was more, which stops the ledger. */
  settle(cost: number): boolean;
  /** Spends all of it, or what was reported when that is more: nobody can say what a failed call cost. */
  keep(reported?: number): void;
}

export interface Ledger {
  /** Null when it would pass the cap, when another call is still out, or once the ledger has stopped. */
  reserve(amount: number): Reservation | null;
  totals(): { spent: number; held: number; stopped: boolean };
}

export function openLedger(
  cap: number,
  minimum: number,
): Ledger | { refused: "no_cap" } | { refused: "below_minimum" } {
  if (!Number.isSafeInteger(cap) || cap <= 0) return { refused: "no_cap" };
  if (!(minimum <= cap)) return { refused: "below_minimum" };

  let spent = 0;
  let held = 0;
  let stopped = false;
  return {
    totals: () => ({ spent, held, stopped }),
    // No await between the check and the hold, so two calls can't both pass it.
    reserve(amount) {
      if (stopped || held > 0 || !(amount > 0) || spent + amount > cap)
        return null;
      held = amount;
      let open = true;
      const close = (cost: number) => {
        if (!open) throw new Error("this reservation is closed");
        open = false;
        held = 0;
        spent += cost;
        stopped ||= cost > amount;
      };
      return {
        settle(cost) {
          close(cost);
          return cost <= amount;
        },
        keep: (reported = 0) => close(Math.max(amount, reported)),
      };
    },
  };
}
