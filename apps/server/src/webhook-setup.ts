import { randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  isNotificationKind,
  isRole,
  type NotificationKind,
  nameProblem,
  type PrivateAddresses,
  type PrivateAddressesAnswer,
  type PrivateAddressesChange,
  type PrivateAddressesSaved,
  peopleOnly,
  type Role,
  sameRoles,
  type WebhookAccount,
  type WebhookAccounts,
  type WebhookAnswer,
  type WebhookCreate,
  type WebhookDetail,
  type WebhookEdit,
  type WebhookInstall,
  type WebhookIntent,
  type WebhookList,
  type WebhookLogQuery,
  type WebhookRemoved,
  type WebhookResend,
  type WebhookResent,
  type WebhookSaved,
  type WebhookSecretIssued,
  type WebhookSettings,
  type WebhookSetupError,
  type WebhookTestAnswer,
  type WebhookVersionIntent,
  type WebhookView,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  type PersonRoles,
  personRoles,
  rolesAt,
  rolesOf,
  siteVisibleTo,
} from "./access.ts";
import type { InstallStatement } from "./ai.ts";
import { rulesCalling } from "./automation-rules.ts";
import { refreshSitePartReadiness } from "./part-reservation-store.ts";
import {
  changeSiteRoles,
  lockPerson,
  requesterSitesProblem,
} from "./people.ts";
import { openValue, sealValue } from "./sealed-value.ts";
import type {
  WebhookAddressNeeds,
  WebhookAddressPolicy,
} from "./webhook-address.ts";
import {
  drainWebhooks,
  errorKind,
  resendWebhook,
  startWebhooks,
  TURN_MS,
  testWebhook,
  type WebhookQueue,
} from "./webhook-delivery.ts";
import {
  loggedDeliveries,
  SKIPPED_SINCE_OFF,
  webhookLog,
  webhookLogDetail,
} from "./webhook-log.ts";
import type {
  createWebhookSaveCheck,
  WebhookSaveCheckResult,
} from "./webhook-send.ts";
import type { WebhookSecrets } from "./webhook-signature.ts";

/**
 * Webhooks an Admin sets up at a site, and what the worker needs to send one
 * (#1490; Webhook rules 1, 2, 4 and 7 to 9). A refusal is an answer; what is
 * thrown never holds an address or a secret.
 */

/** What `createWebhookSender` needs from Hum's settings, and who it sends as. */
export interface WebhookDeliveryTarget {
  siteId: string;
  address: string;
  policy: WebhookAddressPolicy;
  secrets: WebhookSecrets;
  events: NotificationKind[];
  accountId: string;
  held: HeldRoles;
}

export type WebhookNotSent =
  | "removed"
  | "off"
  | "no_access"
  | "no_secret"
  | "secret_unavailable";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_PREFIX = "whsec_";
const SECRET_BYTES = 32;
const OLD_SECRET_WORKS_MS = 24 * 60 * 60_000;

/** One try `t` as `WebhookAnswer`. */
const ANSWER = `jsonb_build_object('at', t.tried_at, 'outcome', t.outcome,
  'status', t.status, 'refusal', t.refusal)`;

type Db = Pool | PoolClient;

interface WebhookRow extends RecordFields {
  site_id: string;
  name: string;
  address: string | null;
  address_needs: WebhookAddressNeeds;
  events: string[];
  account_id: string;
  off_reason: NonNullable<WebhookView["off"]>["reason"] | null;
  off_since: Date | null;
}

interface WebhookFound extends WebhookRow {
  last_accepted_at: Date | null;
  skipped_count: number;
  resendable_count: number;
  retrying_count: number;
  retrying_last: WebhookAnswer | null;
  failed_tries: number | null;
  failed_first_at: Date | null;
  failed_last: WebhookAnswer | null;
  paused_by_name: string | null;
  dedicated: boolean;
  account_name: string;
  updated_by_name: string | null;
  secret_id: string | null;
  secret_issued_at: Date | null;
  old_secret_works_until: Date | null;
}

interface SecretRow extends RecordFields {
  secret_ciphertext: string;
  works_until: Date | null;
}

interface SettingRow extends RecordFields {
  private_addresses: PrivateAddresses;
}

type Draft = Omit<WebhookSettings, "events" | "account"> & {
  events: NotificationKind[];
  account: { id: string } | { role: Role };
};

/** Thrown to undo a transaction, and answered as the refusal it holds. */
class Refusal extends Error {
  readonly refused: WebhookSetupError;
  constructor(refused: WebhookSetupError) {
    super(refused.error);
    this.refused = refused;
  }
}

function refuse(refused: WebhookSetupError): never {
  throw new Refusal(refused);
}

/** Turns a refusal into its answer. Of any other error only its kind goes on. */
async function answered<T>(
  run: () => Promise<T>,
): Promise<T | WebhookSetupError> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refusal) return error.refused;
    throw new Error(`Webhook request failed (${errorKind(error)})`);
  }
}

/** As the database writes it: a secret is sealed to its ids, so one spelling only. */
function uuidOf(
  id: string,
  error: "not_found" | "bad_request" = "not_found",
): string {
  return UUID.test(id) ? id.toLowerCase() : refuse({ error });
}

function draftOf(settings: WebhookSettings): Draft {
  const name = settings.name.trim();
  const problem = nameProblem(name);
  if (problem === "blank" || problem === "too_long")
    refuse({ error: "invalid", field: "name", problem });
  const address = settings.address.trim();
  if (address === "")
    refuse({ error: "invalid", field: "address", problem: "blank" });
  // A URL parser drops or rewrites these, so what is kept wouldn't be what is sent to.
  if (/[\s\p{Cc}]/u.test(address))
    refuse({ error: "address_refused", reason: "invalid_address" });
  const events = [...new Set(settings.events)].sort();
  const mayAskFor = (kind: string): kind is NotificationKind =>
    isNotificationKind(kind) && !peopleOnly.has(kind);
  if (!events.every(mayAskFor))
    refuse({ error: "invalid", field: "events", problem: "unknown" });
  const { account } = settings;
  if ("id" in account)
    return {
      name,
      address,
      events,
      account: UUID.test(account.id)
        ? { id: account.id.toLowerCase() }
        : refuse({ error: "account_unavailable" }),
    };
  if (!isRole(account.role))
    refuse({ error: "invalid", field: "role", problem: "unknown" });
  return { name, address, events, account: { role: account.role } };
}

function fits(needs: WebhookAddressNeeds, allowed: PrivateAddresses): boolean {
  if (needs === "nothing" || allowed === "http") return true;
  return needs === "private" && allowed === "https";
}

/** An Admin of the site who signs in themselves, or a refusal. */
async function access(
  db: Db,
  actorId: string,
  siteId: string,
): Promise<{ actor: PersonRoles; held: HeldRoles }> {
  const site = await db.query<{ staff: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM login l WHERE l.person_id = $1::uuid
              AND l.kind = 'staff' AND l.deleted_at IS NULL) AS staff
     FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [actorId, siteId],
  );
  const [found] = site.rows;
  if (!found) refuse({ error: "not_found" });
  const actor = await personRoles(db, actorId);
  const held = heldAt(actor, siteId);
  if (!found.staff || !mayDo(held, "setUpWebhooks"))
    refuse({ error: "role_refused" });
  return { actor, held };
}

/** The outside accounts a webhook here may run as. One made for a webhook isn't among them. */
async function accountsAt(db: Db, siteId: string): Promise<WebhookAccount[]> {
  const { rows } = await db.query<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM agent a
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     JOIN site s ON s.organisation_id = a.organisation_id
     WHERE s.id = $1 AND a.kind <> 'webhook' AND a.acts_for_id IS NULL
     ORDER BY lower(p.name), p.id`,
    [siteId],
  );
  const roles = await rolesOf(
    db,
    rows.map((r) => r.id),
  );
  return rows.flatMap(({ id, name }) => {
    const person = roles.get(id);
    const held = person ? heldList(heldAt(person, siteId)) : [];
    return held.length > 0 ? [{ id, name, roles: held }] : [];
  });
}

async function readSetting(db: Db, siteId: string) {
  const { rows } = await db.query<SettingRow>(
    `SELECT * FROM site_webhook_setting WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  return rows[0];
}

const answerOf = (last: WebhookAnswer): WebhookAnswer => ({
  ...last,
  at: new Date(last.at).toISOString(),
});

function offOf(row: WebhookFound): WebhookView["off"] {
  const { off_reason: reason, off_since, failed_tries: tries } = row;
  if (!reason || !off_since) return null;
  return {
    reason,
    since: off_since.toISOString(),
    ...(reason === "paused" && { by_name: row.paused_by_name }),
    ...(tries &&
      row.failed_first_at &&
      row.failed_last && {
        failed: {
          tries,
          first_at: row.failed_first_at.toISOString(),
          last: answerOf(row.failed_last),
        },
      }),
  };
}

export function createWebhookSetup({
  pool,
  statement,
  secretKey,
  check,
  delivery,
  mailer,
  now = () => new Date(),
}: {
  pool: Pool;
  /** What the operator's file says, never a value from a request or a default. */
  statement: InstallStatement;
  secretKey: Buffer | null;
  check: ReturnType<typeof createWebhookSaveCheck>;
  mailer?: WebhookQueue["mailer"];
  delivery?: Omit<
    WebhookQueue,
    "mailer" | "pool" | "now" | "setup" | "webhookPayload"
  > &
    // Without it only a test is sent, which carries no record.
    Partial<Pick<WebhookQueue, "webhookPayload">> & {
      /** How long after it is asked a resend may still start one. */
      resendMs?: number;
    };
  now?: () => Date;
}) {
  const install: WebhookInstall = statement.stated ?? "unstated";

  /** Only a stated self-host may allow any, whatever a stored or restored row says. */
  function policyOf(allowed: PrivateAddresses): WebhookAddressPolicy {
    return install === "self_host"
      ? { install, privateAddresses: allowed }
      : { install };
  }

  async function allowedAt(db: Db, siteId: string): Promise<PrivateAddresses> {
    return (await readSetting(db, siteId))?.private_addresses ?? "refused";
  }

  const boundTo = (siteId: string, webhookId: string, secretId: string) =>
    `hum-webhook:${siteId}:${webhookId}:${secretId}`;

  function keyHere(): Buffer {
    return secretKey ?? refuse({ error: "webhook_secret_unavailable" });
  }

  async function find(
    db: Db,
    siteId: string,
    webhookId?: string,
  ): Promise<WebhookFound[]> {
    const logged = loggedDeliveries("$2");
    const { rows } = await db.query<WebhookFound>(
      `SELECT w.*, stats.*, retrying.last AS retrying_last,
              failed.tries AS failed_tries, failed.first_at AS failed_first_at,
              failed.last AS failed_last, a.kind = 'webhook' AS dedicated,
              p.name AS account_name, pauser.name AS paused_by_name,
              editor.name AS updated_by_name, current.id AS secret_id,
              current.created_at AS secret_issued_at,
              (SELECT max(old.works_until) FROM webhook_secret old
               WHERE old.webhook_id = w.id AND old.deleted_at IS NULL
                 AND old.works_until > $2) AS old_secret_works_until
       FROM webhook w
       CROSS JOIN LATERAL (
         SELECT max((SELECT max(t.tried_at) FROM webhook_try t
                     WHERE t.delivery_id = d.id AND t.outcome = 'accepted')) AS last_accepted_at,
                count(*) FILTER (WHERE ${SKIPPED_SINCE_OFF})::int AS skipped_count,
                count(*) FILTER (WHERE d.result IN ('failed', 'skipped'))::int AS resendable_count,
                count(*) FILTER (WHERE d.result = 'retry')::int AS retrying_count
         FROM (${logged}) d WHERE d.webhook_id = w.id
       ) stats
       LEFT JOIN LATERAL (
         SELECT ${ANSWER} AS last
         FROM (${logged}) d JOIN webhook_try t ON t.delivery_id = d.id
         WHERE d.webhook_id = w.id AND d.result = 'retry'
         ORDER BY t.tried_at DESC, t.attempt DESC LIMIT 1
       ) retrying ON true
       LEFT JOIN LATERAL (
         -- Its tries ran out. Those the switch-off stopped say so in stopped_by.
         SELECT count(*)::int AS tries, min(t.tried_at) AS first_at,
                (array_agg(${ANSWER} ORDER BY t.attempt DESC))[1] AS last
         FROM (${logged}) d JOIN webhook_try t ON t.delivery_id = d.id
         WHERE w.off_reason = 'failures' AND d.webhook_id = w.id AND d.result = 'failed'
           AND d.event_id IS NOT NULL AND d.stopped_by IS NULL
         GROUP BY d.id HAVING bool_or(NOT t.manual)
         ORDER BY max(t.tried_at) FILTER (WHERE NOT t.manual) DESC LIMIT 1
       ) failed ON true
       JOIN agent a ON a.id = w.account_id
       JOIN person p ON p.id = w.account_id
       LEFT JOIN person pauser ON pauser.id = w.paused_by
       LEFT JOIN person editor ON editor.id::text = w.updated_by
       LEFT JOIN webhook_secret current ON current.webhook_id = w.id
         AND current.deleted_at IS NULL AND current.works_until IS NULL
       WHERE w.site_id = $1 AND w.deleted_at IS NULL
         AND ($3::uuid IS NULL OR w.id = $3::uuid)
       ORDER BY lower(w.name), w.id`,
      [siteId, now(), webhookId ?? null],
    );
    return rows;
  }

  async function findOne(db: Db, siteId: string, webhookId: string) {
    const [row] = await find(db, siteId, webhookId);
    return row;
  }

  async function views(
    db: Db,
    siteId: string,
    rows: readonly WebhookFound[],
  ): Promise<WebhookView[]> {
    const roles = await rolesOf(
      db,
      rows.map((row) => row.account_id),
    );
    const callers = await rulesCalling(
      db,
      siteId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const account = roles.get(row.account_id);
      return {
        id: row.id,
        version: row.version,
        name: row.name,
        address: row.address,
        events: row.events.filter(isNotificationKind),
        account: {
          id: row.account_id,
          name: row.account_name,
          roles: account ? heldList(heldAt(account, siteId)) : [],
          dedicated: row.dedicated,
        },
        ...(row.last_accepted_at && {
          last_accepted_at: row.last_accepted_at.toISOString(),
        }),
        ...(!row.off_reason &&
          row.retrying_last && {
            retrying: {
              count: row.retrying_count,
              last: answerOf(row.retrying_last),
            },
          }),
        ...(row.off_reason || row.skipped_count
          ? { skipped_count: row.skipped_count }
          : {}),
        called_by: callers.get(row.id) ?? [],
        resendable_count: row.resendable_count,
        off: offOf(row),
        secret_issued_at: row.secret_issued_at?.toISOString() ?? null,
        old_secret_works_until:
          row.old_secret_works_until?.toISOString() ?? null,
        updated_at: row.updated_at.toISOString(),
        updated_by_name: row.updated_by_name,
      };
    });
  }

  async function viewOf(
    db: Db,
    siteId: string,
    webhookId: string,
  ): Promise<WebhookView> {
    const [webhook] = await views(
      db,
      siteId,
      await find(db, siteId, webhookId),
    );
    return webhook ?? refuse({ error: "not_found" });
  }

  /**
   * Whether the intent was applied before, as `as`, to this webhook. One used
   * for anything else, here or at another site, is a conflict that shows
   * nothing of it.
   */
  async function applied(
    db: Db,
    intent: string,
    as: "create" | "edit" | "secret" | "remove" | "setting" | "command",
    siteId: string,
    webhookId: string | null,
  ): Promise<boolean> {
    const { rows } = await db.query<{
      used: string;
      site_id: string;
      webhook_id: string | null;
    }>(
      `SELECT 0 AS n, 'reserved' AS used,site_id,NULL::uuid AS webhook_id FROM webhook_command WHERE intent=$1
       UNION ALL SELECT 1, 'create' AS used, site_id, id AS webhook_id FROM webhook WHERE id = $1
       UNION ALL
       SELECT 2, 'secret', site_id, webhook_id FROM webhook_secret WHERE id = $1
       UNION ALL
       SELECT 3, CASE WHEN deleted_at IS NULL THEN 'edit' ELSE 'remove' END, site_id, id
       FROM webhook WHERE last_intent = $1
       UNION ALL
       SELECT 4, 'setting', site_id, NULL FROM site_webhook_setting WHERE last_intent = $1
       ORDER BY n LIMIT 1`,
      [intent],
    );
    const [use] = rows;
    if (!use) return false;
    if (
      use.used !== as ||
      use.site_id !== siteId ||
      use.webhook_id !== webhookId
    )
      refuse({ error: "intent_conflict" });
    return true;
  }

  /** The answer to a create or an edit that was already applied, or null. */
  async function savedBefore(
    db: Db,
    siteId: string,
    webhookId: string,
    as: "create" | "edit",
    intent: string,
    draft: Draft,
  ): Promise<WebhookSaved | null> {
    if (!(await applied(db, intent, as, siteId, webhookId))) return null;
    const row = await findOne(db, siteId, webhookId);
    if (!row) refuse({ error: "intent_conflict" });
    const [webhook] = await views(db, siteId, [row]);
    const { account } = draft;
    const same =
      webhook !== undefined &&
      row.name === draft.name &&
      row.address === draft.address &&
      row.events.join() === draft.events.join() &&
      ("id" in account
        ? row.account_id === account.id
        : row.dedicated && sameRoles(webhook.account.roles, [account.role]));
    if (!same) refuse({ error: "intent_conflict" });
    return { webhook, replayed: true };
  }

  /** The answer to a new secret that was already issued, or null. */
  async function issuedBefore(
    db: Db,
    siteId: string,
    webhookId: string,
    intent: string,
  ): Promise<WebhookSecretIssued | null> {
    if (!(await applied(db, intent, "secret", siteId, webhookId))) return null;
    const row = await findOne(db, siteId, webhookId);
    if (row?.secret_id !== intent) refuse({ error: "intent_conflict" });
    return {
      webhook: await viewOf(db, siteId, webhookId),
      secret: null,
      replayed: true,
    };
  }

  /** The webhook as the caller last saw it, or a refusal. */
  async function unchanged(
    db: Db,
    siteId: string,
    webhookId: string,
    version?: number,
  ): Promise<WebhookFound> {
    const row = await findOne(db, siteId, webhookId);
    if (!row) refuse({ error: "not_found" });
    if (version !== undefined && row.version !== version)
      refuse({
        error: "changed",
        by_name: row.updated_by_name,
        at: row.updated_at.toISOString(),
      });
    return row;
  }

  async function mayRunAs(db: Db, siteId: string, account: Draft["account"]) {
    if (!("id" in account)) return;
    const choices = await accountsAt(db, siteId);
    if (!choices.some(({ id }) => id === account.id))
      refuse({ error: "account_unavailable" });
  }

  /** Reaches the network, so it is called with no connection or lock held. */
  async function passes(
    address: string,
    allowed: PrivateAddresses,
  ): Promise<WebhookAddressNeeds> {
    const result = await check(address, policyOf(allowed)).catch(
      (): WebhookSaveCheckResult => ({ outcome: "no_answer" }),
    );
    if (result.outcome === "ok") return result.needs;
    if (result.outcome === "no_answer") refuse({ error: "address_no_answer" });
    if (result.reason !== "certificate")
      refuse({ error: "address_refused", reason: result.reason });
    const { reason, problem, expiredAt } = result;
    return refuse({
      error: "address_refused",
      reason,
      problem,
      ...(expiredAt && { expired_at: expiredAt.toISOString() }),
    });
  }

  /**
   * One short transaction, with the intent and the site's webhooks locked and
   * the actor's access read again. A refusal inside it writes nothing.
   */
  function write<T>(
    actorId: string,
    siteId: string,
    intent: string,
    run: (tx: ActorTx, actor: PersonRoles) => Promise<T>,
  ): Promise<T> {
    return withActor(pool, actorId, async (tx) => {
      for (const lock of [`webhook_intent:${intent}`, `webhooks:${siteId}`])
        await tx.client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [lock],
        );
      const { actor, held } = await access(tx.client, actorId, siteId);
      await actAs(tx, held, "setUpWebhooks");
      return run(tx, actor);
    });
  }

  /**
   * The one order for a save that checks an address: read, let go of the
   * database, check, then read the same again under lock and write. `ready`
   * refuses what can't be saved, and gives the address to check.
   */
  async function checkedSave<T extends WebhookSaved>(
    actorId: string,
    siteId: string,
    intent: string,
    {
      before,
      ready,
      save,
    }: {
      before: (db: Db) => Promise<T | null>;
      ready: (db: Db) => Promise<string>;
      save: (
        tx: ActorTx,
        actor: PersonRoles,
        needs: WebhookAddressNeeds,
      ) => Promise<T>;
    },
  ): Promise<T> {
    await access(pool, actorId, siteId);
    const earlier = await before(pool);
    if (earlier) return earlier;
    const address = await ready(pool);
    const allowed = await allowedAt(pool, siteId);

    const needs = await passes(address, allowed);

    return write(actorId, siteId, intent, async (tx, actor) => {
      const meanwhile = await before(tx.client);
      if (meanwhile) return meanwhile;
      if ((await allowedAt(tx.client, siteId)) !== allowed)
        refuse({ error: "settings_changed" });
      await ready(tx.client);
      return save(tx, actor, needs);
    });
  }

  /** Issues a webhook's current secret, and the only answer that shows it. */
  async function issued(
    tx: ActorTx,
    siteId: string,
    webhookId: string,
    secretId: string,
  ): Promise<WebhookSecretIssued> {
    const secret = SECRET_PREFIX + randomBytes(SECRET_BYTES).toString("base64");
    const place = boundTo(siteId, webhookId, secretId);
    await createRecord(tx, "webhook_secret", {
      id: secretId,
      site_id: siteId,
      webhook_id: webhookId,
      secret_ciphertext: sealValue(keyHere(), place, secret),
    });
    return {
      webhook: await viewOf(tx.client, siteId, webhookId),
      secret,
      replayed: false,
    };
  }

  async function liveSecrets(db: Db, webhookId: string): Promise<SecretRow[]> {
    const { rows } = await db.query<SecretRow>(
      `SELECT * FROM webhook_secret WHERE webhook_id = $1 AND deleted_at IS NULL`,
      [webhookId],
    );
    return rows;
  }

  async function clearSecrets(tx: ActorTx, secrets: readonly SecretRow[]) {
    for (const { id } of secrets)
      await removeRecord(tx, "webhook_secret", id, { secret_ciphertext: null });
  }

  /** Gives a dedicated account its one role here, by the rules for a person's. */
  async function giveRole(
    tx: ActorTx,
    actor: PersonRoles,
    siteId: string,
    accountId: string,
    role: Role,
  ) {
    // The lock order of a person's role change (`people.ts`).
    const requester =
      role === "Requester" ? await requesterSitesProblem(tx, [siteId]) : null;
    await tx.client.query("SELECT 1 FROM site WHERE id = $1 FOR KEY SHARE", [
      siteId,
    ]);
    await lockPerson(tx, accountId);
    const held = await rolesAt(tx.client, accountId, siteId);
    const refused = await changeSiteRoles(
      tx,
      tx.actor,
      actor,
      { id: accountId, company_role: null, access_ended_at: null },
      { scope: "site", site_id: siteId, from: [...held.site], roles: [role] },
      requester,
    );
    if (refused?.error === "invalid")
      refuse({
        error: "invalid",
        field: "role",
        problem: "requester_no_sign_in",
      });
    if (refused) refuse({ error: "account_unavailable" });
  }

  /** Ends a dedicated account's access; it is never used again. */
  async function endAccount(tx: ActorTx, siteId: string, accountId: string) {
    await lockPerson(tx, accountId);
    const { rows } = await tx.client.query<{ access_generation: number }>(
      "SELECT access_generation FROM person WHERE id = $1",
      [accountId],
    );
    const held = await rolesAt(tx.client, accountId, siteId);
    await updateRecord(tx, "person", accountId, {
      access_ended_at: now(),
      access_ended_by: tx.actor,
      access_generation: (rows[0]?.access_generation ?? 0) + 1,
    });
    if (held.site.includes("Storekeeper"))
      await refreshSitePartReadiness(tx, [siteId]);
  }

  /** Settles what the webhook runs as, and the account made for it, if any. */
  async function settleAccount(
    tx: ActorTx,
    actor: PersonRoles,
    siteId: string,
    draft: Draft,
    before: WebhookFound | null,
  ): Promise<string> {
    const { account, name } = draft;
    const own = before?.dedicated ? before.account_id : null;
    if ("id" in account) {
      if (own) await endAccount(tx, siteId, own);
      return account.id;
    }
    if (own) {
      await giveRole(tx, actor, siteId, own, account.role);
      if (before?.account_name !== name)
        await updateRecord(tx, "person", own, { name });
      return own;
    }
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [siteId],
    );
    const organisation_id = rows[0]?.organisation_id;
    const id = randomUUID();
    await createRecord(tx, "person", { id, organisation_id, name });
    await createRecord(tx, "agent", { id, organisation_id, kind: "webhook" });
    await giveRole(tx, actor, siteId, id, account.role);
    return id;
  }

  const fieldsOf = (
    { name, address, events }: Draft,
    needs: WebhookAddressNeeds,
    account_id: string,
    last_intent: string,
  ) => ({
    name,
    address,
    address_host: new URL(address).hostname,
    address_needs: needs,
    events,
    account_id,
    last_intent,
  });

  /**
   * Where and as whom to send right now, or why not to. For the worker, not
   * for a person: read it again before each try.
   */
  async function deliveryTarget(
    webhookId: string,
    testing = false,
    version?: number,
  ): Promise<WebhookDeliveryTarget | { notSent: WebhookNotSent }> {
    const { rows } = await pool.query<
      WebhookRow & {
        secrets: { id: string; sealed: string; current: boolean }[];
      }
    >(
      `SELECT w.*, ARRAY(
                  SELECT jsonb_build_object('id', s.id, 'sealed', s.secret_ciphertext, 'current', s.works_until IS NULL)
                  FROM webhook_secret s
                  WHERE s.webhook_id = w.id AND s.deleted_at IS NULL
                    AND (s.works_until IS NULL OR s.works_until > $2)
                  ORDER BY s.works_until DESC NULLS FIRST) AS secrets
         FROM webhook w JOIN site ON site.id = w.site_id AND site.deleted_at IS NULL
         WHERE w.id = $1 AND w.deleted_at IS NULL`,
      [webhookId, now()],
    );
    const [row] = rows;
    if (!row) return { notSent: "removed" };
    if (version !== undefined && row.version !== version)
      refuse({
        error: "changed",
        by_name: null,
        at: row.updated_at.toISOString(),
      });
    if (row.off_reason && !(testing && row.off_reason === "failures"))
      return { notSent: "off" };
    // Only a restored webhook has none, and it is off.
    if (row.address === null) return { notSent: "off" };
    const siteId = row.site_id;
    const held = await rolesAt(pool, row.account_id, siteId);
    if (heldList(held).length === 0) return { notSent: "no_access" };
    if (!row.secrets[0]?.current) return { notSent: "no_secret" };
    const [current, ...older] = row.secrets.map(({ id, sealed }) =>
      secretKey
        ? opened(secretKey, siteId, row.id, {
            id,
            secret_ciphertext: sealed,
          })
        : null,
    );
    if (current === undefined) return { notSent: "no_secret" };
    const old = older.filter((secret) => secret !== null);
    if (current === null || old.length < older.length)
      return { notSent: "secret_unavailable" };
    return {
      siteId,
      address: row.address,
      policy: policyOf(await allowedAt(pool, siteId)),
      secrets: [current, ...old],
      events: row.events.filter(isNotificationKind),
      accountId: row.account_id,
      held,
    };
  }

  function sender() {
    if (!delivery) refuse({ error: "delivery_unavailable" });
    return { ...delivery, mailer, pool, now, setup: { deliveryTarget } };
  }

  function queue(): WebhookQueue {
    const { webhookPayload, ...rest } = sender();
    if (!webhookPayload) refuse({ error: "delivery_unavailable" });
    return { ...rest, webhookPayload };
  }

  // Serialize intent reservation with #1490 mutations. No database connection
  // is held over a send. Replays get only the saved outcome, never a secret.
  async function reserve<T>(
    tx: ActorTx,
    site: string,
    intent: string,
    operation: "test" | "resend" | "pause" | "resume",
    ids: string[],
    version?: number,
  ): Promise<T | null> {
    const {
      rows: [prior],
    } = await tx.client.query<{ same: boolean; answer: T | null }>(
      `
      SELECT (site_id=$2 AND person_id=$3 AND operation=$4 AND ids=$5::uuid[]
        AND version IS NOT DISTINCT FROM $6::int AND epoch=(SELECT id FROM sync_epoch)) AS same,answer
      FROM webhook_command WHERE intent=$1`,
      [intent, site, tx.actor, operation, ids, version],
    );
    if (prior) {
      if (!prior.same || !prior.answer) refuse({ error: "intent_conflict" });
      return prior.answer;
    }
    await applied(tx.client, intent, "command", site, null);
    await tx.client.query(
      `INSERT INTO webhook_command(intent,site_id,person_id,operation,ids,version,epoch)
      VALUES ($1,$2,$3,$4,$5,$6,(SELECT id FROM sync_epoch))`,
      [intent, site, tx.actor, operation, ids, version],
    );
    return null;
  }

  async function remember(
    db: Db,
    intent: string,
    result: WebhookTestAnswer | WebhookResent | { version: number },
  ) {
    await db.query("UPDATE webhook_command SET answer=$2 WHERE intent=$1", [
      intent,
      result,
    ]);
  }

  function changeState(
    actor: string,
    site: string,
    id: string,
    by: WebhookVersionIntent,
    action: "pause" | "resume",
  ) {
    return answered(async (): Promise<WebhookSaved> => {
      const siteId = uuidOf(site),
        hook = uuidOf(id),
        intent = uuidOf(by.intent, "bad_request");
      await access(pool, actor, siteId);
      if (delivery && !(await delivery.maySend(siteId)))
        refuse({ error: "workspace_read_only" });
      return write(actor, siteId, intent, async (tx) => {
        const db = tx.client;
        const prior = await reserve<{ version: number }>(
          tx,
          siteId,
          intent,
          action,
          [hook],
          by.version,
        );
        await db.query(
          "SELECT id FROM webhook WHERE id=$1 AND site_id=$2 FOR UPDATE",
          [hook, siteId],
        );
        const row = await unchanged(
          db,
          siteId,
          hook,
          prior?.version ?? by.version,
        );
        if (!prior) {
          if (action === "pause" && row.off_reason)
            refuse({ error: "webhook_off" });
          if (action === "resume") {
            if (!row.off_reason) refuse({ error: "webhook_on" });
            if (row.off_reason === "restore") refuse({ error: "webhook_off" });
            const current = (await liveSecrets(db, hook)).find(
              (s) => !s.works_until,
            );
            if (!current || !opened(keyHere(), siteId, hook, current))
              refuse({ error: "webhook_secret_unavailable" });
          }
          const updated = await updateRecord(tx, "webhook", hook, {
            off_reason: action === "pause" ? "paused" : null,
            off_since: action === "pause" ? now() : null,
            paused_by: action === "pause" ? actor : null,
            last_intent: intent,
          });
          await remember(db, intent, { version: updated.version });
        }
        return { webhook: await viewOf(db, siteId, hook), replayed: !!prior };
      });
    });
  }

  return {
    deliveryTarget: (id: string) => deliveryTarget(id),
    /** Whether events can be sent, or wait unread for a payload to be built. */
    delivers: () => delivery?.webhookPayload !== undefined,
    drain: async () => drainWebhooks(queue()),
    startDue: async () => startWebhooks(queue()),
    changeState,
    deliveries(actor: string, site: string, query: WebhookLogQuery) {
      return answered(async () => {
        const siteId = uuidOf(site);
        await access(pool, actor, siteId);
        return webhookLog(pool, siteId, now(), query);
      });
    },
    delivery(actor: string, site: string, id: string) {
      return answered(async () => {
        const siteId = uuidOf(site);
        await access(pool, actor, siteId);
        return (
          (await webhookLogDetail(pool, siteId, now(), uuidOf(id))) ??
          refuse({ error: "not_found" })
        );
      });
    },
    test(actor: string, site: string, id: string, by: WebhookVersionIntent) {
      return answered(async (): Promise<WebhookTestAnswer> => {
        const siteId = uuidOf(site),
          hook = uuidOf(id),
          intent = uuidOf(by.intent, "bad_request");
        await access(pool, actor, siteId);
        const q = sender();
        const writable = await q.maySend(siteId);
        const prior = await write(actor, siteId, intent, async (tx) => {
          const replay = await reserve<WebhookTestAnswer>(
            tx,
            siteId,
            intent,
            "test",
            [hook],
            by.version,
          );
          if (!replay) {
            if (!writable) refuse({ error: "workspace_read_only" });
            const row = await unchanged(tx.client, siteId, hook, by.version);
            if (row.off_reason && row.off_reason !== "failures")
              refuse({ error: "webhook_off" });
          }
          return replay;
        });
        if (prior) return { ...prior, replayed: true };
        if (!(await q.maySend(siteId)))
          refuse({ error: "workspace_read_only" });
        await access(pool, actor, siteId);
        const target = await deliveryTarget(hook, true, by.version);
        if ("notSent" in target) {
          if (target.notSent === "removed") refuse({ error: "not_found" });
          if (target.notSent === "off") refuse({ error: "webhook_off" });
          if (target.notSent === "no_access")
            refuse({ error: "account_unavailable" });
          refuse({ error: "webhook_secret_unavailable" });
        }
        const result = await testWebhook(q, randomUUID(), hook, target, actor);
        await remember(pool, intent, result);
        await access(pool, actor, siteId);
        return result;
      });
    },
    resend(actor: string, site: string, by: WebhookResend) {
      return answered(async (): Promise<WebhookResent> => {
        const siteId = uuidOf(site),
          intent = uuidOf(by.intent, "bad_request");
        const ids = by.ids.map((id) => uuidOf(id, "bad_request"));
        await access(pool, actor, siteId);
        const q = queue();
        const writable = await q.maySend(siteId);
        const batch = await write(actor, siteId, intent, async (tx) => {
          const replay = await reserve<WebhookResent>(
            tx,
            siteId,
            intent,
            "resend",
            ids,
          );
          if (replay) return { replay };
          if (!writable) refuse({ error: "workspace_read_only" });
          const found = await tx.client.query<{
            id: string;
            webhook_id: string;
            off_reason: string | null;
          }>(
            `SELECT d.id,d.webhook_id,w.off_reason FROM webhook_delivery d
            JOIN webhook w ON w.id=d.webhook_id LEFT JOIN webhook_event s ON s.event_id=d.event_id
            WHERE d.id=ANY($1::uuid[]) AND w.site_id=$2 AND w.deleted_at IS NULL
            AND d.created_at > $3::timestamptz-interval '720 hours'
            AND coalesce(s.epoch,d.test_epoch)=(SELECT id FROM sync_epoch)
            ORDER BY array_position($1::uuid[],d.id)`,
            [ids, siteId, now()],
          );
          if (found.rowCount !== ids.length) refuse({ error: "not_found" });
          if (found.rows.some((r) => r.off_reason))
            refuse({ error: "webhook_off" });
          return { rows: found.rows };
        });
        if (batch.replay) return { ...batch.replay, replayed: true };
        // Serialize one receiver's sends without delaying any other receiver.
        const groups = new Map<string, string[]>();
        for (const row of batch.rows) {
          const group = groups.get(row.webhook_id) ?? [];
          group.push(row.id);
          groups.set(row.webhook_id, group);
        }
        // One answer has to come back before a proxy or a browser gives up, so
        // none starts after this. The last may still be built, and then sent.
        const startBy = Date.now() + (delivery?.resendMs ?? TURN_MS);
        const ended = new Map<string, "sent" | "skipped" | "unreached">();
        const authorized = async () => {
          const check = await answered(() => access(pool, actor, siteId));
          return !("error" in check);
        };
        await Promise.all(
          [...groups.values()].map(async (group) => {
            for (const deliveryId of group)
              ended.set(
                deliveryId,
                await resendWebhook(q, {
                  siteId,
                  deliveryId,
                  personId: actor,
                  authorized,
                  startBy,
                }),
              );
          }),
        );
        const all = (how: string) => ids.filter((id) => ended.get(id) === how);
        const unreached = all("unreached");
        const result: WebhookResent = {
          sent: all("sent"),
          skipped: all("skipped"),
          ...(unreached.length > 0 && { unreached }),
          replayed: false,
        };
        await remember(pool, intent, result);
        await access(pool, actor, siteId);
        return result;
      });
    },
    list(actorId: string, site: string) {
      return answered(async (): Promise<WebhookList> => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return {
          webhooks: await views(pool, siteId, await find(pool, siteId)),
        };
      });
    },

    detail(actorId: string, site: string, id: string) {
      return answered(async (): Promise<WebhookDetail> => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return { webhook: await viewOf(pool, siteId, uuidOf(id)) };
      });
    },

    /** The accounts a webhook at this site may run as, by name. */
    accounts(actorId: string, site: string) {
      return answered(async (): Promise<WebhookAccounts> => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return { accounts: await accountsAt(pool, siteId) };
      });
    },

    create(actorId: string, site: string, request: WebhookCreate) {
      return answered(async () => {
        const siteId = uuidOf(site);
        const id = uuidOf(request.intent, "bad_request");
        return checkedSave<WebhookSecretIssued>(actorId, siteId, id, {
          before: async (db) => {
            const draft = draftOf(request);
            const saved = await savedBefore(
              db,
              siteId,
              id,
              "create",
              id,
              draft,
            );
            return saved && { ...saved, secret: null };
          },
          ready: async (db) => {
            keyHere();
            const { address, account } = draftOf(request);
            await mayRunAs(db, siteId, account);
            return address;
          },
          save: async (tx, actor, needs) => {
            const draft = draftOf(request);
            const account = await settleAccount(tx, actor, siteId, draft, null);
            await createRecord(tx, "webhook", {
              id,
              site_id: siteId,
              ...fieldsOf(draft, needs, account, id),
            });
            return issued(tx, siteId, id, randomUUID());
          },
        });
      });
    },

    edit(actorId: string, site: string, id: string, request: WebhookEdit) {
      return answered(async () => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(request.intent, "bad_request");
        return checkedSave<WebhookSaved>(actorId, siteId, intent, {
          before: (db) =>
            savedBefore(
              db,
              siteId,
              webhookId,
              "edit",
              intent,
              draftOf(request),
            ),
          ready: async (db) => {
            const { address, account } = draftOf(request);
            await unchanged(db, siteId, webhookId, request.version);
            await mayRunAs(db, siteId, account);
            return address;
          },
          save: async (tx, actor, needs) => {
            const draft = draftOf(request);
            const account = await settleAccount(
              tx,
              actor,
              siteId,
              draft,
              await unchanged(tx.client, siteId, webhookId),
            );
            const fields = fieldsOf(draft, needs, account, intent);
            await updateRecord(tx, "webhook", webhookId, fields);
            return {
              webhook: await viewOf(tx.client, siteId, webhookId),
              replayed: false,
            };
          },
        });
      });
    },

    /** A new signing secret. The one it replaces works for 24 more hours. */
    rotateSecret(actorId: string, site: string, id: string, by: WebhookIntent) {
      return answered(async () => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(by.intent, "bad_request");
        return write(actorId, siteId, intent, async (tx) => {
          const db = tx.client;
          const before = await issuedBefore(db, siteId, webhookId, intent);
          if (before) return before;
          const row = await unchanged(db, siteId, webhookId);
          if (row.off_reason) refuse({ error: "webhook_off" });
          if (row.old_secret_works_until)
            refuse({
              error: "rotation_waits",
              until: row.old_secret_works_until.toISOString(),
            });
          const secrets = await liveSecrets(db, webhookId);
          await clearSecrets(
            tx,
            secrets.filter((s) => s.works_until),
          );
          const current = secrets.find((s) => !s.works_until);
          if (current) {
            // It can only go on working for 24 hours if this server can open it.
            if (opened(keyHere(), siteId, webhookId, current) === null)
              refuse({ error: "webhook_secret_unavailable" });
            await updateRecord(tx, "webhook_secret", current.id, {
              works_until: new Date(now().getTime() + OLD_SECRET_WORKS_MS),
            });
          }
          await updateRecord(tx, "webhook", webhookId, { last_intent: intent });
          return issued(tx, siteId, webhookId, intent);
        });
      });
    },

    /** Switches on a webhook that a restore switched off, with its only secret. */
    switchOn(actorId: string, site: string, id: string, by: WebhookIntent) {
      return answered(async () => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(by.intent, "bad_request");
        let checked: number | undefined;
        return checkedSave(actorId, siteId, intent, {
          before: (db) => issuedBefore(db, siteId, webhookId, intent),
          ready: async (db) => {
            const row = await unchanged(db, siteId, webhookId, checked);
            if (!row.off_reason) refuse({ error: "webhook_on" });
            if (row.off_reason !== "restore") refuse({ error: "webhook_off" });
            if (row.address === null)
              refuse({ error: "invalid", field: "address", problem: "blank" });
            keyHere();
            checked = row.version;
            return row.address;
          },
          save: async (tx, _actor, needs) => {
            await clearSecrets(tx, await liveSecrets(tx.client, webhookId));
            await updateRecord(tx, "webhook", webhookId, {
              off_reason: null,
              off_since: null,
              address_needs: needs,
              last_intent: intent,
            });
            return issued(tx, siteId, webhookId, intent);
          },
        });
      });
    },

    remove(actorId: string, site: string, id: string, by: WebhookIntent) {
      return answered(async (): Promise<WebhookRemoved> => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(by.intent, "bad_request");
        return write(actorId, siteId, intent, async (tx) => {
          const db = tx.client;
          if (await applied(db, intent, "remove", siteId, webhookId))
            return { replayed: true };
          const row = await unchanged(db, siteId, webhookId);
          await clearSecrets(tx, await liveSecrets(db, webhookId));
          await removeRecord(tx, "webhook", webhookId, { last_intent: intent });
          // Removal holds the webhook row against enqueue and finish. As for
          // a pause, leave claims intact so an outstanding answer can land.
          await db.query(
            `UPDATE webhook_delivery SET state='skipped', skipped='removed', due_at=NULL
             WHERE webhook_id=$1 AND due_at IS NOT NULL`,
            [webhookId],
          );
          if (row.dedicated) await endAccount(tx, siteId, row.account_id);
          return { replayed: false };
        });
      });
    },

    /** The site's private setting; null on Hum Cloud and an unstated install, which have none. */
    privateAddresses(actorId: string, site: string) {
      return answered(async (): Promise<PrivateAddressesAnswer> => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        if (install !== "self_host") return { setting: null, install };
        const row = await readSetting(pool, siteId);
        return {
          setting: {
            private_addresses: row?.private_addresses ?? "refused",
            version: row?.version ?? 0,
          },
        };
      });
    },

    changePrivateAddresses(
      actorId: string,
      site: string,
      request: PrivateAddressesChange,
    ) {
      return answered(async (): Promise<PrivateAddressesSaved> => {
        const siteId = uuidOf(site);
        const intent = uuidOf(request.intent, "bad_request");
        const { version, private_addresses, confirmed = [] } = request;
        return write(actorId, siteId, intent, async (tx) => {
          if (install !== "self_host")
            refuse({
              error: install === "cloud" ? "cloud_install" : "install_unstated",
            });
          if (!["refused", "https", "http"].includes(private_addresses))
            refuse({ error: "bad_request" });
          const db = tx.client;
          const row = await readSetting(db, siteId);
          const from = row?.private_addresses ?? "refused";
          if (await applied(db, intent, "setting", siteId, null)) {
            if (!row || from !== private_addresses)
              refuse({ error: "intent_conflict" });
            return {
              setting: { private_addresses, version: row.version },
              replayed: true,
            };
          }
          if ((row?.version ?? 0) !== version)
            refuse({ error: "settings_changed" });
          const failing = (await find(db, siteId)).filter(
            ({ address_needs: needs }) =>
              fits(needs, from) && !fits(needs, private_addresses),
          );
          if (failing.some(({ id }) => !confirmed.includes(id)))
            refuse({
              error: "webhooks_need_private",
              webhooks: failing.map(({ id, name }) => ({ id, name })),
            });
          const fields = { private_addresses, last_intent: intent };
          const saved = row
            ? await updateRecord(tx, "site_webhook_setting", row.id, fields)
            : await createRecord(tx, "site_webhook_setting", {
                site_id: siteId,
                ...fields,
              });
          return {
            setting: { private_addresses, version: saved.version },
            replayed: false,
          };
        });
      });
    },
  };

  /** The secret, or null when this key doesn't open it in this place. */
  function opened(
    key: Buffer,
    siteId: string,
    webhookId: string,
    { id, secret_ciphertext }: Pick<SecretRow, "id" | "secret_ciphertext">,
  ): string | null {
    try {
      return openValue(key, boundTo(siteId, webhookId, id), secret_ciphertext);
    } catch {
      return null;
    }
  }
}

export type WebhookSetup = ReturnType<typeof createWebhookSetup>;
