import type {
  WebhookLog,
  WebhookLogDetail,
  WebhookLogRow,
  WebhookResend,
  WebhookResent,
  WebhookResult,
  WebhookTry,
  WebhookView,
} from "@hum/session";
import * as api from "../../api-call.ts";

/** The webhook delivery log's own reads and its one write (#1499, Webhook rules 6 and 8). */

export const webhookResults = [
  "accepted",
  "retry",
  "failed",
  "skipped",
] as const satisfies readonly WebhookResult[];

export interface WebhookLogFilters {
  /** Any of these, or every one when empty. */
  results: readonly WebhookResult[];
  webhookId: string | null;
  /**
   * How many `webhookId` skipped since it went off, as the server last said,
   * when the log is open on `2 events skipped`. `results` is then empty.
   */
  skippedSinceOff?: number;
}

/** What this page needs of a webhook. Its address is never kept here. */
export interface WebhookState {
  id: string;
  name: string;
  off: NonNullable<WebhookView["off"]>["reason"] | null;
  off_since: string | null;
}

const errors = [
  "signed_out",
  "session_ended",
  "forbidden",
  "role_refused",
  "not_found",
  "bad_request",
  "intent_conflict",
  "webhook_off",
  "workspace_read_only",
  "delivery_unavailable",
] as const;
export type WebhookLogError = { error: (typeof errors)[number] };
export type WebhookLogFailure = api.Failure<WebhookLogError>;
export type WebhookLogResult<T> = api.Result<T, WebhookLogError>;

export interface WebhookLogApi {
  list(
    siteId: string,
    filters: WebhookLogFilters,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<WebhookLogResult<WebhookLog>>;
  detail(
    siteId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<WebhookLogResult<WebhookLogDetail>>;
  webhooks(
    siteId: string,
    signal?: AbortSignal,
  ): Promise<WebhookLogResult<WebhookState[]>>;
  resend(
    siteId: string,
    body: WebhookResend,
  ): Promise<WebhookLogResult<WebhookResent>>;
}

type Fields = Record<string, unknown>;

function fields(v: unknown): Fields {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new Error("bad webhook log answer");
  return v as Fields;
}
function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("bad webhook log text");
  return v;
}
const textOrNull = (v: unknown) =>
  v === null || v === undefined ? null : text(v);
function whole(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("bad webhook log number");
  return v;
}
function oneOf<T extends string>(list: readonly T[], v: unknown): T {
  const found = list.find((item) => item === v);
  if (found === undefined) throw new Error("bad webhook log word");
  return found;
}
function listOf<T>(v: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(v)) throw new Error("bad webhook log list");
  return v.map(parse);
}

const outcomes = ["accepted", "not_accepted", "no_answer", "refused"] as const;
const statusOf = (v: unknown) =>
  v === null || v === undefined ? null : whole(v);

function parseRow(v: unknown): WebhookLogRow {
  const row = fields(v);
  return {
    id: text(row.id),
    webhook_id: text(row.webhook_id),
    name: text(row.name),
    removed: row.removed === true,
    event: text(row.event),
    record_table: textOrNull(row.record_table),
    record_id: textOrNull(row.record_id),
    created_at: text(row.created_at),
    made_at: textOrNull(row.made_at),
    reached_at: text(row.reached_at),
    result: oneOf(webhookResults, row.result),
    skipped: textOrNull(row.skipped),
    attempts: whole(row.attempts),
    ...(row.possible_dispatch === true && { possible_dispatch: true as const }),
    next_try: textOrNull(row.next_try),
    outcome:
      row.outcome === null || row.outcome === undefined
        ? null
        : oneOf(outcomes, row.outcome),
    status: statusOf(row.status),
    refusal: textOrNull(row.refusal),
  };
}

function parseTry(v: unknown): WebhookTry {
  const entry = fields(v);
  return {
    at: text(entry.at),
    outcome: oneOf(outcomes, entry.outcome),
    status: statusOf(entry.status),
    refusal: textOrNull(entry.refusal),
    manual: entry.manual === true,
    by_name: textOrNull(entry.by_name),
  };
}

function parseLog(v: unknown): WebhookLog {
  const log = fields(v);
  return {
    deliveries: listOf(log.deliveries, parseRow),
    total: whole(log.total),
    skipped_count: whole(log.skipped_count),
    off_since: textOrNull(log.off_since),
    next: textOrNull(log.next),
  };
}

function parseDetail(v: unknown): WebhookLogDetail {
  const detail = fields(v);
  return {
    delivery: parseRow(detail.delivery),
    tries: listOf(detail.tries, parseTry),
  };
}

function parseWebhook(v: unknown): WebhookState {
  const webhook = fields(v);
  const off = webhook.off === null ? null : fields(webhook.off);
  return {
    id: text(webhook.id),
    name: text(webhook.name),
    off: off && oneOf(["restore", "paused", "failures"] as const, off.reason),
    off_since: off && text(off.since),
  };
}

function parseResent(v: unknown): WebhookResent {
  const answer = fields(v);
  return {
    sent: listOf(answer.sent, text),
    skipped: listOf(answer.skipped, text),
    ...(answer.unreached !== undefined && {
      unreached: listOf(answer.unreached, text),
    }),
    replayed: answer.replayed === true,
  };
}

function parseError(body: unknown): WebhookLogError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const error = errors.find((known) => known === body.error);
  return error ? { error } : null;
}

export function createWebhookLogApi(
  fetchImpl: api.Fetch = api.humFetch,
): WebhookLogApi {
  const call = api.createCaller(fetchImpl, parseError);
  const base = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/webhooks`;
  return {
    list: (siteId, { results, webhookId, skippedSinceOff }, before, signal) => {
      const query = new URLSearchParams();
      if (webhookId) query.set("webhook_id", webhookId);
      if (skippedSinceOff !== undefined) query.set("skipped_since_off", "true");
      else if (results.length > 0) query.set("result", results.join(","));
      if (before) query.set("before", before);
      return call(
        `${base(siteId)}/deliveries${query.size ? `?${query}` : ""}`,
        { method: "GET", signal },
        parseLog,
      );
    },
    detail: (siteId, id, signal) =>
      call(
        `${base(siteId)}/deliveries/${encodeURIComponent(id)}`,
        { method: "GET", signal },
        parseDetail,
      ),
    webhooks: (siteId, signal) =>
      call(base(siteId), { method: "GET", signal }, (body) =>
        listOf(fields(body).webhooks, parseWebhook),
      ),
    resend: (siteId, body) =>
      call(
        `${base(siteId)}/deliveries/resend`,
        { method: "POST", body },
        parseResent,
      ),
  };
}
