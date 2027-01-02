import { t } from "@hum/i18n/session";
import {
  type AgentActivity,
  type AgentGrantRefusal,
  type AgentReadOnly,
  type AgentSiteGrants,
  isAgentGrantCode,
  parseAgentActivity,
  parseAgentReadOnly,
  parseAgentSiteGrants,
} from "./agent-grants.ts";
import { firstNameOf } from "./nameplate.ts";
import { bool, isObject, role, SessionViewError, str } from "./parse.ts";
import {
  type AddPersonRequest,
  type PeopleError,
  type PeopleView,
  type PersonProblem,
  type PersonSite,
  parseGivenRoles,
  parsePeopleView,
  personSites,
  type SiteRef,
  siteRefs,
} from "./people.ts";
import type { Role } from "./roles.ts";

/**
 * The outside agents API's shapes (#571, AI rule 7), shared by the server,
 * the web app and the phone. An outside program, an AI agent or an
 * integration, is one `agent` record: a person with no sign-in. Its roles
 * are given and changed by the people rules, and it calls the API with its
 * own key. Parsers here run at the client boundary, except
 * `parseAddAgentRequest`, which the server runs.
 */

/** Every key starts with this, so a log scanner or a person can tell one. */
export const AGENT_KEY_PREFIX = "hum_sa_";
/** 256 random bits, as 43 base64url characters after the prefix. */
export const AGENT_KEY_BYTES = 32;
const AGENT_KEY = /^hum_sa_[A-Za-z0-9_-]{43}$/;

export function isAgentKey(value: string): boolean {
  return AGENT_KEY.test(value);
}

/** The key's last four characters, the only part Hum shows again. */
export function agentKeyLastFour(key: string): string {
  return key.slice(-4);
}

/**
 * What an outside program is (#1464): an agent is an AI program, an
 * integration isn't. Both follow the same rules, and it never changes.
 */
export const agentKinds = ["agent", "integration"] as const; // i18n-ignore: stored kinds; screens show them through a catalog lookup
export type AgentKind = (typeof agentKinds)[number];

export interface PersonRef {
  id: string;
  name: string;
}

/** The person an agent acts for. */
export interface AgentActsFor extends PersonRef {
  /**
   * When their access ended; every key of the agent is off until it is
   * restored (#1008). Absent from a server before #1008.
   */
  access_ended_at?: string | null;
}

/** One agent in `GET /api/people?site=`'s `agents`, beside the people. */
export interface AgentRow {
  id: string;
  name: string;
  /** Always sent; a server before #1464 sends none, and it has only agents. */
  kind?: AgentKind;
  /** Null: a service account. */
  acts_for: AgentActsFor | null;
  company_role: Role | null;
  /** Its roles at the listed site. */
  roles: Role[];
  /** The last four of each active key, oldest first; none means no access. */
  key_endings: string[];
  /** The signed-in person may issue and revoke its keys. */
  may_act: boolean;
  /** Switched read-only (#573): it makes no changes or proposals. Always sent; optional for older readers. */
  read_only?: boolean;
  /** Configured grants at the listed site; null unless the signed-in person is Admin there. */
  grant_count?: number | null;
  /** Grants that permit direct writes now. Omitted when the agent is available and site policy leaves every grant effective. */
  effective_grant_count?: number;
}

/** `GET /api/people?site=`: the people, and the agents beside them (#552). */
export interface PeopleAndAgentsView extends PeopleView {
  agents: AgentRow[];
}

/** An active key, as Hum shows it after the one time it is issued. */
export interface AgentKey {
  id: string;
  last_four: string;
  issued_at: string;
  /** Null when no person issued it. */
  issued_by_name: string | null;
  /** Null: not used yet. */
  last_used_at: string | null;
}

/**
 * Who may act on the agent's keys (#572 adds read-only): an Admin at every
 * site where it holds a role, plus a company-level Admin when it holds a
 * company-level role or no role. For the line "Only an Admin at D02 and FW1
 * can change … You're Admin at D02."
 */
export interface AgentAdmins {
  /** The sites, by code, where an Admin must be, of those the signed-in person can see. */
  sites: SiteRef[];
  /** How many more such sites the signed-in person can't see: named by count, never by code. */
  hidden_sites: number;
  /** A company-level Admin must act. */
  company: boolean;
  /** Of `sites`, those where the signed-in person is Admin, by code. */
  yours: SiteRef[];
}

/** What `GET /api/agents/:id` answers, and the agent in each change's answer. */
export interface AgentDetail {
  id: string;
  name: string;
  /** As in `AgentRow`. */
  kind?: AgentKind;
  acts_for: AgentActsFor | null;
  /** Null when no person added it. */
  added_by: string | null;
  added_at: string;
  company_role: Role | null;
  /** Sites it holds roles at that the signed-in person can see, by code. */
  sites: PersonSite[];
  /** Active keys, oldest first. */
  keys: AgentKey[];
  /** The latest revocation, only when no active key is left. */
  revoked: { at: string; by_name: string | null } | null;
  /** The signed-in person may issue and revoke its keys. */
  may_act: boolean;
  /** The signed-in person may give or change its company-level role. */
  may_edit_company_role: boolean;
  /** Sites where the signed-in person may give it roles and it holds none, by code. */
  addable_sites: SiteRef[];
  /** As in `PeopleView`: where the role forms offer Requester (#287). */
  sign_in_sites: string[];
  admins: AgentAdmins;
  /** When it was switched read-only, and by whom; null while it isn't (#573). */
  read_only?: AgentReadOnly | null;
  /**
   * Live grants at each site where it holds a role and the signed-in person
   * is Admin, in `sites` order. No other site's grants are sent.
   */
  grants?: AgentSiteGrants[];
  /** Last activity (#553), from what the signed-in person can read. */
  activity?: AgentActivity;
  /** A revoked key is listed beside active ones (#1008). */
  revoked_keys?: boolean;
  /** Its waiting proposals the signed-in person can read (#1008). */
  waiting_proposals?: number;
}

/** The body of `POST /api/agents`. */
export interface AddAgentRequest
  extends Pick<AddPersonRequest, "sites" | "company_role"> {
  /** None from a client before #1464: an agent. */
  kind?: AgentKind;
  name: string;
  /** Null: a service account. */
  acts_for_id: string | null;
}

/** A key, the one time it is shown. Never stored or shown again. */
export interface IssuedAgentKey {
  id: string;
  key: string;
  last_four: string;
  issued_at: string;
}

/** What adding an agent (201) and issuing a key (201) answer. */
export interface AgentWithKey {
  agent: AgentDetail;
  key: IssuedAgentKey;
}

/** What a role change and revoking a key answer: null once out of the Admin's sight. */
export interface AgentAnswer {
  agent: AgentDetail | null;
}

export type AgentField = "kind" | "name" | "acts_for" | "roles" | "sites";

export type AgentProblem =
  | PersonProblem
  /** Not a person of the company who signs in as staff and whom the Admin can see. */
  | "acts_for_invalid";

/** The `error` of every 4xx answer from the agents API. */
export type AgentError =
  | Exclude<PeopleError, { error: "invalid" | "email_taken" }>
  | { error: "invalid"; field: AgentField; problem: AgentProblem }
  | AgentGrantRefusal;

/**
 * Why Hum refused a call made with an agent's key. Each comes with a plain
 * `reason` (`agentCallReason`).
 */
export type AgentCallCode =
  /** 401: the key was revoked or never issued. */
  | "key_refused"
  /** 429, with `Retry-After` in seconds. */
  | "too_many_requests"
  /** 403: a person always does this, whatever an agent's role. */
  | "person_only"
  /** 403: agents can't do this through the API yet. */
  | "not_yet_for_agents"
  /** 403: an Admin switched the agent read-only; reads still work (#573). */
  | "agent_read_only"
  /** 401: the person the agent acts for no longer has access (#1008). */
  | "person_access_ended";

export interface AgentCallError {
  error: AgentCallCode;
  reason: string;
}

export function agentCallReason(code: AgentCallCode): string {
  switch (code) {
    case "key_refused":
      return t("session.agents.call.keyRefused");
    case "too_many_requests":
      return t("session.agents.call.tooManyRequests");
    case "person_only":
      return t("session.agents.call.personOnly");
    case "not_yet_for_agents":
      return t("session.agents.call.notYet");
    case "agent_read_only":
      return t("session.agents.call.readOnly");
    case "person_access_ended":
      return t("session.agents.call.personAccessEnded");
  }
}

/** The person an agent acts for while their access is ended, else null: its keys are off (#1008). */
export function keysOffFor(agent: {
  acts_for?: AgentActsFor | null;
}): { name: string; ended_at: string } | null {
  const ended = agent.acts_for?.access_ended_at;
  return agent.acts_for && ended
    ? { name: agent.acts_for.name, ended_at: ended }
    : null;
}

export function revokeConfirm(name: string, waiting?: number) {
  return {
    title: t("session.agents.revokeConfirm.title", { name }),
    body:
      waiting !== undefined && waiting > 0
        ? t("session.agents.revokeConfirm.bodyWithWaiting", { count: waiting })
        : t("session.agents.revokeConfirm.body"),
    keep: t("session.agents.revokeConfirm.keep"),
    revoke: t("session.agents.revokeConfirm.revoke"),
  };
}

/**
 * The Agent detail's Key off note (#1008), or null when its keys aren't off
 * or every key is already revoked. `day` writes the date the platform's way.
 */
export function keyOffNote(
  agent: AgentDetail,
  day: (iso: string) => string,
): { title: string; body: string } | null {
  const person = keysOffFor(agent);
  if (!person || agent.keys.length === 0) return null;
  const count = agent.keys.length;
  const first = firstNameOf(person.name);
  const waiting = agent.waiting_proposals ?? 0;
  return {
    title: t("session.agents.keyOff.title", {
      count,
      name: person.name,
      date: day(person.ended_at),
    }),
    body: [
      t("session.agents.keyOff.refused", { agent: agent.name }),
      t("session.agents.keyOff.restore", { count, first }),
      agent.revoked_keys ? t("session.agents.keyOff.revokedStay") : null,
      waiting > 0
        ? t("session.agents.keyOff.waiting", { count: waiting })
        : null,
    ]
      .filter((line) => line !== null)
      .join(" "),
  };
}

/**
 * End access's sentence about the agents that act for the person and have
 * a working key (#1008), by name; null when there are none.
 */
export function endAccessAgentsLine(
  personName: string,
  agents: readonly string[],
): string | null {
  const [one, two] = agents;
  if (one === undefined) return null;
  if (two === undefined)
    return t("session.agents.endAccess.one", { agent: one });
  return agents.length === 2
    ? t("session.agents.endAccess.two", { first: one, second: two })
    : t("session.agents.endAccess.manyPrograms", {
        count: agents.length,
        name: firstNameOf(personName),
      });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 1000;

/**
 * Reads the body of `POST /api/agents` at the server boundary. A role that
 * isn't built in is `invalid`; anything else off-shape is `bad_request`.
 */
export function parseAddAgentRequest(
  body: unknown,
): AddAgentRequest | AgentError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body)) return bad;
  const { kind, name, acts_for_id } = body;
  if (kind !== undefined && !isAgentKind(kind)) return bad;
  if (typeof name !== "string" || name.length > MAX_TEXT || name.includes("\0"))
    return bad;
  if (
    acts_for_id !== null &&
    (typeof acts_for_id !== "string" || !UUID.test(acts_for_id))
  )
    return bad;
  const given = parseGivenRoles(body);
  if ("error" in given) return given;
  return {
    ...(kind ? { kind } : {}),
    name,
    acts_for_id: acts_for_id === null ? null : acts_for_id.toLowerCase(),
    ...given,
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null ? null : read(value);
}

function list<T>(
  value: unknown,
  path: string,
  read: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((item, i) => read(item, `${path}[${i}]`));
}

function personRef(value: unknown, path: string): PersonRef {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    name: str(body.name, `${path}.name`),
  };
}

function actsFor(value: unknown, path: string): AgentActsFor {
  const body = object(value, path);
  return {
    ...personRef(body, path),
    // A server before #1008 doesn't send it.
    ...(body.access_ended_at === undefined
      ? {}
      : {
          access_ended_at: nullable(body.access_ended_at, (at) =>
            str(at, `${path}.access_ended_at`),
          ),
        }),
  };
}

const isAgentKind = (value: unknown): value is AgentKind =>
  (agentKinds as readonly unknown[]).includes(value);

/** A program's `kind`, or nothing from a server before #1464. */
export function programKind(
  value: unknown,
  path: string,
): { kind?: AgentKind } {
  if (value === undefined) return {};
  if (!isAgentKind(value)) throw new SessionViewError(`${path} is not a kind`);
  return { kind: value };
}

/** Reads one of `GET /api/people?site=`'s `agents`, or throws SessionViewError. */
export function parseAgentRow(value: unknown, path = "agent"): AgentRow {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    name: str(body.name, `${path}.name`),
    ...programKind(body.kind, `${path}.kind`),
    acts_for: nullable(body.acts_for, (v) => actsFor(v, `${path}.acts_for`)),
    company_role: nullable(body.company_role, (r) =>
      role(r, `${path}.company_role`),
    ),
    roles: list(body.roles, `${path}.roles`, role),
    key_endings: list(body.key_endings, `${path}.key_endings`, str),
    may_act: bool(body.may_act, `${path}.may_act`),
    // A server before #573 sends neither.
    ...(body.read_only === undefined
      ? {}
      : { read_only: bool(body.read_only, `${path}.read_only`) }),
    ...(body.effective_grant_count === undefined
      ? {}
      : {
          effective_grant_count: count(
            body.effective_grant_count,
            `${path}.effective_grant_count`,
          ),
        }),
    ...(body.grant_count === undefined
      ? {}
      : {
          grant_count: nullable(body.grant_count, (n) =>
            count(n, `${path}.grant_count`),
          ),
        }),
  };
}

/** Reads `GET /api/people?site=` with its agents; a server before #571 sends none. */
export function parsePeopleAndAgentsView(value: unknown): PeopleAndAgentsView {
  const view = parsePeopleView(value);
  const agents = object(value, "people").agents ?? [];
  return { ...view, agents: list(agents, "agents", parseAgentRow) };
}

function agentKey(value: unknown, path: string): AgentKey {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    last_four: str(body.last_four, `${path}.last_four`),
    issued_at: str(body.issued_at, `${path}.issued_at`),
    issued_by_name: nullable(body.issued_by_name, (n) =>
      str(n, `${path}.issued_by_name`),
    ),
    last_used_at: nullable(body.last_used_at, (at) =>
      str(at, `${path}.last_used_at`),
    ),
  };
}

/** Reads `GET /api/agents/:id` and the agent in each change's answer. */
export function parseAgentDetail(value: unknown, path = "agent"): AgentDetail {
  const body = object(value, path);
  const admins = object(body.admins, `${path}.admins`);
  return {
    id: str(body.id, `${path}.id`),
    name: str(body.name, `${path}.name`),
    ...programKind(body.kind, `${path}.kind`),
    acts_for: nullable(body.acts_for, (v) => actsFor(v, `${path}.acts_for`)),
    added_by: nullable(body.added_by, (n) => str(n, `${path}.added_by`)),
    added_at: str(body.added_at, `${path}.added_at`),
    company_role: nullable(body.company_role, (r) =>
      role(r, `${path}.company_role`),
    ),
    sites: personSites(body.sites, `${path}.sites`),
    keys: list(body.keys, `${path}.keys`, agentKey),
    revoked: nullable(body.revoked, (v) => {
      const revoked = object(v, `${path}.revoked`);
      return {
        at: str(revoked.at, `${path}.revoked.at`),
        by_name: nullable(revoked.by_name, (n) =>
          str(n, `${path}.revoked.by_name`),
        ),
      };
    }),
    may_act: bool(body.may_act, `${path}.may_act`),
    may_edit_company_role: bool(
      body.may_edit_company_role,
      `${path}.may_edit_company_role`,
    ),
    addable_sites: siteRefs(body.addable_sites, `${path}.addable_sites`),
    sign_in_sites: list(body.sign_in_sites, `${path}.sign_in_sites`, str),
    admins: {
      sites: siteRefs(admins.sites, `${path}.admins.sites`),
      hidden_sites: count(admins.hidden_sites, `${path}.admins.hidden_sites`),
      company: bool(admins.company, `${path}.admins.company`),
      yours: siteRefs(admins.yours, `${path}.admins.yours`),
    },
    // A server before #573 sends none of these.
    ...(body.read_only === undefined
      ? {}
      : { read_only: parseAgentReadOnly(body.read_only, `${path}.read_only`) }),
    ...(body.grants === undefined
      ? {}
      : { grants: parseAgentSiteGrants(body.grants, `${path}.grants`) }),
    ...(body.activity === undefined
      ? {}
      : { activity: parseAgentActivity(body.activity, `${path}.activity`) }),
    // A server before #1008 sends neither.
    ...(body.revoked_keys === undefined
      ? {}
      : { revoked_keys: bool(body.revoked_keys, `${path}.revoked_keys`) }),
    ...(body.waiting_proposals === undefined
      ? {}
      : {
          waiting_proposals: count(
            body.waiting_proposals,
            `${path}.waiting_proposals`,
          ),
        }),
  };
}

/** Reads the answer to adding an agent or issuing a key. */
export function parseAgentWithKey(value: unknown): AgentWithKey {
  const body = object(value, "answer");
  const key = object(body.key, "key");
  return {
    agent: parseAgentDetail(body.agent),
    key: {
      id: str(key.id, "key.id"),
      key: str(key.key, "key.key"),
      last_four: str(key.last_four, "key.last_four"),
      issued_at: str(key.issued_at, "key.issued_at"),
    },
  };
}

/** Reads the answer to a role change or a revoke. */
export function parseAgentAnswer(value: unknown): AgentAnswer {
  const body = object(value, "answer");
  return { agent: nullable(body.agent, (a) => parseAgentDetail(a)) };
}

function isAgentField(value: unknown): value is AgentField {
  return (
    value === "kind" ||
    value === "name" ||
    value === "acts_for" ||
    value === "roles" ||
    value === "sites"
  );
}

/** Reads the `error` of a 4xx answer from the agents API, or null when it isn't one of ours. */
export function parseAgentError(body: unknown): AgentError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "not_allowed":
    case "not_found":
    case "bad_request":
    case "not_ended":
    case "access_ended":
    case "roles_changed":
    case "last_admin":
    case "guest_end_date_passed":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "never_for_agents":
    case "not_yet_for_agents":
    case "no_grant_needed":
    case "role_refused":
      return typeof body.reason === "string"
        ? { error: body.error, reason: body.reason }
        : null;
    case "invalid":
      return isAgentField(body.field) && typeof body.problem === "string"
        ? {
            error: "invalid",
            field: body.field,
            problem: body.problem as AgentProblem,
          }
        : null;
    default:
      return null;
  }
}

/** Reads the error of a refused agent call, or null when it isn't one. */
export function parseAgentCallError(body: unknown): AgentCallError | null {
  if (!isObject(body) || typeof body.reason !== "string") return null;
  switch (body.error) {
    case "key_refused":
    case "too_many_requests":
    case "person_only":
    case "not_yet_for_agents":
    case "agent_read_only":
    case "person_access_ended":
      return { error: body.error, reason: body.reason };
    default:
      return null;
  }
}
