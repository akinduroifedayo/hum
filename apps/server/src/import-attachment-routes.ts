import type { Pool } from "pg";
import {
  cancelStage,
  StageFailure,
  uploadAttachment,
} from "./import-attachment-stage.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountAttachmentRoutes(gate: RouteGate, pool: Pool) {
  gate.put(
    "/api/sites/:siteId/imports/attachments/:id",
    async (c, { actor, siteId }) => {
      c.header("Cache-Control", "no-store");
      const name = c.req.header("x-file-name");
      const zip = c.req.header("x-attachment-kind") === "zip";
      if (zip === (name !== undefined))
        return c.json({ error: "bad_request" }, 400);
      try {
        const result = await uploadAttachment(
          pool,
          actor,
          siteId,
          c.req.param("id") ?? "",
          name === undefined ? null : decodeURIComponent(name),
          c.req.raw,
        );
        return c.json(result, 201);
      } catch (e) {
        if (e instanceof URIError) return c.json({ error: "bad_request" }, 400);
        if (e instanceof StageFailure)
          return c.json({ error: "attachment" }, e.status);
        throw e;
      }
    },
  );
  gate.post(
    "/api/sites/:siteId/imports/attachments/:id/cancel",
    async (c, { actor, siteId }) => {
      try {
        await cancelStage(pool, actor, siteId, c.req.param("id") ?? "");
        return c.json({ ok: true });
      } catch (e) {
        if (e instanceof StageFailure)
          return c.json({ error: "attachment" }, e.status);
        throw e;
      }
    },
  );
}
