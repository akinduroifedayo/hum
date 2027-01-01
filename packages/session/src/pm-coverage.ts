import {
  type CriticalityAnswers,
  type CriticalityLevel,
  criticalityLevel,
} from "./asset-types.ts";
import type { PmAssetState, PmKind } from "./pm-schedule.ts";
import { type PmShownState, pmShownState } from "./pms.ts";
import type { Role } from "./roles.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";

/**
 * Preventive coverage (#1709): which in-service machines have an active PM or
 * route stop now. PM compliance scores the cycles that fell due and is worked
 * out apart (`pm-compliance.ts`), so a perfect score never hides a machine
 * that nothing looks after.
 *
 * Asset states, as the rest of Hum reads them (GLOSSARY "Asset state"):
 * - In service: in the count.
 * - In storage and Out of service: outside it, each in its own list. Their
 *   PMs are paused.
 * - Retired: left out. Its PMs have ended.
 */

/** Why a plan is off. `import` is one waiting to be switched on after an import (#1710). */
export type PmSwitchedOffBecause = "person" | "import" | "type_default";

export interface PmCoverageAsset {
  id: string;
  name: string;
  code: string;
  location: { id: string; name: string; code: string } | null;
}

export interface PmCoverageAssetFacts extends PmCoverageAsset {
  state: PmAssetState;
  criticality: CriticalityAnswers | null;
}

export interface PmCoveragePlanFacts {
  id: string;
  number: string;
  name: string;
  kind: PmKind;
  /** The PM's asset, or the asset of each of the route's stops now. */
  asset_ids: readonly string[];
  switched_off: boolean;
  /** Null while it is on. */
  switched_off_because: PmSwitchedOffBecause | null;
  ended: boolean;
}

export interface PmCoverageException {
  id: string;
  version: number;
  reason: string;
  /** Who last gave the reason, by their name then, and when. */
  by_name: string;
  at: string;
}

export interface PmCoverageExceptionFacts extends PmCoverageException {
  asset_id: string;
}

export interface PmCoverageFacts {
  assets: readonly PmCoverageAssetFacts[];
  plans: readonly PmCoveragePlanFacts[];
  exceptions: readonly PmCoverageExceptionFacts[];
}

export interface PmCoveragePlan {
  id: string;
  number: string;
  name: string;
  kind: PmKind;
  /** For this machine: a route still on reads `paused` on its stored stop. */
  state: PmShownState;
  switched_off_because: PmSwitchedOffBecause | null;
  covers: boolean;
}

export interface PmCoverageRow {
  asset: PmCoverageAsset;
  criticality: CriticalityLevel | null;
  plans: PmCoveragePlan[];
  /** On file until someone withdraws it, also while the machine is covered. */
  exception: PmCoverageException | null;
}

/** `excepted`: nothing covers it, and a person said why. `gap`: nobody has. */
export type PmCover = "covered" | "excepted" | "gap";

export interface PmCoverageMachine extends PmCoverageRow {
  cover: PmCover;
}

export interface PmCoverageCounts {
  /** Every machine in the count: `covered + excepted + gaps`. */
  in_service: number;
  covered: number;
  excepted: number;
  gaps: number;
  /** Outside the count. */
  in_storage: number;
  out_of_service: number;
}

export interface PmCoverage {
  counts: PmCoverageCounts;
  /** The in-service machines, critical first. */
  machines: PmCoverageMachine[];
  in_storage: PmCoverageRow[];
  out_of_service: PmCoverageRow[];
}

/** `GET /api/sites/:siteId/pm-coverage`, and what each change to an exception answers. */
export interface PmCoverageAnswer extends PmCoverage {
  /** Coverage is only known now, never for a past day. */
  as_of: { day: string; at: string; time_zone: string };
  /** The reader may document, change and withdraw an exception here. */
  may_except: boolean;
}

/** Only a Supervisor decides, at the site or for the company. No other role stands in for it. */
export const PM_COVERAGE_EXCEPTION_ROLES: readonly Role[] = [
  // i18n-ignore: a role key, not words
  "Supervisor",
];

/** The role an exception is made in, or null for someone who doesn't hold it. */
export function pmCoverageExceptionRole(roles: readonly Role[]): Role | null {
  return PM_COVERAGE_EXCEPTION_ROLES.find((r) => roles.includes(r)) ?? null;
}

export type PmCoverageError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem }
  /** The id names another exception, or this one with something else in it. */
  | { error: "id_taken" }
  | { error: "asset_not_in_service" }
  | { error: "asset_covered" }
  /** Someone else's exception or change came first. */
  | { error: "pm_exception_changed"; by_name: string; at: string };

/** Critical first; null is a machine nobody has scored. */
export const PM_COVERAGE_LEVELS: readonly (CriticalityLevel | null)[] = [
  "A",
  "B",
  "C",
  "D",
  null,
];
const COVERS: readonly PmCover[] = ["gap", "excepted", "covered"];
const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Names in natural order, then codes and ids, so equal names keep their places. */
const byName = (a: PmCoverageRow, b: PmCoverageRow) =>
  natural.compare(a.asset.name, b.asset.name) ||
  natural.compare(a.asset.code, b.asset.code) ||
  (a.asset.id < b.asset.id ? -1 : 1);
const byLevel = (a: PmCoverageRow, b: PmCoverageRow) =>
  PM_COVERAGE_LEVELS.indexOf(a.criticality) -
  PM_COVERAGE_LEVELS.indexOf(b.criticality);

export function pmCoverage(facts: PmCoverageFacts): PmCoverage {
  const plansOf = new Map<string, PmCoveragePlanFacts[]>();
  for (const plan of facts.plans)
    for (const id of new Set(plan.asset_ids))
      plansOf.set(id, [...(plansOf.get(id) ?? []), plan]);
  const exceptions = new Map(facts.exceptions.map((e) => [e.asset_id, e]));

  const rowOf = (asset: PmCoverageAssetFacts): PmCoverageRow => {
    const found = exceptions.get(asset.id);
    return {
      asset: {
        id: asset.id,
        name: asset.name,
        code: asset.code,
        location: asset.location,
      },
      criticality: criticalityLevel(asset.criticality),
      plans: (plansOf.get(asset.id) ?? [])
        .map((plan): PmCoveragePlan => {
          const state = pmShownState(
            plan.switched_off,
            asset.state,
            plan.ended,
          );
          return {
            id: plan.id,
            number: plan.number,
            name: plan.name,
            kind: plan.kind,
            state,
            switched_off_because: plan.switched_off_because,
            covers: state === "on",
          };
        })
        .sort(
          (a, b) =>
            Number(b.covers) - Number(a.covers) ||
            natural.compare(a.number, b.number) ||
            (a.id < b.id ? -1 : 1),
        ),
      exception: found
        ? {
            id: found.id,
            version: found.version,
            reason: found.reason,
            by_name: found.by_name,
            at: found.at,
          }
        : null,
    };
  };
  const inState = (state: PmAssetState) =>
    facts.assets
      .filter((a) => a.state === state)
      .map(rowOf)
      .sort((a, b) => byLevel(a, b) || byName(a, b));

  const machines = inState("in_service")
    .map(
      (row): PmCoverageMachine => ({
        ...row,
        cover: row.plans.some((p) => p.covers)
          ? "covered"
          : row.exception
            ? "excepted"
            : "gap",
      }),
    )
    .sort(
      (a, b) =>
        byLevel(a, b) ||
        COVERS.indexOf(a.cover) - COVERS.indexOf(b.cover) ||
        byName(a, b),
    );
  const in_storage = inState("in_storage");
  const out_of_service = inState("out_of_service");
  const count = (cover: PmCover) =>
    machines.filter((m) => m.cover === cover).length;
  return {
    counts: {
      in_service: machines.length,
      covered: count("covered"),
      excepted: count("excepted"),
      gaps: count("gap"),
      in_storage: in_storage.length,
      out_of_service: out_of_service.length,
    },
    machines,
    in_storage,
    out_of_service,
  };
}
