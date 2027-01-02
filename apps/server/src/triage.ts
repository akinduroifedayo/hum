import {
  type ActorTx,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  isTriageRefusal,
  isWorkOrderRefusal,
  type SiteRequest,
  siteRequestOf,
  type TriageDecision,
  type TriageError,
  triageProblem,
  type WordsBy,
  type WorkOrderStatus,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { aiSwitchedOffSql, holdAiSettings } from "./ai.ts";
import { emitEvent } from "./events.ts";
import { insertWorkOrder } from "./work-orders.ts";

/**
 * Triage (#168, WO rules 3 and 6): the one authority for a Planner's
 * decision on a request, from the web (`POST /api/requests/:id/decision`)
 * and from a phone's outbox (a `request` sync command). The request row is
 * locked first, so the first decision to reach Hum stands; a later one is
 * refused `request_decided` and answers who decided. The database checks
 * the same rules and stamps who and when (`0029_request_triage.sql`).
 */

export type TriageCommandError = TriageError | { error: "wrong_site" };

/** What a decision answers: the request now, and the work order it went to. */
export interface TriageResult {
  request: SiteRequest;
  work_order: {
    id: string;
    code: string | null;
    title: string;
    title_by?: WordsBy;
    status: WorkOrderStatus;
    priority: number;
  } | null;
}

/** The request as decided by someone else first, for `147-11`'s note. */
export type TriageRefused = TriageCommandError & { current?: TriageResult };

type Db = Pick<pg.PoolClient, "query">;

const REQUEST_COLUMNS = `r.id::text, r.site_id::text, r.asset_id::text,
  r.location_id::text, r.description, r.state, r.work_order_id::text,
  r.reject_reason, r.decided_at, r.decided_by, r.decided_by_name,
  r.created_at, r.created_by, r.version, r.field_versions`;

interface Row {
  id: string;
  site_id: string;
  asset_id: string | null;
  location_id: string;
  description: string;
  state: string;
  work_order_id: string | null;
  reject_reason: string | null;
  decided_by: string | null;
  version: number;
  field_versions: Record<string, number>;
}

/** The request and its work order as a decision answers them. */
export async function triageResult(db: Db, id: string): Promise<TriageResult> {
  const found = await db.query(
    `SELECT ${REQUEST_COLUMNS},
       coalesce((SELECT json_agg(json_build_object('id', m.id, 'verified_at', m.verified_at)
                                 ORDER BY m.created_at, m.id)
                 FROM media m WHERE m.request_id = r.id
                   AND m.deleted_at IS NULL AND m.purged_at IS NULL), '[]') AS photos
     FROM request r WHERE r.id = $1`,
    [id],
  );
  const request = siteRequestOf(found.rows[0]);
  if (!request) throw new Error("request row does not read as a request");
  const order = request.work_order_id
    ? (
        await db.query<{
          id: string;
          code: string | null;
          title: string;
          status: WorkOrderStatus;
          priority: number;
        }>(
          "SELECT id::text, code, title, status, priority FROM work_order WHERE id = $1",
          [request.work_order_id],
        )
      ).rows[0]
    : undefined;
  const [titled] = order ? await withTitleBy(db, [order], ({ id }) => id) : [];
  return { request, work_order: titled ?? null };
}

/** The same decision made again by the same person: answered, not refused. */
function sameDecision(
  row: Row,
  personId: string,
  decision: TriageDecision,
): boolean {
  if (row.decided_by !== personId) return false;
  switch (decision.kind) {
    case "approve":
      return (
        row.state === "approved" && row.work_order_id === decision.work_order_id
      );
    case "merge":
      return (
        row.state === "merged" && row.work_order_id === decision.work_order_id
      );
    case "reject":
      return (
        row.state === "rejected" && row.reject_reason === decision.reason.trim()
      );
  }
}

/**
 * What became of the suggestion the person decided on, for the request's row.
 * One an Admin has withdrawn since leaves no trace there, and what it alone
 * filled in is refused: a person has to choose that. An older app doesn't say
 * who chose a value equal to the suggestion, so Hum takes it as filled in.
 */
async function suggestionDecision(
  db: Db,
  row: Row,
  decision: TriageDecision,
): Promise<Record<string, unknown> | TriageCommandError> {
  if (!decision.suggestion_id) return {};
  const found = await db.query<{
    id: string;
    urgency: string | null;
    duplicate_work_order_id: string | null;
  }>(
    `SELECT id, urgency, duplicate_work_order_id FROM request_suggestion
     WHERE id = $1 AND request_id = $2 AND site_id = $3 AND request_version <= $4`,
    [decision.suggestion_id, row.id, row.site_id, row.version],
  );
  const suggestion = found.rows[0];
  if (!suggestion) return {};
  const { rows } = await db.query<{ off: boolean }>(
    `SELECT ${aiSwitchedOffSql("$1", "triage_suggestions")} AS off`,
    [row.site_id],
  );
  if (rows[0]?.off) {
    if (decision.kind === "merge" && decision.related_request_id)
      return { error: "related_request_unavailable" };
    const field =
      decision.own_choice || decision.kind === "reject"
        ? null
        : decision.kind === "approve"
          ? decision.urgency === suggestion.urgency && "urgency"
          : decision.work_order_id === suggestion.duplicate_work_order_id &&
            "work_order_id";
    return field ? { error: "invalid", field, problem: "required" } : {};
  }
  return {
    decided_suggestion_id: suggestion.id,
    suggestion_urgency_decision:
      suggestion.urgency &&
      (decision.kind === "approve"
        ? decision.urgency === suggestion.urgency
          ? "accepted"
          : "edited"
        : "rejected"),
    suggestion_duplicate_decision:
      suggestion.duplicate_work_order_id &&
      (decision.kind === "merge"
        ? decision.work_order_id === suggestion.duplicate_work_order_id
          ? "accepted"
          : "edited"
        : "rejected"),
  };
}

/** Keeps the request's site from switching its AI until this ends. */
async function holdTriageAi(tx: ActorTx, requestId: string): Promise<void> {
  const { rows } = await tx.client.query<{ site_id: string }>(
    "SELECT site_id FROM request WHERE id = $1",
    [requestId],
  );
  if (rows[0]) await holdAiSettings(tx.client, rows[0].site_id);
}

/**
 * Applies one decision as `personId`. On approve, Hum makes the work order
 * (starting Approved, WO rule 24) with the priority it works out from the
 * site's table, the asset's criticality now and the urgency picked
 * (`givenPriority`, as for any new work order), and its target from when
 * the decision was made (earlier on a phone with no signal).
 */
export async function applyTriageDecision(
  tx: ActorTx,
  personId: string,
  requestId: string,
  decision: TriageDecision,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<
  | { row: Pick<Row, "version" | "field_versions">; repeated: boolean }
  | TriageCommandError
> {
  const related =
    decision.kind === "merge" ? decision.related_request_id : undefined;
  // The AI settings come before any record, as for everyone who holds both.
  if (decision.suggestion_id) await holdTriageAi(tx, requestId);
  if (related) {
    // Lock the same pair in the same order, even if two devices name it
    // in opposite order. Both decisions commit in one transaction.
    await tx.client.query(
      `SELECT r.id FROM request r JOIN site s ON s.id = r.site_id
       WHERE r.id = ANY($2::uuid[]) AND ${siteVisibleTo("$1")}
       ORDER BY r.id FOR NO KEY UPDATE OF r`,
      [personId, [requestId, related]],
    );
  }
  const found = await tx.client.query<Row>(
    `SELECT ${REQUEST_COLUMNS} FROM request r JOIN site s ON s.id = r.site_id
     WHERE r.id = $2::uuid AND r.deleted_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF r`,
    [personId, requestId],
  );
  const row = found.rows[0];
  if (!row) return { error: "not_found" };
  if (siteId !== undefined && siteId !== row.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, row.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, "triageRequests")) return { error: "role_refused" };
  const problem = triageProblem(decision);
  if (problem) return { error: "invalid", ...problem };
  if (row.state !== "sent") {
    if (!sameDecision(row, personId, decision))
      return { error: "request_decided" };
    if (related && decision.kind === "merge") {
      const replay = await tx.client.query(
        `SELECT 1 FROM request WHERE site_id = $1 AND id = $2
         AND state = 'merged' AND work_order_id = $3 AND decided_by = $4`,
        [row.site_id, related, decision.work_order_id, personId],
      );
      if (!replay.rowCount) return { error: "request_decided" };
    }
    return { row, repeated: true };
  }

  if (related) {
    const matched = await tx.client.query(
      `SELECT 1 FROM request_suggestion p JOIN request r ON r.id = p.related_request_id AND r.site_id = p.site_id
       WHERE p.id = $1 AND p.site_id = $2 AND p.request_id = $3 AND r.id = $4
         AND r.state = 'sent' AND r.deleted_at IS NULL`,
      [decision.suggestion_id, row.site_id, requestId, related],
    );
    if (!matched.rowCount) return { error: "related_request_unavailable" };
  }

  const suggested = await suggestionDecision(tx.client, row, decision);
  if ("error" in suggested) return suggested as TriageCommandError;

  await actAs(tx, held, "triageRequests", { siteId: row.site_id, madeAt });
  let changes: Record<string, unknown>;
  switch (decision.kind) {
    case "approve": {
      const taken = await tx.client.query(
        "SELECT 1 FROM work_order WHERE id = $1",
        [decision.work_order_id],
      );
      if ((taken.rowCount ?? 0) > 0) return { error: "id_taken" };
      // Through the same path as any new work order (`insertWorkOrder`).
      await insertWorkOrder(
        tx,
        personId,
        row.site_id,
        {
          id: decision.work_order_id,
          asset_id: row.asset_id,
          location_id: row.location_id,
          title: decision.title,
          work_type: decision.work_type,
          sub_type_id: null,
          // The request's own words stay on the work order (`147-04`).
          description: row.description,
          estimated_hours: null,
          urgency: decision.urgency,
        },
        madeAt,
      );
      changes = { state: "approved", work_order_id: decision.work_order_id };
      break;
    }
    case "merge":
      changes = { state: "merged", work_order_id: decision.work_order_id };
      break;
    case "reject":
      changes = { state: "rejected", reject_reason: decision.reason.trim() };
      break;
  }
  const updated = await updateRecord<RecordFields>(tx, "request", requestId, {
    ...changes,
    ...suggested,
  });
  if (decision.kind === "merge" && related)
    await updateRecord(tx, "request", related, {
      state: "merged",
      work_order_id: decision.work_order_id,
    });
  // For the requester's status page (rule 1); it makes no inbox row.
  for (const decided of related ? [requestId, related] : [requestId])
    await emitEvent(tx, {
      kind: "request_decided",
      siteId: row.site_id,
      recordId: decided,
      payload: { state: String(changes.state) },
    });
  return { row: updated, repeated: false };
}

/** A named refusal from a trigger, as the API answers it. */
export function triageRefusal(err: unknown): TriageError | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  const name = err.message;
  if (isTriageRefusal(name)) return { error: name };
  if (isWorkOrderRefusal(name)) return { error: name };
  return null;
}

export interface TriageService {
  decide(
    personId: string,
    requestId: string,
    decision: TriageDecision,
  ): Promise<TriageResult | TriageRefused>;
}

export function createTriageService({ pool }: { pool: Pool }): TriageService {
  return {
    async decide(personId, requestId, decision) {
      let result: Awaited<ReturnType<typeof applyTriageDecision>>;
      try {
        result = await withActor(pool, personId, async (tx) => {
          const applied = await applyTriageDecision(
            tx,
            personId,
            requestId,
            decision,
          );
          // A refusal changes nothing; roll back anything it started.
          if ("error" in applied) throw new Refused(applied);
          return applied;
        });
      } catch (err) {
        if (err instanceof Refused) result = err.refusal;
        else {
          const refused = triageRefusal(err);
          if (!refused) throw err;
          result = refused;
        }
      }
      if ("error" in result) {
        if (result.error === "wrong_site") return { error: "not_found" };
        if (result.error === "request_decided")
          return { ...result, current: await triageResult(pool, requestId) };
        return result;
      }
      return triageResult(pool, requestId);
    },
  };
}

class Refused extends Error {
  readonly refusal: TriageCommandError;
  constructor(refusal: TriageCommandError) {
    super(refusal.error);
    this.refusal = refusal;
  }
}
