import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { sweepGuests } from "../src/auth.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Contractor guests (#176; Assets rule 8, Foundation rules 8 and 10).
// Sample: Kai Brandt of Northside Mechanical is invited by Priya Nair
// (Planner) to Lakeside Plant; Dana Reyes leads the work, Sam Kim
// supervises and closes it.

const PART = 64 * 1024;

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;

let h: SyncHarness;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();
let changes = 0;

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined
        ? {}
        : {
            "content-type": raw
              ? "application/octet-stream"
              : "application/json",
          }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: (type.includes("json") ? await res.json() : {}) as Answer,
  };
}

const as = (who: string) => tokens.get(who) ?? "";
const id = (who: string) => ids.get(who) as string;

const staff: Record<string, [string, Role]> = {
  Admin: ["Ana Admin", "Admin"],
  Planner: ["Priya Nair", "Planner"],
  Supervisor: ["Sam Kim", "Supervisor"],
  Dana: ["Dana Reyes", "Technician"],
};

interface Plant {
  id: string;
  asset: string;
  otherAsset: string;
}

async function plant(name: string): Promise<Plant> {
  const site = await h.createSite(name, [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const who of Object.keys(staff))
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id(who),
        roles: [staff[who]?.[1]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const store = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Boiler house",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
    const other = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Boiler B-1",
      location_id: store.id,
    });
    return { id: site.id, asset: asset.id, otherAsset: other.id };
  });
}

async function workOrder(site: Plant, asset = site.asset): Promise<string> {
  const made = await call(
    as("Planner"),
    "POST",
    `/api/sites/${site.id}/work-orders`,
    {
      asset_id: asset,
      location_id: null,
      title: "Realign conveyor drive",
      work_type: "corrective",
      urgency: "normal",
    },
  );
  assert.equal(made.status, 201);
  return made.body.work_order.id;
}

async function scheduled(woId: string): Promise<void> {
  await call(as("Planner"), "POST", `/api/work-orders/${woId}/plan`, {
    from: "approved",
  });
  await readyToSchedule(h.pool, id("Planner"), woId);
  const moved = await call(
    as("Planner"),
    "POST",
    `/api/work-orders/${woId}/schedule`,
    { from: "planned" },
  );
  assert.equal(moved.status, 200);
}

/** Invites a guest as the Planner and signs them in through their link. */
async function guest(
  site: Plant,
  name: string,
  endsOn = "2099-12-31",
): Promise<{ id: string; token: string }> {
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}@northside.example`;
  const invited = await call(
    as("Planner"),
    "POST",
    `/api/sites/${site.id}/guests`,
    { name, email, ends_on: endsOn },
  );
  assert.equal(invited.status, 201, JSON.stringify(invited.body));
  const used = await call("", "POST", `/api/links/${invited.body.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.equal(used.status, 200, JSON.stringify(used.body));
  return { id: invited.body.guest.id, token: used.body.token };
}

async function assign(woId: string, assignees: string[]) {
  return call(as("Planner"), "PATCH", `/api/work-orders/${woId}`, {
    lead_id: id("Dana"),
    assignee_ids: assignees,
  });
}

/** Scheduled, started and completed by Dana, its lead. */
async function toComplete(woId: string): Promise<void> {
  await scheduled(woId);
  for (const [kind, from] of [
    ["start", "scheduled"],
    ["complete", "in_progress"],
  ])
    assert.equal(
      (
        await call(as("Dana"), "POST", `/api/work-orders/${woId}/${kind}`, {
          from,
        })
      ).status,
      200,
    );
}

function push(token: string, change: Omit<Change, "change_id" | "base">) {
  return call(token, "POST", "/api/sync/push", {
    changes: [
      { change_id: `guest-${++changes}`, base: {}, ...change } as Change,
    ],
  }).then((r) => ({ ...r, receipt: r.body.receipts?.[0] as Receipt }));
}

async function pull(token: string, cursors: Record<string, string> = {}) {
  return call(token, "POST", "/api/sync/pull", { cursors });
}

function fileOf(bytes: Uint8Array) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return { bytes, parts, digest: mediaDigest(parts.map((p) => sha256(p))) };
}

function mediaChange(
  site: Plant,
  woId: string,
  file: ReturnType<typeof fileOf>,
  kind = "photo",
) {
  return {
    table: "media",
    record_id: randomUUID(),
    site_id: site.id,
    op: "create" as const,
    fields: {
      work_order_id: woId,
      kind,
      mime_type: kind === "photo" ? "image/jpeg" : "audio/mp4",
      byte_size: file.bytes.length,
      part_size: PART,
      part_count: file.parts.length,
      duration_ms: kind === "photo" ? null : 30_000,
      digest: file.digest,
    },
    made_at: new Date().toISOString(),
  };
}

async function upload(
  token: string,
  mediaId: string,
  file: ReturnType<typeof fileOf>,
) {
  let last: Awaited<ReturnType<typeof call>> | undefined;
  for (const [i, part] of file.parts.entries())
    last = await call(token, "PUT", `/api/media/${mediaId}/parts/${i}`, part, {
      "x-hum-part-sha256": createHash("sha256").update(part).digest("hex"),
    });
  return last;
}

before(async () => {
  h = await startSyncHarness();
  for (const [who, [name]] of Object.entries(staff)) {
    const person = await h.person(name);
    ids.set(who, person);
    tokens.set(who, (await h.signIn(person)).token);
  }
});

after(() => h.close());

describe("inviting a contractor guest (#176, PR #215)", () => {
  it("lets a Planner invite with a required end date, and keeps one person per email", async () => {
    const site = await plant("Invite Plant");
    const path = `/api/sites/${site.id}/guests`;
    const body = {
      name: "Kai Brandt",
      email: "kai@northside.example",
      ends_on: "2099-12-31",
    };
    assert.equal((await call(as("Dana"), "POST", path, body)).status, 403);
    const passed = await call(as("Planner"), "POST", path, {
      ...body,
      ends_on: "2000-01-01",
    });
    assert.deepEqual(passed.body, {
      error: "invalid",
      field: "ends_on",
      problem: "date_passed",
    });
    const blank = await call(as("Planner"), "POST", path, {
      ...body,
      ends_on: "",
    });
    assert.equal(blank.body.problem, "blank");

    const invited = await call(as("Planner"), "POST", path, body);
    assert.equal(invited.status, 201);
    assert.equal(invited.body.link.kind, "invite");
    assert.deepEqual(
      { ...invited.body.guest, id: undefined },
      {
        id: undefined,
        name: "Kai Brandt",
        access: "invited",
        ends_on: "2099-12-31",
        ended: null,
      },
    );

    // The same email again offers the guest to assign; a staff email names no one.
    const again = await call(as("Supervisor"), "POST", path, body);
    assert.equal(again.status, 409);
    assert.equal(again.body.guest.id, invited.body.guest.id);
    const staffEmail = await call(as("Planner"), "POST", path, {
      ...body,
      email: "dana.reyes@example.test",
    });
    assert.deepEqual(staffEmail.body, { error: "email_taken" });

    // Staff see the guest among the site's people, with no roles, to assign.
    const setup = await call(
      as("Dana"),
      "GET",
      `/api/sites/${site.id}/schedule-setup`,
    );
    assert.deepEqual(
      setup.body.people.find((p: Answer) => p.name === "Kai Brandt"),
      {
        id: invited.body.guest.id,
        name: "Kai Brandt",
        roles: [],
        active: true,
        guest: true,
      },
    );
    const staffPull = await pull(as("Dana"));
    const guestRow = staffPull.body.pages
      .find((p: Answer) => p.site_id === site.id)
      .rows.find((r: Answer) => r.table === "site_guest").row;
    assert.equal(guestRow.person_name, "Kai Brandt");
    assert.equal(guestRow.email, undefined);
    const listed = await call(as("Planner"), "GET", path);
    assert.deepEqual(
      listed.body.guests.map((g: Answer) => g.name),
      ["Kai Brandt"],
    );
    assert.equal((await call(as("Dana"), "GET", path)).status, 403);

    // A guest never gets a role, even from an Admin.
    for (const change of [
      {
        scope: "site",
        site_id: site.id,
        roles: ["Technician"],
        from: [],
      },
      { scope: "company", role: "Admin", from: null },
    ]) {
      const roles = await call(
        as("Admin"),
        "PATCH",
        `/api/people/${invited.body.guest.id}/roles`,
        change,
      );
      assert.equal(roles.status, 403);
      assert.deepEqual(roles.body, { error: "not_allowed" });
    }
  });
});

describe("what a guest sees (#176)", () => {
  it("opens an empty, scoped Today before any work is assigned", async () => {
    const site = await plant("Empty Plant");
    await workOrder(site);
    const kai = await guest(site, "Kai Empty");
    const view = await call(kai.token, "GET", "/api/session");
    assert.equal(view.status, 200);
    assert.deepEqual(view.body.guest, {
      site_id: site.id,
      ends_on: "2099-12-31",
    });
    assert.deepEqual(
      view.body.sites.map((s: Answer) => [s.id, s.roles]),
      [[site.id, []]],
    );
    assert.equal(view.body.company_role, null);

    const pulled = await pull(kai.token);
    assert.equal(pulled.status, 200);
    assert.deepEqual(pulled.body.sites, [site.id]);
    const tables = new Set(
      pulled.body.pages[0].rows.map((r: Answer) => r.table),
    );
    assert.deepEqual([...tables].sort(), [
      "site",
      "site_closeout_setting",
      "site_guest",
    ]);
  });

  it("reaches only the work orders assigned to them, through every list, id and pull", async () => {
    const site = await plant("Scope Plant");
    const mine = await workOrder(site);
    const theirs = await workOrder(site, site.otherAsset);
    const kai = await guest(site, "Kai Scope");
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `INSERT INTO site_labour_setting (site_id, categories, labour_cost_open)
         VALUES ($1, hum_default_time_categories(), true)`,
        [site.id],
      ),
    );

    // A guest joins as another assigned person, never as the lead.
    const asLead = await call(
      as("Planner"),
      "PATCH",
      `/api/work-orders/${mine}`,
      {
        lead_id: kai.id,
      },
    );
    assert.equal(asLead.status, 409);
    assert.equal((await assign(mine, [kai.id])).status, 200);

    const today = await call(kai.token, "GET", "/api/guest/work-orders");
    assert.deepEqual(
      today.body.work_orders.map((w: Answer) => [w.id, w.place]),
      [[mine, "Case Packer CP-04"]],
    );
    const staffToday = await call(
      as("Planner"),
      "GET",
      "/api/guest/work-orders",
    );
    assert.deepEqual(staffToday.body.work_orders, []);
    const detail = await call(kai.token, "GET", `/api/work-orders/${mine}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.work_order.lead_id, null);
    assert.deepEqual(detail.body.work_order.assignee_ids, [kai.id]);
    assert.deepEqual(detail.body.events, []);

    for (const path of [
      `/api/work-orders/${theirs}`,
      `/api/sites/${site.id}/work-orders`,
      `/api/assets/${site.otherAsset}`,
      `/api/assets/${site.asset}`,
      `/api/sites/${site.id}/schedule-setup`,
      `/api/sites/${site.id}/audit`,
      `/api/sites/${site.id}/conflicts`,
      `/api/sites/${site.id}/guests`,
      `/api/sites/${site.id}/part-suggestions?q=be`,
      `/api/people?site=${site.id}`,
    ]) {
      const res = await call(kai.token, "GET", path);
      assert.ok(
        [403, 404].includes(res.status),
        `${path} answered ${res.status}`,
      );
    }
    const sites = await call(kai.token, "GET", "/api/sites");
    assert.deepEqual(sites.body.sites ?? [], []);

    const pulled = await pull(kai.token);
    const rows = pulled.body.pages[0].rows as Answer[];
    const of = (table: string) =>
      rows.filter((r) => r.table === table).map((r) => r.row);
    assert.deepEqual(
      of("work_order").map((w) => w.id),
      [mine],
    );
    assert.equal(of("work_order")[0].lead_id, null);
    assert.deepEqual(
      of("asset").map((a) => a.id),
      [site.asset],
    );
    assert.equal(of("location").length, 1);
    assert.deepEqual(of("site_member"), []);
    assert.deepEqual(of("site_shift"), []);
    assert.deepEqual(of("site_labour_setting"), []);
    assert.deepEqual(of("work_order_event"), []);

    // Taking the work off them changes their view: the phone downloads again
    // and the work order leaves it.
    const cursor = pulled.body.pages[0].cursor;
    assert.equal((await assign(mine, [])).status, 200);
    const refused = await pull(kai.token, { [site.id]: cursor });
    assert.equal(refused.status, 400);
    assert.deepEqual(refused.body, {
      error: "cursor_refused",
      sites: [site.id],
    });
    const fresh = await pull(kai.token);
    assert.deepEqual(
      fresh.body.pages[0].rows.filter((r: Answer) => r.table === "work_order"),
      [],
    );
    assert.equal(
      (await call(kai.token, "GET", `/api/work-orders/${mine}`)).status,
      404,
    );
  });
});

describe("a guest's work on assigned work orders (#176)", () => {
  it("logs time, photos and recordings, types the close-out and completes, and nothing else", async () => {
    const site = await plant("Work Plant");
    const mine = await workOrder(site);
    const theirs = await workOrder(site, site.otherAsset);
    const kai = await guest(site, "Kai Work");
    await assign(mine, [kai.id]);
    await scheduled(mine);
    await scheduled(theirs);

    const start = (wo: string) =>
      push(kai.token, {
        table: "work_order",
        record_id: wo,
        site_id: site.id,
        op: "command",
        fields: { kind: "start", from: "scheduled" },
        made_at: new Date().toISOString(),
      });
    assert.equal((await start(theirs)).receipt.outcome, "refused");
    assert.equal((await start(mine)).receipt.outcome, "applied");

    const time = (wo: string) =>
      push(kai.token, {
        table: "work_order_time",
        record_id: randomUUID(),
        site_id: site.id,
        op: "create",
        fields: {
          work_order_id: wo,
          person_id: kai.id,
          kind: "start",
          started_at: new Date().toISOString(),
        },
        made_at: new Date().toISOString(),
      });
    assert.equal((await time(theirs)).receipt.outcome, "refused");
    assert.equal(
      (await time(mine)).receipt.outcome,
      "applied",
      JSON.stringify((await time(mine)).receipt),
    );
    const online = await call(
      kai.token,
      "POST",
      `/api/work-orders/${theirs}/time`,
      {
        kind: "start",
      },
    );
    assert.equal(online.status, 404);

    // Photos and recordings: on their work only, within the site's file limit.
    const photo = fileOf(randomBytes(PART + 10));
    const onTheirs = await push(kai.token, mediaChange(site, theirs, photo));
    assert.equal(onTheirs.receipt.outcome, "refused");
    const onMine = mediaChange(site, mine, photo);
    assert.equal((await push(kai.token, onMine)).receipt.outcome, "applied");
    const verified = await upload(kai.token, onMine.record_id, photo);
    assert.ok(verified?.body.verified_at);
    const content = await call(
      kai.token,
      "GET",
      `/api/media/${onMine.record_id}/content`,
    );
    assert.equal(content.status, 200);
    const tooBig = await push(kai.token, {
      ...mediaChange(site, mine, photo),
      fields: {
        ...mediaChange(site, mine, photo).fields,
        byte_size: 200 * 1024 * 1024,
        part_count: 3200,
      },
    });
    assert.equal(tooBig.receipt.outcome, "refused");

    // Someone else's file on other work stays out of reach; so does a
    // staff recording on their own work, which only its speaker plays.
    const staffPhoto = mediaChange(site, theirs, photo);
    await push(as("Dana"), staffPhoto);
    await upload(as("Dana"), staffPhoto.record_id, photo);
    assert.equal(
      (
        await call(
          kai.token,
          "GET",
          `/api/media/${staffPhoto.record_id}/content`,
        )
      ).status,
      404,
    );
    assert.equal(
      (await call(kai.token, "GET", `/api/media/${staffPhoto.record_id}/parts`))
        .status,
      404,
    );
    const staffNote = mediaChange(site, mine, photo, "recording");
    await push(as("Dana"), staffNote);
    await upload(as("Dana"), staffNote.record_id, photo);
    assert.equal(
      (
        await call(
          kai.token,
          "GET",
          `/api/media/${staffNote.record_id}/content`,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          kai.token,
          "POST",
          `/api/media/${staffNote.record_id}/delete`,
          {},
        )
      ).status,
      403,
    );

    // Hold and close are staff rows.
    const hold = await call(
      kai.token,
      "POST",
      `/api/work-orders/${mine}/hold`,
      {
        from: "in_progress",
        hold_id: randomUUID(),
        reason: "parts",
        note: null,
      },
    );
    assert.notEqual(hold.status, 200);

    // The site's close-out lists come with assigned work only, never as a
    // site setting.
    const lists = await call(
      kai.token,
      "GET",
      `/api/work-orders/${mine}/close-out-settings`,
    );
    assert.equal(lists.status, 200);
    assert.ok(lists.body.lists.corrective);
    for (const path of [
      `/api/work-orders/${theirs}/close-out-settings`,
      `/api/sites/${site.id}/close-out-settings`,
    ])
      assert.equal((await call(kai.token, "GET", path)).status, 404, path);
    assert.equal(
      (
        await call(
          as("Dana"),
          "GET",
          `/api/work-orders/${theirs}/close-out-settings`,
        )
      ).status,
      200,
    );

    const closeOut = await call(
      kai.token,
      "PATCH",
      `/api/work-orders/${mine}/close-out`,
      {
        note: "Belt realigned, tension set",
      },
    );
    assert.equal(closeOut.status, 200, JSON.stringify(closeOut.body));
    const done = await call(
      kai.token,
      "POST",
      `/api/work-orders/${mine}/complete`,
      {
        from: "in_progress",
      },
    );
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const close = await call(
      kai.token,
      "POST",
      `/api/work-orders/${mine}/close`,
      { from: "complete" },
    );
    assert.equal(close.status, 403);

    // Complete is not Closed: access stands until the work order closes.
    assert.equal((await call(kai.token, "GET", "/api/session")).status, 200);
    const detail = await call(kai.token, "GET", `/api/work-orders/${mine}`);
    assert.ok(detail.body.time.every((t: Answer) => t.person_id === kai.id));
  });
});

describe("when a guest's access ends (#176)", () => {
  it("ends when the last assigned work order is Closed, not Complete, as Hum, with every session", async () => {
    const site = await plant("Close Plant");
    const first = await workOrder(site);
    const last = await workOrder(site);
    const kai = await guest(site, "Kai Close");
    await assign(first, [kai.id]);
    await assign(last, [kai.id]);
    const finish = async (wo: string) => {
      await scheduled(wo);
      for (const [kind, from] of [
        ["start", "scheduled"],
        ["complete", "in_progress"],
      ])
        assert.equal(
          (
            await call(as("Dana"), "POST", `/api/work-orders/${wo}/${kind}`, {
              from,
            })
          ).status,
          200,
        );
      const closed = await call(
        as("Supervisor"),
        "POST",
        `/api/work-orders/${wo}/close`,
        { from: "complete" },
      );
      assert.equal(closed.status, 200, JSON.stringify(closed.body));
    };
    await finish(first);
    assert.equal((await call(kai.token, "GET", "/api/session")).status, 200);
    await finish(last);

    const gate = await call(kai.token, "GET", "/api/session");
    assert.equal(gate.status, 401);
    assert.deepEqual(gate.body, {
      error: "guest_access_ended",
      reason: "last_work_closed",
    });
    const status = await call(kai.token, "GET", "/api/session/status");
    assert.deepEqual(status.body, {
      error: "guest_access_ended",
      reason: "last_work_closed",
    });
    const person = await h.pool.query(
      "SELECT access_ended_by, access_generation FROM person WHERE id = $1",
      [kai.id],
    );
    assert.deepEqual(person.rows[0], {
      access_ended_by: "system:guest-access",
      access_generation: 1,
    });
    const sessions = await h.pool.query(
      "SELECT count(*)::int AS n FROM auth_session WHERE person_id = $1 AND deleted_at IS NULL",
      [kai.id],
    );
    assert.equal(sessions.rows[0].n, 0);
    // Signing in again is refused like any ended access.
    const again = await call("", "POST", "/api/auth/sign-in", {
      email: "kai.close@northside.example",
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.equal(again.status, 401);

    // The Admin sees why and when, with the history kept.
    const detail = await call(as("Admin"), "GET", `/api/people/${kai.id}`);
    assert.equal(detail.body.access, "ended");
    assert.equal(detail.body.login, "guest");
    assert.deepEqual(detail.body.guest, {
      site: {
        id: site.id,
        code: detail.body.guest.site.code,
        name: "Close Plant",
      },
      ends_on: "2099-12-31",
      ended_reason: "last_work_closed",
    });
    const people = await call(
      as("Admin"),
      "GET",
      `/api/people?site=${site.id}`,
    );
    const row = people.body.people.find((p: Answer) => p.id === kai.id);
    assert.deepEqual(
      [row.login, row.roles, row.access],
      ["guest", [], "ended"],
    );
  });

  it("records the earlier end date when the final work order closes after it has passed", async () => {
    const site = await plant("Earlier Plant");
    const wo = await workOrder(site);
    const kai = await guest(site, "Kai Earlier");
    await assign(wo, [kai.id]);
    await toComplete(wo);
    // The date passes and no sweep or request of theirs has recorded it.
    await withActor(h.pool, "system:migration", (tx) =>
      tx.client.query(
        "UPDATE site_guest SET ends_on = current_date - 2 WHERE person_id = $1",
        [kai.id],
      ),
    );
    const closed = await call(
      as("Supervisor"),
      "POST",
      `/api/work-orders/${wo}/close`,
      { from: "complete" },
    );
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    const ended = await h.pool.query(
      `SELECT g.ended_reason, p.access_ended_at = hum_guest_ends_at(g) AS at_cutoff,
              p.access_generation
       FROM site_guest g JOIN person p ON p.id = g.person_id WHERE p.id = $1`,
      [kai.id],
    );
    assert.deepEqual(ended.rows[0], {
      ended_reason: "end_date",
      at_cutoff: true,
      access_generation: 1,
    });
    const gate = await call(kai.token, "GET", "/api/session");
    assert.deepEqual(gate.body, {
      error: "guest_access_ended",
      reason: "end_date",
    });
  });

  it("keeps access through a cancel or an unassign, and Cancelled work doesn't hold it open", async () => {
    const site = await plant("Cancel Plant");
    const cancelled = await workOrder(site);
    const last = await workOrder(site);
    const dropped = await workOrder(site);
    const kai = await guest(site, "Kai Cancel");
    for (const wo of [cancelled, last, dropped]) await assign(wo, [kai.id]);
    const cancel = await call(
      as("Planner"),
      "POST",
      `/api/work-orders/${cancelled}/cancel`,
      { from: "approved", reason: "Duplicate of another request" },
    );
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    assert.equal((await assign(dropped, [])).status, 200);
    assert.equal((await call(kai.token, "GET", "/api/session")).status, 200);

    await toComplete(last);
    assert.equal(
      (
        await call(as("Supervisor"), "POST", `/api/work-orders/${last}/close`, {
          from: "complete",
        })
      ).status,
      200,
    );
    const gate = await call(kai.token, "GET", "/api/session");
    assert.deepEqual(gate.body, {
      error: "guest_access_ended",
      reason: "last_work_closed",
    });
  });

  it("keeps a guest with no active work until their end date", async () => {
    const site = await plant("Idle Plant");
    const wo = await workOrder(site);
    const kai = await guest(site, "Kai Idle", "2099-12-31");
    await assign(wo, [kai.id]);
    await call(as("Planner"), "POST", `/api/work-orders/${wo}/cancel`, {
      from: "approved",
      reason: "No longer needed",
    });
    assert.equal(await sweepGuests(h.pool), 0);
    assert.equal((await call(kai.token, "GET", "/api/session")).status, 200);
    // The end date itself still counts: access ends the day after.
    await withActor(h.pool, "system:migration", (tx) =>
      tx.client.query(
        `UPDATE site_guest g SET ends_on = (now() AT TIME ZONE s.time_zone)::date
         FROM site s WHERE s.id = g.site_id AND g.person_id = $1`,
        [kai.id],
      ),
    );
    assert.equal((await call(kai.token, "GET", "/api/session")).status, 200);
  });

  it("closing two of their work orders at once ends their access exactly once", async () => {
    const site = await plant("Race Plant");
    const a = await workOrder(site);
    const b = await workOrder(site);
    const kai = await guest(site, "Kai Race");
    await assign(a, [kai.id]);
    await assign(b, [kai.id]);
    for (const wo of [a, b]) {
      await scheduled(wo);
      for (const [kind, from] of [
        ["start", "scheduled"],
        ["complete", "in_progress"],
      ])
        await call(as("Dana"), "POST", `/api/work-orders/${wo}/${kind}`, {
          from,
        });
    }
    const closed = await Promise.all(
      [a, b].map((wo) =>
        call(as("Supervisor"), "POST", `/api/work-orders/${wo}/close`, {
          from: "complete",
        }),
      ),
    );
    assert.deepEqual(
      closed.map((c) => c.status),
      [200, 200],
    );
    const person = await h.pool.query(
      "SELECT access_ended_at IS NOT NULL AS ended, access_generation FROM person WHERE id = $1",
      [kai.id],
    );
    assert.deepEqual(person.rows[0], { ended: true, access_generation: 1 });
  });

  it("ends on the end date, at once for a device that calls in, and by the sweep for one that doesn't", async () => {
    const site = await plant("Date Plant");
    const kai = await guest(site, "Kai Date");
    const lee = await guest(site, "Lee Date");
    await withActor(h.pool, "system:migration", (tx) =>
      tx.client.query(
        "UPDATE site_guest SET ends_on = current_date - 2 WHERE person_id = ANY($1::uuid[])",
        [[kai.id, lee.id]],
      ),
    );
    // Past the date, nobody can give them work, even before Hum records the end.
    const wo = await workOrder(site);
    assert.equal((await assign(wo, [lee.id])).status, 409);

    const gate = await call(kai.token, "POST", "/api/sync/pull", {
      cursors: {},
    });
    assert.deepEqual(gate.body, {
      error: "guest_access_ended",
      reason: "end_date",
    });
    assert.equal(await sweepGuests(h.pool), 1);
    assert.equal(await sweepGuests(h.pool), 0);
    const lees = await call(lee.token, "GET", "/api/session");
    assert.deepEqual(lees.body, {
      error: "guest_access_ended",
      reason: "end_date",
    });

    // Restoring needs an end date still ahead.
    const restore = await call(
      as("Admin"),
      "POST",
      `/api/people/${kai.id}/restore`,
      {},
    );
    assert.deepEqual(restore.body, { error: "guest_end_date_passed" });
    const planner = await call(
      as("Planner"),
      "POST",
      `/api/people/${kai.id}/restore`,
      {
        ends_on: "2099-01-31",
      },
    );
    assert.equal(planner.status, 403);
    const restored = await call(
      as("Admin"),
      "POST",
      `/api/people/${kai.id}/restore`,
      {
        ends_on: "2099-01-31",
      },
    );
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.deepEqual(restored.body.person.guest.ended_reason, null);
    assert.equal(restored.body.person.guest.ends_on, "2099-01-31");
  });
});
