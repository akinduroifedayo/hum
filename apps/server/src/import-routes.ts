import {
  type ImportError,
  type ImportSupplyProblem,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_FILE_NAME,
  MAX_IMPORT_ROWS,
} from "@hum/session";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { refuseProposals } from "./import-proposals.ts";
import type { ImportsService } from "./imports.ts";
import type { RouteGate } from "./route-gate.ts";

const STATUS = {
  bad_request: 400,
  not_found: 404,
  role_refused: 403,
  file: 422,
  needs_identifying_column: 409,
  imported_without_ids: 409,
  identified_by_other_column: 409,
  source_unclear: 409,
  sources_needed: 409,
  no_shared_ids: 409,
  identifier_unconfirmed: 409,
  preview_changed: 409,
  nothing_new: 409,
  matches_taken: 409,
  matches_changed: 409,
  proposals_mismatch: 409,
  id_taken: 409,
  undo_changed: 409,
} as const satisfies Record<
  Exclude<ImportError["error"], "attachments">,
  number
>;

const SUPPLY_STATUS = {
  gone: 409,
  too_large: 413,
  full: 503,
  unreadable: 422,
} as const satisfies Record<ImportSupplyProblem, number>;

export const importRefusal = (c: Context, error: ImportError) =>
  c.json(
    error,
    error.error === "attachments"
      ? SUPPLY_STATUS[error.problem]
      : STATUS[error.error],
  );

const limit = bodyLimit({
  // Allow a file per data row, including JSON escaping and both mappings. A
  // mapping may repeat every value and what it becomes.
  maxSize:
    Math.ceil(MAX_IMPORT_BYTES / 3) * 4 +
    2 * MAX_IMPORT_BYTES +
    MAX_IMPORT_ROWS *
      (6 * MAX_IMPORT_FILE_NAME + 2 * MAX_IMPORT_COLUMNS * 18 + 512),
  onError: (c) => importRefusal(c, { error: "file", problem: "too_large" }),
});

/** The request's JSON, or the answer to one too large to be a file Hum takes. */
async function readBody(c: Context): Promise<{ body: unknown } | Response> {
  let body: unknown;
  const refused = await limit(c, async () => {
    body = await c.req.json().catch(() => null);
  });
  return refused ?? { body };
}

export function mountImportRoutes(
  gate: RouteGate,
  imports: ImportsService,
  recheckSession: (c: Context) => Promise<Response | null>,
) {
  gate.get("/api/sites/:siteId/import-matches", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    return c.json(await imports.matches(auth.siteId));
  });
  gate.post("/api/sites/:siteId/import-matches", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.editMatches(
      auth.actor,
      auth.siteId,
      read.body,
    );
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });
  gate.get("/api/sites/:siteId/imports", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    return c.json(await imports.list(auth.siteId));
  });

  gate.get("/api/sites/:siteId/imports/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const report = await imports.report(auth.siteId, c.req.param("id") ?? "");
    return report ? c.json(report) : importRefusal(c, { error: "not_found" });
  });

  gate.get("/api/sites/:siteId/imports/:id/undo", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const undo = await imports.undoPlan(auth.siteId, c.req.param("id") ?? "");
    return undo ? c.json(undo) : importRefusal(c, { error: "not_found" });
  });

  gate.post("/api/sites/:siteId/imports/:id/undo", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.undo(
      auth.actor,
      auth.siteId,
      c.req.param("id") ?? "",
      read.body,
    );
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports/read", async (c) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.read(read.body);
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports/preview", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.preview(auth.actor, auth.siteId, read.body);
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports/proposals", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    const result =
      read instanceof Response
        ? refuseProposals({ error: "file", problem: "too_large" })
        : await imports.propose(
            auth.actor,
            auth.siteId,
            read.body,
            c.req.raw.signal,
          );
    return "error" in result
      ? c.json(result, STATUS[result.error])
      : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports/ask", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.ask(
      auth.actor,
      auth.siteId,
      read.body,
      c.req.raw.signal,
      c.get("permit").identity.session_id,
    );
    const denied = await recheckSession(c);
    if (denied) return denied;
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports/:id/summary", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.summarise(
      auth.actor,
      auth.siteId,
      c.req.param("id") ?? "",
      read.body,
      c.req.raw.signal,
      c.get("permit").identity.session_id,
    );
    const denied = await recheckSession(c);
    if (denied) return denied;
    return "error" in result ? importRefusal(c, result) : c.json(result);
  });

  gate.post("/api/sites/:siteId/imports", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const read = await readBody(c);
    if (read instanceof Response) return read;
    const result = await imports.run(auth.actor, auth.siteId, read.body);
    return "error" in result ? importRefusal(c, result) : c.json(result, 201);
  });
}
