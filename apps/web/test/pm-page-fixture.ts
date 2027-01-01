import type {
  PmComplianceAnswer,
  PmComplianceCycle,
  PmComplianceCyclesAnswer,
  PmCoverageAnswer,
  PmCoverageMachine,
} from "@hum/session";
import {
  pmComplianceState,
  pmComplianceTotals,
  pmCoverageIn,
} from "@hum/session";

/** Invented machines, PMs and cycles for the PM compliance page (#1709). */

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const line = { id: uuid(3), name: "Line 3", code: "L3" };
export const dock = { id: uuid(4), name: "Dock", code: "DK" };
export const days = { id: uuid(1), name: "Days" };

export const machine = (
  n: number,
  over: Partial<PmCoverageMachine> = {},
): PmCoverageMachine => ({
  asset: {
    id: uuid(100 + n),
    name: `Conveyor ${n}`,
    code: `CV-${n}`,
    location: line,
  },
  criticality: null,
  plans: [],
  exception: null,
  cover: "gap",
  ...over,
});

export const coverageOf = (
  machines: PmCoverageMachine[],
  may_except = true,
): PmCoverageAnswer =>
  pmCoverageIn(
    {
      as_of: {
        day: "2026-12-12",
        at: "2026-12-12T16:00:00.000Z",
        time_zone: "America/Chicago",
      },
      may_except,
      counts: { machines: 0, covered: 0, excepted: 0, gaps: 0 },
      machines,
      in_storage: [],
      out_of_service: [],
    } as unknown as PmCoverageAnswer,
    { asset: null, location: null },
  );

export const cycle = (
  n: number,
  on: string,
  over: Partial<PmComplianceCycle> = {},
): PmComplianceCycle => ({
  pm: {
    id: uuid(200 + n),
    number: `PM-0${200 + n}`,
    name: "Belt check",
    kind: "asset",
    mode: "fixed",
  },
  asset: {
    id: uuid(100 + n),
    name: `Conveyor ${n}`,
    code: `CV-${n}`,
    location: line,
  },
  crew: days,
  cycle: n,
  due_on: on,
  due_reading: null,
  on,
  outcome: "on_time",
  still_open: false,
  work_order: { id: uuid(300 + n), number: `WO-${300 + n}` },
  done_on: on,
  window_closed_on: on,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
  ...over,
});

const definition = { metric: "Metric words.", target: null, route: "Route." };

/** The two answers the page reads together, from one list of cycles. */
export function dueWork(
  cycles: PmComplianceCycle[],
  {
    from = "2026-11-13",
    to = "2026-12-12",
    target = 95,
    part = false,
  }: {
    from?: string;
    to?: string;
    target?: number | null;
    part?: boolean;
  } = {},
): { value: PmComplianceAnswer; work: PmComplianceCyclesAnswer } {
  const range = { from, to, today: to };
  const totals = pmComplianceTotals(cycles);
  const goal = part ? null : target;
  return {
    value: {
      range,
      ...(part ? { scope: "subset" } : {}),
      site: {
        ...totals,
        target: goal,
        state: pmComplianceState(totals, goal),
        more_on_time_needed: null,
      },
      crews: [{ ...totals, crew: days }],
      assets: [
        {
          ...totals,
          asset: {
            id: uuid(2),
            name: "Case sealer",
            code: "CS-3",
            location: line,
          },
        },
      ],
      locations: [{ ...totals, location: line }],
      plans: [],
      switched_off: { pms: 0, cycles: 0, list: [] },
      assets_with_cycles: 1,
      periods: [
        { from: "2026-11-13", to: "2026-11-13", due: 4, on_time: 3 },
        { from: "2026-11-20", to: "2026-11-20", due: 6, on_time: 6 },
      ],
      definition,
    } as PmComplianceAnswer,
    work: {
      range,
      number: "due",
      target: goal,
      definition,
      cycles,
    } as PmComplianceCyclesAnswer,
  };
}

/** Nine done on time and one late. */
export const ten = () => [
  ...Array.from({ length: 9 }, (_, i) => cycle(i + 1, "2026-12-01")),
  cycle(10, "2026-12-08", {
    outcome: "late",
    done_on: "2026-12-10",
    days_after_window: 2,
  }),
];
