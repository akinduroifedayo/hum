import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type { LabourView, Role } from "@hum/session";
import pg from "pg";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// The session check can name a site, and then says how much of its labour cost
// this reader may see, or that they can't have Cost there at all (#1730). It
// says nothing else, and isn't activity.

const HEADER = "x-hum-labour";
const STAMP = "x-hum-cost-access";
const ROLES = [
  "Manager",
  "Supervisor",
  "Planner",
  "Technician",
  "Storekeeper",
  "Viewer",
] as const satisfies readonly Role[];
let h: SyncHarness;
let site = "";
let theirs = "";
let removed = "";
const tokens = new Map<string, string>();
const members = new Map<string, string>();

before(async () => {
  h = await startSyncHarness();
  const owner = await h.person("Example Check Owner");
  const made = await h.createSite("Example Check Plant", [owner], ["Admin"]);
  site = made.id;
  tokens.set("Admin", (await h.signIn(owner)).token);
  for (const role of ROLES) {
    const person_id = await h.person(`Example Check ${role}`);
    await withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
      members.set(role, id);
    });
    tokens.set(role, (await h.signIn(person_id)).token);
  }
  const other = await h.person("Example Other Owner");
  theirs = (await h.createSite("Example Other Plant", [other], ["Admin"])).id;
  const supervisor = await h.person("Example Check Leaver");
  tokens.set("Leaver", (await h.signIn(supervisor)).token);
  removed = (
    await h.createSite("Example Old Plant", [supervisor], ["Supervisor"])
  ).id;
  await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "site", removed));
});
after(() => h?.close());

const check = async (who: string, query = `?site=${site}`) => {
  const answer = await h.app.request(`/api/session/status${query}`, {
    headers: h.bearer(tokens.get(who) ?? ""),
  });
  assert.equal(answer.status, 204, `${who} ${query}`);
  assert.equal(await answer.text(), "");
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.equal(answer.headers.get("set-cookie"), null);
  return answer.headers;
};
const labour = async (who: string, query?: string) =>
  (await check(who, query)).get(HEADER);
async function openLabour(labour_cost_open: boolean) {
  const at = `/api/sites/${site}/labour`;
  const headers = {
    ...h.bearer(tokens.get("Admin") ?? ""),
    "content-type": "application/json",
    origin: "https://hum.example.test",
  };
  const { setting } = (await (await h.app.request(at, { headers })).json()) as {
    setting: {
      version: number;
      categories: {
        key: string;
        name: string;
        multiplier: string;
        retired_at: string | null;
      }[];
    };
  };
  const saved = await h.app.request(at, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      version: setting.version,
      labour_cost_open,
      categories: setting.categories.map(
        ({ key, name, multiplier, retired_at }) => ({
          key,
          name,
          multiplier,
          retired: retired_at !== null,
        }),
      ),
    }),
  });
  assert.equal(saved.status, 200, await saved.text());
}

describe("the session check at a site", () => {
  it("says what each role sees, with the setting closed, open and closed again", async () => {
    const roles = ["Admin", ...ROLES];
    const seen = async () =>
      Object.fromEntries(
        await Promise.all(roles.map(async (r) => [r, await labour(r)])),
      ) as Record<string, LabourView>;
    const shut = {
      Admin: "missing_rates",
      Manager: "cost",
      Supervisor: "none",
      Planner: "none",
      Technician: "none",
      Storekeeper: "none",
      Viewer: "none",
    };
    assert.deepEqual(await seen(), shut);
    await openLabour(true);
    assert.deepEqual(
      await seen(),
      Object.fromEntries(
        Object.entries(shut).map(([r, v]) => [r, v === "none" ? "cost" : v]),
      ),
    );
    // The same word the Cost page acts on.
    for (const role of roles) {
      const page = (await (
        await h.app.request(`/api/sites/${site}/cost-report`, {
          headers: h.bearer(tokens.get(role) ?? ""),
        })
      ).json()) as {
        current: { excludes_labour: boolean; states_missing_rates?: boolean };
      };
      assert.equal(
        await labour(role),
        page.current.excludes_labour
          ? "none"
          : page.current.states_missing_rates
            ? "missing_rates"
            : "cost",
      );
    }
    await openLabour(false);
    assert.deepEqual(await seen(), shut);
  });

  it("follows a role, and then access, being taken away", async () => {
    const id = members.get("Manager") ?? "";
    const change = (change: Record<string, unknown>) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", id, change),
      );
    await change({ roles: ["Supervisor"] });
    assert.equal(await labour("Manager"), "none");
    await change({ roles: ["Manager"] });
    assert.equal(await labour("Manager"), "cost");
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", id),
    );
    assert.equal(await labour("Manager"), "refused");
  });

  it("can't be used to find a site", async () => {
    await openLabour(true);
    // What Hum asks its database must not tell them apart either.
    const all = async (id: string, who = "Leaver") => {
      const sql: string[] = [];
      const { query } = pg.Client.prototype;
      pg.Client.prototype.query = function (this: pg.Client, ...args: never[]) {
        const [first] = args as unknown[];
        sql.push(typeof first === "string" ? first : JSON.stringify(first));
        return (query as (...a: never[]) => unknown).apply(this, args);
      } as typeof query;
      try {
        const headers = await check(who, `?site=${encodeURIComponent(id)}`);
        return { headers: [...headers].sort(), sql };
      } finally {
        pg.Client.prototype.query = query;
      }
    };
    await all(randomUUID());
    const unknown = await all(randomUUID());
    assert.deepEqual(new Map(unknown.headers).get(HEADER), "refused");
    assert.equal(new Map(unknown.headers).get(STAMP), undefined);
    assert.ok(unknown.sql.length > 2, "the lookup was seen");
    for (const id of [
      theirs,
      removed,
      site,
      "",
      "nope",
      `${site}'`,
      "x".repeat(3000),
    ])
      assert.deepEqual(await all(id), unknown, id.slice(0, 40));
  });

  it("refuses whoever the Cost page refuses, and nobody else", async () => {
    const who = await h.person("Example Check Requester");
    tokens.set("Requester", (await h.signIn(who)).token);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: who,
        roles: ["Requester"],
      }),
    );
    for (const role of [...tokens.keys()])
      for (const id of [site, theirs, removed, randomUUID(), "nope"]) {
        const page = await h.app.request(`/api/sites/${id}/cost-report`, {
          headers: h.bearer(tokens.get(role) ?? ""),
        });
        const said = (await labour(role, `?site=${id}`)) === "refused";
        assert.equal(said, page.status === 404, `${role} ${page.status}`);
        assert.ok(said || page.status === 200);
      }
    assert.equal(await labour("Requester"), "refused");
  });

  it("marks the access each answer was given under, the same for a check and a read", async () => {
    const mark = async (who: string) => (await check(who)).get(STAMP);
    const read = async (who: string, headers: Record<string, string> = {}) =>
      (
        await h.app.request(`/api/sites/${site}/cost-report?compare=none`, {
          headers: { ...h.bearer(tokens.get(who) ?? ""), ...headers },
        })
      ).headers;
    const seen = new Set<string>();
    /** The mark now, which must be one never seen before. */
    const fresh = async (who: string) => {
      const now = (await mark(who)) ?? "";
      assert.match(now, /^[0-9a-f]{32}$/);
      assert.equal(seen.has(now), false, `${who} had this mark before`);
      seen.add(now);
      assert.equal(await mark(who), now, "asking changes nothing");
      assert.equal((await read(who, { [STAMP]: "1" })).get(STAMP), now);
      return now;
    };
    await openLabour(false);
    await fresh("Planner");
    const admin = await fresh("Admin");
    await fresh("Supervisor");
    assert.equal((await read("Supervisor")).get(STAMP), null, "only if asked");

    // Closed again after being open: the labour is as it was, the mark isn't.
    await openLabour(true);
    await fresh("Supervisor");
    await openLabour(false);
    await fresh("Supervisor");
    assert.equal(await mark("Admin"), admin, "it can't change an Admin's");

    const planner = await fresh("Planner");
    const id = members.get("Supervisor") ?? "";
    const as = (roles: string[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", id, { roles }),
      );
    await as(["Technician"]);
    await fresh("Supervisor");
    await as(["Supervisor"]);
    await fresh("Supervisor");
    const { person_id, site_id } = (
      await h.pool.query<{ person_id: string; site_id: string }>(
        "SELECT person_id, site_id FROM site_member WHERE id = $1",
        [id],
      )
    ).rows[0] as { person_id: string; site_id: string };
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", id),
    );
    assert.equal(await mark("Supervisor"), null);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id,
        person_id,
        roles: ["Supervisor"],
      }),
    );
    await fresh("Supervisor");

    // Nothing else about them or the site moves it.
    const was = await mark("Supervisor");
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "person", person_id, { name: "Example Renamed" });
      await updateRecord(tx, "site", site, { name: "Example Renamed Plant" });
      await updateRecord(tx, "person", person_id, {
        name: "Example Check Supervisor",
      });
    });
    assert.equal(await mark("Supervisor"), was);
    assert.equal(await mark("Planner"), planner, "nor anyone else's");

    // A company role is access too, given and taken back.
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", person_id, { company_role: "Viewer" }),
    );
    await fresh("Supervisor");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", person_id, { company_role: null }),
    );
    await fresh("Supervisor");
  });

  it("is as it was when it names no site", async () => {
    assert.equal(await labour("Admin", ""), null);
    const view = await h.app.request(
      `/api/session/status?view=1&site=${site}`,
      { headers: h.bearer(tokens.get("Admin") ?? "") },
    );
    assert.equal(view.status, 200);
    assert.equal(view.headers.get(HEADER), null);
    for (const headers of [await check("Admin", ""), view.headers])
      assert.equal(headers.get(STAMP), null);
  });

  it("isn't activity, and still says when the session is over", async () => {
    const seen = async () =>
      (
        await h.pool.query<{ at: Date }>(
          `SELECT max(last_seen_at) AS at FROM auth_session WHERE person_id =
             (SELECT id FROM person WHERE name = 'Example Check Supervisor')`,
        )
      ).rows[0]?.at.getTime();
    const age = (interval: string) =>
      withActor(h.pool, "test:clock", (tx) =>
        tx.client.query(
          `UPDATE auth_session SET last_seen_at = now() - $1::interval WHERE person_id =
             (SELECT id FROM person WHERE name = 'Example Check Supervisor')`,
          [interval],
        ),
      );
    await age("10 minutes");
    const was = await seen();
    assert.equal(await labour("Supervisor"), "none");
    assert.equal(await seen(), was);
    await age("400 days");
    const over = await h.app.request(`/api/session/status?site=${site}`, {
      headers: h.bearer(tokens.get("Supervisor") ?? ""),
    });
    assert.equal(over.status, 401);
    assert.equal(over.headers.get(HEADER), null);
    const nobody = await h.app.request(`/api/session/status?site=${site}`);
    assert.equal(nobody.status, 401);
    assert.equal(nobody.headers.get(HEADER), null);
  });
});
