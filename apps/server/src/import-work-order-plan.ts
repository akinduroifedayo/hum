import {
  type AssetRow,
  columnAnswer,
  emailProblem,
  holdsEmail,
  type ImportDifference,
  type ImportField,
  type ImportMapping,
  type ImportOrigin,
  type ImportOutcome,
  type ImportReason,
  type ImportRef,
  importChoiceFields,
  importChoices,
  importDate,
  importTokens,
  isChoiceField,
  mapCell,
  maySplit,
  type PriorityTable,
  personKey,
  personLinks,
  type WorkOrder,
} from "@hum/session";
import type { PersonMention } from "./import-people.ts";
import { type PeoplePlan, refOf } from "./import-people-plan.ts";
import type { PlanSource } from "./import-plan.ts";
import type { ValidWorkOrder } from "./import-work-order-store.ts";
import {
  type ReviewedOrder,
  reviewWorkOrders,
  type WorkOrderOutcome,
  type WorkOrderProblem,
  type WorkOrderReview,
  type WorkOrderRow,
} from "./import-work-orders.ts";

/** A work order an earlier import made. */
export type SiteOrder = Pick<
  WorkOrder,
  | "id"
  | "title"
  | "description"
  | "asset_id"
  | "location_id"
  | "status"
  | "urgency"
  | "work_type"
  | "estimated_hours"
> & {
  code: string;
  source_id: string;
  lists?: ReadonlySet<string>;
  /** Kept by an undo, out of everyday lists. */
  undone: boolean;
};

export interface OrderSite {
  site_id: string;
  priority_table: PriorityTable;
  orders: readonly SiteOrder[];
}

/** An asset or location a row can name, in Hum or in the same files. */
export interface PlaceTarget {
  /** Its id in Hum, or `@` and its outcome while it has none. */
  id: string;
  name: string;
  location_id: string;
  retired: boolean;
  criticality: AssetRow["criticality"];
  ref: ImportRef;
  /** Why nothing can go on it: it isn't coming in. */
  refused: ImportReason | null;
}

/** Finds what a row's words name. Two is ambiguous, and never settled here. */
export interface OrderPlaces {
  asset(value: string): PlaceTarget[];
  location(value: string): PlaceTarget[];
  /** The name of a record in Hum or, by `@` and its outcome, in the files. */
  nameOf(id: string): string | null;
  /** What another kind on the same row of a mixed sheet says it is on. */
  beside(origin: ImportOrigin): { asset?: PlaceTarget; location?: PlaceTarget };
}

export interface PlannedOrder {
  outcome: number;
  /** Its ids can be `@` and an outcome, until those records are written. */
  reviewed: ValidWorkOrder;
}

export interface OrdersPlan {
  outcomes: ImportOutcome[];
  existing: (string | null)[];
  orders: PlannedOrder[];
}

interface Line {
  row: WorkOrderRow;
  /** Why the line can't be read. Leaving the record out wins. */
  problem: ImportReason | null;
}

interface OrderLines {
  lists: Set<string>;
  confirmed: boolean;
  source_id: string | null;
  mapping: ImportMapping;
  lines: Line[];
  problem: ImportReason | null;
}

const isPersonLink = (field: ImportField) =>
  personLinks.find((link) => link === field);

function readLine(
  { name: source, table, mapping }: PlanSource,
  { row, cells }: PlanSource["table"]["rows"][number],
): Line {
  const origin = { source, row };
  const cell = (index: number) => (cells[index] ?? "").trim();
  const line: WorkOrderRow = {
    origin,
    source_id: mapping.identify === null ? null : cell(mapping.identify),
  };
  let problem: ImportReason | null = null;
  const unplaced = (value: string) => {
    problem ??= { code: "unplaced", value };
  };
  const set = (field: ImportField, value: string) => {
    if (field === "name") line.title = value;
    else Object.assign(line, { [field]: value });
  };
  for (const [index, field] of mapping.columns.entries()) {
    const raw = cell(index);
    if (!field || !raw) continue;
    const rule = mapping.rules?.find((r) => r.column === index);
    const link = isPersonLink(field);
    if (link) {
      const separator =
        rule && "separator" in rule
          ? rule.separator
          : maySplit(raw)
            ? null
            : "none";
      const names = importTokens(raw, { multiple: true, separator });
      if (names?.length) line[link] = names;
      // Its words can hold emails, which a report never does.
      else problem ??= { code: "people_unsplit", field: link };
      continue;
    }
    switch (columnAnswer(mapping.kind, field)) {
      case "order": {
        const { iso } = importDate(
          raw,
          rule && "order" in rule ? rule.order : null,
        );
        if (iso) set(field, iso);
        else problem ??= { code: "bad_date", value: raw };
        break;
      }
      case "choice":
      case "matches": {
        if (!rule || !("matches" in rule)) {
          // The old system's own words are never read as Hum's.
          if (isChoiceField(field)) unplaced(raw);
          else set(field, raw);
          break;
        }
        const mapped = mapCell(
          raw,
          { multiple: false },
          new Map(rule.matches.map(({ from, to }) => [from, to])),
        );
        if (mapped.leftOut) problem = { code: "left_out", value: raw };
        else if (mapped.error) unplaced(raw);
        else set(field, mapped.values?.[0] ?? raw);
        break;
      }
      default:
        set(field, raw);
    }
    // Nothing the rest of the row says brings it back.
    if (problem?.code === "left_out") break;
  }
  if (
    problem?.code !== "left_out" &&
    cells.slice(table.headers.length).some((c) => c.trim() !== "")
  )
    problem = { code: "extra_cells" };
  return { row: line, problem };
}

/** The files' work orders, each with every line that has its old number. */
function readOrders(files: readonly PlanSource[]): OrderLines[] {
  const orders = new Map<string | number, OrderLines>();
  const sources = files
    .filter(({ mapping }) => mapping.kind === "work_order")
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const listOf = ({ from }: PlanSource) =>
    JSON.stringify([from?.source ?? "", from?.first_file ?? null]);
  const apart = new Set(
    sources.filter(({ from }) => from?.said && from.source).map(listOf),
  );
  for (const source of sources) {
    const list = listOf(source);
    const scope = apart.has(list) ? list : (source.from?.source ?? "");
    const { mapping, table, byValue, name } = source;
    // A row of a sheet with several kinds need not hold one of each.
    const shared =
      !byValue && files.some((f) => f !== source && f.name === name);
    for (const row of table.rows) {
      const line = readLine(source, row);
      if (
        shared &&
        !line.problem &&
        !line.row.source_id &&
        Object.keys(line.row).length === 2
      )
        continue;
      const source_id = line.row.source_id || null;
      const key = source_id ? JSON.stringify([scope, source_id]) : orders.size;
      const order: OrderLines = orders.get(key) ?? {
        lists: new Set(),
        confirmed: false,
        source_id,
        mapping,
        lines: [],
        problem: null,
      };
      orders.set(key, order);
      order.lists.add(list);
      if (source.from?.said) order.confirmed = true;
      order.lines.push(line);
      if (!order.problem || line.problem?.code === "left_out")
        order.problem = line.problem ?? order.problem;
    }
  }
  for (const order of orders.values()) {
    if (order.mapping.identify !== null && !order.source_id)
      order.problem ??= { code: "source_id_missing" };
    fillBlanks(order);
  }
  return [...orders.values()];
}

/** Gives a work order the Admin's choice where none of its lines says. */
function fillBlanks(order: OrderLines) {
  const [first] = order.lines;
  if (!first || order.problem) return;
  for (const field of importChoiceFields) {
    if (order.lines.some(({ row }) => row[field])) continue;
    const choice = order.mapping.blanks?.[field];
    if (choice === null) {
      order.problem = { code: "left_out" };
      return;
    }
    if (choice === undefined)
      order.problem ??= { code: "choice_missing", field };
    else first.row[field] = choice;
  }
}

/** Everyone the work orders name, but for the ones the Admin leaves out. */
export function orderMentions(files: readonly PlanSource[]): PersonMention[] {
  return readOrders(files).flatMap(({ source_id, problem, lines }) =>
    problem?.code === "left_out"
      ? []
      : lines.flatMap(({ row }) =>
          personLinks.flatMap((field) =>
            (row[field] ?? []).map((said, index): PersonMention => {
              const email = emailProblem(said) === null;
              return {
                ...row.origin,
                source_id,
                field,
                ...(index > 0 && { index }),
                name: email ? "" : said,
                email: email ? said : null,
              };
            }),
          ),
        ),
  );
}

const same = <T extends string>(values: readonly T[]) =>
  new Map<string, T>(values.map((value) => [value, value]));

/** Why Hum can't take a work order, in the import's own words. */
function reasonOf(
  { field, code }: WorkOrderProblem,
  { lines }: OrderLines,
  origins: ImportOrigin[],
  places: OrderPlaces,
): ImportReason {
  const said = (of: "asset" | "location" | "estimated_hours") =>
    lines.find(({ row }) => row[of])?.row[of] ?? "";
  const link = personLinks.find((l) => l === field);
  if (link) return { code: "person_error", field: link };
  if (code === "rows_differ")
    return { code, rows: origins.map((o) => o.row), origins };
  switch (field) {
    case "source_id":
      return code === "missing"
        ? { code: "source_id_missing" }
        : { code: "too_long", field };
    case "title":
      return code === "missing"
        ? { code: "name_missing" }
        : { code: "too_long", field: "name" };
    case "description":
      return { code: "too_long", field };
    case "estimated_hours":
      return { code: "invalid_hours", value: said(field) };
    case "asset":
    case "location": {
      const value = said(field);
      if (code === "missing") return { code: "place_missing" };
      if (code === "retired") return { code: "asset_retired", value };
      if (code === "elsewhere")
        return { code: "asset_elsewhere", value: said("asset") };
      return code === "ambiguous"
        ? {
            code,
            field,
            value,
            matches: places[field](value).map(({ ref }) => ref),
          }
        : { code: "unknown", field, value };
    }
    case "status":
    case "priority":
    case "work_type":
      return { code: "choice_missing", field };
    default:
      // Dates were read before the review, so none is left to refuse.
      throw new Error(`a work order's ${field} was not reviewed, ${code}`);
  }
}

/** What the file says differently of a work order in Hum. Only matched columns count. */
function differencesFrom(
  here: SiteOrder,
  order: ReviewedOrder,
  mapping: ImportMapping,
  nameOf: (id: string | null) => string | null,
): ImportDifference[] {
  const text = (value: number | null) =>
    value === null ? null : String(value);
  const compared: [ImportField, string | null, string | null][] = [
    ["name", here.title, order.title],
    ["description", here.description, order.description],
    ["status", here.status, order.status],
    ["priority", here.urgency, order.urgency],
    ["work_type", here.work_type, order.work_type],
    [
      "estimated_hours",
      text(here.estimated_hours),
      text(order.estimated_hours),
    ],
  ];
  const differences = compared.flatMap(([field, hum, file]) =>
    mapping.columns.includes(field) && hum !== file
      ? [{ field, hum, file }]
      : [],
  );
  for (const [field, id] of [
    ["asset", "asset_id"],
    ["location", "location_id"],
  ] as const)
    if (mapping.columns.includes(field) && here[id] !== order[id])
      differences.push({
        field,
        hum: nameOf(here[id]),
        file: nameOf(order[id]),
      });
  return differences;
}

/**
 * Plans the files' work orders. Whoever they name was planned first, and is
 * found by the row that names them; so were the assets and locations.
 */
export function planWorkOrders(
  files: readonly PlanSource[],
  site: OrderSite,
  places: OrderPlaces,
  people: PeoplePlan,
  /** The people's names as Hum shows them, by outcome. */
  personName: (outcome: number) => string,
  workers: ReadonlySet<string>,
): OrdersPlan {
  const earlier = new Map<string, SiteOrder[]>();
  for (const order of site.orders)
    earlier.set(order.source_id, [
      ...(earlier.get(order.source_id) ?? []),
      order,
    ]);
  const plan: OrdersPlan = { outcomes: [], existing: [], orders: [] };
  const planned = new Map(
    people.people.flatMap((person) =>
      person.match.mentions.map((m) => [personKey(refOf(m)), person] as const),
    ),
  );
  const lists = { asset: new Map(), location: new Map() } as Record<
    "asset" | "location",
    Map<string, PlaceTarget[]>
  >;
  const orders = readOrders(files);

  /** What the order's lines name, or why nothing can go there. */
  function placed({ lines }: OrderLines): ImportReason | null {
    for (const { row } of lines) {
      const beside = places.beside(row.origin);
      // Another kind's record on the row has a key no cell can hold.
      if (!row.asset && beside.asset) {
        row.asset = `\0${beside.asset.id}`;
        lists.asset.set(row.asset, [beside.asset]);
      } else if (!row.asset && !row.location && beside.location) {
        row.location = `\0${beside.location.id}`;
        lists.location.set(row.location, [beside.location]);
      }
      for (const field of ["asset", "location"] as const) {
        const value = row[field];
        if (!value) continue;
        const found = lists[field].get(value) ?? places[field](value);
        lists[field].set(value, found);
        const [only] = found;
        if (found.length === 1 && only?.refused) {
          const { refused } = only;
          return refused.code === "parent_error"
            ? { ...refused, value: value.replace(/^\0.*/s, "") }
            : refused;
        }
      }
    }
    return null;
  }
  const stops = orders.map((order) => order.problem ?? placed(order));

  const review: WorkOrderReview = {
    site_id: site.site_id,
    priority_table: site.priority_table,
    assets: new Map(
      [...lists.asset].map(([value, found]) => [
        value,
        found.map(({ id, location_id, retired, criticality }) => ({
          id,
          site_id: site.site_id,
          location_id,
          state: retired ? ("retired" as const) : ("in_service" as const),
          criticality,
        })),
      ]),
    ),
    locations: new Map(
      [...lists.location].map(([value, found]) => [
        value,
        found.map(({ id }) => ({ id, site_id: site.site_id })),
      ]),
    ),
    statuses: same(importChoices.status),
    urgencies: same(importChoices.priority),
    workTypes: same(importChoices.work_type),
    dates: new Map(
      orders.flatMap(({ lines }) =>
        lines.flatMap(({ row }) =>
          [
            row.created_on,
            row.due,
            row.started_on,
            row.completed_on,
            row.closed_on,
          ].flatMap((day) => (day ? [[day, day] as const] : [])),
        ),
      ),
    ),
    person({ origin, field, index }, name) {
      const link = personLinks.find((l) => l === field);
      if (!link) return null;
      const found = planned.get(
        personKey({
          ...origin,
          field: link,
          ...(index !== undefined && { index }),
        }),
      );
      if (!found) throw new Error("no person was planned for this row");
      const { match, importable, outcome } = found;
      if (!importable) return null;
      return {
        id: match.existing ?? `@${outcome}`,
        assignable: match.existing !== null && workers.has(match.existing),
        // History shows what it holds to everyone, so never an email.
        ...(holdsEmail(name) && { name: personName(outcome) }),
      };
    },
  };

  for (const [at, order] of orders.entries()) {
    const candidates = earlier.get(order.source_id ?? "") ?? [];
    const own = candidates.filter((prior) =>
      prior.lists
        ? [...order.lists].some((list) => prior.lists?.has(list))
        : order.lists.has(JSON.stringify(["", null])),
    );
    const matches = own.length || order.confirmed ? own : candidates;
    const unconfirmed = !own.length && matches.length > 0;
    const here = own.length === 1 ? (own[0] ?? null) : null;
    // One order at a time, so each keeps its own place in the list.
    const stopped = stops[at] ?? null;
    const reviewed: WorkOrderOutcome | undefined = stopped
      ? undefined
      : reviewWorkOrders(
          order.lines.map(({ row }) => row),
          review,
        )[0];
    const origins = order.lines.map(({ row }) => row.origin);
    const said = order.lines.find(({ row }) => row.title)?.row.title ?? "";
    let reason = stopped;
    if (!reason && (matches.length > 1 || unconfirmed))
      reason = {
        code: "source_id_ambiguous",
        matches: matches.map(({ code }) => ({ by: "code", value: code })),
      };
    if (!reason && here?.undone)
      reason = { code: "kept_undone", value: here.code };
    if (!reason && reviewed?.result === "error") {
      const [problem] = reviewed.errors;
      if (!problem) throw new Error("a work order was refused for no reason");
      reason = reasonOf(problem, order, origins, places);
    }
    const valid = !reason && reviewed?.result === "valid" ? reviewed : null;
    const nameOf = (id: string | null) =>
      id === null ? null : places.nameOf(id);
    if (here && valid) {
      const differences = differencesFrom(
        here,
        valid.order,
        order.mapping,
        nameOf,
      );
      if (differences.length > 0) reason = { code: "differs", differences };
    }
    const outcome = plan.outcomes.length;
    const result =
      reason?.code === "left_out"
        ? "left_out"
        : reason?.code === "differs"
          ? "skipped"
          : reason
            ? "error"
            : here
              ? "no_change"
              : "new";
    plan.outcomes.push({
      kind: "work_order",
      origins,
      rows: origins.map((o) => o.row),
      source_id: order.source_id,
      name: said,
      result,
      reason,
      // What it is on, where the other kinds have what they go under.
      parent: valid && nameOf(valid.order.asset_id),
      location: valid && nameOf(valid.order.location_id),
    });
    plan.existing.push(here && !here.undone ? here.id : null);
    if (result === "new" && valid)
      plan.orders.push({ outcome, reviewed: valid });
  }
  return plan;
}
