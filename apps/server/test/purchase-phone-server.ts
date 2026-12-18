// Run manually on loopback only. SIGUSR2 changes the disposable buyer's role.
import assert from "node:assert/strict";
import { serve } from "@hono/node-server";
import { updateRecord, withActor } from "@hum/db";
import { purchasePhoneData } from "./purchase-phone-data.ts";

assert.ok(!process.env.DATABASE_URL);
const { h, buyer, site, fixture } = await purchasePhoneData();
try {
  const { token } = await h.signIn(buyer);
  const member = await h.pool.query(
    "select id from site_member where site_id=$1 and person_id=$2",
    [site.id, buyer],
  );
  assert.equal(member.rowCount, 1);
  let allowed = true,
    claimed = false;
  process.on("SIGUSR2", async () => {
    const roles = allowed ? ["Technician"] : ["Storekeeper", "Manager"];
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0].id, { roles }),
    );
    allowed = !allowed;
    console.log("ROLE", roles.join(","));
  });
  const api = serve(
    {
      hostname: "127.0.0.1",
      port: 5186,
      fetch: async (req) => {
        const path = new URL(req.url).pathname;
        if (
          path === "/fixture" &&
          req.method === "POST" &&
          !claimed &&
          !req.headers.has("origin") &&
          req.headers.get("x-hum-phone") === "1110"
        ) {
          claimed = true;
          return Response.json(
            {
              token,
              personId: buyer,
              siteId: site.id,
              binId: fixture.placement.id,
              jobId: fixture.job.id,
              offer: fixture.first.id,
            },
            { headers: { "cache-control": "no-store" } },
          );
        }
        if (req.headers.get("authorization") !== "Bearer " + token)
          return new Response(null, { status: 401 });
        const response = await h.app.fetch(req);
        if (path.includes("purchase-requests") || path === "/api/session")
          console.log(req.method, path, response.status);
        return response;
      },
    },
    () => console.log("READY"),
  );
  await new Promise<void>((resolve) =>
    process.once("SIGTERM", () => {
      api.close(() => resolve());
      if ("closeAllConnections" in api) api.closeAllConnections();
    }),
  );
} finally {
  await h.close();
}
