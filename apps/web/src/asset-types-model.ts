import {
  type AssetType,
  type AssetTypeActivity,
  type AssetTypeDetail,
  type AssetTypeField,
  type AssetTypeFieldInput,
  type AssetTypeOptionInput,
  type AssetTypesView,
  assetTypeProblemMessages,
  type CriticalityAnswers,
  type CriticalityLevel,
  type CriticalityQuestion,
  criticalityLabels,
  criticalityLevel,
  criticalitySetBy,
  drawingName as drawingLabel,
  type FieldKind,
  fieldInputProblem,
  fieldKindLabels,
  isCriticalityAnswers,
  MAX_FIELD_NAME_LENGTH,
  MAX_UNIT_LENGTH,
  normaliseFieldInput,
  parseAssetTypeDetail,
  parseAssetTypesView,
  standardAssetFields,
} from "@hum/session";
import type { AssetTypesFailure, AssetTypesResult } from "./asset-types-api.ts";
import { assetTypesCopy as words } from "./asset-types-copy.ts";
import type { KeyValueStore } from "./device.ts";

/** Who is looking: answers and saved copies never cross organisation, person or site. */
export interface Identity {
  organisationId: string;
  personId: string;
}

export function scopeKey(identity: Identity, siteId: string): string {
  return `${identity.organisationId}/${identity.personId}/${siteId}`;
}

// Saved copy: the last confirmed answers, per organisation, person and site,
// so the list and visited types read offline (Foundation rule 12).

const SAVED_PREFIX = "hum.asset_types.";

export interface SavedTypes {
  view: AssetTypesView;
  details: Record<string, AssetTypeDetail>;
}

export function readSaved(
  store: KeyValueStore,
  key: string,
): SavedTypes | null {
  let raw: string | null;
  try {
    raw = store.getItem(SAVED_PREFIX + key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as { view?: unknown; details?: unknown };
    const view = parseAssetTypesView(value.view);
    const details: Record<string, AssetTypeDetail> = {};
    if (typeof value.details === "object" && value.details !== null)
      for (const [id, detail] of Object.entries(value.details)) {
        const parsed = parseAssetTypeDetail(detail);
        if (parsed.type.id === id) details[id] = parsed;
      }
    return { view, details };
  } catch {
    return null;
  }
}

export function writeSaved(
  store: KeyValueStore,
  key: string,
  saved: SavedTypes,
): void {
  try {
    store.setItem(SAVED_PREFIX + key, JSON.stringify(saved));
  } catch {
    // A browser that refuses storage still works online; it just can't read offline.
  }
}

// Load state. Every answer carries the scope it was asked for and a request
// number; only the newest request for the open scope is taken, and a type
// never goes back to an older version than one already shown.

export type ListState =
  | { kind: "loading" }
  | { kind: "failed"; failure: AssetTypesFailure }
  | {
      kind: "loaded";
      view: AssetTypesView;
      /** Read from this browser's saved copy, not yet confirmed by the server. */
      saved: boolean;
      /** The last refresh failed; what is shown is the saved copy. */
      refreshFailed: AssetTypesFailure | null;
    };

export type DetailState =
  | { kind: "loading"; saved: AssetTypeDetail | null }
  | { kind: "failed"; saved: AssetTypeDetail | null }
  | { kind: "loaded"; detail: AssetTypeDetail; saved: boolean };

export interface TypesState {
  key: string;
  list: ListState;
  listSeq: number;
  details: Record<string, DetailState>;
  detailSeq: Record<string, number>;
  /**
   * Hum's newest answer to any list, detail or write request failed to
   * arrive or came back as a server error. Only an answer to a newer
   * request (`reachSeq`) changes it, so a late one never undoes it.
   */
  lost: AssetTypesFailure | null;
  reachSeq: number;
}

export type TypesEvent =
  | { type: "opened"; key: string; saved: SavedTypes | null }
  | { type: "list_requested"; key: string; seq: number }
  | {
      type: "list_answered";
      key: string;
      seq: number;
      result: AssetTypesResult<AssetTypesView>;
    }
  | { type: "detail_requested"; key: string; id: string; seq: number }
  | {
      type: "detail_answered";
      key: string;
      id: string;
      seq: number;
      result: AssetTypesResult<AssetTypeDetail>;
    }
  /** A write's answer, or the server's copy in a version conflict. */
  | { type: "confirmed"; key: string; seq: number; detail: AssetTypeDetail }
  | {
      type: "write_failed";
      key: string;
      seq: number;
      failure: AssetTypesFailure;
    };

export function openTypes(key: string, saved: SavedTypes | null): TypesState {
  const details: Record<string, DetailState> = {};
  for (const [id, detail] of Object.entries(saved?.details ?? {}))
    details[id] = { kind: "loaded", detail, saved: true };
  return {
    key,
    list: saved
      ? { kind: "loaded", view: saved.view, saved: true, refreshFailed: null }
      : { kind: "loading" },
    listSeq: 0,
    details,
    detailSeq: {},
    lost: null,
    reachSeq: 0,
  };
}

const unanswered = (failure: AssetTypesFailure) =>
  failure.error === "no_connection" || failure.error === "server_error";

function observe(
  state: TypesState,
  seq: number,
  result: AssetTypesResult<unknown>,
): TypesState {
  if (seq <= state.reachSeq) return state;
  const lost = !result.ok && unanswered(result.error) ? result.error : null;
  return { ...state, lost, reachSeq: seq };
}

const newer = (incoming: AssetType, shown: AssetType | undefined) =>
  !shown || incoming.version >= shown.version;

/** The server's list, keeping any type already shown at a newer version. */
export function mergeView(
  shown: AssetTypesView | null,
  incoming: AssetTypesView,
): AssetTypesView {
  if (!shown) return incoming;
  const byId = new Map(shown.types.map((t) => [t.id, t]));
  return {
    ...incoming,
    types: incoming.types.map((t) => {
      const was = byId.get(t.id);
      return newer(t, was) || !was ? t : was;
    }),
  };
}

function withType(view: AssetTypesView, detail: AssetTypeDetail) {
  const { type } = detail;
  const at = view.types.findIndex((t) => t.id === type.id);
  const types = [...view.types];
  if (at === -1) types.push(type);
  else if (newer(type, types[at])) types[at] = type;
  else return view;
  return { types: sortTypes(types), mayEdit: detail.mayEdit };
}

export function shownDetail(
  state: DetailState | undefined,
): AssetTypeDetail | null {
  if (!state) return null;
  return state.kind === "loaded" ? state.detail : state.saved;
}

export function typesReducer(state: TypesState, event: TypesEvent): TypesState {
  if (event.type === "opened")
    return event.key === state.key ? state : openTypes(event.key, event.saved);
  if (event.key !== state.key) return state;
  switch (event.type) {
    case "list_requested":
      return {
        ...state,
        listSeq: event.seq,
        list: state.list.kind === "failed" ? { kind: "loading" } : state.list,
      };
    case "list_answered": {
      const seen = observe(state, event.seq, event.result);
      if (event.seq !== state.listSeq) return seen;
      const { list } = state;
      if (event.result.ok)
        return {
          ...seen,
          list: {
            kind: "loaded",
            view: mergeView(
              list.kind === "loaded" ? list.view : null,
              event.result.value,
            ),
            saved: false,
            refreshFailed: null,
          },
        };
      return {
        ...seen,
        list:
          list.kind === "loaded"
            ? { ...list, refreshFailed: event.result.error }
            : { kind: "failed", failure: event.result.error },
      };
    }
    case "detail_requested": {
      const was = state.details[event.id];
      return {
        ...state,
        detailSeq: { ...state.detailSeq, [event.id]: event.seq },
        details:
          was?.kind === "loaded"
            ? state.details
            : {
                ...state.details,
                [event.id]: { kind: "loading", saved: shownDetail(was) },
              },
      };
    }
    case "detail_answered": {
      const seen = observe(state, event.seq, event.result);
      if (event.seq !== state.detailSeq[event.id]) return seen;
      const was = state.details[event.id];
      if (!event.result.ok)
        return was?.kind === "loaded"
          ? seen
          : {
              ...seen,
              details: {
                ...state.details,
                [event.id]: { kind: "failed", saved: shownDetail(was) },
              },
            };
      return confirm(seen, event.result.value);
    }
    case "confirmed":
      return confirm(
        observe(state, event.seq, { ok: true, value: null }),
        event.detail,
      );
    case "write_failed":
      return observe(state, event.seq, { ok: false, error: event.failure });
  }
}

function confirm(state: TypesState, detail: AssetTypeDetail): TypesState {
  const id = detail.type.id;
  const shown = shownDetail(state.details[id]);
  if (shown && !newer(detail.type, shown.type)) return state;
  const { list } = state;
  return {
    ...state,
    details: {
      ...state.details,
      [id]: { kind: "loaded", detail, saved: false },
    },
    list:
      list.kind === "loaded"
        ? { ...list, view: withType(list.view, detail) }
        : list,
  };
}

/** What the browser keeps: only answers the server confirmed. */
export function savedFrom(state: TypesState): SavedTypes | null {
  if (state.list.kind !== "loaded" || state.list.saved) return null;
  const details: Record<string, AssetTypeDetail> = {};
  for (const [id, d] of Object.entries(state.details))
    if (d.kind === "loaded") details[id] = d.detail;
  return { view: state.list.view, details };
}

// The tray

export type TypeFilter = "all" | "starter" | "custom";

export const typeFilters: readonly TypeFilter[] = ["all", "starter", "custom"];

export function sortTypes(types: readonly AssetType[]): AssetType[] {
  return [...types].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
  );
}

export interface TrayRows {
  active: AssetType[];
  /** Archived custom types: only on the Custom filter, under their own heading. */
  archived: AssetType[];
}

export function trayRows(
  types: readonly AssetType[],
  filter: TypeFilter,
  query: string,
): TrayRows {
  const wanted = query.trim().toLocaleLowerCase();
  const matches = (t: AssetType) =>
    wanted === "" || t.name.toLocaleLowerCase().includes(wanted);
  const sorted = sortTypes(types).filter(matches);
  const live = sorted.filter((t) => t.archivedAt === null);
  return {
    active:
      filter === "all"
        ? live
        : live.filter((t) => t.starter === (filter === "starter")),
    archived:
      filter === "custom" ? sorted.filter((t) => t.archivedAt !== null) : [],
  };
}

/** The type the sheet shows: the chosen one while it is listed, else the first listed. */
export function shownTypeId(
  rows: TrayRows,
  chosen: string | null,
): string | null {
  const listed = [...rows.active, ...rows.archived];
  if (chosen !== null && listed.some((t) => t.id === chosen)) return chosen;
  return listed[0]?.id ?? null;
}

export function starterCount(types: readonly AssetType[]): number {
  return types.filter((t) => t.starter).length;
}

/** Why what is shown may be out of date: the list couldn't refresh, or Hum's newest answer to anything failed. */
export function refreshProblem(state: TypesState): AssetTypesFailure | null {
  return state.list.kind === "loaded"
    ? (state.list.refreshFailed ?? state.lost)
    : null;
}

/** The one connectivity decision: the browser is online and Hum confirmed the list and is answering now. */
export function catalogReachable(state: TypesState, online: boolean): boolean {
  return (
    online &&
    state.list.kind === "loaded" &&
    !state.list.saved &&
    refreshProblem(state) === null
  );
}

/** Edit, add, rename, remove, archive and bring back are shown: the server says so and Hum is reachable. */
export function mayChange(state: TypesState, online: boolean): boolean {
  return (
    catalogReachable(state, online) &&
    state.list.kind === "loaded" &&
    state.list.view.mayEdit
  );
}

// Criticality

export interface LevelSummary {
  level: CriticalityLevel;
  setBy: CriticalityQuestion;
  question: string;
  answer: number;
}

export function levelSummary(
  answers: CriticalityAnswers | null,
): LevelSummary | null {
  const level = criticalityLevel(answers);
  const setBy = criticalitySetBy(answers);
  if (!answers || !level || !setBy) return null;
  return {
    level,
    setBy,
    question: criticalityLabels[setBy],
    answer: answers[setBy],
  };
}

export type DraftAnswers = Partial<CriticalityAnswers>;

export function completeAnswers(
  draft: DraftAnswers,
): CriticalityAnswers | null {
  return isCriticalityAnswers(draft) ? draft : null;
}

// Extra field drafts

export interface OptionDraft {
  /** React key: the option's id, or a made-up one for a new choice. */
  key: string;
  id?: string;
  label: string;
}

export interface FieldDraft {
  name: string;
  kind: FieldKind;
  unit: string;
  /** New fields: choices typed in one box, by comma or line. */
  choicesText: string;
  /** Existing Choice fields: one row per offered choice, ids kept. */
  options: OptionDraft[];
  required: boolean;
}

export function fieldDraft(field?: AssetTypeField): FieldDraft {
  return {
    name: field?.name ?? "",
    kind: field?.kind ?? "text",
    unit: field?.unit ?? "",
    choicesText: "",
    options: (field?.options ?? [])
      .filter((o) => !o.removed)
      .map((o) => ({ key: o.id, id: o.id, label: o.label })),
    required: field?.required ?? false,
  };
}

export function parseChoices(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((c) => c.trim())
    .filter((c) => c !== "");
}

/** Choice options as typed. An existing field keeps each row's id; a new field's choices are all new. */
function draftOptions(
  draft: FieldDraft,
  editing: AssetTypeField | undefined,
): AssetTypeOptionInput[] {
  if (editing?.kind === "choice")
    return draft.options.map((o) =>
      o.id === undefined ? { label: o.label } : { id: o.id, label: o.label },
    );
  return parseChoices(draft.choicesText).map((label) => ({ label }));
}

export function fieldInput(
  draft: FieldDraft,
  editing?: AssetTypeField,
): AssetTypeFieldInput {
  return normaliseFieldInput({
    name: draft.name,
    kind: draft.kind,
    required: draft.required,
    unit: draft.unit,
    options: draftOptions(draft, editing),
  });
}

export type DraftSpot = "name" | "choices" | "unit";

export interface DraftProblem {
  spot: DraftSpot;
  message: string;
}

const spotOf = (field: string): DraftSpot | null =>
  field === "field.name"
    ? "name"
    : field === "field.options"
      ? "choices"
      : field === "field.unit"
        ? "unit"
        : null;

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * Every problem with the draft, one per place, so the summary can list them
 * all (54-11). The shared rule `fieldInputProblem` is the last word.
 */
export function fieldProblems(
  draft: FieldDraft,
  type: Pick<AssetType, "name" | "fields">,
  editing?: AssetTypeField,
): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const name = draft.name.trim();
  const taken = type.fields.find(
    (f) => f.id !== editing?.id && same(f.name, name),
  );
  if (name === "")
    problems.push({ spot: "name", message: words.problems.nameBlank });
  else if ([...name].length > MAX_FIELD_NAME_LENGTH)
    problems.push({
      spot: "name",
      message: assetTypeProblemMessages.too_long,
    });
  else if (standardAssetFields.some((f) => same(f, name)))
    problems.push({
      spot: "name",
      message: assetTypeProblemMessages.standard_field,
    });
  else if (taken)
    problems.push({
      spot: "name",
      message: words.problems.nameTaken(taken.name, type.name),
    });
  if (
    draft.kind === "number" &&
    [...draft.unit.trim()].length > MAX_UNIT_LENGTH
  )
    problems.push({
      spot: "unit",
      message: assetTypeProblemMessages.unit_too_long,
    });
  const input = fieldInput(draft, editing);
  if (input.kind === "choice") {
    const labels = (input.options ?? []).map((o) => o.label);
    const repeat = labels.find(
      (l, i) => labels.findIndex((m) => same(m, l)) !== i,
    );
    if (labels.filter((l) => l !== "").length < 2)
      problems.push({ spot: "choices", message: words.problems.choicesFew });
    else if (labels.includes(""))
      problems.push({
        spot: "choices",
        message: assetTypeProblemMessages.option_blank,
      });
    else if (repeat !== undefined)
      problems.push({
        spot: "choices",
        message: words.problems.choicesRepeat(repeat),
      });
  }
  if (problems.length === 0) {
    const last = fieldInputProblem(input, type.fields, editing);
    const spot = last ? spotOf(last.field) : null;
    if (last && spot)
      problems.push({ spot, message: assetTypeProblemMessages[last.problem] });
  }
  return problems;
}

/** The server's word on a field, as a draft problem. */
export function serverDraftProblem(
  field: string,
  problem: keyof typeof assetTypeProblemMessages,
): DraftProblem | null {
  const spot = spotOf(field);
  return spot ? { spot, message: assetTypeProblemMessages[problem] } : null;
}

// Removing a field: the exact outcome on the type page (#70 shows it on assets).

export interface RemovalImpact {
  used: number;
  liveAssetTotal: number | null;
  samples: AssetTypeField["samples"];
  more: number;
}

export function removalImpact(
  field: AssetTypeField,
  type: Pick<AssetType, "totalCount">,
): RemovalImpact {
  const samples = field.samples.slice(0, 3);
  return {
    used: field.usedOn,
    liveAssetTotal: field.usedOn <= type.totalCount ? type.totalCount : null,
    samples,
    more: Math.max(0, field.usedOn - samples.length),
  };
}

export function usedOnText(used: number, total: number): string {
  return used <= total ? words.usedOn(used, total) : words.number(used);
}

// Drawings

export function drawingName(id: string | null): string | null {
  return id === null ? null : (drawingLabel(id) ?? null);
}

// Activity

export interface ActivityLine {
  title: string;
  detail: string | null;
}

type Columns = Record<string, unknown>;

const columns = (value: unknown): Columns =>
  typeof value === "object" && value !== null ? (value as Columns) : {};

const text = (value: unknown) => (typeof value === "string" ? value : "");

function levelText(value: unknown): string {
  const answers = isCriticalityAnswers(value) ? value : null;
  const level = criticalityLevel(answers);
  return level ? words.crit(level) : words.notScored;
}

const kindText = (value: unknown) =>
  typeof value === "string" && value in fieldKindLabels
    ? fieldKindLabels[value as FieldKind]
    : text(value);

const offered = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((o) => {
        const c = columns(o);
        return typeof c.label === "string" && !c.removedAt && !c.removed
          ? [c.label]
          : [];
      })
    : [];

function fieldEdits(before: Columns, after: Columns): string[] {
  const c = words.activityField;
  const edits: string[] = [];
  if (text(before.name) !== text(after.name))
    edits.push(words.activityChange(text(before.name), text(after.name)));
  if (before.kind !== after.kind)
    edits.push(
      c.kind(words.activityChange(kindText(before.kind), kindText(after.kind))),
    );
  if (text(before.unit) !== text(after.unit))
    edits.push(
      c.unit(
        words.activityChange(
          text(before.unit) || c.none,
          text(after.unit) || c.none,
        ),
      ),
    );
  if (Boolean(before.required) !== Boolean(after.required))
    edits.push(
      words.activityChange(
        before.required ? words.required : words.optional,
        after.required ? words.required : words.optional,
      ),
    );
  const was = offered(before.options);
  const now = offered(after.options);
  if (was.join("\n") !== now.join("\n"))
    edits.push(
      c.choices(
        words.activityChange(
          words.choicesList(was) || c.none,
          words.choicesList(now) || c.none,
        ),
      ),
    );
  return edits;
}

export function activityLine(entry: AssetTypeActivity): ActivityLine {
  const before = columns(entry.before);
  const after = columns(entry.after);
  const a = words.activityActions;
  const fieldName =
    text(entry.action === "edit-field" ? before.name : after.name) ||
    words.thisField;
  switch (entry.action) {
    case "create":
      return { title: a.created, detail: null };
    case "edit-type": {
      const named =
        typeof before.name === "string" &&
        typeof after.name === "string" &&
        before.name !== after.name;
      const drew = "drawing" in after && before.drawing !== after.drawing;
      if (named)
        return {
          title: a.renamed,
          detail: words.activityChange(
            before.name as string,
            after.name as string,
          ),
        };
      if (drew)
        return {
          title: a.drawing,
          detail: words.activityChange(
            drawingName(before.drawing as string | null) ?? words.fallbackName,
            drawingName(after.drawing as string | null) ?? words.fallbackName,
          ),
        };
      return { title: a.edited, detail: null };
    }
    case "set-defaults":
      return {
        title: a.defaults,
        detail: words.activityChange(
          levelText(before.defaults),
          levelText(after.defaults),
        ),
      };
    case "add-field":
      return { title: a.fieldAdded(fieldName), detail: null };
    case "edit-field": {
      const edits = fieldEdits(before, after);
      return {
        title: a.fieldEdited(fieldName),
        detail: edits.length > 0 ? edits.join(" · ") : null,
      };
    }
    case "move-field": {
      const order = Array.isArray(entry.after)
        ? entry.after.filter((n): n is string => typeof n === "string")
        : [];
      return {
        title: a.fieldsReordered,
        detail: order.length > 0 ? words.activityOrder(order) : null,
      };
    }
    case "remove-field":
      return {
        title: a.fieldRemoved(fieldName),
        detail: words.activityValuesKept,
      };
    case "archive":
      return { title: a.archived, detail: null };
    case "restore":
      return { title: a.restored, detail: null };
    case "add-default-pm":
      return { title: a.defaultPmAdded, detail: text(after.title) || null };
    case "edit-default-pm":
      return { title: a.defaultPmEdited, detail: text(after.title) || null };
    case "move-default-pm":
      return { title: a.defaultPmMoved, detail: text(after.title) || null };
    case "remove-default-pm":
      return { title: a.defaultPmRemoved, detail: text(before.title) || null };
    default:
      return { title: a.edited, detail: null };
  }
}

/** The person behind the newest change, and behind the type's creation. */
export function activityPeople(activity: readonly AssetTypeActivity[]) {
  const person = (actor: string | undefined) =>
    actor && !actor.startsWith("system:") ? actor : null;
  return {
    lastBy: person(activity[0]?.actor),
    createdBy: person(activity.find((e) => e.action === "create")?.actor),
    archivedBy: person(activity.find((e) => e.action === "archive")?.actor),
  };
}

export function formatDay(iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export function formatMoment(iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  try {
    const time = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    }).format(at);
    return `${formatDay(iso, timeZone)} · ${time}`;
  } catch {
    return formatDay(iso, timeZone);
  }
}
