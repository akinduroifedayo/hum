import {
  type AssetChanges,
  type AssetDetail,
  type AssetRow,
  type AssetState,
  type AssetTree,
  type AssetType,
  type AssetValueProblem,
  assetNameProblem,
  assetValueProblemMessages,
  criticalityLevel,
  type FieldDraft,
  type LocationRow,
  mainPhotoPath,
  type NameplateField,
  type NewAsset,
  nameplateFields,
  nameplateProblem,
  nameplateValue,
  readFieldDrafts,
} from "@hum/session";
import type { AssetsFailure } from "./assets-api.ts";
import { assetsCopy as words } from "./assets-copy.ts";
import {
  type Load,
  matches,
  type NodeId,
  type Search,
  type TreeRow,
} from "./locations-model.ts";

export type SiteAssetTree = AssetTree<AssetRow, LocationRow>;

export const photoSrc = (row: AssetRow): string | null =>
  row.main_photo ? mainPhotoPath(row.id, row.main_photo) : null;

export const anyPicture = (
  rows: readonly AssetRow[],
  types: ReadonlyMap<string, AssetType>,
): boolean =>
  rows.some((row) => row.main_photo || types.has(row.asset_type_id ?? ""));

export type RegisterColumn =
  | "code"
  | "name"
  | "state"
  | "criticality"
  | "open_work_count";
export type RegisterFilter =
  | AssetState
  | "all"
  | "readings"
  | "work"
  | "stopped";
export type RegisterSort = { column: RegisterColumn; descending: boolean };
export interface RegisterPlace {
  location: NodeId;
  assetId: string;
  filter: RegisterFilter;
  sort: RegisterSort;
  page: number;
  direct: boolean;
}

/** Work from the asset rows already visible at this site. State and reading
 * alerts are independent, so a flagged asset can still be in service. */
export function assetRegister(
  tree: SiteAssetTree,
  assets: readonly AssetRow[],
  location: NodeId,
  query: string,
  filter: RegisterFilter,
  sort: RegisterSort,
) {
  const counts: Record<RegisterFilter, number> = {
    all: 0,
    in_service: 0,
    out_of_service: 0,
    in_storage: 0,
    retired: 0,
    readings: 0,
    work: 0,
    stopped: 0,
  };
  const rows: AssetRow[] = [];
  for (const row of assets) {
    if (
      location !== null &&
      !tree.locationPath(row.id).some((p) => p.id === location)
    )
      continue;
    if (query && !matches(row, query)) continue;
    counts.all++;
    counts[row.state]++;
    const work = (row.open_work_count ?? 0) > 0;
    const stopped = row.latest_stop?.restarted_at === null;
    if (work) counts.work++;
    if (stopped) counts.stopped++;
    if (row.has_reading_to_check) counts.readings++;
    if (
      filter === "all" ||
      filter === row.state ||
      (filter === "work" && work) ||
      (filter === "stopped" && stopped) ||
      (filter === "readings" && row.has_reading_to_check)
    )
      rows.push(row);
  }
  const compare = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  const value = (row: AssetRow) =>
    sort.column === "criticality"
      ? criticalityLevel(row.criticality)
      : (row[sort.column] ?? null);
  rows.sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (av === null || bv === null) {
      if (av !== bv) return av === null ? 1 : -1;
    } else {
      const result =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : compare.compare(String(av), String(bv));
      if (result) return sort.descending ? -result : result;
    }
    return compare.compare(a.code, b.code) || a.id.localeCompare(b.id);
  });
  return { counts, rows };
}

export interface AssetTreeRow extends TreeRow {
  asset?: AssetRow;
  parent: NodeId;
  count?: number;
}

export interface AssetTreeSearch {
  matches: ReadonlySet<string>;
  shown: ReadonlySet<string>;
  total: number;
}

export function searchAssets(
  tree: SiteAssetTree,
  assets: readonly AssetRow[],
  query: string,
  limit: number,
): AssetTreeSearch {
  const found = new Set<string>();
  const shown = new Set<string>();
  let total = 0;
  for (const asset of assets) {
    if (!matches(asset, query) || !tree.locations.get(asset.location_id))
      continue;
    total++;
    if (found.size >= limit) continue;
    found.add(asset.id);
    let node: AssetRow | undefined = asset;
    let hops = 0;
    while (node && !shown.has(node.id) && hops < assets.length) {
      shown.add(node.id);
      node = node.parent_id === null ? undefined : tree.get(node.parent_id);
      hops++;
    }
    for (const place of tree.locationPath(asset.id)) shown.add(place.id);
  }
  return { matches: found, shown, total };
}

export function assetNavigation({
  tree,
  assets,
  siteName,
  expanded,
  locationSearch,
  assetSearch,
  list,
  counted = true,
}: {
  tree: SiteAssetTree;
  assets: readonly AssetRow[];
  siteName: string;
  expanded: ReadonlySet<NodeId>;
  locationSearch: Search | null;
  assetSearch: AssetTreeSearch | null;
  list: boolean;
  /** The assets are read: until then a place has no count, never 0 (#1354). */
  counted?: boolean;
}): AssetTreeRow[] {
  const search = locationSearch !== null || assetSearch !== null;
  const show = (id: string) =>
    !search || locationSearch?.shown.has(id) || assetSearch?.shown.has(id);
  const match = (id: string) =>
    Boolean(locationSearch?.matched.has(id) || assetSearch?.matches.has(id));

  if (list) {
    const assetRows = assets
      .filter((row) => !search || match(row.id))
      .map(
        (asset): AssetTreeRow => ({
          id: asset.id,
          name: asset.name,
          code: asset.code,
          asset,
          parent: null,
          depth: 0,
          match: search,
          open: false,
          hasChildren: false,
        }),
      );
    if (!search) return assetRows;
    return [
      ...[...(locationSearch?.matched ?? [])].flatMap((id): AssetTreeRow[] => {
        const row = tree.locations.get(id);
        return row
          ? [
              {
                ...row,
                parent: null,
                depth: 0,
                match: true,
                open: false,
                hasChildren: false,
              },
            ]
          : [];
      }),
      ...assetRows,
    ];
  }

  type Entry = {
    id: NodeId;
    parent: NodeId;
    depth: number;
    name: string;
    code: string | null;
    asset?: AssetRow;
  };
  const rows: AssetTreeRow[] = [];
  const stack: Entry[] = [
    { id: null, parent: null, depth: 0, name: siteName, code: null },
  ];
  for (let row = stack.pop(); row; row = stack.pop()) {
    const { id, asset } = row;
    const places = asset ? [] : tree.locations.children(id);
    const equipment = asset
      ? tree.children(asset.id)
      : id === null
        ? []
        : tree.roots(id);
    const visiblePlaces = search ? places.filter((r) => show(r.id)) : places;
    const visibleAssets = search
      ? equipment.filter((r) => show(r.id))
      : equipment;
    const hasChildren = visiblePlaces.length + visibleAssets.length > 0;
    const open = hasChildren && (search || expanded.has(id));
    if (search && id === null && !hasChildren) return [];
    rows.push({
      ...row,
      hasChildren,
      open,
      count:
        asset || !counted
          ? undefined
          : id === null
            ? assets.length
            : tree.countIn(id),
      match: id !== null && match(id),
    });
    if (!open) continue;
    const depth = row.depth + 1;
    for (let i = visibleAssets.length - 1; i >= 0; i--) {
      const child = visibleAssets[i];
      if (child)
        stack.push({
          id: child.id,
          name: child.name,
          code: child.code,
          asset: child,
          parent: id,
          depth,
        });
    }
    for (let i = visiblePlaces.length - 1; i >= 0; i--) {
      const child = visiblePlaces[i];
      if (child) stack.push({ ...child, parent: id, depth });
    }
  }
  return rows;
}

export type AssetFormTarget =
  | { kind: "create"; id: string; locationId: string; parent: AssetRow | null }
  | { kind: "edit"; detail: AssetDetail };

export interface AssetDraft {
  name: string;
  typeId: string;
  locationId: string;
  parentId: string | null;
  state: AssetState;
  nameplate: Record<NameplateField, string>;
  fields: Record<string, FieldDraft>;
}

export type AssetProblems = Record<string, string>;

export function openAssetDraft(target: AssetFormTarget): AssetDraft {
  const detail = target.kind === "edit" ? target.detail : null;
  return {
    name: detail?.name ?? "",
    typeId: detail?.asset_type_id ?? "",
    locationId:
      target.kind === "create" ? target.locationId : target.detail.location_id,
    parentId:
      target.kind === "create"
        ? (target.parent?.id ?? null)
        : target.detail.parent_id,
    state: detail?.state ?? "in_service",
    nameplate: {
      make: detail?.make ?? "",
      model: detail?.model ?? "",
      serial_number: detail?.serial_number ?? "",
      installed_on: detail?.installed_on ?? "",
    },
    fields: {},
  };
}

export function changeAssetDraftLocation(
  draft: AssetDraft,
  locationId: string,
): AssetDraft {
  return { ...draft, locationId, parentId: null };
}

export function availableAssetParents(
  tree: SiteAssetTree,
  locationId: string,
): AssetRow[] {
  return tree
    .parentChoices(locationId)
    .filter(({ asset }) => asset.state !== "retired")
    .map(({ asset }) => asset);
}

function fieldProblems(
  problems: Record<string, AssetValueProblem>,
): AssetProblems {
  return Object.fromEntries(
    Object.entries(problems).map(([id, problem]) => [
      id,
      assetValueProblemMessages[problem],
    ]),
  );
}

function nameProblem(problem: string): string {
  return problem === "blank" ? words.enterName : words.tooLong;
}

export function answerProblems(failure: AssetsFailure): AssetProblems | null {
  if (failure.error !== "invalid") return null;
  if (failure.field === "field_values") return fieldProblems(failure.problems);
  if (failure.field === "name") return { name: nameProblem(failure.problem) };
  if (failure.field === "code" || failure.field === "state") return null;
  return {
    [failure.field]:
      failure.problem === "bad_date" ? words.badDate : words.tooLong,
  };
}

/** What the draft holds for a field that a problem names. */
export function assetDraftValue(draft: AssetDraft, field: string): string {
  if (field === "name") return draft.name;
  if (field === "type") return draft.typeId;
  if (field === "location") return draft.locationId;
  if (field === "parent") return draft.parentId ?? "";
  const plate = nameplateFields.find((key) => key === field);
  return (plate ? draft.nameplate[plate] : draft.fields[field]) ?? "";
}

type WriteAsset =
  | { ok: false; problems: AssetProblems }
  | { ok: true; kind: "create"; body: NewAsset }
  | { ok: true; kind: "edit"; body: AssetChanges };

export function assetWrite(
  target: AssetFormTarget,
  draft: AssetDraft,
  type: AssetType | undefined,
): WriteAsset {
  const problems: AssetProblems = {};
  const name = assetNameProblem(draft.name);
  if (name) problems.name = nameProblem(name);
  if (!draft.locationId) problems.location = words.chooseLocation;
  const nameplate = {
    make: nameplateValue(draft.nameplate.make),
    model: nameplateValue(draft.nameplate.model),
    serial_number: nameplateValue(draft.nameplate.serial_number),
    installed_on: nameplateValue(draft.nameplate.installed_on),
  };
  for (const field of nameplateFields) {
    const problem = nameplateProblem(field, draft.nameplate[field]);
    if (problem)
      problems[field] = problem === "bad_date" ? words.badDate : words.tooLong;
  }
  const old = target.kind === "edit" ? target.detail : null;
  const typeId = draft.typeId || null;
  const typeChanged = old?.asset_type_id !== typeId;
  if (typeId && !type) problems.type = words.typeUnavailable;
  const fields = type
    ? readFieldDrafts(
        type,
        draft.fields,
        old && !typeChanged ? old.field_values : {},
      )
    : { values: {}, problems: {} };
  Object.assign(problems, fieldProblems(fields.problems));
  if (Object.keys(problems).length > 0) return { ok: false, problems };

  if (target.kind === "create")
    return {
      ok: true,
      kind: "create",
      body: {
        ...nameplate,
        id: target.id,
        name: draft.name.trim(),
        location_id: draft.locationId,
        parent_id: draft.parentId,
        asset_type_id: typeId,
        state: draft.state,
        field_values: fields.values,
      },
    };

  const changedFields: AssetChanges = {};
  if (draft.name.trim() !== target.detail.name)
    changedFields.name = draft.name.trim();
  for (const field of nameplateFields)
    if (nameplate[field] !== target.detail[field])
      changedFields[field] = nameplate[field];
  if (typeChanged) changedFields.asset_type_id = typeId;
  if (typeChanged || Object.keys(draft.fields).length > 0)
    changedFields.field_values = fields.values;
  return { ok: true, kind: "edit", body: changedFields };
}

/** A place replay reveals its source only after both fresh reads succeed (#768). */
export function replayLoad(read: {
  reopening: string | null;
  place: boolean;
  view: { ok: boolean } | null;
  locations: Load["kind"];
}): "loading" | "failed" | null {
  if (read.place) {
    if (read.view === null || read.locations === "loading") return "loading";
    return read.view.ok && read.locations === "loaded" ? null : "failed";
  }
  return read.reopening !== null && read.view?.ok !== false ? "loading" : null;
}
