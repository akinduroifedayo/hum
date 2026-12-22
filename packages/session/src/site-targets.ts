import { tenThousandths } from "./labour-cost.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import { currencyDecimals } from "./report-cost.ts";
import {
  type ReliabilityTargets,
  reliabilityTargetProblem,
} from "./report-reliability.ts";

/** The site targets kept here; PM compliance and Backlog keep their own. */
export const SITE_TARGETS = [
  "downtime",
  "time_to_repair",
  "time_between_stops",
  "cost",
] as const;
export type SiteTarget = (typeof SITE_TARGETS)[number];

/** As the Admin entered them; null is not set. */
export interface SiteTargets extends ReliabilityTargets {
  currency: string;
  /** A month's cost as decimal text. Left out for a reader who may not see labour cost. */
  cost?: string | null;
}

export type SiteTargetProblem =
  | "not_one_decimal"
  | "not_an_amount"
  | "too_precise"
  | "not_positive"
  | "too_high";

const MAX_HOURS = 99_999_999.9;
/** In ten-thousandths: below 100 billion, which a number still holds exactly. */
const COST_LIMIT = 10n ** 15n;

export function hoursTargetProblem(value: unknown): SiteTargetProblem | null {
  return (
    reliabilityTargetProblem(value) ??
    (typeof value === "number" && value > MAX_HOURS ? "too_high" : null)
  );
}

/** The amount in the currency's own decimals, or why it can't be a target. */
export function readCostTarget(
  value: unknown,
  currency: string,
): { amount: string | null } | { problem: SiteTargetProblem } {
  if (value === null) return { amount: null };
  if (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value))
    return { problem: "not_an_amount" };
  const decimals = currencyDecimals(currency);
  const [, fraction = ""] = value.split(".");
  if (/[1-9]/.test(fraction.slice(decimals))) return { problem: "too_precise" };
  const units = tenThousandths(value);
  if (units <= 0n) return { problem: "not_positive" };
  if (units >= COST_LIMIT) return { problem: "too_high" };
  const whole = String(units / 10_000n);
  const part = String(units % 10_000n)
    .padStart(4, "0")
    .slice(0, decimals);
  return { amount: part === "" ? whole : `${whole}.${part}` };
}

/** A cost target as written in definitions and the audit trail. */
export const costTargetText = (
  amount: string | number,
  currency: string,
): string =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 4,
  }).format(Number(amount));

function hoursAt(body: Record<string, unknown>, target: SiteTarget) {
  const value = body[target];
  if (value === null) return null;
  if (typeof value !== "number" || hoursTargetProblem(value) !== null)
    throw new SessionViewError(`site targets: ${target}`);
  return value;
}

export function parseSiteTargets(body: unknown): SiteTargets {
  if (!isObject(body)) throw new SessionViewError("site targets: answer");
  const currency = str(body.currency, "currency");
  if (!/^[A-Z]{3}$/.test(currency))
    throw new SessionViewError("site targets: currency");
  const { cost } = body;
  if (
    cost !== undefined &&
    cost !== null &&
    (typeof cost !== "string" ||
      !/^\d+(\.\d{1,4})?$/.test(cost) ||
      tenThousandths(cost) <= 0n)
  )
    throw new SessionViewError("site targets: cost");
  return {
    currency,
    downtime: hoursAt(body, "downtime"),
    time_to_repair: hoursAt(body, "time_to_repair"),
    time_between_stops: hoursAt(body, "time_between_stops"),
    ...(cost !== undefined && { cost }),
  };
}
