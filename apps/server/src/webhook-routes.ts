import type {
  PrivateAddressesAnswer,
  PrivateAddressesChange,
  PrivateAddressesSaved,
  WebhookAccounts,
  WebhookCreate,
  WebhookDetail,
  WebhookEdit,
  WebhookIntent,
  WebhookList,
  WebhookRemoved,
  WebhookSaved,
  WebhookSettings,
  WebhookSetupError,
} from "@hum/session";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { RouteGate } from "./route-gate.ts";
import type { WebhookSetup } from "./webhook-setup.ts";

/** Settings › Webhooks (#1490): an Admin's own, never an agent's or integration's. */

const STATUS = {
  bad_request: 400,
  invalid: 400,
  address_refused: 400,
  role_refused: 403,
  not_found: 404,
  intent_conflict: 409,
  settings_changed: 409,
  changed: 409,
  account_unavailable: 409,
  webhook_on: 409,
  webhook_off: 409,
  rotation_waits: 409,
  webhooks_need_private: 409,
  cloud_install: 409,
  webhook_secret_unavailable: 503,
  address_no_answer: 503,
} as const satisfies Record<WebhookSetupError["error"], number>;

type Answer =
  | WebhookList
  | WebhookDetail
  | WebhookAccounts
  | WebhookSaved
  | WebhookRemoved
  | PrivateAddressesAnswer
  | PrivateAddressesSaved
  | WebhookSetupError;

const answer = (c: Context, result: Answer) =>
  "error" in result ? c.json(result, STATUS[result.error]) : c.json(result);

/**
 * Goes before every other check on these paths, so that no answer is kept,
 * refusals and failures included.
 */
export const webhookNoStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
};

type Is<T> = (value: unknown) => value is T;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
/** PostgreSQL can't store a NUL or half of a surrogate pair. */
const text = (value: unknown): value is string =>
  typeof value === "string" && !/[\0\p{Surrogate}]/u.test(value);
const version = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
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

const existing = only<{ id: string }>({ id: text });
const dedicated = only<{ role: string }>({ role: text });
const settings = {
  name: text,
  address: text,
  events: listOf(text),
  account: (value: unknown): value is WebhookSettings["account"] =>
    existing(value) || dedicated(value),
};
const isIntent = only<WebhookIntent>({ intent: uuid });
const isCreate = only<WebhookCreate>({ ...settings, intent: uuid });
const isEdit = only<WebhookEdit>({ ...settings, intent: uuid, version });
const isPrivateChange = only<PrivateAddressesChange>({
  intent: uuid,
  private_addresses: (value): value is "refused" | "https" | "http" =>
    value === "refused" || value === "https" || value === "http",
  version,
  confirmed: (value): value is string[] | undefined =>
    value === undefined || listOf(uuid)(value),
});

const limit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => answer(c, { error: "bad_request" }),
});

/** Runs `run` with the body the request sent, or refuses one of another shape. */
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

export function mountWebhookRoutes(routes: RouteGate, webhooks: WebhookSetup) {
  const gate = routes.forbidAgents();
  const idOf = (c: Context) => c.req.param("id") ?? "";

  gate.get("/api/sites/:siteId/webhooks", async (c, { actor, siteId }) =>
    answer(c, await webhooks.list(actor, siteId)),
  );

  gate.post("/api/sites/:siteId/webhooks", (c, { actor, siteId }) =>
    withBody(c, isCreate, (body) => webhooks.create(actor, siteId, body)),
  );

  // Before `/:id`, which would take these words for an id.
  gate.get(
    "/api/sites/:siteId/webhooks/accounts",
    async (c, { actor, siteId }) =>
      answer(c, await webhooks.accounts(actor, siteId)),
  );

  gate.get(
    "/api/sites/:siteId/webhooks/private-addresses",
    async (c, { actor, siteId }) =>
      answer(c, await webhooks.privateAddresses(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/webhooks/private-addresses",
    (c, { actor, siteId }) =>
      withBody(c, isPrivateChange, (body) =>
        webhooks.changePrivateAddresses(actor, siteId, body),
      ),
  );

  gate.get("/api/sites/:siteId/webhooks/:id", async (c, { actor, siteId }) =>
    answer(c, await webhooks.detail(actor, siteId, idOf(c))),
  );

  gate.put("/api/sites/:siteId/webhooks/:id", (c, { actor, siteId }) =>
    withBody(c, isEdit, (body) => webhooks.edit(actor, siteId, idOf(c), body)),
  );

  gate.post(
    "/api/sites/:siteId/webhooks/:id/new-secret",
    (c, { actor, siteId }) =>
      withBody(c, isIntent, (body) =>
        webhooks.rotateSecret(actor, siteId, idOf(c), body),
      ),
  );

  gate.post(
    "/api/sites/:siteId/webhooks/:id/switch-on",
    (c, { actor, siteId }) =>
      withBody(c, isIntent, (body) =>
        webhooks.switchOn(actor, siteId, idOf(c), body),
      ),
  );

  // In the query, as Hum's other removals: a proxy may drop a DELETE's body.
  gate.delete(
    "/api/sites/:siteId/webhooks/:id",
    async (c, { actor, siteId }) => {
      const query = c.req.query();
      return answer(
        c,
        isIntent(query)
          ? await webhooks.remove(actor, siteId, idOf(c), query)
          : { error: "bad_request" },
      );
    },
  );
}
