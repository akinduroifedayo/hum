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
import type { FileRecord, Values } from "./import-plan.ts";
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

/** What the site's meter says that an import can compare or build on. */
export interface SiteMeter
  extends Pick<Meter, "id" | "name" | "asset_id" | "kind" | "unit"> {
  /** A meter has no code, so an error names it by its name. */
  code: string;
  source_ids: readonly string[];
  /** Read only for the meters the files name. */
  history: { last: number | null; reset: boolean; adjustment: number } | null;
}

export interface SitePm {
  id: string;
  code: string;
  source_ids: readonly string[];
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
  /** What becomes of it here, when the files hold it too. */
  outcome?: Pick<ImportOutcome, "result" | "name">;
}
export interface AssetLink extends Link {
  retired: boolean;
}
interface MeterLink extends Link {
  /** Null when the files' own row for it names no asset Hum can use. */
  asset_id: string | null;
  reading: number | null;
  reset: boolean;
}

/** Records by every name a file can give them. Adding one again updates it. */
export class Links<T extends Link> {
  readonly #names = new Map<string, Set<string>>();
  readonly #records = new Map<string, T>();

  add(names: Iterable<string>, link: T) {
    this.#records.set(link.id, link);
    for (const name of names)
      this.#names.set(
        name,
        (this.#names.get(name) ?? new Set<string>()).add(link.id),
      );
  }
  find(name: string): T[] {
    return [...(this.#names.get(name) ?? [])].flatMap(
      (id) => this.get(id) ?? [],
    );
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

/** How a file record is named to a person who has to find it. */
export const refOf = (record: FileRecord): ImportRef =>
  record.source_id
    ? { by: "source", value: record.source_id }
    : {
        by: "row",
        value: record.rows[0] ?? 0,
        ...(record.origins[0] ? { source: record.origins[0].source } : {}),
      };

/** Every name another row can use for this record. */
export const namesIn = ({ names, source_id }: FileRecord) => [
  ...names,
  ...(source_id ? [source_id] : []),
];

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
      : reason.code === "differs"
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
): { link: T } | { reason: ImportReason } {
  const [link] = found;
  if (!link) return { reason: { code: "unknown", field, value } };
  if (found.length > 1)
    return {
      reason: {
        code: "ambiguous",
        field,
        value,
        matches: found.map(({ ref }) => ref),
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

function assetOf(record: FileRecord, assets: Links<AssetLink>) {
  const linked = assets.get(record.rowAsset);
  const value = record.values.asset ?? "";
  if (!linked && !value)
    return { reason: { code: "blank", field: "asset" } } as const;
  return settleLink("asset", value, linked ? [linked] : assets.find(value));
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
  { mapping, rowAsset }: FileRecord,
  compared: readonly Compared[],
): ImportReason | null {
  const differences = compared.flatMap(({ same, ...difference }) =>
    !same &&
    (mapping.columns.includes(difference.field) ||
      (difference.field === "asset" && rowAsset))
      ? [difference]
      : [],
  );
  return differences.length > 0 ? { code: "differs", differences } : null;
}

const compareLink = (
  field: "asset" | "meter",
  links: Links<Link>,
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
  assets: Links<AssetLink>;
}

const contextOf = (
  { now, site }: PlanAt,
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
  at: PlanAt,
  offset: number,
) {
  const meters: PlannedMeter[] = [];
  const links = new Links<MeterLink>();
  for (const { id, name, source_ids, asset_id, history } of at.site.meters)
    links.add([...source_ids, name], {
      id,
      name,
      ref: { by: "code", value: name },
      asset_id,
      reading: history?.last ?? null,
      reset: history?.reset ?? false,
    });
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
        return differing(record, [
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
    links.add(namesIn(record), {
      ...(links.get(meter?.id) ?? {
        id: plannedId(index + offset),
        name: outcome.name,
        asset_id: asset?.id ?? null,
        reading,
        reset: false,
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
  { rowMeter, values }: FileRecord,
  asset: AssetLink,
  meters: Links<MeterLink>,
): { link: MeterLink } | { reason: ImportReason } | null {
  const value = values.meter ?? "";
  if (!value) {
    // Only a row that counts by a meter takes the one beside it.
    const linked =
      values.meter_interval || values.last_done_reading
        ? meters.get(rowMeter)
        : undefined;
    return linked ? settleLink("meter", linked.name, [linked]) : null;
  }
  const found = meters.find(value);
  const on = found.filter(({ asset_id }) => asset_id === asset.id);
  // A row of the files with that name, whose own asset didn't settle.
  const unsettled = found.filter(({ asset_id }) => asset_id === null);
  return settleLink("meter", value, on.length > 0 ? on : unsettled);
}

const digestOf = (text: string | undefined) =>
  text ? cellDigest(Buffer.from(text)) : null;

/** Plans a file's PMs, each Switched off, with its safety cells as they are. */
export function planPms(
  records: readonly FileRecord[],
  matched: readonly (SitePm | null)[],
  at: PlanAt & { meters: Links<MeterLink> },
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
      if (pm) return differing(record, differences(record, pm, mapped, at));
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
  at: { assets: Links<AssetLink>; meters: Links<MeterLink> },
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
