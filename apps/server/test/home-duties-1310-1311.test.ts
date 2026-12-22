import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { parseShortageReading, type Role, shortagesPath } from "@hum/session";
import { parseSitePerformance } from "@hum/session/site-performance";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let site = "";

before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Example Duties", [])).id;
});
after(() => h?.close());

async function member(name: string, roles: Role[]) {
  const person = await h.person(name);
  const { id } = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles,
    }),
  );
  const { token } = await h.signIn(person);
  const get = (path: string) =>
    h.app.request(path, { headers: h.bearer(token) });
  return {
    performance: () => get(`/api/sites/${site}/performance`),
    shortages: () => get(shortagesPath(site)),
    setRoles: (next: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", id, { roles: next }),
      ),
  };
}

async function readsPerformance(res: Response) {
  assert.equal(res.status, 200);
  assert.equal(parseSitePerformance(await res.json()).site_id, site);
}
async function readsShortages(res: Response) {
  assert.equal(res.status, 200);
  assert.equal(parseShortageReading(await res.json(), site).site_id, site);
}
async function refuses(res: Response, status: number, error: string) {
  assert.deepEqual([res.status, await res.json()], [status, { error }]);
}

it("answers a Manager or Viewer with performance and refuses them shortages", async () => {
  for (const role of ["Manager", "Viewer"] as const) {
    const person = await member(`Sample ${role}`, [role]);
    await readsPerformance(await person.performance());
    await refuses(await person.shortages(), 403, "role_refused");
  }
});

it("answers both to someone who holds both roles, until the Storekeeper role goes", async () => {
  const person = await member("Sample Both", ["Manager", "Storekeeper"]);
  await readsPerformance(await person.performance());
  await readsShortages(await person.shortages());

  await person.setRoles(["Manager"]);
  await readsPerformance(await person.performance());
  await refuses(await person.shortages(), 403, "role_refused");
});

it("tells a Requester nothing about either", async () => {
  const person = await member("Sample Requester", ["Requester"]);
  await refuses(await person.performance(), 404, "not_found");
  await refuses(await person.shortages(), 404, "not_found");
});
