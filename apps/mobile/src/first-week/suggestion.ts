import { t } from "@hum/i18n/mobile";
import {
  dayLabel,
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  firstWeekProgress,
  firstWeekSuggestionText,
  siteClock,
  siteToday,
} from "@hum/session";
import type { FirstWeekApi } from "./api.ts";

/** A site with AI off answers sooner than this, so it never shows bars. */
const BARS_AFTER_MS = 300;
const GIVE_UP_MS = 3_000;

/** What the next step's suggestion would be about. */
interface Subject {
  site: string;
  step: FirstWeekStep;
  /** Changes with the step's own counts, and in another Hum. */
  key: string;
}

/** Null where Hum has no fact to offer. */
export function suggestionSubject(list: FirstWeek): Subject | null {
  if (list.hidden) return null;
  const { next } = firstWeekProgress(list.steps);
  const step = list.steps.find((each) => each.step === next);
  if (!step?.known) return null;
  const left =
    step.step === "labels"
      ? step.counts.assets - step.counts.labelled
      : step.step === "pms"
        ? step.counts.pms - step.counts.on
        : 0;
  if (left <= 0) return null;
  return {
    site: list.site_id,
    step: step.step,
    key: JSON.stringify([list.install, list.site_id, step.step, step.counts]),
  };
}

/** The AI's suggestion, for Today's card and the page of all six alike. */
export interface FirstWeekWriting {
  current(): FirstWeekSuggestion | "waiting" | null;
  subscribe(listener: () => void): () => void;
}

/**
 * Asks once about each subject and drops what is about another (#1522). It is
 * kept in memory only. An answer after three seconds isn't shown, so the page
 * never moves under someone reading.
 */
export function firstWeekWriting(ask: FirstWeekApi["suggest"]) {
  const listeners = new Set<() => void>();
  let shown: FirstWeekSuggestion | "waiting" | null = null;
  let subject: Subject | null = null;
  let asked = false;
  let cancel = () => {};

  const show = (next: typeof shown) => {
    if (next === shown) return;
    shown = next;
    for (const listener of listeners) listener();
  };

  async function write({ site, step }: Subject) {
    const request = new AbortController();
    const bars = setTimeout(() => show("waiting"), BARS_AFTER_MS);
    const limit = setTimeout(() => {
      cancel();
      show(null);
    }, GIVE_UP_MS);
    const stopTimers = () => {
      clearTimeout(bars);
      clearTimeout(limit);
    };
    cancel = () => {
      stopTimers();
      request.abort();
    };
    const answer = await ask(request.signal);
    if (request.signal.aborted) return;
    stopTimers();
    const suggestion = answer.kind === "ok" ? answer.value : null;
    show(
      suggestion?.site_id === site && suggestion.step === step
        ? suggestion
        : null,
    );
  }

  return {
    current: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** `ready` once the list in front of the person is what Hum has now. */
    follow(next: Subject | null, ready: boolean) {
      if (next?.key !== subject?.key) {
        cancel();
        asked = false;
        show(null);
      }
      subject = next;
      if (!next || asked || !ready) return;
      asked = true;
      void write(next);
    },
  };
}

/** The suggestion's words around its links. */
export function suggestionLines(
  suggestion: FirstWeekSuggestion,
  { timeZone, now }: { timeZone: string; now: number },
) {
  const more = suggestion.total - suggestion.sources.length;
  const at = new Date(suggestion.written_at);
  const day = siteToday(at, timeZone);
  const time = siteClock(at, timeZone);
  return {
    text: firstWeekSuggestionText(suggestion),
    more:
      more > 0
        ? t("mobile.firstWeek.suggestion.more", {
            more: more.toLocaleString("en-US"),
          })
        : null,
    written:
      day === siteToday(new Date(now), timeZone)
        ? t("mobile.firstWeek.suggestion.today", { time })
        : t("mobile.firstWeek.suggestion.on", { day: dayLabel(day), time }),
  };
}
