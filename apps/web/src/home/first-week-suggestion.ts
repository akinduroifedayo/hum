import { t } from "@hum/i18n/web";
import {
  type FirstWeekStep,
  type FirstWeekSuggestion,
  firstWeekProgress,
  firstWeekSuggestionText,
  siteClock,
} from "@hum/session";
import type { FirstWeekApi } from "../first-week-api.ts";
import { type At, dayOf, number } from "./first-week-model.ts";
import { type FirstWeekState, firstWeekPanel } from "./first-week-store.ts";

/** A site with AI off answers sooner than this, so it never shows bars that mean nothing. */
const BARS_AFTER_MS = 300;
const GIVE_UP_MS = 3_000;

/** What the next step's suggestion would be about. */
export interface SuggestionSubject {
  site: string;
  step: FirstWeekStep;
  /** Changes with the step's own counts, and in a restored or copied Hum. */
  key: string;
}

/** Null where Hum has no fact to offer, and on a list that may be out of date. */
export function suggestionSubject(
  state: FirstWeekState,
  { siteId, online }: { siteId: string; online: boolean },
): SuggestionSubject | null {
  const { list, failed } = state;
  if (!list || !online || failed || firstWeekPanel(state, siteId) !== "list")
    return null;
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

/**
 * The suggestion while Home is open. It asks about each subject once the list
 * was read, and checks with Hum each time the list is read again, whatever is
 * showing: AI may be on or off by now, or other records may make up the same
 * counts. Hum asks the AI again only when something it was asked about has
 * changed, so a check costs nothing while nothing has.
 *
 * An answer that takes over three seconds isn't shown. Hum keeps it for the
 * next check. Only the first question about a subject shows bars, so a check
 * never moves the page under someone reading.
 */
export function createFirstWeekWriting(
  api: Pick<FirstWeekApi, "suggest">,
  /** The same call as a check makes it: Hum may leave a failing AI alone. */
  automatic: Pick<FirstWeekApi, "suggest"> = api,
  recheckOwnership?: (readAt: Date) => void,
) {
  const listeners = new Set<() => void>();
  let shown: FirstWeekSuggestion | "waiting" | null = null;
  let subject: SuggestionSubject | null = null;
  /** The read of the list it last asked after; null before it has asked. */
  let askedAt: Date | null = null;
  /** The read a list is from that can't be asked about: from before Home opened, or before it was out of date. */
  let oldRead: Date | null | undefined;
  /** The subject's first question is over, answered or not. */
  let settled = false;
  let request: AbortController | null = null;
  /** The clock of the wait under way. A newer question takes the wait over and doesn't restart it. */
  let wait: { stop: () => void } | null = null;

  function show(next: typeof shown) {
    if (next === shown) return;
    shown = next;
    for (const listener of listeners) listener();
  }

  /** Ends the wait. An answer still on its way no longer counts. */
  function finish() {
    wait?.stop();
    wait = null;
    request?.abort();
    request = null;
    settled = true;
  }

  function startWait() {
    const bars = settled
      ? undefined
      : setTimeout(() => show("waiting"), BARS_AFTER_MS);
    const limit = setTimeout(() => {
      finish();
      show(null);
    }, GIVE_UP_MS);
    return {
      stop() {
        clearTimeout(bars);
        clearTimeout(limit);
      },
    };
  }

  async function ask({ site, step }: SuggestionSubject, readAt: Date) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    wait ??= startWait();
    const answer = await (settled ? automatic : api).suggest(signal);
    if (signal.aborted) return;
    finish();
    if (
      !answer.ok &&
      (answer.error.error === "not_found" ||
        (answer.error.error === "server_error" && answer.error.status === 404))
    ) {
      show(null);
      recheckOwnership?.(readAt);
      return;
    }
    const suggestion = answer.ok ? answer.value : null;
    if (suggestion?.site_id !== site || suggestion.step !== step) show(null);
    else if (JSON.stringify(suggestion) !== JSON.stringify(shown))
      show(suggestion);
  }

  function drop() {
    finish();
    settled = false;
    subject = null;
    askedAt = null;
    show(null);
  }

  return {
    current: () => shown,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    follow(
      next: SuggestionSubject | null,
      {
        readAt,
        reading,
        saving,
        ownershipOnly,
      }: Pick<
        FirstWeekState,
        "readAt" | "reading" | "saving" | "ownershipOnly"
      >,
    ) {
      if (oldRead === undefined || !next) oldRead = readAt;
      if (next?.key !== subject?.key) drop();
      subject = next;
      if (!next || reading || saving || readAt === oldRead) return;
      if (!readAt || ownershipOnly || askedAt === readAt) return;
      askedAt = readAt;
      void ask(next, readAt);
    },
    stop: drop,
  };
}

/** `Today, 07:58`, by the site's clock. */
function writtenText(at: string, context: At): string {
  const time = siteClock(new Date(at), context.timeZone);
  const day = dayOf(at, context);
  return day === null
    ? t("web.firstWeek.suggestion.today", { time })
    : t("web.firstWeek.suggestion.on", { day, time });
}

/** The suggestion's words around its links. */
export function suggestionLines(suggestion: FirstWeekSuggestion, context: At) {
  const more = suggestion.total - suggestion.sources.length;
  return {
    text: firstWeekSuggestionText(suggestion),
    more:
      more > 0
        ? t("web.firstWeek.suggestion.more", { more: number(more) })
        : null,
    written: writtenText(suggestion.written_at, context),
  };
}
