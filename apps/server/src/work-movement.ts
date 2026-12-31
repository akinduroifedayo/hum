import { createHash } from "node:crypto";
import { t } from "@hum/i18n/server";
import {
  addDays,
  isBacklogOrder,
  isPriority,
  type Priority,
  siteDayBoundary,
  siteToday,
  type TitleBy,
  type WorkOrderStatus,
  weekStartOf,
} from "@hum/session";
import {
  DEFAULT_REPORT_COMPARISON,
  parseReportPeriod,
  type ReportDays,
  type ReportEffectivePeriod,
  type ReportPeriod,
  type ReportPeriodDates,
  resolveReportDates,
} from "@hum/session/report-period";
import {
  importedWorkEvents,
  isUnfinished,
  type PlacedWorkJob,
  placeWorkJob,
  unfinishedStatuses,
  type WorkBucketSize,
  type WorkJob,
  type WorkMovement,
  type WorkPeriod,
  type WorkTally,
  type WorkTrack,
  workBucketDays,
  workBucketSizes,
  workMovement,
  workSeries,
} from "@hum/session/work-movement";
import type { Pool, PoolClient } from "pg";
import { withTitleBy } from "./agent-fields.ts";
import { readSnapshot } from "./backlog.ts";
import { API_PAGE_MAX, API_PAGE_SIZE } from "./key-pages.ts";
import { pmShared } from "./pms.ts";
import { type LockedPlan, lockedPlanOf } from "./week-lock.ts";

const { readablePmSite } = pmShared;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LAST_30_DAYS: ReportPeriod = { kind: "rolling", days: 30 };

/** A year by day with its weeks fits. Ten years take months. */
export const MAX_WORK_BUCKETS = 500;
const MAX_QUIET_DAYS = 7;

export type WorkMovementService = ReturnType<typeof createWorkMovementService>;

type Query = Record<string, string | undefined>;
type Refused =
  | { error: "not_found" }
  | { error: "bad_request"; field: string; problem: "not_allowed" };
type SeriesRefused = {
  error: "too_many_buckets";
  max: number;
  message: string;
};
type PageRefused =
  | { error: "page_limit_invalid"; max: number; message: string }
  | { error: "cursor_invalid"; message: string }
  /** The list isn't the one the first page came from: start again. */
  | { error: "records_changed"; message: string };

interface Scope {
  asset: string | null;
  location: string | null;
  priority: Priority | null;
  assignee: string | null;
}

/** What a list of work orders is asked for, however it was spelled. */
interface Asked {
  site: string;
  period: ReportPeriod;
  scope: Scope;
}

/**
 * Where a page starts, as its cursor says: a place in the list as it was at
 * `moment`. `asked` and `list` are digests of the question and the whole answer,
 * so a cursor names no record and opens nothing.
 */
interface Place {
  moment: number;
  start: number;
  asked: string;
  list: string;
}

const CURSOR =
  /^([1-9][0-9]{0,14})\.([1-9][0-9]{0,8})\.([\w-]{22})\.([\w-]{22})$/;

const digest = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(value))
    .digest()
    .subarray(0, 16)
    .toString("base64url");

const cursorFor = (asked: Asked, list: string, moment: number, start: number) =>
  [moment, start, digest([asked, moment, start]), list].join(".");

/**
 * One page of the whole answer. The digest is of the answer itself, every
 * field a reader is sent for every job, so whatever a later change adds to
 * it is held to the same promise. Add nothing to a page but its cursor.
 */
function pageOf(
  whole: Omit<WorkMovementJobs, "next_cursor">,
  asked: Asked,
  place: Place | null,
  size: number,
): WorkMovementJobs | PageRefused {
  const list = digest(whole);
  if (place && place.list !== list)
    return {
      error: "records_changed",
      message: t("server.key-errors.recordsChanged"),
    };
  const start = place?.start ?? 0;
  const end = start + size;
  return {
    ...whole,
    jobs: whole.jobs.slice(start, end),
    next_cursor:
      end < whole.jobs.length
        ? cursorFor(asked, list, Date.parse(whole.as_of), end)
        : null,
  };
}

function placeOf(cursor: string): Place | null {
  const [, moment, start, asked, list] = CURSOR.exec(cursor) ?? [];
  return asked === undefined || list === undefined
    ? null
    : { moment: Number(moment), start: Number(start), asked, list };
}

const cursorInvalid = () => ({
  error: "cursor_invalid" as const,
  message: t("server.key-errors.cursorInvalid"),
});

function sizeOf(limit: string | undefined): number | null {
  if (limit === undefined) return API_PAGE_SIZE;
  const size = /^[1-9][0-9]{0,8}$/.test(limit) ? Number(limit) : 0;
  return size > 0 && size <= API_PAGE_MAX ? size : null;
}

/** What is true now, whatever dates are chosen. */
export interface WorkNow {
  as_of: string;
  unfinished: number;
  /** Unfinished, and past its finish time. */
  overdue: number;
  on_hold: number;
  /** Complete and waiting for sign-off, so no longer unfinished. */
  awaiting_sign_off: number;
  /** Unfinished work still to plan or schedule, as Backlog counts it. */
  backlog: number;
  /** This week's locked plan. Null when the week isn't locked. */
  locked_plan: LockedPlan | null;
}

interface WorkScope {
  site_id: string;
  as_of: string;
  /** Whether filters leave out part of the site. */
  scope: "site" | "subset";
  definition: string;
  dates: ReportPeriodDates;
}

/** One day, week or month of the dates asked for. */
export interface WorkBucket extends Omit<WorkTally<WorkJob>, "moves"> {
  /** The site days it covers, cut to the dates asked for. */
  from: string;
  to: string;
  /** The instant `closing` is counted at: the site's midnight after `to`, or `as_of` while it runs. */
  counted_at: string;
  /** It includes today, so more can still happen in it. */
  running: boolean;
}

export interface WorkSeries {
  /** Unfinished work where the dates start, for the line's first point. */
  opening: number | null;
  /** The same dates in each size asked for, in that order. */
  sizes: { size: WorkBucketSize; buckets: WorkBucket[] }[];
  /** Days outside the dates, in no total. Null unless asked for. */
  quiet: {
    /** Unfinished work where the first of the days before starts. */
    opening: number | null;
    before: WorkBucket[];
    after: WorkBucket[];
  } | null;
}

export interface WorkMovementAnswer extends WorkScope {
  /** Null when the period hasn't started. */
  current: WorkMovement | null;
  /** Null with no comparison. */
  previous: WorkMovement | null;
  now: WorkNow;
  /** Only when `series` is asked for. Null when the period hasn't started. */
  series?: WorkSeries | null;
}

export interface WorkMovementJob
  extends Omit<PlacedWorkJob, "unplaced">,
    TitleBy {
  id: string;
  code: string | null;
  title: string;
  status: WorkOrderStatus;
  priority: Priority;
  asset: { id: string; code: string | null; name: string } | null;
}

export interface WorkMovementJobs extends WorkScope {
  /** The same figures as the summary's, for the whole list. Null when the period hasn't started. */
  current: WorkMovement | null;
  /** How many work orders the whole list holds. */
  total: number;
  /** This page of the work orders behind the figures, each once. */
  jobs: WorkMovementJob[];
  /** Null on the last page. */
  next_cursor: string | null;
}

const bad = (field: string) =>
  ({ error: "bad_request", field, problem: "not_allowed" }) as const;

function periodOf(query: Query): ReportPeriod | ReturnType<typeof bad> {
  const { days, unit, from, to } = query;
  const dated = from !== undefined || to !== undefined;
  if (
    [days !== undefined, unit !== undefined, dated].filter(Boolean).length > 1
  )
    return bad("period");
  try {
    if (days !== undefined)
      return parseReportPeriod({
        kind: "rolling",
        days: /^\d+$/.test(days) ? Number(days) : days,
      });
    if (unit !== undefined) return parseReportPeriod({ kind: "to_date", unit });
    return dated
      ? parseReportPeriod({ kind: "fixed", from, to })
      : LAST_30_DAYS;
  } catch {
    return bad(
      days !== undefined ? "days" : unit !== undefined ? "unit" : "from",
    );
  }
}

interface SeriesAsked {
  sizes: WorkBucketSize[];
  quietDays: number;
}

/** The series a reader asked for: null for none. */
function seriesOf({
  series,
  quiet_days,
}: Query): SeriesAsked | null | ReturnType<typeof bad> {
  if (series === undefined)
    return quiet_days === undefined ? null : bad("quiet_days");
  const names = series.split(",");
  const sizes = workBucketSizes.filter((size) => names.includes(size));
  if (names.length > 2 || sizes.length !== names.length) return bad("series");
  const quietDays = Number(quiet_days ?? 0);
  if (
    quiet_days !== undefined &&
    (!/^[1-9]$/.test(quiet_days) || quietDays > MAX_QUIET_DAYS)
  )
    return bad("quiet_days");
  return {
    sizes: sizes.sort((a, b) => names.indexOf(a) - names.indexOf(b)),
    quietDays,
  };
}

function scopeOf(query: Query): Scope | ReturnType<typeof bad> {
  const scope: Scope = {
    asset: null,
    location: null,
    priority: null,
    assignee: null,
  };
  for (const field of ["asset", "location", "assignee"] as const) {
    const id = query[field];
    if (id === undefined) continue;
    if (!UUID.test(id)) return bad(field);
    scope[field] = id.toLowerCase();
  }
  if (query.priority !== undefined) {
    const level = Number(query.priority);
    if (!isPriority(level)) return bad("priority");
    scope.priority = level;
  }
  return scope;
}

/** The site's work orders the filters keep, as each one is now ($1 to $5). */
const SCOPED = `WITH RECURSIVE place (id) AS (
    SELECT $3::uuid
    UNION SELECT l.id FROM location l JOIN place ON l.parent_id = place.id
      WHERE l.site_id = $1
  ), scoped AS (
    SELECT w.* FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id
    WHERE w.site_id = $1 AND w.undone_at IS NULL
      AND ($2::uuid IS NULL OR w.asset_id = $2)
      AND ($3::uuid IS NULL
        OR (CASE WHEN w.asset_id IS NULL THEN w.location_id ELSE a.location_id END)
          IN (SELECT id FROM place))
      AND ($4::int IS NULL OR w.priority = $4)
      AND ($5::uuid IS NULL OR w.lead_id = $5
        OR w.assignee_ids @> jsonb_build_array($5::text)
        OR EXISTS (SELECT 1 FROM site_crew c
          WHERE c.id = w.crew_id AND c.member_ids @> jsonb_build_array($5::text)))
  )`;

// i18n-ignore: SQL
const RECORD = `, w.code, w.title, w.priority,
  a.id AS asset_id, a.code AS asset_code, a.name AS asset_name`;

interface RecordRow extends Pick<JobRecord, "code" | "title" | "priority"> {
  asset_id: string | null;
  asset_code: string | null;
  asset_name: string;
}

const recordOf = (row: MoveRow & RecordRow): JobRecord => ({
  id: row.id,
  code: row.code,
  title: row.title,
  status: row.status,
  priority: row.priority,
  asset:
    row.asset_id === null
      ? null
      : { id: row.asset_id, code: row.asset_code, name: row.asset_name },
});

const scopeValues = (site: string, scope: Scope) => [
  site,
  scope.asset,
  scope.location,
  scope.priority,
  scope.assignee,
];

interface MoveRow {
  id: string;
  status: WorkOrderStatus;
  kind: string | null;
  from_status: WorkOrderStatus | null;
  to_status: WorkOrderStatus;
  at: Date;
  recorded_at: Date;
  imported_status: WorkOrderStatus | null;
  created_on: string | null;
  completed_on: string | null;
  closed_on: string | null;
}

/** What the list says of a work order besides its moves and whose words its title is. */
type JobRecord = Omit<WorkMovementJob, keyof PlacedWorkJob | keyof TitleBy>;

/**
 * The work orders that can matter from `since` on, each with its moves in and
 * out of unfinished work. One done and untouched since then is left out: it
 * adds nothing to any figure. With `record`, each comes with what the list
 * says of it, in the list's order, so nothing reads the same rows again.
 */
async function jobsSince(
  db: PoolClient,
  site: string,
  scope: Scope,
  since: string,
  timeZone: string,
  record: true,
): Promise<(WorkJob & { record: JobRecord })[]>;
async function jobsSince(
  db: PoolClient,
  site: string,
  scope: Scope,
  since: string,
  timeZone: string,
): Promise<WorkJob[]>;
async function jobsSince(
  db: PoolClient,
  site: string,
  scope: Scope,
  since: string,
  timeZone: string,
  record = false,
): Promise<(WorkJob & { record?: JobRecord })[]> {
  const { rows } = await db.query<MoveRow & RecordRow>(
    `${SCOPED}
     SELECT w.id, w.status, e.kind, e.from_status, e.to_status,
       least(e.made_at, e.created_at) AS at, e.created_at AS recorded_at,
       i.status AS imported_status, i.created_on::text AS created_on,
       i.completed_on::text AS completed_on, i.closed_on::text AS closed_on
       ${record ? RECORD : ""}
     FROM scoped w
     ${record ? "LEFT JOIN asset a ON a.id = w.asset_id" : ""}
     LEFT JOIN work_order_event e ON e.work_order_id = w.id
       AND e.kind <> 'priority_changed'
       AND (e.kind = 'created'
         OR (e.from_status = ANY ($6)) <> (e.to_status = ANY ($6)))
     LEFT JOIN work_order_import i ON i.work_order_id = w.id
     WHERE w.status = ANY ($6) OR EXISTS (
       SELECT 1 FROM work_order_event late
       WHERE late.work_order_id = w.id AND late.created_at >= $7)
     ORDER BY ${record ? "w.priority, w.code NULLS LAST," : ""} w.id, e.created_at, e.sync_seq`,
    [...scopeValues(site, scope), unfinishedStatuses, since],
  );
  const jobs = new Map<
    string,
    WorkJob & { events: WorkJob["events"][number][]; record?: JobRecord }
  >();
  for (const row of rows) {
    const job = jobs.get(row.id) ?? {
      id: row.id,
      status: row.status,
      events: [],
      ...(record && { record: recordOf(row) }),
    };
    jobs.set(row.id, job);
    if (row.kind === null) continue;
    const recorded_at = row.recorded_at.toISOString();
    if (row.kind === "created" && row.imported_status !== null)
      job.events.push(
        ...importedWorkEvents(
          {
            status: row.imported_status,
            created_on: row.created_on,
            completed_on: row.completed_on,
            closed_on: row.closed_on,
            imported_at: recorded_at,
          },
          timeZone,
        ),
      );
    else
      job.events.push({
        from_status: row.from_status,
        to_status: row.to_status,
        at: row.at.toISOString(),
        recorded_at,
      });
  }
  return [...jobs.values()];
}

async function workNow(
  db: PoolClient,
  site: string,
  scope: Scope,
  clock: { now: Date; today: string; time_zone: string },
): Promise<WorkNow> {
  const { rows } = await db.query<{
    status: WorkOrderStatus;
    scheduled_day: string | null;
    scheduled_shift_id: string | null;
    finish_by: Date;
  }>(
    `${SCOPED}
     SELECT status, scheduled_day::text AS scheduled_day, scheduled_shift_id, finish_by
     FROM scoped WHERE status NOT IN ('closed', 'cancelled')`,
    scopeValues(site, scope),
  );
  const unfinished = rows.filter(({ status }) => isUnfinished(status));
  const kept = async (ids: readonly string[]) =>
    (
      await db.query<{ id: string }>(
        `${SCOPED} SELECT id FROM scoped WHERE id = ANY ($6::uuid[])`,
        [...scopeValues(site, scope), ids],
      )
    ).rows.map(({ id }) => id);
  return {
    as_of: clock.now.toISOString(),
    unfinished: unfinished.length,
    overdue: unfinished.filter(({ finish_by }) => finish_by < clock.now).length,
    on_hold: rows.filter(({ status }) => status === "on_hold").length,
    awaiting_sign_off: rows.filter(({ status }) => status === "complete")
      .length,
    backlog: rows.filter(isBacklogOrder).length,
    locked_plan: await lockedPlanOf(
      db,
      site,
      weekStartOf(clock.today),
      clock.time_zone,
      isWhole(scope) ? null : kept,
    ),
  };
}

const isWhole = (scope: Scope) =>
  Object.values(scope).every((value) => value === null);

/** A period still running counts everything Hum has, so it closes on the work there is now. */
const windowOf = ({
  start,
  end,
  ended,
}: ReportEffectivePeriod): WorkPeriod => ({
  start,
  end: ended ? end : null,
});

/** Runs of site days as the periods they are counted over, today's up to now. */
function periodsOn(timeZone: string, today: string) {
  const midnights = new Map<string, string>();
  const midnight = (day: string) => {
    const at = midnights.get(day) ?? siteDayBoundary(day, timeZone);
    midnights.set(day, at);
    return at;
  };
  return (runs: readonly ReportDays[]) =>
    runs.map(
      ({ from, to }): WorkPeriod => ({
        start: midnight(from),
        end: to < today ? midnight(addDays(to, 1)) : null,
      }),
    );
}

/** The days outside the dates: none after today, so none after dates that still run. */
function quietDaysOf(
  { from, to, ended }: ReportEffectivePeriod,
  count: number,
  today: string,
) {
  const ahead = addDays(to, count);
  return count === 0
    ? { before: [], after: [] }
    : {
        before: workBucketDays(addDays(from, -count), addDays(from, -1), "day"),
        after: ended
          ? workBucketDays(addDays(to, 1), ahead < today ? ahead : today, "day")
          : [],
      };
}

/** How the series is laid out, before anything is read for it. */
function seriesPlan(
  { sizes, quietDays }: SeriesAsked,
  period: ReportEffectivePeriod,
  { as_of, time_zone }: ReportPeriodDates,
) {
  const today = siteToday(new Date(as_of), time_zone);
  const runs = sizes.map((size) =>
    workBucketDays(period.from, period.to, size),
  );
  if (runs.flat().length > MAX_WORK_BUCKETS) return null;
  const { before, after } = quietDaysOf(period, quietDays, today);
  const periodsOf = periodsOn(time_zone, today);
  const days = [before, after, ...runs];
  const periods = days.map(periodsOf);
  const bucketsOf = (
    track: WorkTrack<WorkJob> | undefined,
    n: number,
  ): WorkBucket[] =>
    (track?.buckets ?? []).flatMap(({ moves: _, ...tally }, at) => {
      const run = days[n]?.[at];
      const end = periods[n]?.[at]?.end;
      return run && end !== undefined
        ? [
            {
              ...run,
              counted_at: end ?? as_of,
              running: end === null,
              ...tally,
            },
          ]
        : [];
    });
  return {
    /** Where the days before start, when any were asked for. */
    since: periods[0]?.[0]?.start,
    read(jobs: readonly WorkJob[], recorded: string | null): WorkSeries {
      const [early, late, ...tracks] = workSeries(jobs, periods, recorded);
      return {
        opening: tracks[0]?.opening ?? null,
        sizes: sizes.map((size, n) => ({
          size,
          buckets: bucketsOf(tracks[n], n + 2),
        })),
        quiet:
          quietDays === 0
            ? null
            : {
                opening: early?.opening ?? null,
                before: bucketsOf(early, 0),
                after: bucketsOf(late, 1),
              },
      };
    },
  };
}

export function createWorkMovementService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  async function reading<T>(
    person: string,
    site: string,
    query: Query,
    compare: boolean,
    run: (
      client: PoolClient,
      read: {
        asked: Asked;
        answer: WorkScope;
        recorded: string | null;
      },
    ) => Promise<T>,
    momentOf?: (asked: Asked) => number | PageRefused,
  ): Promise<T | Refused | PageRefused> {
    return readSnapshot<T | Refused | PageRefused>(pool, async (client) => {
      if (!(await readablePmSite(client, person, site)))
        return { error: "not_found" };
      const period = periodOf(query);
      if ("error" in period) return period;
      const scope = scopeOf(query);
      if ("error" in scope) return scope;
      const asked = { site, period, scope };
      const moment = momentOf?.(asked) ?? now();
      if (typeof moment !== "number") return moment;
      const { rows } = await client.query<{
        time_zone: string;
        recorded_from: Date | null;
      }>(
        `SELECT s.time_zone, (SELECT a.created_at FROM audit_entry a
           WHERE a.site_id = s.id ORDER BY a.id LIMIT 1) AS recorded_from
         FROM site s WHERE s.id = $1`,
        [site],
      );
      const found = rows[0];
      if (!found) return { error: "not_found" };
      const dates = resolveReportDates(
        {
          period,
          comparison: compare ? DEFAULT_REPORT_COMPARISON : { kind: "none" },
        },
        { time_zone: found.time_zone, now: new Date(moment) },
      );
      return run(client, {
        asked,
        recorded: found.recorded_from?.toISOString() ?? null,
        answer: {
          site_id: site,
          as_of: dates.as_of,
          scope: isWhole(scope) ? "site" : "subset",
          definition: t("server.workMovement.definition"),
          dates,
        },
      });
    });
  }

  return {
    /** How unfinished work changed over the dates, beside what is true now. */
    async summary(
      person: string,
      site: string,
      query: Query,
    ): Promise<WorkMovementAnswer | Refused | SeriesRefused | PageRefused> {
      const { compare } = query;
      if (compare !== undefined && compare !== "previous" && compare !== "none")
        return (await readablePmSite(pool, person, site))
          ? bad("compare")
          : { error: "not_found" };
      return reading<WorkMovementAnswer | Refused | SeriesRefused>(
        person,
        site,
        query,
        compare !== "none",
        async (client, { asked: { scope }, answer, recorded }) => {
          const { dates } = answer;
          const series = seriesOf(query);
          if (series && "error" in series) return series;
          const plan =
            series && dates.state === "dated"
              ? seriesPlan(series, dates.current, dates)
              : undefined;
          if (plan === null)
            return {
              error: "too_many_buckets",
              max: MAX_WORK_BUCKETS,
              message: t("server.key-errors.tooManyBuckets", {
                max: String(MAX_WORK_BUCKETS),
              }),
            };
          const periods =
            dates.state === "dated" ? [dates.current, dates.previous] : [];
          const starts = periods.flatMap((each) => (each ? [each.start] : []));
          // Quiet days only widen the read: a work order from before the dates
          // that adds nothing to a figure still adds nothing.
          const since = [
            ...starts,
            ...(plan?.since ? [plan.since] : []),
          ].sort()[0];
          const jobs =
            since === undefined
              ? []
              : await jobsSince(client, site, scope, since, dates.time_zone);
          const [current = null, previous = null] = periods.map(
            (each) => each && workMovement(jobs, windowOf(each), recorded),
          );
          return {
            ...answer,
            current,
            previous,
            now: await workNow(client, site, scope, {
              now: new Date(dates.as_of),
              today: siteToday(new Date(dates.as_of), dates.time_zone),
              time_zone: dates.time_zone,
            }),
            ...(series && { series: plan?.read(jobs, recorded) ?? null }),
          };
        },
      );
    },

    /**
     * The work orders behind those figures, a page at a time: there at the
     * start, moved, or there at the end. Each page reads the whole list again
     * at the first page's moment, and refuses when it isn't the same list.
     */
    async jobs(
      person: string,
      site: string,
      { cursor, limit, ...query }: Query,
      keyLimit?: number,
    ): Promise<WorkMovementJobs | Refused | PageRefused> {
      const place = cursor === undefined ? null : placeOf(cursor);
      const size = keyLimit ?? sizeOf(limit);
      return reading<WorkMovementJobs | PageRefused>(
        person,
        site,
        query,
        false,
        async (client, { asked, answer, recorded }) => {
          const { dates } = answer;
          const window =
            dates.state === "dated" ? windowOf(dates.current) : null;
          const work = window
            ? await jobsSince(
                client,
                site,
                asked.scope,
                window.start,
                dates.time_zone,
                true,
              )
            : [];
          const jobs = work.flatMap((job) => {
            if (!window) return [];
            const { unplaced: _, ...at } = placeWorkJob(job, window);
            return at.unfinished_at_start === false &&
              at.unfinished_at_end === false &&
              at.moves.length === 0
              ? []
              : [{ ...job.record, ...at }];
          });
          return pageOf(
            {
              ...answer,
              current: window && workMovement(work, window, recorded),
              total: jobs.length,
              jobs: await withTitleBy(client, jobs, ({ id }) => id),
            },
            asked,
            place,
            size ?? 0,
          );
        },
        (asked) => {
          if (size === null)
            return {
              error: "page_limit_invalid",
              max: API_PAGE_MAX,
              message: t("server.key-errors.pageLimitInvalid", {
                max: String(API_PAGE_MAX),
              }),
            };
          if (cursor === undefined) return now();
          return place &&
            place.moment <= now() &&
            place.asked === digest([asked, place.moment, place.start])
            ? place.moment
            : cursorInvalid();
        },
      );
    },
  };
}
