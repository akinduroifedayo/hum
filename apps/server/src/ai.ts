import { AsyncLocalStorage } from "node:async_hooks";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import fs from "node:fs";
import { isIP } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type Action,
  AI_FEATURES,
  type AiFeature,
  type AiInstall,
  type AiMode,
  type AiProfileView,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  type AiSetupMode,
  type AiStatus,
  aiFeatureOn,
  aiFeatures,
  isAiSetupMode,
  saidToSend,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  holdRoles,
  mayDo,
  mayEditSite,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { settleOff } from "./restore-off.ts";

export interface AiProfile {
  id: string;
  label: string;
  /** No trailing slash. */
  base_url: string;
  /** A body-free GET that proves the destination and credential answer. */
  check_path: string;
  /** Where a feature's request is posted. */
  request_path: string;
}

export interface AiConfig {
  install: AiInstall;
  /** Hum Cloud's provider, with its key; null until the operator sets both. */
  managed: { profile: AiProfile; secret: string } | null;
  providers: readonly AiProfile[];
  agents: readonly AiProfile[];
  localServers: readonly AiProfile[];
  /** Seals site keys and tokens; required once any site may store one. */
  secretKey: Buffer | null;
}

/**
 * What the operator's file says this install is: null when it doesn't say.
 * An object, so `install`, which may be only a default, can't stand in for it.
 */
export interface InstallStatement {
  readonly stated: AiInstall | null;
}

/** The operator's file as read. AI and push go by `install`; what must not rest on a default goes by `statement`. */
export interface OperatorConfig extends AiConfig {
  statement: InstallStatement;
}

export class AiConfigError extends Error {
  override name = "AiConfigError";
}

const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PROFILE_KEYS = [
  "id",
  "label",
  "base_url",
  "check_path",
  "request_path",
  "no_training",
];
const CONFIG_KEYS = [
  "install",
  "managed",
  "providers",
  "agents",
  "local_servers",
];
const CHECK_TIMEOUT_MS = 8000;
const SEND_TIMEOUT_MS = 60_000;
const MAX_TEXT = 20_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function apiPath(value: unknown, where: string): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.includes("//") ||
    value.includes("..") ||
    /[?#\s]/.test(value)
  )
    throw new AiConfigError(`${where} must be a path starting with /`);
  return value;
}

function isOnSite(host: string): boolean {
  if (host === "localhost" || host === "[::1]") return true;
  if (isIP(host) === 4) {
    const [first, second = 0] = host.split(".").map(Number);
    return (
      first === 127 ||
      first === 10 ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168)
    );
  }
  const literal = host.slice(1, -1);
  return isIP(literal) === 6 && /^f[cd][0-9a-f]{2}:/i.test(literal);
}

function parseProfile(raw: unknown, where: string, local: boolean): AiProfile {
  if (!isObject(raw)) throw new AiConfigError(`${where} is not an object`);
  const unknown = Object.keys(raw).filter((k) => !PROFILE_KEYS.includes(k));
  if (unknown.length > 0) throw new AiConfigError(`${where} has unknown keys`);
  if (raw.no_training !== true)
    throw new AiConfigError(`${where} must say "no_training": true`);
  const { id, label, base_url } = raw;
  if (typeof id !== "string" || !PROFILE_ID.test(id))
    throw new AiConfigError(`${where}.id must match ${PROFILE_ID}`);
  if (typeof label !== "string" || label.trim() === "" || label.length > 200)
    throw new AiConfigError(`${where}.label must be 1 to 200 characters`);
  let url: URL;
  try {
    url = new URL(String(base_url));
  } catch {
    throw new AiConfigError(`${where}.base_url is not a URL`);
  }
  const allowed = local ? ["https:", "http:"] : ["https:"];
  if (!allowed.includes(url.protocol))
    throw new AiConfigError(
      // i18n-ignore: a configuration error for whoever hosts Hum, in the server log
      `${where}.base_url must use ${local ? "http or https" : "https"}`,
    );
  if (local && !isOnSite(url.hostname))
    throw new AiConfigError(`${where}.base_url must name a local address`);
  if (url.username || url.password || url.search || url.hash)
    throw new AiConfigError(
      `${where}.base_url can't carry credentials, a query or a fragment`,
    );
  return {
    id,
    label: label.trim(),
    base_url: url.href.replace(/\/+$/, ""),
    check_path: apiPath(raw.check_path, `${where}.check_path`),
    request_path: apiPath(raw.request_path, `${where}.request_path`),
  };
}

function parseList(raw: unknown, where: string, local: boolean): AiProfile[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new AiConfigError(`${where} is not a list`);
  const list = raw.map((p, i) => parseProfile(p, `${where}[${i}]`, local));
  const ids = new Set(list.map((p) => p.id));
  if (ids.size !== list.length)
    throw new AiConfigError(`${where} repeats a profile id`);
  return list;
}

/** The operator's catalog, checked once at start; any mistake stops the server. */
export function parseAiConfig(
  raw: unknown,
  env: { HUM_AI_MANAGED_KEY?: string; HUM_AI_SECRET_KEY?: string },
): OperatorConfig {
  if (!isObject(raw)) throw new AiConfigError("AI config is not an object");
  const unknown = Object.keys(raw).filter((k) => !CONFIG_KEYS.includes(k));
  if (unknown.length > 0) throw new AiConfigError("AI config has unknown keys");
  const install = raw.install ?? "self_host";
  if (install !== "cloud" && install !== "self_host")
    throw new AiConfigError('install must be "cloud" or "self_host"');
  let managed: AiConfig["managed"] = null;
  if (raw.managed !== undefined && raw.managed !== null) {
    if (install !== "cloud")
      throw new AiConfigError("managed is for Hum Cloud only");
    const secret = env.HUM_AI_MANAGED_KEY?.trim();
    if (!secret)
      throw new AiConfigError("managed needs HUM_AI_MANAGED_KEY to be set");
    managed = { profile: parseProfile(raw.managed, "managed", false), secret };
  }
  const providers = parseList(raw.providers, "providers", false);
  const agents = parseList(raw.agents, "agents", false);
  const localServers = parseList(raw.local_servers, "local_servers", true);
  if (localServers.length > 0 && install !== "self_host")
    throw new AiConfigError("local_servers are for self-host only");
  let secretKey: Buffer | null = null;
  if (env.HUM_AI_SECRET_KEY) {
    secretKey = Buffer.from(env.HUM_AI_SECRET_KEY, "base64");
    if (secretKey.length !== 32)
      throw new AiConfigError("HUM_AI_SECRET_KEY must be 32 bytes in base64");
  } else if (providers.length + agents.length + localServers.length > 0)
    throw new AiConfigError(
      "HUM_AI_SECRET_KEY must be set to store site keys and tokens",
    );
  return {
    install,
    statement: { stated: (raw.install ?? null) && install },
    managed,
    providers,
    agents,
    localServers,
    secretKey,
  };
}

export const NO_AI: OperatorConfig = {
  install: "self_host",
  statement: { stated: null },
  managed: null,
  providers: [],
  agents: [],
  localServers: [],
  secretKey: null,
};

/** Reads `HUM_AI_CONFIG`; with none set, a self-host install with AI off. */
export function loadAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): OperatorConfig {
  const file = env.HUM_AI_CONFIG;
  if (!file) return NO_AI;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new AiConfigError("HUM_AI_CONFIG must name a readable JSON file");
  }
  return parseAiConfig(raw, env);
}

/** Printed at start when the file doesn't state the install. Names no path or address. */
export function installNotice({ stated }: InstallStatement): string | null {
  return stated === null
    ? // i18n-ignore: a line for the operator, printed before any reader's language is known
      'Webhooks: private addresses are refused until the HUM_AI_CONFIG file states "install": "self_host" or "cloud".'
    : null;
}

function sealAad(siteId: string, mode: AiSetupMode, profileId: string) {
  return Buffer.from(`hum-ai:${siteId}:${mode}:${profileId}`);
}

export function sealSecret(
  key: Buffer,
  where: { siteId: string; mode: AiSetupMode; profileId: string },
  secret: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(sealAad(where.siteId, where.mode, where.profileId));
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(":");
}

/** Throws when the sealed value was moved to another site, mode or profile. */
export function openSecret(
  key: Buffer,
  where: { siteId: string; mode: AiSetupMode; profileId: string },
  sealed: string,
): string {
  const [version, iv, tag, body] = sealed.split(":");
  if (version !== "v1" || !iv || !tag || body === undefined)
    throw new Error("unknown sealed secret");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(iv, "base64"),
  );
  decipher.setAAD(sealAad(where.siteId, where.mode, where.profileId));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

interface AiRow extends RecordFields {
  site_id: string;
  mode: AiMode;
  resume_mode: Exclude<AiMode, "off"> | null;
  slot_mode: AiSetupMode | null;
  profile_id: string | null;
  profile_label: string | null;
  secret: string | null;
  secret_last4: string | null;
  secret_replaced_at: Date | null;
  features: Record<string, unknown>;
}

type Db = Pool | PoolClient;

async function readRow(db: Db, siteId: string): Promise<AiRow | null> {
  const res = await db.query<AiRow>(
    "SELECT * FROM site_ai_setting WHERE site_id = $1 AND deleted_at IS NULL",
    [siteId],
  );
  return res.rows[0] ?? null;
}

function catalogFor(config: AiConfig, mode: AiSetupMode) {
  return mode === "own_key"
    ? config.providers
    : mode === "own_agent"
      ? config.agents
      : config.localServers;
}

const view = (p: { id: string; label: string }): AiProfileView => ({
  id: p.id,
  label: p.label,
});

type Policy =
  | { kind: "off" }
  | {
      kind: "unavailable";
      reason: "not_configured" | "profile_removed" | "unreachable";
      provider: AiProfileView | null;
    }
  | {
      kind: "ready";
      profile: AiProfile;
      /** The credential to present, opened only when used. */
      secret: () => string | null;
    };

function modeOf(config: AiConfig, row: AiRow | null): AiMode {
  return row?.mode ?? (config.install === "cloud" ? "on" : "off");
}

/**
 * A local server's token is optional, and its date is saved only with one. A
 * restore brings back the date alone: Hum may not call that server without the
 * token until an Admin sets it up again (#1487).
 */
const lostToken = (row: AiRow) =>
  row.slot_mode === "local" && !row.secret && row.secret_replaced_at !== null;

function policyFor(
  config: AiConfig,
  siteId: string,
  row: AiRow | null,
): Policy {
  const mode = modeOf(config, row);
  if (mode === "off") return { kind: "off" };
  if (mode === "on") {
    const managed = config.install === "cloud" ? config.managed : null;
    return managed
      ? {
          kind: "ready",
          profile: managed.profile,
          secret: () => managed.secret,
        }
      : { kind: "unavailable", reason: "not_configured", provider: null };
  }
  const profile =
    row?.slot_mode === mode
      ? catalogFor(config, mode).find((p) => p.id === row.profile_id)
      : undefined;
  if (
    !row?.profile_id ||
    !profile ||
    !(mode !== "local" || config.install === "self_host")
  )
    return {
      kind: "unavailable",
      reason: "profile_removed",
      provider:
        row?.profile_id && row.profile_label
          ? { id: row.profile_id, label: row.profile_label }
          : null,
    };
  if (lostToken(row))
    return {
      kind: "unavailable",
      reason: "unreachable",
      provider: view(profile),
    };
  const { secret } = row;
  const key = config.secretKey;
  return {
    kind: "ready",
    profile,
    secret: () =>
      secret && key
        ? openSecret(key, { siteId, mode, profileId: profile.id }, secret)
        : null,
  };
}

function statusOf(policy: Policy): AiStatus {
  return policy.kind === "ready"
    ? { kind: "ready", provider: view(policy.profile) }
    : policy;
}

function featuresOf(row: AiRow | null): Record<AiFeature, boolean> {
  return Object.fromEntries(
    aiFeatures.map((f) => [f, aiFeatureOn(f, row?.features[f])]),
  ) as Record<AiFeature, boolean>;
}

/**
 * Names one destination and what `feature` sends there, for one site. Null
 * while it sends nothing. It is keyed, as a plain hash of a local address could
 * be guessed back, and Hum shows nobody that address. A new key or token for
 * the same destination leaves it as it is, and so does any other setting.
 */
function disclosureId(
  config: AiConfig,
  siteId: string,
  row: AiRow | null,
  feature: AiFeature,
): string | null {
  const policy = policyFor(config, siteId, row);
  if (policy.kind !== "ready" || !featuresOf(row)[feature]) return null;
  const { profile } = policy;
  return createHmac("sha256", config.secretKey ?? "")
    .update(
      JSON.stringify([
        "ai-disclosure",
        siteId.toLowerCase(),
        feature,
        modeOf(config, row),
        profile.id,
        profile.label,
        endpoint(profile, profile.request_path),
        saidToSend(feature),
      ]),
    )
    .digest("hex");
}

function settingsView(
  config: AiConfig,
  siteId: string,
  row: AiRow | null,
): AiSettingsView {
  // Without its token the slot is no setup to switch back on.
  const saved =
    row?.slot_mode && row.profile_id && row.profile_label && !lostToken(row)
      ? {
          mode: row.slot_mode,
          profile: view(
            catalogFor(config, row.slot_mode).find(
              (p) => p.id === row.profile_id,
            ) ?? { id: row.profile_id, label: row.profile_label },
          ),
          secret: row.secret ? { last4: row.secret_last4 } : null,
        }
      : null;
  return {
    site_id: siteId,
    install: config.install,
    version: row?.version ?? 0,
    mode: modeOf(config, row),
    resume_mode: row?.resume_mode ?? (config.install === "cloud" ? "on" : null),
    status: statusOf(policyFor(config, siteId, row)),
    features: featuresOf(row),
    saved,
    catalog: {
      managed: config.managed ? view(config.managed.profile) : null,
      providers: config.providers.map(view),
      agents: config.agents.map(view),
      local_servers: config.localServers.map(view),
    },
    import_disclosure: disclosureId(config, siteId, row, "import_matching"),
  };
}

function endpoint(profile: AiProfile, path: string): string {
  return `${profile.base_url}${path}`;
}

function authorization(secret: string | null): Record<string, string> {
  return secret ? { authorization: `Bearer ${secret}` } : {};
}

async function reachable(
  fetchImpl: typeof fetch,
  profile: AiProfile,
  secret: () => string | null,
): Promise<boolean> {
  try {
    const res = await fetchImpl(endpoint(profile, profile.check_path), {
      method: "GET",
      headers: authorization(secret()),
      redirect: "error",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

export type AiPayload = Record<string, string | number | boolean | string[]>;

/**
 * Only the fields `AI_FEATURES` lists for `feature`, each flat: text (at
 * most the send's `max_chars`, else 20,000 characters), a number, a yes or
 * no, or a list of text. Anything else refuses the whole
 * request, so a caller can't pass a record, a secret or an unlisted field.
 */
export function projectPayload(
  feature: AiFeature,
  input: Record<string, unknown>,
): { ok: true; data: AiPayload } | { ok: false; field: string } {
  const allowed = new Map(
    AI_FEATURES[feature].sends.map((s) => [s.field, s.max_chars ?? MAX_TEXT]),
  );
  const data: AiPayload = {};
  for (const [field, value] of Object.entries(input)) {
    const max = allowed.get(field);
    if (max === undefined) return { ok: false, field };
    const text = (v: unknown): v is string =>
      typeof v === "string" && v.length <= max;
    if (
      text(value) ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    )
      data[field] = value;
    else if (Array.isArray(value) && value.every(text)) data[field] = value;
    else return { ok: false, field };
  }
  return { ok: true, data };
}

export type AiSendResult =
  | { sent: true; status: number; body: unknown }
  | {
      sent: false;
      reason:
        | "site_off"
        | "site_missing"
        | "feature_off"
        | "unavailable"
        | "refused_field"
        /** Who asked may not use the feature at the site now. */
        | "not_allowed"
        /** Not the destination or the data the person was shown. */
        | "changed"
        /**
         * It was sent, and AI was switched off or pointed elsewhere before the
         * answer could be used, even if it is back on. Asking again may work.
         */
        | "withheld";
      field?: string;
    }
  | { sent: false; reason: "unreachable" };

/**
 * What a person needs at the site for a feature that goes out only in their
 * name, and only where they were shown it goes.
 */
const SENDER_NEEDS: Partial<Record<AiFeature, Action>> = {
  import_matching: "importRecords",
};

type Sent = Extract<AiSendResult, { sent: true }>;
type Unsent = Exclude<AiSendResult, { sent: true }>;

/**
 * SQL for the site's settings as far as `features` go: it changes when AI or
 * one of them is switched or the destination moves, so off and on again still
 * reads as a change, and when a restore makes this another install. Another
 * feature or a new key for the same destination leaves it. `site` is SQL.
 * With `anywhere`, moving the destination leaves it too.
 */
export function aiPeriodSql(
  site: string,
  features: readonly AiFeature[],
  anywhere = false,
): string {
  // What an entry's row meant; before the first, what having none means.
  const moved = (read: (row: string) => string) =>
    `${read("e.before_value")} IS DISTINCT FROM ${read("e.after_value")}`;
  const changes = [
    ...(anywhere
      ? [moved((row) => `coalesce(${row} ->> 'mode', 'on') = 'off'`)]
      : [
          moved((row) => `coalesce(${row} ->> 'mode', 'on')`),
          moved((row) => `${row} ->> 'profile_id'`),
        ]),
    ...features.map((feature) =>
      moved(
        (row) =>
          `coalesce(${row} -> 'features' ->> '${feature}', '${aiFeatureOn(feature, undefined)}')`,
      ),
    ),
  ];
  // i18n-ignore: SQL
  const changed = changes.join(" OR ");
  return `(SELECT concat_ws(':', (SELECT id FROM sync_epoch), max(e.id))
    FROM site_ai_setting a JOIN audit_entry e
      ON e.table_name = 'site_ai_setting' AND e.record_id = a.id
    WHERE a.site_id = ${site} AND (${changed}))`;
}

export async function aiPeriod(
  db: Db,
  siteId: string,
  features: readonly AiFeature[],
  anywhere = false,
): Promise<string> {
  const { rows } = await db.query<{ period: string }>(
    `SELECT ${aiPeriodSql("$1", features, anywhere)} AS period`,
    [siteId],
  );
  return rows[0]?.period ?? "";
}

/** SQL for whether an Admin has switched AI or `feature` off at `site`, itself SQL. */
export const aiSwitchedOffSql = (site: string, feature: AiFeature) =>
  `EXISTS (SELECT 1 FROM site_ai_setting a
    WHERE a.site_id = ${site} AND a.deleted_at IS NULL AND (a.mode = 'off'
      OR coalesce(a.features ->> '${feature}', '${aiFeatureOn(feature, undefined)}') = 'false'))`;

/** Of each answer and receipt the gateway gave: why it may no longer be used. */
const rechecks = new WeakMap<
  object,
  (client?: PoolClient) => Promise<Unsent | null>
>();

/**
 * Why an answer the gateway gave may no longer be kept or shown, or null. Ask
 * again after waiting for anything else. To keep one, ask with the client of
 * the transaction that does, before it locks anything: the site's AI settings
 * then can't change until it ends.
 */
export async function aiWithheld(
  given: Sent | AiReceipt,
  client?: PoolClient,
): Promise<Unsent | null> {
  return (await rechecks.get(given)?.(client)) ?? null;
}

/** `answer`, or why it may no longer be used (`aiWithheld`). */
export async function stillUsable(
  answer: AiSendResult,
  client?: PoolClient,
): Promise<AiSendResult> {
  return (answer.sent && (await aiWithheld(answer, client))) || answer;
}

/** Whether nothing came back because AI is off for this at the site. */
export const isAiOff = ({ reason }: Unsent) =>
  reason === "site_off" ||
  reason === "feature_off" ||
  reason === "site_missing";

/** Which destination got a request, and a checksum of the exact bytes it was sent. */
export interface AiReceipt {
  profile: AiProfileView;
  sha256: string;
}

/**
 * Node's fetch says when a request's last byte has gone to the network, which
 * comes before its headers do and is where the disclosure ends: from then on a
 * switch-off can't take it back. `leaving` runs the callback of the request
 * started inside it. Without that signal, headers confirm the send is done.
 * A settings writer can also make an unfinished transport give up its lock.
 */
const leaving = new AsyncLocalStorage<() => void>();
const left = new WeakMap<object, () => void>();
type Told = { request: { method?: string } };
subscribe("undici:request:create", (told) => {
  const { request } = told as Told;
  const say = leaving.getStore();
  if (say && request.method === "POST") left.set(request, say);
});
subscribe("undici:request:bodySent", (told) =>
  left.get((told as Told).request)?.(),
);

/** The only way AI feature code reaches a provider. Nothing in the browser calls it. */
export interface AiGateway {
  /**
   * Whether `feature` would be sent at the site now: AI on with a destination
   * ready and the feature on. Off, unavailable and feature off are all false.
   * It doesn't call the provider. Inside a transaction, pass its client so
   * the check doesn't take a second connection from the pool.
   */
  ready(siteId: string, feature: AiFeature, db?: Db): Promise<boolean>;
  send(
    siteId: string,
    feature: AiFeature,
    input: Record<string, unknown>,
    /** Ends the request before the gateway's own time limit. */
    signal?: AbortSignal,
    /** Who asks. A feature in `SENDER_NEEDS` goes nowhere without them. */
    person?: string,
    /** The settings' disclosure they were shown. Needed wherever `person` is. */
    disclosure?: string,
    /**
     * Further features this request rests on. Each must be on, and allowed and
     * disclosed to `person`, as `feature` is.
     */
    also?: readonly AiFeature[],
    /** Recheck the requesting session after waiting for settings and roles. */
    sessionId?: string,
    /**
     * Asked last, while the site's AI settings can't change: false sends
     * nothing, because what `input` was made from has changed. What it locks
     * is held until the request has started to leave, never for the answer.
     */
    still?: (db: PoolClient) => Promise<boolean>,
  ): Promise<AiSendResult>;
}

/** The gateway, for a feature that keeps a record of what was asked. */
export interface AiReceiptGateway extends AiGateway {
  send(
    ...request: Parameters<AiGateway["send"]>
  ): Promise<Unsent | (Sent & { receipt: AiReceipt })>;
}

export function createAiGateway({
  pool,
  config,
  fetch: fetchImpl = fetch,
}: {
  pool: Pool;
  config: AiConfig;
  fetch?: typeof fetch;
}): AiReceiptGateway {
  return {
    async ready(siteId, feature, db = pool) {
      const site = await db.query(
        "SELECT 1 FROM site WHERE id = $1 AND deleted_at IS NULL",
        [siteId],
      );
      if (site.rowCount === 0) return false;
      const row = await readRow(db, siteId);
      return (
        policyFor(config, siteId, row).kind === "ready" &&
        featuresOf(row)[feature]
      );
    },

    async send(
      siteId,
      feature,
      input,
      signal,
      person,
      disclosure,
      also = [],
      sessionId,
      still,
    ) {
      const features = [feature, ...also];
      const limit = AbortSignal.timeout(SEND_TIMEOUT_MS);
      /** Ends a request nobody will read the answer of. */
      const given = new AbortController();
      const payload = projectPayload(feature, input);
      const guarded = features.flatMap((each) => {
        const action = SENDER_NEEDS[each];
        return action ? [{ each, action }] : [];
      });
      const scopes = [
        transportKey(siteId),
        ...new Set(features.map((each) => transportKey(siteId, each))),
      ];
      const holdTransport = async (client: PoolClient) => {
        for (const scope of scopes) await lockAi(client, scope, "shared");
      };

      /**
       * Holds the settings, and says where this may go now or why nowhere.
       * `after` it was sent, a move to another destination takes nothing from a
       * person who was shown the one that answered (#1486).
       */
      async function allowed(
        client: PoolClient,
        after = false,
      ): Promise<
        | {
            policy: Extract<Policy, { kind: "ready" }>;
            data: AiPayload;
            period: string;
          }
        | Unsent
      > {
        const no = (reason: Unsent["reason"]) =>
          ({ sent: false, reason }) as Unsent;
        await holdAiSettings(client, siteId);
        const site = await client.query(
          "SELECT id FROM site WHERE id = $1 AND deleted_at IS NULL",
          [siteId],
        );
        if (site.rowCount === 0) return no("site_missing");
        const row = await readRow(client, siteId);
        const policy = policyFor(config, siteId, row);
        if (policy.kind === "off") return no("site_off");
        const on = featuresOf(row);
        if (!features.every((each) => on[each])) return no("feature_off");
        if (policy.kind === "unavailable") return no("unavailable");
        if (!payload.ok)
          return {
            sent: false,
            reason: "refused_field",
            field: payload.field,
          } as const;
        if (guarded.length > 0) {
          if (!person) return no("not_allowed");
          await holdRoles(client, person);
          for (const { action } of guarded)
            if (!(await mayStill(client, person, siteId, action)))
              return no("not_allowed");
          // Of the same row and policy the request below uses.
          for (const { each } of guarded)
            if (
              !after &&
              disclosure !== disclosureId(config, siteId, row, each)
            )
              return no("changed");
        }
        if (sessionId) {
          const active = await client.query(
            "SELECT 1 FROM auth_session WHERE id = $1 AND person_id = $2 AND deleted_at IS NULL",
            [sessionId, person],
          );
          if (!active.rowCount) return no("not_allowed");
        }
        return {
          policy,
          data: payload.data,
          period: await aiPeriod(client, siteId, features, guarded.length > 0),
        };
      }

      const answered = await withActor<
        | {
            response: Promise<Response>;
            receipt: AiReceipt;
            period: string;
            switching: boolean;
          }
        | Unsent
      >(pool, "system:ai", async ({ client }) => {
        await holdTransport(client);
        await client.query("SAVEPOINT sender");
        const now = await allowed(client);
        if ("sent" in now) return now;
        const { policy, period } = now;
        const sent = JSON.stringify({ feature, data: now.data });
        if (still) {
          if (!(await still(client))) return { sent: false, reason: "changed" };
        }
        try {
          let went = () => {};
          const gone = new Promise<void>((resolve) => {
            went = resolve;
          });
          const response = leaving.run(went, () =>
            fetchImpl(endpoint(policy.profile, policy.profile.request_path), {
              method: "POST",
              headers: {
                "content-type": "application/json",
                ...authorization(policy.secret()),
              },
              body: sent,
              redirect: "error",
              signal: AbortSignal.any([
                limit,
                given.signal,
                ...(signal ? [signal] : []),
              ]),
            }),
          );
          // Keep transport scopes until the bytes leave or the send is
          // canceled. The settings snapshot and sender locks can go now.
          const watch = new AbortController();
          const released = client.query("ROLLBACK TO SAVEPOINT sender");
          const writer = released.then(() =>
            settingsWriterWaiting(client, scopes, watch.signal),
          );
          let switching: boolean;
          try {
            const [first] = await Promise.all([
              Promise.race([response, gone, writer]),
              released,
            ]);
            switching = first === true;
            if (switching) given.abort();
          } finally {
            watch.abort();
            // Drain any in-flight query before returning the connection.
            await writer;
          }
          return {
            response,
            switching,
            period,
            receipt: {
              profile: view(policy.profile),
              sha256: createHash("sha256").update(sent).digest("hex"),
            },
          };
        } catch {
          given.abort();
          return { sent: false, reason: "unreachable" };
        }
      }).catch((err) => {
        given.abort();
        throw err;
      });
      if ("sent" in answered) return answered;
      const { receipt, period } = answered;
      // What may no longer be shown is dropped, and none of it is logged.
      const recheck = async (client: PoolClient): Promise<Unsent | null> => {
        const now = await allowed(client, true);
        if (!("sent" in now))
          return now.period === period
            ? null
            : { sent: false, reason: "withheld" };
        // The other reasons say that nothing was sent.
        return isAiOff(now) || now.reason === "not_allowed"
          ? now
          : { sent: false, reason: "withheld" };
      };
      const ask = (client?: PoolClient) =>
        client
          ? recheck(client)
          : withActor(pool, "system:ai", (tx) => recheck(tx.client));
      if (answered.switching)
        return withActor(pool, "system:ai", async ({ client }) => {
          // The writer can hold a transport lock before it takes the settings
          // lock. Queue behind it in transport-first order in a fresh transaction.
          await holdTransport(client);
          return (await recheck(client)) ?? { sent: false, reason: "withheld" };
        });
      const response = await answered.response.catch(() => null);
      if (!response) return { sent: false, reason: "unreachable" };
      const answer = {
        sent: true as const,
        status: response.status,
        body: await response.json().catch(() => null),
        receipt,
      };
      const withheld = await ask();
      if (withheld) return withheld;
      rechecks.set(answer, ask);
      rechecks.set(receipt, ask);
      return answer;
    },
  };
}

export interface AiService {
  view(
    personId: string,
    siteId: string,
  ): Promise<AiSettingsView | AiSettingsError>;
  setFeature(
    personId: string,
    siteId: string,
    feature: AiFeature,
    on: boolean,
  ): Promise<AiSettingsView | AiSettingsError>;
  /** `web`: the request carries a browser session, not a phone's token. */
  setProvider(
    personId: string,
    siteId: string,
    web: boolean,
    request: AiProviderRequest,
  ): Promise<AiSettingsView | AiSettingsError>;
}

const NOT_FOUND = { error: "not_found" } as const;
const NOT_ALLOWED = { error: "not_allowed" } as const;

async function access(
  db: Db,
  personId: string,
  siteId: string,
): Promise<{ held: HeldRoles } | { error: AiSettingsError }> {
  const site = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (site.rowCount === 0) return { error: NOT_FOUND };
  const held = await rolesAt(db, personId, siteId);
  return mayEditSite(held) ? { held } : { error: NOT_ALLOWED };
}

async function mayStill(
  client: PoolClient,
  person: string,
  siteId: string,
  action: Action,
): Promise<boolean> {
  const site = await client.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [person, siteId],
  );
  return (
    site.rowCount !== 0 && mayDo(await rolesAt(client, person, siteId), action)
  );
}

/** Holds the site's AI settings as they are until this transaction ends. */
export const holdAiSettings = (client: PoolClient, siteId: string) =>
  lockAi(client, settingsKey(siteId), "shared");

const settingsKey = (siteId: string) => `ai_setting:${siteId}`;
const transportKey = (siteId: string, feature?: AiFeature) =>
  `ai_transport:${siteId}:${feature ?? ""}`;

async function lockAi(
  client: PoolClient,
  key: string,
  mode: "shared" | "exclusive",
) {
  const lock =
    mode === "shared"
      ? "pg_advisory_xact_lock_shared"
      : "pg_advisory_xact_lock";
  await client.query(`SELECT ${lock}(hashtextextended($1, 0))`, [key]);
}

/** A queued exclusive lock is visible to senders in every worker, before
 * the settings transaction can change any rows. Only watch until the send
 * leaves. PostgreSQL queues later senders behind the writer. */
async function settingsWriterWaiting(
  client: PoolClient,
  scopes: readonly string[],
  stop: AbortSignal,
): Promise<boolean> {
  while (!stop.aborted) {
    await pause(100, undefined, { signal: stop }).catch(() => {});
    if (stop.aborted) break;
    // pg_locks splits a bigint advisory lock key into two unsigned halves.
    const { rowCount } = await client.query(
      `SELECT 1 FROM pg_locks,
         unnest($1::text[]) AS scope,
         hashtextextended(scope, 0) AS key
       WHERE locktype = 'advisory' AND objsubid = 1
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
         AND classid::bigint = ((key >> 32) & 4294967295)
         AND objid::bigint = (key & 4294967295)
         AND mode = 'ExclusiveLock' AND NOT granted
       LIMIT 1`,
      [scopes],
    );
    if (rowCount) return true;
  }
  return false;
}

export function createAiService({
  pool,
  config,
  fetch: fetchImpl = fetch,
}: {
  pool: Pool;
  config: AiConfig;
  fetch?: typeof fetch;
}): AiService {
  /** `settles`: the change sets AI up, so it is no longer off since a restore (#1487). */
  async function save(
    personId: string,
    siteId: string,
    change: (
      row: AiRow | null,
    ) => Record<string, unknown> | AiSettingsError | null,
    {
      settles = false,
      feature,
    }: { settles?: boolean; feature?: AiFeature } = {},
  ): Promise<AiSettingsView | AiSettingsError> {
    return withActor(pool, personId, async (tx) => {
      await holdRoles(tx.client, personId);
      const allowed = await access(tx.client, personId, siteId);
      if ("error" in allowed) return allowed.error;
      // Serialize writers before deciding whether this is a real change.
      await lockAi(tx.client, `ai_setting_writer:${siteId}`, "exclusive");
      const row = await readRow(tx.client, siteId);
      const asked = change(row);
      if (asked && "error" in asked) return asked as AiSettingsError;
      const changes = Object.fromEntries(
        Object.entries(asked ?? {}).filter(
          ([k, v]) =>
            JSON.stringify(row?.[k as keyof AiRow] ?? null) !==
            JSON.stringify(v),
        ),
      );
      let saved = row;
      const changed = Object.keys(changes).length > 0;
      if (changed)
        await lockAi(tx.client, transportKey(siteId, feature), "exclusive");
      if (changed || settles)
        await lockAi(tx.client, settingsKey(siteId), "exclusive");
      if (changed) {
        await actAs(tx, allowed.held, "editSites");
        saved = row
          ? await updateRecord<AiRow>(tx, "site_ai_setting", row.id, changes)
          : await createRecord<AiRow>(tx, "site_ai_setting", {
              site_id: siteId,
              mode: modeOf(config, null),
              ...changes,
            });
      }
      if (settles) await settleOff(tx.client, "ai", siteId);
      return settingsView(config, siteId, saved);
    });
  }

  return {
    async view(personId, siteId) {
      const allowed = await access(pool, personId, siteId);
      if ("error" in allowed) return allowed.error;
      const row = await readRow(pool, siteId);
      const settings = settingsView(config, siteId, row);
      const policy = policyFor(config, siteId, row);
      if (policy.kind !== "ready") return settings;
      if (await reachable(fetchImpl, policy.profile, policy.secret))
        return settings;
      return {
        ...settings,
        status: {
          kind: "unavailable",
          reason: "unreachable",
          provider: view(policy.profile),
        },
      };
    },

    setFeature(personId, siteId, feature, on) {
      return save(
        personId,
        siteId,
        (row) =>
          featuresOf(row)[feature] === on
            ? null
            : { features: { ...(row?.features ?? {}), [feature]: on } },
        { feature },
      );
    },

    async setProvider(personId, siteId, web, request) {
      const allowed = await access(pool, personId, siteId);
      if ("error" in allowed) return allowed.error;
      const before = await readRow(pool, siteId);
      if ((before?.version ?? 0) !== request.version)
        return { error: "settings_changed" };
      const { mode } = request;
      if (!isAiSetupMode(mode)) {
        if (mode === "on" && config.install !== "cloud")
          return { error: "invalid", field: "mode", problem: "not_available" };
        const change = (row: AiRow | null) => {
          if ((row?.version ?? 0) !== request.version)
            return { error: "settings_changed" } as const;
          const current = modeOf(config, row);
          if (current === mode) return null;
          return mode === "off" ? { mode, resume_mode: current } : { mode };
        };
        return save(personId, siteId, change, { settles: mode !== "off" });
      }

      if (!web) return { error: "web_only" };
      if (mode === "local" && config.install !== "self_host")
        return { error: "invalid", field: "mode", problem: "not_available" };
      if (!request.profile_id)
        return { error: "invalid", field: "profile_id", problem: "required" };
      const profile = catalogFor(config, mode).find(
        (p) => p.id === request.profile_id,
      );
      if (!profile)
        return {
          error: "invalid",
          field: "profile_id",
          problem: "not_available",
        };
      const key = config.secretKey;
      if (!key) throw new Error("AI catalog loaded without HUM_AI_SECRET_KEY");
      const where = { siteId, mode, profileId: profile.id };
      const typed = request.secret?.trim() || null;
      let kept: string | null = null;
      if (
        !typed &&
        before?.slot_mode === mode &&
        before.profile_id === profile.id &&
        before.secret
      ) {
        try {
          kept = openSecret(key, where, before.secret);
        } catch {
          return { error: "invalid", field: "secret", problem: "required" };
        }
      }
      const secret = typed ?? kept;
      if (!secret && mode !== "local")
        return { error: "invalid", field: "secret", problem: "required" };
      if (!(await reachable(fetchImpl, profile, () => secret)))
        return { error: "check_failed", provider: profile.label };

      const change = (row: AiRow | null) => {
        if ((row?.version ?? 0) !== request.version)
          return { error: "settings_changed" } as const;
        const slot = {
          mode,
          slot_mode: mode,
          profile_id: profile.id,
          profile_label: profile.label,
        };
        if (kept) return slot;
        return {
          ...slot,
          secret: typed && sealSecret(key, where, typed),
          secret_last4: typed && typed.length >= 12 ? typed.slice(-4) : null,
          secret_replaced_at: typed && new Date(),
        };
      };
      return save(personId, siteId, change, { settles: true });
    },
  };
}
