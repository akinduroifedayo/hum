import type { CriticalityLevel } from "./asset-types.ts";
import {
  PM_COVERAGE_LEVELS,
  type PmCover,
  type PmCoverageAnswer,
  type PmCoverageAsset,
  type PmCoverageException,
  type PmCoverageMachine,
  type PmCoveragePlan,
  type PmCoverageRow,
  type PmSwitchedOffBecause,
} from "./pm-coverage.ts";
import { pmMachineMatches } from "./pm-due-work.ts";
import type { PmKind } from "./pm-schedule.ts";
import type { PmShownState } from "./pms.ts";

/**
 * Which machines have no active PM, as the PM compliance page shows it
 * (#1709). It is only ever about now: no date, crew or PM narrows it.
 */

type Json = Record<string, unknown>;
type Read<T> = (value: unknown, what: string) => T;

function bad(what: string): never {
  throw new Error(`pm coverage: ${what}`);
}
const obj: Read<Json> = (value, what) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : bad(what);
const list =
  <T>(read: Read<T>): Read<T[]> =>
  (value, what) =>
    Array.isArray(value) ? value.map((v) => read(v, what)) : bad(what);
const str: Read<string> = (value, what) =>
  typeof value === "string" ? value : bad(what);
const num: Read<number> = (value, what) =>
  typeof value === "number" && Number.isFinite(value) ? value : bad(what);
const bool: Read<boolean> = (value, what) =>
  typeof value === "boolean" ? value : bad(what);
const orNull =
  <T>(read: Read<T>): Read<T | null> =>
  (value, what) =>
    value === null ? null : read(value, what);
const oneOf =
  <T extends string>(values: readonly T[]): Read<T> =>
  (value, what) =>
    values.find((v) => v === value) ?? bad(what);

const named = (value: unknown, what: string) => {
  const o = obj(value, what);
  return {
    id: str(o.id, what),
    name: str(o.name, what),
    code: str(o.code, what),
  };
};
const asset: Read<PmCoverageAsset> = (value, what) => ({
  ...named(value, what),
  location: orNull(named)(obj(value, what).location, `${what}.location`),
});
const level = orNull(oneOf<CriticalityLevel>(["A", "B", "C", "D"]));
const kind = oneOf<PmKind>(["asset", "route"]);
const state = oneOf<PmShownState>(["on", "paused", "switched_off", "ended"]);
const because = orNull(
  oneOf<PmSwitchedOffBecause>(["person", "import", "type_default"]),
);
const cover = oneOf<PmCover>(["covered", "excepted", "gap"]);

const plan: Read<PmCoveragePlan> = (value, what) => {
  const p = obj(value, what);
  return {
    id: str(p.id, `${what}.id`),
    number: str(p.number, `${what}.number`),
    name: str(p.name, `${what}.name`),
    kind: kind(p.kind, `${what}.kind`),
    state: state(p.state, `${what}.state`),
    switched_off_because: because(
      p.switched_off_because,
      `${what}.switched_off_because`,
    ),
    covers: bool(p.covers, `${what}.covers`),
  };
};
const exception: Read<PmCoverageException> = (value, what) => {
  const e = obj(value, what);
  return {
    id: str(e.id, `${what}.id`),
    version: num(e.version, `${what}.version`),
    reason: str(e.reason, `${what}.reason`),
    by_name: str(e.by_name, `${what}.by_name`),
    at: str(e.at, `${what}.at`),
  };
};
const row: Read<PmCoverageRow> = (value, what) => {
  const r = obj(value, what);
  return {
    asset: asset(r.asset, `${what}.asset`),
    criticality: level(r.criticality, `${what}.criticality`),
    plans: list(plan)(r.plans, `${what}.plans`),
    exception: orNull(exception)(r.exception, `${what}.exception`),
  };
};
const machine: Read<PmCoverageMachine> = (value, what) => ({
  ...row(value, what),
  cover: cover(obj(value, what).cover, `${what}.cover`),
});

/** `GET /pm-coverage` and each change to an exception, checked where it arrives. */
export function parsePmCoverageAnswer(body: unknown): PmCoverageAnswer {
  const b = obj(body, "answer");
  const at = obj(b.as_of, "as_of");
  const counts = obj(b.counts, "counts");
  const count = (name: string) => num(counts[name], `counts.${name}`);
  return {
    as_of: {
      day: str(at.day, "as_of.day"),
      at: str(at.at, "as_of.at"),
      time_zone: str(at.time_zone, "as_of.time_zone"),
    },
    may_except: bool(b.may_except, "may_except"),
    counts: {
      in_service: count("in_service"),
      covered: count("covered"),
      excepted: count("excepted"),
      gaps: count("gaps"),
      in_storage: count("in_storage"),
      out_of_service: count("out_of_service"),
    },
    machines: list(machine)(b.machines, "machines"),
    in_storage: list(row)(b.in_storage, "in_storage"),
    out_of_service: list(row)(b.out_of_service, "out_of_service"),
  };
}

/** The page's Assets and Locations. `none` is a machine with no location. */
export interface PmCoverageScope {
  asset: string | null;
  location: string | null;
}

const inScope =
  (scope: PmCoverageScope) =>
  ({ asset }: PmCoverageRow): boolean =>
    (scope.asset === null || asset.id === scope.asset) &&
    (scope.location === null ||
      (asset.location?.id ?? "none") === scope.location);

/** Coverage for part of the site. Every count is the length of its list. */
export function pmCoverageIn(
  answer: PmCoverageAnswer,
  scope: PmCoverageScope,
): PmCoverageAnswer {
  const keep = inScope(scope);
  const machines = answer.machines.filter(keep);
  const in_storage = answer.in_storage.filter(keep);
  const out_of_service = answer.out_of_service.filter(keep);
  const count = (cover: PmCover) =>
    machines.filter((m) => m.cover === cover).length;
  return {
    ...answer,
    machines,
    in_storage,
    out_of_service,
    counts: {
      in_service: machines.length,
      covered: count("covered"),
      excepted: count("excepted"),
      gaps: count("gap"),
      in_storage: in_storage.length,
      out_of_service: out_of_service.length,
    },
  };
}

export interface PmCoverageBar {
  level: CriticalityLevel | null;
  gaps: number;
  /** Of the longest bar, from 0 to 1. */
  share: number;
}

/**
 * Machines with no active PM by criticality. A, B, C and Not scored always
 * have a row; D has one when the plant, `site`, has a machine at D.
 */
export function pmCoverageBars(
  shown: PmCoverageAnswer,
  site: PmCoverageAnswer = shown,
): PmCoverageBar[] {
  const gaps = shown.machines.filter((m) => m.cover === "gap");
  const bars = PM_COVERAGE_LEVELS.filter(
    (level) =>
      level !== "D" || site.machines.some((m) => m.criticality === "D"),
  ).map((level) => ({
    level,
    gaps: gaps.filter((m) => m.criticality === level).length,
  }));
  const most = Math.max(1, ...bars.map((bar) => bar.gaps));
  return bars.map((bar) => ({ ...bar, share: bar.gaps / most }));
}

export const PM_COVERAGE_TABS = ["gap", "excepted", "covered", "all"] as const;
export type PmCoverageTab = (typeof PM_COVERAGE_TABS)[number];

export const pmCoverageTabCounts = ({
  counts,
}: Pick<PmCoverageAnswer, "counts">): Record<PmCoverageTab, number> => ({
  gap: counts.gaps,
  excepted: counts.excepted,
  covered: counts.covered,
  all: counts.in_service,
});

/** The rows of one tab, critical first as Hum sends them. */
export function pmCoverageRows(
  shown: Pick<PmCoverageAnswer, "machines">,
  { tab, query }: { tab: PmCoverageTab; query: string },
): PmCoverageMachine[] {
  return shown.machines.filter(
    (m) =>
      (tab === "all" || m.cover === tab) && pmMachineMatches(m.asset, query),
  );
}

/** The same rows under their criticality, leaving out a level with none. */
export function pmCoverageGroups(
  rows: readonly PmCoverageMachine[],
): { level: CriticalityLevel | null; rows: PmCoverageMachine[] }[] {
  return PM_COVERAGE_LEVELS.map((level) => ({
    level,
    rows: rows.filter((m) => m.criticality === level),
  })).filter((group) => group.rows.length > 0);
}

/** Why nothing looks after a machine now, nearest to running first. */
export const PM_GAP_REASONS = [
  "paused",
  "import",
  "switched_off",
  "type_default",
  "ended",
  "none",
] as const;
export type PmGapReason = (typeof PM_GAP_REASONS)[number];

function planReason(plan: PmCoveragePlan): PmGapReason {
  if (plan.state === "paused") return "paused";
  if (plan.state === "ended") return "ended";
  return plan.switched_off_because === "import" ||
    plan.switched_off_because === "type_default"
    ? plan.switched_off_because
    : "switched_off";
}

/** The plan that speaks for the machine, and how many more it has. */
export function pmGapReason({ plans }: Pick<PmCoverageRow, "plans">): {
  reason: PmGapReason;
  plan: PmCoveragePlan | null;
  others: number;
} {
  const idle = plans
    .filter((p) => !p.covers)
    .map((p) => ({ plan: p, reason: planReason(p) }))
    .sort(
      (a, b) =>
        PM_GAP_REASONS.indexOf(a.reason) - PM_GAP_REASONS.indexOf(b.reason),
    );
  const [first] = idle;
  return first
    ? { ...first, others: idle.length - 1 }
    : { reason: "none", plan: null, others: 0 };
}

export interface PmScopeChoice {
  id: string;
  name: string;
  code: string | null;
}

/**
 * Every machine and location coverage knows, so a machine no PM looks after can
 * be chosen too. `due` is what the due work already offers.
 */
export function pmScopeChoices(
  answer: PmCoverageAnswer | null,
  due: {
    asset: readonly { id: string; name: string; code?: string | null }[];
    location: readonly { id: string; name: string; code?: string | null }[];
  },
  noLocation: string,
): { asset: PmScopeChoice[]; location: PmScopeChoice[] } {
  const rows = answer
    ? [...answer.machines, ...answer.in_storage, ...answer.out_of_service]
    : [];
  const merged = (
    found: readonly { id: string; name: string; code?: string | null }[],
  ) => {
    const byId = new Map<string, PmScopeChoice>();
    for (const { id, name, code } of found)
      if (!byId.has(id)) byId.set(id, { id, name, code: code ?? null });
    return [...byId.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
  };
  return {
    asset: merged([...rows.map((r) => r.asset), ...due.asset]),
    location: merged([
      ...rows.map(
        (r) => r.asset.location ?? { id: "none", name: noLocation, code: null },
      ),
      ...due.location,
    ]),
  };
}
