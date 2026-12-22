import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  monitorPath,
  openingBacklogView,
  parseMonitorAnswer,
  parseShortageReading,
  type Role,
  shortagesPath,
} from "@hum/session";
import { parseSitePerformance } from "@hum/session/site-performance";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const NONE = openingBacklogView.filters;

let h: SyncHarness;
let site = "";
let elsewhere = "";

before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Example Duties", [])).id;
  elsewhere = (await h.createSite("Example Elsewhere", [])).id;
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
    id: person,
    performance: (at = site) => get(`/api/sites/${at}/performance`),
    shortages: (at = site) => get(shortagesPath(at)),
    crew: (at = site) => get(monitorPath(at, "crew", NONE)),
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
async function supervisedCrews(res: Response) {
  assert.equal(res.status, 200);
  const { data } = parseMonitorAnswer("crew", await res.json(), {
    site,
    filters: NONE,
  });
  return data.supervised.map(({ name }) => name);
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

it("answers crew and shortages by the roles held now, each losing only its own", async () => {
  const person = await member("Sample Crew Stores", [
    "Supervisor",
    "Storekeeper",
  ]);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_crew", {
      site_id: site,
      name: "Example Crew",
      member_ids: JSON.stringify([person.id]),
    }),
  );
  assert.deepEqual(await supervisedCrews(await person.crew()), [
    "Example Crew",
  ]);
  await readsShortages(await person.shortages());

  await person.setRoles(["Supervisor"]);
  assert.deepEqual(await supervisedCrews(await person.crew()), [
    "Example Crew",
  ]);
  await refuses(await person.shortages(), 403, "role_refused");

  await person.setRoles(["Storekeeper"]);
  assert.deepEqual(await supervisedCrews(await person.crew()), []);
  await readsShortages(await person.shortages());
});

it("answers nothing at a site the person doesn't belong to", async () => {
  const person = await member("Sample One Site", [
    "Manager",
    "Storekeeper",
    "Supervisor",
  ]);
  for (const read of [person.performance, person.shortages, person.crew])
    await refuses(await read(elsewhere), 404, "not_found");
});

it("tells a Requester nothing about any of them", async () => {
  const person = await member("Sample Requester", ["Requester"]);
  for (const read of [person.performance, person.shortages, person.crew])
    await refuses(await read(), 404, "not_found");
});
