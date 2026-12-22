import { isObject, SessionViewError, str } from "./parse.ts";
import {
  type PmComplianceState,
  pmComplianceStateOf,
} from "./pm-compliance.ts";
import {
  parseReportDefinition,
  parseReportResult,
  projectReportChart,
  type ReportDefinition,
  type ReportResult,
} from "./report-builder.ts";
import {
  exactly,
  listOf,
  nameOf,
  timeOf,
  unique,
  uuidOf,
} from "./report-parse.ts";

export interface ReportSnapshotPerson {
  person_id: string;
  name: string;
}

export interface ReportSnapshotHead {
  id: string;
  report_id: string;
  name: string;
  /** When its results were ready; each result has its own `as_of`. */
  prepared_at: string;
  captured_at: string;
  captured_by: ReportSnapshotPerson;
  /** Only its captor names its readers. */
  mine: boolean;
}

/** A report as it was: its settings, and the results they gave. */
export interface ReportSnapshotContent {
  definition: ReportDefinition;
  results: ReportResult[];
}

export interface ReportSnapshot extends ReportSnapshotHead {
  /** Null when Hum withholds it: it can't be shown safely now. */
  content: ReportSnapshotContent | null;
}

export interface SaveReportSnapshot {
  name: string;
  /** The person's own finished run, whose results are kept. */
  run_id: string;
}

export interface ReportTarget {
  /** The whole percent asked for; null when the site had none. */
  percent: number | null;
  state: PmComplianceState;
}

/**
 * The target a result was prepared with, and how it stood. Null when none
 * applies: only an unfiltered official measure is judged (Metric target rule 18).
 */
export function reportResultTarget(result: ReportResult): ReportTarget | null {
  if (result.source !== "pm_compliance") return null;
  const { target } = result.compliance;
  const { scope, total } = projectReportChart(result);
  return target === undefined || scope !== "site"
    ? null
    : {
        percent: target,
        state: pmComplianceStateOf({ rate: total.value }, target),
      };
}

export function parseSaveReportSnapshot(body: unknown): SaveReportSnapshot {
  const given = exactly(body, ["name", "run_id"], "source");
  return {
    name: nameOf(given.name, "name"),
    run_id: uuidOf(given.run_id, "source"),
  };
}

export function parseReportSnapshotContent(
  value: unknown,
): ReportSnapshotContent {
  const given = exactly(value, ["definition", "results"], "definition");
  return {
    definition: parseReportDefinition(given.definition),
    results: listOf(given.results, parseReportResult, "source"),
  };
}

function personOf(value: unknown): ReportSnapshotPerson {
  const given = exactly(value, ["person_id", "name"], "access");
  return {
    person_id: uuidOf(given.person_id, "id"),
    name: str(given.name, "person.name"),
  };
}

function headOf(value: unknown): ReportSnapshotHead {
  if (!isObject(value) || typeof value.mine !== "boolean")
    throw new SessionViewError("snapshot is not an object");
  return {
    id: uuidOf(value.id, "id"),
    report_id: uuidOf(value.report_id, "id"),
    name: nameOf(value.name, "name"),
    prepared_at: timeOf(value.prepared_at, "snapshot.prepared_at"),
    captured_at: timeOf(value.captured_at, "snapshot.captured_at"),
    captured_by: personOf(value.captured_by),
    mine: value.mine,
  };
}

export function parseReportSnapshot(body: unknown): ReportSnapshot {
  if (!isObject(body)) throw new SessionViewError("snapshot is not an object");
  return {
    ...headOf(body),
    content:
      body.content === null ? null : parseReportSnapshotContent(body.content),
  };
}

export function parseReportSnapshots(body: unknown): ReportSnapshotHead[] {
  const { snapshots } = exactly(body, ["snapshots"], "definition");
  return unique(
    listOf(snapshots, headOf, "definition"),
    ({ id }) => id,
    "definition",
  );
}

export function parseReportSnapshotReaders(
  body: unknown,
): ReportSnapshotPerson[] {
  const { readers } = exactly(body, ["readers"], "access");
  return unique(
    listOf(readers, personOf, "access"),
    ({ person_id }) => person_id,
    "access",
  );
}
