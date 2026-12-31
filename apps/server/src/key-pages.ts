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
 * whose own query pages (`OWN_PAGES`) keeps doing so, at the key's page size,
 * and any other list in that answer is paged beside it.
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

/** Routes whose own query pages one list, with the field that holds that list's next cursor. */
const OWN_PAGES: Readonly<Record<string, { list: string; next: string }>> = {
  // i18n-ignore: a route
  "/api/agent-proposals/mine": { list: "proposals", next: "next" },
  // i18n-ignore: a route
  "/api/push/log": { list: "wakes", next: "next" },
  // i18n-ignore: a route
  "/api/sites/:siteId/audit": { list: "entries", next: "nextCursor" },
  // i18n-ignore: a route
  "/api/sites/:siteId/automation-rules/:ruleId/runs": {
    list: "runs",
    next: "next",
  },
  // i18n-ignore: a route
  "/api/sites/:siteId/delivery-log": { list: "entries", next: "next" },
  // i18n-ignore: a route
  "/api/sites/:siteId/parts/:partId/usage": {
    list: "movements",
    next: "next_cursor",
  },
  // i18n-ignore: a route
  "/api/sites/:siteId/purchase-requests": { list: "requests", next: "next" },
  // i18n-ignore: a route
  "/api/sites/:siteId/work-movement/jobs": {
    list: "jobs",
    next: "next_cursor",
  },
  // i18n-ignore: a route
  "/api/sites/:siteId/work-movement/moves": {
    list: "moves",
    next: "next_cursor",
  },
};

/** Answers that say how many of one list's items come after the page, as `more`. */
const COUNTS_AFTER: Readonly<Record<string, string>> = {
  // i18n-ignore: a route
  "/api/assets/:id/cost/lines": "groups",
};

/** A recording's waveform is one picture, not a list. */
export const WHOLE: ReadonlySet<string> = new Set([
  // i18n-ignore: a route
  "/api/media/:id/peaks",
]);

/**
 * Parts of an answer that make one picture with its totals, so none of their
 * lists is paged, whatever `limit` says. Each caps its own length.
 */
const WHOLE_PARTS: Readonly<Record<string, string>> = {
  // i18n-ignore: a route
  "/api/sites/:siteId/work-movement": "series.",
};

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
  /** How many of its items come after this page. */
  after?: number;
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
  agent_fields: ["field", "proposal_id"],
  agent_grant_fields: ["field", "agent_id", "at"],
  assets: ["asset.id"],
  baselines: ["baseline.id"],
  breakIn: ["work_order_id"],
  carried: ["request_id"],
  catalogue_parts: ["part_id", "asset_id"],
  categories: ["key"],
  cause: ["key"],
  checkpoints: ["asset_id"],
  crews: ["crew.id"],
  current: ["from"],
  cycles: ["pm.id", "cycle", "asset.id"],
  entries: ["work_order_id"],
  events: ["kind"],
  features: ["feature"],
  fields: ["key"],
  grants: ["site_id"],
  groups: ["key", "asset_id"],
  history: ["order_id", "version"],
  instructions: ["document_id"],
  items: ["work_order_id"],
  job_names: ["work_order_id"],
  jobs: ["work_order_id"],
  keep: ["version_id"],
  late_checkpoint_results: ["review_id"],
  late_closeout: ["review_id"],
  late_results: ["review_id"],
  late_time: ["review_id"],
  lines: ["time_id", "person_id", "started_at"],
  list: ["pm.id"],
  locations: ["location.id"],
  open: ["row.id"],
  options: ["urgency"],
  parts: ["part_id", "name", "asset_id", "quantity"],
  people: ["person_id"],
  periods: ["from"],
  photos: ["photo.kind", "photo.id"],
  plans: ["plan.id"],
  pms: ["work_order_id"],
  previous: ["from"],
  problem: ["key"],
  readiness: ["check"],
  reasons: ["key"],
  refusals: ["change_id"],
  refused: ["change_id"],
  remedy: ["key"],
  review: ["row.id"],
  rows: ["pm.id", "work_order.id", "field"],
  scopes: ["asset_id"],
  sections: ["name"],
  service_bookings: ["key"],
  settled_first: ["row.id"],
  spares: ["cycle.id"],
  stops: ["asset_id"],
  versions: ["number"],
  work_orders: ["work_order_id"],
};

const read = (item: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (at, name) => (isObject(at) ? at[name] : at === null ? null : undefined),
      item,
    );

/** What names an item: its id, or its list's `ITEM_KEYS`; with neither, all it says. */
export function itemKey(field: string, item: unknown): string {
  if (!isObject(item)) return JSON.stringify(item);
  if (typeof item.id === "string") return item.id;
  const parts = (ITEM_KEYS[field] ?? []).map((path) => read(item, path));
  return JSON.stringify(
    parts.some((part) => part !== undefined) ? parts : item,
  );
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

const HASH_CHARS = 11;
const CURSOR = /^([A-Za-z0-9_-]{22})\.([1-9][0-9]{0,8})$/;
/** The place in an own page's other lists, then its own cursor, empty once that list has ended. */
const WITH_OWN = /^([A-Za-z0-9_-]{22}\.[1-9][0-9]{0,8})~(.*)$/;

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

  /** Cuts each list to the items its first page put at this place, and gives the next place; null at the end. */
  async function cut(
    caller: AgentCaller,
    list: Buffer,
    lists: List[],
    {
      known,
      start,
      limit,
      place,
    }: {
      known: Record<string, string> | undefined;
      start: number;
      limit: number;
      place: string | null;
    },
  ): Promise<string | null> {
    if (!known && lists.every((l) => l.items.length <= limit)) return null;
    const order =
      known ??
      Object.fromEntries(lists.map((l) => [l.path, hashesOf(l).join("")]));
    let left = 0;
    for (const l of lists) {
      const hashes = order[l.path] ?? "";
      l.after = Math.max(0, hashes.length / HASH_CHARS - start - limit);
      left = Math.max(left, l.after);
      const now = new Map(hashesOf(l).map((hash, i) => [hash, l.items[i]]));
      const page: Items = [];
      for (let i = start; i < start + limit; i++) {
        const hash = hashes.slice(i * HASH_CHARS, (i + 1) * HASH_CHARS);
        if (now.has(hash)) page.push(now.get(hash));
      }
      l.put(page);
    }
    if (left === 0) return null;
    if (place !== null) return `${place.split(".")[0]}.${start + limit}`;
    const items = JSON.stringify(order);
    const id = digest(list, items).subarray(0, 16).toString("base64url");
    await pool.query(
      `INSERT INTO api_page (agent_id, id, list_hash, items) VALUES ($1, $2, $3, $4)
       ON CONFLICT (agent_id, id) DO UPDATE SET used_at = now()`,
      [caller.agentId, id, list, items],
    );
    return `${id}.${start + limit}`;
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
    let place = cursor;
    let ownEnded = false;
    if (own) {
      const [, side, rest] = WITH_OWN.exec(cursor ?? "") ?? [];
      place = side ?? null;
      ownEnded = rest === "";
      c.set("page", {
        limit,
        cursor: side === undefined ? cursor : rest || null,
      });
    }

    const query = new URL(c.req.url).searchParams;
    query.delete("limit");
    query.delete("cursor");
    query.sort();
    const list = digest(c.req.path.toLowerCase(), query.toString());
    let start = 0;
    let known: Record<string, string> | undefined;
    if (place !== null) {
      const [, id, from] = CURSOR.exec(place) ?? [];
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

    const part = WHOLE_PARTS[route];
    const lists = listsIn(body).filter(
      ({ path }) => part === undefined || !path.startsWith(part),
    );
    const paged = lists.filter(
      (l) =>
        l.path !== own?.list &&
        (!l.path.includes(".") ||
          (known ? known[l.path] !== undefined : l.items.length > limit)),
    );
    if (!own && paged.length === 0) return;
    let next: string | null = null;
    if (own && cursor !== null && !known) for (const l of paged) l.put([]);
    else next = await cut(caller, list, paged, { known, start, limit, place });
    const counted = paged.find((l) => l.path === COUNTS_AFTER[route]);
    if (counted?.after !== undefined) body.more = counted.after;
    if (own) {
      if (ownEnded) {
        lists.find((l) => l.path === own.list)?.put([]);
        body[own.next] = null;
      }
      const ownNext = body[own.next];
      const rest = typeof ownNext === "string" ? ownNext : null;
      next = next === null ? rest : `${next}~${rest ?? ""}`;
    }

    const headers = new Headers(res.headers);
    headers.delete("content-length");
    headers.delete("etag");
    c.res = undefined;
    c.res = new Response(JSON.stringify({ ...body, next_cursor: next }), {
      status: 200,
      headers,
    });
  };
}
