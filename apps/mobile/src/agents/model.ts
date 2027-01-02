import {
  type AgentActivityItem,
  type AgentAdmins,
  type AgentDetail,
  type AgentKey,
  type AgentRow,
  agentActivityLine,
  agentActivityOutcome,
  agentGrantCopy,
  agentLastChangeLine,
  dayText,
  effectiveAgentGrantCount,
  firstNameOf,
  keyOffNote,
  keysOffFor,
  type PersonRef,
  type Role,
  roleName,
  siteClock,
  siteToday,
} from "@hum/session";
import type { Outcome } from "../people/model.ts";
import type { AgentsAnswer } from "./api.ts";
import { agentRow, agentScreen, onlyAdmin } from "./copy.ts";

export { revokeConfirm } from "@hum/session";

export type Kind = "people" | "agents";

/** The source glyph an agent or integration goes by. */
export const programIcon = (kind: AgentRow["kind"]) =>
  kind === "integration" ? "source-integration" : "source-agent";

/** What an agents answer means for a screen, as for people. */
export function agentOutcome<T>(answer: AgentsAnswer<T>): Outcome<T> {
  if (answer.kind !== "refused") return answer;
  const { error } = answer.error;
  switch (error) {
    case "not_allowed":
      return { kind: "refused" };
    case "not_found":
    case "not_ended":
    case "access_ended":
    case "roles_changed":
      return { kind: "stale" };
    case "last_admin":
      return { kind: "last_admin" };
    case "signed_out":
    case "session_ended":
      return { kind: "lost", error };
    default:
      return { kind: "failed" };
  }
}

/** `Service account · acts for nobody`, or `Acts for Lena Okafor · own key`. */
export function agentSubLine(agent: { acts_for: PersonRef | null }): string {
  return agent.acts_for
    ? agentRow.actsFor(agent.acts_for.name)
    : agentRow.serviceAccount;
}

/** The People row's sub-line: `Acts for Lena Okafor · access ended 13 Dec` while its keys are off (#1008). */
export function agentRowSubLine(
  agent: Pick<AgentRow, "acts_for">,
  timeZone: string,
): string {
  const off = keysOffFor(agent);
  return off
    ? agentRow.actsForEnded(off.name, dayText(new Date(off.ended_at), timeZone))
    : agentSubLine(agent);
}

/** `…7Q2m`: the only part of a key Hum shows again. */
export const keyEnding = (lastFour: string) => agentRow.keyEnding(lastFour);

/**
 * A row's trailing key: the newest active key's ending, or `—` with the
 * `Key revoked` pill once none is left. Every agent is added with a key,
 * so no active key means its keys were revoked.
 */
export function rowKey(row: Pick<AgentRow, "key_endings">): {
  ending: string;
  revoked: boolean;
} {
  const newest = row.key_endings.at(-1);
  return newest
    ? { ending: keyEnding(newest), revoked: false }
    : { ending: agentRow.noKey, revoked: true };
}

/**
 * A row's trailing meta before the key ending (DESIGN *People rows for
 * agents*): one pill, `Key revoked` before `Key off` (#1008) before
 * `Read-only`, else the grant count when the reader is Admin at the listed
 * site.
 */
export function rowMeta(
  row: Pick<
    AgentRow,
    "key_endings" | "read_only" | "grant_count" | "effective_grant_count"
  > &
    Partial<Pick<AgentRow, "acts_for">>,
):
  | { kind: "pill"; icon: "lock" | "people" | "hold"; label: string }
  | { kind: "text"; label: string }
  | null {
  if (rowKey(row).revoked)
    return { kind: "pill", icon: "lock", label: agentRow.keyRevoked };
  if (keysOffFor(row))
    return {
      kind: "pill",
      icon: "people",
      label: agentRow.keyOff(row.key_endings.length),
    };
  if (row.read_only)
    return { kind: "pill", icon: "hold", label: agentGrantCopy.readOnly };
  return row.grant_count == null
    ? null
    : {
        kind: "text",
        label: effectiveAgentGrantCount(
          row.grant_count,
          row.effective_grant_count,
        ),
      };
}

/** Its roles at the listed site: `Planner · Storekeeper`, `Planner · Viewer · Every site`. */
export function agentRowRoles(
  row: Pick<AgentRow, "company_role" | "roles">,
): string {
  const { company_role: company, roles } = row;
  const here = roles.filter((role) => role !== company).map(roleName);
  return [
    ...here,
    ...(company ? [agentRow.everySite(roleName(company))] : []),
  ].join(" · ");
}

export function filterAgents(
  rows: readonly AgentRow[],
  query: string,
): AgentRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter(
    (r) =>
      r.name.toLowerCase().includes(q) ||
      (r.acts_for?.name.toLowerCase().includes(q) ?? false),
  );
}

/** Listed agents open online; offline the phone needs a saved detail. */
export function mayOpenAgent(
  agentId: string,
  live: boolean,
  saved: ReadonlyMap<string, AgentDetail>,
): boolean {
  return live || saved.has(agentId);
}

/** The detail's roles, company-level role first, then each site's. */
export function agentRoles(
  detail: Pick<AgentDetail, "company_role" | "sites">,
): {
  company: Role | null;
  sites: AgentDetail["sites"];
} {
  return {
    company: detail.company_role,
    sites: detail.sites.filter((site) => site.roles.length > 0),
  };
}

/** `09:12` on the day it happened at the site, else `2 Dec`. */
export function whenText(at: string, timeZone: string, now: Date): string {
  const date = new Date(at);
  return siteToday(date, timeZone) === siteToday(now, timeZone)
    ? siteClock(date, timeZone)
    : dayText(date, timeZone);
}

/**
 * One active key: `Key ending in` + the mono four, then
 * `Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 09:12`.
 * While its keys are off (#1008), `off` is `Off until Lena’s access is
 * restored`, its own line under the ending, and the meta no longer says the
 * key works.
 */
export function keyLine(
  key: AgentKey,
  timeZone: string,
  now: Date,
  agent?: Pick<AgentDetail, "acts_for">,
): { lead: string; lastFour: string; off: string | null; meta: string } {
  const day = dayText(new Date(key.issued_at), timeZone);
  const off = agent ? keysOffFor(agent) : null;
  return {
    lead: agentScreen.keyEndingIn,
    lastFour: key.last_four,
    off: off ? agentScreen.offUntil(firstNameOf(off.name)) : null,
    meta: [
      key.issued_by_name
        ? agentScreen.issuedBy(day, key.issued_by_name)
        : agentScreen.issued(day),
      agentScreen.noExpiry,
      ...(off ? [] : [agentScreen.worksFor]),
      key.last_used_at
        ? agentScreen.lastUsed(whenText(key.last_used_at, timeZone, now))
        : agentScreen.notUsedYet,
    ].join(" · "),
  };
}

/** The Key off note under the header (#1008), with the day at the site; null when it doesn't apply. */
export function agentKeyOffNote(
  detail: AgentDetail,
  timeZone: string,
): { title: string; body: string } | null {
  return keyOffNote(detail, (iso) => dayText(new Date(iso), timeZone));
}

/** Last activity's `Key last used`, one per active key: `…7Q2m` and `09:12`. */
export function keyLastUsed(
  key: AgentKey,
  timeZone: string,
  now: Date,
): { ending: string; used: string } {
  return {
    ending: keyEnding(key.last_four),
    used: key.last_used_at
      ? whenText(key.last_used_at, timeZone, now)
      : agentScreen.notUsedYet,
  };
}

/** `Key revoked · Priya Natarajan · 09:52 · its calls are refused.` */
export function revokedLine(
  revoked: NonNullable<AgentDetail["revoked"]>,
  timeZone: string,
  now: Date,
): string {
  const time = whenText(revoked.at, timeZone, now);
  return revoked.by_name
    ? agentScreen.revokedBy(revoked.by_name, time)
    : agentScreen.revoked(time);
}

/** The phone's Hermes has no Intl.ListFormat (#501), so the catalog joins. */
export function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  if (items.length === 2) return onlyAdmin.listTwo(items[0] ?? "", last);
  return onlyAdmin.listMany(items.slice(0, -1).join(", "), last);
}

/**
 * The line in place of the key controls for an Admin who may not act on
 * the agent (DESIGN *Which Admin may act*): `Only an Admin at D02 and FW1
 * can change Plant Copilot’s key. You’re Admin at D02.` A site the reader
 * can't see is counted, never named. Null when they may act.
 */
export function onlyAdminLine(
  detail: Pick<AgentDetail, "name" | "may_act" | "read_only"> & {
    admins: AgentAdmins;
  },
): string | null {
  if (detail.may_act) return null;
  const { sites, hidden_sites, company, yours } = detail.admins;
  const where = [
    ...sites.map((s) => s.code),
    ...(hidden_sites === 1
      ? [onlyAdmin.hiddenOne]
      : hidden_sites > 1
        ? [onlyAdmin.hiddenMany(hidden_sites)]
        : []),
  ];
  // An older server sends no read-only, so the line names the key alone.
  const withReadOnly = detail.read_only !== undefined;
  // A company-level Admin is Admin at every site, so that alone is enough.
  if (company || where.length === 0)
    return withReadOnly
      ? onlyAdmin.companyReadOnly(detail.name)
      : onlyAdmin.company(detail.name);
  const line = withReadOnly
    ? onlyAdmin.sitesReadOnly(andList(where), detail.name)
    : onlyAdmin.sites(andList(where), detail.name);
  return yours.length > 0
    ? `${line} ${onlyAdmin.yours(andList(yours.map((s) => s.code)))}`
    : line;
}

/** Revoke is offered online to an Admin who may act, for an active key. */
export function mayRevoke(
  detail: Pick<AgentDetail, "may_act" | "keys">,
  keyId: string,
  live: boolean,
): boolean {
  return live && detail.may_act && detail.keys.some((k) => k.id === keyId);
}

/**
 * The `Read-only` row: a switch for an Admin who may act, else the saved
 * position as text. Null when the server sends no read-only.
 */
export function readOnlyRow(
  detail: Pick<AgentDetail, "may_act" | "read_only">,
  live: boolean,
): { on: boolean; control: "switch" | "text"; disabled: boolean } | null {
  if (detail.read_only === undefined) return null;
  return {
    on: detail.read_only !== null,
    control: detail.may_act ? "switch" : "text",
    // Settings never queue: offline the switch is shown, not used.
    disabled: !live,
  };
}

/**
 * Last activity, the detail's last group (#553): `Last change`, `Key last
 * used` per active key, then `Recent` with each decided proposal's outcome.
 * An older server sends no activity, so only the keys show.
 */
export function lastActivity(
  detail: Pick<AgentDetail, "keys" | "activity">,
  timeZone: string,
  now: Date,
): {
  /** No title when there is none: `Last change: none yet` says it. */
  lastChange: { title: string | null; line: string } | null;
  keys: { ending: string; used: string }[];
  recent: { id: string; line: string; outcome: string | null }[];
} | null {
  const activity = detail.activity;
  if (!activity && detail.keys.length === 0) return null;
  const when = (item: AgentActivityItem) => whenText(item.at, timeZone, now);
  const last = activity?.last_change ?? null;
  return {
    lastChange: !activity
      ? null
      : last
        ? {
            title: agentGrantCopy.lastChange,
            line: agentLastChangeLine(last, when(last)),
          }
        : { title: null, line: agentLastChangeLine(null, "") },
    keys: detail.keys.map((key) => keyLastUsed(key, timeZone, now)),
    recent: (activity?.recent ?? []).map((item) => ({
      id: `${item.kind}:${item.id}`,
      line: agentActivityLine(item, when(item)),
      outcome: agentActivityOutcome(item),
    })),
  };
}

/**
 * `Open in audit trail` sits under `Recent` and opens the trail filtered to
 * this agent: online, when the reader has the trail, and there is something
 * to see.
 */
export function mayOpenAgentTrail(
  detail: Pick<AgentDetail, "activity">,
  live: boolean,
  hasTrail: boolean,
): boolean {
  return live && hasTrail && (detail.activity?.recent.length ?? 0) > 0;
}
