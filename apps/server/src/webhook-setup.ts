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
  type Role,
  sameRoles,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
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

/** What a site lets webhooks reach inside its own network, on self-host. */
export type PrivateAddresses = Extract<
  WebhookAddressPolicy,
  { install: "self_host" }
>["privateAddresses"];

export interface WebhookSettings {
  name: string;
  address: string;
  /** Kinds from the one event list. None is allowed. */
  events: readonly string[];
  /** One of `accounts`, or an account of its own with this role. */
  account: { id: string } | { role: string };
}

/** Made by the client once for each change, and sent again when it retries. */
interface Intended {
  intent: string;
}
/** For a new webhook the intent is its id. */
export type WebhookCreate = WebhookSettings & Intended;
export type WebhookEdit = WebhookSettings &
  Intended & {
    /** The version the Admin was changing. */
    version: number;
  };
export interface PrivateAddressesChange extends Intended {
  private_addresses: PrivateAddresses;
  /** The version read with the setting; 0 when it was never set. */
  version: number;
  /** The webhooks the Admin was told will fail, by id. */
  confirmed?: readonly string[];
}

export interface WebhookAccount {
  id: string;
  name: string;
  /** At this site. Empty when it has no access here, so nothing is sent. */
  roles: Role[];
}

export interface WebhookView {
  id: string;
  version: number;
  name: string;
  address: string;
  events: NotificationKind[];
  /** `dedicated`: made for this webhook, and its role is changed here. */
  account: WebhookAccount & { dedicated: boolean };
  off: { reason: "restore"; since: string } | null;
  secret_issued_at: string | null;
  /** The secret it replaced, while that still works. */
  old_secret_works_until: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface WebhookSaved {
  webhook: WebhookView;
  /** The new signing secret, only in the first answer to the intent that made it. */
  secret: string | null;
  /** The intent was applied before, and nothing was done now. */
  replayed: boolean;
}

export interface PrivateAddressesView {
  private_addresses: PrivateAddresses;
  version: number;
}

type CheckRefused = Extract<WebhookSaveCheckResult, { outcome: "refused" }>;
type WithoutOutcome<T> = T extends unknown ? Omit<T, "outcome"> : never;

export type WebhookSetupError =
  | {
      error:
        | "not_found"
        | "not_allowed"
        | "bad_request"
        /** The intent already did something else. */
        | "intent_conflict"
        /** The site's private setting changed since it was read. */
        | "settings_changed"
        /** It ended, has no role here, acts for a person or isn't one to choose. */
        | "account_unavailable"
        /** No key on this server, or not the one the secret was sealed with. */
        | "webhook_secret_unavailable"
        /** The address couldn't be checked this time. Try again. */
        | "address_no_answer"
        | "webhook_on"
        | "webhook_off"
        /** Hum Cloud never sends to private addresses. */
        | "cloud_install";
    }
  | {
      error: "invalid";
      field: "name" | "address" | "events" | "role";
      problem: "blank" | "too_long" | "unknown" | "requester_no_sign_in";
    }
  | ({ error: "address_refused" } & WithoutOutcome<CheckRefused>)
  /** Someone else changed the webhook since it was read. */
  | { error: "changed"; by_name: string | null; at: string }
  /** The secret before this one still works, so a second new one waits. */
  | { error: "rotation_waits"; until: string }
  /** Webhooks that send inside the network and would fail. */
  | {
      error: "webhooks_need_private";
      webhooks: { id: string; name: string }[];
    };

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

type Db = Pool | PoolClient;

interface WebhookRow extends RecordFields {
  site_id: string;
  name: string;
  address: string;
  address_needs: WebhookAddressNeeds;
  events: string[];
  account_id: string;
  off_reason: "restore" | null;
  off_since: Date | null;
}

interface WebhookFound extends WebhookRow {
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

/**
 * Turns a refusal into its answer. PostgreSQL puts a row's values in some
 * errors, so of its errors only the code and the constraint go on.
 */
async function answered<T>(
  run: () => Promise<T>,
): Promise<T | WebhookSetupError> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refusal) return error.refused;
    if (error instanceof pg.DatabaseError)
      throw new Error(
        `Webhook change failed in the database (${error.code}, ${error.constraint ?? "-"})`,
      );
    throw error;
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
  if (!events.every(isNotificationKind))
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
    refuse({ error: "not_allowed" });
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

export function createWebhookSetup({
  pool,
  install,
  secretKey,
  check,
  now = () => new Date(),
}: {
  pool: Pool;
  /** The server's own setting, never a value from a request. */
  install: WebhookAddressPolicy["install"];
  secretKey: Buffer | null;
  check: ReturnType<typeof createWebhookSaveCheck>;
  now?: () => Date;
}) {
  function policyOf(allowed: PrivateAddresses): WebhookAddressPolicy {
    return install === "cloud"
      ? { install }
      : { install, privateAddresses: allowed };
  }

  /** Hum Cloud allows none, whatever a stored or restored row says. */
  async function allowedAt(db: Db, siteId: string): Promise<PrivateAddresses> {
    if (install === "cloud") return "refused";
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
    const { rows } = await db.query<WebhookFound>(
      `SELECT w.*, a.kind = 'webhook' AS dedicated, p.name AS account_name,
              editor.name AS updated_by_name, current.id AS secret_id,
              current.created_at AS secret_issued_at,
              (SELECT max(old.works_until) FROM webhook_secret old
               WHERE old.webhook_id = w.id AND old.deleted_at IS NULL
                 AND old.works_until > $2) AS old_secret_works_until
       FROM webhook w
       JOIN agent a ON a.id = w.account_id
       JOIN person p ON p.id = w.account_id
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
        off:
          row.off_reason && row.off_since
            ? { reason: row.off_reason, since: row.off_since.toISOString() }
            : null,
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
    as: "create" | "edit" | "secret" | "remove" | "setting",
    siteId: string,
    webhookId: string | null,
  ): Promise<boolean> {
    const { rows } = await db.query<{
      used: string;
      site_id: string;
      webhook_id: string | null;
    }>(
      `SELECT 1 AS n, 'create' AS used, site_id, id AS webhook_id FROM webhook WHERE id = $1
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
    return { webhook, secret: null, replayed: true };
  }

  /** The answer to a new secret that was already issued, or null. */
  async function issuedBefore(
    db: Db,
    siteId: string,
    webhookId: string,
    intent: string,
  ): Promise<WebhookSaved | null> {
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
    const { outcome: _, ...why } = result;
    return refuse({ error: "address_refused", ...why });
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
  async function checkedSave(
    actorId: string,
    siteId: string,
    intent: string,
    {
      before,
      ready,
      save,
    }: {
      before: (db: Db) => Promise<WebhookSaved | null>;
      ready: (db: Db) => Promise<string>;
      save: (
        tx: ActorTx,
        actor: PersonRoles,
        needs: WebhookAddressNeeds,
      ) => Promise<WebhookSaved>;
    },
  ): Promise<WebhookSaved> {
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
  ): Promise<WebhookSaved> {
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

  return {
    list(actorId: string, site: string) {
      return answered(async () => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return {
          webhooks: await views(pool, siteId, await find(pool, siteId)),
        };
      });
    },

    detail(actorId: string, site: string, id: string) {
      return answered(async () => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return { webhook: await viewOf(pool, siteId, uuidOf(id)) };
      });
    },

    /** The accounts a webhook at this site may run as, by name. */
    accounts(actorId: string, site: string) {
      return answered(async () => {
        const siteId = uuidOf(site);
        await access(pool, actorId, siteId);
        return { accounts: await accountsAt(pool, siteId) };
      });
    },

    create(actorId: string, site: string, request: WebhookCreate) {
      return answered(async () => {
        const siteId = uuidOf(site);
        const id = uuidOf(request.intent, "bad_request");
        return checkedSave(actorId, siteId, id, {
          before: (db) =>
            savedBefore(db, siteId, id, "create", id, draftOf(request)),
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
        return checkedSave(actorId, siteId, intent, {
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
              secret: null,
              replayed: false,
            };
          },
        });
      });
    },

    /** A new signing secret. The one it replaces works for 24 more hours. */
    rotateSecret(actorId: string, site: string, id: string, by: Intended) {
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
    switchOn(actorId: string, site: string, id: string, by: Intended) {
      return answered(async () => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(by.intent, "bad_request");
        let checked: number | undefined;
        return checkedSave(actorId, siteId, intent, {
          before: (db) => issuedBefore(db, siteId, webhookId, intent),
          ready: async (db) => {
            const row = await unchanged(db, siteId, webhookId, checked);
            if (!row.off_reason) refuse({ error: "webhook_on" });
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

    remove(actorId: string, site: string, id: string, by: Intended) {
      return answered(async () => {
        const [siteId, webhookId] = [uuidOf(site), uuidOf(id)];
        const intent = uuidOf(by.intent, "bad_request");
        return write(actorId, siteId, intent, async (tx) => {
          const db = tx.client;
          if (await applied(db, intent, "remove", siteId, webhookId))
            return { replayed: true };
          const row = await unchanged(db, siteId, webhookId);
          await clearSecrets(tx, await liveSecrets(db, webhookId));
          await removeRecord(tx, "webhook", webhookId, { last_intent: intent });
          if (row.dedicated) await endAccount(tx, siteId, row.account_id);
          return { replayed: false };
        });
      });
    },

    /** The site's private setting; null on Hum Cloud, which has none. */
    privateAddresses(actorId: string, site: string) {
      return answered(
        async (): Promise<{ setting: PrivateAddressesView | null }> => {
          const siteId = uuidOf(site);
          await access(pool, actorId, siteId);
          if (install === "cloud") return { setting: null };
          const row = await readSetting(pool, siteId);
          return {
            setting: {
              private_addresses: row?.private_addresses ?? "refused",
              version: row?.version ?? 0,
            },
          };
        },
      );
    },

    changePrivateAddresses(
      actorId: string,
      site: string,
      request: PrivateAddressesChange,
    ) {
      return answered(
        async (): Promise<{
          setting: PrivateAddressesView;
          replayed: boolean;
        }> => {
          const siteId = uuidOf(site);
          const intent = uuidOf(request.intent, "bad_request");
          const { version, private_addresses, confirmed = [] } = request;
          return write(actorId, siteId, intent, async (tx) => {
            if (install === "cloud") refuse({ error: "cloud_install" });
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
        },
      );
    },

    /**
     * Where and as whom to send right now, or why not to. For the worker, not
     * for a person: read it again before each try.
     */
    async deliveryTarget(
      webhookId: string,
    ): Promise<WebhookDeliveryTarget | { notSent: WebhookNotSent }> {
      const { rows } = await pool.query<
        WebhookRow & { secrets: { id: string; sealed: string }[] }
      >(
        `SELECT w.*, ARRAY(
                  SELECT jsonb_build_object('id', s.id, 'sealed', s.secret_ciphertext)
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
      if (row.off_reason) return { notSent: "off" };
      const siteId = row.site_id;
      const held = await rolesAt(pool, row.account_id, siteId);
      if (heldList(held).length === 0) return { notSent: "no_access" };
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
