import {
  isRole,
  type PrivateAddresses,
  type PrivateAddressesAnswer,
  type PrivateAddressesChange,
  type PrivateAddressesSaved,
  type PrivateAddressesView,
  type Role,
  type WebhookAccount,
  type WebhookAnswer,
  type WebhookCreate,
  type WebhookEdit,
  type WebhookIntent,
  type WebhookRemoved,
  type WebhookSaved,
  type WebhookSecretIssued,
  type WebhookSetupError,
  type WebhookTestAnswer,
  type WebhookVersionIntent,
  type WebhookView,
} from "@hum/session";
import * as api from "./api-call.ts";

/** A webhook as this page holds it. An event this page doesn't know is kept, so an edit never drops it. */
export type SiteWebhook = Omit<WebhookView, "events"> & {
  events: readonly string[];
};
export type SiteWebhookSaved = Omit<WebhookSaved, "webhook"> & {
  webhook: SiteWebhook;
};
export type SiteWebhookIssued = SiteWebhookSaved &
  Pick<WebhookSecretIssued, "secret">;

type Answer<T> = Promise<api.Result<T, WebhookSetupError>>;

export interface WebhooksApi {
  list(): Answer<SiteWebhook[]>;
  detail(id: string): Answer<SiteWebhook>;
  accounts(): Answer<WebhookAccount[]>;
  privateAddresses(): Answer<PrivateAddressesAnswer>;
  create(body: WebhookCreate): Answer<SiteWebhookIssued>;
  edit(id: string, body: WebhookEdit): Answer<SiteWebhookSaved>;
  newSecret(id: string, body: WebhookIntent): Answer<SiteWebhookIssued>;
  switchOn(id: string, body: WebhookIntent): Answer<SiteWebhookIssued>;
  test(id: string, body: WebhookVersionIntent): Answer<WebhookTestAnswer>;
  pause(id: string, body: WebhookVersionIntent): Answer<SiteWebhookSaved>;
  resume(id: string, body: WebhookVersionIntent): Answer<SiteWebhookSaved>;
  remove(id: string, body: WebhookIntent): Answer<WebhookRemoved>;
  setPrivateAddresses(
    body: PrivateAddressesChange,
  ): Answer<PrivateAddressesSaved>;
}

// A parser throws on a wrong shape and never repeats the value: it may be an
// address or a secret.
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
function object(v: unknown): Record<string, unknown> {
  if (!isObject(v)) throw new Error("expected fields");
  return v;
}
function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("expected text");
  return v;
}
function flag(v: unknown): boolean {
  if (typeof v !== "boolean") throw new Error("expected yes or no");
  return v;
}
function count(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new Error("expected a count");
  return v;
}
function time(v: unknown): string {
  const at = text(v);
  if (Number.isNaN(Date.parse(at))) throw new Error("expected a time");
  return at;
}
function list<T>(v: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(v)) throw new Error("expected a list");
  return v.map(parse);
}
const orNull = <T>(v: unknown, parse: (v: unknown) => T): T | null =>
  v === null ? null : parse(v);
const oneOf = <T extends string>(v: unknown, known: readonly T[]): T => {
  const found = known.find((k) => k === v);
  if (!found) throw new Error("bad code");
  return found;
};
function role(v: unknown): Role {
  const name = text(v);
  if (!isRole(name)) throw new Error("bad role");
  return name;
}

function parseAccount(v: unknown): WebhookAccount {
  const { id, name, roles } = object(v);
  return { id: text(id), name: text(name), roles: list(roles, role) };
}

function parseAnswer(v: unknown): WebhookAnswer {
  const { at, outcome, status, refusal } = object(v);
  return {
    at: time(at),
    outcome: oneOf(outcome, [
      "accepted",
      "not_accepted",
      "no_answer",
      "refused",
    ]),
    status: orNull(status, count),
    refusal: orNull(refusal, text),
  };
}

function parseOff(v: unknown): SiteWebhook["off"] {
  if (v === null) return null;
  const { reason, since, by_name, failed } = object(v);
  const tries = failed === undefined ? null : object(failed);
  return {
    reason: oneOf(reason, ["restore", "paused", "failures"]),
    since: time(since),
    ...(by_name === undefined ? {} : { by_name: orNull(by_name, text) }),
    ...(tries && {
      failed: {
        tries: count(tries.tries),
        first_at: time(tries.first_at),
        last: parseAnswer(tries.last),
      },
    }),
  };
}

/** What sending adds. A part the server leaves out stays out. */
function parseSending(row: Record<string, unknown>) {
  const { last_accepted_at: accepted, retrying, skipped_count: skipped } = row;
  const again = retrying === undefined ? null : object(retrying);
  return {
    off: parseOff(row.off),
    ...(accepted === undefined
      ? {}
      : { last_accepted_at: orNull(accepted, time) }),
    ...(again && {
      retrying: { count: count(again.count), last: parseAnswer(again.last) },
    }),
    ...(skipped === undefined ? {} : { skipped_count: count(skipped) }),
    resendable_count: count(row.resendable_count),
  };
}

export function parseWebhook(v: unknown): SiteWebhook {
  const row = object(v);
  const account = object(row.account);
  return {
    id: text(row.id),
    version: count(row.version),
    name: text(row.name),
    address: orNull(row.address, text),
    events: list(row.events, text),
    account: { ...parseAccount(account), dedicated: flag(account.dedicated) },
    called_by: list(row.called_by, (rule) => {
      const { id, name } = object(rule);
      return { id: text(id), name: text(name) };
    }),
    ...parseSending(row),
    secret_issued_at: orNull(row.secret_issued_at, time),
    old_secret_works_until: orNull(row.old_secret_works_until, time),
    updated_at: time(row.updated_at),
    updated_by_name: orNull(row.updated_by_name, text),
  };
}

function parseSaved(v: unknown): SiteWebhookSaved {
  const { webhook, replayed } = object(v);
  return { webhook: parseWebhook(webhook), replayed: flag(replayed) };
}

export function parseIssued(v: unknown): SiteWebhookIssued {
  return { ...parseSaved(v), secret: orNull(object(v).secret, text) };
}

export function parseWebhookTested(v: unknown): WebhookTestAnswer {
  const { outcome, at, status, replayed } = object(v);
  return {
    outcome: oneOf(outcome, ["accepted", "not_accepted", "no_answer"]),
    at: time(at),
    status: orNull(status, count),
    replayed: flag(replayed),
  };
}

const allowances: readonly PrivateAddresses[] = ["refused", "https", "http"];
function parseSetting(v: unknown): PrivateAddressesView {
  const { private_addresses, version } = object(v);
  const allowed = allowances.find((a) => a === private_addresses);
  if (!allowed) throw new Error("bad setting");
  return { private_addresses: allowed, version: count(version) };
}

type Refusal<C extends WebhookSetupError["error"]> = WebhookSetupError & {
  error: C;
};
type Reads = {
  [C in WebhookSetupError["error"]]: (
    body: Record<string, unknown>,
  ) => Refusal<C>;
};

const plain =
  <C extends string>(error: C) =>
  () => ({ error });

/** One for every code in the shared contract, so a new one doesn't typecheck. */
const refusals: Reads = {
  not_found: plain("not_found"),
  role_refused: plain("role_refused"),
  bad_request: plain("bad_request"),
  intent_conflict: plain("intent_conflict"),
  settings_changed: plain("settings_changed"),
  account_unavailable: plain("account_unavailable"),
  webhook_secret_unavailable: plain("webhook_secret_unavailable"),
  address_no_answer: plain("address_no_answer"),
  webhook_on: plain("webhook_on"),
  webhook_off: plain("webhook_off"),
  workspace_read_only: plain("workspace_read_only"),
  delivery_unavailable: plain("delivery_unavailable"),
  cloud_install: plain("cloud_install"),
  install_unstated: plain("install_unstated"),
  invalid: ({ field, problem }) => ({
    error: "invalid",
    field: oneOf(field, ["name", "address", "events", "role"]),
    problem: oneOf(problem, [
      "blank",
      "too_long",
      "unknown",
      "requester_no_sign_in",
    ]),
  }),
  address_refused: ({ reason, problem, expired_at }) =>
    reason === "certificate"
      ? {
          error: "address_refused",
          reason,
          problem: oneOf(problem, [
            "expired",
            "not_yet_valid",
            "wrong_name",
            "untrusted",
          ]),
          ...(expired_at === undefined ? {} : { expired_at: time(expired_at) }),
        }
      : {
          error: "address_refused",
          reason: oneOf(reason, [
            "invalid_address",
            "https_required",
            "cloud_internal",
            "private_address",
            "unexpected_address",
            "not_found",
          ]),
        },
  changed: ({ by_name, at }) => ({
    error: "changed",
    by_name: orNull(by_name, text),
    at: time(at),
  }),
  rotation_waits: ({ until }) => ({
    error: "rotation_waits",
    until: time(until),
  }),
  webhooks_need_private: ({ webhooks }) => ({
    error: "webhooks_need_private",
    webhooks: list(webhooks, (v) => {
      const { id, name } = object(v);
      return { id: text(id), name: text(name) };
    }),
  }),
};

export function parseWebhookError(v: unknown): WebhookSetupError | null {
  if (!isObject(v) || typeof v.error !== "string") return null;
  if (!Object.hasOwn(refusals, v.error)) return null;
  try {
    return refusals[v.error as WebhookSetupError["error"]](v);
  } catch {
    return null;
  }
}

export function createWebhooksApi(
  siteId: string,
  fetchImpl: api.Fetch = api.humFetch,
): WebhooksApi {
  const call = api.createCaller(fetchImpl, parseWebhookError);
  const path = (rest = "") =>
    `/api/sites/${encodeURIComponent(siteId)}/webhooks${rest}`;
  return {
    list: () =>
      call(path(), { method: "GET" }, (v) =>
        list(object(v).webhooks, parseWebhook),
      ),
    detail: (id) =>
      call(path(`/${id}`), { method: "GET" }, (v) =>
        parseWebhook(object(v).webhook),
      ),
    accounts: () =>
      call(path("/accounts"), { method: "GET" }, (v) =>
        list(object(v).accounts, parseAccount),
      ),
    privateAddresses: () =>
      call(path("/private-addresses"), { method: "GET" }, (v) => {
        const { setting, install } = object(v);
        return setting === null
          ? { setting, install: oneOf(install, ["cloud", "unstated"]) }
          : { setting: parseSetting(setting) };
      }),
    create: (body) => call(path(), { method: "POST", body }, parseIssued),
    edit: (id, body) =>
      call(path(`/${id}`), { method: "PUT", body }, parseSaved),
    newSecret: (id, body) =>
      call(path(`/${id}/new-secret`), { method: "POST", body }, parseIssued),
    switchOn: (id, body) =>
      call(path(`/${id}/switch-on`), { method: "POST", body }, parseIssued),
    test: (id, body) =>
      call(path(`/${id}/test`), { method: "POST", body }, parseWebhookTested),
    pause: (id, body) =>
      call(path(`/${id}/pause`), { method: "POST", body }, parseSaved),
    resume: (id, body) =>
      call(path(`/${id}/resume`), { method: "POST", body }, parseSaved),
    remove: (id, { intent }) =>
      call(path(`/${id}?intent=${intent}`), { method: "DELETE" }, (v) => ({
        replayed: flag(object(v).replayed),
      })),
    setPrivateAddresses: (body) =>
      call(path("/private-addresses"), { method: "PUT", body }, (v) => ({
        setting: parseSetting(object(v).setting),
        replayed: flag(object(v).replayed),
      })),
  };
}
