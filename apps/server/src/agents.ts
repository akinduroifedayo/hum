import { randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_BYTES,
  AGENT_KEY_PREFIX,
  type AgentActsFor,
  type AgentAnswer,
  type AgentDetail,
  type AgentError,
  type AgentGrantCode,
  type AgentGrantRequest,
  type AgentKind,
  type AgentReadOnlyRequest,
  type AgentRow,
  type AgentSiteGrants,
  type AgentWithKey,
  agentGrantReason,
  agentHolds,
  agentKeyLastFour,
  agentRowKind,
  GRANT_ACTIONS,
  type GrantAction,
  grantNeeds,
  type IssuedAgentKey,
  isRole,
  type LaterWrite,
  nameProblem,
  type PeopleError,
  type PersonSite,
  type Role,
  type RoleChange,
  readsGrant,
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
import { agentActivity, waitingAgentProposals } from "./agent-activity.ts";
import { hashToken } from "./auth.ts";
import { type ChangedRecord, emitEvent } from "./events.ts";
import type { KeyRequest } from "./key-requests.ts";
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
import { settleOff } from "./restore-off.ts";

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
  fixedReadingOnly?: boolean;
  /**
   * Read-only when the call came in (#573), for the key check's answer to a
   * write outside the first set. A first-set write reads it again under lock.
   */
  readOnly?: boolean;
  /** The write being made, so its answer is saved with it (#1456). */
  request?: KeyRequest;
}

/**
 * A key's call: who it acts as, over the limit, off while the person it acts
 * for has no access (#1008), or refused (revoked or unknown).
 */
export type AgentUse =
  | AgentCaller
  | { retryAfter: number }
  | { personAccessEnded: true }
  | null;

export interface AgentsService {
  /**
   * Counts one call on the key and touches its last use, in one statement:
   * a revoke that commits first wins, and the count holds across processes.
   */
  authenticate(key: string): Promise<AgentUse>;
  /** The agents beside the people of `GET /api/people?site=`; call after that list allowed it. */
  rowsAt(
    actorId: string,
    siteId: string,
    reads?: readonly LaterWrite[],
    reviewedActions?: readonly GrantAction[],
  ): Promise<AgentRow[]>;
  /** `reads`, here and below: the later kinds of write the client can read (`AGENT_WRITES_HEADER`). */
  detail(
    actorId: string,
    agentId: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentDetail | AgentError>;
  /** The agent and its first key in one transaction; the key is shown only here. */
  add(
    actorId: string,
    request: AddAgentRequest,
    reads?: readonly LaterWrite[],
  ): Promise<AgentWithKey | AgentError>;
  /** As a person's role change: sending the roles it holds changes nothing. */
  changeRoles(
    actorId: string,
    agentId: string,
    change: RoleChange,
    reads?: readonly LaterWrite[],
  ): Promise<AgentAnswer | AgentError>;
  /** Also switches on an agent that a restore switched off (#1487). */
  issueKey(
    actorId: string,
    agentId: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentWithKey | AgentError>;
  /** Revoking a revoked key changes nothing. */
  revokeKey(
    actorId: string,
    agentId: string,
    keyId: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentAnswer | AgentError>;
  /**
   * Gives or removes one grant at one site, by an Admin of that site (#573).
   * Sending the state it is in changes nothing; removing works whatever its
   * role now.
   */
  setGrant(
    actorId: string,
    agentId: string,
    request: AgentGrantRequest,
    reads?: readonly LaterWrite[],
  ): Promise<AgentAnswer | AgentError>;
  /** As revoking a key: whoever may act on the agent. Sending the state it is in changes nothing. */
  setReadOnly(
    actorId: string,
    agentId: string,
    request: AgentReadOnlyRequest,
    reads?: readonly LaterWrite[],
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
  kind: AgentKind;
  organisation_id: string;
  acts_for_id: string | null;
  acts_for_name: string | null;
  acts_for_ended_at: Date | null;
  added_by: string | null;
  added_at: Date;
  read_only_at: Date | null;
  read_only_by_name: string | null;
}

/** The agent in the actor's organisation, or undefined. An account made for a webhook isn't one (#1490). */
async function readAgent(
  db: Db,
  actorId: string,
  agentId: string,
): Promise<AgentRecord | undefined> {
  const res = await db.query<AgentRecord>(
    `SELECT p.id, p.name, a.kind, p.company_role, p.access_ended_at, a.organisation_id,
            a.acts_for_id, f.name AS acts_for_name, f.access_ended_at AS acts_for_ended_at,
            adder.name AS added_by, a.created_at AS added_at,
            a.read_only_at, ro.name AS read_only_by_name
     FROM agent a
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL
     LEFT JOIN person f ON f.id = a.acts_for_id
     LEFT JOIN person adder ON adder.id::text = a.created_by
     LEFT JOIN person ro ON ro.id = a.read_only_by
     WHERE a.id = $2::uuid AND a.kind <> 'webhook'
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
 * not_found: who couldn't view it as a person sees nothing of it.
 */
async function visibleAgent(db: Db, actorId: string, agentId: string) {
  const actor = await personRoles(db, actorId);
  if (!managesAnyone(actor)) return NOT_FOUND;
  const record = await readAgent(db, actorId, agentId);
  if (!record) return NOT_FOUND;
  const sites = await sitesOf(db, actorId, actor, agentId);
  if (!mayViewPerson(actor, companyRoleOf(record), sites)) return NOT_FOUND;
  return { actor, record, sites, target: await personRoles(db, agentId) };
}

/**
 * Live grants at each site where the agent holds a role and the actor is
 * Admin; no other site's are sent. A grant whose row the agent's role there
 * no longer holds does nothing, so it isn't listed.
 */
async function grantsOf(
  db: Db,
  actorId: string,
  actor: PersonRoles,
  target: PersonRoles,
  agentId: string,
  sites: readonly PersonSite[],
  reads: readonly LaterWrite[],
): Promise<AgentSiteGrants[]> {
  const theirs = sites.filter(
    (s) =>
      mayManagePeople(heldAt(actor, s.id)) &&
      (s.roles.length > 0 || target.company !== null),
  );
  if (theirs.length === 0) return [];
  const res = await db.query<{
    site_id: string;
    action: string;
    given_at: Date;
    given_by: string;
    given_by_name: string | null;
  }>(
    `SELECT g.site_id, g.action, g.updated_at AS given_at, g.updated_by AS given_by,
            giver.name AS given_by_name
     FROM agent_grant g
     LEFT JOIN person giver ON giver.id::text = g.updated_by
     WHERE g.agent_id = $1 AND g.site_id = ANY($2::uuid[]) AND g.deleted_at IS NULL`,
    [agentId, theirs.map((s) => s.id)],
  );
  return theirs.map((site) => {
    const held = heldAt(target, site.id);
    return {
      site_id: site.id,
      code: site.code,
      grants: GRANT_ACTIONS.filter(
        (a) => agentHolds(held, grantNeeds(a)) && readsGrant(reads, a),
      ).flatMap((action) => {
        const g = res.rows.find(
          (r) => r.site_id === site.id && r.action === action,
        );
        return g
          ? [
              {
                action,
                given_at: g.given_at.toISOString(),
                given_by_name: g.given_by_name,
                given_by_you: g.given_by === actorId,
              },
            ]
          : [];
      }),
    };
  });
}

async function readDetail(
  db: Db,
  actorId: string,
  agentId: string,
  reads: readonly LaterWrite[],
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
    kind: record.kind,
    acts_for: actsFor(record),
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
    read_only: record.read_only_at
      ? {
          at: record.read_only_at.toISOString(),
          by_name: record.read_only_by_name,
        }
      : null,
    grants: await grantsOf(db, actorId, actor, target, agentId, sites, reads),
    activity: await agentActivity(db, actor, agentId, reads),
    revoked_keys: active.length > 0 && active.length < keys.rows.length,
    waiting_proposals: await waitingAgentProposals(db, actor, agentId, reads),
  };
}

function actsFor(row: {
  acts_for_id: string | null;
  acts_for_name: string | null;
  acts_for_ended_at: Date | null;
}): AgentActsFor | null {
  return row.acts_for_id && row.acts_for_name !== null
    ? {
        id: row.acts_for_id,
        name: row.acts_for_name,
        access_ended_at: row.acts_for_ended_at?.toISOString() ?? null,
      }
    : null;
}

function grantRefusal(code: AgentGrantCode): AgentError {
  return { error: code, reason: agentGrantReason(code) };
}

/** Switches the agent read-only at `at`, or off when null. */
async function switchReadOnly(
  tx: ActorTx,
  agent: AgentRecord,
  at: Date | null,
): Promise<void> {
  await updateRecord(tx, "agent", agent.id, {
    read_only_at: at,
    read_only_by: at && tx.actor,
  });
  await emitEvent(tx, {
    kind: at ? "agent_read_only_on" : "agent_read_only_off",
    siteId: null,
    organisationId: agent.organisation_id,
    recordId: agent.id,
  });
}

export async function createKey(
  tx: ActorTx,
  organisationId: string,
  agentId: string,
  fixedReadingOnly = false,
): Promise<IssuedAgentKey> {
  const { key, hash, lastFour } = newKey();
  const row = await createRecord<RecordFields>(tx, "agent_key", {
    organisation_id: organisationId,
    agent_id: agentId,
    key_hash: hash,
    last_four: lastFour,
    fixed_reading_only: fixedReadingOnly,
  });
  await emitEvent(tx, {
    kind: "agent_key_issued",
    siteId: null,
    organisationId,
    recordId: agentId,
    payload: { key_id: row.id },
    changed: [{ table: "agent_key", id: row.id }],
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
  now = () => new Date(),
}: {
  pool: Pool;
  callsPerMinute?: number;
  /** When read-only was switched on. */
  now?: () => Date;
}): AgentsService {
  async function withKey(
    actorId: string,
    agentId: string,
    issued: IssuedAgentKey | AgentError,
    reads: readonly LaterWrite[],
  ): Promise<AgentWithKey | AgentError> {
    if ("error" in issued) return issued;
    const agent = await readDetail(pool, actorId, agentId, reads);
    return "error" in agent ? agent : { agent, key: issued };
  }

  /** The answer after a change that stands even when it took the agent out of sight. */
  async function answer(
    actorId: string,
    agentId: string,
    reads: readonly LaterWrite[],
  ): Promise<AgentAnswer | AgentError> {
    const agent = await readDetail(pool, actorId, agentId, reads);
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
          read_only: boolean;
          person_ended: boolean;
          fixed_reading_only: boolean;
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
           FROM now, person p, agent ag
             LEFT JOIN person f ON f.id = ag.acts_for_id
           WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND k.deleted_at IS NULL
             AND p.id = k.agent_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
             AND ag.id = k.agent_id
           RETURNING k.id, k.agent_id, k.fixed_reading_only, k.window_calls AS calls,
             ag.read_only_at IS NOT NULL AS read_only,
             f.access_ended_at IS NOT NULL AS person_ended,
             greatest(1, ceil(extract(epoch FROM
               k.window_started_at + interval '1 minute' - now.at)))::int AS retry_after`,
          [hashToken(key), callsPerMinute],
        );
        const used = res.rows[0];
        if (!used) return null;
        // The call still counts: off says more than over the limit.
        if (used.person_ended) return { personAccessEnded: true };
        return used.calls > callsPerMinute
          ? { retryAfter: used.retry_after }
          : {
              agentId: used.agent_id,
              keyId: used.id,
              readOnly: used.read_only,
              ...(used.fixed_reading_only && { fixedReadingOnly: true }),
            };
      });
    },

    async rowsAt(actorId, siteId, reads = [], reviewedActions = []) {
      const actor = await personRoles(pool, actorId);
      const res = await pool.query<{
        id: string;
        name: string;
        kind: AgentKind;
        company_role: string | null;
        site_roles: string[] | null;
        acts_for_id: string | null;
        acts_for_name: string | null;
        acts_for_ended_at: Date | null;
        key_endings: string[];
        read_only: boolean;
        grants: string[];
      }>(
        `SELECT p.id, p.name, a.kind, p.company_role, m.roles AS site_roles,
                a.acts_for_id, f.name AS acts_for_name, f.access_ended_at AS acts_for_ended_at,
                ARRAY(SELECT k.last_four FROM agent_key k
                      WHERE k.agent_id = a.id AND k.revoked_at IS NULL
                        AND k.deleted_at IS NULL
                      ORDER BY k.created_at, k.id) AS key_endings,
                a.read_only_at IS NOT NULL AS read_only,
                ARRAY(SELECT g.action FROM agent_grant g
                      WHERE g.agent_id = a.id AND g.site_id = $2::uuid
                        AND g.deleted_at IS NULL) AS grants
         FROM agent a
         JOIN person p ON p.id = a.id AND p.deleted_at IS NULL
         LEFT JOIN person f ON f.id = a.acts_for_id
         LEFT JOIN site_member m
           ON m.site_id = $2::uuid AND m.person_id = p.id::text AND m.deleted_at IS NULL
         WHERE a.kind <> 'webhook'
           AND a.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)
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
      // Grants at a site are its Admins' to see (#573).
      const seesGrants = mayManagePeople(heldAt(actor, siteId));
      return (
        res.rows
          .map((row) => {
            const target = targets.get(row.id);
            const grants =
              seesGrants && target
                ? GRANT_ACTIONS.filter(
                    (action) =>
                      row.grants.includes(action) &&
                      readsGrant(reads, action) &&
                      agentHolds(heldAt(target, siteId), grantNeeds(action)),
                  )
                : null;
            const unavailable =
              row.read_only ||
              row.key_endings.length === 0 ||
              row.acts_for_ended_at !== null;
            return {
              roleless: !row.site_roles?.length && row.company_role === null,
              id: row.id,
              name: row.name,
              kind: row.kind,
              acts_for: actsFor(row),
              company_role: companyRoleOf(row),
              roles: (row.site_roles ?? []).filter(isRole),
              key_endings: row.key_endings,
              may_act: target !== undefined && mayActOn(actor, target),
              read_only: row.read_only,
              grant_count: grants?.length ?? null,
              ...(grants && (unavailable || reviewedActions.length > 0)
                ? {
                    effective_grant_count: unavailable
                      ? 0
                      : grants.filter(
                          (action) => !reviewedActions.includes(action),
                        ).length,
                  }
                : {}),
            };
          })
          // An agent left with no role is listed at every site, for those who
          // may give it one or revoke its keys: a company-level Admin.
          .filter((row) => !row.roleless || row.may_act)
          .map(({ roleless: _, ...row }) => row)
          .sort(byName)
      );
    },

    detail(actorId, agentId, reads = []) {
      return readDetail(pool, actorId, agentId, reads);
    },

    async add(actorId, request, reads = []) {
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
          // Before the person's lock, the order of every role change.
          const refused = await requesterSitesProblem(
            tx,
            request.sites
              .filter((s) => s.roles.includes("Requester"))
              .map((s) => s.site_id),
          );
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
            kind: request.kind ?? "agent",
          });
          const changed: ChangedRecord[] = [{ table: "person", id: agentId }];
          for (const site of request.sites) {
            const member = await createRecord(tx, "site_member", {
              site_id: site.site_id,
              person_id: agentId,
              roles: site.roles,
            });
            changed.push({ table: "site_member", id: member.id });
          }
          await emitEvent(tx, {
            kind: "agent_added",
            siteId: null,
            organisationId,
            recordId: agentId,
            changed,
          });
          return createKey(tx, organisationId, agentId);
        },
      );
      return withKey(actorId, agentId, added, reads);
    },

    async changeRoles(actorId, agentId, change, reads = []) {
      // Recording a stop without a work order is for people (#1734).
      if (change.scope === "site" && change.may_record_stops)
        return NOT_ALLOWED;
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
      return done ?? answer(actorId, agentId, reads);
    },

    async issueKey(actorId, agentId, reads = []) {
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
          // A new key would be off from its first call (#1008).
          if (record.access_ended_at || record.acts_for_ended_at)
            return { error: "access_ended" };
          const off = await settleOff(tx.client, "agent", agentId);
          // Read-only only because a restore made it so (#1487), and not
          // chosen again since.
          if (
            off?.read_only_at &&
            Date.parse(String(off.read_only_at)) ===
              record.read_only_at?.getTime()
          )
            await switchReadOnly(tx, record, null);
          return createKey(tx, record.organisation_id, agentId);
        },
      );
      return withKey(actorId, agentId, issued, reads);
    },

    async revokeKey(actorId, agentId, keyId, reads = []) {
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
            changed: [{ table: "agent_key", id: keyId }],
          });
          return null;
        },
      );
      return done ?? answer(actorId, agentId, reads);
    },
    async setGrant(actorId, agentId, request, reads = []) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<AgentError | null> => {
          // An agent never gives a grant, whatever its role (Foundation rule 10).
          if (await isAgent(tx.client, actorId)) return NOT_ALLOWED;
          await lockPerson(tx, agentId);
          const seen = await visibleAgent(tx.client, actorId, agentId);
          if ("error" in seen) return seen;
          const { actor, record, target } = seen;
          if (!mayManagePeople(heldAt(actor, request.site_id)))
            return NOT_ALLOWED;
          const site = await tx.client.query(
            "SELECT 1 FROM site WHERE id = $1 AND organisation_id = $2 AND deleted_at IS NULL",
            [request.site_id, record.organisation_id],
          );
          if (!site.rowCount) return NOT_FOUND;
          switch (agentRowKind(request.action)) {
            case "never":
              return grantRefusal("never_for_agents");
            case "not_yet":
              return grantRefusal("not_yet_for_agents");
            case "read":
              return grantRefusal("no_grant_needed");
          }
          const action = request.action as GrantAction;
          const found = await tx.client.query<{
            id: string;
            deleted_at: Date | null;
          }>(
            `SELECT id, deleted_at FROM agent_grant
             WHERE agent_id = $1 AND site_id = $2 AND action = $3 FOR UPDATE`,
            [agentId, request.site_id, action],
          );
          const grant = found.rows[0];
          const live = grant !== undefined && grant.deleted_at === null;
          if (
            request.on &&
            !agentHolds(heldAt(target, request.site_id), grantNeeds(action))
          )
            return grantRefusal("role_refused");
          if (live === request.on) return null;
          await actOnPeople(tx, actor, [request.site_id]);
          let id: string;
          if (!request.on && grant) {
            await removeRecord(tx, "agent_grant", grant.id);
            id = grant.id;
          } else if (grant) {
            await restoreRecord(tx, "agent_grant", grant.id);
            id = grant.id;
          } else {
            const made = await createRecord<RecordFields>(tx, "agent_grant", {
              site_id: request.site_id,
              agent_id: agentId,
              action,
            });
            id = made.id;
          }
          await emitEvent(tx, {
            kind: request.on ? "agent_grant_given" : "agent_grant_removed",
            siteId: request.site_id,
            recordId: id,
            payload: { agent_id: agentId, action },
          });
          return null;
        },
      );
      return done ?? answer(actorId, agentId, reads);
    },

    async setReadOnly(actorId, agentId, request, reads = []) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<AgentError | null> => {
          if (await isAgent(tx.client, actorId)) return NOT_ALLOWED;
          // A write in flight holds the agent row: this waits for it, and
          // one that starts after this commits reads read-only.
          await lockPerson(tx, agentId);
          const seen = await visibleAgent(tx.client, actorId, agentId);
          if ("error" in seen) return seen;
          const { actor, record, target } = seen;
          if (!mayActOn(actor, target)) return NOT_ALLOWED;
          if ((record.read_only_at !== null) === request.on) return null;
          await actOnPeople(tx, actor, keySites(target));
          await switchReadOnly(tx, record, request.on ? now() : null);
          return null;
        },
      );
      return done ?? answer(actorId, agentId, reads);
    },
  };
}
