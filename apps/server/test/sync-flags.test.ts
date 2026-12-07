import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type FlagActor, MAX_FLAG_PHOTO_LENGTH } from "@hum/session";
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
import { PHOTO_PAGE_LIMIT } from "../src/sync.ts";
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

  // A photo the handler's phone holds goes when handling stops: the phone
  // downloads the site again with only its own flags.
  const withPhoto = raiseFlag(techPhone.store, s.site.id, {
    name: "Pump with a photo",
    location_id: s.line.id,
    near_asset_id: null,
    note: "Behind the panel",
    photo: PHOTO,
  });
  assert.ok(withPhoto.ok);
  await techPhone.engine.syncUntilDrained();
  await otherPhone.engine.syncUntilDrained();
  assert.equal(otherPhone.store.records("equipment_flag").length, 2);
  assert.equal(otherPhone.store.records("equipment_flag_photo").length, 1);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    tx.client.query(
      `UPDATE site_member SET roles = ARRAY['Team lead'] WHERE person_id = $1 AND site_id = $2`,
      [otherTech, s.site.id],
    ),
  );
  await otherPhone.engine.syncUntilDrained();
  assert.equal(otherPhone.store.records("equipment_flag").length, 0);
  assert.equal(otherPhone.store.records("equipment_flag_photo").length, 0);
});

test("photo pulls stay bounded: at most six photos a pull across sites, interleaved with records, none lost", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const tech = await h.person("Marcus Bell");
  const planner = await h.person("Dana Ruiz");
  const siteA = await h.createSite("Flag Plant", [tech], ["Technician"]);
  const siteB = await h.createSite("Second Plant", [tech], ["Technician"]);
  const places = await withActor(h.pool, h.admin, async (tx) => {
    const made: Record<string, string> = {};
    for (const site of [siteA, siteB]) {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: planner,
        roles: ["Planner"],
      });
      made[site.id] = (
        await createRecord(tx, "location", { site_id: site.id, name: "Line" })
      ).id;
    }
    return made;
  });
  // Photos at the declared most, each one different.
  const big = (i: number) =>
    `/9j/${String(i).padStart(4, "0")}${"A".repeat(MAX_FLAG_PHOTO_LENGTH - 8)}`;
  let faults: FaultInjectingTransport | undefined;
  const phone = await h.device(tech, "tech-phone", (http) => {
    faults = new FaultInjectingTransport(http, {}, 7);
    return faults;
  });
  assert.ok(faults);
  await phone.engine.syncUntilDrained();
  const sent = new Map<string, string>();
  const raise = (site: string, i: number) => {
    const raised = raiseFlag(phone.store, site, {
      name: `Pump ${i}`,
      location_id: places[site] ?? "",
      near_asset_id: null,
      note: null,
      photo: big(i),
    });
    assert.ok(raised.ok);
    sent.set(raised.id, big(i));
  };
  // Queued with no signal, then records between them on the server.
  faults.setProfile({ offline: true });
  for (let i = 0; i < 4; i++) raise(siteA.id, i);
  faults.setProfile({ offline: false });
  await phone.engine.syncUntilDrained();
  await withActor(h.pool, h.admin, async (tx) => {
    for (let i = 0; i < 3; i++)
      await createRecord(tx, "location", {
        site_id: siteA.id,
        name: `Bay ${i}`,
      });
  });
  faults.setProfile({ offline: true });
  for (let i = 4; i < 8; i++) raise(siteA.id, i);
  for (let i = 8; i < 11; i++) raise(siteB.id, i);
  faults.setProfile({ offline: false });
  await phone.engine.syncUntilDrained();
  assert.equal(phone.store.pendingCount(), 0);
  // The phone keeps its own photos after they upload.
  const expectedPhotos = new Set<string>();
  for (const flag of [siteA, siteB].flatMap((site) =>
    flagsOf(phone.store, site.id, {
      id: tech,
      name: "Marcus Bell",
      role: "Technician",
    }),
  )) {
    assert.ok(flag.photo_id);
    expectedPhotos.add(flag.photo_id);
    assert.equal(flagPhotoOf(phone.store, flag.photo_id), sent.get(flag.id));
  }

  // A handler's new phone downloads both sites.
  const pulls: { photos: string[]; bytes: number }[] = [];
  const deliveredPhotos = new Set<string>();
  const handler = await h.device(planner, "planner-phone", (http) => ({
    push: (request, signal) => http.push(request, signal),
    async pull(request, signal) {
      const response = await http.pull(request, signal);
      const photos = response.pages
        .flatMap((p) => p.rows)
        .filter((r) => r.table === "equipment_flag_photo")
        .map(({ row }) => row.id);
      for (const id of photos) deliveredPhotos.add(id);
      pulls.push({
        photos,
        bytes: Buffer.byteLength(JSON.stringify(response)),
      });
      return response;
    },
  }));
  await handler.engine.syncUntilDrained();
  assert.ok(pulls.length >= 2, JSON.stringify(pulls));
  for (const pull of pulls) {
    assert.ok(pull.photos.length <= PHOTO_PAGE_LIMIT, JSON.stringify(pulls));
    assert.equal(new Set(pull.photos).size, pull.photos.length);
    assert.ok(
      pull.bytes < (PHOTO_PAGE_LIMIT + 1) * MAX_FLAG_PHOTO_LENGTH,
      `a pull carried ${pull.bytes} bytes`,
    );
  }
  // An older in-flight transaction can hold the cursor floor back and replay a photo.
  assert.equal(expectedPhotos.size, 11);
  assert.deepEqual(
    deliveredPhotos,
    expectedPhotos,
    "every requested photo arrived",
  );
  const actor = { id: planner, name: "Dana Ruiz", role: "Planner" as const };
  const held = [siteA, siteB].flatMap((site) =>
    flagsOf(handler.store, site.id, actor),
  );
  assert.equal(held.length, 11);
  for (const flag of held)
    assert.equal(
      flagPhotoOf(handler.store, flag.photo_id ?? ""),
      sent.get(flag.id),
    );
  assert.equal(
    handler.store.records("location").filter((r) => r.site_id === siteA.id)
      .length,
    4,
    "records between the photos arrive too",
  );
});
