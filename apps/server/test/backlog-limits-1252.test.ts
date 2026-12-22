import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogLimits,
  backlogJudgement,
  parseBacklog,
  type Role,
} from "@hum/session";
import { columnName, showValue } from "../src/audit-columns.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Who = Role | "Outsider";
const MEMBERS: Role[] = [
  "Admin",
  "Manager",
  "Planner",
  "Supervisor",
  "Team lead",
  "Technician",
  "Storekeeper",
  "Viewer",
  "Requester",
];
const NONE: BacklogLimits = { count: null, hours: null };

let h: SyncHarness;
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

const pathOf = (site: string) => `/api/sites/${site}/backlog-limits`;
const save = (site: string, body: unknown, who: Who = "Admin") =>
  call(who, "PATCH", pathOf(site), body);

async function saved(site: string) {
  const res = await call("Viewer", "GET", pathOf(site));
  assert.equal(res.status, 200);
  return res.data;
}

async function newSite(name: string) {
  const site = (await h.createSite(name, [], ["Viewer"])).id;
  await withActor(h.appPool, h.admin, async (tx) => {
    for (const role of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(role),
        roles: [role],
      });
  });
  return site;
}

const trail = async (site: string) =>
  (
    await h.pool.query<{
      by: string;
      at: Date;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>(
      `SELECT created_by AS by, created_at AS at, before_value AS before,
         after_value AS after
       FROM audit_entry
       WHERE table_name = 'site' AND record_id = $1 AND action = 'update'
       ORDER BY id`,
      [site],
    )
  ).rows;

before(async () => {
  h = await startSyncHarness();
  for (const who of [...MEMBERS, "Outsider"] as Who[]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("an Admin sets, changes and clears each limit without touching the other", async () => {
  const site = await newSite("Example Bottling 1");
  assert.deepEqual(await saved(site), NONE);
  for (const [body, limits] of [
    [{ count: 20 }, { count: 20, hours: null }],
    [{ hours: 150.1 }, { count: 20, hours: 150.1 }],
    [{ count: 25 }, { count: 25, hours: 150.1 }],
    [{ hours: null }, { count: 25, hours: null }],
    [
      { count: null, hours: 40 },
      { count: null, hours: 40 },
    ],
    [{ hours: null }, NONE],
  ] as const) {
    assert.deepEqual(await save(site, body), { status: 200, data: limits });
    assert.deepEqual(await saved(site), limits);
  }
});

it("stores a million, and the largest limit each column holds, exactly", async () => {
  const site = await newSite("Example Bottling 8");
  for (const limits of [
    { count: 1_000_000, hours: 1_000_000 },
    { count: 2_147_483_647, hours: 99_999_999_999_999.9 },
  ]) {
    assert.deepEqual(await save(site, limits), { status: 200, data: limits });
    assert.deepEqual(await saved(site), limits);
  }
});

it("keeps both when two Admins save different limits at once", async () => {
  const site = await newSite("Example Bottling 2");
  await Promise.all([save(site, { count: 20 }), save(site, { hours: 150 })]);
  assert.deepEqual(await saved(site), { count: 20, hours: 150 });
});

it("refuses a limit it can't use, says why and changes neither", async () => {
  const site = await newSite("Example Bottling 3");
  await save(site, { count: 20, hours: 150 });
  for (const [body, field, problem] of [
    [{ count: 0 }, "count", "not_above_zero"],
    [{ count: -1 }, "count", "not_above_zero"],
    [{ count: 1.5 }, "count", "not_whole"],
    [{ count: "20" }, "count", "not_whole"],
    [{ count: 2_147_483_648 }, "count", "too_high"],
    [{ hours: 100_000_000_000_000 }, "hours", "too_high"],
    [{ hours: 0 }, "hours", "not_above_zero"],
    [{ hours: -0.5 }, "hours", "not_above_zero"],
    [{ hours: 150.04 }, "hours", "not_one_decimal"],
    [{ count: 30, hours: 0 }, "hours", "not_above_zero"],
    [{}, "limits", "missing"],
    [[], "limits", "missing"],
  ] as const)
    assert.deepEqual(
      await save(site, body),
      { status: 400, data: { error: "bad_request", field, problem } },
      JSON.stringify(body),
    );
  assert.deepEqual(await saved(site), { count: 20, hours: 150 });
});

it("lets only an Admin change a limit, and only site readers see one", async () => {
  const site = await newSite("Example Bottling 4");
  await save(site, { count: 20 });
  for (const who of MEMBERS) {
    if (who === "Admin") continue;
    const reads = who !== "Requester";
    assert.deepEqual(
      await save(site, { count: 5 }, who),
      reads
        ? { status: 403, data: { error: "role_refused" } }
        : { status: 404, data: { error: "not_found" } },
      who,
    );
    assert.equal(
      (await call(who, "GET", pathOf(site))).status,
      reads ? 200 : 404,
      who,
    );
  }
  assert.equal((await save(site, { count: 5 }, "Outsider")).status, 404);
  assert.equal((await call("Outsider", "GET", pathOf(site))).status, 404);
  assert.equal((await h.app.request(pathOf(site))).status, 401);
  assert.deepEqual(await saved(site), { count: 20, hours: null });

  await withActor(h.appPool, h.admin, async (tx) => {
    const member = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, person("Admin")],
    );
    await updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Viewer"],
    });
  });
  assert.equal((await save(site, { count: 5 })).status, 403);
});

it("audits who changed a limit, when, and its values before and after", async () => {
  const site = await newSite("Example Bottling 5");
  const start = Date.now();
  await save(site, { count: 20 });
  await save(site, { count: 20 });
  await save(site, { hours: 150.5 });
  await save(site, { count: null });
  const entries = await trail(site);
  assert.deepEqual(
    entries.map(({ by, before: was, after: now }) => [
      by,
      [was.backlog_count_limit, now.backlog_count_limit],
      [was.backlog_hours_limit, now.backlog_hours_limit],
    ]),
    [
      [person("Admin"), [null, 20], [null, null]],
      [person("Admin"), [20, 20], [null, 150.5]],
      [person("Admin"), [20, null], [150.5, 150.5]],
    ],
  );
  for (const { at } of entries) assert.ok(at.getTime() >= start - 1000);

  const words = (column: string, value: unknown) =>
    showValue("site", column, value, {
      names: new Map(),
      timeZone: "America/Chicago",
      entry: {},
      actor: { id: "", name: "" },
    });
  assert.equal(
    columnName("site", "backlog_count_limit"),
    "Backlog limit, work orders",
  );
  assert.equal(
    columnName("site", "backlog_hours_limit"),
    "Backlog limit, labour hours",
  );
  assert.equal(words("backlog_count_limit", 20), "At most 20");
  assert.equal(words("backlog_hours_limit", 150), "At most 150.0 h");
  assert.equal(words("backlog_hours_limit", null), null);
});

it("reads the current limits with Backlog, and another site's never", async () => {
  const site = await newSite("Example Bottling 6");
  const other = await newSite("Example Bottling 7");
  await save(site, { count: 1, hours: 150.1 });
  await save(other, { count: 9 });
  const read = async () => {
    const res = await call("Viewer", "GET", `/api/sites/${site}/backlog`);
    assert.equal(res.status, 200);
    return parseBacklog(res.data);
  };
  const { orders, limits } = await read();
  assert.deepEqual(limits, { count: 1, hours: 150.1 });
  assert.deepEqual(backlogJudgement(orders, limits, "whole_site"), {
    count: { state: "on_target", limit: 1 },
    hours: { state: "on_target", limit: 150.1 },
    lead: null,
  });
  await save(site, { count: null, hours: null });
  assert.deepEqual((await read()).limits, NONE);
});
