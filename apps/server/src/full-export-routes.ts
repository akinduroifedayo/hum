import type { Context } from "hono";
import type { Pool } from "pg";
import { heldAt, mayMakeFullExport, personRoles } from "./access.ts";
import type { FullExportsService } from "./full-exports.ts";
import { closeRestoredList, offAtSite, restoredList } from "./restored-list.ts";
import type { RouteGate, Target } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idOrNull = (v: unknown): v is string | null =>
  v === null || (typeof v === "string" && UUID.test(v));

/** `readBody` answers the request's JSON, or null when it isn't an object. */
export function mountFullExportRoutes(
  gate: RouteGate,
  pool: Pool,
  exports: FullExportsService,
  readBody: (c: Context) => Promise<unknown>,
) {
  // It holds every site, so a role held at one site opens none of it.
  const company = {
    async resolveTarget(_: Context, actor: string): Promise<Target | null> {
      const heldRoles = heldAt(await personRoles(pool, actor), null);
      return mayMakeFullExport(heldRoles) ? { siteId: "", heldRoles } : null;
    },
  };
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

  gate.get(
    "/api/full-exports",
    async (c, { actor }) => {
      c.header("Cache-Control", "no-store");
      return c.json(await exports.page(actor));
    },
    company,
  );

  gate.get(
    "/api/full-exports/contents",
    async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(await exports.contents());
    },
    company,
  );

  gate.post(
    "/api/full-exports",
    async (c, { actor, heldRoles }) => {
      const body = (await readBody(c)) as {
        site_id?: unknown;
        after?: unknown;
      } | null;
      const siteId = body?.site_id ?? null;
      const after = body?.after;
      if (!idOrNull(siteId) || !idOrNull(after))
        return c.json({ error: "bad_request" }, 400);
      const page = await exports.start(actor, heldRoles, { siteId, after });
      return page ? c.json(page, 202) : notFound(c);
    },
    company,
  );

  gate.get(
    "/api/full-exports/restored",
    async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json({ restored: await restoredList(pool) });
    },
    company,
  );

  gate.post(
    "/api/full-exports/restored/close",
    async (c) => {
      const body = (await readBody(c)) as { id?: unknown } | null;
      if (typeof body?.id !== "string" || !UUID.test(body.id))
        return c.json({ error: "bad_request" }, 400);
      return (await closeRestoredList(pool, body.id))
        ? c.json({ ok: true })
        : notFound(c);
    },
    company,
  );

  gate.get(
    "/api/sites/:siteId/off-since-restore",
    async (c, { actor, siteId }) => {
      c.header("Cache-Control", "no-store");
      return c.json({ off: await offAtSite(pool, actor, siteId) });
    },
  );

  gate.get(
    "/api/full-exports/:id/file",
    async (c, { actor }) => {
      const id = c.req.param("id") ?? "";
      const file = UUID.test(id) ? await exports.download(actor, id) : null;
      if (!file) return notFound(c);
      const day = file.snapshotAt.toISOString().slice(0, 10);
      c.header("Content-Type", "application/zip");
      c.header("Content-Length", String(file.bytes));
      c.header(
        "Content-Disposition",
        `attachment; filename="hum-full-export-${day}.zip"`,
      );
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.body(file.body, 200);
    },
    company,
  );
}
