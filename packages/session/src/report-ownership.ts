import { isObject, SessionViewError, str } from "./parse.ts";
import {
  type ReportField,
  type ReportGrantAccess,
  ReportProblem,
  reportParse,
} from "./report-builder.ts";
import type { ReportPerson } from "./report-library.ts";
import type { ReportAudience } from "./report-sharing.ts";
import { roles } from "./roles.ts";
import { isDay } from "./schedule.ts";

const { exactly, oneOf, listOf, uuidOf, grantAccessOf } = reportParse;

export interface ReportAwaitingOwner {
  report_id: string;
  name: string;
  owner: ReportPerson;
}

export interface TransferReport {
  person_id: string;
}

export interface ReportTransfer {
  report_id: string;
  owner: ReportPerson;
}

const contentEvents = ["created", "changed", "removed", "restored"] as const;
const accessEvents = [
  "access_given",
  "access_changed",
  "access_removed",
] as const;
const blockEvents = ["blocked", "unblocked"] as const;
export const reportActivityEvents = [
  ...contentEvents,
  "transferred",
  ...accessEvents,
  ...blockEvents,
] as const;
export type ReportActivityEvent = (typeof reportActivityEvents)[number];

type NamedPerson = { kind: "person" } & ReportPerson;

export type ReportActivityWho =
  | NamedPerson
  | (Extract<ReportAudience, { kind: "crew" }> & { name: string })
  | Exclude<ReportAudience, { kind: "crew" }>;

export type ReportActivityDetail =
  | { event: (typeof contentEvents)[number] }
  | { event: "transferred"; from: ReportPerson; to: ReportPerson }
  | {
      event: (typeof accessEvents)[number];
      who: ReportActivityWho;
      was: ReportGrantAccess | null;
      now: ReportGrantAccess | null;
    }
  | { event: (typeof blockEvents)[number]; who: NamedPerson };

export type ReportActivityEntry = {
  id: string;
  at: string;
  by: ReportPerson | null;
  report: { report_id: string; name: string | null };
} & ReportActivityDetail;

export interface ReportActivity {
  entries: ReportActivityEntry[];
  next: string | null;
}

export interface ReportActivityFilter {
  report?: string;
  actor?: string;
  events?: ReportActivityEvent[];
  from?: string;
  to?: string;
  cursor?: string;
}

const CURSOR = /^[1-9][0-9]{0,17}$/;

function dayOf(value: unknown): string {
  if (!isDay(value)) throw new ReportProblem("dates");
  return value;
}

function cursorOf(value: unknown): string {
  if (typeof value !== "string" || !CURSOR.test(value))
    throw new ReportProblem("cursor");
  return value;
}

export function parseReportActivityFilter(
  query: Record<string, unknown>,
): ReportActivityFilter {
  const { report, actor, event, from, to, cursor, ...rest } = query;
  if (Object.keys(rest).length > 0) throw new ReportProblem("definition");
  const filter: ReportActivityFilter = {};
  if (report !== undefined) filter.report = uuidOf(report, "report");
  if (actor !== undefined) filter.actor = uuidOf(actor, "actor");
  if (event !== undefined) {
    filter.events = listOf(
      [...new Set(String(event).split(","))],
      (each) => oneOf(each, reportActivityEvents, "event"),
      "event",
    );
  }
  if (from !== undefined) filter.from = dayOf(from);
  if (to !== undefined) filter.to = dayOf(to);
  if (filter.from && filter.to && filter.from > filter.to)
    throw new ReportProblem("dates");
  if (cursor !== undefined) filter.cursor = cursorOf(cursor);
  return filter;
}

export const parseTransferReport = (body: unknown): TransferReport => ({
  person_id: uuidOf(exactly(body, ["person_id"], "id").person_id, "id"),
});

function personOf(value: unknown, field: ReportField): ReportPerson {
  const { person_id, name } = exactly(value, ["person_id", "name"], field);
  return { person_id: uuidOf(person_id, field), name: str(name, "name") };
}

export function parseReportTransfer(body: unknown): ReportTransfer {
  const { report_id, owner } = exactly(body, ["report_id", "owner"], "report");
  return {
    report_id: uuidOf(report_id, "report"),
    owner: personOf(owner, "id"),
  };
}

function awaitingOf(value: unknown): ReportAwaitingOwner {
  const { name, ...rest } = exactly(
    value,
    ["report_id", "name", "owner"],
    "report",
  );
  return { ...parseReportTransfer(rest), name: str(name, "report.name") };
}

export const parseReportsAwaitingOwner = (
  body: unknown,
): ReportAwaitingOwner[] =>
  listOf(exactly(body, ["reports"], "report").reports, awaitingOf, "report");

function namedPersonOf(value: unknown): NamedPerson {
  const { kind, ...person } = exactly(
    value,
    ["kind", "person_id", "name"],
    "access",
  );
  return {
    kind: oneOf(kind, ["person"], "access"),
    ...personOf(person, "access"),
  };
}

function whoOf(value: unknown): ReportActivityWho {
  if (isObject(value) && value.kind === "crew") {
    const crew = exactly(value, ["kind", "crew_id", "name"], "access");
    return {
      kind: "crew",
      crew_id: uuidOf(crew.crew_id, "access"),
      name: str(crew.name, "crew.name"),
    };
  }
  if (isObject(value) && value.kind === "role") {
    const { role } = exactly(value, ["kind", "role"], "access");
    return { kind: "role", role: oneOf(role, roles, "access") };
  }
  if (isObject(value) && value.kind === "site") {
    exactly(value, ["kind"], "access");
    return { kind: "site" };
  }
  return namedPersonOf(value);
}

const isOneOf = <T extends string>(
  known: readonly T[],
  value: string,
): value is T => known.some((each) => each === value);

function detailOf(given: Record<string, unknown>): ReportActivityDetail {
  const event = oneOf(given.event, reportActivityEvents, "event");
  if (event === "transferred") {
    const { from, to } = exactly(given, ["event", "from", "to"], "event");
    return { event, from: personOf(from, "id"), to: personOf(to, "id") };
  }
  if (isOneOf(accessEvents, event)) {
    const { who, was, now } = exactly(
      given,
      ["event", "who", "was", "now"],
      "event",
    );
    return {
      event,
      who: whoOf(who),
      was: was === null ? null : grantAccessOf(was),
      now: now === null ? null : grantAccessOf(now),
    };
  }
  if (isOneOf(blockEvents, event)) {
    const { who } = exactly(given, ["event", "who"], "event");
    return { event, who: namedPersonOf(who) };
  }
  exactly(given, ["event"], "event");
  return { event };
}

function entryOf(value: unknown): ReportActivityEntry {
  if (!isObject(value)) throw new ReportProblem("event");
  const { id, at, by, report, ...detail } = value;
  const about = exactly(report, ["report_id", "name"], "report");
  const time = str(at, "entry.at");
  if (Number.isNaN(Date.parse(time)))
    throw new SessionViewError("entry.at is not a time");
  return {
    id: cursorOf(id),
    at: time,
    by: by === null ? null : personOf(by, "actor"),
    report: {
      report_id: uuidOf(about.report_id, "report"),
      name: about.name === null ? null : str(about.name, "report.name"),
    },
    ...detailOf(detail),
  };
}

export function parseReportActivity(body: unknown): ReportActivity {
  const { entries, next } = exactly(body, ["entries", "next"], "event");
  return {
    entries: listOf(entries, entryOf, "event"),
    next: next === null ? null : cursorOf(next),
  };
}
