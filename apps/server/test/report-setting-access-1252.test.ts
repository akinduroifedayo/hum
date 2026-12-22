import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { lockPerson } from "../src/people.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const SETTINGS = [
  {
    name: "Backlog limits",
    method: "PATCH",
    path: "backlog-limits",
    column: "backlog_count_limit",
    body: { count: 20 },
    answer: { count: 20, hours: null },
    value: 20,
  },
  {
    name: "PM compliance target",
    method: "PUT",
    path: "pm-compliance-target",
    column: "pm_compliance_target",
    body: { target_percent: 95 },
    answer: { target_percent: 95 },
    value: 95,
  },
] as const;
type Setting = (typeof SETTINGS)[number];

const LOSSES: {
  name: string;
  roles: Role[];
  status: number;
  error: string;
}[] = [
  {
    name: "the Admin role",
    roles: ["Viewer"],
    status: 403,
    error: "role_refused",
  },
  { name: "every role", roles: [], status: 404, error: "not_found" },
];

let h: SyncHarness;
let owner: string;
let people = 0;

before(async () => {
  h = await startSyncHarness();
  owner = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

async function call(
  token: string,
  method: string,
  path: string,
  body: unknown,
) {
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}
type Answer = Awaited<ReturnType<typeof call>>;

async function siteAdmin() {
  const id = await h.person(`Sample Admin ${++people}`);
  const { token } = await h.signIn(id);
  const site = (await h.createSite(`Example Bottling ${people}`, [])).id;
  const member = await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: id,
      roles: ["Admin"],
    }),
  );
  return { id, token, site, member: member.id };
}
type SiteAdmin = Awaited<ReturnType<typeof siteAdmin>>;

const save = (who: SiteAdmin, setting: Setting) =>
  call(
    who.token,
    setting.method,
    `/api/sites/${who.site}/${setting.path}`,
    setting.body,
  );

async function changeRoles(who: SiteAdmin, roles: Role[]) {
  const res = await call(owner, "PATCH", `/api/people/${who.id}/roles`, {
    scope: "site",
    site_id: who.site,
    roles,
    from: ["Admin"],
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
}

async function stored(site: string, { column }: Setting) {
  const { rows } = await h.pool.query<{ value: number | null }>(
    `SELECT ${column} AS value FROM site WHERE id = $1`,
    [site],
  );
  return rows[0]?.value;
}

const edits = async (site: string) =>
  (
    await h.pool.query<{ by: string; role: string | null }>(
      `SELECT created_by AS by, actor_role AS role FROM audit_entry
       WHERE table_name = 'site' AND record_id = $1 AND action = 'update'
       ORDER BY id`,
      [site],
    )
  ).rows;

async function untilBlocked(holder: number, pending: Promise<Answer>) {
  let answered = false;
  const settle = () => {
    answered = true;
  };
  pending.then(settle, settle);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { rowCount } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))`,
      [holder],
    );
    if (rowCount) return;
    assert.equal(answered, false, "the save answered without waiting");
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail("the save never waited for the lock");
}

async function saveWhileHeld(
  who: SiteAdmin,
  setting: Setting,
  hold: (tx: ActorTx) => Promise<unknown>,
  whileWaiting: () => Promise<unknown> = async () => {},
): Promise<Answer> {
  const pending: Promise<Answer>[] = [];
  const { saving } = await withActor(h.appPool, h.admin, async (tx) => {
    await hold(tx);
    const { rows } = await tx.client.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    );
    const holder = rows[0]?.pid;
    assert.ok(holder);
    const saving = save(who, setting);
    pending.push(saving);
    await untilBlocked(holder, saving);
    await whileWaiting();
    return { saving };
  }).finally(() => Promise.allSettled(pending));
  return saving;
}

const holdSite = (site: string) => (tx: ActorTx) =>
  tx.client.query("SELECT 1 FROM site WHERE id = $1 FOR NO KEY UPDATE", [site]);

for (const setting of SETTINGS)
  describe(setting.name, () => {
    for (const { name, roles, status, error } of LOSSES)
      it(`refuses a save whose caller loses ${name} while it waits for the site`, async () => {
        const who = await siteAdmin();
        const res = await saveWhileHeld(who, setting, holdSite(who.site), () =>
          changeRoles(who, roles),
        );
        assert.deepEqual(res, { status, data: { error } });
        assert.equal(await stored(who.site, setting), null);
        assert.deepEqual(await edits(who.site), []);
      });

    it("waits for a role change in progress, then refuses the caller it demoted", async () => {
      const who = await siteAdmin();
      const res = await saveWhileHeld(who, setting, async (tx) => {
        await lockPerson(tx, who.id);
        await updateRecord(tx, "site_member", who.member, {
          roles: ["Viewer"],
        });
      });
      assert.deepEqual(res, { status: 403, data: { error: "role_refused" } });
      assert.equal(await stored(who.site, setting), null);
      assert.deepEqual(await edits(who.site), []);
    });

    it("saves and audits a waiting edit once when the caller stays an Admin", async () => {
      const who = await siteAdmin();
      const other = await siteAdmin();
      const res = await saveWhileHeld(who, setting, holdSite(who.site), () =>
        changeRoles(other, ["Viewer"]),
      );
      assert.deepEqual(res, { status: 200, data: setting.answer });
      assert.equal(await stored(who.site, setting), setting.value);
      assert.deepEqual(await edits(who.site), [{ by: who.id, role: "Admin" }]);
    });
  });
