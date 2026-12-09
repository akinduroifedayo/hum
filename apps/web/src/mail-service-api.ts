import * as api from "./api-call.ts";
import { type EmailFailure, parseEmailFailure } from "./delivery-log-api.ts";

export type MailSecurity = "tls" | "starttls" | "none";
export const mailSecurities: readonly MailSecurity[] = [
  "tls",
  "starttls",
  "none",
];

export interface MailSettings {
  host: string;
  port: number;
  security: MailSecurity;
  username: string | null;
  from_name: string;
  from_address: string;
}

export type MailServiceView =
  | { status: "off"; recipient: string }
  | {
      status: "on";
      recipient: string;
      settings: MailSettings;
      password_saved: boolean;
      lastSentAt: string | null;
      lastFailure: (EmailFailure & { at: string }) | null;
    };

export type MailField =
  | "host"
  | "port"
  | "security"
  | "username"
  | "password"
  | "from_name"
  | "from_address";

export type MailServiceError =
  | {
      error: "invalid_mail_settings";
      fields: Partial<Record<MailField, string>>;
    }
  | {
      error:
        | "not_allowed"
        | "not_found"
        | "mail_secret_unavailable"
        | "bad_request";
    };

export type MailTestResult =
  | { outcome: "sent"; recipient: string; sentAt: string }
  | { outcome: "failed"; failure: EmailFailure };

/** The body the server takes; `password` only when one was typed. */
export interface MailSaveBody {
  host: string;
  port: number;
  security: MailSecurity;
  username?: string;
  password?: string;
  from_name: string;
  from_address: string;
}

export interface MailServiceApi {
  read(siteId: string): Promise<api.Result<MailServiceView, MailServiceError>>;
  waiting(siteId: string): Promise<api.Result<number, MailServiceError>>;
  save(
    siteId: string,
    body: MailSaveBody,
  ): Promise<api.Result<MailServiceView, MailServiceError>>;
  test(
    siteId: string,
    body: MailSaveBody,
  ): Promise<api.Result<MailTestResult, MailServiceError>>;
  turnOff(siteId: string): Promise<api.Result<number, MailServiceError>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("expected text");
  return v;
}

function count(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("expected a count");
  return v;
}

function time(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const at = text(v);
  if (Number.isNaN(Date.parse(at))) throw new Error("expected a time");
  return at;
}

function parseSettings(v: unknown): MailSettings {
  if (!isObject(v)) throw new Error("bad mail settings");
  const security = v.security;
  if (!mailSecurities.includes(security as MailSecurity))
    throw new Error("bad security");
  const port = v.port;
  if (typeof port !== "number" || !Number.isInteger(port))
    throw new Error("bad port");
  return {
    host: text(v.host),
    port,
    security: security as MailSecurity,
    username: v.username === null ? null : text(v.username),
    from_name: text(v.from_name),
    from_address: text(v.from_address),
  };
}

export function parseMailServiceView(v: unknown): MailServiceView {
  if (!isObject(v)) throw new Error("bad mail service");
  const recipient = text(v.recipient);
  if (v.status === "off") return { status: "off", recipient };
  if (v.status !== "on") throw new Error("bad mail status");
  if (typeof v.password_saved !== "boolean") throw new Error("bad password");
  const delivery = isObject(v.delivery) ? v.delivery : {};
  const failure = delivery.last_failure;
  const failureAt = isObject(failure) ? time(failure.at) : null;
  const parsed = isObject(failure) ? parseEmailFailure({ failure }) : null;
  return {
    status: "on",
    recipient,
    settings: parseSettings(v.settings),
    password_saved: v.password_saved,
    lastSentAt: time(delivery.last_sent_at),
    lastFailure: parsed && failureAt ? { ...parsed, at: failureAt } : null,
  };
}

export function parseMailTestResult(v: unknown): MailTestResult {
  if (!isObject(v)) throw new Error("bad test result");
  if (v.outcome === "sent")
    return {
      outcome: "sent",
      recipient: text(v.recipient),
      sentAt: time(v.sent_at) ?? text(v.sent_at),
    };
  if (v.outcome !== "failed") throw new Error("bad test outcome");
  return {
    outcome: "failed",
    failure: parseEmailFailure({ failure: v.failure }) ?? {
      reason: "unknown",
      code: null,
      server: null,
    },
  };
}

export function parseMailServiceError(v: unknown): MailServiceError | null {
  if (!isObject(v)) return null;
  if (v.error === "invalid_mail_settings") {
    const fields: Partial<Record<MailField, string>> = {};
    if (isObject(v.fields))
      for (const [field, why] of Object.entries(v.fields))
        if (typeof why === "string") fields[field as MailField] = why;
    return { error: "invalid_mail_settings", fields };
  }
  if (
    v.error === "not_allowed" ||
    v.error === "not_found" ||
    v.error === "mail_secret_unavailable" ||
    v.error === "bad_request"
  )
    return { error: v.error };
  return null;
}

export function createMailServiceApi(
  fetchImpl: api.Fetch = api.humFetch,
): MailServiceApi {
  const call = api.createCaller(fetchImpl, parseMailServiceError);
  const path = (siteId: string, rest = "") =>
    `/api/sites/${encodeURIComponent(siteId)}/mail-service${rest}`;
  return {
    read: (siteId) =>
      call(path(siteId), { method: "GET" }, parseMailServiceView),
    waiting: (siteId) =>
      call(path(siteId, "/waiting"), { method: "GET" }, (v) =>
        count(isObject(v) ? v.count : null),
      ),
    save: (siteId, body) =>
      call(path(siteId), { method: "PUT", body }, parseMailServiceView),
    test: (siteId, body) =>
      call(
        path(siteId, "/test"),
        { method: "POST", body },
        parseMailTestResult,
      ),
    turnOff: (siteId) =>
      call(path(siteId), { method: "DELETE" }, (v) =>
        count(isObject(v) ? v.dropped : null),
      ),
  };
}
