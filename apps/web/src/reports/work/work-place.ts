import type { BacklogFilters } from "@hum/session";
import { priorities } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  type WorkMovementKind,
  workMovementKinds,
} from "@hum/session/work-movement";
import {
  DEFAULT_WORK_PRESET,
  NO_WORK_FILTERS,
  type WorkDates,
  workPresets,
} from "@hum/session/work-report";

/** What the Work report shows, kept in the tab's address so Back and reload work. */
export interface WorkPlace {
  dates: WorkDates;
  filters: BacklogFilters;
  kind: WorkMovementKind | null;
  /** The first day of the table's chosen row; null for all the dates. */
  row: string | null;
}

export const openingWorkPlace: WorkPlace = {
  dates: DEFAULT_WORK_PRESET,
  filters: NO_WORK_FILTERS,
  kind: null,
  row: null,
};

const PAGE = "work-report";

export function workReportAddress(siteId: string, place: WorkPlace): string {
  const { dates, filters, kind, row } = place;
  const query = new URLSearchParams({ page: PAGE, site: siteId });
  if (typeof dates === "string") query.set("dates", dates);
  else {
    query.set("from", dates.from);
    query.set("to", dates.to);
  }
  for (const [field, id] of Object.entries(filters))
    if (id !== null) query.set(field, id);
  if (kind) query.set("kind", kind);
  if (row) query.set("row", row);
  return `/?${query}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real day in the calendar, else null. */
const dayOf = (text: string | null): string | null => {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const at = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(at.valueOf()) && at.toISOString().startsWith(text)
    ? text
    : null;
};

/** The report an address names. What it can't read falls back to the opening one. */
export function workReportLink(
  search: string,
): { siteId: string; place: WorkPlace } | null {
  const query = new URLSearchParams(search);
  const site = query.get("site") ?? "";
  if (query.get("page") !== PAGE || !UUID.test(site)) return null;
  const from = dayOf(query.get("from"));
  const to = dayOf(query.get("to"));
  const id = (field: string) => {
    const value = query.get(field);
    return value && UUID.test(value) ? value.toLowerCase() : null;
  };
  const priority = query.get("priority");
  const preset = workPresets.find((each) => each === query.get("dates"));
  return {
    siteId: site.toLowerCase(),
    place: {
      dates:
        from && to && from <= to
          ? { from, to }
          : (preset ?? DEFAULT_WORK_PRESET),
      filters: {
        asset: id("asset"),
        location: id("location"),
        priority: priorities.some((each) => String(each) === priority)
          ? priority
          : null,
        assignee: id("assignee"),
      },
      kind:
        workMovementKinds.find((each) => each === query.get("kind")) ?? null,
      row: dayOf(query.get("row")),
    },
  };
}

/** New dates leave the chosen row, which may not be in them. */
export const withWorkDates = (
  place: WorkPlace,
  dates: WorkDates,
): WorkPlace => ({ ...place, dates, row: null });

/** Typed years pass through 0002 and 0020 on the way to 2026. */
const FIRST_YEAR = "1970";

export type TypedDatesProblem = "missing" | "after_today" | "after_to";

/** What stops two typed days being asked for. `typing` says nothing yet. */
export function typedDatesProblem(
  { from, to }: ReportDays,
  today: string,
): { end: "start" | "end"; problem: TypedDatesProblem } | "typing" | null {
  if (from === "") return { end: "start", problem: "missing" };
  if (to === "") return { end: "end", problem: "missing" };
  if (from < FIRST_YEAR || to < FIRST_YEAR) return "typing";
  if (from > today) return { end: "start", problem: "after_today" };
  if (to > today) return { end: "end", problem: "after_today" };
  return from > to ? { end: "end", problem: "after_to" } : null;
}

/** A saved link can ask for days still to come. To stops at today. */
export function startedDates(dates: WorkDates, today: string): WorkDates {
  if (typeof dates === "string" || dates.from > today || dates.to <= today)
    return dates;
  return { ...dates, to: today };
}

/** None of the days asked for has come yet. */
export const isNotStarted = (dates: WorkDates, today: string): boolean =>
  typeof dates !== "string" && dates.from > today;

const JOB_ROW = 57;
const FEWEST_JOBS = 10;

/** How many jobs fill the column beside the report before `Show more`. */
export const jobsThatFit = (room: number): number =>
  Math.max(FEWEST_JOBS, Math.floor(room / JOB_ROW));
