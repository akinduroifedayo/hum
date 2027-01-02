import type { CostPageAnswer, CostPlace } from "../src/cost-page.ts";
import { openingCostPlace } from "../src/cost-page.ts";
import type {
  MaintenanceCost,
  MaintenanceCostPosting,
} from "../src/report-cost.ts";
import { withoutMissingRates } from "../src/report-cost.ts";

// The approved sample for the Cost page (#1730): invented names and figures.

export const PUMP = {
  id: "0a000000-0000-4000-8000-000000000401",
  code: "GP-401",
  name: "Glycol Pump",
};
export const FAN = {
  id: "0a000000-0000-4000-8000-000000000003",
  code: "EF-3",
  name: "Exhaust Fan",
};
const job = (n: number, work_type: "corrective" | "preventive") => ({
  id: `0b000000-0000-4000-8000-00000000${n}`,
  code: `WO-${n}`,
  work_type,
});
export const SEAL = job(2857, "corrective");
export const SERVICE = job(2831, "preventive");
export const ROTOR = job(2849, "corrective");

let made = 0;
export const posting = (
  day: string,
  kind: MaintenanceCostPosting["kind"],
  amount: number,
  name: string,
  over: Partial<MaintenanceCostPosting> = {},
): MaintenanceCostPosting => ({
  id: `p${++made}`,
  source:
    kind === "labour"
      ? "time"
      : kind === "parts"
        ? "stock"
        : kind === "services"
          ? "purchase"
          : "other_cost",
  kind,
  at: `${day}T15:00:00.000Z`,
  amount: amount.toFixed(2),
  no_cost: false,
  name,
  work_order: SEAL,
  assets: [PUMP],
  locations: [],
  cost_centre: null,
  ...over,
});
export const hours = (n: number) => n * 3_600_000;

export const cost = (
  postings: MaintenanceCostPosting[],
  range: [from: string, to: string] = ["2026-12-01", "2026-12-28"],
  over: Partial<MaintenanceCost> = {},
): MaintenanceCost => ({
  site_id: "site",
  as_of: "2026-12-29T02:00:00.000Z",
  definition: "How cost is counted",
  currency: "USD",
  time_zone: "America/Chicago",
  range: { from: range[0], to: range[1], today: "2026-12-28" },
  excludes_labour: false,
  states_missing_rates: true,
  postings,
  ...over,
});

const onFan = { assets: [FAN], work_order: ROTOR };
const onService = { work_order: SERVICE };
const direct = { work_order: null };

export const december = (): MaintenanceCostPosting[] => [
  posting("2026-12-08", "parts", 900, "Seal kit and bearings"),
  posting("2026-12-09", "labour", 1900, "Dana Reyes", { worked_ms: hours(38) }),
  posting("2026-12-10", "other", 260, "Freight", { currency: "EUR" }),
  posting("2026-12-12", "parts", -100, "Bearing"),
  posting("2026-12-04", "services", 1000, "Annual service", onService),
  posting("2026-12-18", "other", 500, "Pump rental, 2 days", direct),
  posting("2026-12-15", "services", 1000, "Rotor balancing", onFan),
  posting("2026-12-15", "parts", 200, "Belts", onFan),
];
export const november = (): MaintenanceCostPosting[] => [
  posting("2026-11-05", "parts", 900, "Seal kit"),
  posting("2026-11-06", "services", 1500, "Annual service", onService),
  posting("2026-11-09", "other", 400, "Hoist rental", direct),
  posting("2026-11-12", "services", 1700, "Fan repair", onFan),
];

export const period = (from: string, to: string) => ({
  from,
  to,
  start: `${from}T06:00:00.000Z`,
  end: `${to}T23:59:00.000Z`,
  ended: true,
});

export function answerOf(
  now: MaintenanceCostPosting[] = december(),
  before: MaintenanceCostPosting[] | null = november(),
  over: Partial<CostPageAnswer> & { cost?: Partial<MaintenanceCost> } = {},
): CostPageAnswer {
  const { cost: shared, ...rest } = over;
  const seen = new Set(
    [...now, ...(before ?? [])].flatMap(({ work_order }) =>
      work_order ? [work_order.id] : [],
    ),
  );
  return {
    dates: {
      current: period("2026-12-01", "2026-12-28"),
      previous: before && period("2026-11-03", "2026-11-30"),
    } as CostPageAnswer["dates"],
    current: cost(now, undefined, shared),
    previous: before && cost(before, ["2026-11-03", "2026-11-30"], shared),
    withheld: null,
    jobs: [
      { id: SEAL.id, code: SEAL.code, title: "Replace mechanical seal" },
      { id: SERVICE.id, code: SERVICE.code, title: "Annual pump service" },
      { id: ROTOR.id, code: ROTOR.code, title: "Balance rotor, replace belts" },
    ].filter(({ id }) => seen.has(id)),
    ...rest,
  };
}

/** The same charges as the server gives someone who may not see labour. */
export function withoutLabour(
  now: MaintenanceCostPosting[] = december(),
): CostPageAnswer {
  const kept = now.filter(({ kind }) => kind !== "labour");
  const answer = answerOf(kept, [], {
    previous: null,
    withheld: "labour",
  });
  const { states_missing_rates: _, ...current } = answer.current;
  return { ...answer, current: { ...current, excludes_labour: true } };
}

/** What an older server gives someone who sees labour but not what has no rate. */
export function olderBlind(
  now: MaintenanceCostPosting[] = december(),
  before: MaintenanceCostPosting[] | null = november(),
): CostPageAnswer {
  const answer = answerOf(now, before);
  return {
    ...answer,
    current: withoutMissingRates(answer.current),
    previous: answer.previous && withoutMissingRates(answer.previous),
  };
}

/** The same charges as the server gives them: the earlier dates stay there. */
export const blind = (
  now: MaintenanceCostPosting[] = december(),
): CostPageAnswer => {
  const answer = olderBlind(now, null);
  return {
    ...answer,
    dates: { ...answer.dates, previous: period("2026-11-03", "2026-11-30") },
    withheld: "rates",
  };
};

/** 8 of the 38 hours have no rate. */
export const unrated = (): MaintenanceCostPosting[] =>
  december().flatMap((row) =>
    row.kind === "labour"
      ? [
          { ...row, amount: "1500.00", worked_ms: hours(30) },
          {
            ...row,
            id: `${row.id}-none`,
            amount: "0.00",
            no_cost: true,
            worked_ms: hours(8),
          },
        ]
      : [row],
  );

export const place = (over: Partial<CostPlace> = {}): CostPlace => ({
  ...openingCostPlace,
  ...over,
});
