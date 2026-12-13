import { isNotificationKind, type NotificationKind } from "@hum/session";
import * as api from "./api-call.ts";

/**
 * The Admin delivery log (#413, Notifications rule 11): one row per send, to
 * one person, on one channel, for the last 90 days. Mirrors the server's
 * `delivery-log.ts` page; push and email rows share it and differ by
 * `channel`. Raw server replies never reach the browser: a failure is a
 * classified reason plus, for email, the 3-digit server code.
 */

export const deliveryOutcomes = [
  "sent",
  "delivered",
  "failed",
  "not_sent",
] as const;
export type DeliveryOutcome = (typeof deliveryOutcomes)[number];

export type DeliveryChannel = "push" | "email";

export const deliveryRecordKinds = [
  "work_order",
  "asset",
  "document",
  "equipment_flag",
  "request",
] as const;
export type DeliveryRecordKind = (typeof deliveryRecordKinds)[number];

export interface DeliveryRecordTarget {
  kind: DeliveryRecordKind;
  id: string;
}

export interface DeliveryRecord {
  kind: DeliveryRecordKind;
  code: string | null;
  title: string | null;
  /** Null when the Admin can't open it, or it was removed since. */
  target: DeliveryRecordTarget | null;
}

export type PushFailure =
  | "relay_unreachable"
  | "relay_rate_limited"
  | "invalid_device";

/** The #413 mail-service reasons, each with its own hint. */
export const emailFailureReasons = [
  "connect",
  "timeout",
  "auth",
  "starttls",
  "tls",
  "certificate",
  "sender",
  "refused",
  "interrupted",
  "unknown",
] as const;
export type EmailFailureReason = (typeof emailFailureReasons)[number];

export interface EmailFailure {
  reason: EmailFailureReason;
  /** The 3-digit SMTP code only; never the reply text. */
  code: string | null;
  /** `host:port` for the reasons that name it. */
  server: string | null;
}

/** Account emails from the mail service are sends with their own event. */
export type EmailEvent = NotificationKind | "invite" | "password_reset";

interface DeliverySend {
  id: string;
  created_at: string;
  /** Null when Hum didn't count tries for this send. */
  attempt_count: number | null;
  record: DeliveryRecord | null;
}

export interface PushDeliveryEntry extends DeliverySend {
  channel: "push";
  event: NotificationKind | null;
  recipient: { id: string; name: string };
  outcome: Exclude<DeliveryOutcome, "not_sent">;
  failure: PushFailure | null;
  sealed: boolean;
  sealed_key_missing: boolean | null;
}

export interface EmailDeliveryEntry extends DeliverySend {
  channel: "email";
  event: EmailEvent | null;
  /** All null for someone outside Hum: a requester's address stays on the server (#288). */
  recipient: { id: string | null; name: string | null; address: string | null };
  outcome: DeliveryOutcome;
  failure: EmailFailure | null;
}

export type DeliveryEntry = PushDeliveryEntry | EmailDeliveryEntry;

export interface DeliveryLogPage {
  entries: DeliveryEntry[];
  /** Every send kept at the site, whatever the filters. */
  total: number;
  /** Sends that match the filters. */
  matched: number;
  /** Pass as `before` for the next page; null on the last. */
  next: string | null;
  email_available?: boolean;
}

/** A Person filter choice: someone in Hum, or every requester outside it. */
export type DeliveryRecipient =
  | { kind: "person"; id: string; name: string; address: string | null }
  | { kind: "outside" };

export interface DeliveryFilters {
  channel: DeliveryChannel | null;
  /** Empty means every outcome. */
  outcomes: DeliveryOutcome[];
  recipient: DeliveryRecipient | null;
}

export const NO_DELIVERY_FILTERS: DeliveryFilters = {
  channel: null,
  outcomes: [],
  recipient: null,
};

export type DeliveryLogError = {
  error:
    | "bad_request"
    | "forbidden"
    | "not_found"
    | "signed_out"
    | "session_ended";
};

export type DeliveryLogResult<T> = api.Result<T, DeliveryLogError>;

export interface DeliveryLogApi {
  list(
    siteId: string,
    filters: DeliveryFilters,
    before: string | null,
    signal?: AbortSignal,
  ): Promise<DeliveryLogResult<DeliveryLogPage>>;
  /** People with sends at the site matching `q`, and requesters outside Hum when `q` is blank. */
  recipients(
    siteId: string,
    q: string,
    signal?: AbortSignal,
  ): Promise<DeliveryLogResult<DeliveryRecipient[]>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("bad delivery entry");
  return v;
}

function textOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : text(v);
}

function attempts(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

function parseRecord(v: unknown): DeliveryRecord | null {
  if (!isObject(v) || !isOneOf(deliveryRecordKinds, v.kind)) return null;
  const target =
    isObject(v.target) &&
    isOneOf(deliveryRecordKinds, v.target.kind) &&
    typeof v.target.id === "string"
      ? { kind: v.target.kind, id: v.target.id }
      : null;
  return {
    kind: v.kind,
    code: textOrNull(v.code),
    title: textOrNull(v.title),
    target,
  };
}

/** Only a 3-digit server code is ever shown, so anything else is dropped. */
function smtpCode(v: unknown): string | null {
  const value = typeof v === "number" ? String(v) : v;
  return typeof value === "string" && /^[2-5]\d\d$/.test(value) ? value : null;
}

function hostPort(v: unknown): string | null {
  return typeof v === "string" && /^[^\s]{1,300}$/.test(v) ? v : null;
}

/**
 * Takes `failure` as a reason word or `{ reason, code, server }`, with `code`
 * and `server` also read beside it. An unknown reason keeps the row, read as
 * a refusal with its code or an unnamed failure.
 */
export function parseEmailFailure(
  entry: Record<string, unknown>,
): EmailFailure | null {
  const raw = entry.failure;
  if (raw === null || raw === undefined) return null;
  const body = isObject(raw) ? raw : {};
  const classified = isObject(raw) ? (raw.reason ?? raw.kind) : raw;
  const word = classified === "sign_in" ? "auth" : classified;
  const code = smtpCode(body.code ?? entry.code);
  const reason: EmailFailureReason = isOneOf(emailFailureReasons, word)
    ? word
    : code
      ? "refused"
      : "unknown";
  return { reason, code, server: hostPort(body.server ?? entry.server) };
}

function parseEmailEvent(v: unknown): EmailEvent | null {
  if (v === "invite" || v === "password_reset") return v;
  return isNotificationKind(v) ? v : null;
}

function parsePush(
  v: Record<string, unknown>,
  base: DeliverySend,
): PushDeliveryEntry {
  if (!isObject(v.recipient)) throw new Error("bad push recipient");
  const outcome = v.outcome;
  if (!isOneOf(["sent", "delivered", "failed"] as const, outcome))
    throw new Error("bad push outcome");
  return {
    ...base,
    channel: "push",
    event: isNotificationKind(v.event) ? v.event : null,
    recipient: { id: text(v.recipient.id), name: text(v.recipient.name) },
    outcome,
    failure:
      outcome === "failed" &&
      isOneOf(
        ["relay_unreachable", "relay_rate_limited", "invalid_device"] as const,
        v.failure,
      )
        ? v.failure
        : null,
    sealed: v.sealed === true,
    sealed_key_missing:
      typeof v.sealed_key_missing === "boolean" ? v.sealed_key_missing : null,
  };
}

function parseEmail(
  v: Record<string, unknown>,
  base: DeliverySend,
): EmailDeliveryEntry {
  if (!isObject(v.recipient)) throw new Error("bad email recipient");
  if (!isOneOf(deliveryOutcomes, v.outcome))
    throw new Error("bad email outcome");
  return {
    ...base,
    channel: "email",
    event: parseEmailEvent(v.event),
    recipient: {
      id: textOrNull(v.recipient.id),
      name: textOrNull(v.recipient.name),
      address:
        v.recipient.id === null || v.recipient.id === undefined
          ? null
          : textOrNull(v.recipient.address),
    },
    outcome: v.outcome,
    failure: v.outcome === "failed" ? parseEmailFailure(v) : null,
  };
}

export function parseDeliveryEntry(v: unknown): DeliveryEntry {
  if (!isObject(v)) throw new Error("bad delivery entry");
  const base: DeliverySend = {
    id: text(v.id),
    created_at: text(v.created_at),
    attempt_count: attempts(v.attempt_count),
    record: parseRecord(v.record),
  };
  if (v.channel === "push") return parsePush(v, base);
  if (v.channel === "email") return parseEmail(v, base);
  throw new Error("bad delivery channel");
}

function count(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("bad delivery count");
  return v;
}

export function parseDeliveryLogPage(v: unknown): DeliveryLogPage {
  if (!isObject(v) || !Array.isArray(v.entries))
    throw new Error("bad delivery page");
  return {
    entries: v.entries.map(parseDeliveryEntry),
    total: count(v.total),
    matched: count(v.matched),
    next: textOrNull(v.next),
    ...(typeof v.email_available === "boolean"
      ? { email_available: v.email_available }
      : {}),
  };
}

function parseRecipient(v: unknown): DeliveryRecipient | null {
  if (!isObject(v)) return null;
  if (v.outside === true) return { kind: "outside" };
  const address =
    typeof v.address === "string" && v.address !== "" ? v.address : null;
  if (typeof v.id === "string" && typeof v.name === "string")
    return { kind: "person", id: v.id, name: v.name, address };
  return null;
}

export function parseRecipients(v: unknown): DeliveryRecipient[] {
  if (!isObject(v) || !Array.isArray(v.recipients))
    throw new Error("bad recipients");
  return v.recipients
    .map(parseRecipient)
    .filter((r): r is DeliveryRecipient => r !== null);
}

function parseError(body: unknown): DeliveryLogError | null {
  if (!isObject(body)) return null;
  return isOneOf(
    [
      "bad_request",
      "forbidden",
      "not_found",
      "signed_out",
      "session_ended",
    ] as const,
    body.error,
  )
    ? { error: body.error }
    : null;
}

/**
 * The query the server reads: `channel`, `outcome` (comma-separated, in a
 * fixed order so one filter is one URL), `person_id` for someone in Hum or
 * `recipient=outside` for every requester outside it, and the opaque `before`.
 */
export function deliveryLogQuery(
  filters: DeliveryFilters,
  before: string | null,
): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.channel) query.set("channel", filters.channel);
  const outcomes = deliveryOutcomes.filter((o) => filters.outcomes.includes(o));
  if (outcomes.length > 0) query.set("outcome", outcomes.join(","));
  const who = filters.recipient;
  if (who?.kind === "person") query.set("person_id", who.id);
  else if (who?.kind === "outside") query.set("recipient", "outside");
  if (before !== null) query.set("before", before);
  return query;
}

export function deliveryLogPath(siteId: string): string {
  return `/api/sites/${encodeURIComponent(siteId)}/delivery-log`;
}

export function createDeliveryLogApi(
  fetchImpl: api.Fetch = api.humFetch,
): DeliveryLogApi {
  const call = api.createCaller(fetchImpl, parseError);
  const get = (signal: AbortSignal | undefined) =>
    signal === undefined
      ? ({ method: "GET" } as const)
      : ({ method: "GET", signal } as const);
  return {
    list: (siteId, filters, before, signal) => {
      const query = deliveryLogQuery(filters, before).toString();
      return call(
        `${deliveryLogPath(siteId)}${query ? `?${query}` : ""}`,
        get(signal),
        parseDeliveryLogPage,
      );
    },
    recipients: (siteId, q, signal) => {
      const path = `${deliveryLogPath(siteId)}/recipients`;
      const query = new URLSearchParams({ q }).toString();
      return call(`${path}?${query}`, get(signal), parseRecipients);
    },
  };
}
