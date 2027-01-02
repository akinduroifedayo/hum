import {
  type AgentActivityItem,
  type AgentDetail,
  type AgentGrant,
  type AgentGrantList,
  type AgentRow,
  agentActivityLine,
  agentActivityOutcome,
  agentGrantCopy,
  agentGrantList,
  agentGrantOnLine,
  agentGrantReason,
  agentLastChangeLine,
  agentNotYetSummary,
  effectiveAgentGrantCount,
  type GrantAction,
  isAgentGrantCode,
  keysOffFor,
  type SiteRequest,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
  writtenUnderGrantLine,
} from "@hum/session";
import { proposalsCopy } from "./agent-proposals-copy.ts";
import { provenanceLine, whenText } from "./agent-proposals-model.ts";
import type { AgentFailure } from "./agents-api.ts";
import { agentsCopy } from "./agents-copy.ts";
import { whenShort } from "./agents-model.ts";
import { shortDay } from "./people-model.ts";

/**
 * Direct-write grants and read-only on the agent page (DESIGN.md #554,
 * *Agent detail*; #573). Only the server decides who may switch what: these
 * read what it sent.
 */

/** A switch whose save is running, shown in its new position until Hum answers. */
export type AgentSwitch =
  | { kind: "grant"; site_id: string; action: GrantAction; on: boolean }
  | { kind: "read_only"; on: boolean };

/** One site the reader may grant at: the agent holds a role there and the reader is its Admin. */
export interface GrantSite {
  site_id: string;
  code: string;
  name: string;
  grants: AgentGrant[];
  reviewedActions: readonly GrantAction[];
  list: AgentGrantList;
}

export function grantSites(agent: AgentDetail): GrantSite[] {
  return (agent.grants ?? []).map((g) => {
    const site = agent.sites.find((s) => s.id === g.site_id);
    return {
      site_id: g.site_id,
      code: g.code,
      name: site?.name ?? g.code,
      grants: g.grants,
      reviewedActions: g.reviewed_actions ?? [],
      list: agentGrantList({
        company: agent.company_role,
        site: site?.roles ?? [],
      }),
    };
  });
}

/** The site the segmented control shows: the picked one while it is still there. */
export function pickedGrantSite(
  sites: readonly GrantSite[],
  picked: string | null,
): GrantSite | null {
  return sites.find((s) => s.site_id === picked) ?? sites[0] ?? null;
}

/** Whether the agent holds any role, so `noSite` means the reader is no Admin of them. */
export function holdsAnyRole(
  agent: Pick<AgentDetail, "company_role" | "sites">,
): boolean {
  return (
    agent.company_role !== null || agent.sites.some((s) => s.roles.length > 0)
  );
}

/** The read-only position on screen: a running save's, else the saved one. */
export function readOnlyOn(
  agent: Pick<AgentDetail, "read_only">,
  saving: AgentSwitch | null,
): boolean {
  return saving?.kind === "read_only" ? saving.on : Boolean(agent.read_only);
}

export function grantKeysOff(
  agent: Pick<AgentDetail, "keys" | "acts_for">,
): boolean {
  return agent.keys.length === 0 || keysOffFor(agent) !== null;
}

export interface GrantRow {
  action: GrantAction;
  label: string;
  on: boolean;
  line: string;
  /** This row's save is running. */
  saving: boolean;
}

/**
 * The switch rows at one site. While read-only is on, each keeps its saved
 * position with the sub-line `Paused`.
 */
export function grantRows(
  site: GrantSite,
  agent: Pick<AgentDetail, "read_only" | "name" | "keys" | "acts_for">,
  saving: AgentSwitch | null,
  now: Date,
  timeZone: string,
): GrantRow[] {
  const paused = readOnlyOn(agent, saving);
  const keysOff = grantKeysOff(agent);
  return site.list.grants.map(({ action, label }) => {
    const given = site.grants.find((g) => g.action === action);
    const mine =
      saving?.kind === "grant" &&
      saving.site_id === site.site_id &&
      saving.action === action;
    const on = mine ? saving.on : given !== undefined;
    const line = paused
      ? agentGrantCopy.paused
      : keysOff
        ? on
          ? agentGrantCopy.savedWithKeysOff
          : agentGrantCopy.noGrantConfigured
        : !on
          ? agentGrantCopy.proposalsOnly
          : site.reviewedActions.includes(action)
            ? agentGrantCopy.grantNeedsReview
            : agentGrantOnLine(
                action,
                given ?? { given_by_name: null, given_by_you: true },
                shortDay(
                  given?.given_at ?? now.toISOString(),
                  now,
                  "en-GB",
                  timeZone,
                ),
                agent.name,
                site.list.moveRole,
              );
    return { action, label, on, line, saving: mine };
  });
}

/** `<N> more a Planner can do · not yet for agents`, or null when there are none. */
export function notYetSummary(
  site: GrantSite,
  kind?: AgentDetail["kind"],
): string | null {
  return site.list.not_yet.length > 0
    ? agentNotYetSummary(site.list, kind)
    : null;
}

/**
 * The locked rows, the same whatever the agent's role. Commenting has one
 * exception, named only while its grant shows above (#1473).
 */
export function neverRows(
  agent: AgentDetail,
): (AgentGrantList["never"][number] & { line: string })[] {
  const mayComment = grantSites(agent).some((site) =>
    site.list.grants.some((g) => g.action === "commentOnWorkOrders"),
  );
  return agentGrantList({ company: null, site: [] }).never.map((row) => ({
    ...row,
    line:
      row.action === "commentOnRecords" && mayComment
        ? agentGrantCopy.neverLineExceptWorkOrders
        : agentGrantCopy.neverLine,
  }));
}

/** The roles row's count, only at a site whose grants the reader sees. */
export function siteGrantCount(
  agent: Pick<AgentDetail, "grants" | "read_only">,
  siteId: string,
): string | null {
  const site = agent.grants?.find((g) => g.site_id === siteId);
  if (!site) return null;
  if (agent.read_only) return agentGrantCopy.readOnly;
  const effective = site.grants.filter(
    ({ action }) => !site.reviewed_actions?.includes(action),
  ).length;
  return effectiveAgentGrantCount(site.grants.length, effective);
}

/** Why Hum refused a grant, in the reader's words; null for any other failure. */
export function grantRefusal(failure: AgentFailure): string | null {
  return isAgentGrantCode(failure.error)
    ? agentGrantReason(failure.error)
    : null;
}

/** A People row's one trailing pill or count (DESIGN: show one pill). */
export type AgentRowMeta =
  | { kind: "pill"; icon: "lock" | "person" | "hold"; text: string }
  | { kind: "text"; text: string }
  | null;

export function agentRowMeta(
  row: Pick<
    AgentRow,
    "key_endings" | "read_only" | "grant_count" | "effective_grant_count"
  > &
    Partial<Pick<AgentRow, "acts_for">>,
  keyRevoked: string,
): AgentRowMeta {
  if (row.key_endings.length === 0)
    return { kind: "pill", icon: "lock", text: keyRevoked };
  if (keysOffFor(row))
    return {
      kind: "pill",
      icon: "person",
      text: agentsCopy.keyOff(row.key_endings.length),
    };
  if (row.read_only)
    return { kind: "pill", icon: "hold", text: agentGrantCopy.readOnly };
  if (row.grant_count == null) return null;
  return {
    kind: "text",
    text: effectiveAgentGrantCount(row.grant_count, row.effective_grant_count),
  };
}

export interface RecentRow {
  id: string;
  line: string;
  outcome: string | null;
}

export interface LastActivity {
  /** `Proposed a change to WO-1042 · 08:12`; null when there is none yet. */
  lastChange: string | null;
  recent: RecentRow[];
}

export function lastActivity(
  agent: Pick<AgentDetail, "activity">,
  now: Date,
  timeZone: string,
): LastActivity {
  const when = (item: AgentActivityItem) => whenShort(item.at, now, timeZone);
  const last = agent.activity?.last_change ?? null;
  return {
    lastChange: last ? agentLastChangeLine(last, when(last)) : null,
    recent: (agent.activity?.recent ?? []).map((item) => ({
      id: item.id,
      line: agentActivityLine(item, when(item)),
      outcome: agentActivityOutcome(item),
    })),
  };
}

/** A field's provenance line, with the time apart so it can be set in mono. */
export interface FieldMark {
  text: string;
  time: string | null;
}

/**
 * The line under a decided request's state when an outside agent decided it
 * (#575): confirmed from its proposal, or written under a grant.
 */
export function requestMarkOf(
  request: Pick<SiteRequest, "state" | "decided_at" | "agent_decision">,
  now: Date,
  timeZone: string,
): FieldMark | null {
  const by = request.agent_decision;
  if (!by || request.state === "sent") return null;
  if (by.confirmed_by_name)
    return {
      text: proposalsCopy.confirmedBy(by.agent_name, by.confirmed_by_name),
      time: null,
    };
  if (!request.decided_at) return null;
  return fieldMarkOf(
    undefined,
    [
      {
        field: "state",
        agent_id: by.agent_id,
        agent_name: by.agent_name,
        at: request.decided_at,
      },
    ],
    ["state"],
    now,
    timeZone,
  );
}

/**
 * The line under a work order field an agent set: confirmed from a proposal,
 * or `Written by Plant Copilot under grant · 09:12`. The first among fields
 * shown together, so a pair reads once.
 */
export function fieldMarkOf(
  proposed: readonly WorkOrderAgentField[] | undefined,
  granted: readonly WorkOrderGrantField[] | undefined,
  among: readonly string[],
  now: Date,
  timeZone: string,
): FieldMark | null {
  for (const field of among) {
    const line = provenanceLine(proposed, field);
    if (line) return { text: line, time: null };
    const mark = granted?.find((g) => g.field === field);
    if (mark) {
      const time = whenText(mark.at, now, timeZone);
      const text = writtenUnderGrantLine(mark.agent_name, time);
      return text.endsWith(time)
        ? { text: text.slice(0, -time.length), time }
        : { text, time: null };
    }
  }
  return null;
}
