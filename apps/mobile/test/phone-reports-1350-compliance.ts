import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { ComplianceError } from "../src/pm-compliance/api.ts";
import { complianceCache } from "../src/pm-compliance/cache.ts";
import type { CoverageError } from "../src/pm-compliance/coverage-api.ts";
import { coverageStore } from "../src/pm-compliance/coverage-store.ts";
import { complianceStore } from "../src/pm-compliance/store.ts";
import type { Look } from "./draw-part.ts";
import {
  goOffline,
  NOW,
  never,
  ok,
  pmCycle,
  type Show,
  type Step,
  says,
  siteOf,
  type,
  uuid,
  walk,
  ZONE,
} from "./phone-reports-1350-samples.ts";

// PM compliance at the invented site of `phone-reports-1350-samples.ts`, as
// its server answers it. Today is Tue 22 Dec 2026.

const TODAY = "2026-12-22";
const down = { kind: "unreachable" as const };
const gone = {
  kind: "refused" as const,
  error: { error: "not_found" },
};
const day = (n: number) => session.pmIsoDay(session.pmDay(TODAY) + n);

const outcomes: readonly session.PmCycleOutcome[] = [
  "on_time",
  "late",
  "on_time",
  "on_time",
  "overdue",
  "on_time",
  "early",
  "skipped",
  "on_time",
  "paused",
  "on_time",
  "switched_off",
];
/** One cycle every other day, back from today; the newest first. */
export const cycles: session.PmComplianceCycle[] = outcomes.map(
  (outcome, n) => {
    const on = day(-2 * n);
    const act = outcome === "skipped" || outcome === "switched_off";
    return pmCycle(n + 1, {
      outcome,
      cycle: n + 1,
      due_on: on,
      on,
      done_on: ["on_time", "early", "late"].includes(outcome) ? on : null,
      still_open: outcome === "overdue",
      ...(outcome === "late"
        ? { window_closed_on: day(-2 * n - 3), days_after_window: 3 }
        : {}),
      ...(act
        ? {
            reason: "The line was down for the week.",
            by: { id: uuid(31), name: "Site planner" },
            at: "2026-12-08T15:00:00.000Z",
          }
        : {}),
      work_order:
        n < 2 ? { id: uuid(100 + n), number: `WO-${2601 + n}` } : null,
      crew: n % 4 === 3 ? null : { id: uuid(21), name: "Packaging crew" },
    } as Partial<session.PmComplianceCycle>);
  },
);
const earlier = cycles.map((cycle, n) => ({
  ...cycle,
  on: day(-31 - 2 * n),
  outcome: outcomes[(n + 1) % outcomes.length] as session.PmCycleOutcome,
}));

const groupsOf = <T>(
  all: session.PmComplianceCycle[],
  of: (cycle: session.PmComplianceCycle) => T,
) => {
  const groups = new Map<string, { one: T; rows: typeof all }>();
  for (const cycle of all) {
    const key = JSON.stringify(of(cycle));
    const group = groups.get(key) ?? { one: of(cycle), rows: [] };
    group.rows.push(cycle);
    groups.set(key, group);
  }
  return [...groups.values()];
};

const line = { id: uuid(1), name: "Line 3", code: "LOC-0001" };
const pmPlan = (
  over: Partial<session.PmCoveragePlan> = {},
): session.PmCoveragePlan => ({
  id: "pm-90",
  number: "PM-0190",
  name: "Grease the chain",
  kind: "asset",
  state: "on",
  switched_off_because: null,
  covers: false,
  ...over,
});
const row = (
  n: number,
  name: string,
  criticality: session.CriticalityLevel | null,
  plans: session.PmCoveragePlan[],
  over: Partial<session.PmCoverageMachine> = {},
): session.PmCoverageMachine => ({
  asset: { id: uuid(n), name, code: `M-${n}`, location: line },
  criticality,
  plans,
  exception: null,
  cover: "gap",
  ...over,
});
/** The site's machines now: one for each reason a machine has no active PM. */
export const machines: session.PmCoverageMachine[] = [
  row(71, "Palletizer PZ-2", "A", []),
  row(72, "Pump Skid PS-1", "A", [
    pmPlan({ state: "switched_off", switched_off_because: "import" }),
  ]),
  row(73, "Labeller LB-4", "B", [
    pmPlan({ state: "switched_off", switched_off_because: "person" }),
  ]),
  row(74, "Cooling Tower CT-1", "D", [pmPlan({ state: "ended" })]),
  row(75, "Case Erector CE-2", null, [pmPlan({ state: "paused" })]),
  row(76, "Backup Fan BF-9", "C", [], {
    cover: "excepted",
    exception: {
      id: uuid(81),
      version: 2,
      reason: "A spare, run to failure.",
      by_name: "Site supervisor",
      at: "2026-12-15T15:00:00.000Z",
    },
  }),
  row(77, "Mixer MX-3", "A", [pmPlan({ covers: true })], { cover: "covered" }),
];
export const coverageOf = (
  machines: session.PmCoverageMachine[],
  over: Partial<session.PmCoverageAnswer> = {},
): session.PmCoverageAnswer => {
  const many = (cover: session.PmCover) =>
    machines.filter((machine) => machine.cover === cover).length;
  return {
    as_of: { day: TODAY, at: "2026-12-22T15:02:00.000Z", time_zone: ZONE },
    may_except: true,
    counts: {
      in_service: machines.length,
      covered: many("covered"),
      excepted: many("excepted"),
      gaps: many("gap"),
      in_storage: 1,
      out_of_service: 0,
    },
    machines,
    in_storage: [
      {
        asset: {
          id: uuid(78),
          name: "Old Wrapper OW-1",
          code: "M-78",
          location: line,
        },
        criticality: null,
        plans: [],
        exception: null,
      },
    ],
    out_of_service: [],
    ...over,
  };
};

export interface PmSite {
  cycles: session.PmComplianceCycle[];
  target: number | null;
  /** The period before, or the answer an older server gives without one. */
  earlier: session.PmComplianceCycle[] | null;
  off: boolean;
  machines: number;
  summary: null | "never" | "down" | "gone";
  behind: null | "never" | "down" | "gone";
  recovery: null | "never" | "down" | "gone" | "none";
  coverage: null | "never" | "down" | "gone";
  cover: session.PmCoverageAnswer;
  /** What the server says to an exception; it says the view unless told. */
  except: (
    request: session.PmExceptionRequest,
  ) => Answer<session.PmCoverageAnswer, CoverageError>;
}
const site: PmSite = {
  cycles,
  target: 90,
  earlier,
  off: true,
  machines: 2,
  summary: null,
  behind: null,
  recovery: null,
  coverage: null,
  cover: coverageOf(machines),
  except: () => ok(coverageOf(machines)),
};
const definition = (target: number | null) => ({
  metric: "Cycles done inside their window, out of the cycles that were due.",
  target: target === null ? null : `The site’s target is ${target}%.`,
  route: "A route counts once for each machine on it.",
});
const rangeOf = (range: session.PmComplianceRange) =>
  range.kind === "dates"
    ? { from: range.from, to: range.to, today: TODAY }
    : { from: day(1 - range.days), to: TODAY, today: TODAY };
const inside = (
  { from, to }: { from: string; to: string },
  all: session.PmComplianceCycle[],
) => all.filter(({ on }) => on >= from && on <= to);

export function answerOf(
  site: PmSite,
  range: session.PmComplianceRange,
  query: string,
): session.PmComplianceAnswer {
  const days = rangeOf(range);
  const only = new URLSearchParams(query);
  const kept = inside(days, site.cycles).filter(
    ({ asset, crew, pm }) =>
      (!only.has("asset") || only.get("asset") === asset.id) &&
      (!only.has("location") || only.get("location") === asset.location?.id) &&
      (!only.has("crew") || only.get("crew") === (crew?.id ?? "none")) &&
      (!only.has("pm") || only.get("pm") === pm.id),
  );
  const part = ["asset", "location", "crew", "pm"].some((key) => only.has(key));
  const target = part ? null : site.target;
  const buckets = (all: session.PmComplianceCycle[], back: number) =>
    session.pmComplianceBuckets(
      {
        from: session.pmDay(days.from) - back,
        to: session.pmDay(days.to) - back,
      },
      { start: session.pmDay(days.from) - back, width: 3 },
      all,
    );
  const span = session.pmDay(days.to) - session.pmDay(days.from) + 1;
  const past = session.pmComplianceTotals(site.earlier ?? []);
  const total = session.pmComplianceTotals;
  const machines = [
    ...groupsOf(kept, ({ asset }) => asset),
    ...Array.from({ length: Math.max(0, site.machines - 2) }, (_, n) => ({
      one: {
        id: uuid(500 + n),
        name: `Conveyor ${n + 1}`,
        code: `CV-${String(n + 1).padStart(2, "0")}`,
      } as session.PmComplianceCycle["asset"],
      rows: kept.slice(0, 1),
    })),
  ];
  return {
    ...(part ? { scope: "subset" as const } : {}),
    range: days,
    definition: definition(target),
    site: siteOf(kept, target),
    periods: session.pmCompliancePeriods(days, kept),
    ...(site.earlier && !part
      ? {
          comparison: {
            previous: {
              from: session.pmIsoDay(session.pmDay(days.from) - span),
              to: session.pmIsoDay(session.pmDay(days.from) - 1),
              due: past.due,
              on_time: past.counts.on_time,
              left_out: past.left_out,
            },
            recorded_from: "2026-06-01",
            trend: {
              current: buckets(kept, 0),
              previous: buckets(site.earlier, span),
            },
          },
        }
      : {}),
    crews: groupsOf(kept, ({ crew }) => crew).map(({ one, rows }) => ({
      ...total(rows),
      crew: one,
    })),
    assets: machines.map(({ one, rows }) => ({ ...total(rows), asset: one })),
    locations: groupsOf(kept, ({ asset }) => asset.location ?? null).map(
      ({ one, rows }) => ({ ...total(rows), location: one }),
    ),
    plans: groupsOf(kept, ({ pm }) => pm).map(({ one, rows }) => ({
      ...total(rows),
      plan: one,
    })),
    switched_off: site.off
      ? {
          pms: 1,
          cycles: 1,
          list: [
            {
              pm: {
                id: "pm-off",
                number: "PM-0140",
                name: "Check the old wrapper",
                kind: "asset",
                mode: "fixed",
              },
              asset: { id: uuid(11), name: "Case Sealer CS-3", code: "CS-3" },
              cycles: 1,
              periods: [
                {
                  at: "2026-12-01T15:00:00.000Z",
                  by: { id: uuid(31), name: "Site planner" },
                  reason: "The wrapper is being replaced.",
                  until: null,
                },
              ],
            },
          ] as never,
        }
      : { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: machines.length,
  };
}

const recovery: session.PmRecoveryAnswer = {
  today: TODAY,
  rows: [
    {
      pm: { id: "pm-5", number: "PM-0125", name: "Clean the belts" },
      work_order: { id: uuid(100), number: "WO-2601" },
      window: {
        kind: "time",
        due_on: day(-8),
        from: day(-9),
        through: day(-7),
      },
      status: "late",
      missing_reading: false,
    },
    {
      pm: { id: "pm-6", number: "PM-0126", name: "Change the oil" },
      work_order: { id: uuid(101), number: "WO-2602" },
      window: {
        kind: "meter",
        due: 1500,
        from: 1450,
        through: 1550,
        reading: null,
        unit: "hr",
      },
      status: null,
      missing_reading: true,
    },
  ],
};

/** The page’s own store, so a step can change what the server answers. */
export function complianceProps(over: Partial<PmSite> = {}) {
  const net: PmSite = { ...site, ...over };
  const reply = async <T>(
    how: string | null,
    value: () => T,
  ): Promise<Answer<T, ComplianceError>> =>
    how === "never"
      ? never()
      : how === "down"
        ? down
        : how === "gone"
          ? gone
          : ok(value());
  const saved = new Map<string, string>();
  const store = complianceStore({
    api: {
      summary: (range, filters) =>
        reply(net.summary, () =>
          answerOf(
            net,
            range as never,
            session.pmComplianceSummaryQuery(range as never, filters),
          ),
        ),
      cycles: (range, scope, filters) =>
        reply(net.behind, () => {
          const query = new URLSearchParams(
            session.pmComplianceFiltersQuery(
              filters ?? {
                crew: null,
                asset: null,
                location: null,
                plan: null,
              },
            ),
          );
          const { group, period } = scope;
          if (group.kind === "crew")
            query.set("crew", group.crew?.id ?? "none");
          if (group.kind === "asset") query.set("asset", group.asset.id);
          if (group.kind === "location")
            query.set("location", group.location?.id ?? "none");
          if (group.kind === "plan") query.set("pm", group.plan.id);
          const days = period ?? rangeOf(range as never);
          return {
            range: { ...days, today: TODAY },
            definition: definition(net.target),
            cycles: inside(days, net.cycles).filter(
              ({ asset, crew, pm }) =>
                (!query.has("asset") || query.get("asset") === asset.id) &&
                (!query.has("location") ||
                  query.get("location") === asset.location?.id) &&
                (!query.has("crew") ||
                  query.get("crew") === (crew?.id ?? "none")) &&
                (!query.has("pm") || query.get("pm") === pm.id),
            ),
          } as session.PmComplianceCyclesAnswer;
        }),
      recovery: () =>
        reply(net.recovery, () =>
          net.recovery === "none" ? { today: TODAY, rows: [] } : recovery,
        ),
    },
    cache: complianceCache(
      {
        get: (key) => saved.get(key) ?? null,
        set: (key, value) => void saved.set(key, value),
        clear: () => saved.clear(),
      },
      { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
    ),
    now: () => NOW,
    onLost: () => {},
  });
  return {
    net,
    store,
    coverage: coverageStore({
      api: {
        read: async () =>
          net.coverage === "never"
            ? never()
            : net.coverage === "down"
              ? down
              : net.coverage === "gone"
                ? { kind: "refused", error: { error: "role_refused" } }
                : ok(net.cover),
        write: async (request) => net.except(request),
      },
      onLost: () => {},
    }),
    machines: { holds: () => true, open: () => {} },
    siteName: "Dallas Plant 02",
    timeZone: ZONE,
    online: true,
    covered: false,
    backLabel: "Reports",
    onClose: () => {},
    onOpenPm: () => {},
    orderLinks: { visible: new Set([uuid(100)]), open: () => {} },
    views: { api: { save: never }, onSaved: () => {}, onLost: () => {} },
  };
}

/** What the server answers from now on; a filter or a period asks again. */
const net =
  (change: Partial<PmSite>): Step =>
  ({ props }) =>
    void Object.assign(props.net as PmSite, change);

const before = {
  status: "planned",
  lead_id: null,
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
} as const;
const crews = [
  {
    id: uuid(21),
    site_id: "s1",
    name: "Packaging crew",
    shift_id: null,
    member_ids: [],
    archived_at: null,
    version: 1,
  },
];
/** What a Planner gets with the page: the work can be planned from here. */
export const planning = {
  api: {
    review: async () =>
      ok({
        rows: [
          {
            work_order: {
              id: uuid(100),
              number: "WO-2601",
              title: "Clean the belts",
              version: 3,
            },
            before,
            after: { ...before, crew_id: uuid(21) },
            problem: null,
            after_window: true,
            outside_baseline: false,
            needs_reason: false,
            unmet: [],
          },
        ],
        loads: [],
      }),
    confirm: async () => ok({ saved: 1 }),
  },
  schedule: { shifts: [], crews, people: [] },
  onSaved: () => {},
  onRefused: () => {},
};

const compliance =
  (
    over: Partial<PmSite> = {},
    props: Record<string, unknown> = {},
    ...steps: Step[]
  ): Show =>
  async (look?: Look) =>
    says(
      await walk(
        "pm-compliance/PmComplianceScreens.tsx",
        "PmComplianceReport",
        { ...complianceProps(over), ...props },
        steps,
        look,
      ),
    );

const slot: session.RecoveryPlanJob = {
  work_order_id: uuid(100),
  code: "WO-2601",
  title: "Clean the belts",
  status: "at_risk",
  criticality: "A",
  closes_on: null,
  outcome: {
    kind: "slot",
    day: "2026-12-23",
    shift_id: "s1",
    crew_id: null,
    shift_name: "Day shift",
    crew_name: null,
  },
};
const held: session.RecoveryPlanJob = {
  ...slot,
  work_order_id: uuid(101),
  code: "WO-2602",
  title: "Change the oil",
  status: "late",
  outcome: { kind: "held", reason: { kind: "late" } },
};
/** The plan Hum suggests under the work that needs attention. */
const plan =
  (
    answer: () => Promise<unknown> = async () => ok(suggested([slot, held])),
    props: Record<string, unknown> = {},
  ): Show =>
  async (look?: Look) =>
    says(
      await walk(
        "pm-compliance/RecoveryPlanSection.tsx",
        "RecoveryPlanSection",
        {
          api: { recoveryPlan: answer },
          changes: 0,
          online: true,
          covered: false,
          timeZone: ZONE,
          onReview: () => {},
          onOpenPlanner: () => {},
          ...props,
        },
        [],
        look,
      ),
    );
const suggested = (jobs: session.RecoveryPlanJob[], can_apply = true) => ({
  week_start: "2026-12-21",
  today: TODAY,
  can_apply,
  locked_weeks: [],
  jobs,
});

const RANGE = "Range: Last 30 days";
const RECOVERY = ["More", "PM work needing attention"];
const CYCLES = "Cycles in range";
const DUE = [CYCLES, "Due cycles, 10"];
const noGaps = coverageOf(
  machines.map((machine) => ({ ...machine, cover: "covered" as const })),
);
export const complianceShows: Record<string, Show> = {
  "PM compliance": compliance(),
  "PM compliance, no target": compliance({ target: null }),
  "PM compliance, target met": compliance({ target: 50 }),
  "PM compliance, nothing due": compliance({ cycles: [], off: false }),
  "PM compliance, all on time": compliance({ cycles: cycles.slice(2, 4) }),
  "PM compliance, every machine covered": compliance({ cover: noGaps }),
  "PM compliance, someone who can’t decide": compliance({
    cover: coverageOf(machines, { may_except: false }),
  }),
  "PM compliance, machines with an exception": compliance(
    {},
    {},
    "Machines now",
    "Exceptions",
  ),
  "PM compliance, every cycle": compliance({}, {}, "Due work, Missed", "All"),
  "PM compliance, by week": compliance({}, {}, "By week"),
  "PM compliance, one machine’s cycles": compliance(
    {},
    {},
    "By week",
    "Case Sealer CS-3",
  ),
  "PM compliance, a search": compliance(
    {},
    {},
    type("Search machines", "palletizer"),
  ),
  "PM compliance, showing those behind a number": compliance(
    {},
    {},
    type("Search machines", "palletizer"),
    "Show the 5",
  ),
  "PM compliance, its range": compliance({}, {}, RANGE),
  "PM compliance, its own dates": compliance({}, {}, RANGE, "Choose dates"),
  "PM compliance, its scope": compliance({}, {}, "Scope"),
  "PM compliance, a place to keep": compliance({}, {}, "Scope", "Locations"),
  "PM compliance, one location": compliance(
    {},
    {},
    "Scope",
    "Locations",
    "Line 4",
  ),
  "PM compliance, its crew and PM": compliance({}, {}, "Crew and PM"),
  "PM compliance, one crew": compliance(
    {},
    {},
    "Crew and PM",
    "Crew, All",
    "Packaging crew",
  ),
  "PM compliance, what else it does": compliance({}, {}, "More"),
  "PM compliance, saving a view": compliance({}, {}, "More", "Save this view"),
  "PM compliance, an exception": compliance(
    {},
    {},
    "Document exception for Palletizer PZ-2",
  ),
  "PM compliance, withdrawing an exception": compliance(
    {},
    {},
    "Machines now",
    "Exceptions",
    "Withdraw the exception for Backup Fan BF-9",
  ),
  "PM compliance, loading": compliance({
    summary: "never",
    behind: "never",
    coverage: "never",
  }),
  "PM compliance, not loaded": compliance({
    summary: "down",
    behind: "down",
    coverage: "down",
  }),
  "PM compliance, a range that didn’t load": compliance(
    {},
    {},
    net({ summary: "down" }),
    RANGE,
    "Last 7 days",
  ),
  "PM compliance, no access": compliance({ summary: "gone" }),
  "PM compliance, no signal": compliance({}, {}, goOffline),
  "PM compliance, one crew, no signal": compliance(
    {},
    {},
    "Crew and PM",
    "Crew, All",
    "Packaging crew",
    goOffline,
  ),
  "PM compliance, no signal, nothing saved": compliance({}, { online: false }),
  "PM compliance, how it’s counted": compliance({}, {}, "How this is counted"),
  "PM compliance, cycles in range": compliance({}, {}, CYCLES),
  "PM compliance, cycles in range, nothing due": compliance(
    { cycles: [], off: false },
    {},
    CYCLES,
  ),
  "PM compliance, four periods": compliance(
    { cycles: cycles.slice(0, 4), earlier: null },
    {},
    CYCLES,
  ),
  "PM compliance, trend first": compliance({}, {}, CYCLES, "Timeline"),
  "PM compliance, by crew": compliance({}, {}, "By crew"),
  "PM compliance, a crew": compliance({}, {}, "By crew", "Packaging crew"),
  "PM compliance, by asset": compliance({}, {}, "By asset"),
  "PM compliance, many machines": compliance({ machines: 12 }, {}, "By asset"),
  "PM compliance, PMs switched off": compliance({}, {}, "PMs switched off"),
  "PM compliance, no PM switched off": compliance(
    { off: false },
    {},
    "PMs switched off",
  ),
  "PM compliance, the PMs behind it": compliance({}, {}, ...DUE),
  "PM compliance, the PMs behind it, reader": compliance(
    {},
    { onOpenPm: null, orderLinks: null },
    ...DUE,
  ),
  "PM compliance, the PMs behind it, none late": compliance(
    {},
    {},
    CYCLES,
    "Overdue",
  ),
  "PM compliance, the PMs behind it, loading": compliance(
    {},
    {},
    CYCLES,
    net({ behind: "never" }),
    "Late, 10%",
  ),
  "PM compliance, the PMs behind it, not loaded": compliance(
    {},
    {},
    CYCLES,
    net({ behind: "down" }),
    "Late, 10%",
  ),
  "PM compliance, the PMs behind it, no access": compliance(
    {},
    {},
    CYCLES,
    net({ behind: "gone" }),
    "Due cycles, 10",
  ),
  "PM compliance, the PMs behind it, no signal": compliance(
    {},
    {},
    ...DUE,
    goOffline,
  ),
  "PM recovery": compliance({}, {}, ...RECOVERY),
  "PM recovery, planner": compliance({}, { planning }, ...RECOVERY),
  "PM recovery, planner, all chosen": compliance(
    {},
    { planning },
    ...RECOVERY,
    "Select all",
  ),
  "PM recovery, changing the work": compliance(
    {},
    { planning },
    ...RECOVERY,
    "Select all",
    "Change",
  ),
  "PM recovery, the change reviewed": compliance(
    {},
    { planning },
    ...RECOVERY,
    "Select all",
    "Change",
    "Crew",
    "Packaging crew",
    "Review changes",
  ),
  "PM recovery, none": compliance({ recovery: "none" }, {}, ...RECOVERY),
  "PM recovery, loading": compliance({ recovery: "never" }, {}, ...RECOVERY),
  "PM recovery, not loaded": compliance({ recovery: "down" }, {}, ...RECOVERY),
  "PM recovery, no access": compliance({ recovery: "gone" }, {}, ...RECOVERY),
  "PM recovery, no signal": compliance({}, {}, ...RECOVERY, goOffline),
  "Suggested plan": plan(),
  "Suggested plan, reader": plan(async () => ok(suggested([slot], false))),
  "Suggested plan, nothing to plan": plan(async () => ok(suggested([]))),
  "Suggested plan, loading": plan(never),
  "Suggested plan, not loaded": plan(async () => down),
  "Suggested plan, no signal": plan(never, { online: false }),
};
