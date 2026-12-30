import {
  type AssetRow,
  columnAnswer,
  emailProblem,
  holdsEmail,
  type ImportDifference,
  type ImportEdit,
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
  siteInstantFrom,
  type WorkOrder,
} from "@hum/session";
import type { PersonMention } from "./import-people.ts";
import { type PeoplePlan, refOf } from "./import-people-plan.ts";
import {
  type FileSource,
  keyIn,
  listOf,
  type Numbered,
  Numbers,
  ONLY,
  type PlanSource,
  systemOf,
} from "./import-plan.ts";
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
> &
  Numbered & {
    /** Kept by an undo, out of everyday lists. */
    undone: boolean;
    due: string | null;
    finish_by: string;
    time_zone: string;
    has_approval: boolean;
    edited: ImportEdit | null;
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
  /** How a reason names it where its old number would read as another's. */
  apart: ImportRef;
  /** Why nothing can go on it: it isn't coming in. */
  refused: ImportReason | null;
}

/**
 * What a word means in files of one system. Two is ambiguous, and never
 * settled here. Another system's record is never it: `elsewhere` marks those.
 */
interface Found {
  found: PlaceTarget[];
  elsewhere: boolean;
}

export interface OrderPlaces {
  asset(value: string, from: FileSource): Found;
  location(value: string, from: FileSource): Found;
  /** Notes a file that names something in Hum by its old number. */
  named(
    field: "asset" | "location",
    target: PlaceTarget,
    value: string,
    source: string,
  ): void;
  /** The name of a record in Hum or, by `@` and its outcome, in the files. */
  nameOf(id: string): string | null;
  /** Why a record in Hum by this id can't be used after the import: an undo hid it, and it isn't coming back. */
  hidden(field: "asset" | "location", id: string): ImportReason | null;
  /** What another kind on the same row of a mixed sheet says it is on. */
  beside(origin: ImportOrigin): { asset?: PlaceTarget; location?: PlaceTarget };
}

export interface PlannedOrder {
  outcome: number;
  /** Its ids can be `@` and an outcome, until those records are written. */
  reviewed: ValidWorkOrder;
}

/** A Cancelled order an undo kept. The import only shows it again, as Hum has it. */
export interface RevivedOrder {
  outcome: number;
  id: string;
  edited: ImportEdit | null;
}

type OrderDetails = Partial<
  Pick<SiteOrder, "title" | "description" | "estimated_hours" | "finish_by">
>;

export interface OrderRefresh {
  outcome: number;
  id: string;
  before: OrderDetails;
  changes: OrderDetails;
}

export interface OrdersPlan {
  seen: Pick<OrderLines, "lists" | "source_id">[];
  refreshedOrders: OrderRefresh[];
  outcomes: ImportOutcome[];
  existing: (string | null)[];
  orders: PlannedOrder[];
  revived: RevivedOrder[];
}

interface Line {
  row: WorkOrderRow;
  /** Why the line can't be read. Leaving the record out wins. */
  problem: ImportReason | null;
}

interface OrderLines {
  from: FileSource;
  /** The lists its lines are in. Only what one of them gave before is this order. */
  lists: Set<string>;
  source_id: string | null;
  mapping: ImportMapping;
  fields: Set<ImportField>;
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

/**
 * The files' work orders, each with every line that has its old number. One
 * number is one work order within a system, as `recordsOf` has it for the
 * other kinds.
 */
function readOrders(
  files: readonly PlanSource[],
  numbers: Numbers<Numbered>,
): OrderLines[] {
  const orders = new Map<string | number, OrderLines>();
  const sources = files
    .filter(({ mapping }) => mapping.kind === "work_order")
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const source of sources) {
    const { mapping, table, byValue, name, from = ONLY } = source;
    const list = listOf(from);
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
      const own = source_id === null ? [] : numbers.own([list], source_id);
      const key =
        source_id === null
          ? orders.size
          : own.length === 1 && own[0]
            ? keyIn(own[0].id, "")
            : keyIn(systemOf(from), source_id);
      const order: OrderLines = orders.get(key) ?? {
        from,
        lists: new Set(),
        source_id,
        mapping,
        fields: new Set<ImportField>(),
        lines: [],
        problem: null,
      };
      orders.set(key, order);
      for (const field of mapping.columns) if (field) order.fields.add(field);
      order.lists.add(list);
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

/**
 * Everyone the work orders name, but for the ones the Admin leaves out.
 * Without the numbers in Hum it names everyone, for a lock taken before those
 * can be read.
 */
export function orderMentions(
  files: readonly PlanSource[],
  numbers?: Numbers<Numbered>,
): PersonMention[] {
  return readOrders(files, numbers ?? new Numbers([])).flatMap(
    ({ source_id, problem, lines }) =>
      numbers && problem?.code === "left_out"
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

/** Files of two sources can hold one number each: those go by what tells them apart. */
const refsOf = (targets: readonly PlaceTarget[]) =>
  targets.map(({ ref, apart }) =>
    targets.filter((t) => t.ref.by === ref.by && t.ref.value === ref.value)
      .length > 1
      ? apart
      : ref,
  );

/** Why Hum can't take a work order, in the import's own words. */
function reasonOf(
  { field, code }: WorkOrderProblem,
  { lines }: OrderLines,
  origins: ImportOrigin[],
  found: Record<"asset" | "location", ReadonlyMap<string, PlaceTarget[]>>,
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
            matches: refsOf(found[field].get(value) ?? []),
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
  fields: ReadonlySet<ImportField>,
  nameOf: (id: string | null) => string | null,
): ImportDifference[] {
  const text = (value: number | null) =>
    value === null ? null : String(value);
  const compared: [ImportField, string | null, string | null][] = [
    ["name", here.title, order.title],
    // Blank means use the priority target on creation. Never erase that target.
    ["due", here.due, order.due ?? here.due],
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
    fields.has(field) && hum !== file ? [{ field, hum, file }] : [],
  );
  for (const [field, id] of [
    ["asset", "asset_id"],
    ["location", "location_id"],
  ] as const)
    if (fields.has(field) && here[id] !== order[id])
      differences.push({
        field,
        hum: nameOf(here[id]),
        file: nameOf(order[id]),
      });
  return differences;
}

/**
 * Only ordinary planning details can change together. Moving work, changing
 * status, priority or type requires its own command. Keep the original import
 * history and the exact instant (including fractional seconds) for Undo.
 */
function refreshDetails(
  here: SiteOrder,
  order: ReviewedOrder,
  differences: ImportDifference[],
) {
  if (
    here.has_approval ||
    (here.status !== "approved" && here.status !== "planned")
  )
    return null;
  const before: OrderDetails = {},
    changes: OrderDetails = {};
  for (const { field } of differences) {
    switch (field) {
      case "name":
        before.title = here.title;
        changes.title = order.title;
        break;
      case "description":
        before.description = here.description;
        changes.description = order.description;
        break;
      case "estimated_hours":
        before.estimated_hours = here.estimated_hours;
        changes.estimated_hours = order.estimated_hours;
        break;
      case "due":
        if (!order.due) return null;
        before.finish_by = here.finish_by;
        changes.finish_by = siteInstantFrom(order.due, "23:59", here.time_zone);
        break;
      default:
        return null;
    }
  }
  return { before, changes };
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
  const numbers = new Numbers(site.orders);
  const orders = readOrders(files, numbers);
  const plan: OrdersPlan = {
    seen: orders,
    refreshedOrders: [],
    outcomes: [],
    existing: [],
    orders: [],
    revived: [],
  };
  const planned = new Map(
    people.people.flatMap((person) =>
      person.match.mentions.map((m) => [personKey(refOf(m)), person] as const),
    ),
  );
  type Lists = Record<"asset" | "location", Map<string, PlaceTarget[]>>;

  /**
   * Fills in what the order's lines name, or says why nothing can go there.
   * One word can mean two things in files of two systems, so each order has
   * its own.
   */
  function placed(
    { lines, from }: OrderLines,
    lists: Lists,
  ): ImportReason | null {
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
        let found = lists[field].get(value);
        if (!found) {
          const { elsewhere, ...said } = places[field](value, from);
          found = said.found;
          if (elsewhere && found.length > 0)
            return {
              code: "ambiguous",
              field,
              value,
              // Another system's own number would read as this one's.
              matches: found.map(({ apart }) => apart),
            };
          lists[field].set(value, found);
        }
        const [only] = found;
        if (found.length === 1 && only)
          places.named(field, only, value, row.origin.source);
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

  const reviewFor = (lists: Lists): WorkOrderReview => ({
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
  });

  for (const order of orders) {
    const { source_id } = order;
    const matches = source_id ? numbers.own(order.lists, source_id) : [];
    const here = matches.length === 1 ? (matches[0] ?? null) : null;
    const [near] =
      source_id && matches.length === 0
        ? numbers.near(order.from, source_id)
        : [];
    // One order at a time, so each keeps its own place in the list.
    const lists: Lists = { asset: new Map(), location: new Map() };
    const stopped = order.problem ?? placed(order, lists);
    const reviewed: WorkOrderOutcome | undefined = stopped
      ? undefined
      : reviewWorkOrders(
          order.lines.map(({ row }) => row),
          reviewFor(lists),
        )[0];
    const origins = order.lines.map(({ row }) => row.origin);
    const said = order.lines.find(({ row }) => row.title)?.row.title ?? "";
    let reason = stopped;
    if (!reason && matches.length > 1)
      reason = {
        code: "source_id_ambiguous",
        matches: matches.map(({ code }) => ({ by: "code", value: code })),
      };
    // Never a second copy of a kept one, nor one brought back by number alone.
    if (!reason && near?.undone)
      reason = { code: "kept_undone", value: near.code };
    if (!reason && near?.batch)
      reason = {
        code: "source_unconfirmed",
        value: near.code,
        batch: near.batch,
      };
    const back = here?.undone ? here : null;
    if (!reason && reviewed?.result === "error") {
      // One coming back is no new work: its own asset can be Retired or moved.
      const problem = reviewed.errors.find(
        ({ code }) => !back || (code !== "retired" && code !== "elsewhere"),
      );
      if (problem) reason = reasonOf(problem, order, origins, lists);
      else if (!back) throw new Error("a work order was refused for no reason");
    }
    if (!reason && back)
      reason = (back.asset_id && places.hidden("asset", back.asset_id)) ||
        places.hidden("location", back.location_id) || {
          code: "refreshed",
          revived: true,
          // Cancelled work is locked, so none of the file's values are written.
          differences: [],
        };
    const valid = !reason && reviewed?.result === "valid" ? reviewed : null;
    const nameOf = (id: string | null) =>
      id === null ? null : places.nameOf(id);
    if (here && valid) {
      const differences = differencesFrom(
        here,
        valid.order,
        order.fields,
        nameOf,
      );
      if (here.edited) reason = { code: "edited", ...here.edited, differences };
      else if (differences.length) {
        const refresh = refreshDetails(here, valid.order, differences);
        if (refresh) {
          plan.refreshedOrders.push({
            outcome: plan.outcomes.length,
            id: here.id,
            ...refresh,
          });
          reason = { code: "refreshed", revived: false, differences };
        } else reason = { code: "differs", differences };
      }
    }
    const outcome = plan.outcomes.length;
    const result =
      reason?.code === "left_out"
        ? "left_out"
        : reason?.code === "differs" || reason?.code === "edited"
          ? "skipped"
          : reason?.code === "refreshed"
            ? "refreshed"
            : reason
              ? "error"
              : here
                ? "no_change"
                : "new";
    const on = result === "refreshed" && back ? back : valid?.order;
    plan.outcomes.push({
      kind: "work_order",
      origins,
      rows: origins.map((o) => o.row),
      source_id: order.source_id,
      name: said,
      result,
      reason,
      // What it is on, where the other kinds have what they go under.
      parent: on ? nameOf(on.asset_id) : null,
      location: on ? nameOf(on.location_id) : null,
    });
    plan.existing.push(
      here && (!back || result === "refreshed") ? here.id : null,
    );
    if (back && result === "refreshed")
      plan.revived.push({ outcome, id: back.id, edited: back.edited });
    if (result === "new" && valid)
      plan.orders.push({ outcome, reviewed: valid });
  }
  return plan;
}
