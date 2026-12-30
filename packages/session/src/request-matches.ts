import { t } from "@hum/i18n/session";
import { isRecordId } from "./labels.ts";
import { isObject, list, object, str, unreadable } from "./parse.ts";
import type { SiteRequest } from "./requests.ts";
import { requestDescriptionProblem } from "./requests.ts";
import { siteRequestOf } from "./triage.ts";

/**
 * Open requests like the one a staff member is writing (M6.5 C, #1693). The
 * server answers only what the person may already read, so a list here is
 * complete as far as they may know: never say that more exist.
 */
export interface RequestMatch {
  id: string;
  description: string;
  sent_at: string;
}

export interface MatchDraft {
  description: string;
  /** The id the draft sends under, so a send whose answer was lost never matches itself. */
  draft_id: string | null;
}

export function parseMatchDraft(body: unknown): MatchDraft | null {
  if (
    !isObject(body) ||
    Object.keys(body).some((k) => k !== "description" && k !== "draft_id")
  )
    return null;
  const { description, draft_id = null } = body;
  if (
    typeof description !== "string" ||
    requestDescriptionProblem(description) !== null ||
    (draft_id !== null && !isRecordId(draft_id))
  )
    return null;
  return {
    description: description.trim(),
    draft_id: draft_id?.toLowerCase() ?? null,
  };
}

export function requestMatchesOf(body: unknown): RequestMatch[] {
  return list(object(body, "matches").matches, "matches").map((value) => {
    const { id, description, sent_at } = object(value, "match");
    if (!isRecordId(id) || Number.isNaN(Date.parse(str(sent_at, "sent_at"))))
      return unreadable("match");
    return {
      id,
      description: str(description, "description"),
      sent_at: str(sent_at, "sent_at"),
    };
  });
}

/** The words two requests are compared by: four letters or digits or more. */
export const matchWords = (text: string): Set<string> =>
  new Set(
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{4,}/gu) ?? [],
  );

/** How many of those words two requests share before they count as alike. */
export const MATCH_WORDS_SHARED = 2;

export interface MatchLookup {
  /** The draft's words changed. Never waits, and never holds up a send. */
  typed(text: string): void;
  /** Asks again for the same words, as on return from an opened match. */
  again(): void;
  /** The connection went, which clears what was shown, or came back, which asks. */
  online(is: boolean): void;
  /** The form closed or sent: nothing is shown after this. */
  stop(): void;
}

/**
 * Looks for matches as the person types, on web and phones. It asks at once
 * for the first words that could match, so words put in whole don't wait, and
 * then once typing pauses. What was shown goes as soon as the words change or
 * the connection does, and with a refusal (null) or a failed ask, so a match
 * always answers the draft as it is and nothing outlives lost access.
 */
export function createMatchLookup({
  ask,
  show,
  waitMs = 400,
}: {
  ask: (description: string) => Promise<readonly RequestMatch[] | null>;
  show: (matches: readonly RequestMatch[]) => void;
  waitMs?: number;
}): MatchLookup {
  let words = "";
  /** The words the last ask was for, until they change. */
  let asked: string | null = null;
  let run = 0;
  let stopped = false;
  let connected = true;
  let showing = false;
  let pause: ReturnType<typeof setTimeout> | undefined;

  const look = async () => {
    run += 1;
    const mine = run;
    asked = words;
    const found = await ask(words).catch(() => null);
    if (mine !== run) return;
    showing = found !== null && found.length > 0;
    show(found ?? []);
  };
  const rest = () => {
    clearTimeout(pause);
    pause = undefined;
  };
  const drop = () => {
    // An answer already on its way is for words since changed.
    run += 1;
    asked = null;
    if (showing && !stopped) show([]);
    showing = false;
  };

  return {
    typed(text) {
      const next =
        requestDescriptionProblem(text) === null &&
        matchWords(text).size >= MATCH_WORDS_SHARED
          ? text.trim()
          : "";
      if (stopped || next === words) return;
      drop();
      words = next;
      if (!words || !connected) return rest();
      if (pause === undefined) void look();
      clearTimeout(pause);
      pause = setTimeout(() => {
        pause = undefined;
        if (asked !== words) void look();
      }, waitMs);
    },
    again() {
      if (!stopped && connected && words) void look();
    },
    online(is) {
      if (stopped || is === connected) return;
      connected = is;
      rest();
      drop();
      if (is && words) void look();
    },
    stop() {
      stopped = true;
      rest();
      drop();
    },
  };
}

/** The request an answer holds (`GET /api/sites/:siteId/requests/:id`). */
export function openedRequestOf(body: unknown): SiteRequest {
  return (
    siteRequestOf(object(body, "request").request) ?? unreadable("request")
  );
}

/** What a read came to. `gone` covers refused, decided and never there alike. */
export type MatchAnswer<T> =
  | { kind: "ok"; value: T }
  | { kind: "gone" }
  | { kind: "failed" };

export type SimilarLoad<T> =
  | { kind: "loading" }
  | { kind: "ready"; value: T }
  | { kind: "gone" }
  | { kind: "failed" };

/** What `View similar requests` shows over the draft, on web and phones. */
export type SimilarView<Request> =
  | { at: "list"; load: SimilarLoad<readonly RequestMatch[]> }
  | { at: "request"; id: string; load: SimilarLoad<Request> };

export interface SimilarRequests {
  open(): void;
  read(id: string): void;
  /** From a request to the list, which is asked for again. */
  back(): void;
  retry(): void;
  close(): void;
}

/**
 * The list and the request opened from it. Each page is read as it opens and
 * shows nothing before the answer, so access lost since the link appeared
 * shows no row. It never touches the draft: the form stays as it is beneath.
 */
export function createSimilarRequests<Request>({
  list,
  read,
  show,
}: {
  list: () => Promise<MatchAnswer<readonly RequestMatch[]>>;
  read: (id: string) => Promise<MatchAnswer<Request>>;
  show: (view: SimilarView<Request> | null) => void;
}): SimilarRequests {
  let run = 0;
  let id: string | null = null;
  let shut = true;

  const load = async <T>(
    ask: () => Promise<MatchAnswer<T>>,
    place: (load: SimilarLoad<T>) => SimilarView<Request>,
    empty: (value: T) => boolean = () => false,
  ) => {
    shut = false;
    run += 1;
    const mine = run;
    show(place({ kind: "loading" }));
    const answer = await ask().catch(() => ({ kind: "failed" }) as const);
    if (mine !== run) return;
    show(
      place(
        answer.kind !== "ok"
          ? answer
          : empty(answer.value)
            ? { kind: "gone" }
            : { kind: "ready", value: answer.value },
      ),
    );
  };
  const open = () => {
    id = null;
    void load(
      list,
      (of) => ({ at: "list", load: of }),
      (rows) => rows.length === 0,
    );
  };
  const openRequest = (of: string) => {
    id = of;
    void load(
      () => read(of),
      (request) => ({ at: "request", id: of, load: request }),
    );
  };
  return {
    open,
    read: openRequest,
    back: open,
    retry() {
      if (shut) return;
      if (id === null) open();
      else openRequest(id);
    },
    close() {
      shut = true;
      run += 1;
      show(null);
    },
  };
}

/** The words of the link and what it opens, the same on web and phones. */
export const similarRequestsCopy = {
  view: t("session.similarRequests.view"),
  title: t("session.similarRequests.title"),
  request: t("session.similarRequests.request"),
  backToReport: t("session.similarRequests.backToReport"),
  /** The phone back control's name for the form. */
  report: t("session.similarRequests.report"),
  backToList: t("session.similarRequests.backToList"),
  loadingList: t("session.similarRequests.loadingList"),
  loadingRequest: t("session.similarRequests.loadingRequest"),
  none: t("session.similarRequests.none"),
  unavailable: t("session.similarRequests.unavailable"),
  kept: t("session.similarRequests.kept"),
  listFailed: t("session.similarRequests.listFailed"),
  requestFailed: t("session.similarRequests.requestFailed"),
  failedBody: t("session.similarRequests.failedBody"),
  tryAgain: t("session.similarRequests.tryAgain"),
  connect: t("session.similarRequests.connect"),
  sent: (at: string) => t("session.similarRequests.sent", { at }),
};
