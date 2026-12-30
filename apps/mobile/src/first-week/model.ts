import { t } from "@hum/i18n/mobile";
import {
  dayLabel,
  type FirstWeekStep,
  type FirstWeekStepState,
  firstWeekProgress,
  siteClock,
  siteDayTime,
  siteToday,
} from "@hum/session";
import type { Count } from "./saved.ts";
import type { FirstWeekState } from "./store.ts";

/** What the first week list shows and says (DESIGN.md, Your first week). */

export interface FirstWeekRow {
  step: FirstWeekStep;
  title: string;
  fact: string;
  state: "done" | "skipped" | "to_do" | "unknown";
  next: boolean;
  button: string;
  spoken: string;
}

export interface FirstWeekView {
  rows: FirstWeekRow[];
  /** `2 of 6 done, 1 skipped`; null until all six were known once. */
  count: string | null;
  next: FirstWeekRow | null;
  /** All six done, or every one that wasn't skipped. */
  end: "finished" | "only-skipped" | null;
  notice: {
    kind: "offline" | "failed";
    title: string;
    body: string;
    retry: boolean;
  } | null;
}

const number = (value: number) => value.toLocaleString("en-US");
const amount = (count: number) => ({ count, amount: number(count) });

const titles: Record<FirstWeekStep, () => string> = {
  data: () => t("mobile.firstWeek.step.data"),
  labels: () => t("mobile.firstWeek.step.labels"),
  people: () => t("mobile.firstWeek.step.people"),
  pms: () => t("mobile.firstWeek.step.pms"),
  close: () => t("mobile.firstWeek.step.close"),
  report: () => t("mobile.firstWeek.step.report"),
};

export const stepTitle = (step: FirstWeekStep): string => titles[step]();

export const countText = ({ done, skipped }: Count): string =>
  skipped > 0
    ? t("mobile.firstWeek.count.skipped", { done, skipped })
    : t("mobile.firstWeek.count", { done });

/** The first step's button is what a phone can do; importing is a row under it. */
export function buttonOf(step: FirstWeekStepState): string {
  switch (step.step) {
    case "data":
      return t("mobile.firstWeek.button.data");
    case "labels":
      return t("mobile.firstWeek.button.labels");
    case "people":
      return t("mobile.firstWeek.button.people");
    case "pms": {
      const pms = step.known ? step.counts.pms : 0;
      return pms > 0
        ? t("mobile.firstWeek.button.pms", { count: pms })
        : t("mobile.firstWeek.button.addPm");
    }
    case "close": {
      const ready = step.known ? step.counts.complete : 0;
      return ready > 0
        ? t("mobile.firstWeek.button.ready", { count: ready })
        : t("mobile.firstWeek.button.close");
    }
    case "report":
      return t("mobile.firstWeek.button.report");
  }
}

type Known<S extends FirstWeekStep> = Extract<
  FirstWeekStepState<S>,
  { known: true }
>;
/** The day a step was done, as `today` or `on Mon 21 Dec`. */
type DayOf = (at: string) => string;

function dataFact({ counts, done }: Known<"data">, day: DayOf): string {
  const empty = counts.assets === 0 && counts.parts === 0;
  if (!done && empty) return t("mobile.firstWeek.data.none");
  const imported = done !== null && counts.imports > 0;
  // An import can bring in locations alone.
  if (imported && empty)
    return done.at
      ? t("mobile.firstWeek.data.importedOn", { day: day(done.at) })
      : t("mobile.firstWeek.data.imported");
  const here = {
    assets: t("mobile.firstWeek.assets", amount(counts.assets)),
    parts: t("mobile.firstWeek.parts", amount(counts.parts)),
  };
  if (!done?.at) return t("mobile.firstWeek.data.here", here);
  const since = { ...here, day: day(done.at) };
  return imported
    ? t("mobile.firstWeek.data.cameIn", since)
    : t("mobile.firstWeek.data.since", since);
}

function peopleFact({ counts, done }: Known<"people">): string {
  if (done)
    return t("mobile.firstWeek.people.invited", {
      invited: number(counts.invited),
      joined: t("mobile.firstWeek.people.joined", amount(counts.joined)),
    });
  if (counts.imported > 0)
    return t("mobile.firstWeek.people.imported", amount(counts.imported));
  return counts.others > 0
    ? t("mobile.firstWeek.people.haveAccess", amount(counts.others))
    : t("mobile.firstWeek.people.none");
}

function pmsFact({ counts, done }: Known<"pms">): string {
  if (counts.pms === 0) return t("mobile.firstWeek.pms.none");
  if (done || counts.on > 0)
    return t("mobile.firstWeek.pms.on", {
      ...amount(counts.pms),
      on: number(counts.on),
    });
  return counts.imported_off > 0
    ? t("mobile.firstWeek.pms.imported", { off: number(counts.imported_off) })
    : t("mobile.firstWeek.pms.off", amount(counts.pms));
}

function closeFact({ counts, done }: Known<"close">, day: DayOf): string {
  if (done) {
    const who = [
      done.by_name && t("mobile.firstWeek.by", { name: done.by_name }),
      done.at && day(done.at),
    ].filter(Boolean);
    return done.record
      ? [done.record, who.join(" ")].filter(Boolean).join(", ")
      : t("mobile.firstWeek.close.closed");
  }
  if (counts.complete > 0)
    return t("mobile.firstWeek.close.ready", amount(counts.complete));
  return counts.work_orders > 0
    ? t("mobile.firstWeek.close.notReady", amount(counts.work_orders))
    : t("mobile.firstWeek.close.none");
}

function reportFact({ counts, done }: Known<"report">, day: DayOf): string {
  if (done) {
    if (!done.at) return t("mobile.firstWeek.report.opened");
    return done.record
      ? t("mobile.firstWeek.report.record", {
          report: done.record,
          day: day(done.at),
        })
      : t("mobile.firstWeek.report.openedOn", { day: day(done.at) });
  }
  return counts.closed_this_week > 0
    ? t("mobile.firstWeek.report.ready", amount(counts.closed_this_week))
    : t("mobile.firstWeek.report.none");
}

function factOf(step: FirstWeekStepState, day: DayOf): string {
  if (!step.known) return t("mobile.firstWeek.unknown");
  switch (step.step) {
    case "data":
      return dataFact(step, day);
    case "labels":
      return step.done
        ? t("mobile.firstWeek.labels.done", {
            ...amount(step.counts.assets),
            labelled: number(step.counts.labelled),
          })
        : t("mobile.firstWeek.labels.none");
    case "people":
      return peopleFact(step);
    case "pms":
      return pmsFact(step);
    case "close":
      return closeFact(step, day);
    case "report":
      return reportFact(step, day);
  }
}

/**
 * Why a list this phone knows of isn't on it: the first read runs, it failed,
 * or there is no signal to read it with. Null with a list, and for everyone
 * this phone knows of none for.
 */
export type Waiting = "loading" | "failed" | "offline";
export const waitingFor = (state: FirstWeekState): Waiting | null =>
  state.list || state.known === null
    ? null
    : !state.online
      ? "offline"
      : state.failed
        ? "failed"
        : "loading";

export function firstWeekView(
  { list, readAt, online, failed, lastCount }: FirstWeekState,
  timeZone: string,
  now: number,
): FirstWeekView | null {
  if (!list || readAt === null) return null;
  const progress = firstWeekProgress(list.steps);
  const today = siteToday(new Date(now), timeZone);
  const day: DayOf = (at) => {
    const on = siteToday(new Date(at), timeZone);
    return on === today
      ? t("mobile.firstWeek.today")
      : t("mobile.firstWeek.on", { day: dayLabel(on) });
  };
  const rows = list.steps.map((each, at): FirstWeekRow => {
    const state = progress.steps[at]?.state ?? "unknown";
    const next = progress.next === each.step;
    const title = stepTitle(each.step);
    const fact = factOf(each, day);
    return {
      step: each.step,
      title,
      fact:
        state === "skipped"
          ? t("mobile.firstWeek.skippedFact", { fact })
          : fact,
      state,
      next,
      button: buttonOf(each),
      spoken: t("mobile.firstWeek.spoken", {
        number: at + 1,
        step: title,
        state: {
          done: t("mobile.firstWeek.spoken.done"),
          skipped: t("mobile.firstWeek.spoken.skipped"),
          to_do: next
            ? t("mobile.firstWeek.spoken.next")
            : t("mobile.firstWeek.spoken.toDo"),
          unknown: t("mobile.firstWeek.spoken.unknown"),
        }[state],
        fact,
      }),
    };
  });
  const { done, skipped } = progress;
  const counted =
    done === null || skipped === null ? lastCount : { done, skipped };
  const last = new Date(readAt);
  const time =
    siteToday(last, timeZone) === today
      ? siteClock(last, timeZone)
      : siteDayTime(last, timeZone);
  const old = !online || failed;
  return {
    rows,
    count:
      counted &&
      (old
        ? t("mobile.firstWeek.asOf", { progress: countText(counted), time })
        : countText(counted)),
    next: rows.find((row) => row.next) ?? null,
    end: progress.finished
      ? "finished"
      : done !== null && skipped !== null && done + skipped === rows.length
        ? "only-skipped"
        : null,
    notice: !online
      ? {
          kind: "offline",
          title: t("mobile.firstWeek.noSignal", { time }),
          body: t("mobile.firstWeek.noSignal.body"),
          retry: false,
        }
      : failed
        ? {
            kind: "failed",
            title: t("mobile.firstWeek.failed"),
            body: t("mobile.firstWeek.failed.kept"),
            retry: true,
          }
        : null,
  };
}
