import type { Context, Hono } from "hono";
import type { TransferView } from "./part-transfer-data.ts";
import {
  isTransferObject,
  parseTransferCommand,
  transferId,
  transferRate,
  transferTime,
} from "./part-transfer-input.ts";
import {
  type PartTransfersService,
  type TransferError,
  transferErrorStatus,
} from "./part-transfers.ts";

const root = "/api/sites/:siteId/part-transfers";

function send(
  c: Context,
  result: TransferView | TransferError | { transfers: TransferView[] },
  status: 200 | 201 = 200,
) {
  return "error" in result
    ? c.json(result, transferErrorStatus[result.error])
    : c.json(result, status);
}

function bad(c: Context) {
  return c.json({ error: "bad_request" }, 400);
}

export function mountPartTransferRoutes(
  app: Hono,
  service: PartTransfersService,
  identifyPerson: (c: Context) => Promise<string | Response>,
) {
  function handler(
    run: (
      c: Context,
      person: string,
      site: string,
      id: string | null,
    ) => Promise<Response>,
  ) {
    return async (c: Context) => {
      c.header("Cache-Control", "no-store");
      const person = await identifyPerson(c);
      if (typeof person !== "string") return person;
      const site = transferId(c.req.param("siteId"));
      const param = c.req.param("id");
      const id = transferId(param);
      if (!site || (param !== undefined && !id))
        return c.json({ error: "not_found" }, 404);
      return run(c, person, site, id);
    };
  }

  app.get(
    root,
    handler(async (c, person, site) => {
      const param = c.req.query("part_id");
      const part = transferId(param);
      if (param !== undefined && !part) return bad(c);
      return send(c, await service.list(person, site, null, part));
    }),
  );
  app.get(
    `${root}/:id`,
    handler(async (c, person, site, id) =>
      send(c, await service.list(person, site, id, null)),
    ),
  );
  app.post(
    root,
    handler(async (c, person, site) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!isTransferObject(body)) return bad(c);
      const { id: rawId, made_at, ...fields } = body;
      const id = transferId(rawId);
      const madeAt = transferTime(made_at);
      const command = parseTransferCommand({
        ...fields,
        kind: "dispatch_part_transfer",
      });
      if (
        "kind" in fields ||
        !id ||
        !command ||
        (made_at !== undefined && !madeAt)
      )
        return bad(c);
      return send(
        c,
        await service.move(person, site, id, id, command, madeAt),
        201,
      );
    }),
  );
  app.post(
    // i18n-ignore: Transfer API endpoint.
    `${root}/:id/rate`,
    handler(async (c, person, site, id) => {
      const body: unknown = await c.req.json().catch(() => null);
      const rate =
        isTransferObject(body) && Object.keys(body).length === 1
          ? transferRate(body.rate)
          : null;
      if (!id || rate === null) return bad(c);
      return send(c, await service.rate(person, site, id, rate));
    }),
  );
  app.post(
    // i18n-ignore: Transfer API endpoint.
    `${root}/:id/receive`,
    handler(async (c, person, site, id) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!isTransferObject(body)) return bad(c);
      const { change_id, made_at, ...fields } = body;
      const change = transferId(change_id);
      const madeAt = transferTime(made_at);
      const command = parseTransferCommand({
        ...fields,
        kind: "receive_part_transfer",
      });
      if (
        "kind" in fields ||
        !id ||
        !change ||
        !command ||
        (made_at !== undefined && !madeAt)
      )
        return bad(c);
      return send(
        c,
        await service.move(person, site, id, change, command, madeAt),
      );
    }),
  );
}
