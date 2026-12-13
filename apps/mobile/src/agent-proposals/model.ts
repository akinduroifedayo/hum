import {
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalDecision,
  type AgentProposalError,
  type AgentProposalField,
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalState,
  type AgentProposalUrgencyOption,
  type AgentProposalView,
  addDays,
  closedLine,
  dayLabel,
  decidedLine,
  formatHours,
  isClock,
  isDay,
  keyRevokedLine,
  liveCrews,
  liveShifts,
  MAX_ESTIMATED_HOURS,
  type Priority,
  type ProposalFieldValue,
  type ProposalValue,
  priorities,
  priorityChangedLine,
  proposalFieldLabel,
  proposedLine,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  siteClock,
  siteWorkers,
  staleFields,
  staleLine,
  type Urgency,
  urgencyLabels,
  type WorkOrderAgentField,
  type WorkSubType,
  type WorkType,
  waitsForLine,
  whatChanges,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import { ageText } from "../inbox/notifications.ts";
import {
  blockCopy,
  createCopy,
  decisionCopy,
  provenanceCopy,
  queueCopy,
} from "./copy.ts";

/**
 * What the phone shows of outside agents' proposals (#572, DESIGN *Outside
 * agents: proposals and agent settings*): the Inbox row, the pushed list,
 * the block on a work order and a create's preview. Plain values, so the
 * screens only draw them.
 */

// ---------------------------------------------------------------------------
// The queue: the Inbox row, the list and the badge

export interface QueueState {
  /** Hum's last list, oldest first; null before the first answer. */
  rows: AgentProposalQueueRow[] | null;
  /** The person could confirm none here (403): no row, no list, no count. */
  hidden: boolean;
  loading: boolean;
  loadingSince: number | null;
  /** The last load got no list. */
  failed: boolean;
  /** Bumps on each new failure, so the Android Snackbar shows once per failure. */
  failures: number;
  /** When Hum last answered with a list, by this phone's clock. */
  loadedAt: number | null;
  /**
   * Proposals this person decided here, by when their Undo closes. A decided
   * proposal leaves every count at once; Hum's list still holds it until the
   * Undo closes.
   */
  held: Record<string, number>;
}

export const emptyQueue: QueueState = {
  rows: null,
  hidden: false,
  loading: false,
  loadingSince: null,
  failed: false,
  failures: 0,
  loadedAt: null,
  held: {},
};

/** The rows the list shows and the count counts. */
export function shownQueue(state: QueueState): AgentProposalQueueRow[] {
  if (state.hidden || !state.rows) return [];
  return state.rows.filter((r) => state.held[r.id] === undefined);
}

/** Held decisions whose Undo closed before this load began are in Hum's answer now. */
export function heldAfterLoad(
  held: Record<string, number>,
  loadBegan: number,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(held).filter(([, until]) => until >= loadBegan),
  );
}

export interface ProposalsWaiting {
  count: number;
  oldestAt: string | null;
}

/**
 * For the Inbox's *Waiting for you* row and the neutral badge; null hides
 * the row: before Hum has answered, or for a person who could confirm none.
 */
export function proposalsWaiting(state: QueueState): ProposalsWaiting | null {
  if (state.hidden || !state.rows) return null;
  const rows = shownQueue(state);
  return { count: rows.length, oldestAt: rows[0]?.created_at ?? null };
}

export type QueueTarget =
  | {
      kind: "work_order";
      proposalId: string;
      workOrderId: string;
      code: string;
    }
  | { kind: "create"; proposalId: string };

export interface QueueRowView {
  id: string;
  /** The tag ID chip; null shows the neutral `New` chip. */
  code: string | null;
  title: string;
  what: string;
  meta: string;
  /** One screen-reader stop for the row. */
  label: string;
  target: QueueTarget;
}

export function queueRowView(
  row: AgentProposalQueueRow,
  now: number,
): QueueRowView {
  const title = row.record
    ? row.record.title
    : queueCopy.newWorkOrder(row.place_name ?? "");
  const what = whatChanges(row.fields);
  const meta = queueCopy.meta(row.agent.name, ageText(row.created_at, now));
  const code = row.record?.code ?? null;
  return {
    id: row.id,
    code,
    title,
    what,
    meta,
    label: [code ?? queueCopy.newChip, title, what, meta]
      .filter(Boolean)
      .join(", "),
    target: row.record
      ? {
          kind: "work_order",
          proposalId: row.id,
          workOrderId: row.record.id,
          code: row.record.code,
        }
      : { kind: "create", proposalId: row.id },
  };
}

// ---------------------------------------------------------------------------
// Values

/** A value in the record's own words: names, `Fri 11 Dec`, `2.5 h`, `Priority 1`. */
export function valueText(
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  if (!value || value.value === null) return blockCopy.empty;
  if (value.names.length > 0) return value.names.join(", ");
  const v = value.value;
  if (Array.isArray(v)) return v.length > 0 ? v.join(", ") : blockCopy.empty;
  switch (field) {
    case "scheduled_day":
      return typeof v === "string" && isDay(v) ? dayLabel(v) : String(v);
    case "estimated_hours":
      return typeof v === "number"
        ? blockCopy.hours(formatHours(v))
        : String(v);
    case "priority":
      return blockCopy.priority(Number(v));
    case "work_type":
      return workTypeLabels[v as WorkType] ?? String(v);
    default:
      return String(v);
  }
}

/** Numbers with units and times read in mono (DESIGN, *What changes*). */
export function monoValue(field: AgentProposalField): boolean {
  return field === "estimated_hours" || field === "scheduled_start_time";
}

function sameValue(a: ProposalFieldValue, b: ProposalFieldValue): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

// ---------------------------------------------------------------------------
// The block

export type BlockFooter =
  /** Confirm, Edit, Reject: the proposal waits, this person may decide, and Hum is reachable. */
  | { kind: "buttons" }
  /** No permission: the lock line where the buttons go. */
  | { kind: "waits"; line: string }
  /** No buttons, and the offline sentence under the block. */
  | { kind: "offline"; line: string }
  /** Decided, here or elsewhere: the neutral line; `mine` while this person's Undo runs. */
  | { kind: "decided"; line: string; mine: boolean }
  | { kind: "closed"; line: string };

export function blockFooter(
  view: AgentProposalView,
  input: {
    online: boolean;
    offlineSince: number | null;
    timeZone: string;
    now: number;
  },
): BlockFooter {
  const clock = (iso: string) => siteClock(iso, input.timeZone);
  if (view.closed_as)
    return {
      kind: "closed",
      line: closedLine(view.record?.code ?? "", view.closed_as),
    };
  if (view.state !== "waiting") {
    const decided = view.decided ?? { by_name: null, at: view.created_at };
    return {
      kind: "decided",
      line: decidedLine(view.state, decided, clock(decided.at)),
      mine: undoOpen(view, input.now),
    };
  }
  if (!view.may_decide)
    return { kind: "waits", line: waitsForLine(view.needs, view.waits_for) };
  if (!input.online)
    return {
      kind: "offline",
      line: blockCopy.offline(
        siteClock(new Date(input.offlineSince ?? input.now), input.timeZone),
      ),
    };
  return { kind: "buttons" };
}

/** This person's Undo is still open. */
export function undoOpen(view: AgentProposalView, now: number): boolean {
  return view.undo_until !== null && Date.parse(view.undo_until) > now;
}

/** When to ask Hum again after an Undo: a second after it closes. */
export function refreshAfterUndo(
  view: AgentProposalView,
  now: number,
): number | null {
  if (!view.undo_until) return null;
  return Math.max(0, Date.parse(view.undo_until) - now) + 1000;
}

export interface BlockHeader {
  agent: string;
  /** `proposed 08:12 · acting as Planner at D02`, with the time apart for mono. */
  meta: string;
  time: string;
  /** The key was revoked after it proposed: a neutral note, the buttons stay. */
  revoked: string | null;
}

export function blockHeader(
  view: AgentProposalView,
  timeZone: string,
): BlockHeader {
  const time = siteClock(view.created_at, timeZone);
  return {
    agent: view.agent.name,
    meta: proposedLine(view.agent, time),
    time,
    revoked: view.agent.key_revoked_at
      ? keyRevokedLine(
          view.agent.name,
          siteClock(view.agent.key_revoked_at, timeZone),
        )
      : null,
  };
}

export interface RowView {
  field: AgentProposalField;
  label: string;
  /** Null for a create: `Field` / `Proposed` only. */
  now: string | null;
  proposed: string;
  /** Stale blocks only: what the record held when the agent proposed. */
  base: string | null;
  /** The record changed this field after the proposal. */
  changed: boolean;
  /** For a changed field: `For Scheduled keep: Fri 11 Dec (now) | Wed 9 Dec (proposed)`. */
  choice: { title: string; now: string; proposed: string } | null;
  /** `Edited · Plant Copilot proposed day shift`, once the saved value differs. */
  edited: string | null;
  mono: boolean;
  spoken: string;
}

export function rowViews(view: AgentProposalView): RowView[] {
  const stale = staleFields(view).length > 0;
  return view.rows.map((row) => rowView(view, row, stale));
}

function rowView(
  view: AgentProposalView,
  row: AgentProposalRow,
  stale: boolean,
): RowView {
  const label = proposalFieldLabel(row.field);
  const now = row.now ? valueText(row.field, row.now) : null;
  const proposed = valueText(row.field, row.proposed);
  const changed = row.changed_since !== null;
  return {
    field: row.field,
    label,
    now,
    proposed,
    base: stale && row.base ? valueText(row.field, row.base) : null,
    changed,
    choice:
      changed && now !== null
        ? {
            title: blockCopy.keepFor(label),
            now: blockCopy.keepNow(now),
            proposed: blockCopy.keepProposed(proposed),
          }
        : null,
    edited:
      row.outcome === "edited"
        ? blockCopy.edited(view.agent.name, proposed)
        : null,
    mono: monoValue(row.field),
    spoken:
      now === null
        ? `${label}, ${proposed}`
        : blockCopy.spokenRow(label, now, proposed),
  };
}

/** The amber note above a stale block's fields: one sentence per changed field. */
export function staleNote(
  view: AgentProposalView,
  timeZone: string,
): string | null {
  const lines = view.rows
    .filter((r) => r.changed_since)
    .map((r) =>
      staleLine(
        r,
        view.agent.name,
        siteClock(r.changed_since?.at ?? view.created_at, timeZone),
        siteClock(view.created_at, timeZone),
      ),
    );
  return lines.length > 0 ? lines.join(" ") : null;
}

/** Sources collapsed to one row: `3 sources · WO-1031, Line 3 PLC, …`; null when none is readable. */
export function sourcesLine(
  sources: readonly AgentProposalSource[],
): string | null {
  if (sources.length === 0) return null;
  const names = sources.slice(0, 2).map((s) => s.code ?? s.title);
  if (sources.length > 2) names.push("…");
  return blockCopy.sources(sources.length, names.join(", "));
}

/** No readable source at all: `No sources given` and the note. A source left out still counts as cited. */
export const noSources = (view: AgentProposalView): boolean =>
  view.sources.length === 0 && !view.cited;

// ---------------------------------------------------------------------------
// Edit

export type EditControl =
  | "text"
  | "multiline"
  | "hours"
  | "clock"
  | "day"
  | "work_type"
  | "sub_type"
  | "shift"
  | "lead"
  | "crew"
  | "priority";

/** The field's own control in Edit. Other technicians keep the agent's list on a phone. */
export function editControl(field: AgentProposalField): EditControl | null {
  switch (field) {
    case "title":
      return "text";
    case "description":
      return "multiline";
    case "estimated_hours":
      return "hours";
    case "scheduled_start_time":
      return "clock";
    case "scheduled_day":
      return "day";
    case "work_type":
      return "work_type";
    case "sub_type_id":
      return "sub_type";
    case "scheduled_shift_id":
      return "shift";
    case "lead_id":
      return "lead";
    case "crew_id":
      return "crew";
    case "priority":
      return "priority";
    case "assignee_ids":
      return null;
  }
}

/** What a text control starts with: the proposed value as typed. */
export function editText(row: AgentProposalRow): string {
  const v = row.proposed.value;
  if (v === null || Array.isArray(v)) return "";
  return String(v);
}

/** A typed or picked value as Hum stores it; undefined while it can't be saved. */
export function editValue(
  control: EditControl,
  text: string,
): ProposalFieldValue | undefined {
  const trimmed = text.trim();
  switch (control) {
    case "text":
      return trimmed === "" ? undefined : trimmed;
    case "multiline":
      return trimmed === "" ? null : trimmed;
    case "hours": {
      if (trimmed === "") return null;
      const hours = Number(trimmed.replace(",", "."));
      return Number.isFinite(hours) && hours > 0 && hours <= MAX_ESTIMATED_HOURS
        ? hours
        : undefined;
    }
    case "clock":
      return trimmed === "" ? null : isClock(trimmed) ? trimmed : undefined;
    case "day":
      return isDay(trimmed) ? trimmed : undefined;
    case "priority": {
      const p = Number(trimmed);
      return [1, 2, 3, 4].includes(p) ? p : undefined;
    }
    default:
      return trimmed === "" ? null : trimmed;
  }
}

/** The days a person may pick in Edit: the next four weeks, and the values already in play. */
export function dayChoices(
  today: string,
  include: readonly (string | null)[],
): string[] {
  const days = new Set<string>();
  for (let i = 0; i < 28; i++) days.add(addDays(today, i));
  for (const d of include) if (d && isDay(d)) days.add(d);
  return [...days].sort();
}

/** What a picked control offers: the site's lists, as this phone last pulled them. */
export interface EditLists {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
  subTypes: readonly WorkSubType[];
  /** The site's today, for the day choices. */
  today: string;
}

export interface EditOption {
  value: string | null;
  label: string;
}

/** A text control types; every other control picks from `editOptions`. */
export const typedControl = (control: EditControl): boolean =>
  control === "text" ||
  control === "multiline" ||
  control === "hours" ||
  control === "clock";

/**
 * The choices of a picked control. The agent's value stays a choice even
 * when the list no longer holds it, named as Hum named it.
 */
export function editOptions(
  control: EditControl,
  lists: EditLists,
  row: AgentProposalRow,
): EditOption[] {
  const none: EditOption = { value: null, label: blockCopy.empty };
  const named = (items: readonly { id: string; name: string }[]) =>
    items.map((i) => ({ value: i.id, label: i.name }));
  let options: EditOption[];
  switch (control) {
    case "day":
      options = dayChoices(lists.today, [
        row.now?.value as string | null,
        row.proposed.value as string | null,
      ]).map((d) => ({ value: d, label: dayLabel(d) }));
      break;
    case "work_type":
      options = workTypes.map((w) => ({ value: w, label: workTypeLabels[w] }));
      break;
    case "sub_type":
      options = [none, ...named(lists.subTypes)];
      break;
    case "shift":
      options = [none, ...named(liveShifts(lists.shifts))];
      break;
    case "lead":
      options = [none, ...named(siteWorkers(lists.people))];
      break;
    case "crew":
      options = [none, ...named(liveCrews(lists.crews))];
      break;
    case "priority":
      options = priorities.map((p) => ({
        value: String(p),
        label: blockCopy.priority(p),
      }));
      break;
    default:
      return [];
  }
  const proposed = row.proposed.value;
  if (
    typeof proposed === "string" &&
    !options.some((o) => o.value === proposed)
  )
    options.push({
      value: proposed,
      label: valueText(row.field, row.proposed),
    });
  return options;
}

/** What a control starts with in Edit: the agent's value. */
export function editStart(
  control: EditControl,
  row: AgentProposalRow,
): string | null {
  const v = row.proposed.value;
  if (typedControl(control)) return editText(row);
  if (v === null || Array.isArray(v)) return null;
  return String(v);
}

/** The control's raw value as Hum stores it; undefined while it can't be saved. */
export function editedValue(
  control: EditControl,
  raw: string | null,
): ProposalFieldValue | undefined {
  if (typedControl(control)) return editValue(control, raw ?? "");
  if (control === "priority") return raw === null ? undefined : Number(raw);
  if (control === "day" || control === "work_type")
    return raw === null ? undefined : raw;
  return raw;
}

/** Every raw value as Hum stores it, or null while any can't be saved. */
export function editsOf(
  view: AgentProposalView,
  raw: Partial<Record<AgentProposalField, string | null>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> | null {
  const out: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const row of view.rows) {
    const control = editControl(row.field);
    if (!control || !(row.field in raw)) continue;
    const value = editedValue(control, raw[row.field] ?? null);
    if (value === undefined) return null;
    out[row.field] = value;
  }
  return out;
}

/** Only the values the person changed from the agent's go back as edits. */
export function changedEdits(
  view: AgentProposalView,
  edits: Partial<Record<AgentProposalField, ProposalFieldValue>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> {
  const out: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const row of view.rows) {
    const value = edits[row.field];
    if (value !== undefined && !sameValue(value, row.proposed.value))
      out[row.field] = value;
  }
  return out;
}

/** The edited line under a field while editing: `Edited · Plant Copilot proposed day shift`. */
export function editingLine(
  view: AgentProposalView,
  row: AgentProposalRow,
  value: ProposalFieldValue | undefined,
): string | null {
  if (value === undefined || sameValue(value, row.proposed.value)) return null;
  return blockCopy.edited(view.agent.name, valueText(row.field, row.proposed));
}

// ---------------------------------------------------------------------------
// Confirm

export interface ProposalPick {
  choices: Partial<Record<AgentProposalField, "now" | "proposed">>;
  edits: Partial<Record<AgentProposalField, ProposalFieldValue>>;
  urgency: Urgency | null;
}

export const noPick: ProposalPick = { choices: {}, edits: {}, urgency: null };

/** The confirm Hum gets: the versions read, then only what the person picked or changed. */
export function confirmBody(
  view: AgentProposalView,
  pick: ProposalPick,
): AgentProposalConfirm {
  const body: AgentProposalConfirm = { seen: view.seen };
  const edits = changedEdits(view, pick.edits);
  if (Object.keys(edits).length > 0) body.edits = edits;
  const stale = staleFields(view);
  const choices = Object.fromEntries(
    stale
      .filter((f) => pick.choices[f] !== undefined && edits[f] === undefined)
      .map((f) => [f, pick.choices[f]]),
  );
  if (Object.keys(choices).length > 0) body.choices = choices;
  if (view.kind === "create" && pick.urgency) {
    body.urgency = pick.urgency;
    const option = urgencyOption(view, pick.urgency);
    if (option) body.priority = option.priority;
  }
  return body;
}

/** `Confirm with my choices` whenever the person must pick first: a stale field or a create's urgency. */
export function confirmLabel(view: AgentProposalView): string {
  return view.kind === "create" || staleFields(view).length > 0
    ? blockCopy.confirmChoices
    : blockCopy.confirm;
}

/** The fields a confirm saves as changes: each row but those kept as they are now. */
export function changeCount(
  view: AgentProposalView,
  pick: ProposalPick,
): number {
  return view.rows.filter(
    (r) => pick.choices[r.field] !== "now" || pick.edits[r.field] !== undefined,
  ).length;
}

export function confirmedToast(
  view: AgentProposalView,
  pick: ProposalPick,
): string {
  return decisionCopy.confirmed(
    changeCount(view, pick),
    view.record?.code ?? "",
  );
}

// ---------------------------------------------------------------------------
// A create's urgency and priority

export function urgencyOption(
  view: AgentProposalView,
  urgency: Urgency | null,
): AgentProposalUrgencyOption | null {
  if (!urgency) return null;
  return view.urgency?.options.find((o) => o.urgency === urgency) ?? null;
}

/** `Plant Copilot suggests High. A person always sets urgency.`; null with no suggestion. */
export function suggestsLine(view: AgentProposalView): string | null {
  const suggested = view.urgency?.suggested;
  return suggested
    ? createCopy.suggests(view.agent.name, urgencyLabels[suggested])
    : null;
}

export interface PriorityRow {
  value: string;
  line: string | null;
  /** Amber `Changed`, and why, when the level moved since the person picked. */
  changed: string | null;
}

/**
 * Priority is never proposed: it reads `Set from urgency and criticality`
 * until urgency is picked, then the level the site's table gives.
 */
export function priorityRow(
  view: AgentProposalView,
  urgency: Urgency | null,
  seen: Priority | null,
  timeZone: string,
): PriorityRow {
  const option = urgencyOption(view, urgency);
  if (!option)
    return { value: createCopy.priorityUnset, line: null, changed: null };
  const rescored = view.urgency?.rescored ?? null;
  return {
    value: blockCopy.priority(option.priority),
    line: createCopy.prioritySaved,
    changed:
      seen !== null && seen !== option.priority
        ? priorityChangedLine(
            seen,
            option.priority,
            rescored,
            rescored ? siteClock(rescored.at, timeZone) : "",
          )
        : null,
  };
}

/** The header's place line for a create: the location path, then the asset. */
export function placeLine(view: AgentProposalView): string {
  const place = view.place;
  if (!place) return "";
  return [...place.path, ...(place.asset ? [place.asset.name] : [])].join(
    " › ",
  );
}

/** The proposed title of a create, or its place when it has none. */
export function createTitle(view: AgentProposalView): string {
  const title = view.rows.find((r) => r.field === "title")?.proposed.value;
  return typeof title === "string" && title !== ""
    ? title
    : queueCopy.newWorkOrder(
        view.place?.asset?.name ?? view.place?.location.name ?? "",
      );
}

// ---------------------------------------------------------------------------
// Refusals

export type DecisionOutcome =
  | {
      kind: "done";
      view: AgentProposalView;
      created: { id: string; code: string } | null;
    }
  /** Someone decided first: the neutral line, then a fresh read. */
  | {
      kind: "decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
    }
  /** The record or the table moved: show the view Hum sent, for the person to choose again. */
  | { kind: "changed"; view: AgentProposalView }
  /** The work order is Closed or Cancelled: the toast, and the proposal closes. */
  | { kind: "closed"; view: AgentProposalView; line: string }
  /** Any other refusal: read the proposal again. */
  | { kind: "reload" }
  /** No answer: nothing was decided. */
  | { kind: "failed" };

export function decisionOutcome(
  answer: Answer<AgentProposalDecision, AgentProposalError>,
): DecisionOutcome {
  if (answer.kind === "unreachable") return { kind: "failed" };
  if (answer.kind === "ok")
    return {
      kind: "done",
      view: answer.value.proposal,
      created: answer.value.work_order ?? null,
    };
  const error = answer.error;
  switch (error.error) {
    case "already_decided":
      return { kind: "decided", state: error.state, decided: error.decided };
    case "proposal_changed":
    case "priority_changed":
      return { kind: "changed", view: error.proposal };
    case "work_order_locked":
      // A work order error of the same name carries no proposal: read it again.
      if (!("proposal" in error)) return { kind: "reload" };
      return {
        kind: "closed",
        view: error.proposal,
        line: closedLine(
          error.proposal.record?.code ?? "",
          error.proposal.closed_as ?? "closed",
        ),
      };
    default:
      return { kind: "reload" };
  }
}

/** Shows a decision made elsewhere on the view in hand until the fresh read lands. */
export function withDecision(
  view: AgentProposalView,
  state: AgentProposalState,
  decided: AgentProposalDecided,
): AgentProposalView {
  return { ...view, state, decided, undo_until: null };
}

// ---------------------------------------------------------------------------
// Provenance lines on the record

export type ProvenanceFact =
  | "nameplate"
  | "day"
  | "duration"
  | "lead"
  | "with"
  | "problem";

const FACT_OF: Record<AgentProposalField, ProvenanceFact> = {
  // i18n-ignore: a key
  title: "nameplate",
  work_type: "nameplate",
  sub_type_id: "nameplate",
  priority: "nameplate",
  // i18n-ignore: a key
  description: "problem",
  estimated_hours: "duration",
  scheduled_day: "day",
  scheduled_shift_id: "day",
  scheduled_start_time: "day",
  lead_id: "lead",
  assignee_ids: "with",
  crew_id: "with",
};

/** `Proposed by Plant Copilot · confirmed by Priya Nair` (or `· edited by`). */
export function provenanceLine(field: WorkOrderAgentField): string {
  const name = field.by_name ?? provenanceCopy.someone;
  return field.edited
    ? provenanceCopy.edited(field.agent_name, name)
    : provenanceCopy.confirmed(field.agent_name, name);
}

/** Each fact on the page with the provenance lines under its value, once each. */
export function provenanceByFact(
  fields: readonly WorkOrderAgentField[],
): Partial<Record<ProvenanceFact, string[]>> {
  const out: Partial<Record<ProvenanceFact, string[]>> = {};
  for (const f of fields) {
    const fact = FACT_OF[f.field as AgentProposalField];
    if (!fact) continue;
    const line = provenanceLine(f);
    const lines = out[fact] ?? [];
    if (!lines.includes(line)) lines.push(line);
    out[fact] = lines;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reject

/** The reason's counter shows from 450 characters. */
export const REJECT_COUNTER_FROM = 450;
