import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { FlagActor } from "@hum/session";
import { FaultInjectingTransport } from "@hum/sync/testing";
import { assetsOf } from "../../mobile/src/assets/store.ts";
import {
  addAssetFromFlag,
  attachAfterRefusal,
  commandFlag,
  editFlag,
  flagPhotoOf,
  flagsOf,
  leaveRefusal,
  raiseFlag,
} from "../../mobile/src/flags/store.ts";
import { count, startSyncHarness } from "./sync-harness.ts";

const PHOTO = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP////8=";

async function setUp() {
  const h = await startSyncHarness({ pageSize: 3 });
  const tech = await h.person("Marcus Bell");
  const planner = await h.person("Dana Ruiz");
  const supervisor = await h.person("Sam Okafor");
  const viewer = await h.person("Vic Viewer");
  const site = await h.createSite("Flag Plant", [], ["Viewer"]);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const member = (person: string, roles: string[]) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      });
    await member(tech, ["Technician"]);
    await member(planner, ["Planner"]);
    await member(supervisor, ["Supervisor"]);
    await member(viewer, ["Viewer"]);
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
    return { line, dock, filler };
  });
  const actor = (
    id: string,
    name: string,
    role: FlagActor["role"],
  ): FlagActor => ({
    id,
    name,
    role,
  });
  return {
    h,
    site,
    ...made,
    tech: { id: tech, actor: actor(tech, "Marcus Bell", "Technician") },
    planner: { id: planner, actor: actor(planner, "Dana Ruiz", "Planner") },
    supervisor: {
      id: supervisor,
      actor: actor(supervisor, "Sam Okafor", "Supervisor"),
    },
    viewer: { id: viewer, actor: actor(viewer, "Vic Viewer", "Viewer") },
  };
}

test("a flag raised, edited and withdrawn with no signal uploads once through faults and restarts", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  let faults: FaultInjectingTransport | undefined;
  const phone = await s.h.device(s.tech.id, "tech-phone", (http) => {
    faults = new FaultInjectingTransport(http, {}, 98);
    return faults;
  });
  assert.ok(faults);
  await phone.engine.syncUntilDrained();
  faults.setProfile({ offline: true });

  const raised = raiseFlag(phone.store, s.site.id, {
    name: "  Small pump by the drain ",
    location_id: s.line.id,
    near_asset_id: s.filler.id,
    note: "Hums when the filler runs",
    photo: PHOTO,
  });
  assert.ok(raised.ok);
  const blank = raiseFlag(phone.store, s.site.id, {
    name: " ",
    location_id: s.line.id,
    near_asset_id: null,
    note: null,
    photo: null,
  });
  assert.deepEqual(blank, { ok: false, problem: "name_blank" });

  const shown = () => flagsOf(phone.store, s.site.id, s.tech.actor);
  assert.equal(shown()[0]?.status, "waiting");
  assert.equal(shown()[0]?.sync, "saved_on_device");
  assert.equal(shown()[0]?.raised_by, s.tech.id);

  assert.ok(
    editFlag(phone.store, s.site.id, raised.id, { name: "Booster pump BP-2" })
      .ok,
  );
  assert.equal(shown()[0]?.name, "Booster pump BP-2");
  phone.restart();
  assert.equal(
    flagsOf(phone.store, s.site.id, s.tech.actor)[0]?.name,
    "Booster pump BP-2",
  );

  faults.setProfile({
    offline: false,
    dropReplyRate: 0.5,
    serverErrorRate: 0.2,
  });
  for (let i = 0; i < 20 && phone.store.pendingCount() > 0; i++)
    await phone.engine.syncUntilDrained().catch(() => {});
  faults.setProfile({ dropReplyRate: 0, serverErrorRate: 0 });
  await phone.engine.syncUntilDrained();

  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM equipment_flag"),
    1,
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM equipment_flag_photo"),
    1,
  );
  const [flag] = flagsOf(phone.store, s.site.id, s.tech.actor);
  assert.equal(flag?.name, "Booster pump BP-2");
  assert.equal(flag?.sync, "synced");
  assert.equal(flag?.near_asset_id, s.filler.id);
  assert.equal(flag?.raised_by_name, "Marcus Bell");
  assert.equal(flagPhotoOf(phone.store, flag?.photo_id ?? ""), PHOTO);

  faults.setProfile({ offline: true });
  assert.ok(
    commandFlag(
      phone.store,
      s.site.id,
      raised.id,
      { kind: "withdraw" },
      s.tech.actor,
    ).ok,
  );
  const withdrawn = flagsOf(phone.store, s.site.id, s.tech.actor)[0];
  assert.equal(withdrawn?.status, "dismissed");
  assert.equal(withdrawn?.withdrawn, true);
  assert.deepEqual(
    commandFlag(
      phone.store,
      s.site.id,
      raised.id,
      { kind: "withdraw" },
      s.tech.actor,
    ),
    { ok: false, problem: "flag_handled" },
  );
  faults.setProfile({ offline: false });
  await phone.engine.syncUntilDrained();
  const row = await s.h.pool.query(
    "SELECT status, withdrawn, handled_by_name FROM equipment_flag WHERE id = $1",
    [raised.id],
  );
  assert.deepEqual(row.rows[0], {
    status: "dismissed",
    withdrawn: true,
    handled_by_name: "Marcus Bell",
  });
});

test("handler phones: the first action to reach Hum stands, the second's asset stays and can take the flag", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const techPhone = await s.h.device(s.tech.id, "tech");
  await techPhone.engine.syncUntilDrained();
  const raised = raiseFlag(techPhone.store, s.site.id, {
    name: "Air dryer by dock door",
    location_id: s.dock.id,
    near_asset_id: null,
    note: null,
    photo: null,
  });
  assert.ok(raised.ok);
  await techPhone.engine.syncUntilDrained();

  const plannerPhone = await s.h.device(s.planner.id, "planner");
  const supervisorPhone = await s.h.device(s.supervisor.id, "supervisor");
  await plannerPhone.engine.syncUntilDrained();
  await supervisorPhone.engine.syncUntilDrained();
  assert.equal(
    flagsOf(plannerPhone.store, s.site.id, s.planner.actor).length,
    1,
  );

  // Both act with no signal; the supervisor's dismissal reaches Hum first.
  const added = addAssetFromFlag(
    plannerPhone.store,
    s.site.id,
    raised.id,
    {
      name: "Air Dryer AD-2",
      location_id: s.dock.id,
      parent_id: null,
      asset_type_id: null,
      state: "in_service",
      make: null,
      model: null,
      serial_number: null,
      installed_on: null,
      field_values: {},
    },
    true,
    s.planner.actor,
  );
  assert.ok(added.ok);
  assert.equal(
    flagsOf(plannerPhone.store, s.site.id, s.planner.actor)[0]?.status,
    "added",
  );
  assert.ok(
    commandFlag(supervisorPhone.store, s.site.id, raised.id, {
      kind: "dismiss",
      reason: "Already in Hum as AST-0001",
    }).ok,
  );
  await supervisorPhone.engine.syncUntilDrained();
  await plannerPhone.engine.syncUntilDrained();

  const flag = flagsOf(plannerPhone.store, s.site.id, s.planner.actor)[0];
  assert.equal(flag?.status, "dismissed");
  assert.equal(flag?.handled_by_name, "Sam Okafor");
  assert.equal(flag?.sync, "needs_review");
  assert.equal(flag?.refusal?.detail, "flag_handled");
  assert.equal(flag?.refusal?.command?.kind, "add");
  // The asset the planner created stays an asset.
  assert.ok(
    assetsOf(plannerPhone.store, s.site.id).some((a) => a.id === added.id),
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM asset WHERE id = $1", [
      added.id,
    ]),
    1,
  );

  assert.ok(
    flag &&
      attachAfterRefusal(plannerPhone.store, s.site.id, flag, added.id).ok,
  );
  await plannerPhone.engine.syncUntilDrained();
  const after = flagsOf(plannerPhone.store, s.site.id, s.planner.actor)[0];
  assert.equal(after?.status, "added");
  assert.equal(after?.asset_id, added.id);
  assert.equal(after?.added_new, false);
  assert.equal(after?.sync, "synced");

  await techPhone.engine.syncUntilDrained();
  const mine = flagsOf(techPhone.store, s.site.id, s.tech.actor)[0];
  assert.equal(mine?.status, "added");
  assert.equal(mine?.asset_id, added.id);
});

test("a refused dismissal can be left; refusals and pull follow the role table", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const techPhone = await s.h.device(s.tech.id, "tech");
  await techPhone.engine.syncUntilDrained();
  const raised = raiseFlag(techPhone.store, s.site.id, {
    name: "Pump",
    location_id: s.line.id,
    near_asset_id: null,
    note: null,
    photo: null,
  });
  assert.ok(raised.ok);
  await techPhone.engine.syncUntilDrained();

  // A technician's phone sending a handler's command is refused, not applied.
  techPhone.store.command("equipment_flag", raised.id, {
    kind: "dismiss",
    reason: "Mine to dismiss?",
  });
  await techPhone.engine.syncUntilDrained();
  const refused = flagsOf(techPhone.store, s.site.id, s.tech.actor)[0];
  assert.equal(refused?.status, "waiting");
  assert.equal(refused?.refusal?.reason, "not_allowed");
  assert.ok(refused);
  leaveRefusal(techPhone.store, refused);
  await techPhone.engine.syncUntilDrained();
  assert.equal(
    flagsOf(techPhone.store, s.site.id, s.tech.actor)[0]?.sync,
    "synced",
  );

  // A viewer's phone holds no flags, and raising one is refused.
  const viewerPhone = await s.h.device(s.viewer.id, "viewer");
  await viewerPhone.engine.syncUntilDrained();
  assert.equal(viewerPhone.store.records("equipment_flag").length, 0);
  const sneaky = raiseFlag(viewerPhone.store, s.site.id, {
    name: "Not allowed",
    location_id: s.line.id,
    near_asset_id: null,
    note: null,
    photo: null,
  });
  assert.ok(sneaky.ok);
  await viewerPhone.engine.syncUntilDrained();
  assert.equal(
    flagsOf(viewerPhone.store, s.site.id, s.viewer.actor)[0]?.refusal?.reason,
    "not_allowed",
  );
  assert.equal(
    await count(s.h.pool, "SELECT count(*) AS n FROM equipment_flag"),
    1,
  );

  // Becoming a handler refuses the old cursor: the phone downloads the site
  // again and then holds everyone's flags.
  const otherTech = await s.h.person("Kofi Asante");
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: s.site.id,
      person_id: otherTech,
      roles: ["Technician"],
    }),
  );
  const otherPhone = await s.h.device(otherTech, "other");
  await otherPhone.engine.syncUntilDrained();
  assert.equal(otherPhone.store.records("equipment_flag").length, 0);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    tx.client.query(
      `UPDATE site_member SET roles = ARRAY['Planner'] WHERE person_id = $1 AND site_id = $2`,
      [otherTech, s.site.id],
    ),
  );
  await otherPhone.engine.syncUntilDrained();
  assert.equal(otherPhone.store.records("equipment_flag").length, 1);
});
