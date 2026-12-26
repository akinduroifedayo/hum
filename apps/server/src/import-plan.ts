import {
  assetNameProblem,
  type BinWords,
  type ImportDifference,
  type ImportField,
  type ImportKind,
  type ImportLink,
  type ImportMapping,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportPlace,
  type ImportReason,
  type ImportRef,
  type ImportTable,
  importChoices,
  importDate,
  importDependencies,
  importFields,
  importKinds,
  importNameField,
  isChoiceField,
  isDateField,
  isSafetyField,
  locationNameProblem,
  MAX_NAMEPLATE_LENGTH,
  mapCell,
  type Nameplate,
  nameplateFields,
  nameplateProblem,
} from "@hum/session";
import {
  type BinChoices,
  type PartSite,
  type PlannedPart,
  partProblem,
  planParts,
} from "./import-parts.ts";
import {
  type PeoplePlan,
  type PeopleRead,
  type PeopleSite,
  planPeople,
  readPeople,
} from "./import-people-plan.ts";
import {
  type AssetLink,
  Links,
  namesIn,
  type PlannedMeter,
  type PlannedPm,
  type PmSite,
  planMeters,
  plannedId,
  planPms,
  pmProblem,
  refOf as refToRecord,
} from "./import-pm-plan.ts";

export interface SiteRecord {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  /** The old numbers it came in under. */
  source_ids: readonly string[];
}

export interface SiteAsset extends SiteRecord, Nameplate {
  location_id: string;
  retired: boolean;
}

export interface SiteRecords {
  locations: readonly SiteRecord[];
  assets: readonly SiteAsset[];
  /** Only when the files hold parts. */
  stock?: PartSite;
  /** Only when the files name people. */
  people?: PeopleSite;
  /** Only when the files hold meters or PMs. */
  upkeep?: PmSite;
  /** What an undone import of this kind kept, out of everyday lists. */
  undone?: readonly (Pick<SiteRecord, "code" | "source_ids"> & {
    kind: ImportKind;
  })[];
}

/** A record to write: its parent is in Hum already, or is another record of this import. */
export interface PlannedRecord extends Nameplate {
  outcome: number;
  locationOutcome?: number;
  name: string;
  parent: { id: string } | { outcome: number } | null;
  location_id: string | null;
}

export interface ImportPlan {
  outcomes: ImportOutcome[];
  /** The Hum record each outcome is, for those already here. */
  existing: (string | null)[];
  /** What to write, each parent before what goes under it. */
  records: PlannedRecord[];
  parts: PlannedPart[];
  /** Only when the files hold meters or PMs. */
  upkeep?: {
    meters: PlannedMeter[];
    pms: PlannedPm[];
    /** New meters whose row doesn't say what they count. */
    no_kind: number;
  };
  /** Opening stock that waits for a bin, or was given one by the Admin. */
  places: ImportPlace[];
  /** New parts whose row gives no stock unit. */
  no_unit: number;
  people: PeoplePlan;
}

export type Values = Partial<Record<ImportField, string>>;

export interface PlanSource {
  byValue?: boolean;
  name: string;
  table: ImportTable;
  mapping: ImportMapping;
}
export interface FileRecord {
  mapping: ImportMapping;
  origins: ImportOrigin[];
  mixedLocation?: string;
  /** The asset and meter in the same row of a sheet that holds several kinds. */
  rowAsset?: string;
  rowMeter?: string;
  rows: number[];
  source_id: string | null;
  values: Values;
  /** The cells those values were read from. */
  given: Values;
  /** Every name its rows give it: more than one only when they differ. */
  names: Set<string>;
  own: ImportReason | null;
  existing: SiteRecord | SiteAsset | null;
}

type Target = { id: string } | { index: number };

const isAsset = (record: SiteRecord): record is SiteAsset =>
  "location_id" in record;

/** Each column's confirmed values, or the order its dates are read in. */
const rulesOf = (mapping: ImportMapping) =>
  new Map(
    mapping.rules?.map((rule) => [
      rule.column,
      "matches" in rule
        ? new Map(rule.matches.map(({ from, to }) => [from, to]))
        : rule.order,
    ]),
  );

/**
 * One row's values as confirmed, and what stops them. Leaving the record out
 * wins. Safety text stays exactly as the file has it, whatever a rule says.
 */
function valuesOf(
  mapping: ImportMapping,
  rules: ReturnType<typeof rulesOf>,
  cell: (index: number) => string,
): { values: Values; given: Values; problem: ImportReason | null } {
  const values: Values = {};
  const given: Values = {};
  let problem: ImportReason | null = null;
  for (const [index, field] of mapping.columns.entries()) {
    if (!field) continue;
    const safety = isSafetyField(field);
    const raw = safety ? cell(index) : cell(index).trim();
    if (!raw) continue;
    const rule = rules.get(index);
    values[field] = raw;
    given[field] = raw;
    if (safety) continue;
    if (isDateField(field)) {
      const { iso } = importDate(raw, rule instanceof Map ? null : rule);
      if (iso) values[field] = iso;
      else problem ??= { code: "bad_date", value: raw };
    } else if (rule instanceof Map) {
      const mapped = mapCell(raw, { multiple: false }, rule);
      if (mapped.leftOut) problem = { code: "left_out", value: raw };
      else if (mapped.error) problem ??= { code: "unplaced", value: raw };
      else values[field] = mapped.values?.[0] ?? raw;
    }
    if (
      isChoiceField(field) &&
      !importChoices[field].some((choice) => choice === values[field])
    )
      problem ??= { code: "unplaced", value: raw };
  }
  return { values, given, problem };
}

/** Each row's old number and its values, once confirmed. */
export function rowsIn({ table, mapping }: PlanSource) {
  const rules = rulesOf(mapping);
  return table.rows.map(({ cells }) => {
    const cell = (index: number) => cells[index] ?? "";
    return {
      source_id:
        mapping.identify === null ? null : cell(mapping.identify).trim(),
      values: valuesOf(mapping, rules, cell).values,
    };
  });
}

/** The storeroom and bin each row of a parts file names, once confirmed. */
export const binWordsIn = (source: PlanSource): BinWords[] =>
  rowsIn(source).map(({ values }) => ({
    storeroom: values.storeroom ?? "",
    bin: values.bin ?? "",
  }));

/** What each row of a sheet that holds several kinds became, by kind. */
type RowLinks = Map<string, Map<ImportKind, Map<number, string>>>;

/** What makes two rows one record in such a sheet, when no column identifies them. */
function identityOf(
  kind: ImportKind,
  values: Values,
  rowAsset: string | undefined,
): string | null {
  const name = values[importNameField[kind]];
  if (!name) return null;
  return kind === "meter" || kind === "pm"
    ? `name:${JSON.stringify([rowAsset ?? values.asset, name])}`
    : `name:${name}`;
}

/** The file's records as mapped: identical rows of one old number are one record, others stay apart. */
function recordsOf(sources: PlanSource[], mixed: RowLinks): FileRecord[] {
  const records: FileRecord[] = [];
  const identified = new Map<string, { record: FileRecord; key: string }>();
  for (const { name, table, mapping } of sources) {
    const links = mixed.get(name);
    const rules = rulesOf(mapping);
    for (const { row, cells } of table.rows) {
      const cell = (index: number) => cells[index] ?? "";
      const { values, given, problem } = valuesOf(mapping, rules, cell);
      const source_id =
        mapping.identify === null
          ? null
          : cell(mapping.identify).trim() || null;
      if (links && !source_id && !Object.keys(values).length) continue;
      const { kind } = mapping;
      const inRow = (linked: ImportKind) => links?.get(linked)?.get(row);
      const mixedLocation = kind === "asset" ? inRow("location") : undefined;
      const rowAsset =
        kind === "meter" || kind === "pm" ? inRow("asset") : undefined;
      const rowMeter = kind === "pm" ? inRow("meter") : undefined;
      const extra = cells
        .slice(table.headers.length)
        .some((c) => c.trim() !== "");
      const own = problem ?? ownProblem(mapping, source_id, values, extra);
      const key = JSON.stringify([
        importFields[kind].map((f) => values[f]),
        extra,
        [mixedLocation, rowAsset, rowMeter],
        problem,
        values.stock_unit ?? [mapping.stock_unit],
      ]);
      const identity =
        source_id !== null
          ? `id:${source_id}`
          : links && mapping.identify === null
            ? identityOf(kind, values, rowAsset)
            : null;
      const earlier = identity === null ? undefined : identified.get(identity);
      if (earlier) {
        earlier.record.rows.push(row);
        if (name) earlier.record.origins.push({ source: name, row });
        if (values.name) earlier.record.names.add(values.name);
        if (earlier.key !== key || earlier.record.own?.code === "rows_differ")
          earlier.record.own = {
            code: "rows_differ",
            rows: earlier.record.rows,
            ...(name ? { origins: earlier.record.origins } : {}),
          };
        continue;
      }
      const record: FileRecord = {
        rows: [row],
        mapping,
        origins: name ? [{ source: name, row }] : [],
        mixedLocation,
        rowAsset,
        rowMeter,
        source_id,
        values,
        given,
        names: new Set(values.name ? [values.name] : []),
        own,
        existing: null,
      };
      records.push(record);
      if (identity !== null) identified.set(identity, { record, key });
    }
  }
  return records;
}

function ownProblem(
  mapping: ImportMapping,
  source_id: string | null,
  values: Values,
  extra: boolean,
): ImportReason | null {
  if (extra) return { code: "extra_cells" };
  if (mapping.identify !== null && source_id === null)
    return { code: "source_id_missing" };
  if (source_id !== null && [...source_id].length > MAX_NAMEPLATE_LENGTH)
    return { code: "too_long", field: "source_id" };
  if (mapping.kind === "part") return partProblem(values);
  if (mapping.kind === "meter" || mapping.kind === "pm")
    return pmProblem(values);
  const name = (
    mapping.kind === "asset" ? assetNameProblem : locationNameProblem
  )(values.name ?? "");
  if (name === "blank") return { code: "name_missing" };
  if (name === "too_long") return { code: "too_long", field: "name" };
  for (const field of nameplateFields) {
    const value = values[field] ?? "";
    const problem = nameplateProblem(field, value);
    if (problem === "bad_date") return { code: "bad_date", value };
    if (problem === "too_long") return { code: "too_long", field };
  }
  return null;
}

class Finder {
  readonly #targets = new Map<string, Map<string, Target>>();

  add(names: Iterable<string>, target: Target) {
    const key = "id" in target ? target.id : `#${target.index}`;
    for (const name of names) {
      const found = this.#targets.get(name) ?? new Map<string, Target>();
      found.set(key, target);
      this.#targets.set(name, found);
    }
  }

  find(value: string): Target[] {
    return [...(this.#targets.get(value)?.values() ?? [])];
  }
}

const namesOf = (record: SiteRecord) => [
  ...record.source_ids,
  record.code,
  record.name,
];

/**
 * Works out what importing a file would do at one site, and changes nothing.
 * A record that came in before by the same old number is never written again:
 * where the file says something else, Hum's own values stay.
 */
export function planImport(
  table: ImportTable,
  mapping: ImportMapping,
  site: SiteRecords,
): ImportPlan {
  return planImportSet([{ name: "", table, mapping }], site);
}

export type ManualLocation =
  | { id: string }
  | { error: ImportReason }
  | "left_out";
export const originKey = ({ source, row }: ImportOrigin) =>
  JSON.stringify([source, row]);

export function planImportSet(
  sources: PlanSource[],
  site: SiteRecords,
  placements?: Map<string, ManualLocation>,
  bins: BinChoices = new Map(),
  people: { merges?: ImportPeopleChoice["merges"]; read?: PeopleRead } = {},
  now = new Date(),
): ImportPlan {
  const plan: ImportPlan = {
    outcomes: [],
    existing: [],
    records: [],
    parts: [],
    places: [],
    no_unit: 0,
    people: { people: [], merges: [] },
  };
  const places = new Finder();
  const locations = new Map(site.locations.map((l) => [l.id, l]));
  for (const location of site.locations)
    places.add(namesOf(location), { id: location.id });
  // A new location has no database id until the batch runs. Its temporary
  // key cannot collide with a UUID.
  const locationOutcomes = new Map<string, number>();
  const mixed: RowLinks = new Map();
  const seen = new Set<string>();
  for (const { name, byValue } of sources) {
    if (byValue) continue;
    if (seen.has(name)) mixed.set(name, new Map());
    seen.add(name);
  }
  /** Notes what each row of a mixed sheet became, for the kinds planned after. */
  const linkRows = (
    kind: ImportKind,
    records: readonly FileRecord[],
    idOf: (record: FileRecord, index: number) => string,
  ) =>
    records.forEach((record, index) => {
      for (const { source, row } of record.origins) {
        const links = mixed.get(source);
        if (!links) continue;
        const rows = links.get(kind) ?? new Map<number, string>();
        links.set(kind, rows.set(row, idOf(record, index)));
      }
    });
  const assets = new Links<AssetLink>();
  for (const { id, code, name, retired, source_ids } of site.assets)
    assets.add([...source_ids, code, name], {
      id,
      name,
      retired,
      ref: { by: "code", value: code },
    });
  let meters: ReturnType<typeof planMeters>["links"] | undefined;
  const done = new Set<ImportKind>();
  function add(kind: ImportKind) {
    if (done.has(kind)) return;
    for (const dependency of importDependencies[kind]) add(dependency);
    done.add(kind);
    const offset = plan.outcomes.length;
    if (kind === "person") {
      const { outcomes, existing, ...planned } = planPeople(
        people.read ?? readPeople(sources),
        site.people ?? { people: [], reserved: [] },
        people.merges,
      );
      plan.outcomes.push(...outcomes);
      plan.existing.push(...existing);
      for (const person of planned.people) person.outcome += offset;
      plan.people = planned;
      return;
    }
    const group = sources
      .filter((s) => s.mapping.kind === kind)
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (!group.length && kind !== "meter") return;
    const records = recordsOf(group, mixed);
    if (kind === "part") {
      const stock = site.stock ?? { parts: [], bins: [], booked: [] };
      const part = planParts(
        records,
        matchSource(records, stock.parts),
        stock,
        bins,
      );
      plan.outcomes.push(...part.outcomes);
      plan.existing.push(...part.existing);
      for (const planned of part.parts)
        plan.parts.push({ ...planned, outcome: planned.outcome + offset });
      plan.places = part.places;
      plan.no_unit = part.no_unit;
      return;
    }
    if (kind === "meter" || kind === "pm") {
      const { upkeep } = site;
      if (!upkeep) return;
      const at = { now, site: upkeep, assets };
      plan.upkeep ??= { meters: [], pms: [], no_kind: 0 };
      if (kind === "meter") {
        const matched = matchSource(records, upkeep.meters);
        const part = planMeters(records, matched, at, offset);
        meters = part.links;
        linkRows(
          kind,
          records,
          (_, i) => matched[i]?.id ?? plannedId(offset + i),
        );
        plan.outcomes.push(...part.outcomes);
        plan.existing.push(...matched.map((m) => m?.id ?? null));
        plan.upkeep.meters = part.meters;
        plan.upkeep.no_kind = part.no_kind;
      } else if (meters) {
        const matched = matchSource(records, upkeep.pms);
        const part = planPms(records, matched, { ...at, meters }, offset);
        plan.outcomes.push(...part.outcomes);
        plan.existing.push(...matched.map((m) => m?.id ?? null));
        plan.upkeep.pms = part.pms;
      }
      return;
    }
    if (kind === "asset" && placements) {
      for (const record of records) {
        const origin = record.origins[0];
        const choice = origin && placements.get(originKey(origin));
        if (!choice) continue;
        if (choice === "left_out") record.own = { code: "left_out" };
        else if ("error" in choice) record.own = choice.error;
        else record.mixedLocation = choice.id;
      }
    }
    const part = planKind(
      kind,
      records,
      site,
      locations,
      places,
      plan,
      locationOutcomes,
    );
    if (kind === "location")
      records.forEach((record, i) => {
        const id = record.existing?.id ?? `@${offset + i}`;
        locationOutcomes.set(id, offset + i);
        places.add(
          [...record.names, ...(record.source_id ? [record.source_id] : [])],
          { id },
        );
        if (!record.existing)
          locations.set(id, {
            id,
            name: record.values.name ?? "",
            source_ids: [],
            parent_id: null,
            code: "",
          });
      });
    if (kind === "location")
      linkRows(kind, records, (r, i) => r.existing?.id ?? `@${offset + i}`);
    else {
      const idOf = (r: FileRecord, i: number) =>
        r.existing?.id ?? plannedId(offset + i);
      linkRows(kind, records, idOf);
      records.forEach((record, i) => {
        const id = idOf(record, i);
        const outcome = part.outcomes[i];
        assets.add(namesIn(record), {
          ...(assets.get(id) ?? {
            id,
            name: record.values.name ?? "",
            retired: false,
          }),
          ref: refToRecord(record),
          outcome,
        });
      });
    }
    for (const record of part.records) {
      record.outcome += offset;
      if (record.parent && "outcome" in record.parent)
        record.parent.outcome += offset;
      if (record.location_id?.startsWith("@")) {
        record.locationOutcome = Number(record.location_id.slice(1));
        record.location_id = null;
      }
    }
    plan.outcomes.push(...part.outcomes);
    plan.existing.push(...part.existing);
    plan.records.push(...part.records);
  }
  for (const kind of importKinds) add(kind);
  return plan;
}

/** The record in Hum each old number names, and an error where two do. */
function matchSource<T extends Pick<SiteRecord, "code" | "source_ids">>(
  records: readonly FileRecord[],
  here: Iterable<T>,
): (T | null)[] {
  const bySource = new Map<string, T[]>();
  for (const record of here)
    for (const id of record.source_ids)
      bySource.set(id, [...(bySource.get(id) ?? []), record]);
  return records.map((record) => {
    const matches = bySource.get(record.source_id ?? "") ?? [];
    if (matches.length > 1)
      record.own ??= {
        code: "source_id_ambiguous",
        matches: matches.map(({ code }) => ({ by: "code", value: code })),
      };
    return matches.length === 1 ? (matches[0] ?? null) : null;
  });
}

function planKind(
  kind: "location" | "asset",
  records: FileRecord[],
  site: SiteRecords,
  locations: Map<string, SiteRecord>,
  places: Finder,
  prior: ImportPlan,
  locationOutcomes: Map<string, number>,
): Pick<ImportPlan, "outcomes" | "existing" | "records"> {
  const here = new Map(site[`${kind}s`].map((r) => [r.id, r] as const));
  const matched = matchSource(records, here.values());

  const undone = new Map(
    (site.undone ?? [])
      .filter((r) => r.kind === kind)
      .flatMap(({ code, source_ids }) =>
        source_ids.map((id) => [id, code] as const),
      ),
  );

  const parents = new Finder();

  for (const record of here.values())
    parents.add(namesOf(record), { id: record.id });
  // A file's own names stand in the same list as the site's, so a name that
  // two records share is never settled by which of them came first.
  records.forEach((record, index) => {
    // Never a second copy of a kept record. A refresh is what brings it back.
    const kept = undone.get(record.source_id ?? "");
    if (kept) record.own ??= { code: "kept_undone", value: kept };
    record.existing = matched[index] ?? null;
    parents.add(
      [...record.names, ...(record.source_id ? [record.source_id] : [])],
      record.existing ? { id: record.existing.id } : { index },
    );
  });
  const indexOf = new Map(
    records.flatMap(({ existing }, index) =>
      existing ? [[existing.id, index] as const] : [],
    ),
  );

  const refOf = (target: Target): ImportRef => {
    const priorIndex =
      "id" in target ? locationOutcomes.get(target.id) : undefined;
    if (priorIndex !== undefined) {
      const outcome = prior.outcomes[priorIndex];
      if (outcome?.source_id) return { by: "source", value: outcome.source_id };
      return {
        by: "row",
        value: outcome?.rows[0] ?? 0,
        source: outcome?.origins?.[0]?.source,
      };
    }
    const index = "index" in target ? target.index : indexOf.get(target.id);
    const record = index === undefined ? undefined : records[index];
    if (record?.source_id) return { by: "source", value: record.source_id };
    if ("id" in target)
      return {
        by: "code",
        value: (here.get(target.id) ?? locations.get(target.id))?.code ?? "",
      };
    return {
      by: "row",
      value: record?.rows[0] ?? 0,
      ...(record?.origins.length ? { source: record.origins[0]?.source } : {}),
    };
  };

  const settled: ({
    outcome: ImportOutcome;
    record: PlannedRecord | null;
  } | null)[] = records.map(() => null);
  const written: PlannedRecord[] = [];

  /** The record of this file that `index` goes under, which has to be settled first. */
  const parentIn = (index: number): number | null => {
    const record = records[index];
    if (!record || record.own || !record.values.parent) return null;
    const found = parents.find(record.values.parent);
    const [target] = found;
    if (found.length !== 1 || !target) return null;
    return "index" in target ? target.index : (indexOf.get(target.id) ?? null);
  };

  function settle(index: number, inLoop: boolean) {
    const file = records[index];
    if (!file) return;
    const { values, existing, mapping } = file;
    let reason = file.own;
    let parent: Target | null = null;
    let parentLocation: string | null = null;
    let location: string | null = null;
    const names = { parent: null, location: null } as Record<
      ImportLink,
      string | null
    >;

    const place = (field: ImportLink, from: Finder): Target | null => {
      const value = values[field];
      if (reason || !value) return null;
      const found = from.find(value);
      if (found.length === 1) return found[0] ?? null;
      reason =
        found.length === 0
          ? { code: "unknown", field, value }
          : { code: "ambiguous", field, value, matches: found.map(refOf) };
      return null;
    };

    parent = place("parent", parents);
    if (parent && values.parent) {
      const value = values.parent;
      const at = parentIn(index);
      const above = at === null ? null : settled[at];
      if (inLoop) reason = { code: "parent_loop", value };
      else if (
        above?.outcome.result === "error" ||
        // One already in Hum still holds what goes under it.
        (above?.outcome.result === "left_out" && !("id" in parent))
      )
        reason = {
          code: "parent_error",
          value,
          parent: refOf(parent),
          ...(above.outcome.result === "left_out" && {
            left_out: above.outcome.name,
          }),
        };
      else if ("id" in parent) {
        const inHum = here.get(parent.id);
        names.parent = inHum?.name ?? null;
        if (inHum && isAsset(inHum)) {
          parentLocation = inHum.location_id;
          if (inHum.retired && existing?.parent_id !== parent.id)
            reason = { code: "parent_retired", value };
        }
      } else {
        names.parent = above?.outcome.name ?? null;
        parentLocation = above?.record?.location_id ?? null;
      }
    }
    if (kind === "asset") {
      const placed = file.mixedLocation
        ? { id: file.mixedLocation }
        : place("location", places);
      location = placed && "id" in placed ? placed.id : parentLocation;
      const at = location ? locationOutcomes.get(location) : undefined;
      const placeOutcome = at === undefined ? undefined : prior.outcomes[at];
      if (
        location &&
        (placeOutcome?.result === "error" ||
          (placeOutcome?.result === "left_out" && location.startsWith("@")))
      )
        reason ??= {
          code: "parent_error",
          value: values.location ?? "",
          parent: refOf({ id: location }),
          ...(placeOutcome.result === "left_out" && {
            left_out: placeOutcome.name,
          }),
        };
      if (!existing) {
        if (!location) reason ??= { code: "location_missing" };
        else if (parentLocation && parentLocation !== location)
          reason ??= { code: "parent_elsewhere", value: values.parent ?? "" };
      }
      names.location =
        (location === null ? null : locations.get(location)?.name) ?? null;
    }

    const differences =
      existing && !reason
        ? differencesFrom(existing, mapping, values, {
            parent: parent && "id" in parent ? parent.id : null,
            above: parent !== null,
            location,
            names,
            nameOf: (id) => (here.get(id) ?? locations.get(id))?.name ?? null,
          })
        : [];
    if (differences.length > 0) reason = { code: "differs", differences };
    const result =
      reason?.code === "left_out"
        ? "left_out"
        : existing
          ? !reason
            ? "no_change"
            : reason.code === "differs"
              ? "skipped"
              : "error"
          : reason
            ? "error"
            : "new";
    const record: PlannedRecord | null =
      result === "new"
        ? {
            outcome: index,
            name: values.name ?? "",
            parent:
              parent && "index" in parent ? { outcome: parent.index } : parent,
            location_id: location,
            serial_number: values.serial_number ?? null,
            make: values.make ?? null,
            model: values.model ?? null,
            installed_on: values.installed_on ?? null,
          }
        : null;
    settled[index] = {
      outcome: {
        rows: file.rows,
        ...(file.origins.length ? { kind, origins: file.origins } : {}),
        source_id: file.source_id,
        name: values.name ?? "",
        result,
        reason,
        ...names,
      },
      record,
    };
    if (record) written.push(record);
  }

  // Each record waits for the one it goes under. A walk that comes back to
  // itself is a loop, and what hangs off a loop errors with it.
  for (let start = 0; start < records.length; start++) {
    const path: number[] = [];
    const onPath = new Map<number, number>();
    let at: number | null = start;
    while (at !== null && !settled[at] && !onPath.has(at)) {
      onPath.set(at, path.length);
      path.push(at);
      at = parentIn(at);
    }
    const loopFrom = at === null ? undefined : onPath.get(at);
    for (let i = path.length - 1; i >= 0; i--)
      settle(path[i] ?? 0, loopFrom !== undefined && i >= loopFrom);
  }

  return {
    outcomes: settled.flatMap((s) => (s ? [s.outcome] : [])),
    existing: records.map(({ existing }) => existing?.id ?? null),
    records: written,
  };
}

/** What a file says differently of a record already in Hum. Only matched columns count. */
function differencesFrom(
  existing: SiteRecord | SiteAsset,
  mapping: ImportMapping,
  values: Values,
  file: {
    /** The Hum record it goes under, or null when that one is new or there is none. */
    parent: string | null;
    /** Whether the file puts it under anything. */
    above: boolean;
    location: string | null;
    names: Record<ImportLink, string | null>;
    nameOf: (id: string) => string | null;
  },
): ImportDifference[] {
  const differences: ImportDifference[] = [];
  for (const field of importFields[isAsset(existing) ? "asset" : "location"]) {
    if (
      !mapping.columns.includes(field) &&
      !(field === "location" && file.location?.startsWith("@"))
    )
      continue;
    if (field === "parent") {
      const same = file.above
        ? file.parent !== null && existing.parent_id === file.parent
        : existing.parent_id === null;
      if (!same)
        differences.push({
          field,
          hum: existing.parent_id && file.nameOf(existing.parent_id),
          file: file.names.parent,
        });
    } else if (field === "name") {
      if (existing.name !== values.name)
        differences.push({
          field,
          hum: existing.name,
          file: values.name ?? null,
        });
    } else if (isAsset(existing)) {
      if (field === "location") {
        if (file.location !== null && existing.location_id !== file.location)
          differences.push({
            field,
            hum: file.nameOf(existing.location_id),
            file: file.names.location,
          });
      } else if (existing[field] !== (values[field] ?? null))
        differences.push({
          field,
          hum: existing[field],
          file: values[field] ?? null,
        });
    }
  }
  return differences;
}
