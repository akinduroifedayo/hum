import type { Context } from "hono";
import type { Pool } from "pg";
import {
  AttachmentFailure,
  addAttachment,
  attachmentError,
  dropAttachments,
} from "./import-attachment-stage.ts";
import { importRefusal } from "./import-routes.ts";
import type { RouteGate } from "./route-gate.ts";

async function answering(c: Context, work: () => Promise<Response>) {
  c.header("Cache-Control", "no-store");
  try {
    return await work();
  } catch (e) {
    if (e instanceof AttachmentFailure)
      return importRefusal(c, attachmentError(e));
    throw e;
  }
}

/** The file a request names, or a refusal of one that names none. */
function named(c: Context) {
  try {
    return decodeURIComponent(c.req.header("x-file-name") ?? "");
  } catch {
    throw new AttachmentFailure("bad_request");
  }
}

function readFiles(body: unknown) {
  if (typeof body !== "object" || body === null || !("files" in body))
    return undefined;
  if (!Array.isArray(body.files)) throw new AttachmentFailure("bad_request");
  return body.files.map((file: unknown) => {
    const { path, zip } = Object(file);
    if (typeof path !== "string" || typeof zip !== "boolean")
      throw new AttachmentFailure("bad_request");
    return { path, zip };
  });
}

export function mountAttachmentRoutes(gate: RouteGate, pool: Pool) {
  gate.put(
    "/api/sites/:siteId/imports/attachments/:id",
    (c, { actor, siteId }) =>
      answering(c, async () => {
        const size = c.req.header("x-file-size");
        const sent = await addAttachment(
          pool,
          actor,
          siteId,
          c.req.param("id") ?? "",
          {
            path: named(c),
            zip: c.req.header("x-attachment-kind") === "zip",
            ...(size !== undefined && { declared: Number(size) }),
          },
          c.req.raw,
        );
        return c.json(sent, 201);
      }),
  );
  gate.post(
    "/api/sites/:siteId/imports/attachments/:id/cancel",
    (c, { actor, siteId }) =>
      answering(c, async () => {
        const files = readFiles(await c.req.json().catch(() => null));
        await dropAttachments(
          pool,
          actor,
          siteId,
          c.req.param("id") ?? "",
          files,
        );
        return c.json({ ok: true });
      }),
  );
}
