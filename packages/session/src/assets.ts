import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type AssetCriticality,
  criticalityByOf,
  criticalityOf,
  criticalitySourceOf,
} from "./asset-criticality.ts";
import {
  type AssetDowntime,
  assetDowntimeOf,
  type CurrentStop,
  type LinkedDowntime,
  linkedDowntimeOf,
} from "./asset-downtime.ts";
import {
  type AssetEvent,
  type AssetReasonProblem,
  parseAssetEvent,
} from "./asset-lifecycle.ts";
import { type MainPhoto, mainPhotoOf } from "./asset-picture.ts";
import {
  type AssetFieldValue,
  type AssetType,
  type AssetTypeField,
  type AssetValueProblem,
  type AssetValues,
  assetValueProblem,
  type CriticalityAnswers,
  isAssetDate,
} from "./asset-types.ts";
import {
  type CodeProblem,
  containsRecordText,
  isCodeProblem,
} from "./labels.ts";
import {
  buildTree,
  type LocationTree,
  type TreeLocation,
} from "./locations.ts";
import {
  type NameplateInput,
  type NameplateLedger,
  parseNameplateLedger,
} from "./nameplate.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import {
  agentMarksOf,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "./work-orders.ts";

export const assetStates = [
  "in_service",
  "out_of_service",
  "in_storage",
  "retired",
] as const;

export type AssetState = (typeof assetStates)[number];

export const assetStateLabels: Record<AssetState, string> = perLanguage(() => ({
  in_service: t("session.assets.assetStateLabels.in_service"),
  out_of_service: t("session.assets.assetStateLabels.out_of_service"),
  in_storage: t("session.assets.assetStateLabels.in_storage"),
  retired: t("session.assets.assetStateLabels.retired"),
}));

/** The states a new asset may start in: never Retired. */
export const creatableAssetStates: readonly AssetState[] = [
  "in_service",
  "out_of_service",
  "in_storage",
];

export function isAssetState(value: unknown): value is AssetState {
  return (assetStates as readonly unknown[]).includes(value);
}

/**
 * What the tree needs of an asset. An `AssetRow` is one; so is a phone's
 * record, whose code is null until it has uploaded and pulled again.
 */
export interface TreeAsset {
  id: string;
  location_id: string;
  /** null: directly in its location. */
  parent_id: string | null;
  name: string;
  code: string | null;
  state: AssetState;
  asset_type_id: string | null;
  /** The asset's own answers; null is Not scored. Left out where a tree doesn't need it. */
  criticality?: CriticalityAnswers | null;
}

/** One live asset of a site, as `GET /api/sites/:siteId/assets` lists it. */
export interface AssetRow extends TreeAsset {
  site_id: string;
  /** AST-0300: unique in the site; the server gives it, a person may edit it (Foundation rule 3). */
  code: string;
  version: number;
  criticality: CriticalityAnswers | null;
  /**
   * The latest stop with a work order this reader can open, a running one
   * first: what version 1 of the API promised (#170).
   */
  downtime?: LinkedDowntime | null;
  /** The latest stop of all, a running one first, with or without a work order (#1734). */
  latest_stop?: CurrentStop | null;
  /** The photo a person picked (#298); null shows the type's icon. Left out by older servers. */
  main_photo?: MainPhoto | null;
  /** At least one reading on this asset is waiting to be checked. */
  has_reading_to_check?: boolean;
  /** Open work orders directly on this asset. Not present on older list responses or a detail. */
  open_work_count?: number;
}

/** What `GET /api/sites/:siteId/assets` answers: every live asset, flat and slim. */
export interface AssetsView {
  assets: AssetRow[];
  /** Whether the person's roles at the site let them add and edit assets. */
  may_edit: boolean;
  /** Move assets and change their state (the role table's row). */
  may_move: boolean;
  /** Retire and restore assets: Manager or Admin. */
  may_retire: boolean;
  /** Score criticality (the role table's row). */
  may_score: boolean;
  /** Moves of the last 7 days, newest first: the `Moved out` groups and arrival notes. */
  recent_moves: AssetEvent[];
}

/** The nameplate every asset has (Foundation rule 12). Blank is null. */
export interface Nameplate {
  make: string | null;
  model: string | null;
  serial_number: string | null;
  /** YYYY-MM-DD. */
  installed_on: string | null;
}

export const nameplateFields = [
  "make",
  "model",
  "serial_number",
  "installed_on",
] as const satisfies readonly (keyof Nameplate)[];

export type NameplateField = (typeof nameplateFields)[number];

/** `GET /api/assets/:id` and the answer to every write: the asset page. */
export interface AssetDetail extends AssetRow, Nameplate, AssetCriticality {
  /** Extra-field values by field id (Choice: the option id). */
  field_values: AssetValues;
  /** ISO 8601. */
  created_at: string;
  /** The person's name, or the system actor (`system:migration`). */
  created_by: string;
  /** ISO 8601. */
  updated_at: string;
  /** Whether this person may edit it now (their roles, and not Retired). */
  may_edit: boolean;
  /** Move it and change its state now (their roles, and not Retired). */
  may_move: boolean;
  /** Retire it (when in use) or restore it (when Retired): their roles. */
  may_retire: boolean;
  /** Score its criticality now (their roles, and not Retired). */
  may_score: boolean;
  /** Which fields Hum drafted from a nameplate photo, and what became of each; null for any other add. */
  nameplate_ai?: NameplateLedger | null;
  /** Fields whose value came from a confirmed agent proposal (#575); on the page and a person's edit. */
  agent_fields?: WorkOrderAgentField[];
  /** Fields an outside agent wrote under a grant (#575). */
  agent_grant_fields?: WorkOrderGrantField[];
}

/**
 * `POST /api/sites/:siteId/assets`. `id` makes a retried request safe. The
 * code is the server's; `state` defaults to In service and is never Retired.
 */
export interface NewAsset extends Nameplate {
  id?: string;
  name: string;
  location_id: string;
  parent_id: string | null;
  asset_type_id: string | null;
  state?: AssetState;
  field_values: AssetValues;
}

/**
 * The create body the API takes: a `NewAsset`, and the nameplate reading its
 * values were checked against (#178). Phone sync carries the same reference beside its record fields.
 */
export interface NewAssetRequest extends NewAsset {
  nameplate?: NameplateInput;
}

/**
 * `PATCH /api/assets/:id`: the asset's own fields. Location, parent and
 * state change only through an `AssetCommand`, never here. A changed
 * type sends the new type's values; unchanged and removed fields keep theirs.
 */
export interface AssetChanges extends Partial<Nameplate> {
  name?: string;
  /** Normalised by the server (`normaliseCode`). */
  code?: string;
  asset_type_id?: string | null;
  field_values?: AssetValues;
  /** Set, change or clear (null) the main photo (#298). */
  main_photo?: MainPhoto | null;
}

export type AssetNameProblem = "blank" | "too_long";
export type NameplateProblem = "too_long" | "bad_date";

/** A write the database refused; the API answers 409 with it. */
export const ASSET_REFUSALS = [
  "asset_location_missing",
  "asset_location_other_site",
  "asset_parent_missing",
  "asset_parent_other_site",
  "asset_parent_other_location",
  "asset_parent_retired",
  "asset_retired",
  "asset_created_retired",
  /** A move under the asset itself or one of its child assets. */
  "asset_move_cycle",
  /** A Retired asset with a child asset still in use. */
  "asset_children_in_use",
  /** A command's `from` no longer matches: someone changed it first. */
  "asset_state_changed",
  "asset_moved",
  /** Retire's `child_ids` aren't the child assets in use now. */
  "asset_children_changed",
  /** Restore of an asset that isn't Retired. */
  "asset_not_retired",
  /** A score's `from` no longer matches the asset's answers: someone scored it first. */
  "asset_criticality_changed",
  "asset_type_archived",
  "asset_type_other_organisation",
  "asset_value_unknown_field",
  "asset_value_field_removed",
  "asset_value_invalid",
  /** Another asset or location at the site has the code. */
  "code_taken",
  /** A create named a nameplate reading this person didn't make at this site (#178). */
  "nameplate_read_not_found",
  /** The main photo isn't a verified work photo or live document image of this asset (#298). */
  "asset_photo_unavailable",
  /** Only a person picks a main photo, never Hum or an agent (#298). */
  "asset_photo_needs_person",
] as const;

export type AssetRefusal = (typeof ASSET_REFUSALS)[number];

export function isAssetRefusal(value: unknown): value is AssetRefusal {
  return (ASSET_REFUSALS as readonly unknown[]).includes(value);
}

/** The `error` of every 4xx answer from the assets API. */
export type AssetError =
  | { error: "invalid"; field: "name"; problem: AssetNameProblem }
  | { error: "invalid"; field: NameplateField; problem: NameplateProblem }
  /** Each extra field the values don't fit, by field id. */
  | {
      error: "invalid";
      field: "field_values";
      problems: Record<string, AssetValueProblem>;
    }
  /** A create that asked for Retired, or any edit that sent a state. */
  | { error: "invalid"; field: "state"; problem: "not_allowed" }
  /** A Retire or Restore with no reason, or any reason over 500 characters. */
  | { error: "invalid"; field: "reason"; problem: AssetReasonProblem }
  /** A create that sent a code (only the server gives one), or an edited code that breaks the rule. */
  | {
      error: "invalid";
      field: "code";
      problem: "server_assigned" | CodeProblem;
    }
  /** A body that is not a JSON object of asset fields. */
  | { error: "bad_request" }
  /** The person's roles at the site don't allow it (Foundation rule 10). */
  | { error: "role_refused" }
  | { error: "not_found" }
  /** A create's id is already another asset, or this one with other fields. */
  | { error: "id_taken" }
  | { error: AssetRefusal }
  | { error: "signed_out" }
  | { error: "session_ended" };

export const MAX_ASSET_NAME_LENGTH = 200;
export const MAX_NAMEPLATE_LENGTH = 200;

/** The database's rule: required, at most 200 characters once trimmed. */
export function assetNameProblem(name: string): AssetNameProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  if ([...trimmed].length > MAX_ASSET_NAME_LENGTH) return "too_long";
  return null;
}

/** A nameplate entry as typed; blank is fine. */
export function nameplateProblem(
  field: NameplateField,
  text: string,
): NameplateProblem | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (field === "installed_on") return isAssetDate(trimmed) ? null : "bad_date";
  return [...trimmed].length > MAX_NAMEPLATE_LENGTH ? "too_long" : null;
}

/** The stored value of a nameplate entry: trimmed, and null when blank. */
export function nameplateValue(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * How a form holds one extra field: text, number and date as typed, a Choice
 * as its option id, Yes or No as "true" or "false". "" is blank.
 */
export type FieldDraft = string;

/** A saved value as a form shows it to edit. */
export function fieldDraftOf(value: AssetFieldValue | undefined): FieldDraft {
  return value === undefined ? "" : String(value);
}

/** Reads a form's draft as the value the database stores, or undefined when blank. */
export function fieldValueOf(
  field: Pick<AssetTypeField, "kind">,
  draft: FieldDraft,
): AssetFieldValue | undefined | { wrong: true } {
  const text = draft.trim();
  if (text === "") return undefined;
  switch (field.kind) {
    case "number": {
      if (
        !/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(
          text,
        )
      )
        return { wrong: true };
      const n = Number(text.replace(/,/g, ""));
      return Number.isFinite(n) ? n : { wrong: true };
    }
    case "boolean":
      return text === "true"
        ? true
        : text === "false"
          ? false
          : { wrong: true };
    case "text":
      return draft.trim();
    default:
      return text;
  }
}

/**
 * Reads a form's extra fields against the chosen type. `saved` is what the
 * asset holds now with this type ({} on a new asset or a changed type): an
 * unchanged value stands even if its field or option has since been removed
 * (the database keeps it, #69), and removed fields are never sent.
 */
export function readFieldDrafts(
  type: Pick<AssetType, "fields">,
  drafts: Readonly<Record<string, FieldDraft>>,
  saved: AssetValues,
): { values: AssetValues; problems: Record<string, AssetValueProblem> } {
  const values: AssetValues = {};
  const problems: Record<string, AssetValueProblem> = {};
  for (const field of type.fields) {
    const draft = drafts[field.id] ?? fieldDraftOf(saved[field.id]);
    const value = fieldValueOf(field, draft);
    if (typeof value === "object") {
      problems[field.id] = "wrong_kind";
      continue;
    }
    if (value !== undefined && saved[field.id] === value) {
      values[field.id] = value;
      continue;
    }
    const problem = assetValueProblem(field, value);
    if (problem) problems[field.id] = problem;
    else if (value !== undefined) values[field.id] = value;
  }
  return { values, problems };
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

function nullableStr(value: unknown, path: string): string | null {
  return value === null ? null : str(value, path);
}

function state(value: unknown, path: string): AssetState {
  if (!isAssetState(value))
    throw new SessionViewError(`${path} is not an asset state`);
  return value;
}

/** Reads one asset of the assets list from JSON, or throws SessionViewError. */
export function parseAssetRow(body: unknown, path = "asset"): AssetRow {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  const criticality = criticalityOf(body.criticality);
  if (body.criticality !== null && !criticality)
    throw new SessionViewError(
      `${path}.criticality is not criticality answers`,
    );
  return {
    id: str(body.id, `${path}.id`),
    site_id: str(body.site_id, `${path}.site_id`),
    location_id: str(body.location_id, `${path}.location_id`),
    parent_id: nullableStr(body.parent_id, `${path}.parent_id`),
    name: str(body.name, `${path}.name`),
    code: str(body.code, `${path}.code`),
    state: state(body.state, `${path}.state`),
    asset_type_id: nullableStr(body.asset_type_id, `${path}.asset_type_id`),
    version: count(body.version, `${path}.version`),
    criticality,
    ...(body.downtime !== undefined
      ? { downtime: linkedDowntimeOf(body.downtime) }
      : {}),
    ...(body.latest_stop !== undefined
      ? { latest_stop: assetDowntimeOf(body.latest_stop) }
      : {}),
    ...(body.main_photo !== undefined
      ? { main_photo: mainPhotoOf(body.main_photo) }
      : {}),
    ...(body.open_work_count !== undefined
      ? {
          open_work_count: count(
            body.open_work_count,
            `${path}.open_work_count`,
          ),
        }
      : {}),
    ...(body.has_reading_to_check !== undefined
      ? {
          has_reading_to_check: bool(
            body.has_reading_to_check,
            `${path}.has_reading_to_check`,
          ),
        }
      : {}),
  };
}

/** Reads `GET /api/sites/:siteId/assets` from JSON, or throws SessionViewError. */
export function parseAssetsView(body: unknown): AssetsView {
  if (!isObject(body)) throw new SessionViewError("assets is not an object");
  if (!Array.isArray(body.assets))
    throw new SessionViewError("assets is not a list");
  if (!Array.isArray(body.recent_moves))
    throw new SessionViewError("recent_moves is not a list");
  return {
    assets: body.assets.map((row, i) => parseAssetRow(row, `assets[${i}]`)),
    may_edit: bool(body.may_edit, "may_edit"),
    may_move: bool(body.may_move, "may_move"),
    may_retire: bool(body.may_retire, "may_retire"),
    may_score: bool(body.may_score, "may_score"),
    recent_moves: body.recent_moves.map((e, i) =>
      parseAssetEvent(e, `recent_moves[${i}]`),
    ),
  };
}

/** The saved values of a record or answer: anything that isn't one is dropped. */
export function assetValuesOf(value: unknown): AssetValues {
  if (!isObject(value)) return {};
  const out: AssetValues = {};
  for (const [key, v] of Object.entries(value))
    if (
      typeof v === "string" ||
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v))
    )
      out[key] = v;
  return out;
}

/** Reads an asset page from JSON, or throws SessionViewError. */
export function parseAssetDetail(body: unknown, path = "asset"): AssetDetail {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  if (!isObject(body.field_values))
    throw new SessionViewError(`${path}.field_values is not an object`);
  return {
    ...parseAssetRow(body, path),
    make: nullableStr(body.make, `${path}.make`),
    model: nullableStr(body.model, `${path}.model`),
    serial_number: nullableStr(body.serial_number, `${path}.serial_number`),
    installed_on: nullableStr(body.installed_on, `${path}.installed_on`),
    field_values: assetValuesOf(body.field_values),
    criticality_source: criticalitySourceOf(body.criticality_source),
    criticality_by: criticalityByOf(body.criticality_by),
    created_at: str(body.created_at, `${path}.created_at`),
    created_by: str(body.created_by, `${path}.created_by`),
    updated_at: str(body.updated_at, `${path}.updated_at`),
    may_edit: bool(body.may_edit, `${path}.may_edit`),
    may_move: bool(body.may_move, `${path}.may_move`),
    may_retire: bool(body.may_retire, `${path}.may_retire`),
    may_score: bool(body.may_score, `${path}.may_score`),
    nameplate_ai: parseNameplateLedger(body.nameplate_ai),
    ...marksOf(body, path),
  };
}

function marksOf(body: Record<string, unknown>, path: string) {
  const marks = agentMarksOf(body);
  if (!marks) throw new SessionViewError(`${path} has off-shape agent marks`);
  return marks;
}

const VALUE_PROBLEMS: readonly AssetValueProblem[] = [
  "required",
  "wrong_kind",
  "too_long",
  "bad_date",
  "not_offered",
];

/** Reads the `error` of a 4xx answer, or null when it isn't one of ours. */
export function parseAssetError(body: unknown): AssetError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  const { error } = body;
  switch (error) {
    case "bad_request":
    case "role_refused":
    case "not_found":
    case "id_taken":
    case "signed_out":
    case "session_ended":
      return { error };
    case "invalid": {
      const { field, problem } = body;
      if (field === "name" && (problem === "blank" || problem === "too_long"))
        return { error, field, problem };
      if (
        (nameplateFields as readonly unknown[]).includes(field) &&
        (problem === "too_long" || problem === "bad_date")
      )
        return { error, field: field as NameplateField, problem };
      if (field === "state" && problem === "not_allowed")
        return { error, field, problem };
      if (
        field === "code" &&
        (problem === "server_assigned" || isCodeProblem(problem))
      )
        return { error, field, problem };
      if (field === "reason" && (problem === "blank" || problem === "too_long"))
        return { error, field, problem };
      if (field === "field_values" && isObject(body.problems)) {
        const problems: Record<string, AssetValueProblem> = {};
        for (const [id, p] of Object.entries(body.problems)) {
          const known = VALUE_PROBLEMS.find((v) => v === p);
          if (!known) return null;
          problems[id] = known;
        }
        return { error, field, problems };
      }
      return null;
    }
    default:
      return isAssetRefusal(error) ? { error } : null;
  }
}

/** An asset in a phone's store (a `LocalRecord` of the "asset" table). */
export function assetFromRecord(record: {
  id: string;
  data: Record<string, unknown>;
}): TreeAsset &
  Nameplate &
  AssetCriticality & {
    field_values: AssetValues;
    main_photo: MainPhoto | null;
  } {
  const d = record.data;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    id: record.id,
    location_id: text(d.location_id) ?? "",
    parent_id: text(d.parent_id),
    name: text(d.name) ?? "",
    code: text(d.code),
    state: isAssetState(d.state) ? d.state : "in_service",
    asset_type_id: text(d.asset_type_id),
    make: text(d.make),
    model: text(d.model),
    serial_number: text(d.serial_number),
    installed_on: text(d.installed_on),
    field_values: assetValuesOf(d.field_values),
    criticality: criticalityOf(d.criticality),
    criticality_source: criticalitySourceOf(d.criticality_source),
    criticality_by: criticalityByOf(d.criticality_by),
    main_photo: mainPhotoOf(d.main_photo),
  };
}

/** A parent an asset form offers: an asset in the chosen location, indented by depth. */
export interface ParentChoice<A extends TreeAsset = TreeAsset> {
  asset: A;
  /** 0 for an asset directly in the location. */
  depth: number;
}

/** A search hit: the asset, its parent assets and its location's path, root first. */
export interface AssetHit<
  A extends TreeAsset = TreeAsset,
  L extends TreeLocation = TreeLocation,
> {
  asset: A;
  parents: A[];
  locations: L[];
}

export interface AssetTree<
  A extends TreeAsset = TreeAsset,
  L extends TreeLocation = TreeLocation,
> {
  locations: LocationTree<L>;
  get(id: string): A | undefined;
  /** Child assets, by code (queued ones last, by name). */
  children(assetId: string): readonly A[];
  /** Assets directly in the location, with no parent asset there. */
  roots(locationId: string): readonly A[];
  /** Parent assets, root first, without the asset itself. */
  parents(id: string): A[];
  /** The asset's location and that location's ancestors, root first. */
  locationPath(id: string): L[];
  /** 0 for an asset directly in its location. */
  depth(id: string): number;
  /** Child assets at any depth. */
  countBelow(id: string): number;
  /** Assets in the location and every location inside it. */
  countIn(locationId: string): number;
  /** Every asset in the location, in tree order: what a parent picker offers. */
  parentChoices(locationId: string): ParentChoice<A>[];
  /** Name or code containing every word of `query`, by code, at most `limit`. */
  search(query: string, limit: number): AssetHit<A, L>[];
}

const naturalOrder = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/**
 * Indexes a site's assets once, in the site's locations. Rows from a phone's
 * store can be broken (a parent refused while its child waits, a location
 * missing): an asset whose parent is missing or in another location sits
 * directly in its location, and one whose location is missing is left out
 * of the tree but still found by `get`.
 */
export function buildAssetTree<A extends TreeAsset, L extends TreeLocation>(
  locationRows: readonly L[],
  assetRows: readonly A[],
): AssetTree<A, L> {
  const locations = buildTree(locationRows);
  const byId = new Map(assetRows.map((a) => [a.id, a]));
  const placed = assetRows.filter((a) => locations.get(a.location_id));
  const nodes = buildTree(
    placed.map((a) => {
      const parent = a.parent_id === null ? undefined : byId.get(a.parent_id);
      return {
        id: a.id,
        name: a.name,
        code: a.code,
        parent_id:
          parent && parent.location_id === a.location_id ? parent.id : null,
      };
    }),
  );
  const asAsset = (node: TreeLocation) => byId.get(node.id) as A;

  const rootsByLocation = new Map<string, A[]>();
  for (const node of nodes.children(null)) {
    const asset = asAsset(node);
    const list = rootsByLocation.get(asset.location_id);
    if (list) list.push(asset);
    else rootsByLocation.set(asset.location_id, [asset]);
  }

  let totals: Map<string, number> | undefined;
  const countIn = (locationId: string): number => {
    if (!totals) {
      totals = new Map();
      for (const asset of placed)
        totals.set(asset.location_id, (totals.get(asset.location_id) ?? 0) + 1);
      const places: Array<{ id: string; parent: string | null }> = locations
        .children(null)
        .map(({ id }) => ({ id, parent: null }));
      for (const { id } of places) {
        for (const child of locations.children(id))
          places.push({ id: child.id, parent: id });
      }
      for (const { id, parent } of places.reverse()) {
        if (parent === null) continue;
        totals.set(parent, (totals.get(parent) ?? 0) + (totals.get(id) ?? 0));
      }
    }
    return totals.get(locationId) ?? 0;
  };

  const inLocationOrder = (locationId: string): ParentChoice<A>[] => {
    const out: ParentChoice<A>[] = [];
    const stack = [...(rootsByLocation.get(locationId) ?? [])]
      .reverse()
      .map((asset) => ({ asset, depth: 0 }));
    for (let next = stack.pop(); next; next = stack.pop()) {
      out.push(next);
      for (const child of [...nodes.children(next.asset.id)].reverse())
        stack.push({ asset: asAsset(child), depth: next.depth + 1 });
    }
    return out;
  };

  const locationPath = (id: string): L[] => {
    const asset = byId.get(id);
    const place = asset && locations.get(asset.location_id);
    return place ? [...locations.path(place.id), place] : [];
  };
  const parents = (id: string) => nodes.path(id).map(asAsset);
  let byCode: A[] | undefined;

  return {
    locations,
    get: (id) => byId.get(id),
    children: (id) => nodes.children(id).map(asAsset),
    roots: (locationId) => rootsByLocation.get(locationId) ?? [],
    parents,
    locationPath,
    depth: (id) => nodes.depth(id),
    countBelow: (id) => nodes.countBelow(id),
    countIn,
    parentChoices: inLocationOrder,
    search(query, limit) {
      const words = query.trim().toLocaleLowerCase().split(/\s+/);
      if (words[0] === "") return [];
      const hits: AssetHit<A, L>[] = [];
      byCode ??= [...placed].sort(
        (a, b) =>
          (a.code === null ? 1 : 0) - (b.code === null ? 1 : 0) ||
          naturalOrder.compare(a.code ?? "", b.code ?? "") ||
          naturalOrder.compare(a.name, b.name),
      );
      for (const asset of byCode) {
        const text = `${asset.name} ${asset.code ?? ""}`;
        if (!words.every((w) => containsRecordText(text, w))) continue;
        hits.push({
          asset,
          parents: parents(asset.id),
          locations: locationPath(asset.id),
        });
        if (hits.length >= limit) break;
      }
      return hits;
    },
  };
}
