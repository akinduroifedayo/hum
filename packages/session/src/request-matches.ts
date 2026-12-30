import { isRecordId } from "./labels.ts";
import { isObject, list, object, str, unreadable } from "./parse.ts";
import { requestDescriptionProblem } from "./requests.ts";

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

export interface MatchLookup {
  /** The draft's words changed. Never waits, and never holds up a send. */
  typed(text: string): void;
  /** Asks again for the same words, as on return from an opened match. */
  again(): void;
  /** The form closed or sent: nothing is shown after this. */
  stop(): void;
}

/**
 * Looks for matches as the person types, on web and phones. A refusal (null)
 * or a failed ask clears what was shown, so nothing outlives lost access.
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
  let run = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const look = async () => {
    run += 1;
    const mine = run;
    const found = await ask(words).catch(() => null);
    if (mine === run) show(found ?? []);
  };
  const cancel = () => {
    clearTimeout(timer);
    // An answer already on its way is for words since changed.
    run += 1;
  };

  return {
    typed(text) {
      const next = requestDescriptionProblem(text) === null ? text.trim() : "";
      if (stopped || next === words) return;
      cancel();
      words = next;
      if (words) timer = setTimeout(look, waitMs);
      else show([]);
    },
    again() {
      if (stopped || !words) return;
      cancel();
      void look();
    },
    stop() {
      stopped = true;
      cancel();
    },
  };
}
