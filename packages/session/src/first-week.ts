import {
  amount,
  bool,
  isUuid,
  list,
  object,
  strOrNull,
  unreadable,
} from "./parse.ts";

/**
 * "Your first week" (#1493, AI rule 15): the first Admin's six setup steps,
 * as the server sends them to the web and phones. Always in this order.
 */
export const firstWeekSteps = [
  "data",
  "labels",
  "people",
  "pms",
  "close",
  "report",
] as const;
export type FirstWeekStep = (typeof firstWeekSteps)[number];

export const isFirstWeekStep = (value: unknown): value is FirstWeekStep =>
  (firstWeekSteps as readonly unknown[]).includes(value);

/** What is there now, for a step's line of fact. */
export interface FirstWeekCounts {
  /** `imports` is the finished ones at the site; an import is never part done. */
  data: { assets: number; parts: number; imports: number };
  labels: { assets: number; labelled: number };
  /**
   * `others` is everyone with access at the site but the first Admin.
   * `imported` came in with an import there and has no access until invited.
   */
  people: {
    others: number;
    imported: number;
    invited: number;
    joined: number;
  };
  pms: { pms: number; on: number; imported_off: number };
  close: { work_orders: number; complete: number; closed: number };
  report: { closed_this_week: number };
}

/** A step's first real one. All null when the first Admin can't read its record any more. */
export interface FirstWeekDone {
  at: string | null;
  /** A person's or a program's name, as it was then. */
  by_name: string | null;
  /** The work order's code or the report's name, for those two steps. */
  record: string | null;
}

/** One step, or only its name when Hum couldn't read it this time. */
export type FirstWeekStepState<S extends FirstWeekStep = FirstWeekStep> = {
  [K in S]:
    | {
        step: K;
        known: true;
        done: FirstWeekDone | null;
        /** Never true of a done step. */
        skipped: boolean;
        counts: FirstWeekCounts[K];
      }
    | { step: K; known: false };
}[S];

/**
 * The list as Hum has it now. A choice made on it, a skip, put-back, hide or
 * show, belongs to the Hum that `install` names, and is sent with it.
 *
 * A client that hasn't sent a choice yet drops it only when a list it read
 * has another `install`, when Hum answers `install_changed`, or when someone
 * else signs in. A failed call, a 401 or 404, an answer it can't read and a
 * `known: false` step all say nothing about the choice, so it stays.
 */
export interface FirstWeek {
  /** This Hum's own mark, 64 hex digits. A restored or copied Hum has another. */
  install: string;
  site_id: string;
  hidden: boolean;
  completion_seen: boolean;
  /** The six, in `firstWeekSteps`' order. */
  steps: [
    FirstWeekStepState<"data">,
    FirstWeekStepState<"labels">,
    FirstWeekStepState<"people">,
    FirstWeekStepState<"pms">,
    FirstWeekStepState<"close">,
    FirstWeekStepState<"report">,
  ];
}

export type FirstWeekRefusal =
  /** No list, or not this person's now. */
  | { error: "not_found" }
  /** Not all six steps are known to be done. */
  | { error: "not_finished" }
  /** Sent with another Hum's `install`. Nothing was changed; read the list again. */
  | { error: "install_changed" };

export const isFirstWeekInstall = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export interface FirstWeekProgress {
  steps: {
    step: FirstWeekStep;
    state: "done" | "skipped" | "to_do" | "unknown";
  }[];
  /** The first step neither done nor skipped; null when an unknown one comes before it. */
  next: FirstWeekStep | null;
  /** Null while any step is unknown, and so is `skipped`. */
  done: number | null;
  skipped: number | null;
  /** All six are known to be done. */
  finished: boolean;
}

export function firstWeekProgress(
  given: readonly FirstWeekStepState[],
): FirstWeekProgress {
  const steps = given.map((each) => ({
    step: each.step,
    state: !each.known
      ? ("unknown" as const)
      : each.done
        ? ("done" as const)
        : each.skipped
          ? ("skipped" as const)
          : ("to_do" as const),
  }));
  const known = steps.every(({ state }) => state !== "unknown");
  const count = (state: "done" | "skipped") =>
    known ? steps.filter((each) => each.state === state).length : null;
  const open = steps.find(
    ({ state }) => state === "to_do" || state === "unknown",
  );
  const done = count("done");
  return {
    steps,
    next: open?.state === "to_do" ? open.step : null,
    done,
    skipped: count("skipped"),
    finished: done === firstWeekSteps.length,
  };
}

const COUNTS: { [S in FirstWeekStep]: readonly (keyof FirstWeekCounts[S])[] } =
  {
    data: ["assets", "parts", "imports"],
    labels: ["assets", "labelled"],
    people: ["others", "imported", "invited", "joined"],
    pms: ["pms", "on", "imported_off"],
    close: ["work_orders", "complete", "closed"],
    report: ["closed_this_week"],
  };

function doneOf(value: unknown, path: string): FirstWeekDone | null {
  if (value === null) return null;
  const { at, by_name, record } = object(value, path);
  const time = strOrNull(at, `${path}.at`);
  if (time !== null && Number.isNaN(Date.parse(time))) unreadable(`${path}.at`);
  return {
    at: time,
    by_name: strOrNull(by_name, `${path}.by_name`),
    record: strOrNull(record, `${path}.record`),
  };
}

export function parseFirstWeek(body: unknown): FirstWeek {
  const given = object(body, "first_week");
  const steps = list(given.steps, "steps");
  if (steps.length !== firstWeekSteps.length) unreadable("steps");
  const parsed = firstWeekSteps.map((step, at) => {
    const each = object(steps[at], step);
    if (each.step !== step) unreadable(step);
    if (!bool(each.known, `${step}.known`)) return { step, known: false };
    const counts = object(each.counts, `${step}.counts`);
    return {
      step,
      known: true,
      done: doneOf(each.done, `${step}.done`),
      skipped: bool(each.skipped, `${step}.skipped`),
      counts: Object.fromEntries(
        COUNTS[step].map((name) => [
          name,
          amount(counts[name], `${step}.${name}`),
        ]),
      ),
    };
  });
  return {
    install: isFirstWeekInstall(given.install)
      ? given.install
      : unreadable("install"),
    site_id: isUuid(given.site_id) ? given.site_id : unreadable("site_id"),
    hidden: bool(given.hidden, "hidden"),
    completion_seen: bool(given.completion_seen, "completion_seen"),
    steps: parsed as unknown as FirstWeek["steps"],
  };
}
