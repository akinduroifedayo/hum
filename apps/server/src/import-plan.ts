import {
  assetNameProblem,
  attachmentNames,
  type BinWords,
  type FoundParent,
  type ImportBatchName,
  type ImportDifference,
  type ImportEdit,
  type ImportField,
  type ImportKind,
  type ImportLink,
  type ImportMapping,
  type ImportMissing,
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
  parentsShown,
  typeFor,
} from "@hum/session";
import type { ImportAssetType } from "./import-asset-types.ts";
import type { NamedFiles } from "./import-attachments.ts";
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
  LinkedRecords,
  type LinkSearch,
  type PlannedMeter,
  type PlannedPm,
  type PmSite,
  planMeters,
  plannedId,
  planPms,
  pmProblem,
  refOf as refToRecord,
  rowOf,
  type SiteMeter,
} from "./import-pm-plan.ts";
import { decideRefresh, type RefreshRecord } from "./import-refresh.ts";
import {
  type OrderRefresh,
  type OrderSite,
  type PlaceTarget,
  type PlannedOrder,
  planWorkOrders,
  type RevivedOrder,
} from "./import-work-order-plan.ts";

export interface SiteRecord {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  /** The old number it came in under. */
  source_ids: readonly string[];
  /** The systems that gave it, whose files can name it in a link. */
  systems?: ReadonlySet<string>;
  /** The lists that gave it: only their files are about this record. */
  lists?: ReadonlySet<string>;
  /** Other systems whose rows Hum once took to be it, by their number alone. */
  matched?: ReadonlySet<string>;
  /** The import it came in with. */
  batch?: ImportBatchName;
  /** The last edit to its own details since the import before, even one put back. */
  edited?: ImportEdit | null;
  /** An undone import kept it, out of everyday lists. */
  undone?: boolean;
}

export interface SiteAsset extends SiteRecord, Nameplate {
  location_id: string;
  retired: boolean;
  /** What decides the priority of a work order on it. */
  criticality?: PlaceTarget["criticality"];
}

export interface SiteRecords {
  locations: readonly SiteRecord[];
  assets: readonly SiteAsset[];
  /** Only when the files' new assets get types. */
  types?: ReadonlyMap<string, ImportAssetType>;
  /** Only when the files hold parts. */
  stock?: PartSite;
  /** Only when the files name people. */
  people?: PeopleSite;
  /** Only when the files hold meters or PMs. */
  upkeep?: PmSite;
  /** Only when the files hold work orders. */
  work?: OrderSite;
}

/** What a refresh writes of a planned record, and what undoing it puts back. */
export interface PlannedRefresh {
  id: string;
  /** The only fields to write. */
  fields: RefreshField[];
  /** Those fields as they are in Hum: a link by its id, a blank as null. */
  before: RefreshRecord<string>["values"];
  /** Whether it is hidden now and comes back. */
  revive: boolean;
  edited: ImportEdit | null;
}

/** A record to write: its parent is in Hum already, or is another record of this import. */
export interface PlannedRecord extends Nameplate {
  /** Set for one already in Hum. */
  refresh?: PlannedRefresh;
  outcome: number;
  locationOutcome?: number;
  name: string;
  parent: { id: string } | { outcome: number } | null;
  location_id: string | null;
  /** Only for a new asset a rule or the Admin gave one. */
  asset_type_id?: string;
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
  missing: ImportMissing[];
  /** For each kind, the files that named one of its records by old number. */
  numbered: Map<ImportKind, Set<string>>;
  people: PeoplePlan;
  orders: PlannedOrder[];
  refreshedOrders: OrderRefresh[];
  revived: RevivedOrder[];
  /** The files the rows name, by outcome. Only a new or refreshed record gets them. */
  files: NamedFiles[];
}

export type Values = Partial<Record<ImportField, string>>;

/** Whose records a file's old numbers name. */
export interface FileSource {
  /** The first import of its system, or blank for one that starts here. */
  source: string;
  /** The file that heads that system there. Null where its files were never told apart. */
  first_system: string | null;
  /**
   * The file its old numbers go with. A system can export a kind in several
   * layouts, so a number is only sure within one such list. Null where all of
   * the system's files are one.
   */
  first_file: string | null;
  /** Its own system, and any other whose numbers may be its too, as nobody has said. */
  near: ReadonlySet<string>;
  /** The systems its links to another kind mean. */
  links: ReadonlyMap<ImportKind, ReadonlySet<string>>;
}

export interface PlanSource {
  byValue?: boolean;
  name: string;
  table: ImportTable;
  mapping: ImportMapping;
  /** Old numbers of rows its kind column left out: not coming in, and not missing. */
  leftOut?: readonly string[];
  continues?: string | null;
  continues_file?: string | null;
  system?: string;
  confirmed_id_column?: number;
  /** Transient request evidence for one sheet, independent of other ticks. */
  idCheck?: { upload: string; context?: string; requested: boolean };
  /** Not there where only one system ever came in. */
  from?: FileSource;
}
export interface FileRecord {
  from: FileSource;
  /** The lists its rows are in: several when files of its system with other columns say the same. */
  lists: Set<string>;
  mapping: ImportMapping;
  origins: ImportOrigin[];
  mixedLocation?: string;
  /** The asset and meter in the same row of a sheet that holds several kinds. */
  rowAsset?: string;
  rowMeter?: string;
  rows: number[];
  source_id: string | null;
  values: Values;
  /** Every file its rows name. Rows that differ only here are still one record. */
  files: Set<string>;
  /** The cells those values were read from. */
  given: Values;
  /** Every name its rows give it: more than one only when they differ. */
  names: Set<string>;
  own: ImportReason | null;
  existing: SiteRecord | SiteAsset | null;
  /**
   * Set when only another list of its system gave its old number, so nothing
   * says it is that record: `existing` stays null, whatever its values are.
   */
  unconfirmed: ImportReason | null;
  /** The parent its name or number shows, where the file gives none. */
  shown?: FoundParent & { source: string };
}

/** What an asset or location goes under. */
type TreeLink = Exclude<ImportLink, "asset">;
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
        : "order" in rule
          ? rule.order
          : null,
    ]),
  );

/** One row's file names. A column nobody split holds one name in each cell. */
function filesOf(mapping: ImportMapping, cells: readonly string[]): string[] {
  const column = mapping.columns.indexOf("attachments");
  if (column < 0) return [];
  const rule = mapping.rules?.find((r) => r.column === column);
  return attachmentNames(
    cells[column] ?? "",
    rule && "separator" in rule ? rule.separator : "none",
  );
}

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
    if (!field || field === "attachments") continue;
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
  // A location or an asset repeats down a sheet; a part's row is its own stock.
  if (kind === "part") return null;
  const name = values[importNameField[kind]];
  if (!name) return null;
  return kind === "meter" || kind === "pm"
    ? `name:${JSON.stringify([rowAsset ?? values.asset, name])}`
    : `name:${name}`;
}

export const keyIn = (source: string, id: string) =>
  JSON.stringify([source, id]);

export const systemOf = ({
  source,
  first_system,
}: Pick<FileSource, "source" | "first_system">) =>
  JSON.stringify([source, first_system]);
/** What an old number is sure within. */
export const listOf = ({
  source,
  first_system,
  first_file,
}: Pick<FileSource, "source" | "first_system" | "first_file">) =>
  JSON.stringify([source, first_system, first_file]);

const START = { source: "", first_system: null, first_file: null };
export const ONLY: FileSource = {
  ...START,
  near: new Set([systemOf(START)]),
  links: new Map(),
};
export type Numbered = Pick<
  SiteRecord,
  "id" | "code" | "source_ids" | "lists" | "systems" | "matched" | "batch"
>;
const listsOf = ({ lists }: Numbered): ReadonlySet<string> =>
  lists ?? new Set([listOf(ONLY)]);

const overlap = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string>) =>
  a !== undefined && [...a].some((x) => b.has(x));

/** The records in Hum by the old number they came in under. */
export class Numbers<T extends Numbered> {
  readonly #own = new Map<string, T[]>();
  readonly #any = new Map<string, T[]>();

  constructor(here: Iterable<T>) {
    const enter = (at: Map<string, T[]>, key: string, record: T) =>
      at.set(key, [...(at.get(key) ?? []), record]);
    for (const record of here)
      for (const id of record.source_ids) {
        enter(this.#any, id, record);
        for (const list of listsOf(record))
          enter(this.#own, keyIn(list, id), record);
      }
  }

  /** Those that one of these lists gave. */
  own(lists: Iterable<string>, id: string): T[] {
    return [
      ...new Set([...lists].flatMap((l) => this.#own.get(keyIn(l, id)) ?? [])),
    ];
  }

  /** Those that something else gave which may be the same system. */
  near({ near, ...from }: FileSource, id: string): T[] {
    return (this.#any.get(id) ?? []).filter(
      ({ systems, matched }) =>
        overlap(systems, near) || matched?.has(systemOf(from)),
    );
  }
}

/**
 * The files' records as mapped: identical rows of one old number are one
 * record, others stay apart. One number is one record within a system: the one
 * its list gave, or else a new one.
 */
function recordsOf(
  sources: PlanSource[],
  mixed: RowLinks,
  numbers: Numbers<Numbered>,
): FileRecord[] {
  const records: FileRecord[] = [];
  const identified = new Map<string, { record: FileRecord; key: string }>();
  for (const { name, table, mapping, from = ONLY } of sources) {
    const links = mixed.get(name);
    const rules = rulesOf(mapping);
    const list = listOf(from);
    const parents = parentsShown(table, mapping);
    for (const { row, cells } of table.rows) {
      const cell = (index: number) => cells[index] ?? "";
      const { values, given, problem } = valuesOf(mapping, rules, cell);
      const source_id =
        mapping.identify === null
          ? null
          : cell(mapping.identify).trim() || null;
      const files = filesOf(mapping, cells);
      if (links && !source_id && !Object.keys(values).length && !files.length)
        continue;
      const { kind } = mapping;
      const inRow = (linked: ImportKind) => links?.get(linked)?.get(row);
      const mixedLocation = kind === "asset" ? inRow("location") : undefined;
      const rowAsset =
        kind === "meter" || kind === "pm" ? inRow("asset") : undefined;
      const rowMeter = kind === "pm" ? inRow("meter") : undefined;
      const extra = cells
        .slice(table.headers.length)
        .some((c) => c.trim() !== "");
      const reason = problem ?? ownProblem(mapping, source_id, values, extra);
      const key = JSON.stringify([
        importFields[kind].map((f) => values[f]),
        extra,
        [mixedLocation, rowAsset, rowMeter],
        problem,
        values.stock_unit ?? [mapping.stock_unit],
      ]);
      const own = source_id === null ? [] : numbers.own([list], source_id);
      const identity =
        source_id !== null
          ? own.length === 1 && own[0]
            ? keyIn(own[0].id, "")
            : keyIn(systemOf(from), source_id)
          : links && mapping.identify === null
            ? identityOf(kind, values, rowAsset)
            : null;
      const shown = parents.get(row);
      const earlier = identity === null ? undefined : identified.get(identity);
      if (earlier) {
        earlier.record.lists.add(list);
        earlier.record.rows.push(row);
        if (name) earlier.record.origins.push({ source: name, row });
        if (values.name) earlier.record.names.add(values.name);
        for (const file of files) earlier.record.files.add(file);
        if (shown && !earlier.record.shown)
          earlier.record.shown = { ...shown, source: name };
        if (earlier.key !== key || earlier.record.own?.code === "rows_differ")
          earlier.record.own = {
            code: "rows_differ",
            rows: earlier.record.rows,
            ...(name ? { origins: earlier.record.origins } : {}),
          };
        continue;
      }
      const record: FileRecord = {
        from,
        lists: new Set([list]),
        rows: [row],
        mapping,
        origins: name ? [{ source: name, row }] : [],
        mixedLocation,
        rowAsset,
        rowMeter,
        source_id,
        values,
        files: new Set(files),
        given,
        names: new Set(values.name ? [values.name] : []),
        own: reason,
        existing: null,
        unconfirmed: null,
        ...(shown && { shown: { ...shown, source: name } }),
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

type Named = Pick<
  SiteRecord,
  "id" | "code" | "name" | "source_ids" | "systems" | "undone"
>;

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

/**
 * What a link can mean in files of each system: what that system gave, what
 * its files hold and what no import made, by number, Hum code or name. Another
 * system's record is only ever its Hum code. A row that isn't surely what its
 * number says is no parent for the files of another list.
 */
class Links {
  readonly #here: readonly Named[];
  readonly #filed: {
    system: string;
    only: ReadonlySet<string> | null;
    names: string[];
    target: Target;
  }[] = [];
  readonly #finders = new Map<
    string,
    { own: Finder; codes: Finder; others: Finder }
  >();

  constructor(here: readonly Named[]) {
    this.#here = here.filter((r) => !r.undone);
  }

  /**
   * A file's own names stand in the same list as the site's, so a name that
   * two records share is never settled by which of them came first.
   */
  add(
    { from, lists, names, source_id, unconfirmed }: FileRecord,
    target: Target,
  ) {
    this.#filed.push({
      system: systemOf(from),
      only: unconfirmed && lists,
      names: [...names, ...(source_id ? [source_id] : [])],
      target,
    });
  }

  /** Once every file's records are in. */
  #finderFor(systems: ReadonlySet<string>, lists?: ReadonlySet<string>) {
    const key = JSON.stringify(
      [systems, lists].map((s) => (s ? [...s].sort() : null)),
    );
    const known = this.#finders.get(key);
    if (known) return known;
    const finder = {
      own: new Finder(),
      codes: new Finder(),
      others: new Finder(),
    };
    for (const record of this.#here) {
      const { id, source_ids, code, name } = record;
      const its = !record.systems || overlap(record.systems, systems);
      (its ? finder.own : finder.others).add([...source_ids, code, name], {
        id,
      });
      if (!its) finder.codes.add([code], { id });
    }
    for (const { system, only, names, target } of this.#filed)
      if (!systems.has(system)) finder.others.add(names, target);
      else if (!only || !lists || overlap(only, lists))
        finder.own.add(names, target);
    this.#finders.set(key, finder);
    return finder;
  }

  find(
    value: string,
    systems: ReadonlySet<string>,
    lists?: ReadonlySet<string>,
  ): Target[] {
    const { own, codes } = this.#finderFor(systems, lists);
    const found = own.find(value);
    return found.length > 0 ? found : codes.find(value);
  }

  /** What only other systems call that. */
  elsewhere(
    value: string,
    systems: ReadonlySet<string>,
    lists?: ReadonlySet<string>,
  ): Target[] {
    return this.#finderFor(systems, lists).others.find(value);
  }
}

/**
 * Works out what importing a file would do at one site, and changes nothing.
 * A record that came in before by the same old number is refreshed when nobody
 * changed it in Hum since, and otherwise left as it is.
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
    files: [],
    parts: [],
    places: [],
    no_unit: 0,
    missing: [],
    numbered: new Map(
      (["location", "asset", "meter"] as const).map((kind) => [
        kind,
        new Set(),
      ]),
    ),
    people: { people: [], merges: [] },
    orders: [],
    refreshedOrders: [],
    revived: [],
  };
  const places = new Links(site.locations);
  const locations = new Map(site.locations.map((l) => [l.id, l]));
  // A location that isn't surely one in Hum has a temporary key, which cannot
  // collide with a UUID: a new one has no database id until the batch runs.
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
  /** How a meter's or PM's row finds what it names: as a parent is found. */
  const searchFor = (
    kind: "asset" | "meter",
    here: readonly (SiteRecord | SiteMeter)[],
  ): LinkSearch => {
    const links = new Links(here);
    const given = new Map(here.map((r) => [r.id, r.source_ids]));
    const systemsOf = ({ from }: FileRecord) =>
      from.links.get(kind) ?? new Set([systemOf(from)]);
    const ids = (targets: readonly Target[]) =>
      targets.flatMap((t) => ("id" in t ? [t.id] : []));
    return {
      add: (record, id) => links.add(record, { id }),
      find: (value, record) => {
        const found = ids(links.find(value, systemsOf(record)));
        if (found.some((id) => given.get(id)?.includes(value)))
          for (const { source } of record.origins)
            plan.numbered.get(kind)?.add(source);
        return found;
      },
      elsewhere: (value, record) =>
        ids(links.elsewhere(value, systemsOf(record))),
    };
  };
  const assets = new LinkedRecords<AssetLink>(searchFor("asset", site.assets));
  for (const { id, code, name, retired, undone = false } of site.assets) {
    const ref = { by: "code", value: code } as const;
    assets.set({ id, name, retired, hidden: undone, ref, apart: ref });
  }
  let meters: ReturnType<typeof planMeters>["links"] | undefined;
  // The assets work orders name, in Hum and in the files.
  const machines = new Links(site.assets);
  const placeOf = new Map<string, PlaceTarget>();
  const machineAt = new Map<string, string>();
  const done = new Set<ImportKind>();
  function add(kind: ImportKind) {
    if (done.has(kind)) return;
    for (const dependency of importDependencies[kind]) add(dependency);
    done.add(kind);
    const offset = plan.outcomes.length;
    if (kind === "person") {
      const { outcomes, existing, ...planned } = planPeople(
        people.read ??
          readPeople(sources, new Numbers(site.work?.orders ?? [])),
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
    if (kind === "work_order") {
      planOrders(group);
      return;
    }
    if (kind === "part") {
      const stock = site.stock ?? { parts: [], bins: [], booked: [] };
      const numbers = new Numbers(stock.parts);
      const records = recordsOf(group, mixed, numbers);
      const part = planParts(
        records,
        matchSource(records, numbers),
        stock,
        bins,
      );
      plan.outcomes.push(...part.outcomes);
      plan.existing.push(...part.existing);
      for (const planned of part.parts)
        plan.parts.push({ ...planned, outcome: planned.outcome + offset });
      plan.missing.push(...missingFrom(kind, stock.parts, records, group));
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
        const numbers = new Numbers(upkeep.meters);
        const records = recordsOf(group, mixed, numbers);
        const matched = matchSource(records, numbers);
        const part = planMeters(
          records,
          matched,
          { ...at, search: searchFor(kind, upkeep.meters) },
          offset,
        );
        plan.missing.push(...missingFrom(kind, upkeep.meters, records, group));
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
        const numbers = new Numbers(upkeep.pms);
        const records = recordsOf(group, mixed, numbers);
        const matched = matchSource(records, numbers);
        const part = planPms(records, matched, { ...at, meters }, offset);
        plan.outcomes.push(...part.outcomes);
        plan.existing.push(...matched.map((m) => m?.id ?? null));
        plan.missing.push(
          ...missingFrom(
            kind,
            upkeep.pms.map((p) => ({ ...p, name: p.title })),
            records,
            group,
          ),
        );
        plan.upkeep.pms = part.pms;
      }
      return;
    }
    const numbers = new Numbers<SiteRecord | SiteAsset>(site[`${kind}s`]);
    const records = recordsOf(group, mixed, numbers);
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
      numbers,
      locations,
      places,
      plan,
      locationOutcomes,
    );
    if (kind === "location")
      records.forEach((record, i) => {
        const id = record.existing?.id ?? `@${offset + i}`;
        locationOutcomes.set(id, offset + i);
        places.add(record, { id });
        if (!record.existing)
          locations.set(id, {
            id,
            name: record.values.name ?? "",
            source_ids: record.source_id ? [record.source_id] : [],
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
        assets.add(record, {
          ...(assets.get(id) ?? {
            id,
            name: record.values.name ?? "",
            retired: false,
            hidden: false,
            apart: rowOf(record),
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
    plan.missing.push(...missingFrom(kind, site[`${kind}s`], records, group));
    records.forEach(({ files }, i) => {
      if (!files.size) return;
      const result = part.outcomes[i]?.result;
      plan.files.push({
        row: offset + i,
        names: [...files],
        held: result !== "new" && result !== "refreshed",
        owner: result === "refreshed" ? part.existing[i] : null,
      });
    });
    if (kind === "asset")
      records.forEach((record, i) => {
        const at = offset + i;
        const id = record.existing?.id ?? `@${at}`;
        machines.add(record, { id });
        for (const origin of record.origins)
          if (mixed.has(origin.source)) machineAt.set(originKey(origin), id);
        const written = part.records.find((r) => r.outcome === at);
        const here =
          record.existing && isAsset(record.existing) ? record.existing : null;
        placeOf.set(id, {
          id,
          name: here?.name ?? record.values.name ?? "",
          // A refresh in the same import can move it.
          location_id:
            written?.locationOutcome === undefined
              ? (written?.location_id ?? here?.location_id ?? "")
              : `@${written.locationOutcome}`,
          retired: here?.retired ?? false,
          criticality: here?.criticality ?? null,
          ...standing(at, "asset", here),
        });
      });
  }

  /** How a reason names a record of these files, and why nothing can go on it. */
  function standing(
    at: number,
    field: "asset" | "location",
    /** Itself in Hum. One an undo hid takes nothing, unless this import brings it back. */
    here: SiteRecord | null,
  ) {
    const outcome = plan.outcomes[at];
    const byRow: ImportRef = {
      by: "row",
      value: outcome?.rows[0] ?? 0,
      source: outcome?.origins?.[0]?.source,
    };
    const ref: ImportRef = outcome?.source_id
      ? { by: "source", value: outcome.source_id }
      : byRow;
    const apart: ImportRef = here ? { by: "code", value: here.code } : byRow;
    if (here?.undone && outcome?.result !== "refreshed")
      return {
        ref,
        apart,
        refused: { code: "unknown", field, value: here.code } as const,
      };
    // One already in Hum still holds what goes on it.
    const out =
      !here && (outcome?.result === "error" || outcome?.result === "left_out");
    return {
      ref,
      apart,
      refused: out
        ? ({
            code: "parent_error",
            value: "",
            parent: ref,
            ...(outcome.result === "left_out" && { left_out: outcome.name }),
          } as const)
        : null,
    };
  }

  function inHum({ code }: SiteRecord) {
    const ref: ImportRef = { by: "code", value: code };
    return { ref, apart: ref, refused: null };
  }

  function planOrders(group: PlanSource[]) {
    if (!site.work) throw new Error("work orders need the site's own");
    for (const asset of site.assets) {
      if (!placeOf.has(asset.id))
        placeOf.set(asset.id, {
          id: asset.id,
          name: asset.name,
          location_id: asset.location_id,
          retired: asset.retired,
          criticality: asset.criticality ?? null,
          ...inHum(asset),
        });
    }
    const locationOf = (id: string): PlaceTarget | undefined => {
      const location = locations.get(id);
      const at = locationOutcomes.get(id);
      return (
        location && {
          id,
          name: location.name,
          location_id: id,
          retired: false,
          criticality: null,
          ...(at === undefined
            ? inHum(location)
            : standing(at, "location", location.code ? location : null)),
        }
      );
    };
    const targets = (
      found: readonly Target[],
      of: (id: string) => PlaceTarget | undefined,
    ) =>
      found.flatMap((target) => ("id" in target ? (of(target.id) ?? []) : []));
    const all =
      (
        among: Links,
        kind: "asset" | "location",
        of: (id: string) => PlaceTarget | undefined,
      ) =>
      (value: string, from: FileSource) => {
        const systems = from.links.get(kind) ?? new Set([systemOf(from)]);
        const found = targets(among.find(value, systems), of);
        return found.length > 0
          ? { found, elsewhere: false }
          : {
              found: targets(among.elsewhere(value, systems), of),
              elsewhere: true,
            };
      };
    const numbersOf = {
      asset: new Map(site.assets.map((a) => [a.id, a.source_ids])),
      location: new Map(site.locations.map((l) => [l.id, l.source_ids])),
    };
    const offset = plan.outcomes.length;
    const planned = planWorkOrders(
      sources,
      site.work,
      {
        asset: all(machines, "asset", (id) => placeOf.get(id)),
        location: all(places, "location", locationOf),
        named(field, { id }, value, source) {
          if (!numbersOf[field].get(id)?.includes(value)) return;
          const files = plan.numbered.get(field) ?? new Set();
          plan.numbered.set(field, files.add(source));
        },
        nameOf: (id) =>
          placeOf.get(id)?.name ?? locations.get(id)?.name ?? null,
        hidden(field, id) {
          const record =
            field === "asset"
              ? site.assets.find((a) => a.id === id)
              : site.locations.find((l) => l.id === id);
          const at = plan.existing.indexOf(id);
          return record?.undone && plan.outcomes[at]?.result !== "refreshed"
            ? { code: "unknown", field, value: record.code }
            : null;
        },
        beside(origin) {
          const asset = machineAt.get(originKey(origin));
          const location = mixed
            .get(origin.source)
            ?.get("location")
            ?.get(origin.row);
          return {
            asset: asset === undefined ? undefined : placeOf.get(asset),
            location: location === undefined ? undefined : locationOf(location),
          };
        },
      },
      plan.people,
      (outcome) => plan.outcomes[outcome]?.name ?? "",
      new Set(site.people?.workers),
    );
    plan.outcomes.push(...planned.outcomes);
    plan.existing.push(...planned.existing);
    plan.orders = planned.orders.map((order) => ({
      ...order,
      outcome: order.outcome + offset,
    }));
    plan.missing.push(
      ...missingFrom(
        "work_order",
        site.work.orders.map((o) => ({ ...o, name: o.title })),
        planned.seen,
        group,
      ),
    );
    plan.refreshedOrders = planned.refreshedOrders.map((order) => ({
      ...order,
      outcome: order.outcome + offset,
    }));
    plan.revived = planned.revived.map((order) => ({
      ...order,
      outcome: order.outcome + offset,
    }));
    leaveUnused(planned.outcomes);
  }

  /** Someone new whom only work orders name comes in with one of those, or not at all. */
  function leaveUnused(orders: readonly ImportOutcome[]) {
    const coming = new Set(
      orders.flatMap(({ result, origins }) =>
        result === "new" ? (origins?.map(originKey) ?? []) : [],
      ),
    );
    for (const person of plan.people.people) {
      const { match, importable, outcome } = person;
      const told = plan.outcomes[outcome];
      if (
        !told ||
        !importable ||
        match.action !== "new" ||
        match.mentions.some(
          ({ field, source, row }) =>
            field === "person" || coming.has(originKey({ source, row })),
        )
      )
        continue;
      person.importable = false;
      person.rate = null;
      told.result = "left_out";
      told.reason = { code: "person_unused" };
      told.rate = null;
    }
  }
  for (const kind of importKinds) add(kind);
  return plan;
}

/** The record in Hum each old number names, and an error where two do. */
function matchSource<T extends Numbered>(
  records: readonly FileRecord[],
  numbers: Numbers<T>,
): (T | null)[] {
  return records.map((record) => {
    const { source_id, lists, from } = record;
    if (!source_id) return null;
    const matches = numbers.own(lists, source_id);
    if (!matches.length) {
      const [near] = numbers.near(from, source_id);
      if (near?.batch)
        record.own ??= {
          code: "source_unconfirmed",
          value: near.code,
          batch: near.batch,
        };
    }
    if (matches.length > 1)
      record.own ??= {
        code: "source_id_ambiguous",
        matches: matches.map(({ code }) => ({ by: "code", value: code })),
      };
    return matches.length === 1 ? (matches[0] ?? null) : null;
  });
}

/** What the files' lists gave before that none of them holds. */
function missingFrom(
  kind: ImportKind,
  here: readonly (Numbered & Pick<SiteRecord, "name" | "undone">)[],
  records: readonly Pick<FileRecord, "lists" | "source_id">[],
  files: readonly PlanSource[],
): ImportMissing[] {
  const lists = new Set(files.map(({ from = ONLY }) => listOf(from)));
  const held = new Set([
    ...records.flatMap(({ lists, source_id }) =>
      [...lists].map((list) => keyIn(list, source_id ?? "")),
    ),
    ...files.flatMap(({ from = ONLY, leftOut = [] }) =>
      leftOut.map((id) => keyIn(listOf(from), id)),
    ),
  ]);
  return here.flatMap((record) => {
    const { id, code, name, source_ids, undone = false } = record;
    const [source_id] = source_ids;
    const its = [...listsOf(record)];
    return source_id === undefined ||
      !its.some((list) => lists.has(list)) ||
      its.some((list) => held.has(keyIn(list, source_id)))
      ? []
      : [{ kind, id, code, name, source_id, hidden: undone }];
  });
}

function planKind(
  kind: "location" | "asset",
  records: FileRecord[],
  site: SiteRecords,
  numbers: Numbers<SiteRecord | SiteAsset>,
  locations: Map<string, SiteRecord>,
  places: Links,
  prior: ImportPlan,
  locationOutcomes: Map<string, number>,
): Pick<ImportPlan, "outcomes" | "existing" | "records"> {
  const here = new Map(site[`${kind}s`].map((r) => [r.id, r] as const));

  const parents = new Links([...here.values()]);
  records.forEach((record, index) => {
    const { source_id, from, lists } = record;
    const own = source_id ? numbers.own(lists, source_id) : [];
    const matches =
      own.length > 0 || !source_id ? own : numbers.near(from, source_id);
    if (matches.length > 1)
      record.own ??= {
        code: "source_id_ambiguous",
        matches: matches.map(({ code }) => ({ by: "code", value: code })),
      };
    const [match = null] = matches.length === 1 ? matches : [];
    if (match?.batch && own.length === 0) {
      const { code: value, batch, undone } = match;
      record.unconfirmed = { code: "source_unconfirmed", value, batch };
      // Never a second copy of a kept record, nor one brought back by a file
      // that only shares its old number.
      if (undone) record.own ??= { code: "kept_undone", value };
    } else record.existing = match;
    parents.add(
      record,
      record.existing ? { id: record.existing.id } : { index },
    );
  });
  const indexOf = new Map(
    records.flatMap(({ existing }, index) =>
      existing ? [[existing.id, index] as const] : [],
    ),
  );
  const parentsOf = ({ from, lists }: FileRecord, value: string) =>
    parents.find(value, new Set([systemOf(from)]), lists);
  const targetOf = (index: number): Target => {
    const id = records[index]?.existing?.id;
    return id ? { id } : { index };
  };
  const byRow = new Map(
    records.flatMap(({ origins, rows }, index) =>
      (origins.length ? origins : rows.map((row) => ({ source: "", row }))).map(
        (origin) => [originKey(origin), index] as const,
      ),
    ),
  );
  /**
   * What a new asset's name or number says it goes under, for one whose file
   * gives no parent. A record in Hum by the same name counts too, so that
   * neither is taken for the other. The Admin's own answer is only that row.
   */
  const shownFor = (file: FileRecord): Target[] => {
    const { shown, existing, values } = file;
    if (!shown || existing || values.parent) return [];
    const found = new Map<string, Target>();
    for (const target of [
      ...shown.rows.flatMap((row) => {
        const at = byRow.get(originKey({ source: shown.source, row }));
        return at === undefined ? [] : [targetOf(at)];
      }),
      ...(shown.picked ? [] : parentsOf(file, shown.value)),
    ])
      found.set("id" in target ? target.id : `#${target.index}`, target);
    return [...found.values()];
  };

  const refOf = (target: Target, byNumber = true): ImportRef => {
    const at = "id" in target ? locationOutcomes.get(target.id) : undefined;
    const index = "index" in target ? target.index : indexOf.get(target.id);
    const filed =
      at === undefined ? records[index ?? -1] : (prior.outcomes[at] ?? null);
    if (byNumber && filed?.source_id)
      return { by: "source", value: filed.source_id };
    const inHum =
      "id" in target
        ? (here.get(target.id) ?? locations.get(target.id))
        : undefined;
    if (inHum?.code) return { by: "code", value: inHum.code };
    const source = filed?.origins?.[0]?.source;
    return {
      by: "row",
      value: filed?.rows[0] ?? 0,
      ...(source ? { source } : {}),
    };
  };
  /** Files of two sources can hold one number each: those go by what tells them apart. */
  const refsOf = (targets: readonly Target[]) => {
    const refs = targets.map((target) => refOf(target));
    return targets.map((target, i) => {
      const ref = refOf(target);
      const twin = refs.some(
        (r, at) => at !== i && r.by === ref.by && r.value === ref.value,
      );
      return twin ? refOf(target, false) : ref;
    });
  };

  type Settled = { outcome: ImportOutcome; record: PlannedRecord | null };
  let settled: (Settled | null)[] = [];
  let written: PlannedRecord[] = [];

  const settledOf = (target: Target): Settled | null => {
    const index = "index" in target ? target.index : indexOf.get(target.id);
    return index === undefined ? null : (settled[index] ?? null);
  };
  /** Where an asset will be once the import has run. */
  const placeOf = (target: Target): string | null => {
    const planned = settledOf(target)?.record?.location_id;
    if (planned || !("id" in target)) return planned ?? null;
    const inHum = here.get(target.id);
    return inHum && isAsset(inHum) ? inHum.location_id : null;
  };
  const maps = ({ mapping }: FileRecord, field: ImportField) =>
    mapping.columns.includes(field);

  /** The record of this file that `index` goes under, which has to be settled first. */
  const parentIn = (index: number): number | null => {
    const record = records[index];
    if (!record || record.own) return null;
    const shown = shownFor(record);
    if (!shown.length && !maps(record, "parent"))
      return indexOf.get(record.existing?.parent_id ?? "") ?? null;
    if (!shown.length && !record.values.parent) return null;
    const found = shown.length
      ? shown
      : parentsOf(record, record.values.parent ?? "");
    const [target] = found;
    if (found.length !== 1 || !target) return null;
    return "index" in target ? target.index : (indexOf.get(target.id) ?? null);
  };

  /** Why nothing can go under or into a record an undo hid: this import leaves it hidden. */
  const hiddenLink = (
    field: ImportLink,
    record: SiteRecord | undefined,
    outcome: ImportOutcome | undefined,
  ): ImportReason | null =>
    record?.undone && outcome?.result !== "refreshed"
      ? { code: "unknown", field, value: record.code }
      : null;

  function settle(index: number, inLoop: boolean) {
    const file = records[index];
    if (!file) return;
    const { values, existing } = file;
    let reason = file.own;
    let location: string | null = null;
    const names = { parent: null, location: null } as Record<
      TreeLink,
      string | null
    >;

    const place = (
      field: TreeLink,
      among: Links,
      systems: ReadonlySet<string>,
      lists?: ReadonlySet<string>,
    ): Target | null => {
      const value = values[field];
      if (reason || !value) return null;
      const found = among.find(value, systems, lists);
      if (found.length === 1) return found[0] ?? null;
      const others =
        found.length === 0 ? among.elsewhere(value, systems, lists) : [];
      reason =
        found.length > 0
          ? { code: "ambiguous", field, value, matches: refsOf(found) }
          : others.length > 0
            ? {
                code: "ambiguous",
                field,
                value,
                matches: others.map((target) => refOf(target, false)),
              }
            : { code: "unknown", field, value };
      return null;
    };

    const system = new Set([systemOf(file.from)]);
    let parent = place("parent", parents, system, file.lists);
    const shown = shownFor(file);
    const parentValue =
      values.parent ?? (shown.length ? file.shown?.value : "");
    if (!reason && shown.length > 1)
      reason = {
        code: "ambiguous",
        field: "parent",
        value: parentValue ?? "",
        matches: refsOf(shown),
      };
    else if (!reason) parent ??= shown[0] ?? null;
    if (parent && parentValue) {
      const value = parentValue;
      const above = settledOf(parent);
      if (inLoop) reason = { code: "parent_loop", value };
      else if (
        // One already in Hum still holds what goes under it.
        !("id" in parent) &&
        above &&
        above.outcome.result !== "new"
      )
        reason = {
          code: "parent_error",
          value,
          parent: refOf(parent),
          ...(above.outcome.result === "left_out" && {
            left_out: above.outcome.name,
          }),
        };
      else if ("id" in parent) names.parent = here.get(parent.id)?.name ?? null;
      else names.parent = above?.outcome.name ?? null;
    }
    // A column the file doesn't fill says nothing, so Hum's own link stands.
    if (!maps(file, "parent") && existing?.parent_id)
      parent = { id: existing.parent_id };
    const parentLocation = parent && placeOf(parent);
    if (kind === "asset") {
      const placed = file.mixedLocation
        ? { id: file.mixedLocation }
        : place("location", places, file.from.links.get("location") ?? system);
      const given = placed && "id" in placed ? placed.id : null;
      if (
        given &&
        !file.mixedLocation &&
        locations.get(given)?.source_ids.includes(values.location ?? "")
      )
        for (const { source } of file.origins)
          prior.numbered.get("location")?.add(source);
      location = given ?? parentLocation;
      const at = given ? locationOutcomes.get(given) : undefined;
      const placeOutcome = at === undefined ? undefined : prior.outcomes[at];
      if (
        given?.startsWith("@") &&
        placeOutcome &&
        placeOutcome.result !== "new"
      )
        reason ??= {
          code: "parent_error",
          value: values.location ?? "",
          parent: refOf({ id: given }),
          ...(placeOutcome.result === "left_out" && {
            left_out: placeOutcome.name,
          }),
        };
      if (!existing && !file.unconfirmed && !location)
        reason ??= { code: "location_missing" };
      names.location =
        (location === null ? null : locations.get(location)?.name) ?? null;
      if (existing && isAsset(existing)) location ??= existing.location_id;
    }

    /** What Hum's own tree refuses, for a record this import would write. */
    const treeProblem = (): ImportReason | null => {
      const above = parent && "id" in parent ? here.get(parent.id) : undefined;
      const value = parentValue || above?.code || "";
      if (
        above &&
        isAsset(above) &&
        above.retired &&
        existing?.parent_id !== above.id &&
        !(existing && isAsset(existing) && existing.retired)
      )
        return { code: "parent_retired", value };
      if (parentLocation && parentLocation !== location)
        return { code: "parent_elsewhere", value };
      const hidden = hiddenLink(
        "parent",
        above,
        parent ? settledOf(parent)?.outcome : undefined,
      );
      if (hidden || !location) return hidden;
      return hiddenLink(
        "location",
        locations.get(location),
        prior.outcomes[locationOutcomes.get(location) ?? -1],
      );
    };

    let asset_type_id: string | null = null;
    const { types } = file.mapping;
    if (kind === "asset" && types && !existing) {
      const typed = typeFor(types, file.rows, values.name ?? "");
      const nameOf = (id: string) => site.types?.get(id)?.name ?? "";
      if ("unclear" in typed)
        reason ??= { code: "type_unclear", types: typed.unclear.map(nameOf) };
      else if (typed.type === "left_out") reason = { code: "left_out" };
      else if (typed.type && !site.types?.get(typed.type)?.usable)
        reason ??= { code: "type_unusable", value: nameOf(typed.type) };
      else asset_type_id = typed.type;
    }

    let result: ImportOutcome["result"] = "new";
    let refresh: PlannedRefresh | undefined;
    reason ??= file.unconfirmed;
    if (existing && !reason) {
      const decided = decide(existing, file, parent, location);
      const nameOf = (id: string | null) =>
        id && ((here.get(id) ?? locations.get(id))?.name ?? null);
      const differences = decided.differences.map(
        ({ field, hum, file: said }): ImportDifference => {
          if (field === "parent")
            return { field, hum: nameOf(hum), file: said && names.parent };
          return field === "location"
            ? { field, hum: nameOf(hum), file: nameOf(said) }
            : { field, hum, file: said };
        },
      );
      if (decided.kind === "skipped" && existing.edited) {
        result = "skipped";
        reason = { code: "edited", ...existing.edited, differences };
      } else if (decided.kind === "matched") result = "no_change";
      else {
        reason = treeProblem();
        if (!reason) {
          result = "refreshed";
          reason = { code: "refreshed", revived: decided.revive, differences };
          refresh = {
            id: existing.id,
            fields: decided.differences.map(({ field }) => field),
            before: Object.fromEntries(
              decided.differences.map(({ field, hum }) => [field, hum]),
            ),
            revive: decided.revive,
            edited: existing.edited ?? null,
          };
        }
      }
    } else if (!existing) reason ??= treeProblem();
    if (reason?.code === "left_out") result = "left_out";
    else if (reason && result !== "skipped" && result !== "refreshed")
      result = "error";

    const record: PlannedRecord | null =
      result === "new" || refresh
        ? {
            ...(refresh ? { refresh } : {}),
            outcome: index,
            name: values.name ?? "",
            parent:
              parent && "index" in parent ? { outcome: parent.index } : parent,
            location_id: location,
            ...(asset_type_id && { asset_type_id }),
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

  /** The record this import would write at a place in the tree, unless it is stopped. */
  const plannedAt = (
    at: NonNullable<PlannedRecord["parent"]>,
    stopped?: ReadonlySet<PlannedRecord>,
  ): PlannedRecord | null => {
    const index = "outcome" in at ? at.outcome : indexOf.get(at.id);
    const record = index === undefined ? null : settled[index]?.record;
    return record && !stopped?.has(record) ? record : null;
  };
  /** What a record sits under once the import has run. */
  const aboveAfter = (
    at: NonNullable<PlannedRecord["parent"]>,
    stopped?: ReadonlySet<PlannedRecord>,
  ): PlannedRecord["parent"] => {
    const record = plannedAt(at, stopped);
    if (record) return record.parent;
    const id = "id" in at ? here.get(at.id)?.parent_id : null;
    return id ? { id } : null;
  };
  const childrenOf = new Map<string, SiteRecord[]>();
  for (const child of here.values()) {
    if (!child.parent_id) continue;
    const siblings = childrenOf.get(child.parent_id);
    if (siblings) siblings.push(child);
    else childrenOf.set(child.parent_id, [child]);
  }

  /** Stops each refresh that Hum's tree can't take beside what stays put. */
  function treeHolds(): boolean {
    const stopped = new Set<PlannedRecord>();
    const isAt = (at: PlannedRecord["parent"], id: string) =>
      at !== null && "id" in at && at.id === id;
    // Children come after their parents in `written`, so what stays put is
    // known before the record above it is judged.
    for (const record of [...written].reverse()) {
      const { refresh } = record;
      const file = records[record.outcome];
      if (!refresh || !file) continue;
      const { id } = refresh;
      let reason: ImportReason | null = null;
      if (refresh.fields.includes("location")) {
        const child = childrenOf
          .get(id)
          ?.find(
            (c) =>
              isAt(aboveAfter({ id: c.id }, stopped), id) &&
              (plannedAt({ id: c.id }, stopped)?.location_id ??
                (isAsset(c) ? c.location_id : null)) !== record.location_id,
          );
        if (child) reason = { code: "child_elsewhere", value: child.code };
      }
      if (refresh.fields.includes("parent")) {
        const seen = new Set<string>();
        let above = record.parent;
        while (above && !isAt(above, id)) {
          const key = "id" in above ? above.id : `#${above.outcome}`;
          if (seen.has(key)) break;
          seen.add(key);
          above = aboveAfter(above, stopped);
        }
        if (isAt(above, id))
          reason = { code: "parent_loop", value: file.values.parent ?? "" };
      }
      if (!reason) continue;
      file.own = reason;
      stopped.add(record);
    }
    return stopped.size === 0;
  }

  // Each record waits for the one it goes under. A walk that comes back to
  // itself is a loop, and what hangs off a loop errors with it.
  do {
    settled = records.map(() => null);
    written = [];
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
  } while (!treeHolds());

  return {
    outcomes: settled.flatMap((s) => (s ? [s.outcome] : [])),
    existing: records.map(({ existing }) => existing?.id ?? null),
    records: topDown(written),
  };

  /**
   * Each record after every other one above it once the import has run, past
   * what only Hum holds too: Hum checks for a loop at each write.
   */
  function topDown(all: readonly PlannedRecord[]): PlannedRecord[] {
    const sorted = new Set<PlannedRecord>();
    const add = (record: PlannedRecord) => {
      if (sorted.has(record)) return;
      for (let at = record.parent; at; at = aboveAfter(at)) {
        const above = plannedAt(at);
        if (!above) continue;
        add(above);
        break;
      }
      sorted.add(record);
    };
    for (const record of all) add(record);
    return [...sorted];
  }

  /** What becomes of a matched record, by the links as resolved. Only matched columns count. */
  function decide(
    existing: SiteRecord | SiteAsset,
    file: FileRecord,
    parent: Target | null,
    location: string | null,
  ) {
    const { values } = file;
    const asset = isAsset(existing) ? existing : null;
    const nameplate = (of: (field: keyof Nameplate) => string | null) =>
      Object.fromEntries(
        nameplateFields
          .filter((field) => asset && maps(file, field))
          .map((field) => [field, of(field)]),
      );
    const { outcomes } = decideRefresh(
      "",
      [
        {
          kind,
          source_id: file.source_id,
          values: {
            name: values.name,
            ...(maps(file, "parent") && {
              parent:
                parent && ("id" in parent ? parent.id : `#${parent.index}`),
            }),
            ...(asset && { location }),
            ...nameplate((field) => values[field] ?? null),
          },
        },
      ],
      [
        {
          id: existing.id,
          site_id: "",
          kind,
          source_ids: file.source_id ? [file.source_id] : [],
          values: {
            name: existing.name,
            parent: existing.parent_id,
            ...(asset && { location: asset.location_id }),
            ...nameplate((field) => asset?.[field] ?? null),
          },
          editedBy: existing.edited?.by ?? null,
          undone: existing.undone ?? false,
        },
      ],
    );
    const [decided] = outcomes;
    const none = { kind: "matched" as const, revive: false, differences: [] };
    if (decided?.kind !== "refreshed" && decided?.kind !== "skipped")
      return none;
    return {
      kind: decided.kind,
      revive: decided.kind === "refreshed" && decided.revive,
      differences: decided.differences.flatMap(
        ({ field, hum = null, file: said = null }) =>
          isField(field) && isText(hum) && isText(said)
            ? [{ field, hum, file: said }]
            : [],
      ),
    };
  }
}

const isText = (value: unknown): value is string | null =>
  value === null || typeof value === "string";
type RefreshField = Exclude<(typeof importFields.asset)[number], "attachments">;
const isField = (field: string): field is RefreshField =>
  field !== "attachments" && importFields.asset.some((f) => f === field);
