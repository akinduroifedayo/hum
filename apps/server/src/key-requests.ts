import { createHash } from "node:crypto";
import type { ActorTx } from "@hum/db";
import type { Action, GrantAction } from "@hum/session";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { AgentCaller } from "./agents.ts";
import { type KeyErrorCode, keyError } from "./key-errors.ts";
import { ROUTE_RULES, type RouteRule } from "./permissions.ts";

/**
 * Safe repeats for a key's writes (#1456, API rule 5). Each write carries the
 * caller's own ID; its answer is saved in the transaction that makes the
 * change, so the same request sent again, even at the same moment on another
 * connection, gets that answer and changes nothing. IDs belong to the agent,
 * not the key, so a new key can finish an old key's retry.
 */

export const REQUEST_ID_HEADER = "X-Hum-Request-Id";
export const REQUEST_ID = /^[\x21-\x7e]{1,128}$/;

/** One write a key asked for. `saved` once its answer is in the change's transaction. */
export interface KeyRequest {
  agentId: string;
  id: string;
  hash: Buffer;
  saved?: true;
}

export interface SavedAnswer {
  status: number;
  headers: Record<string, string>;
  body: string | Uint8Array;
  /** What the agent must still hold for this answer to be given again. */
  actions?: readonly Action[];
  grants?: readonly GrantAction[];
}

export const savedJson = (
  status: number,
  body: object,
  needs: Pick<SavedAnswer, "actions" | "grants"> = {},
): SavedAnswer => ({
  status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  ...needs,
});

/** Thrown to roll back a write whose request already has its answer. */
class AlreadyAnswered extends HTTPException {
  constructor() {
    super(409);
  }
}

interface Row {
  content_hash: Buffer;
  status: number | null;
  headers: Record<string, string>;
  body: Buffer | null;
  actions: Action[];
  grants: GrantAction[];
}

async function find(db: Pool | PoolClient, request: KeyRequest) {
  const found = await db.query<Row>(
    `SELECT content_hash, status, headers, body, actions, grants
     FROM api_request WHERE agent_id = $1 AND request_id = $2`,
    [request.agentId, request.id],
  );
  return found.rows[0] ?? null;
}

/** Saves the answer, or with none only what was asked. False when the request already has one. */
async function save(
  db: Pool | PoolClient,
  request: KeyRequest,
  answer: SavedAnswer | null,
): Promise<boolean> {
  const saved = await db.query(
    `INSERT INTO api_request
       (agent_id, request_id, content_hash, status, headers, body, actions, grants)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (agent_id, request_id) DO UPDATE
       SET status = EXCLUDED.status, headers = EXCLUDED.headers, body = EXCLUDED.body,
           actions = EXCLUDED.actions, grants = EXCLUDED.grants, created_at = now()
       WHERE api_request.status IS NULL
         AND api_request.content_hash = EXCLUDED.content_hash`,
    [
      request.agentId,
      request.id,
      request.hash,
      answer?.status ?? null,
      JSON.stringify(answer?.headers ?? {}),
      answer && Buffer.from(answer.body),
      answer?.actions ?? [],
      answer?.grants ?? [],
    ],
  );
  return saved.rowCount === 1;
}

/**
 * Makes one key's change at most once: takes the request's lock, stops if it
 * already has an answer, and saves this one with the change. `answerOf` is
 * null for a refusal, which changed nothing. A person's write just runs.
 */
export async function answerOnce<T>(
  tx: ActorTx,
  request: KeyRequest | undefined,
  run: () => Promise<T>,
  answerOf: (result: T) => SavedAnswer | null,
): Promise<T> {
  if (!request) return run();
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 1456))",
    [`${request.agentId}:${request.id}`],
  );
  const earlier = await find(tx.client, request);
  if (
    earlier &&
    (earlier.status !== null || !earlier.content_hash.equals(request.hash))
  )
    throw new AlreadyAnswered();
  const result = await run();
  const answer = answerOf(result);
  if (answer) {
    if (!(await save(tx.client, request, answer))) throw new AlreadyAnswered();
    request.saved = true;
  }
  return result;
}

/** Removes requests over 24 hours old and list orders unread for an hour (0161). */
export async function pruneKeyCalls(pool: Pool): Promise<void> {
  await pool.query("SELECT hum_prune_api_calls()");
}

/** The JSON with every object's keys sorted, so key order and spacing don't make a new request. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, held]) => [key, canonical(held)]),
  );
}

function hashOf(method: string, path: string, body: string): Buffer {
  let content = body;
  try {
    content = JSON.stringify(canonical(JSON.parse(body)));
  } catch {
    // Not JSON: the route refuses it as it was sent.
  }
  return createHash("sha256")
    .update(`${method} ${path.toLowerCase()}\n${content}`)
    .digest();
}

const RECORD_SITE: Readonly<Record<string, string>> = {
  // One an undone import removed or hid answers as missing, as a new call about it does.
  assets:
    "SELECT site_id FROM asset WHERE id = $1 AND deleted_at IS NULL AND undone_at IS NULL",
  locations:
    "SELECT site_id FROM location WHERE id = $1 AND deleted_at IS NULL AND undone_at IS NULL",
  requests: "SELECT site_id FROM request WHERE id = $1",
  "work-orders": "SELECT site_id FROM work_order WHERE id = $1",
};

/** Answers worth repeating: a change, or a refusal of what was asked. Anything about the caller, or a fault, is judged again. */
const REPEATED = new Set([200, 201, 202, 400, 409, 422]);

/** Headers that are part of an answer, not of how it was sent. */
const KEPT_HEADERS = ["content-type", "content-disposition", "cache-control"];

export function createKeyRequests(pool: Pool) {
  const refuse = (
    c: Context,
    code: KeyErrorCode,
    status: 400 | 403 | 404 | 409,
  ) => c.json(keyError(code), status);

  /** Why this caller may no longer be given the answer, judged as the route judges a new call. */
  async function withheld(
    c: Context,
    caller: AgentCaller,
    route: string,
    needs: Pick<Row, "actions" | "grants">,
  ): Promise<Response | null> {
    const [, , kind = "", id = ""] = c.req.path.toLowerCase().split("/");
    const record = RECORD_SITE[kind];
    const siteId = record
      ? (await pool.query<{ site_id: string }>(record, [id])).rows[0]?.site_id
      : id;
    const visible =
      siteId !== undefined &&
      (
        await pool.query(
          `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
          [caller.agentId, siteId],
        )
      ).rowCount;
    const held = await rolesAt(pool, caller.agentId, siteId ?? null);
    const rule: RouteRule = ROUTE_RULES[route as keyof typeof ROUTE_RULES];
    // A Requester's program sends requests at a site whose records it can't read (#1475).
    const reads =
      mayDo(held, "readSiteRecords") ||
      (rule.kind === "action" && rule.action === "sendAppRequest");
    if (!visible || !reads) return refuse(c, "not_found", 404);
    const allowed =
      rule.kind === "action"
        ? mayDo(held, rule.action)
        : rule.kind === "anyOf" && mayDo(held, rule.actions);
    if (!allowed || !needs.actions.every((action) => mayDo(held, action)))
      return refuse(c, "role_refused", 403);
    if (caller.readOnly && needs.actions.length > 0)
      return refuse(c, "agent_read_only", 403);
    if (needs.grants.length > 0) {
      const live = await pool.query(
        `SELECT 1 FROM agent_grant WHERE agent_id = $1 AND site_id = $2
           AND action = ANY($3::text[]) AND deleted_at IS NULL`,
        [caller.agentId, siteId, needs.grants],
      );
      if (live.rowCount !== needs.grants.length)
        return refuse(c, "grant_ended", 403);
    }
    return null;
  }

  /** The answer this request already has, or why it gets none; null when it has yet to be made. */
  async function earlier(
    c: Context,
    caller: AgentCaller,
    route: string,
    request: KeyRequest,
  ): Promise<Response | null> {
    const row = await find(pool, request);
    if (!row) return null;
    if (!row.content_hash.equals(request.hash))
      return refuse(c, "request_id_reused", 409);
    if (row.status === null) return null;
    return (
      (await withheld(c, caller, route, row)) ??
      new Response(row.body as Buffer<ArrayBuffer>, {
        status: row.status,
        headers: row.headers,
      })
    );
  }

  /** Runs one write a key sent to `route`; `run` makes it as `request`. */
  return async (
    c: Context,
    caller: AgentCaller,
    route: string,
    run: (request: KeyRequest) => Promise<void>,
  ): Promise<Response | undefined> => {
    const id = c.req.header(REQUEST_ID_HEADER);
    if (id === undefined) return refuse(c, "request_id_required", 400);
    if (!REQUEST_ID.test(id)) return refuse(c, "request_id_invalid", 400);
    const request: KeyRequest = {
      agentId: caller.agentId,
      id,
      hash: hashOf(c.req.method, c.req.path, await c.req.text()),
    };
    const answered = await earlier(c, caller, route, request);
    if (answered) return answered;
    await run(request);
    const raced = c.error instanceof AlreadyAnswered;
    if (!raced) {
      if (request.saved || !REPEATED.has(c.res.status)) return;
      const type = c.res.headers.get("content-type") ?? "";
      const headers = Object.fromEntries(
        KEPT_HEADERS.flatMap((name) => {
          const value = c.res.headers.get(name);
          return value === null ? [] : [[name, value]];
        }),
      );
      // A CSV changed nothing and may be large and private, so it is made
      // again. So is a refusal `withheld` would keep from this caller.
      const judgedAgain =
        type.startsWith("text/csv") ||
        (await withheld(c, caller, route, { actions: [], grants: [] }));
      const answer = judgedAgain
        ? null
        : {
            status: c.res.status,
            headers,
            body: new Uint8Array(await c.res.clone().arrayBuffer()),
          };
      if (await save(pool, request, answer)) return;
    }
    const winner = await earlier(c, caller, route, request);
    if (!winner) return;
    c.error = undefined;
    c.res = undefined;
    c.res = winner;
  };
}
