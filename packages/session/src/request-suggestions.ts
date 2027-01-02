import { isObject } from "./parse.ts";
import { isUrgency, type Urgency, urgencies } from "./work-order-priority.ts";

export const MAX_SUGGESTION_REASON_LENGTH = 500;

export interface RequestSuggestion {
  id: string;
  request_id: string;
  request_version: number;
  urgency: { value: Urgency; reason: string } | null;
  duplicate: { work_order_id: string; reason: string } | null;
  related_request_id: string | null;
}

const id = (value: unknown): string | null => {
  return typeof value === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
};

const reason = (value: unknown): string | null => {
  if (typeof value !== "string" || value.includes("\0")) return null;
  const clean = value.trim();
  return clean && [...clean].length <= MAX_SUGGESTION_REASON_LENGTH
    ? clean
    : null;
};

/** Parse the known fields from the configured AI destination. A missing or
 * ungrounded answer leaves the manual triage actions available. */
export function urgencySuggestionOf(
  value: unknown,
): RequestSuggestion["urgency"] {
  if (!isObject(value) || !isUrgency(value.value)) return null;
  const why = reason(value.reason);
  return why ? { value: value.value, reason: why } : null;
}

export function requestSuggestionOf(value: unknown): RequestSuggestion | null {
  if (!isObject(value)) return null;
  const proposal = id(value.id);
  const request = id(value.request_id);
  if (
    !proposal ||
    !request ||
    typeof value.request_version !== "number" ||
    !Number.isInteger(value.request_version) ||
    value.request_version < 1
  )
    return null;
  const urgency = urgencySuggestionOf(value.urgency);
  const workOrder =
    isObject(value.duplicate) && id(value.duplicate.work_order_id);
  const duplicateReason =
    isObject(value.duplicate) && reason(value.duplicate.reason);
  const duplicate =
    workOrder && duplicateReason
      ? { work_order_id: workOrder, reason: duplicateReason }
      : null;
  if (!urgency && !duplicate) return null;
  return {
    id: proposal,
    request_id: request,
    request_version: value.request_version,
    urgency,
    duplicate,
    related_request_id: duplicate ? id(value.related_request_id) : null,
  };
}

/** Keep arrival order between equal urgencies and when Hum had no suggestion. */
export function bySuggestedUrgency<T extends { id: string }>(
  rows: readonly T[],
  suggestions: Readonly<Record<string, RequestSuggestion | null | undefined>>,
): T[] {
  const rank = (row: T) => {
    const urgency = suggestions[row.id]?.urgency?.value;
    return urgency ? urgencies.indexOf(urgency) : urgencies.length;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

/** What one read of a saved suggestion came to. `failed`: nobody can say. */
export type SuggestionAnswer =
  | "failed"
  | { suggestion: RequestSuggestion | null };

export interface SuggestionReader {
  /** The waiting requests on screen. Saved suggestions are reused. */
  want(ids: readonly string[]): void;
  /** Hum may be asked, or not. Nothing is shown until it has said so again. */
  connect(online: boolean): void;
  /** The records were read again, so the suggestions are due a look too. */
  check(): void;
  /** Whoever held the phone was away: show nothing until Hum has answered. */
  resume(): void;
  /** What may be shown, and may fill in a form, now. */
  shown(): Readonly<Record<string, RequestSuggestion>>;
}

/**
 * Hum's suggestions for waiting requests, kept only while Hum still gives
 * them (#1800). A saved one never changes, but an Admin can switch them off
 * for the whole site, and then every read answers none. So one read speaks
 * for all: each check asks again for one that is kept, and the rest come and
 * go with its answer. An answer to a question from before the latest check
 * can't bring them back.
 */
export function suggestionReader(
  ask: (id: string) => Promise<SuggestionAnswer>,
  changed: () => void,
): SuggestionReader {
  const kept = new Map<string, RequestSuggestion>();
  const empty = new Map<string, number>();
  const reading = new Set<string>();
  let wanted: readonly string[] = [];
  let online = false;
  let given = false;
  let checks = 0;
  let checking = false;
  let due = false;
  let retry = 0;

  const held = () => wanted.filter((id) => kept.has(id));
  const readAlready = (id: string) =>
    kept.has(id) || empty.get(id) === retry || reading.has(id);
  const allow = (next: boolean) => {
    if (given === next) return;
    given = next;
    changed();
  };
  const fill = () => {
    // While they are withdrawn, one that is kept says when they are back.
    if (!online || checking || (!given && held().length > 0)) return;
    const missing = wanted.filter((id) => !readAlready(id));
    const read = async () => {
      for (let id = missing.shift(); id; id = missing.shift()) {
        if (!online || checking || (!given && held().length > 0)) return;
        if (!wanted.includes(id) || readAlready(id)) continue;
        const asked = checks;
        const attempt = retry;
        reading.add(id);
        const answer = await ask(id);
        reading.delete(id);
        if (asked !== checks || attempt !== retry) {
          // A newer check or connection superseded this read.
          fill();
          return;
        }
        // Read again with the next check.
        if (answer === "failed") return;
        if (!answer.suggestion) {
          empty.set(id, retry);
          continue;
        }
        empty.delete(id);
        kept.set(id, answer.suggestion);
        if (given) changed();
        else allow(true);
      }
    };
    // A few at a time: Hum may have to ask its AI for each.
    for (let i = reading.size; i < 3; i += 1) void read();
  };
  const check = () => {
    if (!online) return;
    if (checking) {
      due = true;
      return;
    }
    if (held().length > 0) {
      void look();
    } else {
      // Without a saved suggestion to check, try the empty reads again.
      if (empty.size > 0) retry += 1;
      fill();
    }
  };
  const look = async () => {
    checking = true;
    due = false;
    checks += 1;
    const mine = checks;
    let now = false;
    // A second one, as the first request may have been decided meanwhile.
    for (const id of held().slice(0, 2)) {
      const answer = await ask(id);
      if (mine !== checks) return;
      now = answer !== "failed" && answer.suggestion !== null;
      if (now || answer === "failed") break;
      allow(false);
      // Asked last from now on.
      wanted = [...wanted.filter((other) => other !== id), id];
    }
    checking = false;
    // If suggestions went away, empty reads may become eligible when they return.
    if (!now) retry += 1;
    allow(now);
    if (due) check();
    else {
      // A saved answer can come back even if another request was read while
      // suggestions were off. Rotate through those empty reads one per check.
      if (now) {
        for (const [id, attempt] of empty) {
          if (attempt !== retry || !wanted.includes(id)) continue;
          empty.delete(id);
          break;
        }
      }
      fill();
    }
  };
  const doubt = () => {
    checks += 1;
    retry += 1;
    checking = false;
    allow(false);
  };
  return {
    want(ids) {
      const order = wanted.filter((id) => ids.includes(id));
      wanted = [...order, ...ids.filter((id) => !order.includes(id))];
      fill();
    },
    connect(next) {
      if (online === next) return;
      online = next;
      doubt();
      check();
    },
    check,
    resume() {
      if (!online) return;
      doubt();
      check();
    },
    shown() {
      return given
        ? Object.fromEntries(
            held().map((id) => [id, kept.get(id) as RequestSuggestion]),
          )
        : {};
    },
  };
}

/**
 * The person's decision as it goes to Hum, beside the suggestion on screen.
 * `own` is the urgency or the work order they picked themselves, if they did.
 */
export function decidedOn<D extends { kind: string }>(
  decision: D,
  suggestion: RequestSuggestion | null | undefined,
  own: string | null,
): D & { suggestion_id?: string; own_choice?: true } {
  if (!suggestion) return decision;
  const filled =
    decision.kind === "approve"
      ? suggestion.urgency?.value
      : decision.kind === "merge"
        ? suggestion.duplicate?.work_order_id
        : undefined;
  return {
    ...decision,
    suggestion_id: suggestion.id,
    ...(own !== null && own === filled ? { own_choice: true as const } : {}),
  };
}
