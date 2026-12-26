import type { WebhookIntent } from "@hum/session";
import type { Request, Result } from "./api-call.ts";

/**
 * What sending adds to a webhook (#1499): why it is off, what it skipped, and
 * the test, pause and resume calls. Swap these types for `@hum/session`'s once
 * they are there. A server without them leaves the optional parts out and
 * answers the three calls with a plain 404.
 */
export type WebhookOffReason = "restore" | "paused" | "failures";

export interface WebhookSending {
  off: { reason: WebhookOffReason; since: string } | null;
  last_accepted_at?: string | null;
  skipped_count?: number;
}

export interface WebhookAction extends WebhookIntent {
  /** The version the Admin was looking at. */
  version: number;
}

/** `status` is the HTTP status it answered with. */
export type WebhookTested = { at: string; replayed: boolean } & (
  | { outcome: "accepted" | "not_accepted"; status: number }
  | { outcome: "no_answer"; status: number | null }
);

const offReasons: readonly WebhookOffReason[] = [
  "restore",
  "paused",
  "failures",
];

const object = (v: unknown): Record<string, unknown> => {
  if (typeof v !== "object" || v === null) throw new Error("expected fields");
  return v as Record<string, unknown>;
};
const time = (v: unknown): string => {
  if (typeof v !== "string" || Number.isNaN(Date.parse(v)))
    throw new Error("expected a time");
  return v;
};
const count = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("expected a count");
  return v;
};

function parseOff(v: unknown): WebhookSending["off"] {
  if (v === null) return null;
  const { reason, since } = object(v);
  const known = offReasons.find((r) => r === reason);
  if (!known) throw new Error("bad reason");
  return { reason: known, since: time(since) };
}

/** The sending part of one webhook, from a server with or without #1499. */
export function parseWebhookSending(v: unknown): WebhookSending {
  const { off, last_accepted_at: accepted, skipped_count: skipped } = object(v);
  return {
    off: parseOff(off),
    ...(accepted === undefined
      ? {}
      : { last_accepted_at: accepted === null ? null : time(accepted) }),
    ...(skipped === undefined ? {} : { skipped_count: count(skipped) }),
  };
}

export function parseWebhookTested(v: unknown): WebhookTested {
  const { outcome, at, status, replayed } = object(v);
  if (typeof replayed !== "boolean") throw new Error("bad test");
  const answered = { at: time(at), replayed };
  if (outcome === "no_answer")
    return {
      ...answered,
      outcome,
      status: status === null ? null : count(status),
    };
  if (outcome !== "accepted" && outcome !== "not_accepted")
    throw new Error("bad outcome");
  return { ...answered, outcome, status: count(status) };
}

export interface WebhookSendingApi<Saved, E> {
  test(id: string, body: WebhookAction): Promise<Result<WebhookTested, E>>;
  pause(id: string, body: WebhookAction): Promise<Result<Saved, E>>;
  resume(id: string, body: WebhookAction): Promise<Result<Saved, E>>;
}

export function createWebhookSendingApi<Saved, E>(
  call: <T>(
    path: string,
    init: Request,
    parse: (body: unknown) => T,
  ) => Promise<Result<T, E>>,
  path: (rest: string) => string,
  parseSaved: (body: unknown) => Saved,
): WebhookSendingApi<Saved, E> {
  const post = <T>(
    rest: string,
    body: WebhookAction,
    parse: (v: unknown) => T,
  ) => call(path(rest), { method: "POST", body }, parse);
  return {
    test: (id, body) => post(`/${id}/test`, body, parseWebhookTested),
    pause: (id, body) => post(`/${id}/pause`, body, parseSaved),
    resume: (id, body) => post(`/${id}/resume`, body, parseSaved),
  };
}
