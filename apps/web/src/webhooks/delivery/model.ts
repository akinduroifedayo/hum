import {
  isNotificationKind,
  type WebhookInstall,
  type WebhookLog,
  type WebhookLogRow,
  type WebhookResult,
  type WebhookTry,
} from "@hum/session";
import { ANY } from "../../audit/chip-menu.ts";
import { shortWhen } from "../../audit-model.ts";
import {
  type DeliveryRecordKind,
  type DeliveryRecordTarget,
  deliveryRecordKinds,
} from "../../delivery-log-api.ts";
import type { IconId } from "../../shell-model.ts";
import { webhookEventLabel } from "../../webhook-events.ts";
import {
  type WebhookLogFilters,
  type WebhookState,
  webhookResults,
} from "./api.ts";
import { webhookLogCopy as words } from "./copy.ts";
import { MAX_RESEND, type ResendState } from "./resend.ts";

export const NO_WEBHOOK_FILTERS: WebhookLogFilters = {
  results: [],
  webhookId: null,
};

export const isFiltered = ({ results, webhookId }: WebhookLogFilters) =>
  results.length > 0 || webhookId !== null;

/** Every delivery the webhook skipped, once `2 events skipped` no longer holds. */
export const allSkipped = ({
  skippedSinceOff,
  ...filters
}: WebhookLogFilters): WebhookLogFilters =>
  skippedSinceOff === undefined
    ? filters
    : { ...filters, results: ["skipped"] };

/** What the `Result` chip says, and the choices ticked in its menu. */
export function resultChip({ results, skippedSinceOff }: WebhookLogFilters): {
  value: string | null;
  ticked: readonly string[];
} {
  if (skippedSinceOff !== undefined)
    return { value: words.skippedSinceOff(skippedSinceOff), ticked: [] };
  if (results.length === 0) return { value: null, ticked: [ANY] };
  return {
    value: results.map((result) => words.result[result]()).join(", "),
    ticked: results,
  };
}

/** Picking every result is the same as picking none. */
export function toggleResult(
  results: readonly WebhookResult[],
  result: WebhookResult,
): WebhookResult[] {
  const next = webhookResults.filter(
    (r) => results.includes(r) !== (r === result),
  );
  return next.length === webhookResults.length ? [] : next;
}

// A row.

export function eventText(event: string): string {
  if (event === "test") return words.testEvent();
  return isNotificationKind(event)
    ? webhookEventLabel(event)
    : words.unknownEvent();
}

export function webhookName(row: { name: string; removed: boolean }): string {
  return row.removed ? words.removedWebhook(row.name) : row.name;
}

export const resultIcon: Record<WebhookResult, IconId> = {
  accepted: "check-circle",
  retry: "clock",
  failed: "warning",
  skipped: "ban",
};

type Answer = Pick<WebhookTry, "status" | "refusal"> & {
  outcome: WebhookTry["outcome"] | null;
};

export function answerText(
  answer: Answer,
  install: WebhookInstall,
): string | null {
  if (answer.outcome === null) return null;
  if (answer.outcome === "refused")
    return words.refusal(answer.refusal, install);
  if (answer.outcome === "no_answer" || answer.status === null)
    return words.noAnswer();
  return answer.outcome === "accepted"
    ? String(answer.status)
    : words.answered(answer.status);
}

export interface ResultView {
  result: WebhookResult;
  word: string;
  detail: string | null;
  tried: string | null;
}

export function emptyTriesText(row: WebhookLogRow): string {
  return row.possible_dispatch ? words.notRecorded() : words.noTries();
}

export function resultView(
  row: WebhookLogRow,
  install: WebhookInstall,
): ResultView {
  return {
    result: row.result,
    word:
      row.result === "retry" && row.attempts === 0
        ? row.possible_dispatch
          ? words.noOutcome()
          : words.waiting()
        : words.result[row.result](),
    detail:
      row.result === "skipped"
        ? words.skipped(row.skipped)
        : answerText(row, install),
    tried: row.attempts > 1 ? words.tried(row.attempts) : null,
  };
}

const opens = (table: string | null): table is DeliveryRecordKind =>
  (deliveryRecordKinds as readonly (string | null)[]).includes(table);

/** Null shows `—`. Only a record Hum's log links can open has a target. */
export function recordOf(
  row: WebhookLogRow,
): { label: string; target: DeliveryRecordTarget | null } | null {
  const label = row.record_table && words.record(row.record_table);
  if (!label) return null;
  return {
    label,
    target:
      row.record_id && opens(row.record_table)
        ? { kind: row.record_table, id: row.record_id }
        : null,
  };
}

/** Both times of an event made with no signal, else null. */
export function happenedText(
  row: WebhookLogRow,
  timeZone: string,
  now: Date,
): string | null {
  if (!row.made_at) return null;
  const happened = shortWhen(row.made_at, timeZone, now);
  const reached = shortWhen(row.reached_at, timeZone, now);
  return happened === reached ? null : words.happened(happened, reached);
}

export function tryText(entry: WebhookTry, time: string): string {
  if (!entry.manual) return words.tryAt(time);
  return entry.by_name
    ? words.tryBy(entry.by_name, time)
    : words.tryByHand(time);
}

// Sending again.

/** Why these can't be sent again now, in the words the button waits with. */
export function waitReason({
  rows,
  webhooks,
  online,
  readOnly,
  resend,
}: {
  rows: readonly Pick<WebhookLogRow, "webhook_id" | "name">[];
  webhooks: readonly WebhookState[];
  online: boolean;
  readOnly: boolean;
  resend: ResendState;
}): string | null {
  if (resend.kind === "unknown") return words.wait.unsettled();
  if (!online) return words.wait.offline();
  if (readOnly) return words.wait.readOnly();
  if (rows.length > MAX_RESEND) return words.wait.tooMany(MAX_RESEND);
  for (const { webhook_id } of rows) {
    const webhook = webhooks.find(({ id }) => id === webhook_id);
    if (webhook?.off) return words.wait.off(webhook.name, webhook.off);
  }
  return null;
}

interface ResendNotice {
  tone: "quiet" | "clear" | "warning";
  text: string;
  /** Deliveries to look at, each opened from the notice. */
  ids: readonly string[];
}

export function resendNotice(state: ResendState): ResendNotice | null {
  switch (state.kind) {
    case "idle":
    case "sending":
      return null;
    case "unknown":
      return {
        tone: "warning",
        text:
          state.why === "no_reply"
            ? words.noReply(state.ids.length)
            : words.unfinished(state.ids.length),
        ids: state.ids,
      };
    case "refused":
      return {
        tone: "warning",
        text:
          state.error === "webhook_off"
            ? words.refused.off()
            : state.error === "workspace_read_only"
              ? words.refused.readOnly()
              : state.error === "not_found"
                ? words.refused.gone()
                : state.error === "delivery_unavailable"
                  ? words.refused.unavailable()
                  : words.refused.other(),
        ids: [],
      };
    case "done": {
      const { sent, skipped, unreached = [], replayed } = state.answer;
      const refused = state.details.filter(
        ({ delivery }) => delivery.outcome !== "accepted",
      );
      const accepted = state.details.length - refused.length;
      const unread = sent.length - state.details.length;
      return {
        tone:
          refused.length + skipped.length + unreached.length + unread > 0
            ? "warning"
            : "clear",
        text: [
          sent.length > 0 &&
            (replayed
              ? words.alreadySent(sent.length)
              : words.sent(sent.length)),
          accepted > 0 && words.sentAccepted(accepted),
          refused.length > 0 && words.sentNotAccepted(refused.length),
          unread > 0 && words.sentUnread(unread),
          skipped.length > 0 && words.notSent(skipped.length),
          unreached.length > 0 && words.unreached(unreached.length),
        ]
          .filter(Boolean)
          .join(" "),
        ids: [
          ...refused.map(({ delivery }) => delivery.id),
          ...skipped,
          ...unreached,
        ],
      };
    }
  }
}

// The page's state. An answer to an older filter or refresh is dropped by `seq`.

interface WebhookLogState {
  filters: WebhookLogFilters;
  seq: number;
  status: "loading" | "loaded" | "failed" | "refused";
  rows: WebhookLogRow[];
  total: number;
  next: string | null;
  more: "idle" | "loading" | "failed";
  loadedAt: string | null;
  /** When the webhook of `skippedSinceOff` went off. Every row is from since then. */
  offSince: string | null;
  webhooks: WebhookState[];
  /** Hum refused a send because the workspace is read-only. Refresh asks again. */
  readOnly: boolean;
  chosen: ReadonlySet<string>;
}

type WebhookLogAction =
  | { type: "filters"; filters: WebhookLogFilters }
  | { type: "reload" }
  | { type: "loaded"; seq: number; page: WebhookLog; at: string }
  | { type: "failed"; seq: number }
  | { type: "refused" }
  | { type: "webhooks"; webhooks: WebhookState[] }
  | { type: "more" }
  | { type: "moreLoaded"; seq: number; page: WebhookLog }
  | { type: "moreFailed"; seq: number }
  | { type: "choose"; ids: readonly string[]; on: boolean }
  /** Rows read again after a send. Each keeps its place. */
  | { type: "rows"; rows: readonly WebhookLogRow[] }
  | { type: "readOnly" };

export function initialWebhookLog(filters: WebhookLogFilters): WebhookLogState {
  return {
    filters,
    seq: 0,
    status: "loading",
    rows: [],
    total: 0,
    next: null,
    more: "idle",
    loadedAt: null,
    offSince: null,
    webhooks: [],
    readOnly: false,
    chosen: new Set(),
  };
}

const load = (
  state: WebhookLogState,
  filters: WebhookLogFilters,
): WebhookLogState => ({
  ...initialWebhookLog(filters),
  seq: state.seq + 1,
  webhooks: state.webhooks,
});

/** The filters as the server's answer has them. An answer names no pause while the webhook is on. */
function counted(
  filters: WebhookLogFilters,
  { total, off_since }: WebhookLog,
): WebhookLogFilters {
  if (filters.skippedSinceOff === undefined) return filters;
  return off_since === null
    ? allSkipped(filters)
    : { ...filters, skippedSinceOff: total };
}

export function webhookLogReducer(
  state: WebhookLogState,
  action: WebhookLogAction,
): WebhookLogState {
  switch (action.type) {
    case "refused":
      return {
        ...initialWebhookLog(state.filters),
        seq: state.seq,
        status: "refused",
      };
    case "filters":
      return state.filters.webhookId === action.filters.webhookId &&
        state.filters.results.join() === action.filters.results.join() &&
        state.filters.skippedSinceOff === action.filters.skippedSinceOff
        ? state
        : load(state, action.filters);
    case "reload":
      return load(state, state.filters);
    case "webhooks": {
      if (state.status === "refused") return state;
      const next = { ...state, webhooks: action.webhooks };
      const { skippedSinceOff, webhookId } = state.filters;
      if (state.status !== "loaded" || skippedSinceOff === undefined)
        return next;
      const now = action.webhooks.find(({ id }) => id === webhookId);
      return (now?.off_since ?? null) === state.offSince
        ? next
        : load(next, state.filters);
    }
    case "loaded":
      return action.seq !== state.seq || state.status === "refused"
        ? state
        : {
            ...state,
            filters: counted(state.filters, action.page),
            offSince: action.page.off_since,
            status: "loaded",
            rows: action.page.deliveries,
            total: action.page.total,
            next: action.page.next,
            loadedAt: action.at,
          };
    case "failed":
      return action.seq !== state.seq || state.status === "refused"
        ? state
        : { ...state, status: "failed" };
    case "more":
      return { ...state, more: "loading" };
    case "moreLoaded": {
      if (action.seq !== state.seq || state.more !== "loading") return state;
      if (action.page.off_since !== state.offSince)
        return load(state, state.filters);
      const known = new Set(state.rows.map(({ id }) => id));
      return {
        ...state,
        filters: counted(state.filters, action.page),
        rows: [
          ...state.rows,
          ...action.page.deliveries.filter(({ id }) => !known.has(id)),
        ],
        total: action.page.total,
        next: action.page.next,
        more: "idle",
      };
    }
    case "moreFailed":
      return action.seq !== state.seq ? state : { ...state, more: "failed" };
    case "choose": {
      const chosen = new Set(state.chosen);
      for (const id of action.ids)
        if (action.on) chosen.add(id);
        else chosen.delete(id);
      return { ...state, chosen };
    }
    case "rows": {
      const fresh = new Map(action.rows.map((row) => [row.id, row]));
      return {
        ...state,
        rows: state.rows.map((row) => fresh.get(row.id) ?? row),
      };
    }
    case "readOnly":
      return { ...state, readOnly: true };
  }
}

type WebhookLogView =
  | "refused"
  | "loading"
  | "offline"
  | "failed"
  | "empty"
  | "noMatches"
  | "list";

export function webhookLogView(
  state: WebhookLogState,
  online: boolean,
): WebhookLogView {
  if (state.status === "refused") return "refused";
  if (state.status !== "loaded") return online ? state.status : "offline";
  if (state.rows.length > 0) return "list";
  return isFiltered(state.filters) ? "noMatches" : "empty";
}

/** The site's webhooks, then removed ones that still have rows here. */
export function webhookChoices(
  state: Pick<WebhookLogState, "webhooks" | "rows">,
): { id: string; name: string }[] {
  const choices = new Map(state.webhooks.map(({ id, name }) => [id, name]));
  for (const row of state.rows)
    if (!choices.has(row.webhook_id))
      choices.set(row.webhook_id, webhookName(row));
  return [...choices].map(([id, name]) => ({ id, name }));
}
