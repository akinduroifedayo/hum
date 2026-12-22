import { t } from "@hum/i18n/session";
import { type BacklogPlace, backlogAssetText } from "./backlog.ts";
import type { backlogSortDirections } from "./backlog-sort.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import type { PartMovementKind, PartUsagePage } from "./part-usage.ts";
import type { ReportFigure } from "./report-builder.ts";
import { isDay } from "./schedule.ts";

const capability = {
  source: "part_usage",
  dated: true,
  groups: ["part_storeroom", "part", "storeroom"],
  filters: ["part", "storeroom"],
  records: ["part", "storeroom"],
  columns: ["date", "part", "storeroom", "kind", "quantity", "workOrder"],
  sorts: ["date", "part", "storeroom"],
  unit: "stock_units",
} as const;

export const PART_USAGE_MEASURES = {
  parts_issued: capability,
  parts_returned: capability,
  parts_net_used: capability,
} as const;

export type PartUsageMeasure = keyof typeof PART_USAGE_MEASURES;
export type PartUsageGrouping = (typeof capability)["groups"][number];

/** How the three quantities are counted, in the reader's language. */
export const partUsageDefinition = (): string =>
  t("session.report-parts.definition");

const usageKinds = [
  "issue",
  "return",
] as const satisfies readonly PartMovementKind[];

export interface PartUsageReportMovement {
  id: string;
  kind: (typeof usageKinds)[number];
  made_at: string;
  /** In the part's stock unit, always above zero. */
  quantity: string;
  part: { id: string; code: string; name: string; stock_unit: string };
  storeroom: { id: string; name: string };
  bin: { id: string; name: string };
  /** What a return gives back; it may be from before the period. */
  original_issue: { id: string; made_at: string } | null;
  work_order: { id: string; code: string } | null;
  asset: BacklogPlace | null;
  cost_centre: string | null;
  /** The charge awaits review; the quantity stands either way. */
  pending: boolean;
}

export interface PartUsageReportAnswer {
  as_of: string;
  range: { from: string; to: string; today: string };
  movements: PartUsageReportMovement[];
}

export interface PartUsageReportView {
  readonly filters: Readonly<
    Record<(typeof capability)["filters"][number], string | null>
  >;
  readonly group: PartUsageGrouping | null;
  readonly sort: {
    readonly field: (typeof capability)["sorts"][number];
    readonly direction: (typeof backlogSortDirections)[number];
  };
}

export interface PartUsageTotals {
  units: string[];
  /** Null when the parts are held in different units, which never add up. */
  usage: PartUsagePage["usage"] | null;
  issues: number;
  returns: number;
}

export interface PartUsageGroup extends PartUsageTotals {
  key: string;
  label: string;
  part: string | null;
  storeroom: string | null;
}

export interface PartUsageReport {
  total: PartUsageTotals;
  groups: PartUsageGroup[];
  movements: PartUsageReportMovement[];
}

const partText = ({ part }: PartUsageReportMovement) => backlogAssetText(part);

type GroupPlace = Pick<PartUsageGroup, "key" | "label" | "part" | "storeroom">;

const placeOf: Record<
  PartUsageGrouping,
  (movement: PartUsageReportMovement) => GroupPlace
> = {
  part: (movement) => ({
    key: movement.part.id,
    label: partText(movement),
    part: movement.part.id,
    storeroom: null,
  }),
  storeroom: ({ storeroom }) => ({
    key: storeroom.id,
    label: storeroom.name,
    part: null,
    storeroom: storeroom.id,
  }),
  part_storeroom: (movement) => ({
    key: `${movement.part.id}:${movement.storeroom.id}`,
    label: [partText(movement), movement.storeroom.name].join(" · "),
    part: movement.part.id,
    storeroom: movement.storeroom.id,
  }),
};

const compareCodes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const compareBy: Record<
  PartUsageReportView["sort"]["field"],
  (a: PartUsageReportMovement, b: PartUsageReportMovement) => number
> = {
  date: (a, b) => compareCodes(a.made_at, b.made_at),
  part: (a, b) => partText(a).localeCompare(partText(b)),
  storeroom: (a, b) => a.storeroom.name.localeCompare(b.storeroom.name),
};

function quantityText(thousandths: bigint): string {
  const sign = thousandths < 0n ? "-" : "";
  const size = thousandths < 0n ? -thousandths : thousandths;
  const digits = String(size).padStart(4, "0");
  return `${sign}${digits.slice(0, -3)}.${digits.slice(-3)}`;
}

function totalsOf(
  movements: readonly PartUsageReportMovement[],
): PartUsageTotals {
  const held = new Set(movements.map(({ part }) => part.stock_unit));
  const units = [...held].sort();
  const sums = { issue: 0n, return: 0n };
  const counts = { issue: 0, return: 0 };
  for (const { kind, quantity } of movements) {
    sums[kind] += BigInt(quantity.replace(".", ""));
    counts[kind] += 1;
  }
  return {
    units,
    usage:
      units.length > 1
        ? null
        : {
            issued: quantityText(sums.issue),
            returned: quantityText(sums.return),
            netUsed: quantityText(sums.issue - sums.return),
          },
    issues: counts.issue,
    returns: counts.return,
  };
}

/** The total, every group and the evidence all come from the same movements. */
export function partUsageReport(
  all: readonly PartUsageReportMovement[],
  { filters, group, sort }: PartUsageReportView,
): PartUsageReport {
  const sign = sort.direction === "asc" ? 1 : -1;
  const movements = all
    .filter(
      ({ part, storeroom }) =>
        (filters.part === null || part.id === filters.part) &&
        (filters.storeroom === null || storeroom.id === filters.storeroom),
    )
    .sort(
      (a, b) =>
        sign * compareBy[sort.field](a, b) ||
        compareCodes(b.made_at, a.made_at) ||
        compareCodes(b.id, a.id),
    );
  const found = new Map<
    string,
    { place: GroupPlace; rows: PartUsageReportMovement[] }
  >();
  if (group !== null)
    for (const movement of movements) {
      const place = placeOf[group](movement);
      const held = found.get(place.key);
      if (held) held.rows.push(movement);
      else found.set(place.key, { place, rows: [movement] });
    }
  return {
    total: totalsOf(movements),
    groups: [...found.values()]
      .map(({ place, rows }) => ({ ...place, ...totalsOf(rows) }))
      .sort(
        (a, b) => a.label.localeCompare(b.label) || compareCodes(a.key, b.key),
      ),
    movements,
  };
}

const measured: Record<
  PartUsageMeasure,
  {
    quantity: keyof PartUsagePage["usage"];
    kinds: readonly PartUsageReportMovement["kind"][];
  }
> = {
  parts_issued: { quantity: "issued", kinds: ["issue"] },
  parts_returned: { quantity: "returned", kinds: ["return"] },
  parts_net_used: { quantity: "netUsed", kinds: usageKinds },
};

/** One measure of a total or group, as the report builder shows figures. */
export function partUsageFigure(
  measure: PartUsageMeasure,
  { usage, issues, returns }: PartUsageTotals,
): ReportFigure {
  const { quantity, kinds } = measured[measure];
  const counts = { issue: issues, return: returns };
  const records = kinds.reduce((sum, kind) => sum + counts[kind], 0);
  return {
    value: usage === null ? null : Number(usage[quantity]),
    records,
    counted: usage === null ? 0 : records,
  };
}

/** The movements behind one measure of the whole report, or of one group. */
export const partUsageEvidence = (
  { movements }: Pick<PartUsageReport, "movements">,
  measure: PartUsageMeasure,
  group?: Pick<PartUsageGroup, "part" | "storeroom">,
): PartUsageReportMovement[] =>
  movements.filter(
    ({ kind, part, storeroom }) =>
      measured[measure].kinds.includes(kind) &&
      (!group?.part || part.id === group.part) &&
      (!group?.storeroom || storeroom.id === group.storeroom),
  );

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function matching(value: unknown, pattern: RegExp, path: string): string {
  const text = str(value, path);
  if (!pattern.test(text)) throw new SessionViewError(`${path} is not valid`);
  return text;
}

function timeAt(value: unknown, path: string): string {
  const at = matching(value, /^\d{4}-\d{2}-\d{2}T[\d:]{8}\.\d+Z$/, path);
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

function dayAt(value: unknown, path: string): string {
  if (!isDay(value)) throw new SessionViewError(`${path} is not a day`);
  return value;
}

function namedAt(value: unknown, path: string): { id: string; name: string } {
  const { id, name } = objectAt(value, path);
  return { id: str(id, `${path}.id`), name: str(name, `${path}.name`) };
}

const orNull = <T>(
  value: unknown,
  read: (value: unknown, path: string) => T,
  path: string,
): T | null => (value === null ? null : read(value, path));

export function parsePartUsageMovement(
  value: unknown,
): PartUsageReportMovement {
  const row = objectAt(value, "movement");
  const kind = usageKinds.find((each) => each === row.kind);
  if (!kind) throw new SessionViewError("movement.kind is not usage");
  const original_issue = orNull(
    row.original_issue,
    (issue, path) => {
      const { id, made_at } = objectAt(issue, path);
      return {
        id: str(id, `${path}.id`),
        made_at: timeAt(made_at, `${path}.made_at`),
      };
    },
    "movement.original_issue",
  );
  if ((kind === "return") !== (original_issue !== null))
    throw new SessionViewError("movement does not match its original issue");
  const part = objectAt(row.part, "movement.part");
  return {
    id: str(row.id, "movement.id"),
    kind,
    made_at: timeAt(row.made_at, "movement.made_at"),
    quantity: matching(row.quantity, /^\d+\.\d{3}$/, "movement.quantity"),
    part: {
      ...namedAt(part, "movement.part"),
      code: str(part.code, "movement.part.code"),
      stock_unit: str(part.stock_unit, "movement.part.stock_unit"),
    },
    storeroom: namedAt(row.storeroom, "movement.storeroom"),
    bin: namedAt(row.bin, "movement.bin"),
    original_issue,
    work_order: orNull(
      row.work_order,
      (order, path) => {
        const { id, code } = objectAt(order, path);
        return { id: str(id, `${path}.id`), code: str(code, `${path}.code`) };
      },
      "movement.work_order",
    ),
    asset: orNull(
      row.asset,
      (asset, path) => ({
        ...namedAt(asset, path),
        code: orNull(objectAt(asset, path).code, str, `${path}.code`),
      }),
      "movement.asset",
    ),
    cost_centre: orNull(row.cost_centre, str, "movement.cost_centre"),
    pending: bool(row.pending, "movement.pending"),
  };
}

export function parsePartUsageReport(value: unknown): PartUsageReportAnswer {
  const answer = objectAt(value, "usage");
  const range = objectAt(answer.range, "range");
  if (!Array.isArray(answer.movements))
    throw new SessionViewError("movements is not a list");
  const movements = answer.movements.map(parsePartUsageMovement);
  if (new Set(movements.map(({ id }) => id)).size !== movements.length)
    throw new SessionViewError("movements repeats a record");
  return {
    as_of: timeAt(answer.as_of, "as_of"),
    range: {
      from: dayAt(range.from, "range.from"),
      to: dayAt(range.to, "range.to"),
      today: dayAt(range.today, "range.today"),
    },
    movements,
  };
}
