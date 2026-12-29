import type { FirstWeek, FirstWeekDone, FirstWeekStep } from "@hum/session";

export const SITE = "0193b1a0-0000-7000-8000-000000000001";
export const INSTALL = "a".repeat(64);
export const DONE: FirstWeekDone = {
  at: "2026-12-21T09:00:00.000Z",
  by_name: "Sam Kim",
  record: null,
};

type Change = Partial<{
  install: string;
  hidden: boolean;
  completion_seen: boolean;
  done: readonly FirstWeekStep[];
  skipped: readonly FirstWeekStep[];
  unknown: readonly FirstWeekStep[];
  counts: Partial<Record<FirstWeekStep, Record<string, number>>>;
  by: Partial<Record<FirstWeekStep, Partial<FirstWeekDone>>>;
}>;

/** A new organisation's list, with what the test changes. */
export function firstWeek({
  install = INSTALL,
  hidden = false,
  completion_seen = false,
  done = [],
  skipped = [],
  unknown = [],
  counts = {},
  by = {},
}: Change = {}): FirstWeek {
  const nothing: [FirstWeekStep, Record<string, number>][] = [
    ["data", { assets: 0, parts: 0, imports: 0 }],
    ["labels", { assets: 0, labelled: 0 }],
    ["people", { others: 0, imported: 0, invited: 0, joined: 0 }],
    ["pms", { pms: 0, on: 0, imported_off: 0 }],
    ["close", { work_orders: 0, complete: 0, closed: 0 }],
    ["report", { closed_this_week: 0 }],
  ];
  return {
    install,
    site_id: SITE,
    hidden,
    completion_seen,
    steps: nothing.map(([step, none]) =>
      unknown.includes(step)
        ? { step, known: false }
        : {
            step,
            known: true,
            done: done.includes(step) ? { ...DONE, ...by[step] } : null,
            skipped: skipped.includes(step),
            counts: { ...none, ...counts[step] },
          },
    ) as FirstWeek["steps"],
  };
}
