import { recordText } from "@hum/i18n/session";
import {
  type AskAnswer,
  type AskReply,
  type AskRequest,
  type AskScope,
  askRecordText,
  type BacklogFilters,
  type BacklogOrder,
  type BacklogPlace,
  backlogChoices,
  backlogPriorityText,
  backlogReport,
  openingBacklogView,
  parseAskRequest,
  priorities,
  readAskQuestion,
  SessionViewError,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo } from "./access.ts";
import type { AiGateway } from "./ai.ts";
import {
  answerAt,
  FEATURE,
  instantOf,
  limitsOf,
  readSnapshot,
} from "./backlog.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

export type AskService = ReturnType<typeof createAskService>;

type Refused =
  | { error: "not_found" }
  | { error: "bad_request"; field: "ask"; problem: "not_allowed" };

const NOT_FOUND = { error: "not_found" } as const;
const BAD_REQUEST = {
  error: "bad_request",
  field: "ask",
  problem: "not_allowed",
} as const;

interface JobRow {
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

/**
 * Stands for this person's access to this site and its AI settings. Versions
 * only go up, so access taken away and given back still reads as a change.
 */
async function accessStamp(
  db: PoolClient,
  person: string,
  site: string,
): Promise<string | null> {
  const { rows } = await db.query<{ stamp: string }>(
    `SELECT encode(sha256(convert_to(concat_ws('|', p.id::text, $2::uuid::text, p.version::text,
       (SELECT string_agg(m.id::text || ':' || m.version::text, ',' ORDER BY m.id) FROM site_member m
         WHERE m.site_id = $2::uuid AND m.person_id = p.id::text),
       (SELECT string_agg(a.id::text || ':' || a.version::text, ',' ORDER BY a.id) FROM site_ai_setting a
         WHERE a.site_id = $2::uuid)), 'UTF8')), 'hex') AS stamp
     FROM person p WHERE p.id = $1::uuid`,
    [person, site],
  );
  return rows[0]?.stamp ?? null;
}

async function assetName(
  db: PoolClient,
  site: string,
  id: string,
): Promise<string | null> {
  const { rows } = await db.query<BacklogPlace>(
    `SELECT id, code, name FROM asset
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL`,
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
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL`,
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
     WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL`,
    [id, site],
  );
  return rows[0] ?? null;
}

/** The scope's records by name, or null when one can't be read here now. */
async function namesOf(
  db: PoolClient,
  site: string,
  scope: AskScope,
  job: JobRow | null,
  current: () => Promise<readonly BacklogOrder[] | null>,
): Promise<string[] | null> {
  if (scope.source === "work_order")
    return job && [askRecordText({ code: job.code, name: job.title })];
  if (scope.source === "asset") {
    const name = await assetName(db, site, scope.id);
    return name === null ? null : [name];
  }
  const { filters } = scope;
  const names: (string | null)[] = [];
  if (filters.location !== null)
    names.push(await locationName(db, site, filters.location));
  if (filters.asset !== null)
    names.push(await assetName(db, site, filters.asset));
  const level = priorities.find((each) => String(each) === filters.priority);
  if (level) names.push(backlogPriorityText(level));
  if (filters.assignee !== null) {
    // A person is named only by the jobs shown here, never by id alone.
    const { assignee } = backlogChoices((await current()) ?? [], filters);
    names.push(
      assignee.find(({ id }) => id === filters.assignee)?.name ?? null,
    );
  }
  const found = names.filter((name): name is string => name !== null);
  return found.length === names.length ? found : null;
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
  return filtered(orders, scope.filters);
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
  return {
    /**
     * Checks access, then answers the whole thread from the records as they
     * are now. Reads only: a draft is the person's to save, and nothing is
     * sent to the provider.
     */
    async ask(
      person: string,
      site: string,
      body: unknown,
    ): Promise<AskReply | Refused> {
      const clock = now();
      return readSnapshot<AskReply | Refused>(pool, async (client) => {
        const held = await readablePmSite(client, person, site);
        const limits = held && (await limitsOf(client, site));
        if (!held || !limits) return NOT_FOUND;
        const request = requestOf(body);
        if (!request) return BAD_REQUEST;
        const { scope, questions } = request;
        const asked = "filters" in scope ? scope.from : null;
        const from = asked === null ? null : instantOf(asked, clock);
        if (asked !== null && from === null) return BAD_REQUEST;

        if (!(await gateway?.ready(site, FEATURE, client)))
          return { state: "ai_off" };
        const access = await accessStamp(client, person, site);
        if (access === null) return NOT_FOUND;
        if (request.access !== null && request.access !== access)
          return { state: "changed" };

        const read = { site, limits, clock, history: "required" } as const;
        const ordersAt = async (at: Date | null) => {
          const answer = await answerAt(client, read, at);
          return answer.state === "available" ? answer.orders : null;
        };
        let reading: Promise<BacklogOrder[] | null> | undefined;
        const current = () => {
          reading ??= ordersAt(null);
          return reading;
        };
        const job =
          scope.source === "work_order"
            ? await jobAt(client, site, scope.id)
            : null;
        const names = await namesOf(client, site, scope, job, current);
        if (!names) return NOT_FOUND;

        const wanted = questions.map((question) =>
          readAskQuestion(question, scope),
        );
        const wantsJobs = wanted.some((each) => each?.kind === "jobs");
        const orders = wantsJobs ? await current() : null;
        const earlier = wantsJobs && from ? await ordersAt(from) : null;

        const answers = wanted.map((each): AskAnswer => {
          if (!each) return { kind: "unsupported" };
          if (each.kind === "draft") {
            if (!job) return { kind: "unsupported" };
            if (!mayDo(held, "planWorkOrders")) return { kind: "not_allowed" };
            const { id, code, title, asset_id, location_id } = job;
            return {
              kind: "draft",
              draft: {
                source: { id, code, title },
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
            before: from && {
              as_of: from.toISOString(),
              count: earlier && matching(earlier).length,
            },
          };
        });
        return {
          state: "ready",
          access,
          names,
          as_of: new Date(clock).toISOString(),
          answers,
        };
      });
    },
  };
}
