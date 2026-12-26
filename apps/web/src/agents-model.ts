import {
  type AddAgentRequest,
  type AgentAdmins,
  type AgentDetail,
  type AgentField,
  type AgentGrantRefusal,
  type AgentKey,
  type AgentKind,
  type AgentProblem,
  type AgentRow,
  type AgentWithKey,
  type AuditSource,
  COMPANY_ROLES,
  firstNameOf,
  isAgentGrantCode,
  keysOffFor,
  nameProblem,
  type PersonDetail,
  type PersonRow,
  type Role,
  type RoleEdit,
  roles,
  rolesProblem,
  siteClock,
  siteToday,
} from "@hum/session";
import type { AgentSwitch } from "./agent-grants-model.ts";
import type { AgentFailure, AgentResult } from "./agents-api.ts";
import { agentsCopy } from "./agents-copy.ts";
import { agentOff, type RestoreMarks } from "./off-since-restore-model.ts";
import { peopleCopy, personProblemMessage } from "./people-copy.ts";
import {
  type AddEvent,
  type AddForm,
  addFormReducer,
  type FailureEffect,
  failureEffect,
  type PeopleFilter,
  type SiteRoles,
  shortDay,
} from "./people-model.ts";

/** People's `Kind` filter (#552): agents live in People, never their own list. */
export type PeopleKind = "people" | "agents";

/** The agents a People filter keeps: the name or who it acts for, and its roles here. */
export function filterAgents(
  agents: readonly AgentRow[],
  filter: Pick<PeopleFilter, "query" | "role"> &
    Partial<Pick<PeopleFilter, "access">>,
  marks: RestoreMarks | null = null,
): AgentRow[] {
  const wanted = filter.query.trim().toLowerCase();
  return agents.filter(
    (a) =>
      (wanted === "" ||
        a.name.toLowerCase().includes(wanted) ||
        (a.acts_for?.name.toLowerCase().includes(wanted) ?? false)) &&
      (filter.role === "all" ||
        (filter.role !== "guest" &&
          (a.roles.includes(filter.role) || a.company_role === filter.role))) &&
      (filter.access !== "agent_off" || agentOff(marks, a.id)),
  );
}

/** The Role filter's choices with `Kind` = `Agents`, as for people. */
export function agentFilterRoles(agents: readonly AgentRow[]): readonly Role[] {
  // i18n-ignore: a role key, not words
  return agents.some((a) => a.roles.includes("Requester"))
    ? roles
    : COMPANY_ROLES;
}

/** The audit source a program's changes carry (#1464): its glyph and its word. */
export function programSource(program: { kind?: AgentKind }): AuditSource {
  // i18n-ignore: audit source codes
  return program.kind === "integration" ? "Integration" : "Agent";
}

/** `3 agents, 2 integrations`; a kind with none is left out. */
export function agentCount(agents: readonly { kind?: AgentKind }[]): string {
  const integrations = agents.filter((a) => a.kind === "integration").length;
  const ai = agents.length - integrations;
  return [
    ai > 0 || integrations === 0 ? agentsCopy.agentCount(ai) : null,
    integrations > 0 ? agentsCopy.integrationCount(integrations) : null,
  ]
    .filter((part) => part !== null)
    .join(", ");
}

/** `Service account · acts for nobody` or `Acts for Lena Okafor · own key`. */
export function agentSubLine(agent: Pick<AgentRow, "acts_for">): string {
  return agent.acts_for
    ? agentsCopy.actsFor(agent.acts_for.name)
    : agentsCopy.serviceAccount;
}

/** The People row's sub-line: `Acts for Lena Okafor · access ended Dec 13` while its keys are off (#1008). */
export function agentRowSubLine(
  agent: Pick<AgentRow, "acts_for">,
  now: Date,
): string {
  const off = keysOffFor(agent);
  return off
    ? agentsCopy.actsForEnded(off.name, shortDay(off.ended_at, now))
    : agentSubLine(agent);
}

/** The row's roles here, as a person row writes them. */
export function agentRoles(agent: Pick<AgentRow, "roles" | "company_role">) {
  const parts: string[] = agent.roles.filter((r) => r !== agent.company_role);
  if (agent.company_role) parts.push(agent.company_role, peopleCopy.everySite);
  return parts.join(" · ");
}

/**
 * The row's trailing key ending: its newest active key, or null when every
 * key is revoked (the `Key revoked` pill, then `—`).
 */
export function rowKeyEnding(agent: Pick<AgentRow, "key_endings">) {
  const last = agent.key_endings.at(-1);
  return last === undefined ? null : agentsCopy.ending(last);
}

/** The people an agent may act for: staff with access, never a guest. */
export function actsForChoices(people: readonly PersonRow[]): PersonRow[] {
  return people.filter((p) => p.login !== "guest" && p.access !== "ended");
}

/** `09:12` today at the site, otherwise the day (`Dec 2`). */
export function whenShort(iso: string, now: Date, timeZone: string): string {
  return siteToday(new Date(iso), timeZone) === siteToday(now, timeZone)
    ? siteClock(iso, timeZone)
    : shortDay(iso, now, undefined, timeZone);
}

/**
 * The key line's detail: `Issued Dec 2 by Priya Natarajan · no expiry ·
 * works for the API and the MCP server · Last used 09:12`; while its keys are
 * off, `off until Lena’s access is restored` (#1008).
 */
export function keyDetail(
  key: AgentKey,
  now: Date,
  timeZone: string,
  agent?: Pick<AgentDetail, "acts_for">,
): string {
  const day = shortDay(key.issued_at, now, undefined, timeZone);
  const off = agent ? keysOffFor(agent) : null;
  return [
    key.issued_by_name
      ? agentsCopy.issuedBy(day, key.issued_by_name)
      : agentsCopy.issuedOn(day),
    agentsCopy.noExpiry,
    off ? agentsCopy.offUntil(firstNameOf(off.name)) : agentsCopy.worksForApi,
    key.last_used_at
      ? agentsCopy.lastUsed(whenShort(key.last_used_at, now, timeZone))
      : agentsCopy.notUsedYet,
  ].join(" · ");
}

/** What replaces `Issue new key` while the person the agent acts for has no access (#1008); null otherwise. */
export function issueKeyBlocked(
  agent: Pick<AgentDetail, "acts_for">,
): string | null {
  const off = keysOffFor(agent);
  return off ? agentsCopy.issueOnceRestored(firstNameOf(off.name)) : null;
}

/** Last activity's `Key last used`: one line per active key. */
export function keyLastUsed(
  keys: readonly AgentKey[],
  now: Date,
  timeZone: string,
): string[] {
  return keys.map(
    (k) =>
      `${agentsCopy.ending(k.last_four)} · ${
        k.last_used_at
          ? whenShort(k.last_used_at, now, timeZone)
          : agentsCopy.notUsedYet
      }`,
  );
}

/** After the last key is revoked: `Priya Natarajan · 09:52 · its calls are refused.` */
export function revokedDetail(
  revoked: NonNullable<AgentDetail["revoked"]>,
  now: Date,
  timeZone: string,
): string {
  const time = whenShort(revoked.at, now, timeZone);
  return revoked.by_name
    ? agentsCopy.revokedBy(revoked.by_name, time)
    : agentsCopy.revokedAt(time);
}

const listFormat = new Intl.ListFormat("en", {
  style: "long",
  type: "conjunction",
});

/**
 * The line in place of key controls for an Admin who may not act (Foundation
 * rule 10): `Only an Admin at D02 and FW1 can change Plant Copilot’s key.
 * You’re Admin at D02.` A company-level Admin covers every site, so a company
 * need names no sites; sites the reader can't see are only counted.
 */
export function onlyAdminLine(name: string, admins: AgentAdmins): string {
  const only = admins.company
    ? agentsCopy.onlyCompanyAdmin(name)
    : agentsCopy.onlyAdminAt(
        listFormat.format([
          ...admins.sites.map((s) => s.code),
          ...(admins.hidden_sites > 0
            ? [agentsCopy.otherSites(admins.hidden_sites)]
            : []),
        ]),
        name,
      );
  return admins.yours.length > 0
    ? `${only} ${agentsCopy.youreAdminAt(listFormat.format(admins.yours.map((s) => s.code)))}`
    : only;
}

/** The agent as the shared role editor reads a role holder: always active. */
export function roleHolder(
  agent: AgentDetail,
): Pick<
  PersonDetail,
  | "id"
  | "name"
  | "access"
  | "company_role"
  | "sites"
  | "addable_sites"
  | "sign_in_sites"
  | "may_edit_company_role"
> {
  return {
    id: agent.id,
    name: agent.name,
    access: "active",
    company_role: agent.company_role,
    sites: agent.sites,
    addable_sites: agent.addable_sites,
    sign_in_sites: agent.sign_in_sites,
    may_edit_company_role: agent.may_edit_company_role,
  };
}

/* The add form. */

export interface AgentValues {
  /** Null until the Admin chooses: nothing is chosen for them (#1462). */
  kind: AgentKind | null;
  name: string;
  /** Null: a service account. */
  actsFor: string | null;
  sites: SiteRoles[];
  /** Undefined while the company-level role isn't offered on the form. */
  companyRole: Role | null | undefined;
}

export type AgentAddStatus =
  | {
      kind: "editing";
      problem: { field: AgentField; problem: AgentProblem } | null;
      note: "no_connection" | "server_error" | null;
    }
  | { kind: "adding" }
  | { kind: "added"; answer: AgentWithKey }
  | { kind: "failed"; effect: "refused" | "signed_out" };

export interface AgentAddForm {
  values: AgentValues;
  status: AgentAddStatus;
  signInSites: readonly string[];
}

/** The role events are a person's add form's (#51), so the editor is the same. */
type RoleEvent = Extract<
  AddEvent,
  {
    type:
      | "site_picked"
      | "role_toggled"
      | "site_added"
      | "site_removed"
      | "company_opened"
      | "company_picked"
      | "company_removed";
  }
>;

export type AgentAddEvent =
  | { type: "kind_picked"; kind: AgentKind }
  | { type: "named"; value: string }
  | { type: "acts_for_picked"; personId: string | null }
  | RoleEvent
  | { type: "submitted"; online: boolean }
  | { type: "answered"; result: AgentResult<AgentWithKey> };

const editing = (
  problem: { field: AgentField; problem: AgentProblem } | null = null,
  note: "no_connection" | "server_error" | null = null,
): AgentAddStatus => ({ kind: "editing", problem, note });

export function openAgentForm(
  siteId: string,
  signInSites: readonly string[] = [],
): AgentAddForm {
  return {
    values: {
      kind: null,
      name: "",
      actsFor: null,
      sites: [{ site_id: siteId, roles: [] }],
      companyRole: undefined,
    },
    status: editing(),
    signInSites,
  };
}

export function agentRequest(values: AgentValues): AddAgentRequest {
  return {
    ...(values.kind ? { kind: values.kind } : {}),
    name: values.name.trim(),
    acts_for_id: values.actsFor,
    sites: values.sites
      .filter((s) => s.roles.length > 0)
      .map((s) => ({ site_id: s.site_id, roles: s.roles })),
    company_role: values.companyRole ?? null,
  };
}

/** The first problem in form order, as the server would find it. */
export function agentAddProblem(
  request: AddAgentRequest,
  signInSites: readonly string[],
): { field: AgentField; problem: AgentProblem } | null {
  if (!request.kind) return { field: "kind", problem: "blank" };
  const name = nameProblem(request.name);
  if (name === "blank" || name === "too_long")
    return { field: "name", problem: name };
  return rolesProblem(request, signInSites);
}

function withValues(form: AgentAddForm, values: AgentValues): AgentAddForm {
  if (form.status.kind !== "editing") return form;
  return { ...form, values, status: editing() };
}

function roleChange(form: AgentAddForm, event: RoleEvent): AgentAddForm {
  const { values } = form;
  const asPerson: AddForm = {
    values: {
      name: values.name,
      email: "",
      sites: values.sites,
      companyRole: values.companyRole,
    },
    status: { kind: "editing", problem: null, taken: null, note: null },
    signInSites: form.signInSites,
  };
  const next = addFormReducer(asPerson, event);
  if (next === asPerson) return form;
  return withValues(form, {
    ...values,
    sites: next.values.sites,
    companyRole: next.values.companyRole,
  });
}

/** What the page does with a failed agents call, as for a person's (#51). */
export function agentFailureEffect(failure: AgentFailure): FailureEffect {
  return failure.error === "invalid" || isGrantRefusal(failure)
    ? "server_error"
    : failureEffect(failure);
}

/** A refused grant switch (#573): the page says why (`grantRefusal`). */
function isGrantRefusal(
  failure: AgentFailure,
): failure is Extract<AgentFailure, AgentGrantRefusal> {
  return isAgentGrantCode(failure.error);
}

/** The message for a problem with one of the add form's fields. */
export function agentProblemMessage(
  field: AgentField,
  problem: AgentProblem,
): string {
  if (problem === "acts_for_invalid") return agentsCopy.actsForInvalid;
  if (field === "kind") return agentsCopy.kindBlank;
  if (field === "name" && problem === "blank") return agentsCopy.nameBlank;
  return personProblemMessage(field === "acts_for" ? "name" : field, problem);
}

/**
 * A role change refused because what the editor offered went stale (#287):
 * the roles changed elsewhere, or sign-in changed at a site. The page says
 * so and reloads; null for any other failure.
 */
export function staleRolesMessage(
  failure: AgentFailure,
  name: string,
): string | null {
  if (failure.error === "roles_changed") return peopleCopy.staleRoles;
  if (
    failure.error === "invalid" &&
    (failure.problem === "requester_no_sign_in" ||
      failure.problem === "requester_company_role" ||
      failure.problem === "company_role_requester")
  )
    return personProblemMessage("roles", failure.problem, { name });
  return null;
}

function failed(form: AgentAddForm, failure: AgentFailure): AgentAddForm {
  if (failure.error === "invalid")
    return {
      ...form,
      status: editing({ field: failure.field, problem: failure.problem }),
    };
  const effect = agentFailureEffect(failure);
  if (effect === "refused" || effect === "signed_out")
    return { ...form, status: { kind: "failed", effect } };
  return {
    ...form,
    status: editing(
      null,
      effect === "no_connection" ? "no_connection" : "server_error",
    ),
  };
}

export function agentFormReducer(
  form: AgentAddForm,
  event: AgentAddEvent,
): AgentAddForm {
  const { values, status } = form;
  switch (event.type) {
    case "kind_picked":
      return withValues(form, { ...values, kind: event.kind });
    case "named":
      return withValues(form, { ...values, name: event.value });
    case "acts_for_picked":
      return withValues(form, { ...values, actsFor: event.personId });
    case "submitted": {
      if (status.kind !== "editing") return form;
      const problem = agentAddProblem(agentRequest(values), form.signInSites);
      if (problem) return { ...form, status: editing(problem) };
      if (!event.online)
        return { ...form, status: editing(null, "no_connection") };
      return { ...form, status: { kind: "adding" } };
    }
    case "answered":
      if (status.kind !== "adding") return form;
      return event.result.ok
        ? { ...form, status: { kind: "added", answer: event.result.value } }
        : failed(form, event.result.error);
    default:
      return roleChange(form, event);
  }
}

/* The agent page. */

export type AgentAction = "roles" | "issue" | "revoke" | AgentSwitch["kind"];

export type AgentPage =
  | { kind: "loading" }
  | { kind: "failed" }
  | {
      kind: "ready";
      agent: AgentDetail;
      editing: RoleEdit | null;
      busy: AgentAction | null;
      /** The key the revoke dialog asks about. */
      revoking: string | null;
      /** The switch being saved, shown in its new position until Hum answers. */
      saving: AgentSwitch | null;
    };

export type AgentPageEvent =
  | { type: "loaded"; result: AgentResult<AgentDetail> }
  | { type: "edit_opened"; edit: RoleEdit }
  | { type: "edit_changed"; edit: RoleEdit }
  | { type: "edit_closed" }
  | { type: "revoke_opened"; keyId: string }
  | { type: "revoke_closed" }
  | { type: "started"; action: AgentAction }
  | { type: "switch_started"; change: AgentSwitch }
  | { type: "answered"; agent: AgentDetail | null }
  | { type: "refused" };

export function openAgentPage(agent: AgentDetail | null): AgentPage {
  return agent
    ? {
        kind: "ready",
        agent,
        editing: null,
        busy: null,
        revoking: null,
        saving: null,
      }
    : { kind: "loading" };
}

/** Whether the signed-in person may issue and revoke this agent's keys now. */
export function mayUseKeys(agent: AgentDetail, online: boolean): boolean {
  return online && agent.may_act;
}

export function agentPageReducer(
  page: AgentPage,
  event: AgentPageEvent,
): AgentPage {
  if (event.type === "loaded") {
    if (!event.result.ok)
      return page.kind === "ready" ? page : { kind: "failed" };
    return page.kind === "ready"
      ? { ...page, agent: event.result.value }
      : openAgentPage(event.result.value);
  }
  if (page.kind !== "ready") return page;
  switch (event.type) {
    case "edit_opened":
      return page.editing || page.busy
        ? page
        : { ...page, editing: event.edit };
    case "edit_changed":
      return page.editing ? { ...page, editing: event.edit } : page;
    case "edit_closed":
      return { ...page, editing: null };
    case "revoke_opened":
      return page.busy || !page.agent.keys.some((k) => k.id === event.keyId)
        ? page
        : { ...page, revoking: event.keyId };
    case "revoke_closed":
      return page.busy === "revoke" ? page : { ...page, revoking: null };
    case "started":
      return page.busy ? page : { ...page, busy: event.action };
    case "switch_started":
      return page.busy
        ? page
        : { ...page, busy: event.change.kind, saving: event.change };
    case "answered":
      return event.agent
        ? {
            ...page,
            agent: event.agent,
            editing: null,
            busy: null,
            revoking: null,
            saving: null,
          }
        : { ...page, busy: null, revoking: null, saving: null };
    case "refused":
      return { ...page, busy: null, revoking: null, saving: null };
  }
}
