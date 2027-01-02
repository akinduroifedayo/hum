import type {
  AssetMachineSignals,
  MachineCoverage,
  MachineEventPage,
  MachineEventView,
  MachineFeedCreate,
  MachineFeedError,
  MachineFeeds,
  MachineFeedView,
  MachineHeartbeatReceipt,
  MachineReceipts,
  MachineSenders,
  MachineSignalCreate,
  MachineSignalEdit,
  MachineTests,
  MachineTurn,
  MachineWord,
} from "@hum/session";
import { isMachineResult } from "@hum/session";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AgentCaller } from "./agents.ts";
import type { MachineFeedsService } from "./machine-feeds.ts";
import type { MachineIngest, MachineIngestError } from "./machine-ingest.ts";
import { timeOf } from "./machine-mapping.ts";
import { decodeCursor } from "./notification-inbox.ts";
import type { RouteGate } from "./route-gate.ts";

/**
 * Machine feeds (#1735): the Admin's own routes, which no key can call; the
 * two addresses a gateway's key sends to; and the machine's accepted readings.
 */

const STATUS = {
  bad_request: 400,
  invalid: 400,
  key_refused: 401,
  person_access_ended: 401,
  role_refused: 403,
  agent_read_only: 403,
  feed_off: 403,
  not_found: 404,
  name_taken: 409,
  id_taken: 409,
  changed: 409,
  no_signals: 409,
  sender_unavailable: 409,
} as const satisfies Record<
  MachineFeedError["error"] | MachineIngestError["error"],
  number
>;

type Answer =
  | MachineFeeds
  | MachineSenders
  | MachineFeedView
  | MachineEventPage
  | MachineEventView
  | MachineTests
  | MachineReceipts
  | MachineCoverage
  | MachineHeartbeatReceipt
  | AssetMachineSignals
  | { removed: true }
  | MachineFeedError
  | MachineIngestError;

const answer = (c: Context, result: Answer) =>
  "error" in result ? c.json(result, STATUS[result.error]) : c.json(result);

type Is<T> = (value: unknown) => value is T;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
/** PostgreSQL can't store a NUL or half of a surrogate pair. */
const text = (value: unknown): value is string =>
  typeof value === "string" && !/[\0\p{Surrogate}]/u.test(value);
const orNull =
  <T>(is: Is<T>): Is<T | null> =>
  (value): value is T | null =>
    value === null || is(value);
const count = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) > 0 && Number(value) <= 2147483647;
const listOf =
  <T>(is: Is<T>): Is<T[]> =>
  (value): value is T[] =>
    Array.isArray(value) && value.every(is);
/** An object with these fields and no other, so nothing else sent is ever used. */
const only =
  <T>(fields: { [K in keyof T]-?: Is<T[K]> }): Is<T> =>
  (value): value is T =>
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).every((name) => Object.hasOwn(fields, name)) &&
    Object.entries<Is<unknown>>(fields).every(([name, is]) =>
      is((value as Record<string, unknown>)[name]),
    );

const stateWord = only<{ value: string; means: "running" | "stopped" }>({
  value: text,
  means: (v): v is "running" | "stopped" => v === "running" || v === "stopped",
});
const faultWord = only<{ value: string; text: string }>({ value: text, text });
const mapping = {
  asset_id: uuid,
  // What isn't a meaning is refused with the field it is in (`mappingProblem`).
  meaning: text as Is<MachineSignalEdit["meaning"]>,
  measures: orNull(text),
  unit: orNull(text),
  words: listOf((v): v is MachineWord => stateWord(v) || faultWord(v)),
};
const isCreate = only<MachineFeedCreate>({
  id: uuid,
  name: text,
  sender_id: uuid,
});
const isRename = only<{ version: number; name: string }>({
  version: count,
  name: text,
});
const isHeartbeat = only<{ version: number; heartbeat_seconds: number | null }>(
  { version: count, heartbeat_seconds: orNull(count) },
);
const isSignal = only<MachineSignalCreate>({
  id: uuid,
  name: text,
  ...mapping,
});
const isSignalEdit = only<MachineSignalEdit>({ ...mapping, mapping: count });
const isTurn = only<MachineTurn>({
  version: count,
  signals: listOf(
    only<{ id: string; mapping: number }>({ id: uuid, mapping: count }),
  ),
});
const anything = (_: unknown): _ is unknown => true;

/** One delivery of 100 events, each at its longest, fits. */
const limit = bodyLimit({
  maxSize: 512 * 1024,
  onError: (c) => answer(c, { error: "bad_request" }),
});

async function withBody<T>(
  c: Context,
  is: Is<T>,
  run: (body: T) => Promise<Answer>,
): Promise<Response> {
  let body: unknown;
  await limit(c, async () => {
    body = await c.req.json().catch(() => undefined);
  });
  return answer(c, is(body) ? await run(body) : { error: "bad_request" });
}

const FEED = "/api/sites/:siteId/machine-feeds/:id";
// i18n-ignore: a route
const SIGNAL = `${FEED}/signals/:signalId`;
/** Each path here answers for now only, so nothing keeps an answer. */
export const MACHINE_PATHS = [
  "/api/sites/:siteId/machine-feeds/*",
  "/api/sites/:siteId/machine-events/*",
  "/api/sites/:siteId/assets/:id/machine-signals",
] as const;

export function mountMachineRoutes(
  routes: RouteGate,
  {
    feeds,
    ingest,
    callerOf,
  }: {
    feeds: MachineFeedsService;
    ingest: MachineIngest;
    /** The key a call was made with, or undefined for a person's. */
    callerOf: (c: Context) => AgentCaller | undefined;
  },
) {
  const gate = routes.forbidAgents();
  /** The path's own IDs, or null when one isn't an ID at all. */
  const ids = (c: Context, ...names: string[]): string[] | null => {
    const found = names.map((name) => c.req.param(name) ?? "");
    return found.every(uuid) ? found.map((id) => id.toLowerCase()) : null;
  };
  const gone = (c: Context) => answer(c, { error: "not_found" });

  gate.get("/api/sites/:siteId/machine-feeds", async (c, { actor, siteId }) =>
    answer(c, await feeds.list(actor, siteId)),
  );
  gate.post("/api/sites/:siteId/machine-feeds", (c, { actor, siteId }) =>
    withBody(c, isCreate, (body) => feeds.create(actor, siteId, body)),
  );
  // Before `/:id`, which would take the word for an id.
  gate.get(
    "/api/sites/:siteId/machine-feeds/senders",
    async (c, { actor, siteId }) =>
      answer(c, await feeds.senders(actor, siteId)),
  );
  gate.get(FEED, async (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id ? answer(c, await feeds.detail(actor, siteId, id)) : gone(c);
  });
  gate.put(FEED, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, isRename, (body) => feeds.rename(actor, siteId, id, body))
      : gone(c);
  });
  gate.put(`${FEED}/heartbeat`, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, isHeartbeat, (body) =>
          feeds.expectHeartbeat(actor, siteId, id, body),
        )
      : gone(c);
  });
  gate.get(`${FEED}/coverage`, async (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    if (!id) return gone(c);
    const { from, until } = c.req.query();
    const asked = {
      from: timeOf(from ?? null) ?? undefined,
      until: timeOf(until ?? null) ?? undefined,
    };
    if (
      Object.entries(c.req.queries()).some(
        ([key, values]) =>
          !["from", "until"].includes(key) || values.length !== 1,
      ) ||
      (from !== undefined && !asked.from) ||
      (until !== undefined && !asked.until)
    )
      return answer(c, { error: "bad_request" });
    return answer(c, await feeds.coverage(actor, siteId, id, asked));
  });
  // In the query, as Hum's other removals: a proxy may drop a DELETE's body.
  gate.delete(FEED, async (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    if (!id) return gone(c);
    const version = Number(c.req.query("version"));
    return answer(
      c,
      count(version)
        ? await feeds.remove(actor, siteId, id, version)
        : { error: "bad_request" },
    );
  });
  gate.post(`${FEED}/signals`, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, isSignal, (body) =>
          feeds.addSignal(actor, siteId, id, body),
        )
      : gone(c);
  });
  gate.put(SIGNAL, (c, { actor, siteId }) => {
    const [id, signal] = ids(c, "id", "signalId") ?? [];
    return id && signal
      ? withBody(c, isSignalEdit, (body) =>
          feeds.editSignal(actor, siteId, id, signal, body),
        )
      : gone(c);
  });
  gate.delete(SIGNAL, async (c, { actor, siteId }) => {
    const [id, signal] = ids(c, "id", "signalId") ?? [];
    if (!id || !signal) return gone(c);
    const seen = Number(c.req.query("mapping"));
    return answer(
      c,
      count(seen)
        ? await feeds.removeSignal(actor, siteId, id, signal, seen)
        : { error: "bad_request" },
    );
  });
  gate.post(`${FEED}/turn-on`, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, isTurn, (body) => feeds.turnOn(actor, siteId, id, body))
      : gone(c);
  });
  gate.post(`${FEED}/turn-off`, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, isTurn, (body) => feeds.turnOff(actor, siteId, id, body))
      : gone(c);
  });
  gate.get(`${FEED}/events`, async (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    if (!id) return gone(c);
    const { result, before, limit } = c.req.query();
    if (
      Object.entries(c.req.queries()).some(
        ([key, values]) =>
          !["result", "before", "limit"].includes(key) || values.length !== 1,
      ) ||
      (result !== undefined && !isMachineResult(result)) ||
      (before !== undefined && !decodeCursor(before)) ||
      (limit !== undefined && !/^(?:[1-9][0-9]?|100)$/.test(limit))
    )
      return answer(c, { error: "bad_request" });
    return answer(
      c,
      await feeds.events(actor, siteId, id, {
        result,
        before,
        limit: limit ? Number(limit) : undefined,
      }),
    );
  });
  gate.get(`${FEED}/events/:eventId`, async (c, { actor, siteId }) => {
    const [id, event] = ids(c, "id", "eventId") ?? [];
    return id && event
      ? answer(c, await feeds.event(actor, siteId, id, event))
      : gone(c);
  });
  gate.get(`${FEED}/tests`, async (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id ? answer(c, await feeds.tests(actor, siteId, id)) : gone(c);
  });
  gate.post(`${FEED}/tests`, (c, { actor, siteId }) => {
    const [id] = ids(c, "id") ?? [];
    return id
      ? withBody(c, anything, (body) => feeds.test(actor, siteId, id, body))
      : gone(c);
  });

  const receive =
    (take: MachineIngest["live"] | MachineIngest["heartbeat"]) =>
    (c: Context, { siteId }: { siteId: string }) => {
      const caller = callerOf(c);
      if (!caller) return answer(c, { error: "role_refused" });
      const [feed] = ids(c, "feedId") ?? [];
      return feed
        ? withBody(c, anything, (body) => take(caller, siteId, feed, body))
        : gone(c);
    };
  routes.post(
    "/api/sites/:siteId/machine-events/:feedId",
    receive(ingest.live),
  );
  routes.post(
    "/api/sites/:siteId/machine-events/:feedId/test",
    receive(ingest.test),
  );

  routes.post(
    "/api/sites/:siteId/machine-events/:feedId/heartbeat",
    receive(ingest.heartbeat),
  );

  routes.get(
    "/api/sites/:siteId/assets/:id/machine-signals",
    async (c, { actor, siteId }) => {
      const [id] = ids(c, "id") ?? [];
      return id
        ? answer(c, await feeds.assetSignals(actor, siteId, id))
        : gone(c);
    },
  );
}
