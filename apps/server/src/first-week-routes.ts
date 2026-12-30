import {
  type FirstWeekRefusal,
  isFirstWeekInstall,
  isFirstWeekStep,
} from "@hum/session";
import type { Context } from "hono";
import type { FirstWeekService } from "./first-week.ts";
import type { FirstWeekSuggestions } from "./first-week-suggestion.ts";
import { isAutomatic, type RouteGate } from "./route-gate.ts";

const NOT_FOUND: FirstWeekRefusal = { error: "not_found" };
const BAD_REQUEST = { error: "bad_request" } as const;

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

const bodyOf = async (c: Context): Promise<Record<string, unknown>> => {
  const body: unknown = await c.req.json().catch(() => null);
  return typeof body === "object" && body !== null ? { ...body } : {};
};

/**
 * The first Admin's own list (#1493), wherever they are signed in. Everyone
 * else reads the same `not_found` as an organisation without one. Every
 * write names the install whose list it was made on.
 */
export function mountFirstWeekRoutes(gate: RouteGate, list: FirstWeekService) {
  const answer = (c: Context, result: { saved: true } | FirstWeekRefusal) => {
    if (!("error" in result)) return c.json(result);
    return c.json(result, result.error === "not_found" ? 404 : 409);
  };

  gate.get("/api/first-week", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const read = await list.read(actor);
    return read ? c.json(read) : answer(c, NOT_FOUND);
  });

  gate.put("/api/first-week/steps/:step", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const step = c.req.param("step");
    const { install, skipped } = await bodyOf(c);
    if (
      !isFirstWeekStep(step) ||
      !isFirstWeekInstall(install) ||
      typeof skipped !== "boolean"
    )
      return c.json(BAD_REQUEST, 400);
    return answer(
      c,
      await (skipped
        ? list.skip(actor, install, step)
        : list.putBack(actor, install, step)),
    );
  });

  gate.put("/api/first-week/visibility", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const { install, hidden } = await bodyOf(c);
    if (!isFirstWeekInstall(install) || typeof hidden !== "boolean")
      return c.json(BAD_REQUEST, 400);
    return answer(
      c,
      await (hidden ? list.hide(actor, install) : list.show(actor, install)),
    );
  });

  gate.put("/api/first-week/completion-seen", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const { install } = await bodyOf(c);
    if (!isFirstWeekInstall(install)) return c.json(BAD_REQUEST, 400);
    return answer(c, await list.markCompletionSeen(actor, install));
  });

  gate.post("/api/first-week/report-opened", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const { install, site_id, report_id } = await bodyOf(c);
    if (
      !isFirstWeekInstall(install) ||
      !isUuid(site_id) ||
      !(report_id === null || isUuid(report_id))
    )
      return c.json(BAD_REQUEST, 400);
    return answer(
      c,
      await list.recordReportOpened(actor, install, site_id, report_id),
    );
  });
}

/**
 * The AI suggestion for the next step (#1500), apart from the list so the
 * list never waits for AI. A POST, because it can send a request to the
 * site's AI. Null never says why.
 */
export function mountFirstWeekSuggestionRoute(
  gate: RouteGate,
  suggestions: FirstWeekSuggestions,
) {
  gate.post("/api/first-week/suggestion", async (c, { actor }) => {
    c.header("Cache-Control", "no-store");
    const result = await suggestions.suggest(
      { person: actor, session: c.get("permit").identity.session_id },
      { automatic: isAutomatic(c) },
    );
    return "error" in result ? c.json(NOT_FOUND, 404) : c.json(result);
  });
}
