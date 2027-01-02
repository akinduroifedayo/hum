import { recordText } from "@hum/i18n/session";
import {
  type AskAnswer,
  type AskDates,
  type AskEvidence,
  type AskQuestion,
  type AskReply,
  type AskRequest,
  type AskScope,
  type AskSelection,
  askDrilldownText,
  askHasFilters,
  askRecordText,
  type BacklogFilterField,
  type BacklogFilters,
  type BacklogOrder,
  type BacklogPlace,
  backlogChoices,
  backlogPriorityText,
  backlogReport,
  creditedWords,
  openingBacklogView,
  type Priority,
  parseAskRequest,
  priorities,
  readAskQuestion,
  SessionViewError,
  type TitleBy,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import type { AiGateway } from "./ai.ts";
import {
  answerAt,
  FEATURE,
  instantOf,
  limitsOf,
  readSnapshot,
} from "./backlog.ts";
import { ownList } from "./first-week.ts";
import { CRITICAL } from "./first-week-suggestion.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

export type AskService = ReturnType<typeof createAskService>;

type Refused =
  | { error: "not_found" }
  | { error: "bad_request"; field: "ask"; problem: "not_allowed" }
  | { error: "records_changed" };

interface Listed {
  filters: BacklogFilters;
  levels: Priority[] | null;
}

interface Unchecked {
  reply: Extract<AskReply, { state: "ready" }>;
  shown: string[];
  listed: Listed | null;
  sources: string;
  checkPms: boolean;
}

const MAX_ATTEMPTS = 3;
const NOT_FOUND = { error: "not_found" } as const;
const BAD_REQUEST = {
  error: "bad_request",
  field: "ask",
  problem: "not_allowed",
} as const;

interface JobRow extends TitleBy {
  id: string;
  code: string;
  title: string;
  asset_id: string | null;
  location_id: string;
}

function requestOf(body: unknown): AskRequest | null {
  try {
    return parseAskRequest(body);
  } catch (error) {
    if (error instanceof SessionViewError) return null;
    throw error;
  }
}

function additionalMembershipBy(
  scope: AskScope,
  job: JobRow | null,
  wanted: readonly (AskQuestion | null)[],
): Listed | null {
  // What the filters leave out is counted too, so every job can change it.
  if (wanted.some((each) => each?.kind === "selection"))
    return { filters: openingBacklogView.filters, levels: null };
  const levels = wanted.flatMap((each) =>
    each?.kind === "jobs" &&
    (scope.source !== "work_order" || each.subject === "asset")
      ? [each.levels]
      : [],
  );
  if (levels.length === 0) return null;
  const all = levels.includes(null)
    ? null
    : [...new Set(levels.flatMap((each) => each ?? []))];
  if ("filters" in scope) return { filters: scope.filters, levels: all };
  const asset = scope.source === "asset" ? scope.id : (job?.asset_id ?? null);
  return asset === null
    ? null
    : { filters: { ...openingBacklogView.filters, asset }, levels: all };
}

/**
 * `access` stands for this person's access to this site and its AI settings,
 * and `sources` for the `shown` records, the Backlog jobs `listed` matches at
 * that moment, the site's crews and, for PM questions, the site's PMs and
 * assets (even a newly covered asset can leave the answer). Versions only go up, so access taken away
 * and given back still reads as a change. One statement reads it all at one
 * moment. Null once the site is gone.
 */
async function stampOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
  shown: readonly string[],
  listed: Listed | null,
  checkPms = false,
): Promise<{ access: string; sources: string } | null> {
  const filters = listed?.filters ?? openingBacklogView.filters;
  const { rows } = await db.query<{ access: string; sources: string }>(
    `WITH RECURSIVE place AS (
       SELECT id FROM location WHERE site_id = $2::uuid AND id = $6::uuid
       UNION
       SELECT l.id FROM location l JOIN place ON l.parent_id = place.id
       WHERE l.site_id = $2::uuid)
     SELECT encode(sha256(convert_to(concat_ws('|', p.id::text, $2::uuid::text, p.version::text,
       (SELECT string_agg(m.id::text || ':' || m.version::text, ',' ORDER BY m.id) FROM site_member m
         WHERE m.site_id = $2::uuid AND m.person_id = p.id::text),
       (SELECT string_agg(a.id::text || ':' || a.version::text, ',' ORDER BY a.id) FROM site_ai_setting a
         WHERE a.site_id = $2::uuid)), 'UTF8')), 'hex') AS access,
       (SELECT coalesce(string_agg(r.id::text || ':' || r.version::text, ',' ORDER BY r.id), '') FROM (
         SELECT id, version FROM work_order WHERE site_id = $2::uuid AND id = ANY($3::uuid[]) AND undone_at IS NULL
         UNION ALL
         SELECT id, version FROM asset WHERE site_id = $2::uuid AND id = ANY($3::uuid[]) AND deleted_at IS NULL AND undone_at IS NULL
         UNION ALL
         SELECT id, version FROM location WHERE site_id = $2::uuid AND id = ANY($3::uuid[]) AND deleted_at IS NULL AND undone_at IS NULL
         UNION ALL
         SELECT id, version FROM pm WHERE $10 AND site_id = $2 AND deleted_at IS NULL
         UNION ALL
         SELECT id, version FROM asset WHERE $10 AND site_id = $2 AND deleted_at IS NULL
         UNION ALL
         SELECT id, version FROM site_crew WHERE site_id = $2::uuid
         UNION ALL
         SELECT id, version FROM person WHERE id = ANY($3::uuid[])
         UNION ALL
         SELECT w.id, w.version FROM work_order w LEFT JOIN asset a ON a.id = w.asset_id
         WHERE $4::boolean AND w.site_id = $2::uuid AND w.undone_at IS NULL
           AND (w.status IN ('approved', 'planned') OR (w.status = 'scheduled'
             AND (w.scheduled_day IS NULL OR w.scheduled_shift_id IS NULL)))
           AND ($5::uuid IS NULL OR w.asset_id = $5::uuid)
           AND ($6::uuid IS NULL OR coalesce(a.location_id, w.location_id) IN (SELECT id FROM place))
           AND ($7::uuid IS NULL OR w.lead_id = $7::uuid OR w.assignee_ids ? $7::uuid::text
             OR EXISTS (SELECT 1 FROM site_crew c
               WHERE c.id = w.crew_id AND c.site_id = $2::uuid AND c.member_ids ? $7::uuid::text))
           AND ($8::text IS NULL OR w.priority::text = $8::text)
           AND ($9::int[] IS NULL OR w.priority = ANY($9::int[]))) r) AS sources
     FROM person p JOIN site s ON s.id = $2::uuid AND s.deleted_at IS NULL
     WHERE p.id = $1::uuid`,
    [
      person,
      site,
      shown,
      listed !== null,
      filters.asset,
      filters.location,
      filters.assignee,
      filters.priority,
      listed?.levels ?? null,
      checkPms,
    ],
  );
  return rows[0] ?? null;
}

/** Coverage includes switched-off PMs. A route covers each of its stops,
 * but appears only once among the PMs on critical assets. */
async function pmEvidence(client: PoolClient, site: string) {
  const { rows } = await client.query<
    AskEvidence & { kind: "pms_off" | "no_pm" }
  >(
    `WITH live AS (
       SELECT p.id, p.code, p.title, p.switched_off, p.asset_id, p.checkpoints
       FROM pm p LEFT JOIN asset own ON own.id = p.asset_id
       WHERE p.site_id = $1 AND p.deleted_at IS NULL
         AND NOT coalesce((p.schedule ->> 'ended')::boolean, false)
         AND own.state IS DISTINCT FROM 'retired' AND own.undone_at IS NULL AND own.deleted_at IS NULL
     ), covered AS (
       SELECT id, asset_id FROM live
       UNION ALL
       SELECT id, (stop ->> 'asset_id')::uuid FROM live, jsonb_array_elements(checkpoints) stop
     ), critical AS (
       SELECT a.id, a.code, a.name FROM asset a WHERE a.site_id = $1
         AND a.deleted_at IS NULL AND a.undone_at IS NULL AND a.state <> 'retired' AND ${CRITICAL}
     )
     SELECT 'pms_off' AS kind, p.id, p.code, p.title AS name,
       EXISTS (SELECT FROM covered c JOIN critical a ON a.id = c.asset_id WHERE c.id = p.id) AS critical
       FROM live p WHERE p.switched_off
     UNION ALL
     SELECT 'no_pm', a.id, a.code, a.name, true FROM critical a
       WHERE NOT EXISTS (SELECT FROM covered c WHERE c.asset_id = a.id)
     ORDER BY critical DESC, code, id`,
    [site],
  );
  const found: Record<"pms_off" | "no_pm", AskEvidence[]> = {
    pms_off: [],
    no_pm: [],
  };
  for (const { kind, ...record } of rows) found[kind].push(record);
  return found;
}

function shownBy(
  scope: AskScope,
  job: JobRow | null,
  orders: readonly BacklogOrder[],
): string[] {
  const scoped =
    "filters" in scope
      ? [scope.filters.asset, scope.filters.location, scope.filters.assignee]
      : [scope.id, job?.asset_id ?? null];
  return [
    ...new Set([
      ...scoped.filter((id): id is string => id !== null),
      ...orders.flatMap(({ id, asset, locations, assigned }) => [
        id,
        ...(asset ? [asset.id] : []),
        ...locations.map((place) => place.id),
        ...assigned.map((each) => each.id),
      ]),
    ]),
  ];
}

async function assetName(
  db: PoolClient,
  site: string,
  id: string,
): Promise<string | null> {
  const { rows } = await db.query<BacklogPlace>(
    `SELECT id, code, name FROM asset
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND undone_at IS NULL`,
    [id, site],
  );
  return rows[0] ? askRecordText(rows[0]) : null;
}

async function locationName(
  db: PoolClient,
  site: string,
  id: string,
): Promise<string | null> {
  const { rows } = await db.query<{
    name: string;
    name_message_key: string | null;
  }>(
    `SELECT name, name_message_key FROM location
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND undone_at IS NULL`,
    [id, site],
  );
  return rows[0] ? recordText(rows[0].name_message_key, rows[0].name) : null;
}

async function jobAt(
  db: PoolClient,
  site: string,
  id: string,
): Promise<JobRow | null> {
  const { rows } = await db.query<JobRow>(
    `SELECT id, code, title, asset_id, location_id FROM work_order
     WHERE id = $1 AND site_id = $2 AND undone_at IS NULL`,
    [id, site],
  );
  return (await withTitleBy(db, rows, (row) => row.id))[0] ?? null;
}

async function namesOf(
  db: PoolClient,
  site: string,
  scope: Extract<AskScope, { id: string }>,
  job: JobRow | null,
): Promise<string[] | null> {
  if (scope.source === "work_order")
    return (
      job && [
        askRecordText({
          code: job.code,
          name: creditedWords(job.title, job.title_by),
        }),
      ]
    );
  const name = await assetName(db, site, scope.id);
  return name === null ? null : [name];
}

/** The filters on by name, or null when one names nothing readable here. */
async function filterNames(
  db: PoolClient,
  site: string,
  filters: BacklogFilters,
  scoped: () => Promise<readonly BacklogOrder[] | null>,
): Promise<AskSelection["filters"] | null> {
  const named: { field: BacklogFilterField; name: string | null }[] = [];
  if (filters.location !== null)
    named.push({
      field: "location",
      name: await locationName(db, site, filters.location),
    });
  if (filters.asset !== null)
    named.push({
      field: "asset",
      name: await assetName(db, site, filters.asset),
    });
  const level = priorities.find((each) => String(each) === filters.priority);
  if (level)
    named.push({ field: "priority", name: backlogPriorityText(level) });
  if (filters.assignee !== null) {
    // A person is named only by the jobs shown here, never by id alone.
    const { assignee } = backlogChoices((await scoped()) ?? [], filters);
    named.push({
      field: "assignee",
      name: assignee.find(({ id }) => id === filters.assignee)?.name ?? null,
    });
  }
  const found = named.flatMap(({ field, name }) =>
    name === null ? [] : [{ field, name }],
  );
  return found.length === named.length ? found : null;
}

const filtered = (orders: readonly BacklogOrder[], filters: BacklogFilters) =>
  backlogReport(orders, { ...openingBacklogView, filters }).orders;

const onAsset = (orders: readonly BacklogOrder[], asset: string) =>
  filtered(orders, { ...openingBacklogView.filters, asset });

function inScope(
  orders: readonly BacklogOrder[],
  scope: AskScope,
): readonly BacklogOrder[] {
  if (scope.source === "asset") return onAsset(orders, scope.id);
  if (scope.source === "work_order")
    return orders.filter((order) => order.id === scope.id);
  if (scope.source !== "backlog" || scope.listed === undefined)
    return filtered(orders, scope.filters);
  const { listed } = scope;
  const report = backlogReport(orders, {
    ...openingBacklogView,
    filters: scope.filters,
    listed,
  });
  // A conversation holds the chosen bar even if it becomes empty.
  return listed === "missing"
    ? report.evidence.orders
    : (report.groups.find(({ priority }) => priority === listed)?.orders ?? []);
}

export function createAskService({
  pool,
  gateway,
  now = Date.now,
}: {
  pool: Pool;
  /** Without it, Ask Hum is off. */
  gateway?: AiGateway;
  now?: () => number;
}) {
  function answer(
    person: string,
    site: string,
    body: unknown,
  ): Promise<Exclude<AskReply, { state: "ready" }> | Refused | Unchecked> {
    const clock = now();
    return readSnapshot(pool, async (client) => {
      const held = await readablePmSite(client, person, site);
      const limits = held && (await limitsOf(client, site));
      if (!held || !limits) return NOT_FOUND;
      const request = requestOf(body);
      if (!request) return BAD_REQUEST;
      const { scope, questions } = request;
      if (scope.source === "first_week") {
        if (
          scope.from !== null ||
          scope.to !== undefined ||
          Object.values(scope.filters).some((value) => value !== null)
        )
          return BAD_REQUEST;
        if ((await ownList(client, person))?.list.site_id !== site)
          return NOT_FOUND;
      }
      const asked: AskDates = "filters" in scope ? scope : { from: null };
      const from = asked.from === null ? null : instantOf(asked.from, clock);
      const to = asked.to === undefined ? null : instantOf(asked.to, clock);
      if (
        (asked.from !== null && from === null) ||
        (asked.to !== undefined && to === null) ||
        (from && to && to < from)
      )
        return BAD_REQUEST;

      if (!(await gateway?.ready(site, FEATURE, client)))
        return { state: "ai_off" as const };
      const access = (await stampOf(client, person, site, [], null))?.access;
      if (access === undefined) return NOT_FOUND;
      if (request.access !== null && request.access !== access)
        return { state: "changed" as const };

      const read = { site, limits, clock, history: "required" } as const;
      const ordersAt = async (at: Date | null) => {
        const backlog = await answerAt(client, read, at);
        return backlog.state === "available" ? backlog.orders : null;
      };
      let reading: Promise<BacklogOrder[] | null> | undefined;
      const scoped = () => {
        reading ??= ordersAt(to);
        return reading;
      };
      const job =
        scope.source === "work_order"
          ? await jobAt(client, site, scope.id)
          : null;
      const selected =
        "filters" in scope
          ? await filterNames(client, site, scope.filters, scoped)
          : null;
      const names =
        "filters" in scope
          ? (selected?.map(({ name }) => name) ?? null)
          : await namesOf(client, site, scope, job);
      if (!names) return NOT_FOUND;
      const drilldown = scope.source === "backlog" ? scope.listed : undefined;
      if (drilldown !== undefined) names.push(askDrilldownText(drilldown));

      const wanted = questions.map((question) =>
        readAskQuestion(question, scope),
      );
      const checkPms = wanted.some(
        (each) => each?.kind === "pms_off" || each?.kind === "no_pm",
      );
      const evidence = checkPms ? await pmEvidence(client, site) : null;
      const wantsJobs = wanted.some(
        (each) => each?.kind === "jobs" || each?.kind === "selection",
      );
      const orders = wantsJobs ? await scoped() : null;
      const earlier = wantsJobs && from ? await ordersAt(from) : null;

      const beforeOf = (
        matching: (all: readonly BacklogOrder[]) => readonly BacklogOrder[],
      ) =>
        from && {
          as_of: from.toISOString(),
          count: earlier && matching(earlier).length,
        };

      const answers = wanted.map((each): AskAnswer => {
        if (!each) return { kind: "unsupported" };
        if (each.kind === "selection") {
          // The app takes the filters off; one that can't still sends them.
          if (!selected || (each.clear && askHasFilters(scope)))
            return { kind: "unsupported" };
          if (!orders) return { kind: "unavailable" };
          const matching = (all: readonly BacklogOrder[]) =>
            inScope(all, scope);
          return {
            kind: "jobs",
            levels: null,
            orders: [...matching(orders)],
            before: beforeOf(matching),
            selection: {
              filters: selected,
              ...(drilldown === undefined ? {} : { listed: drilldown }),
              total: orders.length,
              dated: to !== null,
              cleared: each.clear,
            },
          };
        }
        if (each.kind !== "jobs" && each.kind !== "draft")
          return { kind: each.kind, records: evidence?.[each.kind] ?? [] };
        if (each.kind === "draft") {
          if (!job) return { kind: "unsupported" };
          if (!mayDo(held, "planWorkOrders")) return { kind: "not_allowed" };
          const { id, code, title, title_by, asset_id, location_id } = job;
          return {
            kind: "draft",
            draft: {
              source: { id, code, title, ...(title_by && { title_by }) },
              title: each.title,
              asset_id,
              location_id: asset_id === null ? location_id : null,
            },
          };
        }
        const { subject, levels } = each;
        const asset = subject === "asset" ? (job?.asset_id ?? null) : null;
        if (subject === "asset" && asset === null)
          return { kind: "unsupported" };
        if (!orders) return { kind: "unavailable" };
        const matching = (all: readonly BacklogOrder[]) =>
          (asset === null ? inScope(all, scope) : onAsset(all, asset)).filter(
            ({ priority }) => levels === null || levels.includes(priority),
          );
        return {
          kind: "jobs",
          levels,
          orders: matching(orders),
          before: beforeOf(matching),
        };
      });

      const assignee = "filters" in scope ? scope.filters.assignee : null;
      const naming =
        assignee === null
          ? []
          : filtered((await scoped()) ?? [], {
              ...openingBacklogView.filters,
              assignee,
            });
      const shown = shownBy(scope, job, [
        ...naming,
        ...answers.flatMap((each) => (each.kind === "jobs" ? each.orders : [])),
      ]);
      const listed = additionalMembershipBy(scope, job, wanted);
      const stamp = await stampOf(
        client,
        person,
        site,
        shown,
        listed,
        checkPms,
      );
      if (!stamp) return NOT_FOUND;
      return {
        reply: {
          state: "ready" as const,
          access,
          names,
          as_of: (to ?? new Date(clock)).toISOString(),
          answers,
        },
        shown,
        listed,
        sources: stamp.sources,
        checkPms,
      };
    });
  }

  return {
    /**
     * Checks access as it is now, then answers the whole thread from the
     * records as of the scope's `to`, or now without one. Reads only: a draft
     * is the person's to save, and nothing is sent to the provider.
     *
     * The snapshot can't see a change made while it is read, so the stamp is
     * read again outside it. Any difference starts over under the new rights,
     * settings and records, and a reply that never settles is not delivered.
     */
    async ask(
      person: string,
      site: string,
      body: unknown,
    ): Promise<AskReply | Refused> {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const found = await answer(person, site, body);
        if (!("reply" in found)) return found;
        const { reply, shown, listed, sources } = found;
        const fresh = await stampOf(
          pool,
          person,
          site,
          shown,
          listed,
          found.checkPms,
        );
        if (fresh?.access === reply.access && fresh.sources === sources)
          return reply;
      }
      return { error: "records_changed" };
    },
  };
}
