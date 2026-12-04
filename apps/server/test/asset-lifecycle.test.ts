import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, readAuditTrail, withActor } from "@hum/db";
import {
  type AssetDetail,
  assetEventLine,
  movedOutOf,
  parseAssetActivity,
  parseAssetDetail,
  parseAssetsView,
  type Role,
} from "@hum/session";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { createAssetsService } from "../src/assets.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

const DAY = 24 * 60 * 60 * 1000;

test("asset commands change state, move whole trees, retire and restore, each judged whole", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  let clock = new Date();
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      assets: createAssetsService({ pool: h.appPool, now: () => clock }),
    },
  });
  const planner = await h.person("Pat Planner");
  const manager = await h.person("Dana Reyes");
  const viewer = await h.person("Val Viewer");
  const companyManager = await h.person("Casey Company", "Manager");
  const site = await h.createSite(
    "Example Parts Plant",
    [planner],
    ["Planner"],
  );
  await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: manager,
      roles: ["Manager"],
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: viewer,
      roles: ["Viewer"],
    });
  });
  const other = await h.createSite("Other Plant", [manager], ["Manager"]);
  const place = (siteId: string, name: string, parent: string | null = null) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", {
        site_id: siteId,
        name,
        parent_id: parent,
      }),
    );
  const hall = await place(site.id, "Packaging Hall");
  const line3 = await place(site.id, "Line 3", hall.id);
  const line4 = await place(site.id, "Line 4", hall.id);
  const yard = await place(other.id, "Other yard");

  const tokens = new Map<string, string>();
  const as = async (person: string) => {
    let token = tokens.get(person);
    if (!token) {
      token = (await h.signIn(person)).token;
      tokens.set(person, token);
    }
    return async (
      path: string,
      status: number,
      method = "GET",
      body?: unknown,
    ): Promise<unknown> => {
      const answer = await app.request(`http://hum.test${path}`, {
        method,
        headers: { "content-type": "application/json", ...h.bearer(token) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      assert.equal(answer.status, status, await answer.clone().text());
      return answer.json();
    };
  };
  const pat = await as(planner);
  const dana = await as(manager);
  const val = await as(viewer);
  const casey = await as(companyManager);
  const detail = (body: unknown): AssetDetail => {
    assert.ok(body !== null && typeof body === "object" && "asset" in body);
    return parseAssetDetail(body.asset);
  };
  const add = async (name: string, location: string, parent: string | null) =>
    detail(
      await pat(`/api/sites/${site.id}/assets`, 201, "POST", {
        id: randomUUID(),
        name,
        location_id: location,
        parent_id: parent,
        asset_type_id: null,
        field_values: {},
      }),
    );
  const read = async (id: string) =>
    detail(await pat(`/api/assets/${id}`, 200));

  const conveyor = await add("Main Conveyor C-3", line3.id, null);
  const motor = await add("Drive Motor M-304", line3.id, conveyor.id);
  const gearbox = await add("Gearbox G-12", line3.id, motor.id);
  const shaft = await add("Output shaft", line3.id, gearbox.id);

  // Effective permissions: a Planner moves and changes state, never retires.
  const patView = parseAssetsView(
    await pat(`/api/sites/${site.id}/assets`, 200),
  );
  assert.deepEqual(
    [patView.may_edit, patView.may_move, patView.may_retire],
    [true, true, false],
  );
  const valView = parseAssetsView(
    await val(`/api/sites/${site.id}/assets`, 200),
  );
  assert.deepEqual(
    [valView.may_edit, valView.may_move, valView.may_retire],
    [false, false, false],
  );
  const danaMotor = detail(await dana(`/api/assets/${motor.id}`, 200));
  assert.deepEqual(
    [danaMotor.may_edit, danaMotor.may_move, danaMotor.may_retire],
    [true, true, true],
  );

  // State: with and without a reason; a stale `from` is refused, the same
  // target again changes nothing.
  const stopped = detail(
    await pat(`/api/assets/${gearbox.id}/state`, 200, "POST", {
      from: "in_service",
      to: "out_of_service",
      reason: "  Bearing noise  ",
    }),
  );
  assert.equal(stopped.state, "out_of_service");
  assert.deepEqual(
    await pat(`/api/assets/${gearbox.id}/state`, 409, "POST", {
      from: "in_service",
      to: "in_storage",
      reason: null,
    }),
    { error: "asset_state_changed" },
  );
  const again = detail(
    await pat(`/api/assets/${gearbox.id}/state`, 200, "POST", {
      from: "in_service",
      to: "out_of_service",
    }),
  );
  assert.equal(again.version, stopped.version);
  await val(`/api/assets/${gearbox.id}/state`, 403, "POST", {
    from: "out_of_service",
    to: "in_service",
  });
  await pat(`/api/assets/${gearbox.id}/state`, 400, "POST", {
    from: "out_of_service",
    to: "retired",
  });
  await pat(`/api/assets/${gearbox.id}/state`, 400, "POST", {
    from: "out_of_service",
    to: "in_service",
    location_id: line4.id,
  });
  const gearTrail = await readAuditTrail(h.pool, "asset", gearbox.id);
  const stateEntry = gearTrail.at(-1);
  assert.equal(stateEntry?.created_by, planner);
  assert.equal(stateEntry?.before_value?.state, "in_service");
  assert.equal(stateEntry?.after_value.state, "out_of_service");
  assert.equal("reason" in (stateEntry?.after_value ?? {}), false);

  // A Retired asset deep in the tree travels with it, and keeps its state.
  await dana(`/api/assets/${shaft.id}/retire`, 200, "POST", {
    reason: "Worn out",
    children: "move_up",
    child_ids: [],
  });

  // Move: the whole tree goes; hostile and impossible places are refused.
  const from = { location_id: line3.id, parent_id: conveyor.id };
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: yard.id, parent_id: null },
  }).then((body) =>
    assert.deepEqual(body, { error: "asset_location_missing" }),
  );
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: line3.id, parent_id: gearbox.id },
  }).then((body) => assert.deepEqual(body, { error: "asset_move_cycle" }));
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: line4.id, parent_id: conveyor.id },
  }).then((body) =>
    assert.deepEqual(body, { error: "asset_parent_other_location" }),
  );
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: line3.id, parent_id: shaft.id },
  }).then((body) => assert.deepEqual(body, { error: "asset_move_cycle" }));
  const otherSiteAsset = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: other.id,
      name: "Elsewhere pump",
      location_id: yard.id,
    }),
  );
  await pat(`/api/assets/${otherSiteAsset.id}/move`, 404, "POST", {
    from: { location_id: yard.id, parent_id: null },
    to: { location_id: line4.id, parent_id: null },
  });
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: yard.id, parent_id: otherSiteAsset.id },
  }).then((body) =>
    assert.deepEqual(body, { error: "asset_location_missing" }),
  );

  const moveAt = new Date();
  const moved = detail(
    await pat(`/api/assets/${motor.id}/move`, 200, "POST", {
      from,
      to: { location_id: line4.id, parent_id: null },
    }),
  );
  assert.deepEqual([moved.location_id, moved.parent_id], [line4.id, null]);
  for (const id of [gearbox.id, shaft.id])
    assert.equal((await read(id)).location_id, line4.id);
  assert.equal((await read(shaft.id)).state, "retired");
  assert.equal((await read(gearbox.id)).parent_id, motor.id);
  await pat(`/api/assets/${motor.id}/move`, 409, "POST", {
    from,
    to: { location_id: line3.id, parent_id: null },
  }).then((body) => assert.deepEqual(body, { error: "asset_moved" }));

  // Both places show it: Moved out for 7 days at the old place, Activity for good.
  const moves = () =>
    pat(`/api/sites/${site.id}/assets`, 200).then(
      (body) => parseAssetsView(body).recent_moves,
    );
  clock = new Date(moveAt.getTime() + 7 * DAY - 60_000);
  const recent = await moves();
  const out = (now: Date) =>
    movedOutOf(recent, { kind: "asset", id: conveyor.id }, now, () => false);
  assert.deepEqual(
    out(clock).map((e) => e.asset_id),
    [motor.id],
  );
  assert.deepEqual(
    movedOutOf(
      recent,
      { kind: "location", id: line3.id },
      clock,
      () => false,
    ).map((e) => e.asset_id),
    [motor.id],
  );
  const movedEvent = recent.find((e) => e.kind === "move");
  assert.ok(movedEvent);
  const until = Date.parse(movedEvent.created_at) + 7 * DAY;
  assert.equal(out(new Date(until - 1)).length, 1);
  assert.equal(out(new Date(until)).length, 0);
  clock = new Date(until + 1000);
  assert.deepEqual(
    (await moves()).filter((e) => e.kind === "move"),
    [],
  );
  clock = new Date();

  // Renames and later moves never change what the old move says.
  await pat(`/api/assets/${conveyor.id}`, 200, "PATCH", {
    name: "Main Conveyor C-3 renamed",
  });
  await pat(`/api/assets/${motor.id}/move`, 200, "POST", {
    from: { location_id: line4.id, parent_id: null },
    to: { location_id: hall.id, parent_id: null },
  });
  const oldPlace = parseAssetActivity(
    await val(`/api/locations/${line3.id}/activity`, 200),
  );
  assert.equal(oldPlace.events.length, 1);
  const name = (id: string) => oldPlace.names[id]?.name ?? "";
  assert.equal(
    assetEventLine(
      oldPlace.events[0] as never,
      { kind: "location", id: line3.id },
      name,
    ).title,
    "Drive Motor M-304 moved out to Line 4",
  );
  const newPlace = parseAssetActivity(
    await val(`/api/locations/${line4.id}/activity`, 200),
  );
  assert.deepEqual(
    newPlace.events.map(
      (e) =>
        assetEventLine(
          e,
          { kind: "location", id: line4.id },
          (id) => newPlace.names[id]?.name ?? "",
        ).title,
    ),
    [
      "Drive Motor M-304 moved out to Packaging Hall",
      "Drive Motor M-304 moved here from Main Conveyor C-3 renamed",
    ],
  );
  const parentPlace = parseAssetActivity(
    await val(`/api/assets/${conveyor.id}/activity`, 200),
  );
  assert.deepEqual(
    parentPlace.events.map((e) => e.asset_id),
    [motor.id],
  );
  const lineParent = await add("Case packer", line4.id, null);
  const sensor = await add("Proximity sensor", line4.id, null);
  const direct = { location_id: line4.id, parent_id: null };
  const nested = { location_id: line4.id, parent_id: lineParent.id };
  await pat(`/api/assets/${sensor.id}/move`, 200, "POST", {
    from: direct,
    to: nested,
  });
  assert.ok(
    movedOutOf(
      await moves(),
      { kind: "location", id: line4.id },
      new Date(),
      () => false,
    ).some((event) => event.asset_id === sensor.id),
    "the direct location shows a departure when the asset moves under a parent",
  );
  await pat(`/api/assets/${sensor.id}/move`, 200, "POST", {
    from: nested,
    to: direct,
  });
  const sameLocation = parseAssetActivity(
    await val(`/api/locations/${line4.id}/activity`, 200),
  );
  const locationName = (id: string) => sameLocation.names[id]?.name ?? "";
  assert.deepEqual(
    sameLocation.events
      .filter((event) => event.asset_id === sensor.id)
      .map(
        (event) =>
          assetEventLine(
            event,
            { kind: "location", id: line4.id },
            locationName,
          ).title,
      ),
    [
      "Proximity sensor moved here from Case packer",
      "Proximity sensor moved out to Case packer",
    ],
  );
  const gearActivity = parseAssetActivity(
    await val(`/api/assets/${gearbox.id}/activity`, 200),
  );
  assert.deepEqual(
    gearActivity.events.map((e) => [e.kind, e.role, e.actor_name]),
    [
      ["moved_with_parent", "Planner", "Pat Planner"],
      ["moved_with_parent", "Planner", "Pat Planner"],
      ["state", "Planner", "Pat Planner"],
    ],
  );
  assert.equal(gearActivity.events[2]?.reason, "Bearing noise");

  // Retire: a Planner can't; the confirm's children must be the live ones.
  const motorNow = await read(motor.id);
  const spare = await add("Spare coupling", motorNow.location_id, motor.id);
  await pat(`/api/assets/${motor.id}/retire`, 403, "POST", {
    reason: "Replaced",
    children: "move_up",
    child_ids: [gearbox.id, spare.id],
  });
  await dana(`/api/assets/${motor.id}/retire`, 409, "POST", {
    reason: "Replaced",
    children: "move_up",
    child_ids: [gearbox.id],
  }).then((body) =>
    assert.deepEqual(body, { error: "asset_children_changed" }),
  );
  await dana(`/api/assets/${motor.id}/retire`, 400, "POST", {
    reason: "   ",
    children: "move_up",
    child_ids: [gearbox.id, spare.id],
  }).then((body) =>
    assert.deepEqual(body, {
      error: "invalid",
      field: "reason",
      problem: "blank",
    }),
  );
  const eventsBefore = await h.pool.query(
    "SELECT count(*)::int AS n FROM asset_event",
  );

  // Default: children move up to its place, keeping their trees and state.
  const retired = detail(
    await dana(`/api/assets/${motor.id}/retire`, 200, "POST", {
      reason: "Replaced by M-305",
      children: "move_up",
      child_ids: [gearbox.id, spare.id],
    }),
  );
  assert.deepEqual(
    [retired.state, retired.may_edit, retired.may_move, retired.may_retire],
    ["retired", false, false, true],
  );
  for (const id of [gearbox.id, spare.id]) {
    const child = await read(id);
    assert.deepEqual([child.parent_id, child.location_id], [null, hall.id]);
  }
  assert.equal((await read(gearbox.id)).state, "out_of_service");
  assert.equal((await read(shaft.id)).parent_id, gearbox.id);
  const added = await h.pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM asset_event",
  );
  assert.equal(added.rows[0]?.n, (eventsBefore.rows[0]?.n ?? 0) + 3);
  await pat(`/api/assets/${motor.id}`, 409, "PATCH", { name: "Renamed" });
  await pat(`/api/assets/${motor.id}/state`, 409, "POST", {
    from: "in_service",
    to: "in_storage",
  });
  await pat(`/api/sites/${site.id}/assets`, 409, "POST", {
    name: "Under a retired one",
    location_id: hall.id,
    parent_id: motor.id,
    asset_type_id: null,
    field_values: {},
  });
  const retireActivity = parseAssetActivity(
    await val(`/api/assets/${motor.id}/activity`, 200),
  );
  const retireEvent = retireActivity.events[0];
  assert.ok(retireEvent);
  assert.deepEqual(
    assetEventLine(
      retireEvent,
      { kind: "asset", id: motor.id },
      (id) => retireActivity.names[id]?.name ?? "",
    ),
    {
      title: "Retired",
      detail:
        "“Replaced by M-305” Its 2 child assets moved up to Packaging Hall.",
    },
  );

  // Retire these too: every child in use below it, with the same reason.
  const frame = await add("Frame F-1", hall.id, null);
  const roller = await add("Roller R-1", hall.id, frame.id);
  const bearing = await add("Bearing B-1", hall.id, roller.id);
  const casey1 = detail(
    await casey(`/api/assets/${frame.id}/retire`, 200, "POST", {
      reason: "Line closed",
      children: "retire",
      child_ids: [roller.id],
    }),
  );
  assert.equal(casey1.state, "retired");
  for (const id of [roller.id, bearing.id])
    assert.equal((await read(id)).state, "retired");
  const frameActivity = parseAssetActivity(
    await val(`/api/assets/${frame.id}/activity`, 200),
  );
  assert.deepEqual(
    [
      frameActivity.events[0]?.children,
      frameActivity.events[0]?.child_count,
      frameActivity.events[0]?.role,
      frameActivity.events[0]?.company_role,
    ],
    ["retired", 2, "Manager", true],
  );
  const bearingActivity = parseAssetActivity(
    await val(`/api/assets/${bearing.id}/activity`, 200),
  );
  assert.deepEqual(
    [bearingActivity.events[0]?.kind, bearingActivity.events[0]?.reason],
    ["retired_with_parent", "Line closed"],
  );

  // Restore: Manager or Admin, to In storage, parent first.
  await pat(`/api/assets/${roller.id}/restore`, 403, "POST", {
    reason: "Back",
  });
  await dana(`/api/assets/${roller.id}/restore`, 409, "POST", {
    reason: "Back",
  }).then((body) => assert.deepEqual(body, { error: "asset_parent_retired" }));
  await dana(`/api/assets/${gearbox.id}/restore`, 409, "POST", {
    reason: "Back",
  }).then((body) => assert.deepEqual(body, { error: "asset_not_retired" }));
  const restored = detail(
    await dana(`/api/assets/${frame.id}/restore`, 200, "POST", {
      reason: "Line reopened",
    }),
  );
  assert.deepEqual([restored.state, restored.may_edit], ["in_storage", true]);
  assert.equal((await read(roller.id)).state, "retired");
  detail(
    await dana(`/api/assets/${roller.id}/restore`, 200, "POST", {
      reason: "Line reopened",
    }),
  );

  // Nothing removes an asset, Retired or not.
  const trail = await readAuditTrail(h.pool, "asset", motor.id);
  assert.ok(trail.every((entry) => entry.action !== "remove"));
  await assert.rejects(
    h.appPool.query("DELETE FROM asset WHERE id = $1", [motor.id]),
  );

  // Another site's Manager is told nothing about this site's assets.
  const otherOnly = await h.person("Olly Other");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: otherOnly,
      roles: ["Manager"] satisfies Role[],
    }),
  );
  const olly = await as(otherOnly);
  await olly(`/api/assets/${gearbox.id}/retire`, 404, "POST", {
    reason: "Hostile",
    children: "move_up",
    child_ids: [],
  });
  await olly(`/api/assets/${gearbox.id}/activity`, 404);
  await olly(`/api/locations/${line3.id}/activity`, 404);
});

test("a child added while its parent moves either moves with it or is refused; the tree never breaks", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const planner = await h.person("Pat Planner");
  const site = await h.createSite("Race Plant", [planner], ["Planner"]);
  const [a, b] = await withActor(h.pool, h.admin, async (tx) => [
    await createRecord(tx, "location", { site_id: site.id, name: "Bay A" }),
    await createRecord(tx, "location", { site_id: site.id, name: "Bay B" }),
  ]);
  if (!a || !b) throw new Error("no bays");
  const { token } = await h.signIn(planner);
  const call = (path: string, body: unknown) =>
    h.app.request(`http://hum.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...h.bearer(token) },
      body: JSON.stringify(body),
    });
  const make = async (
    name: string,
    location: string,
    parent: string | null,
  ) => {
    const answer = await call(`/api/sites/${site.id}/assets`, {
      name,
      location_id: location,
      parent_id: parent,
      asset_type_id: null,
      field_values: {},
    });
    return {
      status: answer.status,
      body: (await answer.json()) as { asset?: { id: string } },
    };
  };
  const root = await make("Mixer", a.id, null);
  const rootId = root.body.asset?.id ?? "";
  let at = a.id;
  for (let round = 0; round < 12; round++) {
    const to = at === a.id ? b.id : a.id;
    const [move, child] = await Promise.all([
      call(`/api/assets/${rootId}/move`, {
        from: { location_id: at, parent_id: null },
        to: { location_id: to, parent_id: null },
      }),
      make(`Paddle ${round}`, at, rootId),
    ]);
    assert.equal(move.status, 200, await move.text());
    assert.ok([201, 409].includes(child.status));
    at = to;
  }
  const broken = await h.pool.query(
    `SELECT c.id FROM asset c JOIN asset p ON p.id = c.parent_id
     WHERE c.location_id <> p.location_id`,
  );
  assert.equal(broken.rows.length, 0);
  const children = await h.pool.query<{ location_id: string }>(
    "SELECT location_id FROM asset WHERE parent_id = $1",
    [rootId],
  );
  assert.ok(children.rows.every((c) => c.location_id === at));
});

test("Moved out lasts exactly 168 hours across daylight saving", async (t) => {
  const h = await startSyncHarness();
  const pool = new pg.Pool({
    connectionString: h.appPool.options.connectionString,
    options: "-c timezone=America/Chicago",
  });
  t.after(async () => {
    await pool.end();
    await h.close();
  });
  const site = await h.createSite("Clock test plant", []);
  const movedAt = new Date("2026-03-07T17:40:00Z");
  const event = await withActor(h.appPool, h.admin, async (tx) => {
    const oldPlace = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const newPlace = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 4",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: newPlace.id,
      name: "Clock test conveyor",
    });
    const result = await tx.client.query<{ id: string }>(
      `INSERT INTO asset_event (
         site_id, asset_id, kind, from_state, to_state, from_location_id,
         to_location_id, role, company_role, actor_name, created_at
       ) VALUES ($1, $2, 'move', 'in_service', 'in_service', $3, $4, 'Admin',
                 true, 'Example Admin', $5) RETURNING id`,
      [site.id, asset.id, oldPlace.id, newPlace.id, movedAt],
    );
    return result.rows[0];
  });
  assert.ok(event);

  const expiresAt = movedAt.getTime() + 7 * DAY;
  let clock = new Date(expiresAt - 1);
  const assets = createAssetsService({ pool, now: () => clock });
  const recentIds = async () => {
    const result = await assets.list(h.admin, site.id);
    assert.ok("recent_moves" in result);
    return result.recent_moves.map((move) => move.id);
  };

  assert.deepEqual(await recentIds(), [event.id]);
  clock = new Date(expiresAt);
  assert.deepEqual(await recentIds(), []);
});
