import { t } from "@hum/i18n/web";
import {
  backlogCopy,
  dayLabel,
  dayWithYear,
  type FirstWeek,
  type FirstWeekImported,
  type FirstWeekProgress,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  firstWeekSteps,
  type OwnReport,
  siteToday,
} from "@hum/session";

type KnownStep = Extract<FirstWeekStepState, { known: true }>;
export type StepState = FirstWeekProgress["steps"][number]["state"];

export interface FirstWeekCount {
  done: number;
  skipped: number;
}

/** Where a step's button goes. The shell opens it. */
export type FirstWeekPlace =
  | "import"
  | "new_asset"
  | "labels"
  | "people"
  | "invite"
  | "pms"
  | "new_pm"
  | "orders"
  | "complete_orders"
  | "reports";

/** The screen a step's row opens. */
export const stepPlace: Record<FirstWeekStep, FirstWeekPlace> = {
  data: "import",
  labels: "labels",
  people: "people",
  pms: "pms",
  close: "orders",
  report: "reports",
};

const total = firstWeekSteps.length;
const number = (count: number) => count.toLocaleString("en-GB");
const counted = (count: number) => ({ count, shown: number(count) });

export function stepTitle(step: FirstWeekStep): string {
  switch (step) {
    case "data":
      return t("web.firstWeek.data.title");
    case "labels":
      return t("web.firstWeek.labels.title");
    case "people":
      return t("web.firstWeek.people.title");
    case "pms":
      return t("web.firstWeek.pms.title");
    case "close":
      return t("web.firstWeek.close.title");
    case "report":
      return t("web.firstWeek.report.title");
  }
}

export function countText({ done, skipped }: FirstWeekCount): string {
  return skipped > 0
    ? t("web.firstWeek.countSkipped", { done, total, skipped })
    : t("web.firstWeek.count", { done, total });
}

function stateText(state: StepState): string {
  switch (state) {
    case "done":
      return t("web.firstWeek.state.done");
    case "skipped":
      return t("web.firstWeek.state.skipped");
    case "to_do":
      return t("web.firstWeek.state.toDo");
    case "unknown":
      return t("web.firstWeek.state.unknown");
  }
}

/** `Step 4 of 6, Review and switch on your PMs, not done, next`. */
export function stepLabel(
  step: FirstWeekStep,
  state: StepState,
  next: boolean,
): string {
  const words = {
    at: firstWeekSteps.indexOf(step) + 1,
    total,
    title: stepTitle(step),
    state: stateText(state),
  };
  return next
    ? t("web.firstWeek.stepNext", words)
    : t("web.firstWeek.step", words);
}

interface At {
  timeZone: string;
  now: Date;
}

/** The site's day of `instant`: null when it was today. */
function dayOf(instant: string, { timeZone, now }: At): string | null {
  const day = siteToday(new Date(instant), timeZone);
  const today = siteToday(now, timeZone);
  if (day === today) return null;
  return day.slice(0, 4) === today.slice(0, 4)
    ? dayLabel(day)
    : dayWithYear(day);
}

function doneOn(at: string | null, context: At): string {
  if (at === null) return t("web.firstWeek.state.doneAlone");
  const day = dayOf(at, context);
  return day === null
    ? t("web.firstWeek.doneToday")
    : t("web.firstWeek.doneOn", { day });
}

/** What imports brought in, and the day, or the last of the days, they ran. */
function importedFact(imported: FirstWeekImported, context: At): string {
  const { assets, locations, first_at, last_at } = imported;
  const what =
    assets > 0 && locations > 0
      ? t("web.firstWeek.data.imported", {
          assets: t("web.firstWeek.data.assets", counted(assets)),
          locations: t("web.firstWeek.data.locations", counted(locations)),
        })
      : assets > 0
        ? t("web.firstWeek.data.assets", counted(assets))
        : t("web.firstWeek.data.locations", counted(locations));
  const day = dayOf(last_at, context);
  if (dayOf(first_at, context) === day)
    return day === null
      ? t("web.firstWeek.data.cameInToday", { what })
      : t("web.firstWeek.data.cameIn", { what, day });
  return day === null
    ? t("web.firstWeek.data.cameInLastToday", { what })
    : t("web.firstWeek.data.cameInLast", { what, day });
}

/** What came in by import when anything did, else what is there, whoever made it. */
function dataFact({ counts, done }: Of<"data">, context: At): string {
  const { assets, parts, imported } = counts;
  if (imported) return importedFact(imported, context);
  const held = [
    assets > 0 ? t("web.firstWeek.data.assets", counted(assets)) : null,
    parts > 0 ? t("web.firstWeek.data.parts", counted(parts)) : null,
  ].filter((each) => each !== null);
  const [first, second] = held;
  const what =
    first && second
      ? t("web.firstWeek.data.both", { assets: first, parts: second })
      : first;
  if (!done)
    return what
      ? t("web.firstWeek.data.some", { what })
      : t("web.firstWeek.data.none");
  if (!what || done.at === null) return doneOn(done.at, context);
  const day = dayOf(done.at, context);
  return day === null
    ? t("web.firstWeek.data.doneToday", { what })
    : t("web.firstWeek.data.done", { what, day });
}

type Of<S extends FirstWeekStep> = Extract<KnownStep, { step: S }>;

function peopleFact({ counts, done }: Of<"people">): string {
  const { others, invited, joined } = counts;
  if (!done)
    return others > 0
      ? t("web.firstWeek.people.others", counted(others))
      : t("web.firstWeek.people.none");
  return t("web.firstWeek.people.done", {
    invited: number(invited),
    joined: t("web.firstWeek.people.joined", counted(joined)),
  });
}

function pmsFact({ counts, done }: Of<"pms">): string {
  const { pms, on, imported_off } = counts;
  if (done || on > 0)
    return t("web.firstWeek.pms.on", { ...counted(on), pms: number(pms) });
  if (imported_off > 0)
    return t("web.firstWeek.pms.imported", { off: number(imported_off) });
  return pms > 0
    ? t("web.firstWeek.pms.off", counted(pms))
    : t("web.firstWeek.pms.none");
}

function closeFact({ counts, done }: Of<"close">, context: At): string {
  if (done) {
    const { at, by_name: name, record } = done;
    if (at === null || name === null || record === null)
      return doneOn(at, context);
    const day = dayOf(at, context);
    return day === null
      ? t("web.firstWeek.close.doneToday", { record, name })
      : t("web.firstWeek.close.done", { record, name, day });
  }
  const { work_orders, complete, closed } = counts;
  if (complete > 0) return t("web.firstWeek.close.complete", counted(complete));
  if (closed > 0)
    return t("web.firstWeek.close.closed", { closed: number(closed) });
  return work_orders > 0
    ? t("web.firstWeek.close.notReady")
    : t("web.firstWeek.close.none");
}

/** The name each of Hum's own reports has on its page. */
function ownReportName(report: OwnReport): string {
  switch (report) {
    case "overview":
      return t("web.report-viewer.overview");
    case "pm-compliance":
      return t("web.pm-compliance.title");
    case "backlog":
      return backlogCopy.title;
  }
}

function reportFact({ counts, done }: Of<"report">, context: At): string {
  if (!done)
    return counts.closed_this_week > 0
      ? t("web.firstWeek.report.closed", counted(counts.closed_this_week))
      : t("web.firstWeek.report.none");
  if (done.at === null) return doneOn(null, context);
  const record = done.own_report ? ownReportName(done.own_report) : done.record;
  const day = dayOf(done.at, context);
  if (record === null)
    return day === null
      ? t("web.firstWeek.report.openedToday")
      : t("web.firstWeek.report.opened", { day });
  return day === null
    ? t("web.firstWeek.report.doneToday", { record })
    : t("web.firstWeek.report.done", { record, day });
}

function plainFact(step: KnownStep, context: At): string {
  switch (step.step) {
    case "data":
      return dataFact(step, context);
    case "labels":
      return step.done
        ? t("web.firstWeek.labels.done", {
            labelled: number(step.counts.labelled),
            count: step.counts.assets,
            assets: number(step.counts.assets),
          })
        : t("web.firstWeek.labels.none");
    case "people":
      return peopleFact(step);
    case "pms":
      return pmsFact(step);
    case "close":
      return closeFact(step, context);
    case "report":
      return reportFact(step, context);
  }
}

/** What is really there, in one line. */
export function factText(step: KnownStep, context: At): string {
  const fact = plainFact(step, context);
  return step.skipped && !step.done
    ? t("web.firstWeek.skippedFact", { fact })
    : fact;
}

/** The next step's button. `Add an asset` beside `Import` is the panel's own. */
export function stepAction(step: KnownStep): {
  label: string;
  go: FirstWeekPlace;
} {
  switch (step.step) {
    case "data":
      return { label: t("web.firstWeek.data.import"), go: "import" };
    case "labels":
      return { label: t("web.firstWeek.labels.print"), go: "labels" };
    case "people":
      return { label: t("web.firstWeek.people.invite"), go: "invite" };
    case "pms": {
      const { pms, on } = step.counts;
      return pms > 0
        ? {
            label: t("web.firstWeek.pms.review", counted(pms - on || pms)),
            go: "pms",
          }
        : { label: t("web.firstWeek.pms.add"), go: "new_pm" };
    }
    case "close": {
      const { complete } = step.counts;
      return complete > 0
        ? {
            label: t("web.firstWeek.close.open", counted(complete)),
            go: "complete_orders",
          }
        : { label: t("web.firstWeek.close.openAll"), go: "orders" };
    }
    case "report":
      return { label: t("web.firstWeek.report.open"), go: "reports" };
  }
}

/** Why nothing is left to do, or null while something is. */
export function panelEnd({
  finished,
  next,
  done,
  skipped,
}: FirstWeekProgress): "finished" | "skipped" | null {
  if (finished) return "finished";
  return next === null && done !== null && (skipped ?? 0) > 0
    ? "skipped"
    : null;
}

/** The steps known to be open in `before` and done in `after`. */
export function newlyDone(before: FirstWeek, after: FirstWeek) {
  return after.steps
    .filter((step, at) => {
      const was = before.steps[at];
      return step.known && step.done && was?.known && !was.done;
    })
    .map(({ step }) => step);
}

/** One announcement: what changed, then the count. */
export function changeText(
  change: "done" | "skipped" | "put_back",
  steps: readonly FirstWeekStep[],
  list: FirstWeek,
): string {
  const { done, skipped } = firstWeekProgress(list.steps);
  const count =
    done === null || skipped === null ? "" : countText({ done, skipped });
  const said = steps.map((step) => {
    const title = stepTitle(step);
    if (change === "done") return t("web.firstWeek.said.done", { title });
    return change === "skipped"
      ? t("web.firstWeek.said.skipped", { title })
      : t("web.firstWeek.said.putBack", { title });
  });
  if (count) said.push(t("web.firstWeek.said.count", { words: count }));
  return said.join(" ");
}
