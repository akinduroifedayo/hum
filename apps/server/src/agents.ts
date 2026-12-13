import { randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_BYTES,
  AGENT_KEY_PREFIX,
  type AgentAnswer,
  type AgentDetail,
  type AgentError,
  type AgentRow,
  type AgentWithKey,
  agentKeyLastFour,
  type IssuedAgentKey,
  isRole,
  nameProblem,
  type PeopleError,
  type Role,
  type RoleChange,
  rolesProblem,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  heldAt,
  managesAnyone,
  mayActOn,
  mayGiveCompanyRole,
  mayManagePeople,
  mayViewPerson,
  type PersonRoles,
  personRoles,
  rolesOf,
  siteVisibleTo,
} from "./access.ts";
import { hashToken } from "./auth.ts";
import { emitEvent } from "./events.ts";
import {
  actOnPeople,
  addableSites,
  byName,
  changeCompanyRole,
  changeSiteRoles,
  lockOrganisation,
  lockPerson,
  type RoleHolder,
  requesterSitesProblem,
  signInSites,
  sitesOf,
} from "./people.ts";

/**
 * Outside agents (#571, AI rule 7): a person row with no login, its side
 * row in `agent`, and the keys it calls the API with. Roles are given and
 * changed by the people rules (`people.ts`); keys are issued and revoked by
 * whoever may act on the agent (`mayActOn`), as links are for a person.
 * A key is shown once, when it is made; Hum keeps only its sha256.
 */

/** Who a call made with a key acts as. */
export interface AgentCaller {
  agentId: string;
  keyId: string;
}

/** A key's call: who it acts as, over the limit, or refused (revoked or unknown). */
export type AgentUse = AgentCaller | { retryAfter: number } | null;

export interface AgentsService {
  /**
   * Counts one call on the key and touches its last use, in one statement:
   * a revoke that commits first wins, and the count holds across processes.
   */
  authenticate(key: string): Promise<AgentUse>;
  /** The agents beside the people of `GET /api/people?site=`; call after that list allowed it. */
  rowsAt(actorId: string, siteId: string): Promise<AgentRow[]>;
  detail(actorId: string, agentId: string): Promise<AgentDetail | AgentError>;
  /** The agent and its first key in one transaction; the key is shown only here. */
  add(
    actorId: string,
    request: AddAgentRequest,
  ): Promise<AgentWithKey | AgentError>;
  /** As a person's role change: sending the roles it holds changes nothing. */
  changeRoles(
    actorId: string,
    agentId: string,
    change: RoleChange,
  ): Promise<AgentAnswer | AgentError>;
  issueKey(
    actorId: string,
    agentId: string,
  ): Promise<AgentWithKey | AgentError>;
  /** Revoking a revoked key changes nothing. */
  revokeKey(
    actorId: string,
    agentId: string,
    keyId: string,
  ): Promise<AgentAnswer | AgentError>;
}

/** The default calls a key may make in a minute (`HUM_AGENT_CALLS_PER_MINUTE`). */
export const AGENT_CALLS_PER_MINUTE = 120;
/** Touches a key's last use and window: quiet columns, so no audit entry. */
const AGENT_CALLS_ACTOR = "system:agent-calls";

type Db = Pool | PoolClient;

const NOT_ALLOWED = { error: "not_allowed" } as const;
const NOT_FOUND = { error: "not_found" } as const;
const ACTS_FOR_INVALID = {
  error: "invalid",
  field: "acts_for",
  problem: "acts_for_invalid",
} as const;

/** A people rule's refusal, as the agents API words it. */
function agentError(error: PeopleError): AgentError {
  switch (error.error) {
    // An agent has no email, so no rule about one ever refuses it.
    case "invalid":
      return error.field === "email"
        ? { error: "bad_request" }
        : { error: "invalid", field: error.field, problem: error.problem };
    case "email_taken":
      return { error: "bad_request" };
    default:
      return error;
  }
}

function newKey(): { key: string; hash: string; lastFour: string } {
  const key = `${AGENT_KEY_PREFIX}${randomBytes(AGENT_KEY_BYTES).toString("base64url")}`;
  return { key, hash: hashToken(key), lastFour: agentKeyLastFour(key) };
}

async function isAgent(db: Db, personId: string): Promise<boolean> {
  const res = await db.query("SELECT 1 FROM agent WHERE id = $1", [personId]);
  return (res.rowCount ?? 0) > 0;
}

interface AgentRecord extends RoleHolder {
  name: string;
  organisation_id: string;
  acts_for_id: string | null;
  acts_for_name: string | null;
  added_by: string | null;
  added_at: Date;
}

/** The agent in the actor's organisation, or undefined. */
async function readAgent(
  db: Db,
  actorId: string,
  agentId: string,
): Promise<AgentRecord | undefined> {
  const res = await db.query<AgentRecord>(
    `SELECT p.id, p.name, p.company_role, p.access_ended_at, a.organisation_id,
            a.acts_for_id, f.name AS acts_for_name,
            adder.name AS added_by, a.created_at AS added_at
     FROM agent a
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL
     LEFT JOIN person f ON f.id = a.acts_for_id
     LEFT JOIN person adder ON adder.id::text = a.created_by
     WHERE a.id = $2::uuid
       AND a.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)`,
    [actorId, agentId],
  );
  return res.rows[0];
}

function companyRoleOf(record: { company_role: string | null }): Role | null {
  return record.company_role && isRole(record.company_role)
    ? record.company_role
    : null;
}

/** The sites where a key change is recorded as acting, as for a person's link (`targetSites`). */
function keySites(target: PersonRoles): string[] | null {
  return target.company !== null || target.sites.size === 0
    ? null
    : [...target.sites.keys()];
}

/**
 * The agent as the actor sees it, with their roles and the agent's, or
 * not_found: no agent sees another, and a person who couldn't view it as a
 * person sees nothing of it.
 */
async function visibleAgent(db: Db, actorId: string, agentId: string) {
  const actor = await personRoles(db, actorId);
  if (!managesAnyone(actor) || (await isAgent(db, actorId))) return NOT_FOUND;
  const record = await readAgent(db, actorId, agentId);
  if (!record) return NOT_FOUND;
  const sites = await sitesOf(db, actorId, actor, agentId);
  if (!mayViewPerson(actor, companyRoleOf(record), sites)) return NOT_FOUND;
  return { actor, record, sites, target: await personRoles(db, agentId) };
}

async function readDetail(
  db: Db,
  actorId: string,
  agentId: string,
): Promise<AgentDetail | AgentError> {
  const seen = await visibleAgent(db, actorId, agentId);
  if ("error" in seen) return seen;
  const { actor, record, sites, target } = seen;
  const keys = await db.query<{
    id: string;
    last_four: string;
    issued_at: Date;
    issued_by_name: string | null;
    last_used_at: Date | null;
    revoked_at: Date | null;
    revoked_by_name: string | null;
  }>(
    `SELECT k.id, k.last_four, k.created_at AS issued_at, issuer.name AS issued_by_name,
            k.last_used_at, k.revoked_at, revoker.name AS revoked_by_name
     FROM agent_key k
     LEFT JOIN person issuer ON issuer.id::text = k.created_by
     LEFT JOIN person revoker ON revoker.id::text = k.revoked_by
     WHERE k.agent_id = $1
     ORDER BY k.created_at, k.id`,
    [agentId],
  );
  const active = keys.rows.filter((k) => k.revoked_at === null);
  const latest = keys.rows
    .filter((k) => k.revoked_at !== null)
    .sort((a, b) => Number(b.revoked_at) - Number(a.revoked_at))[0];
  const editable = record.access_ended_at === null;
  const company = target.company !== null || target.sites.size === 0;
  const adminSites = company ? [] : sites;
  return {
    id: record.id,
    name: record.name,
    acts_for:
      record.acts_for_id && record.acts_for_name !== null
        ? { id: record.acts_for_id, name: record.acts_for_name }
        : null,
    added_by: record.added_by,
    added_at: record.added_at.toISOString(),
    company_role: companyRoleOf(record),
    sites: editable ? sites : sites.map((s) => ({ ...s, may_edit: false })),
    keys: active.map((k) => ({
      id: k.id,
      last_four: k.last_four,
      issued_at: k.issued_at.toISOString(),
      issued_by_name: k.issued_by_name,
      last_used_at: k.last_used_at?.toISOString() ?? null,
    })),
    revoked:
      active.length === 0 && latest?.revoked_at
        ? {
            at: latest.revoked_at.toISOString(),
            by_name: latest.revoked_by_name,
          }
        : null,
    may_act: mayActOn(actor, target),
    may_edit_company_role: editable && mayGiveCompanyRole(heldAt(actor, null)),
    addable_sites: editable
      ? await addableSites(db, actorId, actor, sites)
      : [],
    sign_in_sites: await signInSites(db, actorId),
    admins: {
      sites: adminSites.map(({ id, code, name }) => ({ id, code, name })),
      hidden_sites: company ? 0 : target.sites.size - adminSites.length,
      company,
      yours: adminSites
        .filter((s) => mayManagePeople(heldAt(actor, s.id)))
        .map(({ id, code, name }) => ({ id, code, name })),
    },
  };
}

async function createKey(
  tx: ActorTx,
  organisationId: string,
  agentId: string,
): Promise<IssuedAgentKey> {
  const { key, hash, lastFour } = newKey();
  const row = await createRecord<RecordFields>(tx, "agent_key", {
    organisation_id: organisationId,
    agent_id: agentId,
    key_hash: hash,
    last_four: lastFour,
  });
  await emitEvent(tx, {
    kind: "agent_key_issued",
    siteId: null,
    organisationId,
    recordId: agentId,
    payload: { key_id: row.id },
  });
  return {
    id: row.id,
    key,
    last_four: lastFour,
    issued_at: row.created_at.toISOString(),
  };
}

export function createAgentsService({
  pool,
  callsPerMinute = AGENT_CALLS_PER_MINUTE,
}: {
  pool: Pool;
  callsPerMinute?: number;
}): AgentsService {
  async function withKey(
    actorId: string,
    agentId: string,
    issued: IssuedAgentKey | AgentError,
  ): Promise<AgentWithKey | AgentError> {
    if ("error" in issued) return issued;
    const agent = await readDetail(pool, actorId, agentId);
    return "error" in agent ? agent : { agent, key: issued };
  }

  /** The answer after a change that stands even when it took the agent out of sight. */
  async function answer(
    actorId: string,
    agentId: string,
  ): Promise<AgentAnswer | AgentError> {
    const agent = await readDetail(pool, actorId, agentId);
    if (!("error" in agent)) return { agent };
    return agent.error === "not_found" ? { agent: null } : agent;
  }

  return {
    async authenticate(key) {
      return withActor(pool, AGENT_CALLS_ACTOR, async (tx) => {
        const res = await tx.client.query<{
          id: string;
          agent_id: string;
          calls: number;
          retry_after: number;
        }>(
          `WITH now AS (SELECT clock_timestamp() AS at)
           UPDATE agent_key k SET
             last_used_at = now.at,
             window_started_at = CASE
               WHEN k.window_started_at IS NULL OR k.window_started_at <= now.at - interval '1 minute'
               THEN now.at ELSE k.window_started_at END,
             window_calls = CASE
               WHEN k.window_started_at IS NULL OR k.window_started_at <= now.at - interval '1 minute'
               THEN 1 ELSE least(k.window_calls + 1, $2::int + 1) END
           FROM now, person p
           WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND k.deleted_at IS NULL
             AND p.id = k.agent_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
           RETURNING k.id, k.agent_id, k.window_calls AS calls,
             greatest(1, ceil(extract(epoch FROM
               k.window_started_at + interval '1 minute' - now.at)))::int AS retry_after`,
          [hashToken(key), callsPerMinute],
        );
        const used = res.rows[0];
        if (!used) return null;
        return used.calls > callsPerMinute
          ? { retryAfter: used.retry_after }
          : { agentId: used.agent_id, keyId: used.id };
      });
    },

    async rowsAt(actorId, siteId) {
      const actor = await personRoles(pool, actorId);
      if (await isAgent(pool, actorId)) return [];
      const res = await pool.query<{
        id: string;
        name: string;
        company_role: string | null;
        site_roles: string[] | null;
        acts_for_id: string | null;
        acts_for_name: string | null;
        key_endings: string[];
      }>(
        `SELECT p.id, p.name, p.company_role, m.roles AS site_roles,
                a.acts_for_id, f.name AS acts_for_name,
                ARRAY(SELECT k.last_four FROM agent_key k
                      WHERE k.agent_id = a.id AND k.revoked_at IS NULL
                      ORDER BY k.created_at, k.id) AS key_endings
         FROM agent a
         JOIN person p ON p.id = a.id AND p.deleted_at IS NULL
         LEFT JOIN person f ON f.id = a.acts_for_id
         LEFT JOIN site_member m
           ON m.site_id = $2::uuid AND m.person_id = p.id::text AND m.deleted_at IS NULL
         WHERE a.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)
           AND (cardinality(m.roles) > 0 OR p.company_role IS NOT NULL
                OR NOT EXISTS (SELECT 1 FROM site_member r
                               WHERE r.person_id = p.id::text AND r.deleted_at IS NULL
                                 AND cardinality(r.roles) > 0))`,
        [actorId, siteId],
      );
      const targets = await rolesOf(
        pool,
        res.rows.map((r) => r.id),
      );
      return (
        res.rows
          .map((row) => {
            const target = targets.get(row.id);
            return {
              roleless: !row.site_roles?.length && row.company_role === null,
              id: row.id,
              name: row.name,
              acts_for:
                row.acts_for_id && row.acts_for_name !== null
                  ? { id: row.acts_for_id, name: row.acts_for_name }
                  : null,
              company_role: companyRoleOf(row),
              roles: (row.site_roles ?? []).filter(isRole),
              key_endings: row.key_endings,
              may_act: target !== undefined && mayActOn(actor, target),
            };
          })
          // An agent left with no role is listed at every site, for those who
          // may give it one or revoke its keys: a company-level Admin.
          .filter((row) => !row.roleless || row.may_act)
          .map(({ roleless: _, ...row }) => row)
          .sort(byName)
      );
    },

    detail(actorId, agentId) {
      return readDetail(pool, actorId, agentId);
    },

    async add(actorId, request) {
      const actor = await personRoles(pool, actorId);
      if (!managesAnyone(actor) || (await isAgent(pool, actorId)))
        return NOT_ALLOWED;
      const name = nameProblem(request.name);
      if (name === "blank" || name === "too_long")
        return { error: "invalid", field: "name", problem: name };
      const roles = rolesProblem(request, await signInSites(pool, actorId));
      if (roles) return { error: "invalid", ...roles };
      if (request.company_role && !mayGiveCompanyRole(heldAt(actor, null)))
        return NOT_ALLOWED;
      const siteIds = request.sites.map((s) => s.site_id);
      const visible = await pool.query<{ id: string }>(
        `SELECT s.id FROM site s WHERE s.id = ANY($2::uuid[]) AND ${siteVisibleTo("$1")}`,
        [actorId, siteIds],
      );
      if (
        visible.rowCount !== siteIds.length ||
        !siteIds.every((site) => mayManagePeople(heldAt(actor, site)))
      )
        return NOT_ALLOWED;

      const agentId = randomUUID();
      const added = await withActor(
        pool,
        actorId,
        async (tx): Promise<IssuedAgentKey | AgentError> => {
          const org = await tx.client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM person WHERE id = $1",
            [actorId],
          );
          const organisationId = org.rows[0]?.organisation_id;
          if (!organisationId)
            throw new Error(`person ${actorId} has no organisation`);
          if (request.acts_for_id !== null) {
            // A staff person with access whom the Admin can see, locked
            // so their sign-in can't turn into a guest's meanwhile.
            await lockPerson(tx, request.acts_for_id);
            const staff = await tx.client.query<{
              company_role: string | null;
            }>(
              `SELECT p.company_role FROM person p
               JOIN login l ON l.person_id = p.id AND l.kind = 'staff' AND l.deleted_at IS NULL
               WHERE p.id = $1 AND p.organisation_id = $2 AND p.deleted_at IS NULL
                 AND p.access_ended_at IS NULL`,
              [request.acts_for_id, organisationId],
            );
            const person = staff.rows[0];
            if (
              !person ||
              !mayViewPerson(
                actor,
                companyRoleOf(person),
                await sitesOf(tx.client, actorId, actor, request.acts_for_id),
              )
            )
              return ACTS_FOR_INVALID;
          }
          await actOnPeople(tx, actor, request.company_role ? null : siteIds);
          const refused = await requesterSitesProblem(
            tx,
            request.sites
              .filter((s) => s.roles.includes("Requester"))
              .map((s) => s.site_id),
          );
          if (refused) return agentError(refused);
          await createRecord(tx, "person", {
            id: agentId,
            organisation_id: organisationId,
            name: request.name.trim(),
            company_role: request.company_role,
          });
          await createRecord(tx, "agent", {
            id: agentId,
            organisation_id: organisationId,
            acts_for_id: request.acts_for_id,
          });
          for (const site of request.sites)
            await createRecord(tx, "site_member", {
              site_id: site.site_id,
              person_id: agentId,
              roles: site.roles,
            });
          await emitEvent(tx, {
            kind: "agent_added",
            siteId: null,
            organisationId,
            recordId: agentId,
          });
          return createKey(tx, organisationId, agentId);
        },
      );
      return withKey(actorId, agentId, added);
    },

    async changeRoles(actorId, agentId, change) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<AgentError | null> => {
          // The lock order of a person's role change (`people.ts`).
          let requesterProblem: PeopleError | null = null;
          if (change.scope === "site") {
            if (change.roles.includes("Requester")) {
              requesterProblem = await requesterSitesProblem(tx, [
                change.site_id,
              ]);
            } else if (change.roles.length > 0 && change.from.length === 0) {
              await tx.client.query(
                "SELECT 1 FROM site WHERE id = $1 FOR KEY SHARE",
                [change.site_id],
              );
            }
          }
          await lockPerson(tx, agentId);
          if (change.scope === "company") await lockOrganisation(tx, agentId);
          const seen = await visibleAgent(tx.client, actorId, agentId);
          if ("error" in seen) return seen;
          const { actor, record } = seen;
          await actOnPeople(
            tx,
            actor,
            change.scope === "company" ? null : [change.site_id],
          );
          const refused =
            change.scope === "company"
              ? await changeCompanyRole(tx, actor, record, change)
              : await changeSiteRoles(
                  tx,
                  actorId,
                  actor,
                  record,
                  change,
                  requesterProblem,
                );
          return refused && agentError(refused);
        },
      );
      return done ?? answer(actorId, agentId);
    },

    async issueKey(actorId, agentId) {
      const issued = await withActor(
        pool,
        actorId,
        async (tx): Promise<IssuedAgentKey | AgentError> => {
          await lockPerson(tx, agentId);
          const seen = await visibleAgent(tx.client, actorId, agentId);
          if ("error" in seen) return seen;
          const { actor, record, target } = seen;
          if (!mayActOn(actor, target)) return NOT_ALLOWED;
          await actOnPeople(tx, actor, keySites(target));
          if (record.access_ended_at) return { error: "access_ended" };
          return createKey(tx, record.organisation_id, agentId);
        },
      );
      return withKey(actorId, agentId, issued);
    },

    async revokeKey(actorId, agentId, keyId) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<AgentError | null> => {
          await lockPerson(tx, agentId);
          const seen = await visibleAgent(tx.client, actorId, agentId);
          if ("error" in seen) return seen;
          const { actor, record, target } = seen;
          if (!mayActOn(actor, target)) return NOT_ALLOWED;
          const key = await tx.client.query<{ revoked_at: Date | null }>(
            "SELECT revoked_at FROM agent_key WHERE id = $1 AND agent_id = $2 FOR UPDATE",
            [keyId, agentId],
          );
          const row = key.rows[0];
          if (!row) return NOT_FOUND;
          if (row.revoked_at) return null;
          await actOnPeople(tx, actor, keySites(target));
          await updateRecord(tx, "agent_key", keyId, {
            revoked_at: new Date(),
            revoked_by: actorId,
          });
          await emitEvent(tx, {
            kind: "agent_key_revoked",
            siteId: null,
            organisationId: record.organisation_id,
            recordId: agentId,
            payload: { key_id: keyId },
          });
          return null;
        },
      );
      return done ?? answer(actorId, agentId);
    },
  };
}
