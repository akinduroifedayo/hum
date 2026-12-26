import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createRateLimiter } from "./relay-installs.ts";
import type { RestoreSetup, RestoreSetupError } from "./restore-setup.ts";
import type { RouteGate } from "./route-gate.ts";

export const RESTORE_SETUP_PATH = "/api/setup/restore";
export const RESTORE_PART_PATH = "/api/setup/restore/part";

const RESTORE_COOKIE = "hum_restore";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
// A file waits 24 hours for its browser, and the upload and the restore add to that.
const COOKIE_MAX_AGE = 48 * 60 * 60;
// Room for the longest password with every character escaped.
const MOST_JSON = 16 * 1024;
/** Parts held in memory at once, for every browser together. */
const MOST_PARTS = 8;
/** Presses from one address. Parts and progress don't count. */
const PRESSES = { perMinute: 30, burst: 30 };

const STATUS: Record<RestoreSetupError["error"], ContentfulStatusCode> = {
  already_set_up: 409,
  restoring: 409,
  no_room: 507,
  unknown: 404,
  stopped: 410,
  expired: 410,
  conflict: 409,
  offset: 409,
  invalid: 400,
  incomplete: 409,
  invalid_password: 400,
  admin_not_eligible: 422,
  damaged: 422,
  newer: 422,
  limit: 422,
  failed: 500,
  unavailable: 503,
};

function refused(
  c: Context,
  refusal: RestoreSetupError,
  status?: ContentfulStatusCode,
) {
  // The restore job can answer with a word this version doesn't know.
  if (!Object.hasOwn(STATUS, refusal.error))
    return c.json({ error: "failed" }, 500);
  return c.json(refusal, status ?? STATUS[refusal.error]);
}

/**
 * Every write here comes before sign-in, so it must come from Hum's own page.
 * The browser says so in `Sec-Fetch-Site`, which no page can set and which
 * holds when a proxy rewrites Host. It leaves that out over plain HTTP to
 * another machine, so Hum's own address as the origin counts as well. A proxy
 * that ends HTTPS passes plain HTTP on, so without `HUM_PUBLIC_URL` the
 * request's own host counts over HTTPS too.
 */
export function restoreSetupGuard(publicUrl?: string): MiddlewareHandler {
  const own =
    publicUrl && URL.canParse(publicUrl) ? new URL(publicUrl).origin : null;
  return async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      const url = new URL(c.req.url);
      const same =
        c.req.header("sec-fetch-site") === "same-origin" ||
        (own
          ? origin === own
          : origin === url.origin || origin === `https://${url.host}`);
      if (!origin || !same) return refused(c, { error: "failed" }, 403);
    }
    await next();
  };
}

/** The body's fields when it has exactly these, or null. */
function exactly<K extends string>(
  body: unknown,
  ...names: K[]
): Record<K, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return null;
  const keys = Object.keys(body);
  return keys.length === names.length &&
    names.every((name) => Object.hasOwn(body, name))
    ? (body as Record<K, unknown>)
    : null;
}

export function mountRestoreSetupRoutes(
  gate: RouteGate,
  setup: RestoreSetup | undefined,
  {
    readBody,
    secureCookie,
    setSessionCookie,
    address,
  }: {
    readBody(c: Context): Promise<unknown>;
    secureCookie(c: Context): boolean;
    setSessionCookie(c: Context, token: string): void;
    address(c: Context): string;
  },
) {
  const presses = createRateLimiter(PRESSES);
  let parts = 0;

  function held(c: Context): string | null {
    const token = getCookie(c, RESTORE_COOKIE);
    return token && TOKEN.test(token) ? token : null;
  }
  function hold(c: Context, token: string) {
    setCookie(c, RESTORE_COOKIE, token, {
      httpOnly: true,
      // i18n-ignore: a cookie attribute
      sameSite: "Strict",
      path: RESTORE_SETUP_PATH,
      secure: secureCookie(c),
      maxAge: COOKIE_MAX_AGE,
    });
  }

  type Answer = (
    c: Context,
    setup: RestoreSetup,
  ) => Response | Promise<Response>;
  const answer = (run: Answer) => async (c: Context) => {
    if (!setup) return refused(c, { error: "unavailable" });
    try {
      return await run(c, setup);
    } catch (err) {
      // The message could quote the export or the login, so it isn't logged.
      const { name, code } = err as { name?: string; code?: string };
      console.error("first-run restore failed:", name, code ?? "");
      return refused(c, { error: "failed" });
    }
  };
  const limited = bodyLimit({
    maxSize: MOST_JSON,
    onError: (c) => refused(c, { error: "invalid" }, 413),
  });
  /** A press with a small JSON body of exactly these fields. */
  const press = <K extends string>(
    names: K[],
    run: (
      c: Context,
      setup: RestoreSetup,
      body: Record<K, unknown>,
    ) => Promise<Response>,
  ) =>
    answer(async (c, setup) => {
      const taken = presses.take(address(c));
      if (!taken.ok) {
        c.header("Retry-After", String(taken.retryAfterSeconds));
        return refused(c, { error: "unavailable" }, 429);
      }
      let body: Record<K, unknown> | null = null;
      const tooLong = await limited(c, async () => {
        body = exactly(await readBody(c), ...names);
      });
      if (tooLong) return tooLong;
      return body ? run(c, setup, body) : refused(c, { error: "invalid" });
    });

  gate.post(
    "/api/setup/restore/prepare",
    press([], async (c, setup) => {
      const result = await setup.prepare(held(c));
      if (!result.ok) return refused(c, result.refusal);
      hold(c, result.token);
      return c.json({ ok: true });
    }),
  );

  gate.post(
    "/api/setup/restore/start",
    press(["size"], async (c, setup, { size }) => {
      if (typeof size !== "number") return refused(c, { error: "invalid" });
      const result = await setup.start(held(c), size);
      return result.ok ? c.json(result.upload) : refused(c, result.refusal);
    }),
  );

  gate.put(
    "/api/setup/restore/part",
    answer(async (c, setup) => {
      const [offset, ...more] = c.req.queries("offset") ?? [];
      if (!offset || more.length || !/^(?:0|[1-9]\d{0,15})$/.test(offset))
        return refused(c, { error: "invalid" });
      const at = Number(offset);
      // Only a browser with an upload gets its bytes read, and one part of them.
      const token = held(c);
      const upload = await setup.upload(token);
      if (!upload.ok) return refused(c, upload.refusal);
      const { size, partBytes } = upload.upload;
      if (at >= size) return refused(c, { error: "invalid" });
      if (parts >= MOST_PARTS) {
        c.header("Retry-After", "1");
        return refused(c, { error: "unavailable" }, 429);
      }
      parts++;
      try {
        let part = new Uint8Array();
        const tooLong = await bodyLimit({
          maxSize: Math.min(partBytes, size - at),
          onError: (c) => refused(c, { error: "invalid" }, 413),
        })(c, async () => {
          part = new Uint8Array(await c.req.arrayBuffer());
        });
        if (tooLong) return tooLong;
        const result = await setup.append(token, at, part);
        return result.ok ? c.json(result.upload) : refused(c, result.refusal);
      } finally {
        parts--;
      }
    }),
  );

  gate.get(
    "/api/setup/restore/upload",
    answer(async (c, setup) => {
      const result = await setup.upload(held(c));
      return result.ok ? c.json(result.upload) : refused(c, result.refusal);
    }),
  );

  gate.post(
    "/api/setup/restore/stop",
    press([], async (c, setup) => {
      const result = await setup.stop(held(c));
      return result.ok ? c.json({ ok: true }) : refused(c, result.refusal);
    }),
  );

  gate.post(
    "/api/setup/restore/check",
    press([], async (c, setup) => {
      const result = await setup.check(held(c));
      return result.ok ? c.json(result.found) : refused(c, result.refusal);
    }),
  );

  gate.post(
    "/api/setup/restore/confirm",
    press(["person_id", "password"], async (c, setup, body) => {
      const { person_id, password } = body;
      if (typeof person_id !== "string" || typeof password !== "string")
        return refused(c, { error: "invalid" });
      const token = held(c);
      const result = await setup.confirm(token, {
        personId: person_id,
        password,
      });
      if (!result.ok) return refused(c, result.refusal);
      if (token) hold(c, token);
      return c.json({ state: "restoring" });
    }),
  );

  gate.get("/api/setup/restore/progress", async (c) =>
    setup
      ? answer(async (c, setup) => c.json(await setup.progress(held(c))))(c)
      : c.json({ state: "idle" }),
  );

  gate.post(
    "/api/setup/restore/finish",
    press([], async (c, setup) => {
      const result = await setup.finish(held(c));
      if (!result.ok) return refused(c, result.refusal);
      setSessionCookie(c, result.session);
      deleteCookie(c, RESTORE_COOKIE, {
        path: RESTORE_SETUP_PATH,
        secure: secureCookie(c),
      });
      return c.json({ ok: true });
    }),
  );
}
