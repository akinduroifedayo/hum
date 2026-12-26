import { createHash } from "node:crypto";
import type { Context } from "hono";
import type { Pool } from "pg";
import type { AgentCaller } from "./agents.ts";
import { type KeyErrorCode, keyError } from "./key-errors.ts";

/**
 * Pages for every list a key reads (#1456, API rule 4). The routes answer
 * whole lists, as the web app reads them, so a page is cut from the answer:
 * the first one remembers the order the items were in, and each later one
 * reads the list afresh and gives the next items of that order. So records
 * added, moved or removed meanwhile neither repeat an item nor skip one that
 * is still there, and nothing the agent may no longer read is shown. A list
 * whose own query pages (`OWN_PAGES`) keeps doing so, at the key's page size.
 */

/** The items in a page when a key asks for no number (`HUM_API_PAGE_SIZE`). */
export const API_PAGE_SIZE = 100;
/** The most a key may ask for (`HUM_API_PAGE_MAX`). */
export const API_PAGE_MAX = 500;

export interface PageSizes {
  size: number;
  max: number;
}

declare module "hono" {
  interface ContextVariableMap {
    /** The page a key asked for, for a route whose own query pages. */
    page: { limit: number; cursor: string | null };
  }
}

/** Routes whose own query pages, each with the answer's field that holds its next cursor. */
const OWN_PAGES: Readonly<Record<string, string>> = {
  // i18n-ignore: a route
  "/api/agent-proposals/mine": "next",
  // i18n-ignore: a route
  "/api/assets/:id/cost/lines": "next_cursor",
  // i18n-ignore: a route
  "/api/push/log": "next",
  // i18n-ignore: a route
  "/api/sites/:siteId/audit": "nextCursor",
  // i18n-ignore: a route
  "/api/sites/:siteId/delivery-log": "next",
  // i18n-ignore: a route
  "/api/sites/:siteId/parts/:partId/usage": "next_cursor",
  // i18n-ignore: a route
  "/api/sites/:siteId/purchase-requests": "next",
};

/** A recording's waveform is one picture, not a list. */
const WHOLE: ReadonlySet<string> = new Set([
  // i18n-ignore: a route
  "/api/media/:id/peaks",
]);

/**
 * A paging route's own query and size: for a key, its cursor under the name
 * the route calls it and the page size it asked for; else as sent.
 */
export function ownPage(
  c: Context,
  cursorName: string,
): { query: Record<string, string>; limit: number | undefined } {
  const query = c.req.query();
  const page = c.get("page");
  if (!page) return { query, limit: undefined };
  const { limit: _, cursor: __, ...rest } = query;
  if (page.cursor !== null) rest[cursorName] = page.cursor;
  return { query: rest, limit: page.limit };
}

type Items = unknown[];
interface List {
  path: string;
  items: Items;
  put(items: Items): void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The lists in an answer: its own array fields, and the lists of records
 * inside them that belong to no single item (a week's baseline entries, as
 * `baseline.entries`; the documents of each group, as `groups/asset`). An
 * array inside an item stays whole with it.
 */
function listsIn(body: Record<string, unknown>, path = ""): List[] {
  return Object.entries(body).flatMap(([name, value]): List[] => {
    const at = path + name;
    if (isObject(value)) return listsIn(value, `${at}.`);
    if (!Array.isArray(value)) return [];
    const groups = value.filter(
      (item): item is { source: unknown; documents: Items } =>
        name === "groups" && isObject(item) && Array.isArray(item.documents),
    );
    if (groups.length > 0)
      return groups.map((group) => ({
        path: `${at}/${group.source}`,
        items: group.documents,
        put: (items) => {
          group.documents = items;
        },
      }));
    return [
      {
        path: at,
        items: value,
        put: (items) => {
          body[name] = items;
        },
      },
    ];
  });
}

/** What names an item in a list whose items have no `id`, by the list's field. */
const ITEM_KEYS: Readonly<Record<string, readonly string[]>> = {
  assets: ["asset.id"],
  baselines: ["baseline.id"],
  categories: ["key"],
  crews: ["crew.id"],
  cycles: ["pm.id", "cycle"],
  entries: ["work_order_id"],
  events: ["kind"],
  groups: ["key", "asset_id"],
  history: ["order_id", "version"],
  items: ["work_order_id"],
  jobs: ["work_order_id"],
  keep: ["version_id"],
  late_results: ["review_id"],
  lines: ["time_id", "person_id", "started_at"],
  list: ["pm.id"],
  locations: ["location.id"],
  open: ["row.id"],
  parts: ["part_id", "name", "asset_id"],
  people: ["person_id"],
  periods: ["from"],
  plans: ["plan.id"],
  pms: ["work_order_id"],
  readiness: ["check"],
  reasons: ["key"],
  refusals: ["change_id"],
  refused: ["change_id"],
  review: ["row.id"],
  rows: ["pm.id", "work_order.id"],
  service_bookings: ["key"],
  settled_first: ["row.id"],
  spares: ["cycle.id"],
  stops: ["position"],
  versions: ["number"],
  work_orders: ["work_order_id"],
};

const read = (item: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>((at, name) => (isObject(at) ? at[name] : undefined), item);

/** What names an item: its id, or its list's `ITEM_KEYS`; with neither, all it says. */
export function itemKey(field: string, item: unknown): string {
  if (!isObject(item)) return JSON.stringify(item);
  if (typeof item.id === "string") return item.id;
  const parts = (ITEM_KEYS[field] ?? []).map((path) => read(item, path));
  return JSON.stringify(parts.some((part) => part != null) ? parts : item);
}

const HASH_BYTES = 8;

const digest = (...parts: (string | Buffer)[]) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part).update("\0");
  return hash.digest();
};

/** Each item's short hash in order; equal items are told apart by which one they are. */
function hashesOf({ path, items }: List): string[] {
  const field = path.slice(path.lastIndexOf(".") + 1);
  const seen = new Map<string, number>();
  return items.map((item) => {
    const key = itemKey(field, item);
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    return digest(key, String(nth))
      .subarray(0, HASH_BYTES)
      .toString("base64url");
  });
}

/** An 8-byte hash in base64url. */
const HASH_CHARS = 11;
const CURSOR = /^([A-Za-z0-9_-]{22})\.([1-9][0-9]{0,8})$/;

export function createKeyPages(pool: Pool, { size, max }: PageSizes) {
  /** The list's order as its first page saw it, or why the cursor is refused. */
  async function order(
    caller: AgentCaller,
    id: string,
    list: Buffer,
  ): Promise<Record<string, string> | KeyErrorCode> {
    const found = await pool.query<{
      list_hash: Buffer;
      items: Record<string, string>;
    }>(
      `UPDATE api_page SET used_at = now() WHERE agent_id = $1 AND id = $2
       RETURNING list_hash, items`,
      [caller.agentId, id],
    );
    const row = found.rows[0];
    if (!row) return "cursor_expired";
    return row.list_hash.equals(list) ? row.items : "cursor_invalid";
  }

  /** Answers one read a key sent to `route` in pages; `run` reads it. */
  return async (
    c: Context,
    caller: AgentCaller,
    route: string,
    run: () => Promise<void>,
  ): Promise<Response | undefined> => {
    const refuse = (code: KeyErrorCode) => c.json(keyError(code, { max }), 400);
    if (WHOLE.has(route)) {
      await run();
      return;
    }
    const asked = c.req.query("limit");
    const limit = asked === undefined ? size : Number(asked);
    if (
      asked !== undefined &&
      (!/^[1-9][0-9]{0,8}$/.test(asked) || limit > max)
    )
      return refuse("page_limit_invalid");
    const cursor = c.req.query("cursor") ?? null;
    const own = OWN_PAGES[route];
    if (own !== undefined) c.set("page", { limit, cursor });

    const query = new URL(c.req.url).searchParams;
    query.delete("limit");
    query.delete("cursor");
    query.sort();
    const list = digest(c.req.path.toLowerCase(), query.toString());
    let start = 0;
    let known: Record<string, string> | undefined;
    if (cursor !== null && own === undefined) {
      const [, id, from] = CURSOR.exec(cursor) ?? [];
      if (id === undefined) return refuse("cursor_invalid");
      const found = await order(caller, id, list);
      if (typeof found === "string") return refuse(found);
      known = found;
      start = Number(from);
    }

    await run();
    const { res } = c;
    if (
      res.status !== 200 ||
      !/^application\/json\b/i.test(res.headers.get("content-type") ?? "")
    )
      return;
    const body: unknown = await res.clone().json();
    if (!isObject(body)) return;
    const answer = (next: string | null) => {
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      headers.delete("etag");
      c.res = undefined;
      c.res = new Response(JSON.stringify({ ...body, next_cursor: next }), {
        status: 200,
        headers,
      });
    };
    if (own !== undefined) {
      const next = body[own];
      answer(typeof next === "string" ? next : null);
      return;
    }

    const lists = listsIn(body);
    // A record's own short lists inside it are part of the record on every page.
    const paged = lists.filter((l) =>
      known
        ? known[l.path] !== undefined
        : !l.path.includes(".") || l.items.length > limit,
    );
    if (paged.length === 0) return;
    if (!known) {
      if (paged.every((l) => l.items.length <= limit)) {
        answer(null);
        return;
      }
      known = Object.fromEntries(
        paged.map((l) => [l.path, hashesOf(l).join("")]),
      );
    }
    let left = 0;
    for (const l of paged) {
      const hashes = known[l.path] ?? "";
      left = Math.max(left, hashes.length / HASH_CHARS - start - limit);
      const now = new Map(hashesOf(l).map((hash, i) => [hash, l.items[i]]));
      const page: Items = [];
      for (let i = start; i < start + limit; i++) {
        const hash = hashes.slice(i * HASH_CHARS, (i + 1) * HASH_CHARS);
        if (now.has(hash)) page.push(now.get(hash));
      }
      l.put(page);
    }
    if (left <= 0) {
      answer(null);
      return;
    }
    if (cursor !== null) {
      answer(`${cursor.split(".")[0]}.${start + limit}`);
      return;
    }
    const items = JSON.stringify(known);
    const id = digest(list, items).subarray(0, 16).toString("base64url");
    await pool.query(
      `INSERT INTO api_page (agent_id, id, list_hash, items) VALUES ($1, $2, $3, $4)
       ON CONFLICT (agent_id, id) DO UPDATE SET used_at = now()`,
      [caller.agentId, id, list, items],
    );
    answer(`${id}.${start + limit}`);
  };
}
