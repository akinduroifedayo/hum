import {
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalEarlier,
  type AgentProposalField,
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalState,
  type AgentProposalView,
  closedLine,
  dayLabel,
  decidedLine,
  estimateProblem,
  estimateValue,
  hoursText,
  mayConfirm,
  type Priority,
  type ProposalFieldValue,
  type ProposalValue,
  priorityChangedLine,
  sameProposalValue,
  siteClock,
  siteDayTime,
  siteToday,
  UNDO_MS,
  type Urgency,
  type WorkOrderAgentField,
  waitsForLine,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { ProposalFailure } from "./agent-proposals-api.ts";
import { proposalsCopy as copy } from "./agent-proposals-copy.ts";
import { conflictsCopy } from "./conflicts-copy.ts";
import type { Hold } from "./conflicts-model.ts";
import type { UndoTimer } from "./review-undo.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

export {
  isMonoProposalField as isMonoField,
  withDecided,
} from "@hum/session";

/** A field as the record shows it, in the record's own words. */
export function valueText(
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  const v = value?.value ?? null;
  const names = value?.names ?? [];
  if (v === null || (Array.isArray(v) && v.length === 0))
    return emptyText(field);
  if (names.length > 0) return names.join(", ");
  if (value?.parts)
    return value.parts.length > 0
      ? value.parts
          .map((p) => [p.label, p.value, p.unit].filter(Boolean).join(" "))
          .join(", ")
      : emptyText(field);
  switch (field) {
    case "work_type":
      return workTypes.includes(v as (typeof workTypes)[number])
        ? workTypeLabels[v as (typeof workTypes)[number]]
        : String(v);
    case "estimated_hours":
      return typeof v === "number" ? hoursText(v) : String(v);
    case "scheduled_day":
      return typeof v === "string" ? dayLabel(v) : String(v);
    case "priority":
      return words.priority(v as Priority);
    default:
      return Array.isArray(v) ? v.join(", ") : String(v);
  }
}

function emptyText(field: AgentProposalField): string {
  switch (field) {
    case "estimated_hours":
    case "scheduled_start_time":
      return words.notSet;
    case "scheduled_day":
      return words.notScheduled;
    case "lead_id":
      return words.noLead;
    case "assignee_ids":
      return words.nobodyElse;
    case "crew_id":
      return words.noCrew;
    default:
      return words.none;
  }
}

/**
 * What stands where Confirm, Edit and Reject go. A decision inside its
 * Undo already shows as decided, to the decider and to every other reader.
 */
export type BlockMode =
  | { kind: "closed"; line: string }
  | { kind: "decided"; line: string }
  | { kind: "waits"; line: string }
  | { kind: "offline" }
  | { kind: "decide" };

export function decidedDirection(
  view: Pick<AgentProposalView, "state" | "reject_reason">,
): AgentProposalState {
  if (view.state !== "waiting") return view.state;
  return view.reject_reason !== null ? "rejected" : "confirmed";
}

export function blockMode(
  view: AgentProposalView,
  online: boolean,
  timeZone: string,
): BlockMode {
  if (view.state === "closed")
    return {
      kind: "closed",
      line: closedLine(view.record?.code ?? "", view.closed_as ?? "closed"),
    };
  if (view.decided)
    return {
      kind: "decided",
      line: decidedLine(
        decidedDirection(view),
        view.decided,
        siteClock(view.decided.at, timeZone),
      ),
    };
  if (view.state !== "waiting")
    return {
      kind: "decided",
      line: decidedLine(
        view.state,
        { by_name: null, at: view.created_at },
        siteClock(view.created_at, timeZone),
      ),
    };
  if (!view.may_decide)
    return { kind: "waits", line: waitsForLine(view.needs, view.waits_for) };
  if (!online) return { kind: "offline" };
  return { kind: "decide" };
}

/** Which table the block draws: two, three or four columns. */
export function tableKind(
  view: Pick<AgentProposalView, "kind" | "rows">,
): "create" | "stale" | "plain" {
  if (view.kind === "create") return "create";
  return view.rows.some((r) => r.changed_since) ? "stale" : "plain";
}

/** The row whose change the amber note names: the latest one. */
export function latestStaleRow(
  view: Pick<AgentProposalView, "rows">,
): AgentProposalRow | null {
  let latest: AgentProposalRow | null = null;
  for (const r of view.rows) {
    if (!r.changed_since) continue;
    if (!latest?.changed_since || r.changed_since.at > latest.changed_since.at)
      latest = r;
  }
  return latest;
}

/** A field's control while editing: what is typed, before it is a value. */
export type Typed = string | string[];

export type Drafts = Partial<Record<AgentProposalField, Typed>>;

export function typedOf(
  field: AgentProposalField,
  value: ProposalFieldValue,
): Typed {
  if (field === "assignee_ids") return Array.isArray(value) ? value : [];
  if (value === null) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

export function draftsOf(view: Pick<AgentProposalView, "rows">): Drafts {
  return Object.fromEntries(
    view.rows.map((r) => [r.field, typedOf(r.field, r.proposed.value)]),
  );
}

const NULLABLE: readonly AgentProposalField[] = [
  "sub_type_id",
  "description",
  "scheduled_day",
  "scheduled_shift_id",
  "scheduled_start_time",
  "lead_id",
  "crew_id",
];

export function typedValue(
  field: AgentProposalField,
  typed: Typed,
): ProposalFieldValue {
  if (Array.isArray(typed)) return typed;
  if (field === "estimated_hours") return estimateValue(typed);
  if (field === "priority") return Number(typed);
  if (field === "description") return typed.trim() === "" ? null : typed;
  if (NULLABLE.includes(field) && typed === "") return null;
  return typed;
}

/** What blocks `Save and confirm` for one control. */
export function typedProblem(field: AgentProposalField, typed: Typed): boolean {
  if (Array.isArray(typed)) return false;
  if (field === "title") return typed.trim() === "";
  if (field === "estimated_hours") return estimateProblem(typed) !== null;
  return false;
}

/** The fields a person changed while editing; one left as proposed stays the agent's. */
export function editsOf(
  view: Pick<AgentProposalView, "rows">,
  drafts: Drafts,
): Partial<Record<AgentProposalField, ProposalFieldValue>> {
  const edits: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const r of view.rows) {
    const typed = drafts[r.field];
    if (typed === undefined) continue;
    const value = typedValue(r.field, typed);
    if (!sameProposalValue(value, r.proposed.value)) edits[r.field] = value;
  }
  return edits;
}

export interface ProposalPick {
  choices: Partial<Record<AgentProposalField, "now" | "proposed">>;
  drafts: Drafts | null;
  urgency: Urgency | null;
}

/** Confirm (and the C key) is on only when the decision may be sent now. */
export function confirmEnabled(
  view: AgentProposalView,
  online: boolean,
  pick: ProposalPick,
): boolean {
  if (!online) return false;
  if (pick.drafts) {
    for (const r of view.rows) {
      const typed = pick.drafts[r.field];
      if (typed !== undefined && typedProblem(r.field, typed)) return false;
    }
  }
  const edits = pick.drafts ? editsOf(view, pick.drafts) : {};
  return mayConfirm(view, {
    choices: pick.choices,
    edits,
    ...(pick.urgency ? { urgency: pick.urgency } : {}),
  });
}

/** The priority the site's table gives for the urgency picked; null before a pick. */
export function priorityFor(
  view: Pick<AgentProposalView, "urgency">,
  urgency: Urgency | null,
): Priority | null {
  if (!urgency) return null;
  return (
    view.urgency?.options.find((o) => o.urgency === urgency)?.priority ?? null
  );
}

export function confirmBody(
  view: AgentProposalView,
  pick: ProposalPick,
): AgentProposalConfirm {
  const edits = pick.drafts ? editsOf(view, pick.drafts) : {};
  const choices = Object.fromEntries(
    Object.entries(pick.choices).filter(
      ([f]) => edits[f as AgentProposalField] === undefined,
    ),
  );
  const priority = priorityFor(view, pick.urgency);
  return {
    seen: view.seen,
    ...(Object.keys(edits).length > 0 ? { edits } : {}),
    ...(Object.keys(choices).length > 0 ? { choices } : {}),
    ...(view.kind === "create" && pick.urgency
      ? { urgency: pick.urgency }
      : {}),
    ...(view.kind === "create" && priority !== null ? { priority } : {}),
  };
}

/** The `Changed` mark on a create's priority after a rescore. */
export function priorityChange(
  was: AgentProposalView,
  now: AgentProposalView,
  urgency: Urgency | null,
  timeZone: string,
): string | null {
  const from = priorityFor(was, urgency);
  const to = priorityFor(now, urgency);
  if (from === null || to === null || from === to) return null;
  const rescored = now.urgency?.rescored ?? null;
  return priorityChangedLine(
    from,
    to,
    rescored,
    rescored ? siteClock(rescored.at, timeZone) : "",
  );
}

/** What the screen does with a refused decision (DESIGN.md #554, Foundation rule 10). */
export type Refusal =
  | { kind: "replace"; view: AgentProposalView; toast: string | null }
  | {
      kind: "decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
    }
  | { kind: "reload"; toast: string | null }
  | { kind: "toast"; text: string };

export function refusalOf(failure: ProposalFailure): Refusal {
  switch (failure.error) {
    case "proposal_changed":
    case "priority_changed":
      return { kind: "replace", view: failure.proposal, toast: null };
    case "work_order_locked":
      // The work order's own refusal shares the name but carries no proposal.
      if (!("proposal" in failure)) return { kind: "reload", toast: null };
      return {
        kind: "replace",
        view: failure.proposal,
        toast: failure.proposal.record
          ? closedLine(
              failure.proposal.record.code,
              failure.proposal.closed_as ?? "closed",
            )
          : null,
      };
    case "already_decided":
      return {
        kind: "decided",
        state: failure.state,
        decided: failure.decided,
      };
    case "role_refused":
    case "not_found":
      return { kind: "reload", toast: null };
    case "undo_too_late":
    case "undo_unavailable":
      return { kind: "reload", toast: conflictsCopy.tooLateToUndo };
    case "person_only":
      return { kind: "toast", text: failure.reason };
    case "work_order_shift_off":
    case "work_order_schedule_incomplete":
    case "work_order_person_invalid":
    case "work_order_crew_invalid":
    case "work_order_shift_invalid":
    case "work_order_lead_twice":
      return { kind: "toast", text: words.refused[failure.error] };
    default:
      return { kind: "toast", text: conflictsCopy.failed };
  }
}

/** The toast for a decision just taken. */
export function decisionToast(
  view: AgentProposalView,
  decision: { kind: "confirm"; pick: ProposalPick } | { kind: "reject" },
  made: { code: string } | undefined,
): string {
  if (decision.kind === "reject") return copy.rejectedToast(view.agent.name);
  if (view.kind === "create" && made)
    return copy.createdToast(made.code, view.agent.name);
  const { choices, drafts } = decision.pick;
  const changes = view.rows.filter(
    (r) => choices[r.field] !== "now" || drafts?.[r.field] !== undefined,
  );
  return copy.confirmedToast(changes.length, view.record?.code ?? "");
}

/** An Undo this browser shows for a decision it just took. */
export interface ProposalUndo extends UndoTimer {
  id: string;
  text: string;
}

export function startUndo(id: string, text: string, now: number): ProposalUndo {
  return {
    id,
    text,
    left: UNDO_MS,
    startedAt: now,
    holds: { hover: false, focus: false } satisfies Record<Hold, boolean>,
  };
}

/**
 * Hum's own Undo runs one second longer for the trip, and makes the
 * decision final on the next read after that, so the record is read then.
 */
export const SETTLE_MS = 1_500;

/** One agent filter chip: `All agents 4`, then each agent with a waiting proposal. */
export interface AgentChip {
  id: string | null;
  name: string;
  count: number;
}

export function agentChips(
  rows: readonly AgentProposalQueueRow[],
): AgentChip[] {
  const byAgent = new Map<string, AgentChip>();
  for (const r of rows) {
    const chip = byAgent.get(r.agent.id);
    if (chip) chip.count += 1;
    else
      byAgent.set(r.agent.id, { id: r.agent.id, name: r.agent.name, count: 1 });
  }
  return [
    { id: null, name: copy.allAgents, count: rows.length },
    ...byAgent.values(),
  ];
}

/** The tray's rows: oldest first, without those decided here, for one agent or all. */
export function trayRows(
  rows: readonly AgentProposalQueueRow[],
  agentId: string | null,
  decided: ReadonlySet<string>,
): AgentProposalQueueRow[] {
  return rows
    .filter((r) => !decided.has(r.id))
    .filter((r) => agentId === null || r.agent.id === agentId)
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
}

/**
 * The queue just read, with the open proposal kept when someone else decided
 * it: the block says who, and the person moves on when they're ready.
 */
export function keepOpen(
  before: readonly AgentProposalQueueRow[],
  read: readonly AgentProposalQueueRow[],
  openId: string | null,
): AgentProposalQueueRow[] {
  const open = before.find((r) => r.id === openId);
  return open && !read.some((r) => r.id === open.id)
    ? [...read, open]
    : [...read];
}

/**
 * My decisions the list still hides. One stays listed for me until its Undo
 * closes; one listed after that went back to waiting, so it shows again.
 */
export function stillHidden(
  hidden: ReadonlySet<string>,
  listed: readonly Pick<AgentProposalQueueRow, "id">[],
  undoClosed: ReadonlySet<string>,
): ReadonlySet<string> {
  const ids = new Set(listed.map((r) => r.id));
  return new Set(
    [...hidden].filter((id) => ids.has(id) && !undoClosed.has(id)),
  );
}

/** A tray row's title: the record's, or `New work order · <place>` for a create. */
export function rowTitle(row: AgentProposalQueueRow): string {
  if (row.record) return row.record.title;
  return row.place_name
    ? copy.newWorkOrderAt(row.place_name)
    : copy.newWorkOrder;
}

/** After a decision, the row that takes the selection: the next, else the one before. */
export function nextAfter(
  rows: readonly AgentProposalQueueRow[],
  id: string,
): string | null {
  const i = rows.findIndex((r) => r.id === id);
  if (i === -1) return rows[0]?.id ?? null;
  return rows[i + 1]?.id ?? rows[i - 1]?.id ?? null;
}

export type ProposalKey = "next" | "previous" | "confirm" | "edit";

/** J / K, C and E. Reject has no key: it always opens its dialog by click. */
export function proposalKey(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}): ProposalKey | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const target = e.target as {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
  const tag = target?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return null;
  if (target?.isContentEditable) return null;
  switch (e.key.toLowerCase()) {
    case "j":
      return "next";
    case "k":
      return "previous";
    case "c":
      return "confirm";
    case "e":
      return "edit";
    default:
      return null;
  }
}

/** The sidebar's one badge: crimson Needs review wins, else the neutral proposals count. */
export function inboxBadge(
  needsReview: number,
  proposals: number | null | undefined,
): { count: number; alert: boolean } | null {
  if (needsReview > 0) return { count: needsReview, alert: true };
  if (proposals && proposals > 0) return { count: proposals, alert: false };
  return null;
}

/** `Proposed by Plant Copilot · confirmed by Priya Nair`, or null for a field no agent proposed. */
export function provenanceLine(
  fields: readonly WorkOrderAgentField[] | undefined,
  field: string,
): string | null {
  const f = fields?.find((a) => a.field === field);
  if (!f) return null;
  const name = f.by_name ?? copy.someone;
  return f.edited
    ? copy.editedBy(f.agent_name, name)
    : copy.confirmedBy(f.agent_name, name);
}

/** The first line among several fields shown together, so a pair reads once. */
export function provenanceOf(
  fields: readonly WorkOrderAgentField[] | undefined,
  among: readonly string[],
): string | null {
  for (const field of among) {
    const line = provenanceLine(fields, field);
    if (line) return line;
  }
  return null;
}

/** `Confirmed`, `Edited`, `Rejected`; a closed one isn't listed. */
export function earlierWord(
  state: AgentProposalEarlier["state"],
): string | null {
  switch (state) {
    case "confirmed":
      return copy.confirmedWord;
    case "edited":
      return copy.editedWord;
    case "rejected":
      return copy.rejectedWord;
    default:
      return null;
  }
}

/** `08:12` today at the site, `Sat 5 Dec, 07:51` before. */
export function whenText(at: string, now: Date, timeZone: string): string {
  return siteToday(new Date(at), timeZone) === siteToday(now, timeZone)
    ? siteClock(at, timeZone)
    : siteDayTime(at, timeZone);
}

/** The rail's `Role` value: `Planner at D02`. */
export function roleText(view: Pick<AgentProposalView, "agent">): string {
  return copy.roleAt(view.agent.acting_role, view.agent.site_code);
}
