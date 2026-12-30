import {
  addDays,
  type ImportDifference,
  type ImportField,
  type ImportKind,
  type ImportOutcome,
  type ImportReason,
  type ImportRef,
  type Meter,
} from "@hum/session";
import type { FileRecord, SiteRecord, Values } from "./import-plan.ts";
import {
  cellDigest,
  MAX_CELL_BYTES,
  startConflicts,
} from "./import-pm-writes.ts";
import {
  type ImportContext,
  type MappedMeter,
  type MappedPm,
  mapPmRecord,
} from "./import-pms.ts";

/** Which file gave the record its old number. */
type Sourced = Pick<
  SiteRecord,
  "source_ids" | "systems" | "lists" | "matched" | "batch" | "edited"
>;

/** What the site's meter says that an import can compare or build on. */
export interface SiteMeter
  extends Pick<Meter, "id" | "name" | "asset_id" | "kind" | "unit">,
    Sourced {
  /** A meter has no code, so an error names it by its name. */
  code: string;
  /** Read only for the meters the files name. */
  history: { last: number | null; reset: boolean; adjustment: number } | null;
}

export interface SitePm extends Sourced {
  switched_off_by_import: boolean;
  id: string;
  code: string;
  title: string;
  asset_id: string;
  mode: string;
  interval_days: number | null;
  start_on: string | null;
  meter_id: string | null;
  meter_interval: number | null;
  start_reading: number | null;
  /** The digest of each safety cell its import brought in. */
  safety: Partial<Record<ImportField, string>>;
}

/** What the site holds that meters and PMs depend on. */
export interface PmSite {
  today: string;
  time_zone: string;
  share: number;
  meters: readonly SiteMeter[];
  pms: readonly SitePm[];
}

/** A record a row can name: in Hum already, or another record of this import. */
export interface Link {
  id: string;
  name: string;
  ref: ImportRef;
  /** Its Hum code or its row, which no record of another system shares. */
  apart: ImportRef;
  /** What becomes of it here, when the files hold it too. */
  outcome?: Pick<ImportOutcome, "result" | "name">;
}
export interface AssetLink extends Link {
  retired: boolean;
  /** An undone import kept it, out of everyday lists. */
  hidden: boolean;
}
interface MeterLink extends Link {
  /** Null when the files' own row for it names no asset Hum can use. */
  asset_id: string | null;
  reading: number | null;
  reset: boolean;
}

/** Finds the records a row can mean by a name or number, as its own system gave it. */
export interface LinkSearch {
  /** Lets other rows name this file's record. */
  add(record: FileRecord, id: string): void;
  find(value: string, record: FileRecord): string[];
  /** What only other systems call that. */
  elsewhere(value: string, record: FileRecord): string[];
}

/** The records rows can name. Adding one again updates it. */
export class LinkedRecords<T extends Link> {
  readonly #search: LinkSearch;
  readonly #records = new Map<string, T>();

  constructor(search: LinkSearch) {
    this.#search = search;
  }
  /** One already in Hum. */
  set(link: T) {
    this.#records.set(link.id, link);
  }
  /** One of the files. */
  add(record: FileRecord, link: T) {
    this.set(link);
    this.#search.add(record, link.id);
  }
  find(value: string, record: FileRecord): T[] {
    return this.#search.find(value, record).flatMap((id) => this.get(id) ?? []);
  }
  elsewhere(value: string, record: FileRecord): T[] {
    return this.#search
      .elsewhere(value, record)
      .flatMap((id) => this.get(id) ?? []);
  }
  get(id: string | null | undefined): T | undefined {
    return id ? this.#records.get(id) : undefined;
  }
}

const PLANNED = "00000000-0000-4000-8000-";
/** Stands for a record of this import until its row is written. */
export const plannedId = (outcome: number) =>
  PLANNED + outcome.toString(16).padStart(12, "0");

export interface PlannedMeter
  extends Pick<MappedMeter, "fields" | "starting_reading"> {
  outcome: number;
}
export interface PlannedPm extends Pick<MappedPm, "draft" | "safety"> {
  outcome: number;
}

export const rowOf = ({ rows, origins }: FileRecord): ImportRef => ({
  by: "row",
  value: rows[0] ?? 0,
  ...(origins[0] ? { source: origins[0].source } : {}),
});
/** How a file record is named to a person who has to find it. */
export const refOf = (record: FileRecord): ImportRef =>
  record.source_id ? { by: "source", value: record.source_id } : rowOf(record);

/** Files of two sources can hold one number each: those go by what tells them apart. */
const refsOf = (links: readonly Link[]): ImportRef[] =>
  links.map(({ ref, apart }) =>
    links.filter((l) => l.ref.by === ref.by && l.ref.value === ref.value)
      .length > 1
      ? apart
      : ref,
  );

/** What stops a meter's or PM's row before anything it names is looked up. */
export function pmProblem(values: Values): ImportReason | null {
  for (const [field, limit] of [
    ["name", 160],
    ["unit", 32],
  ] as const)
    if ((values[field] ?? "").length > limit)
      return { code: "too_long", field };
  for (const field of ["steps", "checklist", "procedure"] as const)
    if (Buffer.byteLength(values[field] ?? "") > MAX_CELL_BYTES)
      return { code: "too_long", field };
  return null;
}

const resultOf = (
  reason: ImportReason | null,
  existing: boolean,
): ImportOutcome["result"] =>
  reason === null
    ? existing
      ? "no_change"
      : "new"
    : reason.code === "left_out"
      ? "left_out"
      : reason.code === "refreshed"
        ? "refreshed"
        : reason.code === "edited" || reason.code === "differs"
          ? "skipped"
          : "error";

const outcomeOf = (
  kind: ImportKind,
  record: FileRecord,
  existing: boolean,
  reason: ImportReason | null,
  name: string,
  asset: AssetLink | undefined,
): ImportOutcome => ({
  kind,
  origins: record.origins,
  rows: record.rows,
  source_id: record.source_id,
  name,
  result: resultOf(reason, existing),
  reason,
  parent: asset?.name ?? null,
  location: null,
});

/** The one record a row names, or why there isn't one it can use. */
function settleLink<T extends Link>(
  field: "asset" | "meter",
  value: string,
  found: readonly T[],
  elsewhere: readonly T[] = [],
): { link: T } | { reason: ImportReason } {
  const [link] = found;
  if (!link)
    return {
      reason:
        elsewhere.length > 0
          ? {
              code: "ambiguous",
              field,
              value,
              matches: elsewhere.map(({ apart }) => apart),
            }
          : { code: "unknown", field, value },
    };
  if (found.length > 1)
    return {
      reason: {
        code: "ambiguous",
        field,
        value,
        matches: refsOf(found),
      },
    };
  const { outcome, id, ref } = link;
  const out = outcome?.result === "left_out" && id.startsWith(PLANNED);
  if (outcome?.result === "error" || out)
    return {
      reason: {
        code: "link_error",
        field,
        parent: ref,
        ...(out && { left_out: outcome.name }),
      },
    };
  return { link };
}

function assetOf(record: FileRecord, assets: LinkedRecords<AssetLink>) {
  const linked = assets.get(record.rowAsset);
  const value = record.values.asset ?? "";
  if (!linked && !value)
    return { reason: { code: "blank", field: "asset" } } as const;
  const settled = settleLink(
    "asset",
    value,
    linked ? [linked] : assets.find(value, record),
    linked ? [] : assets.elsewhere(value, record),
  );
  // Nothing goes on an asset an undo hid, unless this import brings it back.
  if (
    "link" in settled &&
    settled.link.hidden &&
    settled.link.outcome?.result !== "refreshed"
  ) {
    const { apart } = settled.link;
    return {
      reason: { code: "unknown", field: "asset", value: String(apart.value) },
    } as const;
  }
  return settled;
}

type MapError = Extract<ReturnType<typeof mapPmRecord>, { kind: "error" }>;

/** The mapper's refusal as the import reports it, with the cell as the file has it. */
function reasonOf(error: MapError, given: Values): ImportReason {
  if (error.code === "invalid_pm")
    return {
      code: "invalid_pm",
      problems: error.problems,
      meter_problems: error.meterProblems,
    };
  const { code, field } = error;
  if (field === "source_id")
    return code === "too_long"
      ? { code, field }
      : { code: "source_id_missing" };
  if (code === "too_long") return { code, field };
  const value = given[field] ?? "";
  if (code === "blank" || value === "") return { code: "blank", field };
  // What a row names was settled before the mapper saw it.
  if (code === "unknown" || code === "ambiguous")
    throw new Error(`import ${field} unsettled`);
  return { code, field, value };
}

interface Compared extends ImportDifference {
  same: boolean;
}
const compare = (
  field: ImportField,
  hum: string | number | null,
  file: string | number | null,
): Compared => ({
  field,
  hum: hum === null ? null : String(hum),
  file: file === null ? null : String(file),
  same: hum === file,
});

/** The matched columns that don't say what Hum has. */
function differing(
  { mapping, rowAsset, values }: FileRecord,
  current: SiteMeter | SitePm,
  compared: readonly Compared[],
): ImportReason | null {
  const differences = compared.flatMap(({ same, ...difference }) =>
    !same &&
    (mapping.columns.includes(difference.field) ||
      (difference.field === "asset" && rowAsset))
      ? [difference]
      : [],
  );
  if (current.edited) return { code: "edited", ...current.edited, differences };
  if (!differences.length) return null;
  // A changed procedure needs review. Relinking equipment, changing a dial's
  // meaning or rewriting service history also requires the manual workflow.
  const safe =
    "title" in current
      ? current.switched_off_by_import &&
        differences.every(({ field, hum, file }) => {
          if (field === "title" || field === "mode") return true;
          // Keep both the trigger and its starting point. A first-due date
          // implies a different start when the interval changes.
          if (hum === null || file === null) return false;
          return (
            field === "meter_interval" ||
            (field === "interval_days" && !values.first_due)
          );
        })
      : differences.every(({ field }) => field === "name");
  return safe
    ? { code: "refreshed", revived: false, differences }
    : { code: "differs", differences };
}

const compareLink = (
  field: "asset" | "meter",
  links: LinkedRecords<Link>,
  hum: string | null,
  file: string | null,
): Compared => ({
  field,
  hum: links.get(hum)?.name ?? null,
  file: links.get(file)?.name ?? null,
  same: hum === file,
});

interface PlanAt {
  now: Date;
  site: PmSite;
  assets: LinkedRecords<AssetLink>;
}

const contextOf = (
  { now, site }: Pick<PlanAt, "now" | "site">,
  asset: AssetLink,
  meters: ImportContext["meters"] = new Map(),
): ImportContext => ({
  now,
  timeZone: site.time_zone,
  siteShare: site.share,
  assets: new Map([[asset.id, [asset.id]]]),
  meters,
});

/**
 * Plans a file's meters. `links` gives the PMs of the same import every
 * meter they can name: the site's and the files' own.
 */
export function planMeters(
  records: readonly FileRecord[],
  matched: readonly (SiteMeter | null)[],
  at: PlanAt & { search: LinkSearch },
  offset: number,
) {
  const meters: PlannedMeter[] = [];
  const links = new LinkedRecords<MeterLink>(at.search);
  for (const { id, name, asset_id, history } of at.site.meters) {
    const ref = { by: "code", value: name } as const;
    links.set({
      id,
      name,
      ref,
      apart: ref,
      asset_id,
      reading: history?.last ?? null,
      reset: history?.reset ?? false,
    });
  }
  let no_kind = 0;
  const outcomes = records.map((record, index) => {
    const { mapping, values, given } = record;
    const meter = matched[index] ?? null;
    let asset: AssetLink | undefined;
    let reading: number | null = null;

    const settle = (): ImportReason | null => {
      if (record.own) return record.own;
      const found = assetOf(record, at.assets);
      if ("reason" in found) return found.reason;
      asset = found.link;
      if (!values.meter_kind && !meter) {
        no_kind++;
        if (mapping.meter_kind === null) return { code: "left_out" };
      }
      const kind = values.meter_kind ?? mapping.meter_kind ?? meter?.kind;
      if (!kind) return { code: "blank", field: "meter_kind" };
      const mapped = mapPmRecord(
        {
          ...record,
          values: {
            ...values,
            kind: "meter",
            meter_kind: kind === "hours" ? "hours" : "counter",
            asset: asset.id,
          },
        },
        contextOf(at, asset),
      );
      if (mapped.kind === "error") return reasonOf(mapped, given);
      if (mapped.kind !== "meter") throw new Error("import meter unmapped");
      const { fields, starting_reading } = mapped;
      if (meter)
        // Its readings are Hum's own by now, so the file's is never compared.
        return differing(record, meter, [
          compare("name", meter.name, fields.name),
          compareLink("asset", at.assets, meter.asset_id, asset.id),
          compare("meter_kind", meter.kind, fields.kind),
          compare("unit", meter.unit, fields.unit),
        ]);
      reading = starting_reading;
      meters.push({ outcome: index + offset, fields, starting_reading });
      return null;
    };
    const reason = settle();
    const outcome = outcomeOf(
      "meter",
      record,
      meter !== null,
      reason,
      values.name ?? "",
      asset,
    );
    links.add(record, {
      ...(links.get(meter?.id) ?? {
        id: plannedId(index + offset),
        name: outcome.name,
        asset_id: asset?.id ?? null,
        reading,
        reset: false,
        apart: rowOf(record),
      }),
      ref: refOf(record),
      outcome,
    });
    return outcome;
  });
  return { outcomes, meters, no_kind, links };
}

/** The meter a PM's row names, among those on its asset. Null when it names none. */
function meterOf(
  record: FileRecord,
  asset: AssetLink,
  meters: LinkedRecords<MeterLink>,
): { link: MeterLink } | { reason: ImportReason } | null {
  const { rowMeter, values } = record;
  const value = values.meter ?? "";
  if (!value) {
    // Only a row that counts by a meter takes the one beside it.
    const linked =
      values.meter_interval || values.last_done_reading
        ? meters.get(rowMeter)
        : undefined;
    return linked ? settleLink("meter", linked.name, [linked]) : null;
  }
  const found = meters.find(value, record);
  const isOn = ({ asset_id }: MeterLink) => asset_id === asset.id;
  const on = found.filter(isOn);
  // A row of the files with that name, whose own asset didn't settle.
  const unsettled = found.filter(({ asset_id }) => asset_id === null);
  return settleLink(
    "meter",
    value,
    on.length > 0 ? on : unsettled,
    meters.elsewhere(value, record).filter(isOn),
  );
}

const digestOf = (text: string | undefined) =>
  text ? cellDigest(Buffer.from(text)) : null;

/** Plans a file's PMs, each Switched off, with its safety cells as they are. */
export function planPms(
  records: readonly FileRecord[],
  matched: readonly (SitePm | null)[],
  at: PlanAt & { meters: LinkedRecords<MeterLink> },
  offset: number,
) {
  const pms: PlannedPm[] = [];
  const outcomes = records.map((record, index) => {
    const { values, given } = record;
    const pm = matched[index] ?? null;
    let asset: AssetLink | undefined;

    const settle = (): ImportReason | null => {
      if (record.own) return record.own;
      const found = assetOf(record, at.assets);
      if ("reason" in found) return found.reason;
      asset = found.link;
      if (asset.retired && !pm)
        return { code: "asset_retired", value: asset.name };
      const metered = meterOf(record, asset, at.meters);
      if (metered && "reason" in metered) return metered.reason;
      const meter = metered?.link;
      const mapped = mapPmRecord(
        {
          ...record,
          values: {
            ...values,
            kind: "pm",
            mode:
              (values.mode ?? pm?.mode) === "floating" ? "floating" : "fixed",
            asset: asset.id,
            meter: meter?.id,
          },
        },
        contextOf(
          at,
          asset,
          meter &&
            new Map([
              [
                meter.id,
                [{ id: meter.id, asset_id: asset.id, reading: meter.reading }],
              ],
            ]),
        ),
      );
      if (mapped.kind === "error") return reasonOf(mapped, given);
      if (mapped.kind !== "pm") throw new Error("import PM unmapped");
      const { draft, safety } = mapped;
      if (pm) return differing(record, pm, differences(record, pm, mapped, at));
      if (
        meter &&
        startConflicts(Number(draft.start_reading), meter.reading, meter.reset)
      )
        return {
          code: "conflict",
          field: "last_done_reading",
          value: given.last_done_reading ?? "",
        };
      pms.push({ outcome: index + offset, draft, safety });
      return null;
    };
    const reason = settle();
    return outcomeOf(
      "pm",
      record,
      pm !== null,
      reason,
      values.name ?? values.title ?? "",
      asset,
    );
  });
  return { outcomes, pms };
}

function differences(
  { values }: FileRecord,
  pm: SitePm,
  { draft, safety }: MappedPm,
  at: {
    assets: LinkedRecords<AssetLink>;
    meters: LinkedRecords<MeterLink>;
  },
): Compared[] {
  const timed = draft.trigger !== "meter";
  const number = (typed: string | undefined) => (typed ? Number(typed) : null);
  const { start_on, interval_days } = pm;
  return [
    compare("title", pm.title, draft.title),
    compareLink("asset", at.assets, pm.asset_id, draft.asset_id),
    ...(values.mode ? [compare("mode", pm.mode, draft.mode)] : []),
    compare(
      "interval_days",
      interval_days,
      timed ? number(draft.interval_days) : null,
    ),
    ...(values.first_due
      ? [
          compare(
            "first_due",
            start_on && interval_days !== null
              ? addDays(start_on, interval_days)
              : null,
            values.first_due,
          ),
        ]
      : []),
    ...(values.last_done_on
      ? [compare("last_done_on", start_on, values.last_done_on)]
      : []),
    compareLink("meter", at.meters, pm.meter_id, draft.meter_id || null),
    compare("meter_interval", pm.meter_interval, number(draft.meter_interval)),
    ...(values.last_done_reading
      ? [
          compare(
            "last_done_reading",
            pm.start_reading,
            number(draft.start_reading),
          ),
        ]
      : []),
    ...(["steps", "checklist", "procedure"] as const).map((field) => ({
      field,
      hum: null,
      file: null,
      text: true as const,
      same: (pm.safety[field] ?? null) === digestOf(safety[field]),
    })),
  ];
}
