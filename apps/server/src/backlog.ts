import { createRecord, updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  BACKLOG_MEASURES,
  type BacklogAnswer,
  type BacklogCauseAnswer,
  type BacklogFigures,
  type BacklogFollowUpAnswer,
  type BacklogHistory,
  type BacklogInsight,
  type BacklogLimitProblem,
  type BacklogLimits,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogPerson,
  type BacklogPlace,
  backlogCausesOf,
  backlogExplainPayload,
  backlogFigures,
  backlogFiguresWithinInsightThreshold,
  backlogLimitProblem,
  byBacklogOrder,
  compareBacklog,
  isBacklogChangeMaterial,
  isBacklogOrder,
  isDay,
  MAX_BACKLOG_HISTORY_INSTANTS,
  readBacklogQuestion,
  type SiteCrew,
  type WorkOrderPlan,
} from "@hum/session";
import type { ReportEffectivePeriod } from "@hum/session/report-period";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import type { AiGateway } from "./ai.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;
export const FEATURE = "ask_hum";
const COMPARED_MS = 7 * 24 * 60 * 60 * 1000;
const INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export type BacklogService = ReturnType<typeof createBacklogService>;

type Held<T> = T & { readings: number[] };

type OrderRow = Held<
  Omit<
    BacklogOrder,
    "priority" | "asset" | "locations" | "assigned" | "opened_at"
  > &
    Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id"> & {
      priority: BacklogOrder["priority"] | null;
      asset_id: string | null;
      location_id: string;
    }
>;
type AssetRow = Held<BacklogPlace & { location_id: string | null }>;
type LocationRow = Held<
  BacklogPlace & {
    parent_id: string | null;
    name_message_key: string | null;
  }
>;
type CrewRow = Held<Pick<SiteCrew, "id" | "member_ids">>;
type OpeningRow = Held<{ id: string; opened_at: Date | null }>;

type Until = "<=" | "<";

type Instants = readonly Date[] | null;

const EACH_INSTANT =
  "unnest($2::timestamptz[]) WITH ORDINALITY reading(moment, n)";

const rowsAt = (
  table: "work_order" | "asset" | "location" | "site_crew",
  instants: Instants,
  until: Until,
  only?: "ids",
) =>
  instants === null
    ? `(
  SELECT now_row.*, ARRAY[1] AS readings FROM ${table} now_row
  WHERE now_row.site_id = $1 AND $2::timestamptz[] IS NULL
    ${only ? "AND now_row.id = ANY($3::uuid[])" : ""}
)`
    : `(
  WITH entry AS MATERIALIZED (
    SELECT id, record_id, created_at FROM audit_entry
    WHERE site_id = $1 AND table_name = '${table}'
      ${only ? "AND record_id = ANY($3::uuid[])" : ""}
      AND created_at <= (SELECT max(moment) FROM ${EACH_INSTANT})
  ), picked AS (
    SELECT latest.id, array_agg(reading.n::int) AS readings
    FROM ${EACH_INSTANT} CROSS JOIN LATERAL (
      SELECT DISTINCT ON (entry.record_id) entry.id FROM entry
      WHERE entry.created_at ${until} reading.moment
      ORDER BY entry.record_id, entry.id DESC
    ) latest
    GROUP BY latest.id
  )
  SELECT then_row.*, picked.readings
  FROM picked JOIN audit_entry held ON held.id = picked.id
  CROSS JOIN LATERAL jsonb_populate_record(NULL::${table}, held.after_value) then_row
)`;

const inReading = <T extends Held<{ id: string }>>(
  rows: readonly T[],
  reading: number,
) =>
  new Map(
    rows
      .filter((row) => row.readings.includes(reading))
      .map((row) => [row.id, row]),
  );

type History = "required" | "allow_missing";

interface BacklogRows {
  orders: OrderRow[];
  assets: Map<string, AssetRow>;
  locations: Map<string, LocationRow>;
  crews: Map<string, CrewRow>;
  openings: Map<string, OpeningRow>;
  people: Map<string, BacklogPerson>;
}

async function ordersAt(
  db: PoolClient,
  site: string,
  instants: Instants,
  history: History,
  until: Until,
): Promise<(BacklogOrder[] | null)[]> {
  const at = instants?.map((instant) => instant.toISOString()) ?? null;
  const found = await db.query<OrderRow>(
    `SELECT id, code, title, status, priority,
       scheduled_day::text AS scheduled_day, scheduled_shift_id,
       estimated_hours::float8 AS estimated_hours, planned_headcount,
       labour_hours_override::float8 AS labour_hours_override,
       asset_id, location_id, lead_id, crew_id,
       coalesce(assignee_ids, '[]'::jsonb) AS assignee_ids, readings
     FROM ${rowsAt("work_order", instants, until)} w
     WHERE undone_at IS NULL AND status NOT IN ('closed', 'cancelled')`,
    [site, at],
  );
  const members = await withTitleBy(
    db,
    found.rows.filter(isBacklogOrder),
    ({ id }) => id,
  );
  const idsOf = (key: "id" | "asset_id" | "crew_id") => [
    ...new Set(members.map((order) => order[key]).filter((id) => id !== null)),
  ];
  const { rows: assets } = await db.query<AssetRow>(
    `SELECT id, code, name, location_id, readings
     FROM ${rowsAt("asset", instants, until, "ids")} a`,
    [site, at, idsOf("asset_id")],
  );
  const { rows: locations } = await db.query<LocationRow>(
    `SELECT id, code, name, name_message_key, parent_id, readings
     FROM ${rowsAt("location", instants, until)} l`,
    [site, at],
  );
  const { rows: crews } = await db.query<CrewRow>(
    `SELECT id, member_ids, readings
     FROM ${rowsAt("site_crew", instants, until, "ids")} c`,
    [site, at, idsOf("crew_id")],
  );
  const { rows: openings } = await db.query<OpeningRow>(
    `SELECT e.work_order_id AS id,
       CASE WHEN e.kind = 'created' AND i.id IS NOT NULL
         -- The old system's day; null when its file didn't say.
         THEN i.created_on::timestamp AT TIME ZONE s.time_zone
         ELSE least(CASE e.kind WHEN 'created' THEN w.created_at ELSE e.created_at END,
                    e.made_at) END AS opened_at,
       CASE WHEN $2::timestamptz[] IS NULL THEN ARRAY[1]
         ELSE ARRAY(SELECT reading.n::int FROM ${EACH_INSTANT}
                    WHERE e.kind = 'created' OR e.created_at ${until} reading.moment)
       END AS readings
     FROM work_order_event e JOIN work_order w ON w.id = e.work_order_id
     JOIN site s ON s.id = w.site_id
     LEFT JOIN work_order_import i ON i.work_order_id = w.id
     WHERE e.site_id = $1 AND e.work_order_id = ANY($3::uuid[])
       AND e.kind IN ('created', 'reopened')
     ORDER BY e.kind = 'reopened', e.created_at, e.id`,
    [site, at, idsOf("id")],
  );
  const { rows: named } = await db.query<BacklogPerson>(
    "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
    [
      [
        ...new Set([
          ...members.flatMap((order) => [order.lead_id, ...order.assignee_ids]),
          ...crews.flatMap((crew) => crew.member_ids),
        ]),
      ],
    ],
  );
  const people = new Map(named.map((person) => [person.id, person]));
  return (instants ?? [null]).map((_, index) => {
    const reading = index + 1;
    return backlogOf(
      {
        orders: members.filter((order) => order.readings.includes(reading)),
        assets: inReading(assets, reading),
        locations: inReading(locations, reading),
        crews: inReading(crews, reading),
        openings: inReading(openings, reading),
        people,
      },
      history,
    );
  });
}

function backlogOf(
  { orders: members, assets, locations, crews, openings, people }: BacklogRows,
  history: History,
): BacklogOrder[] | null {
  const pathTo = (id: string | null): BacklogPlace[] | null => {
    const path: BacklogPlace[] = [];
    for (let next = id; next !== null; ) {
      const location = locations.get(next);
      if (!location || path.some((place) => place.id === next)) return null;
      path.unshift({
        id: location.id,
        code: location.code,
        name: recordText(location.name_message_key, location.name),
      });
      next = location.parent_id;
    }
    return path.length > 0 ? path : null;
  };

  const orders: BacklogOrder[] = [];
  for (const {
    asset_id,
    location_id,
    lead_id,
    assignee_ids,
    crew_id,
    priority,
    readings: _,
    ...order
  } of members) {
    const asset = asset_id === null ? null : assets.get(asset_id);
    const path =
      asset === undefined
        ? null
        : pathTo(asset ? asset.location_id : location_id);
    const crew = crew_id === null ? [] : crews.get(crew_id)?.member_ids;
    let recorded = path !== null && crew !== undefined;
    const assigned: BacklogPerson[] = [];
    for (const id of new Set([lead_id, ...assignee_ids, ...(crew ?? [])])) {
      if (id === null) continue;
      const person = people.get(id);
      if (person) assigned.push(person);
      else recorded = false;
    }
    if (priority === null || (history === "required" && !recorded)) return null;
    orders.push({
      ...order,
      priority,
      asset: asset
        ? { id: asset.id, code: asset.code, name: asset.name }
        : null,
      locations: path ?? [],
      assigned,
      opened_at: openings.get(order.id)?.opened_at?.toISOString() ?? null,
    });
  }
  return orders.sort(byBacklogOrder);
}

const LIMIT_COLUMNS = {
  count: "backlog_count_limit",
  hours: "backlog_hours_limit",
} as const satisfies Record<BacklogMeasure, string>;

export async function limitsOf(
  db: Pool | PoolClient,
  site: string,
  lock = false,
): Promise<BacklogLimits | null> {
  const query = `SELECT ${LIMIT_COLUMNS.count} AS count, ${LIMIT_COLUMNS.hours}::float8 AS hours
     FROM site WHERE id = $1`;
  const { rows } = await db.query<BacklogLimits>(
    lock
      ? `${query} AND deleted_at IS NULL FOR NO KEY UPDATE`
      : `${query} AND deleted_at IS NULL`,
    [site],
  );
  return rows[0] ?? null;
}

type LimitRefusal = { error: "bad_request" } & (
  | { field: BacklogMeasure; problem: BacklogLimitProblem }
  | { field: "limits"; problem: "missing" }
);

type SavedLimits =
  | BacklogLimits
  | { error: "not_found" | "role_refused" }
  | LimitRefusal;

function namedLimits(
  raw: unknown,
): { named: Partial<BacklogLimits> } | LimitRefusal {
  const body: Partial<Record<BacklogMeasure, unknown>> =
    typeof raw === "object" && raw !== null ? raw : {};
  const named: Partial<BacklogLimits> = {};
  for (const measure of BACKLOG_MEASURES) {
    const value = body[measure];
    if (value === undefined) continue;
    const problem = backlogLimitProblem(measure, value);
    if (problem) return { error: "bad_request", field: measure, problem };
    named[measure] = value as number | null;
  }
  return Object.keys(named).length === 0
    ? { error: "bad_request", field: "limits", problem: "missing" }
    : { named };
}

async function readableLimits(
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<BacklogLimits | null> {
  return (await readablePmSite(db, person, site)) ? limitsOf(db, site) : null;
}

interface BacklogRead {
  site: string;
  limits: BacklogLimits;
  clock: number;
  history: History;
}

export async function answerAt(
  client: PoolClient,
  read: BacklogRead,
  at: Date | null,
  until: Until = "<=",
): Promise<BacklogAnswer> {
  const [answer] = await answersAt(client, read, at && [at], until);
  if (!answer) throw new Error("a Backlog read has no answer");
  return answer;
}

async function answersAt(
  client: PoolClient,
  { site, limits, clock, history }: BacklogRead,
  instants: Instants,
  until: Until = "<=",
): Promise<BacklogAnswer[]> {
  const first = await client.query<{ created_at: Date }>(
    "SELECT created_at FROM audit_entry WHERE site_id = $1 ORDER BY id LIMIT 1",
    [site],
  );
  const recorded = first.rows[0]?.created_at ?? null;
  const recorded_from = recorded?.toISOString() ?? null;
  const isRecorded = (at: Date) =>
    recorded !== null && (until === "<" ? at > recorded : at >= recorded);
  const dated = instants?.filter(isRecorded) ?? null;
  const found =
    dated?.length === 0
      ? []
      : await ordersAt(client, site, dated, history, until);
  const definition = t("server.backlog.definitionToPlan");
  let next = 0;
  return (instants ?? [null]).map((at): BacklogAnswer => {
    const asOf = at?.getTime() ?? clock;
    const scope = {
      site_id: site,
      as_of: new Date(until === "<" ? asOf - 1 : asOf).toISOString(),
      definition,
    };
    if (at !== null && !isRecorded(at))
      return {
        state: "unavailable",
        ...scope,
        reason: "before_history",
        recorded_from,
      };
    const orders = found[next++] ?? null;
    return orders === null
      ? {
          state: "unavailable",
          ...scope,
          reason: "incomplete_history",
          recorded_from,
        }
      : { state: "available", ...scope, orders, limits };
  });
}

/** Whether the person turned Insights off, for every chart at every site. */
export async function hidesInsights(
  db: PoolClient,
  person: string,
): Promise<boolean> {
  const { rows } = await db.query<{ hidden: boolean }>(
    "SELECT hidden FROM person_insight_setting WHERE person_id = $1",
    [person],
  );
  return rows[0]?.hidden ?? false;
}

type Dismissal = BacklogFigures & { id: string; as_of: Date };

async function dismissalOf(
  db: PoolClient,
  person: string,
  site: string,
): Promise<Dismissal | null> {
  const { rows } = await db.query<Dismissal>(
    `SELECT id, as_of, total, places FROM backlog_insight_dismissal
     WHERE site_id = $1 AND person_id = $2`,
    [site, person],
  );
  return rows[0] ?? null;
}

function isOffered(
  before: BacklogAnswer,
  after: BacklogAnswer,
  dismissal: Dismissal | null,
): boolean {
  if (before.state !== "available" || after.state !== "available") return false;
  if (!isBacklogChangeMaterial(compareBacklog(before, after))) return false;
  return !(
    dismissal &&
    dismissal.as_of >= new Date(before.as_of) &&
    backlogFiguresWithinInsightThreshold(dismissal, backlogFigures(after))
  );
}

export function instantOf(asked: unknown, clock: number): Date | null {
  return typeof asked === "string" &&
    INSTANT.test(asked) &&
    isDay(asked.slice(0, 10)) &&
    Date.parse(asked) <= clock
    ? new Date(asked)
    : null;
}

function historyInstantsOf(asked: unknown, clock: number): Date[] | null {
  if (
    !Array.isArray(asked) ||
    asked.length === 0 ||
    asked.length > MAX_BACKLOG_HISTORY_INSTANTS
  )
    return null;
  const instants: Date[] = [];
  for (const each of asked as unknown[]) {
    const at =
      typeof each === "string" && each.endsWith("Z")
        ? instantOf(each, clock)
        : null;
    if (at === null) return null;
    instants.push(at);
  }
  return instants;
}

export interface EmptyPeriod {
  state: "empty_period";
}

type Refused =
  | { error: "not_found" }
  | { error: "bad_request"; field: string; problem: "not_allowed" };

const SAVED = { saved: true } as const;
const NOT_FOUND = { error: "not_found" } as const;
const bad = (field: string) =>
  ({ error: "bad_request", field, problem: "not_allowed" }) as const;
const fieldsOf = (body: unknown) =>
  (typeof body === "object" && body !== null ? body : {}) as Record<
    string,
    unknown
  >;

/** Takes one person's Insights writes one at a time, until the transaction ends. */
export const lockInsights = (db: PoolClient, person: string) =>
  db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('insight:' || $1::text, 0))",
    [person],
  );

/** Runs `run` on one unchanging, read-only view of the database. */
export async function readSnapshot<T>(
  pool: Pool,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await run(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

export function createBacklogService({
  pool,
  gateway,
  now = Date.now,
}: {
  pool: Pool;
  /** Without it, Insights and possible causes are off. */
  gateway?: AiGateway;
  now?: () => number;
}) {
  const reading = <T>(run: (client: PoolClient) => Promise<T>) =>
    readSnapshot(pool, run);

  return {
    async read(
      person: string,
      site: string,
      asked: string | undefined,
    ): Promise<BacklogAnswer | Refused> {
      const clock = now();
      return reading(async (client) => {
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        const at = asked === undefined ? null : instantOf(asked, clock);
        if (asked !== undefined && at === null) return bad("at");
        return answerAt(
          client,
          { site, limits, clock, history: "required" },
          at,
        );
      });
    },

    /** Backlog at each instant asked, in that order, from one snapshot. */
    async history(
      person: string,
      site: string,
      body: unknown,
    ): Promise<BacklogHistory | Refused> {
      const clock = now();
      const asked = historyInstantsOf(fieldsOf(body).instants, clock)?.map(
        (at) => at.toISOString(),
      );
      const distinct = [...new Set(asked)].map((at) => new Date(at));
      return reading<BacklogHistory | Refused>(async (client) => {
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        if (!asked) return bad("instants");
        const answers = await answersAt(
          client,
          { site, limits, clock, history: "required" },
          distinct,
        );
        const byInstant = new Map(
          answers.map((answer) => [answer.as_of, answer]),
        );
        return { readings: asked.flatMap((at) => byInstant.get(at) ?? []) };
      });
    },

    async readClose(
      person: string,
      site: string,
      { start, end }: Pick<ReportEffectivePeriod, "start" | "end">,
    ): Promise<BacklogAnswer | EmptyPeriod | Refused> {
      const clock = now();
      return reading<BacklogAnswer | EmptyPeriod | Refused>(async (client) => {
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        const before = instantOf(end, clock);
        if (before === null) return bad("end");
        if (Date.parse(start) >= before.getTime())
          return { state: "empty_period" };
        return answerAt(
          client,
          { site, limits, clock, history: "required" },
          before,
          "<",
        );
      });
    },

    /** Backlog at `until`, now unless given, beside `asked`, 7 days ago unless given. */
    async change(
      person: string,
      site: string,
      asked: string | undefined,
      until?: string,
    ): Promise<
      | { before: BacklogAnswer; after: BacklogAnswer; insight: BacklogInsight }
      | Refused
    > {
      const clock = now();
      return reading(async (client) => {
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        const from =
          asked === undefined
            ? new Date(clock - COMPARED_MS)
            : instantOf(asked, clock);
        if (from === null) return bad("from");
        const to = until === undefined ? null : instantOf(until, clock);
        if (until !== undefined && (to === null || to < from)) return bad("to");
        const read = { site, limits, clock, history: "allow_missing" } as const;
        const before = await answerAt(client, read, from);
        const after = await answerAt(client, read, to);
        if (after.state !== "available") return bad("to");
        const ai = (await gateway?.ready(site, FEATURE, client)) ?? false;
        const hidden = await hidesInsights(client, person);
        return {
          before,
          after,
          insight: {
            ai,
            hidden,
            offered:
              ai &&
              !hidden &&
              isOffered(before, after, await dismissalOf(client, person, site)),
          },
        };
      });
    },

    /** Dismisses the observation about the Backlog the person saw at `as_of`. */
    async dismiss(
      person: string,
      site: string,
      body: unknown,
    ): Promise<{ saved: true } | Refused> {
      const clock = now();
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        const as_of = instantOf(fieldsOf(body).as_of, clock);
        if (as_of === null) return bad("as_of");
        const seen = await answerAt(
          client,
          { site, limits, clock, history: "allow_missing" },
          as_of,
        );
        if (seen.state !== "available") return bad("as_of");
        await lockInsights(client, person);
        const last = await dismissalOf(client, person, site);
        if (last && last.as_of >= as_of) return SAVED;
        const { total, places } = backlogFigures(seen);
        const fields = { as_of, total, places: JSON.stringify(places) };
        if (last)
          await updateRecord(tx, "backlog_insight_dismissal", last.id, fields);
        else
          await createRecord(tx, "backlog_insight_dismissal", {
            site_id: site,
            person_id: person,
            ...fields,
          });
        return SAVED;
      });
    },

    /** Hides or shows Insights for the person at every site. */
    async setInsights(
      person: string,
      site: string,
      body: unknown,
    ): Promise<{ saved: true } | Refused> {
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        if (!(await readablePmSite(client, person, site))) return NOT_FOUND;
        const { hidden } = fieldsOf(body);
        if (typeof hidden !== "boolean") return bad("hidden");
        await lockInsights(client, person);
        const { rows } = await client.query<{
          organisation_id: string;
          setting_id: string | null;
          hidden: boolean | null;
        }>(
          `SELECT p.organisation_id, s.id AS setting_id, s.hidden
           FROM person p LEFT JOIN person_insight_setting s ON s.person_id = p.id
           WHERE p.id = $1`,
          [person],
        );
        const row = rows[0];
        if (!row) return NOT_FOUND;
        if ((row.hidden ?? false) === hidden) return SAVED;
        if (row.setting_id)
          await updateRecord(tx, "person_insight_setting", row.setting_id, {
            hidden,
          });
        else
          await createRecord(tx, "person_insight_setting", {
            organisation_id: row.organisation_id,
            person_id: person,
            hidden,
          });
        return SAVED;
      });
    },

    /** Reads a typed question while the person and Ask Hum may answer. Nothing is sent. */
    async followUp(
      person: string,
      site: string,
      body: unknown,
    ): Promise<BacklogFollowUpAnswer | Refused> {
      return reading<BacklogFollowUpAnswer | Refused>(async (client) => {
        if (!(await readablePmSite(client, person, site))) return NOT_FOUND;
        const { question } = fieldsOf(body);
        if (typeof question !== "string") return bad("question");
        if (!(await gateway?.ready(site, FEATURE, client)))
          return { state: "ai_off" };
        const levels = readBacklogQuestion(question);
        return levels
          ? { state: "answered", levels }
          : { state: "unsupported" };
      });
    },

    async causes(
      person: string,
      site: string,
      body: unknown,
    ): Promise<BacklogCauseAnswer | Refused> {
      const clock = now();
      const found = await reading(async (client) => {
        const limits = await readableLimits(client, person, site);
        if (!limits) return NOT_FOUND;
        const from = instantOf(fieldsOf(body).from, clock);
        if (from === null) return bad("from");
        const to = instantOf(fieldsOf(body).to, clock);
        if (to === null || to < from) return bad("to");
        const read = { site, limits, clock, history: "allow_missing" } as const;
        return {
          ai: (await gateway?.ready(site, FEATURE, client)) ?? false,
          before: await answerAt(client, read, from),
          after: await answerAt(client, read, to),
        };
      });
      if ("error" in found) return found;
      const { ai, before, after } = found;
      if (!ai || !gateway) return { state: "ai_off" };
      if (before.state !== "available" || after.state !== "available")
        return { state: "unavailable" };
      const change = compareBacklog(before, after);
      if (change.joined.length < 2) return { state: "answered", causes: [] };
      const sent = await gateway.send(site, FEATURE, {
        ...backlogExplainPayload(change),
      });
      const allowed = await reading((client) =>
        readablePmSite(client, person, site),
      );
      if (!allowed) return NOT_FOUND;
      if (!sent.sent)
        return {
          state:
            sent.reason === "site_off" ||
            sent.reason === "feature_off" ||
            sent.reason === "site_missing"
              ? "ai_off"
              : "unavailable",
        };
      const causes =
        sent.status >= 200 && sent.status < 300
          ? backlogCausesOf(sent.body, change)
          : null;
      return causes ? { state: "answered", causes } : { state: "unavailable" };
    },

    async limits(
      person: string,
      site: string,
    ): Promise<BacklogLimits | { error: "not_found" }> {
      return (await readableLimits(pool, person, site)) ?? NOT_FOUND;
    },

    async saveLimits(
      person: string,
      site: string,
      raw: unknown,
    ): Promise<SavedLimits> {
      return withActor(pool, person, async (tx): Promise<SavedLimits> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        const read = namedLimits(raw);
        if ("error" in read) return read;
        const before = await limitsOf(tx.client, site, true);
        if (!before) return { error: "not_found" };
        await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
          person,
        ]);
        const current = await readablePmSite(tx.client, person, site);
        if (!current) return { error: "not_found" };
        if (!mayDo(current, "editSites")) return { error: "role_refused" };
        await actAs(tx, current, "editSites");
        const after = { ...before, ...read.named };
        const changes: Record<string, number | null> = {};
        for (const measure of BACKLOG_MEASURES)
          if (after[measure] !== before[measure])
            changes[LIMIT_COLUMNS[measure]] = after[measure];
        if (Object.keys(changes).length > 0)
          await updateRecord(tx, "site", site, changes);
        return after;
      });
    },
  };
}
