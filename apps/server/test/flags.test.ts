import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type Flag, flagAddTypes, type Role, roles } from "@hum/session";
import { count, startSyncHarness } from "./sync-harness.ts";

// The smallest JPEG Hum accepts: the start-of-image marker, in base64.
const PHOTO = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP////8=";

/** What the flag routes answer, read loosely: each test checks its own part. */
interface Answer {
  error?: string;
  field?: string;
  problem?: string;
  flag: Flag;
  flags: Flag[];
  kept_photos: string[];
  waiting_count: number;
  may_handle: boolean;
  entries?: Array<{ name: string; action: string }>;
}

async function setUp() {
  const h = await startSyncHarness();
  const people = new Map<Role, string>();
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  const ids = [...people.values()];
  const site = await h.createSite("Flag Plant", [], ["Viewer"]);
  const other = await h.createSite("Other Plant", [], ["Viewer"]);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 2",
    });
    const dock = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Dock",
    });
    const filler = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Filler F-2",
      location_id: line.id,
    });
    const yard = await createRecord(tx, "location", {
      site_id: other.id,
      name: "Other yard",
    });
    return { line, dock, filler, yard };
  });
  const tokens = new Map<Role, string>();
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  const call = async (
    role: Role,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(role) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const type = res.headers.get("content-type") ?? "";
    return {
      status: res.status,
      body: (type.includes("json") ? await res.json() : {}) as Answer,
    };
  };
  const raise = (role: Role, over: Record<string, unknown> = {}) =>
    call(role, "POST", `/api/sites/${site.id}/flags`, {
      name: "Small pump by the drain",
      location_id: made.line.id,
      ...over,
    });
  return { h, people, ids, site, other, ...made, call, raise };
}

test("flags follow the approved role table: who raises, who handles", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  for (const role of roles) {
    const res = await s.raise(role);
    // A Requester reads only their own requests, so the site's flags answer 404.
    const expected = role === "Requester" ? 404 : role === "Viewer" ? 403 : 201;
    assert.equal(res.status, expected, `${role} raises`);
  }
  for (const role of roles) {
    const flag = (await s.raise("Technician")).body.flag as Flag;
    const res = await s.call(role, "POST", `/api/flags/${flag.id}/dismiss`, {
      reason: "Not plant equipment",
    });
    const handles = [
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin",
    ].includes(role);
    // The raiser sees their flag but may not handle it; any other role that
    // may not handle flags hears nothing about it.
    const expected = handles ? 200 : role === "Technician" ? 403 : 404;
    assert.equal(res.status, expected, `${role} dismisses`);
  }
});

test("a flag shows to its raiser and to handlers only, in the list, pull, photo and audit trail", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const flag = (await s.raise("Technician", { photo: PHOTO, note: "Leaks" }))
    .body.flag as Flag;
  assert.ok(flag.photo_id);
  await s.raise("Team lead", { name: "Second pump" });

  const list = async (role: Role) =>
    (await s.call(role, "GET", `/api/sites/${s.site.id}/flags`)).body as {
      flags: Flag[];
      waiting_count: number;
      may_handle: boolean;
    };
  assert.deepEqual(
    (await list("Technician")).flags.map((f) => f.name),
    ["Small pump by the drain"],
  );
  assert.equal((await list("Technician")).waiting_count, 0);
  assert.equal((await list("Viewer")).flags.length, 0);
  assert.equal((await list("Planner")).flags.length, 2);
  assert.equal((await list("Planner")).waiting_count, 2);
  assert.equal((await list("Planner")).may_handle, true);

  const photo = (role: Role) =>
    s.call(role, "GET", `/api/flag-photos/${flag.photo_id}`);
  assert.equal((await photo("Technician")).status, 200);
  assert.equal((await photo("Storekeeper")).status, 200);
  assert.equal((await photo("Team lead")).status, 404);
  assert.equal((await photo("Viewer")).status, 404);

  const pulled = async (person: string) => {
    const device = await s.h.device(person, `pull-${randomUUID()}`);
    await device.engine.syncUntilDrained();
    return {
      flags: device.store.records("equipment_flag").map((r) => r.data.name),
      photos: device.store.records("equipment_flag_photo").length,
    };
  };
  assert.deepEqual(await pulled(s.people.get("Technician") ?? ""), {
    flags: ["Small pump by the drain"],
    photos: 1,
  });
  assert.deepEqual(await pulled(s.people.get("Viewer") ?? ""), {
    flags: [],
    photos: 0,
  });
  assert.equal(
    (await pulled(s.people.get("Supervisor") ?? "")).flags.length,
    2,
  );

  const trail = async (role: Role) =>
    (await s.call(role, "GET", `/api/sites/${s.site.id}/audit?kind=Flags`))
      .body as { entries?: Array<{ name: string; action: string }> };
  const managerTrail = await trail("Manager");
  assert.ok(
    managerTrail.entries?.some((e) => e.action === "Flag raised"),
    JSON.stringify(managerTrail).slice(0, 400),
  );
  // The photo's bytes never reach the trail.
  assert.equal(
    await count(
      s.h.pool,
      "SELECT count(*) AS n FROM audit_entry WHERE after_value::text LIKE $1",
      [`%${PHOTO.slice(4, 20)}%`],
    ),
    0,
  );
});

test("the raiser edits or withdraws only while waiting; a withdrawn flag reads as dismissed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const flag = (await s.raise("Technician")).body.flag as Flag;
  const edit = await s.call(
    "Technician",
    "POST",
    `/api/flags/${flag.id}/edit`,
    {
      changes: { name: " Booster pump BP-2 ", location_id: s.dock.id },
      photo: PHOTO,
    },
  );
  assert.equal(edit.status, 200);
  assert.equal(edit.body.flag.name, "Booster pump BP-2");
  assert.equal(edit.body.flag.location_id, s.dock.id);
  assert.ok(edit.body.flag.photo_id);

  const notMine = await s.call(
    "Planner",
    "POST",
    `/api/flags/${flag.id}/edit`,
    {
      changes: { name: "Other" },
    },
  );
  assert.equal(notMine.status, 403);
  assert.equal(notMine.body.error, "flag_not_raiser");

  const elsewhere = await s.call(
    "Technician",
    "POST",
    `/api/flags/${flag.id}/edit`,
    {
      changes: { location_id: s.yard.id },
    },
  );
  assert.equal(elsewhere.body.error, "flag_location_missing");

  const withdrawn = await s.call(
    "Technician",
    "POST",
    `/api/flags/${flag.id}/withdraw`,
    {},
  );
  assert.equal(withdrawn.body.flag.status, "dismissed");
  assert.equal(withdrawn.body.flag.withdrawn, true);
  assert.equal(withdrawn.body.flag.handled_by_name, "Technician Person");

  const late = await s.call(
    "Technician",
    "POST",
    `/api/flags/${flag.id}/edit`,
    {
      changes: { name: "Too late" },
    },
  );
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "flag_handled");
  const attach = await s.call(
    "Planner",
    "POST",
    `/api/flags/${flag.id}/attach`,
    {
      asset_id: s.filler.id,
      from: "dismissed",
    },
  );
  assert.equal(attach.body.error, "flag_withdrawn");
  // Nothing is ever removed.
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM equipment_flag"),
    1,
  );
});

test("handlers add, attach or dismiss with a reason; the asset keeps its link", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const flag = (
    await s.raise("Technician", {
      photo: PHOTO,
      near_asset_id: s.filler.id,
    })
  ).body.flag as Flag;
  const blank = await s.call(
    "Planner",
    "POST",
    `/api/flags/${flag.id}/dismiss`,
    {
      reason: "  ",
    },
  );
  assert.deepEqual(blank.body, {
    error: "invalid",
    field: "reason",
    problem: "blank",
  });

  const assetId = randomUUID();
  const made = await s.call(
    "Planner",
    "POST",
    `/api/sites/${s.site.id}/assets`,
    {
      id: assetId,
      name: "Booster Pump BP-2",
      location_id: s.line.id,
      parent_id: s.filler.id,
      asset_type_id: null,
      field_values: {},
    },
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const added = await s.call("Planner", "POST", `/api/flags/${flag.id}/add`, {
    asset_id: assetId,
    keep_photo: true,
  });
  assert.equal(added.status, 200);
  assert.equal(added.body.flag.status, "added");
  assert.equal(added.body.flag.photo_on_asset, true);
  assert.equal(added.body.flag.handled_role, "Planner");

  const replay = await s.call("Planner", "POST", `/api/flags/${flag.id}/add`, {
    asset_id: assetId,
    keep_photo: true,
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body.flag, added.body.flag);

  const competing = await s.call(
    "Supervisor",
    "POST",
    `/api/flags/${flag.id}/add`,
    { asset_id: assetId, keep_photo: true },
  );
  assert.equal(competing.status, 409);
  assert.equal(competing.body.error, "flag_handled");

  // The raiser and handlers see the flag behind the asset; anyone else who
  // reads the asset sees only the photo kept on it (rule 9).
  const onAsset = async (role: Role) =>
    (await s.call(role, "GET", `/api/assets/${assetId}/flags`)).body as {
      flags: Flag[];
      kept_photos: string[];
    };
  for (const role of ["Technician", "Planner"] as const)
    assert.deepEqual(
      (await onAsset(role)).flags.map((f) => f.id),
      [flag.id],
      role,
    );
  for (const role of ["Viewer", "Team lead", "Requester"] as const) {
    const seen = await onAsset(role);
    if (role === "Requester") continue;
    assert.deepEqual(seen, { flags: [], kept_photos: [flag.photo_id] }, role);
    assert.equal(
      (await s.call(role, "GET", `/api/flag-photos/${flag.photo_id}`)).status,
      200,
      role,
    );
  }

  const second = (await s.raise("Team lead", { name: "Same pump" })).body
    .flag as Flag;
  const attached = await s.call(
    "Supervisor",
    "POST",
    `/api/flags/${second.id}/attach`,
    { asset_id: assetId, from: "waiting" },
  );
  assert.equal(attached.body.flag.added_new, false);
  assert.equal((await onAsset("Supervisor")).flags.length, 2);
  assert.deepEqual(
    (await onAsset("Team lead")).flags.map((f) => f.id),
    [second.id],
    "only their own",
  );
  assert.deepEqual(await onAsset("Viewer"), {
    flags: [],
    kept_photos: [flag.photo_id],
  });
  const viewerTrail = await s.call(
    "Viewer",
    "GET",
    `/api/sites/${s.site.id}/audit?table=asset&record=${assetId}&activity=Flags`,
  );
  assert.equal(viewerTrail.status, 200);
  assert.deepEqual(viewerTrail.body.entries, [], "no flag entries");

  const activity = await s.call(
    "Planner",
    "GET",
    `/api/sites/${s.site.id}/audit?table=asset&record=${assetId}&activity=Flags`,
  );
  const actions = (activity.body.entries ?? []).map(
    (e: { action: string }) => e.action,
  );
  assert.ok(actions.includes("Asset added from flag"), JSON.stringify(actions));
  assert.ok(actions.includes("Flag attached"), JSON.stringify(actions));
});

test("two handlers at once: the first action stands, the second is refused cleanly and its asset stays", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  for (let round = 0; round < 6; round++) {
    const flag = (await s.raise("Technician", { name: `Pump ${round}` })).body
      .flag as Flag;
    const assetId = randomUUID();
    await s.call("Manager", "POST", `/api/sites/${s.site.id}/assets`, {
      id: assetId,
      name: `Pump ${round}`,
      location_id: s.line.id,
      parent_id: null,
      asset_type_id: null,
      field_values: {},
    });
    const [dismiss, add] = await Promise.all([
      s.call("Planner", "POST", `/api/flags/${flag.id}/dismiss`, {
        reason: "Duplicate",
      }),
      s.call("Manager", "POST", `/api/flags/${flag.id}/add`, {
        asset_id: assetId,
        keep_photo: false,
      }),
    ]);
    const statuses = [dismiss.status, add.status].sort();
    assert.deepEqual(statuses, [200, 409], `round ${round}`);
    const loser = dismiss.status === 409 ? dismiss : add;
    assert.equal(loser.body.error, "flag_handled");
    assert.equal(
      await count(s.h.pool, "SELECT count(*) AS n FROM asset WHERE id = $1", [
        assetId,
      ]),
      1,
    );
    if (add.status === 409) {
      // The second handler may still attach the flag to the asset they made.
      const attach = await s.call(
        "Manager",
        "POST",
        `/api/flags/${flag.id}/attach`,
        { asset_id: assetId, from: "dismissed" },
      );
      assert.equal(attach.body.flag.status, "added");
    }
  }
});

test("a retried raise applies once, and a raise for another site's place is refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const id = randomUUID();
  const first = await s.raise("Technician", { id });
  const again = await s.raise("Technician", { id });
  assert.equal(first.status, 201);
  assert.equal(again.status, 200);
  assert.equal(again.body.flag.id, id);
  assert.deepEqual(
    (await s.raise("Team lead", { id })).body,
    { error: "id_taken" },
    "someone else's id",
  );
  assert.equal(
    (await s.raise("Technician", { id, name: "Another pump" })).status,
    409,
    "the same id with other words",
  );
  const stray = await s.raise("Technician", { location_id: s.yard.id });
  assert.equal(stray.body.error, "flag_location_missing");
  const tooBig = await s.raise("Technician", { photo: "iVBORw0KGgo=" });
  assert.equal(tooBig.body.problem, "not_jpeg");
});

test("the same raise sent at once converges on one flag, one photo and matching answers", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  for (let round = 0; round < 3; round++) {
    const id = randomUUID();
    const answers = await Promise.all(
      Array.from({ length: 4 }, () =>
        s.raise("Technician", { id, photo: PHOTO, note: "Leaks" }),
      ),
    );
    assert.deepEqual(
      answers.map((a) => a.status).sort(),
      [200, 200, 200, 201],
      JSON.stringify(answers.map((a) => a.body)),
    );
    const flags = answers.map((a) => a.body.flag);
    for (const flag of flags) assert.deepEqual(flag, flags[0]);
    assert.equal(
      await count(
        s.h.pool,
        "SELECT count(*) AS n FROM equipment_flag WHERE id = $1",
        [id],
      ),
      1,
    );
  }
  // No photo left behind by a create that lost.
  assert.equal(
    await count(
      s.h.pool,
      `SELECT count(*) AS n FROM equipment_flag_photo p
       WHERE NOT EXISTS (SELECT 1 FROM equipment_flag f WHERE f.photo_id = p.id)`,
    ),
    0,
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM equipment_flag_photo"),
    3,
  );
});

test("adding from a flag keeps the chosen type and state, and Hum gives the next free code", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const flag = (await s.raise("Technician")).body.flag as Flag;
  // A starter type, read the way the add form's catalog lists it.
  const rows = await s.h.pool.query<{
    id: string;
    archived: Date | null;
    fields: { required: boolean }[];
  }>("SELECT id, deleted_at AS archived, fields FROM asset_type ORDER BY name");
  const [type] = flagAddTypes(
    rows.rows.map((r) => ({
      ...r,
      archivedAt: r.archived?.toISOString() ?? null,
    })),
  );
  assert.ok(type, "a starter type needs no value up front");
  const assetId = randomUUID();
  const made = await s.call(
    "Planner",
    "POST",
    `/api/sites/${s.site.id}/assets`,
    {
      id: assetId,
      name: flag.name,
      location_id: flag.location_id,
      parent_id: null,
      asset_type_id: type.id,
      state: "in_storage",
      field_values: {},
    },
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { asset } = made.body as unknown as {
    asset: { code: string; state: string; asset_type_id: string };
  };
  assert.match(asset.code, /^AST-\d{4}$/);
  assert.equal(asset.state, "in_storage");
  assert.equal(asset.asset_type_id, type.id);
  const added = await s.call("Planner", "POST", `/api/flags/${flag.id}/add`, {
    asset_id: assetId,
    keep_photo: false,
  });
  assert.equal(added.body.flag.asset_id, assetId);
  // The raiser's flag links to the asset, and the asset to the flag.
  const mine = await s.call(
    "Technician",
    "GET",
    `/api/assets/${assetId}/flags`,
  );
  assert.deepEqual(
    mine.body.flags.map((f) => f.id),
    [flag.id],
  );
});
