import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type { LabourView, Role } from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// The session check can name a site, and then says how much of its labour cost
// this reader may see (#1730). It says nothing else, and isn't activity.

const HEADER = "x-hum-labour";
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
    assert.equal(await labour("Manager"), "none");
  });

  it("can't be used to find a site", async () => {
    await openLabour(true);
    const all = async (id: string) =>
      [
        ...(await check("Supervisor", `?site=${encodeURIComponent(id)}`)),
      ].sort();
    const unknown = await all(randomUUID());
    assert.deepEqual(unknown.find(([name]) => name === HEADER)?.[1], "none");
    for (const id of [theirs, "", "nope", `${site}'`, "x".repeat(3000)])
      assert.deepEqual(await all(id), unknown, id.slice(0, 40));
  });

  it("is as it was when it names no site", async () => {
    assert.equal(await labour("Admin", ""), null);
    const view = await h.app.request(
      `/api/session/status?view=1&site=${site}`,
      { headers: h.bearer(tokens.get("Admin") ?? "") },
    );
    assert.equal(view.status, 200);
    assert.equal(view.headers.get(HEADER), null);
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
    assert.equal(await labour("Supervisor"), "cost");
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
