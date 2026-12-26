import {
  type AssetRow,
  descriptionProblem,
  estimateProblem,
  estimateValue,
  isDay,
  isUrgency,
  isWorkType,
  type LocationRow,
  MAX_NAMEPLATE_LENGTH,
  type PriorityTable,
  priorityLevel,
  priorityOf,
  titleProblem,
  type Urgency,
  type WorkOrder,
  type WorkOrderStatus,
  type WorkType,
} from "@hum/session";

// To plan is still stored as approved.
type ImportStatus = Extract<WorkOrderStatus, "approved" | "planned" | "closed">;
type Asset = Pick<
  AssetRow,
  "id" | "site_id" | "location_id" | "state" | "criticality"
>;
type Location = Pick<LocationRow, "id" | "site_id">;

interface ImportOrigin {
  source: string;
  row: number;
}

export interface WorkOrderReview {
  site_id: string;
  priority_table: PriorityTable;
  /** Live candidates, including resolved records from other files. */
  assets: ReadonlyMap<string, readonly Asset[]>;
  locations: ReadonlyMap<string, readonly Location[]>;
  statuses: ReadonlyMap<string, ImportStatus>;
  urgencies: ReadonlyMap<string, Urgency>;
  workTypes: ReadonlyMap<string, WorkType>;
  dates: ReadonlyMap<string, string>;
  /** Who a row names, by its place in the files and never by the name alone. Null is nobody who comes in. */
  person: (
    at: PersonPlace,
    name: string,
  ) => { id: string; assignable: boolean; name?: string } | null;
}

const dates = [
  "created_on",
  "due",
  "started_on",
  "completed_on",
  "closed_on",
] as const;
type DateField = (typeof dates)[number];
const fields = [
  "title",
  "description",
  "asset",
  "location",
  "status",
  "priority",
  "work_type",
  "estimated_hours",
  ...dates,
] as const;
type Field = (typeof fields)[number];
const personFields = [
  "assigned_to",
  "completed_by",
  "primary_user",
  "contractors",
] as const;
type PersonField = (typeof personFields)[number];
interface HistoryLine {
  problem?: string;
  cause?: string;
  remedy?: string;
  time_taken?: string;
  parts_used?: string;
}

/** Mapped cells after column selection and confirmed splitting of people cells. */
export interface WorkOrderRow
  extends Partial<Record<Field, string>>,
    Partial<Record<PersonField, readonly string[]>>,
    HistoryLine {
  origin: ImportOrigin;
  /** null for no identifier column, empty for a missing identifier. */
  source_id: string | null;
}

/** One name in one row's cell: `index` is its place where the cell names several, and 0 is left out. */
export interface PersonPlace {
  origin: ImportOrigin;
  field: PersonField;
  index?: number;
}

interface PersonReference extends PersonPlace {
  name: string;
  person_id: string | null;
}

export interface ReviewedOrder
  extends Pick<
      WorkOrder,
      | "site_id"
      | "asset_id"
      | "location_id"
      | "title"
      | "description"
      | "estimated_hours"
      | "work_type"
      | "urgency"
      | "priority"
      | "assignee_ids"
    >,
    Partial<Record<DateField, string>> {
  imported: true;
  status: ImportStatus;
  history: (HistoryLine & { origins: ImportOrigin[] })[];
}

export interface WorkOrderProblem {
  origin: ImportOrigin;
  field: Field | PersonField | "source_id";
  code:
    | "missing"
    | "too_long"
    | "rows_differ"
    | "unmapped"
    | "invalid"
    | "unknown"
    | "ambiguous"
    | "retired"
    | "elsewhere";
}

export type WorkOrderOutcome = {
  source_id: string | null;
  rows: number[];
  origins: ImportOrigin[];
  people: PersonReference[];
} & (
  | { result: "error"; errors: WorkOrderProblem[] }
  | { result: "valid"; order: ReviewedOrder }
);

export function reviewWorkOrders(
  rows: readonly WorkOrderRow[],
  review: WorkOrderReview,
): WorkOrderOutcome[] {
  const groups = new Map<string | number, WorkOrderRow[]>();
  for (const row of rows) {
    const key = row.source_id?.trim() || groups.size;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups, ([key, group]) =>
    reviewOrder(typeof key === "string" ? key : null, group, review),
  );
}

function reviewedValue(field: Field, value: string, review: WorkOrderReview) {
  switch (field) {
    case "status":
      return review.statuses.get(value);
    case "priority":
      return review.urgencies.get(value);
    case "work_type":
      return review.workTypes.get(value);
    case "asset":
    case "location": {
      const matches = (
        field === "asset" ? review.assets : review.locations
      ).get(value);
      return matches?.length === 1 ? matches[0]?.id : undefined;
    }
    case "estimated_hours":
      return estimateProblem(value) ? undefined : estimateValue(value);
    case "title":
    case "description":
      return value;
    default:
      return review.dates.get(value);
  }
}

function reviewOrder(
  source_id: string | null,
  rows: WorkOrderRow[],
  review: WorkOrderReview,
): WorkOrderOutcome {
  const origins = rows.map((row) => row.origin);
  const people: PersonReference[] = [];
  const record = {
    source_id,
    rows: origins.map((o) => o.row),
    origins,
    people,
  };
  const errors: WorkOrderProblem[] = [];
  const values: Partial<Record<Field, string>> = {};
  const conflicts = new Set<Field>();
  const history = new Map<string, ReviewedOrder["history"][number]>();
  const assignees = new Set<string>();
  for (const row of rows) {
    const { origin, problem, cause, remedy, time_taken, parts_used } = row;
    if (row.source_id !== null && !source_id)
      errors.push({ origin, field: "source_id", code: "missing" });
    if (source_id && [...source_id].length > MAX_NAMEPLATE_LENGTH)
      errors.push({ origin, field: "source_id", code: "too_long" });
    for (const field of fields) {
      const value = row[field]?.trim();
      if (!value) continue;
      const previous = values[field];
      if (previous && previous !== value) {
        const resolved = reviewedValue(field, value, review);
        if (
          resolved == null ||
          resolved !== reviewedValue(field, previous, review)
        )
          conflicts.add(field);
      }
      values[field] = value;
    }
    for (const field of personFields) {
      for (const [index, name] of (row[field] ?? []).entries()) {
        const at = { origin, field, ...(index > 0 && { index }) };
        const person = review.person(at, name);
        people.push({
          ...at,
          name: person?.name ?? name,
          person_id: person?.id ?? null,
        });
        if (!person) errors.push({ origin, field, code: "unknown" });
        else if (field === "assigned_to" && person.assignable)
          assignees.add(person.id);
      }
    }
    const line = { problem, cause, remedy, time_taken, parts_used };
    if (Object.values(line).some((value) => value?.trim())) {
      const key = JSON.stringify([
        line,
        row.assigned_to,
        row.completed_by,
        row.primary_user,
        row.contractors,
      ]);
      const previous = history.get(key);
      if (previous) previous.origins.push(origin);
      else history.set(key, { ...line, origins: [origin] });
    }
  }
  function reject(field: Field, code: WorkOrderProblem["code"]) {
    for (const { origin } of rows) errors.push({ origin, field, code });
  }
  for (const field of conflicts) reject(field, "rows_differ");
  if (conflicts.size) return { ...record, result: "error", errors };

  const title = values.title ?? "";
  const description = values.description ?? null;
  if (titleProblem(title)) reject("title", title ? "too_long" : "missing");
  if (descriptionProblem(description)) reject("description", "too_long");
  const estimate = values.estimated_hours ?? "";
  if (estimateProblem(estimate)) reject("estimated_hours", "invalid");

  const status = values.status && review.statuses.get(values.status);
  const urgency = values.priority && review.urgencies.get(values.priority);
  const work_type = values.work_type && review.workTypes.get(values.work_type);
  if (status !== "approved" && status !== "planned" && status !== "closed")
    reject("status", "unmapped");
  if (!isUrgency(urgency)) reject("priority", "unmapped");
  if (!isWorkType(work_type)) reject("work_type", "unmapped");
  const reviewedDates: Partial<Record<DateField, string>> = {};
  for (const field of dates) {
    const value = values[field];
    if (!value) continue;
    const date = review.dates.get(value);
    if (!date) reject(field, "unmapped");
    else if (!isDay(date)) reject(field, "invalid");
    else reviewedDates[field] = date;
  }

  const assets = values.asset ? (review.assets.get(values.asset) ?? []) : [];
  const locations = values.location
    ? (review.locations.get(values.location) ?? [])
    : [];
  const asset = assets[0];
  const location = locations[0];
  if (values.asset) {
    if (!asset) reject("asset", "unknown");
    else if (assets.length > 1) reject("asset", "ambiguous");
    else if (asset.site_id !== review.site_id) reject("asset", "elsewhere");
    else if (asset.state === "retired") reject("asset", "retired");
  } else if (!values.location) reject("location", "missing");
  if (values.location) {
    if (!location) reject("location", "unknown");
    else if (locations.length > 1) reject("location", "ambiguous");
    else if (
      location.site_id !== review.site_id ||
      (asset && asset.location_id !== location.id)
    )
      reject("location", "elsewhere");
  }
  const location_id = asset?.location_id ?? location?.id;
  if ((asset || location) && !location_id) reject("location", "missing");
  if (errors.length || !status || !urgency || !work_type || !location_id)
    return { ...record, result: "error", errors };
  return {
    ...record,
    result: "valid",
    order: {
      imported: true,
      site_id: review.site_id,
      asset_id: asset?.id ?? null,
      location_id,
      title,
      description,
      estimated_hours: estimateValue(estimate),
      status,
      work_type,
      urgency,
      priority: priorityOf(
        review.priority_table,
        priorityLevel(asset?.criticality ?? null),
        urgency,
      ),
      assignee_ids: status === "closed" ? [] : [...assignees],
      history: [...history.values()],
      ...reviewedDates,
    },
  };
}
