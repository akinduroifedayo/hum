import { perLanguage } from "@hum/i18n";
import { recordText, t } from "@hum/i18n/session";
import { type CodeProblem, isCodeProblem } from "./labels.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import {
  agentMarksOf,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "./work-orders.ts";

/** One live location of a site, as the locations API answers it. */
export interface LocationRow {
  id: string;
  site_id: string;
  /** null: directly under the site. */
  parent_id: string | null;
  name: string;
  /** LOC-0012: unique in the site; the server gives it, a person may edit it (Foundation rule 3). */
  code: string;
  version: number;
  /** ISO 8601. */
  updated_at: string;
  /** Fields whose value came from a confirmed agent proposal (#575); in the list only. */
  agent_fields?: WorkOrderAgentField[];
  /** Fields an outside agent wrote under a grant (#575); in the list only. */
  agent_grant_fields?: WorkOrderGrantField[];
}

/** What `GET /api/sites/:siteId/locations` answers: every live location, flat. */
export interface LocationsView {
  locations: LocationRow[];
  /** Whether the person's roles at the site let them add, rename and move. */
  may_edit: boolean;
}

/** `POST /api/sites/:siteId/locations`. `id` makes a retried request safe. */
export interface NewLocation {
  id?: string;
  name: string;
  parent_id: string | null;
}

/** `PATCH /api/locations/:id`: rename, recode, move, or any of them. */
export interface LocationChanges {
  name?: string;
  /** Normalised by the server (`normaliseCode`); never on a create. */
  code?: string;
  parent_id?: string | null;
}

export type LocationNameProblem = "blank" | "too_long";

/** A create that sent a code (only the server gives one), or an edited code that breaks the rule. */
export type LocationCodeProblem = "server_assigned" | CodeProblem;

/** A move or code edit the database refused; the API answers 409 with it. */
export type TreeRefusal =
  | "location_cycle"
  | "location_parent_missing"
  | "location_parent_other_site"
  /** Another asset or location at the site has the code. */
  | "code_taken";

export const TREE_REFUSALS: readonly TreeRefusal[] = [
  "location_cycle",
  "location_parent_missing",
  "location_parent_other_site",
  "code_taken",
];

/** The `error` of every 4xx answer from the locations API. */
export type LocationError =
  | { error: "invalid"; field: "name"; problem: LocationNameProblem }
  | { error: "invalid"; field: "code"; problem: LocationCodeProblem }
  /** A body that is not a JSON object of location fields. */
  | { error: "bad_request" }
  /** The person's roles at the site don't allow it (Foundation rule 10). */
  | { error: "role_refused" }
  | { error: "not_found" }
  /** A create's id is already another location, or this one with other fields. */
  | { error: "id_taken" }
  | { error: TreeRefusal }
  | { error: "signed_out" }
  | { error: "session_ended" };

export const MAX_LOCATION_NAME_LENGTH = 200;

export const LOCATION_NAME_MESSAGES: Record<LocationNameProblem, string> =
  perLanguage(() => ({
    blank: t("session.locations.LOCATION_NAME_MESSAGES.blank"),
    too_long: t("session.locations.LOCATION_NAME_MESSAGES.too_long"),
  }));

/** The database's rule: required, at most 200 characters once trimmed. */
export function locationNameProblem(name: string): LocationNameProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  if ([...trimmed].length > MAX_LOCATION_NAME_LENGTH) return "too_long";
  return null;
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

/** Reads one location of the locations API from JSON, or throws SessionViewError. */
export function parseLocationRow(
  body: unknown,
  path = "location",
): LocationRow {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  const marks = agentMarksOf(body);
  if (!marks) throw new SessionViewError(`${path} has off-shape agent marks`);
  return {
    ...marks,
    id: str(body.id, `${path}.id`),
    site_id: str(body.site_id, `${path}.site_id`),
    parent_id:
      body.parent_id === null ? null : str(body.parent_id, `${path}.parent_id`),
    name: str(body.name, `${path}.name`),
    code: str(body.code, `${path}.code`),
    version: count(body.version, `${path}.version`),
    updated_at: str(body.updated_at, `${path}.updated_at`),
  };
}

/** Reads `GET /api/sites/:siteId/locations` from JSON, or throws SessionViewError. */
export function parseLocationsView(body: unknown): LocationsView {
  if (!isObject(body)) throw new SessionViewError("locations is not an object");
  if (!Array.isArray(body.locations))
    throw new SessionViewError("locations is not a list");
  if (typeof body.may_edit !== "boolean")
    throw new SessionViewError("may_edit is not true or false");
  return {
    locations: body.locations.map((row, i) =>
      parseLocationRow(row, `locations[${i}]`),
    ),
    may_edit: body.may_edit,
  };
}

/** Reads the `error` of a 4xx answer, or null when it isn't one of ours. */
export function parseLocationError(body: unknown): LocationError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "bad_request":
    case "role_refused":
    case "not_found":
    case "id_taken":
    case "location_cycle":
    case "location_parent_missing":
    case "location_parent_other_site":
    case "code_taken":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "invalid":
      if (
        body.field === "name" &&
        (body.problem === "blank" || body.problem === "too_long")
      )
        return { error: "invalid", field: "name", problem: body.problem };
      if (
        body.field === "code" &&
        (body.problem === "server_assigned" || isCodeProblem(body.problem))
      )
        return { error: "invalid", field: "code", problem: body.problem };
      return null;
    default:
      return null;
  }
}

/**
 * What the tree needs of a location. A `LocationRow` is one; so is a phone's
 * record, whose code is null until it has uploaded and pulled again.
 */
export interface TreeLocation {
  id: string;
  parent_id: string | null;
  name: string;
  code: string | null;
}

/** A location in a phone's store (a `LocalRecord` of the "location" table). */
export function locationFromRecord(record: {
  id: string;
  data: Record<string, unknown>;
}): TreeLocation {
  const { parent_id, name, code } = record.data;
  return {
    id: record.id,
    parent_id: typeof parent_id === "string" ? parent_id : null,
    name: recordText(
      record.data.name_message_key,
      typeof name === "string" ? name : "",
    ),
    code: typeof code === "string" ? code : null,
  };
}

/** A place a location can move to; `parent` null is directly under the site. */
export interface MoveTarget<T extends TreeLocation = TreeLocation> {
  parent: T | null;
  /** 0 for the site, 1 for a location directly under it, and so on. */
  indent: number;
  /** The location is already here ("Now here"). */
  here: boolean;
}

export interface LocationTree<T extends TreeLocation = TreeLocation> {
  get(id: string): T | undefined;
  /** Sorted by name, naturally and ignoring case. null: under the site. */
  children(parentId: string | null): readonly T[];
  /** Ancestors, root first, without the location itself. */
  path(id: string): T[];
  /** 0 for a location directly under the site. */
  depth(id: string): number;
  /** Every location below, in tree order. */
  descendantIds(id: string): string[];
  /** How many locations are below, at any depth. */
  countBelow(id: string): number;
  /** The site and every location in tree order, minus the location and its descendants. */
  moveTargets(id: string): MoveTarget<T>[];
  /** False for the location itself, its descendants and unknown ids. */
  canMoveTo(id: string, newParentId: string | null): boolean;
}

const naturalOrder = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/**
 * Indexes a site's locations once. Rows from a phone's store can be broken
 * (a refused move shown as entered can close a loop, a parent may be
 * missing): a location whose parent is missing sits under the site, and a
 * loop is cut at its lowest id, so every location shows exactly once.
 */
export function buildTree<T extends TreeLocation>(
  rows: readonly T[],
): LocationTree<T> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parentOf = new Map<string, string | null>();
  for (const start of byId.keys()) {
    const trail: string[] = [];
    const onTrail = new Set<string>();
    let id: string | null = start;
    while (id !== null && !parentOf.has(id)) {
      if (onTrail.has(id)) {
        const loop = trail.slice(trail.indexOf(id));
        parentOf.set(loop.sort()[0] as string, null);
        break;
      }
      trail.push(id);
      onTrail.add(id);
      const parent: string | null = byId.get(id)?.parent_id ?? null;
      id = parent !== null && byId.has(parent) ? parent : null;
    }
    for (const t of trail)
      if (!parentOf.has(t)) {
        const parent = byId.get(t)?.parent_id ?? null;
        parentOf.set(t, parent !== null && byId.has(parent) ? parent : null);
      }
  }

  const kids = new Map<string | null, T[]>();
  for (const row of byId.values()) {
    const parent = parentOf.get(row.id) ?? null;
    const list = kids.get(parent);
    if (list) list.push(row);
    else kids.set(parent, [row]);
  }
  for (const list of kids.values())
    list.sort(
      (a, b) =>
        (a.code === null
          ? b.code === null
            ? naturalOrder.compare(a.name, b.name)
            : 1
          : b.code === null
            ? -1
            : naturalOrder.compare(a.code, b.code)) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const children = (parentId: string | null) => kids.get(parentId) ?? [];

  const inTreeOrder = (from: string | null): T[] => {
    const out: T[] = [];
    const stack = [...children(from)].reverse();
    for (let row = stack.pop(); row; row = stack.pop()) {
      out.push(row);
      for (const child of [...children(row.id)].reverse()) stack.push(child);
    }
    return out;
  };

  let measured:
    | { depth: Map<string, number>; below: Map<string, number> }
    | undefined;
  const measure = () => {
    if (measured) return measured;
    const depth = new Map<string, number>();
    const below = new Map<string, number>();
    const order = inTreeOrder(null);
    for (const row of order) {
      const parent = parentOf.get(row.id) ?? null;
      depth.set(row.id, parent === null ? 0 : (depth.get(parent) ?? 0) + 1);
    }
    for (const row of order.reverse()) {
      const own = below.get(row.id) ?? 0;
      below.set(row.id, own);
      const parent = parentOf.get(row.id) ?? null;
      if (parent !== null)
        below.set(parent, (below.get(parent) ?? 0) + own + 1);
    }
    measured = { depth, below };
    return measured;
  };

  const ancestors = (id: string): string[] => {
    const out: string[] = [];
    for (
      let p = parentOf.get(id) ?? null;
      p !== null;
      p = parentOf.get(p) ?? null
    )
      out.push(p);
    return out;
  };

  const canMoveTo = (id: string, newParentId: string | null): boolean => {
    if (!byId.has(id)) return false;
    if (newParentId === null) return true;
    if (!byId.has(newParentId) || newParentId === id) return false;
    return !ancestors(newParentId).includes(id);
  };

  return {
    get: (id) => byId.get(id),
    children,
    path: (id) =>
      ancestors(id)
        .reverse()
        .map((a) => byId.get(a) as T),
    depth: (id) => measure().depth.get(id) ?? 0,
    descendantIds: (id) => inTreeOrder(id).map((row) => row.id),
    countBelow: (id) => measure().below.get(id) ?? 0,
    moveTargets(id) {
      if (!byId.has(id)) return [];
      const current = parentOf.get(id) ?? null;
      const targets: MoveTarget<T>[] = [
        { parent: null, indent: 0, here: current === null },
      ];
      const stack = [...children(null)]
        .reverse()
        .map((row) => ({ row, indent: 1 }));
      for (let next = stack.pop(); next; next = stack.pop()) {
        if (next.row.id === id) continue;
        targets.push({
          parent: next.row,
          indent: next.indent,
          here: next.row.id === current,
        });
        for (const child of [...children(next.row.id)].reverse())
          stack.push({ row: child, indent: next.indent + 1 });
      }
      return targets;
    },
    canMoveTo,
  };
}
