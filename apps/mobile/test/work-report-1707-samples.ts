import { addDays, daysBetween, isoWeekday } from "@hum/session";
import {
  type WorkMovementKind,
  workBucketDays,
  workMovementKinds,
} from "@hum/session/work-movement";
import {
  dayCount,
  type WorkBucketRead,
  type WorkDates,
  type WorkMovesRead,
  type WorkMoveTotalsRead,
  type WorkReportRead,
  workBarSize,
  workDays,
  workPresets,
  workRowSize,
} from "@hum/session/work-report";
import type { Answer } from "../src/auth/api.ts";
import type { ComplianceError } from "../src/pm-compliance/api.ts";
import {
  type ComplianceCache,
  complianceCache,
} from "../src/pm-compliance/cache.ts";
import type {
  WorkReportApi,
  WorkReportSent,
} from "../src/reports/work-report-api.ts";
import { workReportStore } from "../src/reports/work-report-store.ts";
import { settle } from "./phone-reports-1350-draw.ts";

// Invented work at an invented site, on Tue 29 Dec 2026, 07:02 in Chicago.
// The days from 30 Nov move as they do on the approved boards.

export const ZONE = "America/Chicago";
export const AS_OF = "2026-12-29T13:02:00.000Z";
export const TODAY = "2026-12-29";
const START = "2025-01-01";

interface Site {
  /** The day Hum's records start; null for a site whose records are whole. */
  recorded?: string | null;
  asOf?: string;
  now?: Partial<WorkReportRead["now"]>;
}

/** What came in and went out each day from Mon 23 Nov, as on the boards. */
const FIRST = "2026-11-23";
const CAME = [...splitDays("2212300 2213210 2141221 4223210 2122131 20")];
const WENT = [...splitDays("1103400 4312031 2011412 1212120 2221000 10")];
/** Days on which one of what came in had come back. */
const RETURNED = ["2026-12-09", "2026-12-17"];
/** Days on which one was cancelled. */
const CANCELLED = ["2026-12-01", "2026-12-22"];
/** The boards' own counts of jobs: some of them moved, or finished, twice. */
const JOBS: Record<string, { moved: number; finished: number }> = {
  "2026-11-30": { moved: 63, finished: 39 },
  "2026-12-03": { moved: 55, finished: 32 },
  "2026-12-21": { moved: 18, finished: 6 },
};
const LAST: Record<string, string> = {
  "2026-11-30": "2026-12-29",
  "2026-12-03": "2026-12-29",
  "2026-12-21": "2026-12-27",
};

function splitDays(days: string): number[] {
  return [...days.replaceAll(" ", "")].map(Number);
}
const moved = (from: string, to: string) => {
  const sum = { new: 0, returned: 0, finished: 0, cancelled: 0 };
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const n = daysBetween(FIRST, day);
    // Before the boards' days, one in and one out each working day.
    const quiet = isoWeekday(day) > 5 ? 0 : 1;
    const back = RETURNED.includes(day) ? 1 : 0;
    const off = CANCELLED.includes(day) ? 1 : 0;
    sum.new += (n < 0 ? quiet : (CAME[n] ?? 0)) - back;
    sum.returned += back;
    sum.finished += (n < 0 ? quiet : (WENT[n] ?? 0)) - off;
    sum.cancelled += off;
  }
  return sum;
};
const unfinished = (day: string) => {
  const sum = moved(START, day);
  return 17 + sum.new + sum.returned - sum.finished - sum.cancelled;
};

/** What Hum answers for those dates. */
export function reportOf(
  { from, to }: { from: string; to: string },
  { recorded = null, asOf = AS_OF, now = {} }: Site = {},
): WorkReportRead {
  const bucket = (days: { from: string; to: string }): WorkBucketRead => {
    const none = recorded !== null && days.to < recorded;
    const first =
      recorded !== null && recorded > days.from ? recorded : days.from;
    const counts = moved(first, days.to);
    // None seen where some may be missing is not known, never 0.
    const seen = (kind: WorkMovementKind) =>
      first === days.from || counts[kind] > 0 ? counts[kind] : null;
    return {
      from: days.from,
      to: days.to,
      version: `v:${days.from}:${asOf}`,
      counted_at: asOf,
      running: days.to === TODAY,
      new: none ? null : seen("new"),
      returned: none ? null : seen("returned"),
      finished: none ? null : seen("finished"),
      cancelled: none ? null : seen("cancelled"),
      closing: none ? null : unfinished(days.to),
      may_be_short: first === days.from && !none ? [] : [...workMovementKinds],
      records: none ? "none" : first === days.from ? "whole" : "part",
    };
  };
  const days = dayCount({ from, to });
  const known = recorded === null || recorded <= from;
  const whole = bucket({ from, to });
  const opening = known ? unfinished(addDays(from, -1)) : null;
  const counted = known ? from : (recorded ?? from);
  const jobs = LAST[counted] === to ? JOBS[counted] : undefined;
  return {
    as_of: asOf,
    time_zone: ZONE,
    report: {
      from,
      to,
      ended: to < TODAY,
      figures: {
        state: known ? "known" : "incomplete",
        why: known ? null : "before_history",
        recorded_from: known ? null : recorded && `${recorded}T14:00:00.000Z`,
        opening,
        closing: whole.closing,
        new: whole.new ?? 0,
        returned: whole.returned ?? 0,
        finished: whole.finished ?? 0,
        cancelled: whole.cancelled ?? 0,
        jobs: {
          moved: jobs?.moved ?? whole.new ?? 0,
          finished: jobs?.finished ?? whole.finished ?? 0,
          unplaced: 0,
        },
      },
      series: {
        version: `v:${asOf}`,
        opening,
        sizes: [...new Set([workBarSize(days), workRowSize(days)])].map(
          (size) => ({
            size,
            buckets: workBucketDays(from, to, size).map(bucket),
          }),
        ),
        quiet: null,
      },
    },
    now: {
      as_of: asOf,
      unfinished: 28,
      overdue: 13,
      on_hold: 5,
      awaiting_sign_off: 6,
      backlog: 12,
      locked_plan: { finished: 1, planned: 14 },
      ...now,
    },
  };
}

const TITLES = [
  "Replace the infeed belt",
  "Fix the leak on the filler",
  "Align the outfeed rollers",
  "Check the pallet stops",
];
export const jobId = (n: number) =>
  `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const none = { moves: 0, jobs: 0, may_be_short: false };
/** Hum has no record of the time the list is for. */
export const unknownMoves = (): WorkMovesRead => {
  const count = { moves: null, jobs: null, may_be_short: true };
  return {
    totals: {
      all: count,
      new: count,
      returned: count,
      finished: count,
      cancelled: count,
      unfinished_before: null,
      unfinished_after: null,
    },
    total: 0,
    moves: [],
    next_cursor: null,
  };
};

/** The moves behind a stretch of the sample report, as many as it counts. */
export function movesBehind(query: string, site?: Site): WorkMovesRead {
  const row = reportOf(asked(query), site).report?.figures;
  const left = workMovementKinds.map((kind) => ({
    kind,
    n: row?.[kind] ?? 0,
  }));
  const kinds: WorkMovementKind[] = [];
  // One of each in turn, as a day brings them.
  while (left.some(({ n }) => n > 0))
    for (const each of left)
      if (each.n > 0) {
        each.n -= 1;
        kinds.push(each.kind);
      }
  const read = movesOf(query, kinds);
  if (!row) return read;
  const { all, finished } = read.totals;
  return {
    ...read,
    totals: {
      ...read.totals,
      all: { ...all, jobs: row.jobs.moved },
      finished: { ...finished, jobs: row.jobs.finished },
      unfinished_before: row.opening,
      unfinished_after: row.closing,
    },
    // A job that moved twice has a row for each.
    moves: read.moves.map((each) => {
      const n = Number(each.id.slice(-12));
      const { moved } = row.jobs;
      return { ...each, id: jobId(n % moved), index: Math.floor(n / moved) };
    }),
  };
}

/** Those moves, 100 a page, all of them one kind when it is asked for. */
export function movesOf(
  query: string,
  made: number | WorkMovementKind[] = 3,
  /** How many came first since, all on the last day and newer than the rest. */
  newer = 0,
): WorkMovesRead {
  const from = new URLSearchParams(query);
  const kind = from.get("kind") as WorkMovementKind | null;
  const all: WorkMovementKind[] =
    typeof made === "number"
      ? Array.from({ length: made }, (_, n) =>
          n % 3 === 2 ? "finished" : "new",
        )
      : made;
  const total = all.length;
  const count = (each: WorkMovementKind) => {
    const n = all.filter((one) => one === each).length;
    return n ? { moves: n, jobs: n, may_be_short: false } : none;
  };
  const listed = all.flatMap((each, n) =>
    !kind || each === kind ? [[each, n] as const] : [],
  );
  const { to, ...dates } = asked(query || "days=30");
  const days = dayCount({ from: dates.from, to });
  /** Newest first, through the dates asked for. */
  const timeOf = (n: number) =>
    n < newer
      ? `${to}T12:45:00.000Z`
      : `${addDays(to, -Math.floor(((n - newer) * days) / (total - newer)))}T12:30:00.000Z`;
  const start = Number(from.get("cursor") ?? 0);
  const end = start + 100;
  return {
    totals: {
      all: { moves: total, jobs: total, may_be_short: false },
      ...(Object.fromEntries(
        workMovementKinds.map((each) => [each, count(each)]),
      ) as Record<WorkMovementKind, WorkMoveTotalsRead["all"]>),
      unfinished_before: 20,
      unfinished_after: 21,
    },
    total: listed.length,
    moves: listed.slice(start, end).map(([each, n]) => ({
      id: jobId(n < newer ? 500 + n : n - newer),
      index: 0,
      code: `WO-${2601 + n}`,
      title: TITLES[n % TITLES.length] as string,
      kind: each,
      at: timeOf(n),
      asset: { id: jobId(900), code: "CS-3", name: "Case Sealer CS-3" },
      location: null,
      status: each === "finished" ? "complete" : "in_progress",
      scheduled_day: null,
      scheduled_shift_id: null,
      unfinished_at_start: each === "finished",
      moves: [
        ...(each === "returned"
          ? [
              {
                kind: "finished" as const,
                at: `${addDays(timeOf(n).slice(0, 10), -5)}T12:30:00.000Z`,
              },
            ]
          : []),
        { kind: each, at: timeOf(n) },
      ],
    })),
    next_cursor: end < listed.length ? String(end) : null,
  };
}

/** The dates a request asks for. */
export function asked(query: string): { from: string; to: string } {
  const at = new URLSearchParams(query);
  const from = at.get("from");
  const to = at.get("to");
  if (from && to) return { from, to };
  const preset: Record<string, WorkDates> = {
    30: "days30",
    1: "today",
    84: "days84",
    week: "week",
    month: "month",
    year: "year",
  };
  const dates = preset[at.get("days") ?? at.get("unit") ?? ""];
  if (!workPresets.some((each) => each === dates)) throw new Error(query);
  return workDays(dates as WorkDates, TODAY);
}

export const ok = <T>(value: T) => ({ kind: "ok" as const, value });
export const down = { kind: "unreachable" as const };
export const refused = (error: string) =>
  ({ kind: "refused", error: { error } }) as unknown as Answer<
    never,
    ComplianceError
  >;
export const sent = (read: WorkReportRead): WorkReportSent => ({
  read,
  sent: wire(read),
});
/** The answer as Hum sends it, which the phone parses again from its file. */
export const wire = ({
  as_of,
  time_zone,
  report,
  now,
}: WorkReportRead): unknown => ({
  as_of,
  dates: {
    state: report ? "dated" : "not_started",
    time_zone,
    current: report && {
      from: report.from,
      to: report.to,
      ended: report.ended,
    },
  },
  current: report?.figures ?? null,
  series: report?.series ?? null,
  now,
});

type Reply<T> =
  | Answer<T, ComplianceError>
  | Promise<Answer<T, ComplianceError>>;
export interface Hum {
  report?: (query: string, ask: number) => Reply<WorkReportSent>;
  moves?: (query: string, ask: number) => Reply<WorkMovesRead>;
}

export const files = new Map<string, string>();
export const cacheFor = (
  siteId = "s1",
  personId = "p1",
  held = files,
): ComplianceCache =>
  complianceCache(
    {
      get: (key) => held.get(key) ?? null,
      set: (key, value) => void held.set(key, value),
      clear: () => held.clear(),
    },
    { server: "https://hum.example.test", personId, siteId },
  );

/** A store on Hum's stand-in, with every request it made. */
export function phoneWork(
  hum: Hum = {},
  cache: ComplianceCache = cacheFor("s1", "p1", new Map()),
) {
  const reports: { query: string; signal: AbortSignal }[] = [];
  const lists: { query: string; signal: AbortSignal }[] = [];
  const lost: string[] = [];
  const api: WorkReportApi = {
    report: async (query, signal) => {
      reports.push({ query, signal });
      return (
        hum.report?.(query, reports.length) ?? ok(sent(reportOf(asked(query))))
      );
    },
    moves: async (query, signal) => {
      lists.push({ query, signal });
      return hum.moves?.(query, lists.length) ?? ok(movesOf(query));
    },
  };
  const store = workReportStore({
    api,
    cache,
    timeZone: ZONE,
    now: () => Date.parse(AS_OF),
    onLost: (error) => lost.push(error),
  });
  return { store, reports, lists, lost };
}

/** An answer that comes when the test says so. */
export function later<T>() {
  let come: (value: T) => void = () => {};
  const answer = new Promise<T>((done) => {
    come = done;
  });
  return { answer, come };
}
export { settle };
