import {
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalDecision,
  type AgentProposalError,
  type AgentProposalField,
  type AgentProposalKind,
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalState,
  type AgentProposalUrgencyOption,
  type AgentProposalView,
  type AssetState,
  addDays,
  assetStateLabels,
  closedLine,
  creditedWords,
  dayLabel,
  dayText,
  dayWithYear,
  decidedLine,
  estimateProblem,
  estimateValue,
  formatHours,
  isClock,
  isDay,
  isMonoProposalField,
  keyOffLine,
  keyRevokedLine,
  liveCrews,
  liveShifts,
  type Priority,
  type WordsBy as Program,
  type ProposalFieldValue,
  type ProposalTarget,
  type ProposalValue,
  pausedLine,
  priorities,
  priorityChangedLine,
  proposalFieldLabel,
  proposalNeedsUrgency,
  proposalTarget,
  proposedLine,
  requestDecidedLine,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  sameProposalValue,
  siteClock,
  siteGuestsToAssign,
  siteWorkers,
  staleFields,
  staleLine,
  triageDecisionLine,
  triageDecisionOf,
  type Urgency,
  urgencyLabels,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
  type WorkSubType,
  type WorkType,
  waitsForLine,
  whatChanges,
  workTypeLabels,
  workTypes,
  writtenUnderGrantLine,
} from "@hum/session";
import { agentRow } from "../agents/copy.ts";
import { whenText } from "../agents/model.ts";
import type { Answer } from "../auth/api.ts";
import { ageText } from "../inbox/notifications.ts";
import { requestsCopy } from "../requests/copy.ts";
import { planRefusalText } from "../work-orders/model.ts";
import {
  blockCopy,
  createCopy,
  decisionCopy,
  provenanceCopy,
  queueCopy,
  triageCopy,
} from "./copy.ts";

export {
  isMonoProposalField as monoValue,
  withDecided as withDecision,
} from "@hum/session";

/**
 * What the phone shows of outside agents' proposals (#572, DESIGN *Outside
 * agents: proposals and agent settings*): the Inbox row, the pushed list,
 * the block on a work order and a create's preview. Plain values, so the
 * screens only draw them.
 */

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
   * proposal leaves every count at once, before the next list arrives.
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

/** For the Inbox's *Waiting for you* row and badge; null before Hum answers or for a person who could confirm none. */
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
  /** A change to an asset or location, or a request's triage (#575): its block sits on that record. */
  | {
      kind: "record";
      target: "asset" | "location" | "request";
      proposalId: string;
      recordId: string;
      code: string;
    }
  /** A create: opened on its own preview. */
  | { kind: "create"; proposalId: string };

export interface QueueRowView {
  id: string;
  /** The tag ID chip; null shows the neutral `New` chip. */
  code: string | null;
  title: string;
  title_by?: Program | undefined;
  what: string;
  meta: string;
  kind: AgentProposalQueueRow["agent"]["kind"];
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
    : newRecordTitle(row.kind, row.place_name ?? "");
  const what = whatChanges(row.fields, row.kind);
  const meta = queueCopy.meta(row.agent.name, ageText(row.created_at, now));
  const code = row.record?.code ?? null;
  return {
    id: row.id,
    code,
    title,
    title_by: row.record?.title_by,
    what,
    meta,
    kind: row.agent.kind,
    label: [
      code ?? queueCopy.newChip,
      creditedWords(title, row.record?.title_by),
      what,
      row.agent.kind === "integration"
        ? `${agentRow.badge(row.agent.kind)} ${meta}`
        : meta,
    ]
      .filter(Boolean)
      .join(", "),
    target: queueTarget(row),
  };
}

function queueTarget(row: AgentProposalQueueRow): QueueTarget {
  if (!row.record) return { kind: "create", proposalId: row.id };
  const target = proposalTarget(row.kind);
  return target === "work_order"
    ? {
        kind: "work_order",
        proposalId: row.id,
        workOrderId: row.record.id,
        code: row.record.code,
      }
    : {
        kind: "record",
        target,
        proposalId: row.id,
        recordId: row.record.id,
        code: row.record.code,
      };
}

/** `New work order · Line 3`, `New asset · Line 3`, `New location · Building 2`. */
export function newRecordTitle(kind: AgentProposalKind, place: string): string {
  switch (kind) {
    case "asset_create":
      return queueCopy.newAsset(place);
    case "location_create":
      return queueCopy.newLocation(place);
    default:
      return queueCopy.newWorkOrder(place);
  }
}

/** A value in the record's own words: names, `Fri 11 Dec`, `2.5 h`, `Priority 1`. */
export function valueText(
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  if (!value || value.value === null) return blockCopy.empty;
  if (value.names.length > 0) return value.names.join(", ");
  if (value.parts)
    return value.parts.length > 0
      ? value.parts
          .map((p) => [p.label, p.value, p.unit].filter(Boolean).join(" "))
          .join(", ")
      : blockCopy.empty;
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
    case "state":
      return assetStateLabels[v as AssetState] ?? String(v);
    case "installed_on":
      return typeof v === "string" && isDay(v) ? dayWithYear(v) : String(v);
    default:
      return String(v);
  }
}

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
    return { kind: "closed", line: closedProposalLine(view, input.timeZone) };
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
  /** The agent was switched read-only after it proposed (#573): the same. */
  paused: string | null;
  /** The person it acts for lost access (#1008): the same, while its key lives. */
  keyOff: string | null;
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
          view.may_decide,
        )
      : null,
    paused: view.agent.read_only
      ? pausedLine(
          view.agent.name,
          view.agent.read_only,
          siteClock(view.agent.read_only.at, timeZone),
          view.may_decide,
        )
      : null,
    keyOff:
      view.agent.key_off && !view.agent.key_revoked_at
        ? keyOffLine(
            view.agent.name,
            view.agent.key_off,
            dayText(new Date(view.agent.key_off.ended_at), timeZone),
            view.may_decide,
          )
        : null,
  };
}

export interface RowView {
  field: AgentProposalField;
  label: string;
  /** Null for a create: `Field` / `Proposed` only. */
  now: string | null;
  /** The agent's value, or what a person kept once they decided. */
  proposed: string;
  /** Stale blocks only: what the record held when the agent proposed. */
  base: string | null;
  /** The record changed this field after the proposal. */
  changed: boolean;
  /** Stale blocks only: why a field needs no choice. */
  settled: string | null;
  /** For a changed field: `For Scheduled keep: Fri 11 Dec (now) | Wed 9 Dec (proposed)`. */
  choice: { title: string; now: string; proposed: string } | null;
  /** `Edited · Plant Copilot proposed day shift`, once the saved value differs. */
  edited: string | null;
  /** A triage approve's title: `Plant Copilot’s words`. */
  words: string | null;
  mono: boolean;
  spoken: string;
}

export function rowViews(view: AgentProposalView): RowView[] {
  const stale = staleFields(view).length > 0;
  return shownRows(view).map((row) => rowView(view, row, stale));
}

/** The rows the block shows: a merge's target reads in its decision, `Merge into WO-1042`. */
export function shownRows(view: AgentProposalView): AgentProposalRow[] {
  return view.kind === "triage"
    ? view.rows.filter((r) => r.field !== "merge_into")
    : view.rows;
}

/** A merge proposal's target work order. */
function mergeTarget(
  view: AgentProposalView,
): { id: string; code: string } | null {
  const row = view.rows.find((r) => r.field === "merge_into");
  const id = row?.proposed.value;
  return typeof id === "string"
    ? { id, code: row?.proposed.names[0] ?? "" }
    : null;
}

/** A row's value; a triage decision in words: `Merge into WO-1042`. */
function rowText(
  view: AgentProposalView,
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  const decision = triageDecisionOf(view);
  if (field === "decision" && decision)
    return triageDecisionLine(decision, mergeTarget(view)?.code ?? null);
  return valueText(field, value);
}

function rowView(
  view: AgentProposalView,
  row: AgentProposalRow,
  stale: boolean,
): RowView {
  const label = proposalFieldLabel(row.field, view.kind);
  const now = row.now ? rowText(view, row.field, row.now) : null;
  const proposed = rowText(view, row.field, row.proposed);
  const shown = row.saved ? rowText(view, row.field, row.saved) : proposed;
  const changed = row.changed_since !== null;
  const settled = stale && !changed ? settledNote(row) : null;
  const status = changed ? blockCopy.changed : settled;
  return {
    field: row.field,
    label,
    now,
    proposed: shown,
    base: stale && row.base ? valueText(row.field, row.base) : null,
    changed,
    settled,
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
    words:
      view.kind === "triage" && row.field === "title"
        ? triageCopy.words(view.agent.name)
        : null,
    mono: isMonoProposalField(row.field),
    spoken:
      now === null
        ? `${label}, ${shown}`
        : status
          ? blockCopy.spokenStale(label, now, shown, status)
          : blockCopy.spokenRow(label, now, shown),
  };
}

function settledNote(row: AgentProposalRow): string {
  return sameProposalValue(row.base?.value ?? null, row.now?.value ?? null)
    ? blockCopy.notChanged
    : blockCopy.alreadyMatches;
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
        view.kind,
      ),
    );
  return lines.length > 0 ? lines.join(" ") : null;
}

/** Sources collapsed to one row: `3 sources · WO-1031, Line 3 PLC, …`; null when none is readable. */
export function sourcesLine(
  sources: readonly AgentProposalSource[],
): string | null {
  if (sources.length === 0) return null;
  const names = sources
    .slice(0, 2)
    .map((s) => s.code ?? creditedWords(s.title, s.title_by));
  if (sources.length > 2) names.push("…");
  return blockCopy.sources(sources.length, names.join(", "));
}

/** No readable source at all: `No sources given` and the note. A source left out still counts as cited. */
export const noSources = (view: AgentProposalView): boolean =>
  view.sources.length === 0 && !view.cited;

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
  | "people"
  | "priority";

const NOT_EDITED_HERE: readonly AgentProposalField[] = [
  "decision",
  "merge_into",
  "asset_type_id",
  "state",
  "location_id",
  "parent_id",
  "installed_on",
  "field_values",
];

/** The field's own control in Edit; null for one the phone shows but doesn't edit. */
export function editControl(field: AgentProposalField): EditControl | null {
  if (NOT_EDITED_HERE.includes(field)) return null;
  switch (field) {
    case "title":
      return "text";
    case "requester_reason":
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
      return "people";
    default:
      return "text";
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
    case "multiline":
      return trimmed === "" ? null : trimmed;
    case "hours":
      return estimateProblem(trimmed) === null
        ? estimateValue(trimmed)
        : undefined;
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

/** A picked control's choices; the agent's value stays one, named as Hum named it, even when the list drops it. */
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
    case "people":
      options = named([
        ...siteWorkers(lists.people),
        ...siteGuestsToAssign(lists.people),
      ]);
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
  if (Array.isArray(proposed))
    proposed.forEach((id, i) => {
      if (!options.some((o) => o.value === id))
        options.push({ value: id, label: row.proposed.names[i] ?? id });
    });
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

/** What a control holds while editing: typed text, a picked value, or the people ticked. */
export type EditRaw = string | string[] | null;

/** What a control starts with in Edit: the agent's value. */
export function editStart(
  control: EditControl,
  row: AgentProposalRow,
): EditRaw {
  const v = row.proposed.value;
  if (typedControl(control)) return editText(row);
  if (control === "people") return Array.isArray(v) ? v : [];
  if (v === null || Array.isArray(v)) return null;
  return String(v);
}

/** The control's raw value as Hum stores it; undefined while it can't be saved. */
export function editedValue(
  control: EditControl,
  raw: EditRaw,
): ProposalFieldValue | undefined {
  if (Array.isArray(raw)) return raw;
  if (typedControl(control)) return editValue(control, raw ?? "");
  if (control === "priority") return raw === null ? undefined : Number(raw);
  if (control === "day" || control === "work_type")
    return raw === null ? undefined : raw;
  return raw;
}

/** Typed fields that can't be saved blank, as on the web. */
const REQUIRED: readonly AgentProposalField[] = [
  "title",
  "name",
  "code",
  "requester_reason",
];

/** Every raw value as Hum stores it, or null while any can't be saved. */
export function editsOf(
  view: AgentProposalView,
  raw: Partial<Record<AgentProposalField, EditRaw>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> | null {
  const out: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const row of view.rows) {
    const control = editControl(row.field);
    if (!control || !(row.field in raw)) continue;
    const value = editedValue(control, raw[row.field] ?? null);
    if (value === undefined) return null;
    if (value === null && REQUIRED.includes(row.field)) return null;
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
    if (value !== undefined && !sameProposalValue(value, row.proposed.value))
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
  if (value === undefined || sameProposalValue(value, row.proposed.value))
    return null;
  return blockCopy.edited(view.agent.name, valueText(row.field, row.proposed));
}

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
  if (needsUrgency(view) && pick.urgency) {
    body.urgency = pick.urgency;
    const option = urgencyOption(view, pick.urgency);
    if (option) body.priority = option.priority;
  }
  return body;
}

/** A person picks urgency first: a work order create, or a triage approve (WO rule 6). */
export const needsUrgency = (view: AgentProposalView): boolean =>
  proposalNeedsUrgency(view.kind, triageDecisionOf(view));

/** `Confirm with my choices` whenever the person must pick first: a stale field or urgency. */
export function confirmLabel(view: AgentProposalView): string {
  return needsUrgency(view) || staleFields(view).length > 0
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
    view.kind === "triage" ? 1 : changeCount(view, pick),
    view.record?.code ?? "",
  );
}

/** `Approved. WO-1064 made from the M-304 request, Priority 1.` */
export function approvedToast(
  view: AgentProposalView,
  pick: ProposalPick,
  workOrderCode: string,
): string {
  return triageCopy.approved(
    workOrderCode,
    view.record?.code ?? "",
    urgencyOption(view, pick.urgency)?.priority ?? 0,
  );
}

/** `WO-1042 keeps Priority 3. Merging doesn’t change its priority or schedule.`; null for another decision, or a target this phone doesn't hold. */
export function mergeNote(
  view: AgentProposalView,
  priorityOf: (workOrderId: string) => Priority | null,
): string | null {
  if (triageDecisionOf(view) !== "merge") return null;
  const target = mergeTarget(view);
  const priority = target ? priorityOf(target.id) : null;
  return target && priority !== null
    ? requestsCopy.mergeNote(target.code, priority)
    : null;
}

/** The requests with a triage proposal waiting, for the tray row's `Proposal waiting`. */
export function waitingRequestIds(state: QueueState): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const row of shownQueue(state))
    if (row.kind === "triage" && row.record) ids.add(row.record.id);
  return ids;
}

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

/** Priority is never proposed: `Set from urgency and criticality` until urgency is picked, then the table's level. */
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

/** A create's proposed title or name, or its place when it has none; a record's own title otherwise. */
export function createTitle(view: AgentProposalView): string {
  if (view.record) return view.record.title;
  const named = view.rows.find((r) => r.field === "title" || r.field === "name")
    ?.proposed.value;
  return typeof named === "string" && named !== ""
    ? named
    : newRecordTitle(
        view.kind,
        view.place?.asset?.name ?? view.place?.location.name ?? "",
      );
}

/** What a confirm made; no target is a work order. */
export interface CreatedRecord {
  target?: ProposalTarget;
  id: string;
  code: string;
}

export type DecisionOutcome =
  | {
      kind: "done";
      view: AgentProposalView;
      created: CreatedRecord | null;
    }
  /** Someone decided first: the neutral line, then a fresh read. */
  | {
      kind: "decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
    }
  /** The record or the table moved: show the view Hum sent, for the person to choose again. */
  | { kind: "changed"; view: AgentProposalView }
  /** The work order is Closed or Cancelled, the asset Retired, or the request decided: the line, and the proposal closes. */
  | { kind: "closed"; view: AgentProposalView; line: string }
  /** The work order's own rules refused the values: why, beside the buttons. */
  | { kind: "refused"; line: string }
  /** Any other refusal: read the proposal again. */
  | { kind: "reload" }
  /** No answer: nothing was decided. */
  | { kind: "failed" };

export function decisionOutcome(
  answer: Answer<AgentProposalDecision, AgentProposalError>,
  timeZone = "UTC",
): DecisionOutcome {
  if (answer.kind === "unreachable") return { kind: "failed" };
  if (answer.kind === "ok")
    return {
      kind: "done",
      view: answer.value.proposal,
      created: answer.value.work_order ?? answer.value.record ?? null,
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
    case "asset_retired":
    case "request_decided":
      if (!("proposal" in error)) return { kind: "reload" };
      return {
        kind: "closed",
        view: error.proposal,
        line: closedProposalLine(error.proposal, timeZone),
      };
    default: {
      const line = planRefusalText(error.error);
      return line ? { kind: "refused", line } : { kind: "reload" };
    }
  }
}

type NoDecision = Exclude<
  Answer<AgentProposalDecision, AgentProposalError>,
  { kind: "ok" }
>;

/** Which proposal a line is about once it has left the screen. */
function recordName(view: AgentProposalView): string {
  if (view.record) return view.record.code;
  switch (view.kind) {
    case "asset_create":
      return decisionCopy.newAsset;
    case "location_create":
      return decisionCopy.newLocation;
    default:
      return decisionCopy.newWorkOrder;
  }
}

/** What to say when a choice isn't saved after its proposal left the screen. */
export function lateLine(view: AgentProposalView, answer: NoDecision): string {
  const named = [recordName(view), view.agent.name] as const;
  // Hum may have saved it: only its answer is known to be lost.
  if (answer.kind === "unreachable") return decisionCopy.lateUnsure(...named);
  const { error } = answer;
  switch (error.error) {
    case "role_refused":
      return decisionCopy.roleRefused;
    case "not_found":
      return decisionCopy.lateGone(...named);
    case "work_order_locked":
    case "asset_retired":
      if ("proposal" in error && error.proposal.record)
        return closedLine(
          error.proposal.record.code,
          error.proposal.closed_as ??
            (error.error === "asset_retired" ? "retired" : "closed"),
        );
  }
  return decisionCopy.lateNotSaved(...named);
}

/** What to say when an Undo didn't go through. */
export function undoLine(view: AgentProposalView, answer: NoDecision): string {
  const named = [recordName(view), view.agent.name] as const;
  switch (answer.kind === "refused" ? answer.error.error : null) {
    case "undo_too_late":
      return decisionCopy.undoTooLate(...named);
    // It may be waiting again, so this doesn't say the choice was kept.
    case "undo_unavailable":
    case "not_found":
    case "role_refused":
      return decisionCopy.undoRefused(...named);
    default:
      return decisionCopy.undoUnsure(...named);
  }
}

/** Why a proposal closed: `Lena Okafor approved this request at 09:14. Plant Copilot’s proposal is closed.`, or `AST-0304 is Retired, …`. */
function closedProposalLine(view: AgentProposalView, timeZone: string): string {
  const decision = view.request_decision;
  if (decision)
    return requestDecidedLine(
      decision,
      view.agent.name,
      siteClock(decision.at, timeZone),
    );
  return closedLine(
    view.record?.code ?? "",
    view.closed_as ?? (view.kind === "triage" ? "request_decided" : "closed"),
  );
}

export type ProvenanceFact =
  | "nameplate"
  | "day"
  | "duration"
  | "lead"
  | "with"
  | "problem";

const FACT_OF: Partial<Record<AgentProposalField, ProvenanceFact>> = {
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

/**
 * `Written by Plant Copilot under grant · 09:12` (#573), split around the
 * time so it shows in mono.
 */
export interface GrantLine {
  text: string;
  before: string;
  time: string;
  after: string;
}

export function grantLine(
  field: WorkOrderGrantField,
  timeZone: string,
  now: Date,
): GrantLine {
  const time = whenText(field.at, timeZone, now);
  const text = writtenUnderGrantLine(field.agent_name, time);
  const at = text.lastIndexOf(time);
  return at < 0
    ? { text, before: text, time: "", after: "" }
    : {
        text,
        before: text.slice(0, at),
        time,
        after: text.slice(at + time.length),
      };
}

export type ProvenanceText = string | GrantLine;

/**
 * Each fact on the page with the provenance lines under its value, once
 * each: confirmed proposals, then fields written under a grant.
 */
export function provenanceByFact(
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<ProvenanceFact, ProvenanceText[]>> {
  return provenanceBy(
    (field) => FACT_OF[field as AgentProposalField],
    fields,
    granted,
  );
}

/** An asset's or location's provenance lines by field (#575): `name`, `make`, `parent_id`. */
export function provenanceByField(
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<string, ProvenanceText[]>> {
  return provenanceBy((field) => field, fields, granted);
}

function provenanceBy<K extends string>(
  keyOf: (field: string) => K | undefined,
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<K, ProvenanceText[]>> {
  const out: Partial<Record<K, ProvenanceText[]>> = {};
  const add = (field: string, line: ProvenanceText) => {
    const key = keyOf(field);
    if (!key) return;
    const lines = out[key] ?? [];
    const text = typeof line === "string" ? line : line.text;
    if (!lines.some((l) => (typeof l === "string" ? l : l.text) === text))
      lines.push(line);
    out[key] = lines;
  };
  for (const f of fields) add(f.field, provenanceLine(f));
  if (granted)
    for (const f of granted.fields)
      add(f.field, grantLine(f, granted.timeZone, granted.now));
  return out;
}

/** The reason's counter shows from 450 characters. */
export const REJECT_COUNTER_FROM = 450;
