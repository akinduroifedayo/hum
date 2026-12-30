import { t } from "@hum/i18n/mobile";
import {
  type AiSettingsView,
  dayLabel,
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  firstWeekProgress,
  firstWeekSuggestionText,
  siteClock,
  siteToday,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import type { FirstWeekApi } from "./api.ts";
import type { HeldSuggestion } from "./saved.ts";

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

export interface ShownSuggestion {
  suggestion: FirstWeekSuggestion;
  /** When this phone got it, in ms since the epoch. */
  fetchedAt: number;
  /** Hum can't be reached, so nothing newer can come. */
  old: boolean;
}

/** The AI's suggestion, for Today's card and the page of all six alike. */
export interface FirstWeekWriting {
  current(): ShownSuggestion | "waiting" | null;
  subscribe(listener: () => void): () => void;
}

/**
 * Holds the last suggestion and asks for the next one, once a visit for each
 * subject (#1522), and again once a sync or a lost connection may have changed
 * what the same counts are made of. What is held shows only on the list it was
 * written about. An answer after three seconds is neither shown nor kept, so
 * the page never moves under someone reading.
 *
 * Only the first ask after the person opens the list is theirs, so the AI is
 * tried at once. Hum may leave an AI that just failed alone for the others.
 */
export function firstWeekWriting({
  ask,
  now,
  refused,
  saved,
}: {
  ask: FirstWeekApi["suggest"];
  now: () => number;
  /** Why Hum refused an ask that wasn't over yet. */
  refused: (error: string) => void;
  saved: {
    held(): HeldSuggestion | null;
    saveHeld(held: HeldSuggestion | null): void;
  };
}) {
  const listeners = new Set<() => void>();
  let held = saved.held();
  let shown: ReturnType<FirstWeekWriting["current"]> = null;
  let subject: Subject | null = null;
  let old = true;
  let bars = false;
  /** The last ask had no answer, so what is held shows only offline. */
  let unconfirmed = false;
  /** The site where this phone knows the feature is off. */
  let off: string | null = null;
  /** The subjects asked about in this visit. */
  const asked = new Set<string>();
  /** The person opened the list, and that ask isn't over yet. */
  let opened = false;
  /** Syncs that changed what a step counts, and how many the list has in it. */
  let changes = 0;
  let readFrom = 0;
  /** It was in front of the person when a sync did, and a read is coming. */
  let reading = false;
  /** Other records may make up the same counts, so ask again once it is read. */
  let recheck = false;
  let cancel = () => {};

  const update = () => {
    const fits =
      held !== null &&
      held.key === subject?.key &&
      (!held.unread || reading) &&
      (old || !unconfirmed);
    const next =
      held && fits
        ? { suggestion: held.suggestion, fetchedAt: held.fetchedAt, old }
        : bars
          ? "waiting"
          : null;
    if (JSON.stringify(next) === JSON.stringify(shown)) return;
    shown = next;
    for (const listener of listeners) listener();
  };
  const hold = (next: HeldSuggestion | null) => {
    if (next === held) return;
    held = next;
    saved.saveHeld(held);
  };

  async function write({ site, step, key }: Subject) {
    const request = new AbortController();
    const since = now();
    const stop = () => {
      clearTimeout(wait);
      clearTimeout(limit);
      bars = false;
      request.abort();
    };
    const wait = setTimeout(() => {
      bars = true;
      update();
    }, BARS_AFTER_MS);
    const limit = setTimeout(() => {
      stop();
      opened = false;
      unconfirmed = true;
      update();
    }, GIVE_UP_MS);
    cancel = stop;
    const answer = await ask(request.signal, !opened);
    if (request.signal.aborted) return;
    stop();
    opened = false;
    // A phone that slept stops its timers, not the clock.
    unconfirmed = answer.kind === "unreachable" || now() - since >= GIVE_UP_MS;
    if (!unconfirmed) {
      const value = answer.kind === "ok" ? answer.value : null;
      hold(
        value?.site_id === site && value.step === step
          ? {
              key,
              suggestion: value,
              fetchedAt: now(),
              unread: changes !== readFrom,
            }
          : null,
      );
    }
    update();
    if (answer.kind === "refused") refused(answer.error.error);
  }

  return {
    current: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** The list came in front of the person: they opened it, or came back to Hum with it still open. */
    visit(how: "opened" | "returned") {
      if (how === "opened") opened = true;
      cancel();
      asked.clear();
      reading = false;
      unconfirmed = false;
      update();
    },
    /** `ready` once the list in front of the person is what Hum has now. */
    follow(next: Subject | null, state: { old: boolean; ready: boolean }) {
      if (next?.key !== subject?.key || state.old) cancel();
      subject = next;
      old = state.old;
      if (old) {
        // A connection that comes back asks by itself.
        if (asked.size > 0) opened = false;
        reading = false;
        recheck = true;
      }
      update();
      if (!next || !state.ready || off === next.site || asked.has(next.key))
        return;
      asked.add(next.key);
      cancel();
      void write(next);
    },
    /** A sync changed what the steps count. */
    changed(inFront: boolean) {
      changes += 1;
      recheck = true;
      reading = inFront;
      if (held && !held.unread) hold({ ...held, unread: true });
      update();
    },
    /** Hum's answers are for the access they had, so ask for the one they have now. */
    accessChanged() {
      asked.clear();
    },
    readStarts() {
      readFrom = changes;
    },
    /** What Hum's own list is about now. */
    read(next: Subject | null) {
      if (held?.key !== next?.key) hold(null);
      if (changes !== readFrom) return;
      reading = false;
      if (held?.unread) hold({ ...held, unread: false });
      if (recheck) asked.clear();
      recheck = false;
    },
    isOffAt: (site: string) => off === site,
    /** Off at `site`, it takes what is held and asks for no more there. */
    setOff(site: string, next: boolean) {
      if (next) off = site;
      else if (off === site) off = null;
      if (next) this.drop();
    },
    /** Takes it off the phone. */
    drop() {
      cancel();
      hold(null);
      update();
    },
    openedAt(site: string) {
      if (held && held.suggestion.site_id !== site) this.drop();
    },
    close() {
      cancel();
      subject = null;
      update();
    },
  };
}

/** Whether each AI feature the list uses would answer, from AI settings. */
export interface AiNow {
  site: string;
  suggestions: boolean;
  askHum: boolean;
}
export const aiNow = ({
  site_id,
  status,
  features,
}: Pick<AiSettingsView, "site_id" | "status" | "features">): AiNow => ({
  site: site_id,
  suggestions:
    status.kind === "ready" && features.first_week_suggestions === true,
  askHum: status.kind === "ready" && features.ask_hum,
});

/**
 * False once a change Hum doesn't have yet can alter what the suggestion says:
 * any asset where it counts assets, and an asset it names where it counts PMs.
 */
export const stillFits = (
  { step, assets: named }: FirstWeekSuggestion,
  assets: readonly { id: string; sync: SyncState }[],
): boolean =>
  !assets.some(
    ({ id, sync }) =>
      sync !== "synced" &&
      (step === "labels" || named.some((each) => each.id === id)),
  );

/** The suggestion's words around its links. */
export function suggestionLines(
  { suggestion, fetchedAt, old }: ShownSuggestion,
  { timeZone, now }: { timeZone: string; now: number },
) {
  const more = suggestion.total - suggestion.sources.length;
  const today = siteToday(new Date(now), timeZone);
  const at = (when: Date) => {
    const day = siteToday(when, timeZone);
    const time = siteClock(when, timeZone);
    return day === today
      ? {
          alone: t("mobile.firstWeek.suggestion.today", { time }),
          within: t("mobile.firstWeek.suggestion.todayWithin", { time }),
        }
      : {
          alone: t("mobile.firstWeek.suggestion.on", {
            day: dayLabel(day),
            time,
          }),
          within: t("mobile.firstWeek.suggestion.on", {
            day: dayLabel(day),
            time,
          }),
        };
  };
  const written = at(new Date(suggestion.written_at));
  const fetched = at(new Date(fetchedAt)).within;
  return {
    text: firstWeekSuggestionText(suggestion),
    more:
      more > 0
        ? t("mobile.firstWeek.suggestion.more", {
            more: more.toLocaleString("en-US"),
          })
        : null,
    written: !old
      ? written.alone
      : written.within === fetched
        ? t("mobile.firstWeek.suggestion.fetchedThen", { at: fetched })
        : t("mobile.firstWeek.suggestion.fetchedLater", {
            written: written.within,
            fetched,
          }),
  };
}
