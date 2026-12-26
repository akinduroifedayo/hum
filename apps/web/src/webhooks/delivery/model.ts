import {
  isNotificationKind,
  notificationEventLabel,
  siteDay,
  type WebhookInstall,
  type WebhookLog,
  type WebhookLogRow,
  type WebhookResult,
  type WebhookTry,
} from "@hum/session";
import { clockText, shortWhen } from "../../audit-model.ts";
import {
  type DeliveryRecordKind,
  type DeliveryRecordTarget,
  deliveryRecordKinds,
} from "../../delivery-log-api.ts";
import type { IconId } from "../../shell-model.ts";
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
  since: null,
};

export const isFiltered = ({ results, webhookId, since }: WebhookLogFilters) =>
  results.length > 0 || webhookId !== null || since !== null;

/** `Since 14:05` today, `Since 22 Dec 14:05` on any other day. */
export function sinceLabel(since: string, timeZone: string, now: Date): string {
  const today = siteDay(since, timeZone, now).kind === "today";
  return words.since(
    today ? clockText(since, timeZone) : shortWhen(since, timeZone, now),
  );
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
    ? notificationEventLabel(event)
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

export function resultView(
  row: WebhookLogRow,
  install: WebhookInstall,
): ResultView {
  return {
    result: row.result,
    word:
      row.result === "retry" && row.attempts === 0
        ? words.waiting()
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
        state.filters.since === action.filters.since &&
        state.filters.results.join() === action.filters.results.join()
        ? state
        : load(state, action.filters);
    case "reload":
      return load(state, state.filters);
    case "webhooks":
      return state.status === "refused"
        ? state
        : { ...state, webhooks: action.webhooks };
    case "loaded":
      return action.seq !== state.seq || state.status === "refused"
        ? state
        : {
            ...state,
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
      const known = new Set(state.rows.map(({ id }) => id));
      return {
        ...state,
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
