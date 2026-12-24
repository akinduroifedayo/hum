import {
  buildTree,
  containsRecordText,
  type LocationChanges,
  type LocationNameProblem,
  type LocationRow,
  type LocationsView,
  type LocationTree,
  locationNameProblem,
  type NewLocation,
} from "@hum/session";
import type { LocationsFailure, LocationsResult } from "./locations-api.ts";

/** A row of the tree: a location's id, or null for the site at the root. */
export type NodeId = string | null;

export type Tree = LocationTree<LocationRow>;

/** At most this many matches are drawn; the rest wait for a narrower query. */
export const MATCH_LIMIT = 200;

export type Load =
  | { kind: "loading" }
  | { kind: "failed"; failure: LocationsFailure }
  | {
      kind: "loaded";
      rows: readonly LocationRow[];
      tree: Tree;
      /** The server's word and the person's role both allow adding, renaming and moving. */
      mayEdit: boolean;
    };

/** What a search shows: the matches (capped) and every ancestor that leads to one. */
export interface Search {
  query: string;
  shown: ReadonlySet<string>;
  matched: ReadonlySet<string>;
  /** Every match in the site, including those past MATCH_LIMIT. */
  total: number;
}

export type DraftProblem =
  | { kind: "name"; problem: LocationNameProblem }
  | { kind: "no_connection" }
  | { kind: "server_error" }
  /** The move would put the location inside itself (someone moved things meanwhile). */
  | { kind: "cycle" };

type Draft = { problem: DraftProblem | null; phase: "editing" | "saving" };

export type Edit =
  | { kind: "none" }
  /** `id` is made when the draft opens, so a retried create is the same create. */
  | ({ kind: "adding"; id: string; parent: NodeId; name: string } & Draft)
  | ({ kind: "renaming"; id: string; name: string } & Draft)
  | ({
      kind: "moving";
      id: string;
      query: string;
      /** The place picked in the dialog; null until one is. */
      choice: { parent: NodeId } | null;
    } & Draft);

export type Notice =
  | { kind: "role_refused" }
  | { kind: "changed_elsewhere"; what: "parent" | "location" };

export interface LocationsState {
  siteId: string;
  siteVisit: number;
  load: Load;
  /** Bumped to ask for the list again; the screen fetches on each change. */
  loadCount: number;
  selected: NodeId;
  expanded: ReadonlySet<NodeId>;
  query: string;
  search: Search | null;
  edit: Edit;
  notice: Notice | null;
}

export type TreeKey =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End";

export type LocationsEvent =
  | { type: "site_opened"; siteId: string }
  | {
      type: "list_answered";
      siteId: string;
      result: LocationsResult<LocationsView>;
      /** The person's role at the site allows editing (`can(role, ...)`). */
      roleMayEdit: boolean;
    }
  | { type: "reload" }
  /** A Back or Forward to place `id` (#768): read again before any place shows. */
  | { type: "replayed"; id: NodeId }
  | { type: "selected"; id: NodeId }
  | { type: "toggled"; id: NodeId }
  | { type: "revealed"; ids: readonly NodeId[] }
  | { type: "tree_key"; key: TreeKey }
  | { type: "query_changed"; query: string }
  | { type: "add_started"; parent: NodeId; id: string }
  | { type: "rename_started"; id: string }
  | { type: "move_started"; id: string }
  | { type: "draft_edited"; name: string }
  | { type: "move_query_changed"; query: string }
  | { type: "move_chosen"; parent: NodeId }
  | { type: "submitted"; online: boolean }
  | {
      type: "write_answered";
      siteVisit: number;
      result: LocationsResult<LocationRow>;
    }
  | { type: "cancelled" }
  | { type: "notice_dismissed" }
  | { type: "reconnected" };

export function openLocations(siteId: string, siteVisit = 0): LocationsState {
  return {
    siteId,
    siteVisit,
    load: { kind: "loading" },
    loadCount: 0,
    selected: null,
    expanded: new Set([null]),
    query: "",
    search: null,
    edit: { kind: "none" },
    notice: null,
  };
}

const none: Edit = { kind: "none" };

/** A location (or the site) matches when its name or code holds the query, any case. */
export function matches(
  row: { name: string; code: string | null },
  query: string,
): boolean {
  return (
    containsRecordText(row.name, query) ||
    containsRecordText(row.code ?? "", query)
  );
}

function treeOrder(tree: Tree, visit: (row: LocationRow) => void): void {
  const stack = [...tree.children(null)].reverse();
  for (let row = stack.pop(); row; row = stack.pop()) {
    visit(row);
    const kids = tree.children(row.id);
    for (let i = kids.length - 1; i >= 0; i--)
      stack.push(kids[i] as LocationRow);
  }
}

export function searchTree(tree: Tree, query: string): Search | null {
  const q = query.trim();
  if (q === "") return null;
  const shown = new Set<string>();
  const matched = new Set<string>();
  let total = 0;
  treeOrder(tree, (row) => {
    if (!matches(row, q)) return;
    total++;
    if (matched.size >= MATCH_LIMIT) return;
    matched.add(row.id);
    shown.add(row.id);
    for (const a of tree.path(row.id)) shown.add(a.id);
  });
  return { query: q, shown, matched, total };
}

export interface TreeRow {
  id: NodeId;
  name: string;
  code: string | null;
  /** 0 for the site, 1 for a location directly under it. */
  depth: number;
  hasChildren: boolean;
  open: boolean;
  /** Under a search: this row holds the query (the others lead to a match). */
  match: boolean;
}

/**
 * The rows the tray draws, top to bottom: only open branches (or, under a
 * search, only the branches that lead to a match), so a large site costs
 * what is on screen, not what is in the site.
 */
export function visibleRows(
  state: LocationsState,
  siteName: string,
): TreeRow[] {
  if (state.load.kind !== "loaded") return [];
  const { tree } = state.load;
  const { search, expanded } = state;
  const kidsOf = (id: NodeId): readonly LocationRow[] => {
    const all = tree.children(id);
    return search ? all.filter((r) => search.shown.has(r.id)) : all;
  };
  const isOpen = (id: NodeId) => search !== null || expanded.has(id);

  const rootKids = kidsOf(null);
  if (search && rootKids.length === 0) return [];
  const rows: TreeRow[] = [
    {
      id: null,
      name: siteName,
      code: null,
      depth: 0,
      hasChildren: tree.children(null).length > 0,
      open: isOpen(null),
      match: false,
    },
  ];
  if (!isOpen(null)) return rows;
  const stack = [...rootKids].reverse().map((row) => ({ row, depth: 1 }));
  for (let next = stack.pop(); next; next = stack.pop()) {
    const { row, depth } = next;
    const kids = kidsOf(row.id);
    const open = isOpen(row.id) && kids.length > 0;
    rows.push({
      id: row.id,
      name: row.name,
      code: row.code,
      depth,
      hasChildren: search ? kids.length > 0 : tree.children(row.id).length > 0,
      open,
      match: search?.matched.has(row.id) ?? false,
    });
    if (open)
      for (let i = kids.length - 1; i >= 0; i--)
        stack.push({ row: kids[i] as LocationRow, depth: depth + 1 });
  }
  return rows;
}

export type MoveBlock = "self" | "inside";

export interface MoveRow {
  parent: NodeId;
  name: string;
  code: string | null;
  indent: number;
  /** Why it can't be picked: the location itself, or a place inside it. */
  blocked: MoveBlock | null;
  here: boolean;
}

/**
 * The move dialog's places. With no query: the site, the places directly
 * under it, and the branches leading to where the location is now and to
 * the place picked; picking a place shows what is inside it. With a query:
 * every place whose name or code holds it.
 */
export function moveRows(
  tree: Tree,
  siteName: string,
  movingId: string,
  choice: NodeId | undefined,
  query: string,
): MoveRow[] {
  const current = tree.path(movingId).at(-1)?.id ?? null;
  const row = (r: LocationRow, indent: number): MoveRow => ({
    parent: r.id,
    name: r.name,
    code: r.code,
    indent,
    blocked:
      r.id === movingId
        ? "self"
        : tree.canMoveTo(movingId, r.id)
          ? null
          : "inside",
    here: r.id === current,
  });
  const site: MoveRow = {
    parent: null,
    name: siteName,
    code: null,
    indent: 0,
    blocked: null,
    here: current === null,
  };

  if (query.trim() !== "") {
    const out: MoveRow[] = matches({ name: siteName, code: null }, query)
      ? [site]
      : [];
    treeOrder(tree, (r) => {
      if (out.length < MATCH_LIMIT && matches(r, query)) out.push(row(r, 1));
    });
    return out;
  }

  const open = new Set<NodeId>([null]);
  for (const a of tree.path(movingId)) open.add(a.id);
  if (choice !== undefined && choice !== null) {
    for (const a of tree.path(choice)) open.add(a.id);
    open.add(choice);
  }
  const out: MoveRow[] = [site];
  const stack = [...tree.children(null)]
    .reverse()
    .map((r) => ({ r, indent: 1 }));
  for (let next = stack.pop(); next; next = stack.pop()) {
    out.push(row(next.r, next.indent));
    if (next.r.id === movingId || !open.has(next.r.id)) continue;
    const kids = tree.children(next.r.id);
    for (let i = kids.length - 1; i >= 0; i--)
      stack.push({ r: kids[i] as LocationRow, indent: next.indent + 1 });
  }
  return out;
}

export type WriteRequest =
  | { kind: "create"; siteId: string; body: NewLocation }
  | { kind: "edit"; id: string; body: LocationChanges };

/** The request a saving draft sends. */
export function writeRequest(state: LocationsState): WriteRequest | null {
  const { edit } = state;
  if (edit.kind === "none" || edit.phase !== "saving") return null;
  switch (edit.kind) {
    case "adding":
      return {
        kind: "create",
        siteId: state.siteId,
        body: { id: edit.id, name: edit.name.trim(), parent_id: edit.parent },
      };
    case "renaming":
      return { kind: "edit", id: edit.id, body: { name: edit.name.trim() } };
    case "moving":
      return {
        kind: "edit",
        id: edit.id,
        body: { parent_id: edit.choice?.parent ?? null },
      };
  }
}

export function saveStarted(
  before: LocationsState,
  after: LocationsState,
): boolean {
  const saving = (s: LocationsState) =>
    s.edit.kind !== "none" && s.edit.phase === "saving";
  return !saving(before) && saving(after);
}

/** The selected node's parent: null for a location under the site and for the site. */
export function parentOf(tree: Tree, id: NodeId): NodeId {
  return id === null ? null : (tree.path(id).at(-1)?.id ?? null);
}

function withTree(
  state: LocationsState,
  rows: readonly LocationRow[],
  mayEdit: boolean,
): LocationsState {
  const tree = buildTree(rows);
  const selected =
    state.selected !== null && tree.get(state.selected) ? state.selected : null;
  const expanded = new Set(
    [...state.expanded].filter((id) => id === null || tree.get(id)),
  );
  for (const a of selected === null ? [] : tree.path(selected))
    expanded.add(a.id);
  expanded.add(null);
  const target = state.edit.kind === "none" ? undefined : state.edit;
  const editGone =
    target !== undefined &&
    ((target.kind !== "adding" && !tree.get(target.id)) ||
      (target.kind === "adding" &&
        target.parent !== null &&
        !tree.get(target.parent)));
  return {
    ...state,
    load: { kind: "loaded", rows, tree, mayEdit },
    selected,
    expanded,
    search: searchTree(tree, state.query),
    edit: editGone ? none : stillPossible(state.edit, tree),
  };
}

/** A move whose picked place is now inside the location drops the pick. */
function stillPossible(edit: Edit, tree: Tree): Edit {
  if (edit.kind !== "moving" || !edit.choice) return edit;
  return tree.canMoveTo(edit.id, edit.choice.parent)
    ? edit
    : { ...edit, choice: null };
}

function setProblem(
  state: LocationsState,
  problem: DraftProblem | null,
): LocationsState {
  if (state.edit.kind === "none") return state;
  return { ...state, edit: { ...state.edit, problem, phase: "editing" } };
}

function answerWrite(
  state: LocationsState,
  result: LocationsResult<LocationRow>,
): LocationsState {
  if (state.load.kind !== "loaded") return state;
  const reload = { ...state, loadCount: state.loadCount + 1 };
  if (result.ok) {
    const row = result.value;
    const { rows, mayEdit } = state.load;
    const known = rows.some((r) => r.id === row.id);
    const next = known
      ? rows.map((r) => (r.id === row.id ? row : r))
      : [...rows, row];
    const opened =
      state.edit.kind === "adding"
        ? new Set([...state.expanded, state.edit.parent])
        : state.expanded;
    return withTree({ ...state, edit: none, expanded: opened }, next, mayEdit);
  }
  const failure = result.error;
  switch (failure.error) {
    case "invalid":
      return failure.field === "name"
        ? setProblem(state, { kind: "name", problem: failure.problem })
        : setProblem(state, { kind: "server_error" });
    case "role_refused":
      return { ...reload, edit: none, notice: { kind: "role_refused" } };
    case "location_cycle":
      return setProblem(reload, { kind: "cycle" });
    case "location_parent_missing":
    case "location_parent_other_site":
      return {
        ...reload,
        edit: none,
        notice: { kind: "changed_elsewhere", what: "parent" },
      };
    case "not_found":
      return {
        ...reload,
        edit: none,
        notice: { kind: "changed_elsewhere", what: "location" },
      };
    case "no_connection":
      return setProblem(state, { kind: "no_connection" });
    case "signed_out":
    case "session_ended":
      return setProblem(state, null);
    default:
      return setProblem(state, { kind: "server_error" });
  }
}

function step(state: LocationsState, key: TreeKey): LocationsState {
  const rows = visibleRows(state, "");
  const at = rows.findIndex((r) => r.id === state.selected);
  const here = rows[at];
  if (!here) return state;
  const select = (row: TreeRow | undefined) =>
    row ? { ...state, selected: row.id } : state;
  switch (key) {
    case "ArrowDown":
      return select(rows[at + 1]);
    case "ArrowUp":
      return select(rows[at - 1]);
    case "Home":
      return select(rows[0]);
    case "End":
      return select(rows.at(-1));
    case "ArrowRight":
      if (!here.hasChildren) return state;
      if (!here.open) return toggle(state, here.id);
      return select(rows[at + 1]);
    case "ArrowLeft":
      if (here.open && state.search === null) return toggle(state, here.id);
      if (here.id === null || state.load.kind !== "loaded") return state;
      return { ...state, selected: parentOf(state.load.tree, here.id) };
  }
}

function toggle(state: LocationsState, id: NodeId): LocationsState {
  if (state.search !== null) return state;
  const expanded = new Set(state.expanded);
  if (expanded.has(id)) expanded.delete(id);
  else expanded.add(id);
  return { ...state, expanded };
}

function submit(state: LocationsState, online: boolean): LocationsState {
  const { edit, load } = state;
  if (edit.kind === "none" || edit.phase === "saving") return state;
  if (load.kind !== "loaded") return state;
  if (edit.kind === "moving") {
    if (!edit.choice || !load.tree.canMoveTo(edit.id, edit.choice.parent))
      return state;
    if (edit.choice.parent === parentOf(load.tree, edit.id))
      return { ...state, edit: none };
  } else {
    const problem = locationNameProblem(edit.name);
    if (problem) return setProblem(state, { kind: "name", problem });
    if (
      edit.kind === "renaming" &&
      edit.name.trim() === load.tree.get(edit.id)?.name
    )
      return { ...state, edit: none };
  }
  if (!online) return setProblem(state, { kind: "no_connection" });
  return { ...state, edit: { ...edit, problem: null, phase: "saving" } };
}

/** One reducer for the tree screen: the tray, the work sheet, the rail and the move dialog. */
export function locationsReducer(
  state: LocationsState,
  event: LocationsEvent,
): LocationsState {
  const { edit, load } = state;
  const busy = edit.kind !== "none" && edit.phase === "saving";
  switch (event.type) {
    case "site_opened":
      return event.siteId === state.siteId
        ? state
        : openLocations(event.siteId, state.siteVisit + 1);
    case "list_answered": {
      if (event.siteId !== state.siteId) return state;
      if (event.result.ok)
        return withTree(
          state,
          event.result.value.locations,
          event.result.value.may_edit && event.roleMayEdit,
        );
      if (load.kind === "loaded") return state;
      return {
        ...state,
        load: { kind: "failed", failure: event.result.error },
      };
    }
    case "reload":
      return {
        ...state,
        loadCount: state.loadCount + 1,
        load: load.kind === "failed" ? { kind: "loading" } : load,
      };
    case "replayed":
      return {
        ...state,
        loadCount: state.loadCount + 1,
        load: { kind: "loading" },
        selected: event.id,
        expanded: state.expanded.has(null)
          ? state.expanded
          : new Set([...state.expanded, null]),
      };
    case "selected":
      return { ...state, selected: event.id };
    case "revealed":
      if (event.ids.every((id) => state.expanded.has(id))) return state;
      return { ...state, expanded: new Set([...state.expanded, ...event.ids]) };
    case "toggled":
      return toggle(state, event.id);
    case "tree_key":
      return step(state, event.key);
    case "query_changed": {
      if (load.kind !== "loaded") return { ...state, query: event.query };
      const search = searchTree(load.tree, event.query);
      if (search || state.selected === null)
        return { ...state, query: event.query, search };
      const expanded = new Set(state.expanded);
      for (const a of load.tree.path(state.selected)) expanded.add(a.id);
      return { ...state, query: event.query, search, expanded };
    }
    case "add_started":
      if (busy || load.kind !== "loaded" || !load.mayEdit) return state;
      return {
        ...state,
        edit: {
          kind: "adding",
          id: event.id,
          parent: event.parent,
          name: "",
          problem: null,
          phase: "editing",
        },
      };
    case "rename_started": {
      if (busy || load.kind !== "loaded" || !load.mayEdit) return state;
      const row = load.tree.get(event.id);
      if (!row) return state;
      return {
        ...state,
        edit: {
          kind: "renaming",
          id: row.id,
          name: row.name,
          problem: null,
          phase: "editing",
        },
      };
    }
    case "move_started":
      if (busy || load.kind !== "loaded" || !load.mayEdit) return state;
      if (!load.tree.get(event.id)) return state;
      return {
        ...state,
        edit: {
          kind: "moving",
          id: event.id,
          query: "",
          choice: null,
          problem: null,
          phase: "editing",
        },
      };
    case "draft_edited":
      if (edit.kind === "none" || edit.kind === "moving" || busy) return state;
      return {
        ...state,
        edit: { ...edit, name: event.name, problem: null },
      };
    case "move_query_changed":
      if (edit.kind !== "moving" || busy) return state;
      return { ...state, edit: { ...edit, query: event.query } };
    case "move_chosen":
      if (edit.kind !== "moving" || busy || load.kind !== "loaded")
        return state;
      if (!load.tree.canMoveTo(edit.id, event.parent)) return state;
      return {
        ...state,
        edit: { ...edit, choice: { parent: event.parent }, problem: null },
      };
    case "submitted":
      return submit(state, event.online);
    case "write_answered":
      if (event.siteVisit !== state.siteVisit || !busy) return state;
      return answerWrite(state, event.result);
    case "cancelled":
      return busy ? state : { ...state, edit: none };
    case "notice_dismissed":
      return { ...state, notice: null };
    case "reconnected":
      return edit.kind !== "none" && edit.problem?.kind === "no_connection"
        ? setProblem(state, null)
        : state;
  }
}

/** How many columns a place's form row spans from the name on: the ones the
 *  place table still shows (locations.css, assets.css). */
export function draftColumns(
  locationsOnly: boolean,
  compact: boolean,
  phone: boolean,
): number {
  if (locationsOnly) return 3;
  return 5 - (compact ? 1 : 0) - (phone ? 1 : 0);
}
