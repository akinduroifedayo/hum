import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Receipt } from "@hum/sync";
import { runPmSweep } from "../src/pms.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several HTTP response shapes
type Answer = Record<string, any>;

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
const PUMP_REASON = "Copied from Pump defaults · not switched on yet";

describe("copies of an asset type's default PMs on a new asset (#527)", () => {
  let h: SyncHarness;
  let clock: Date;
  let site: string;
  let hall: string;
  let pump: string;
  let motor: string;
  let planner: { id: string; token: string };
  let admin: string;

  before(async () => {
    clock = day("2026-12-12");
    h = await startSyncHarness({ now: () => clock.getTime() });
    site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
    const types = await h.pool.query<{ id: string; name: string }>(
      "SELECT id, name FROM asset_type WHERE name IN ('Pump', 'Motor')",
    );
    const typeId = (name: string) =>
      types.rows.find((t) => t.name === name)?.id ?? "";
    pump = typeId("Pump");
    motor = typeId("Motor");
    const id = await h.person("Pia Planner");
    await withActor(h.appPool, h.admin, async (tx) => {
      hall = (
        await createRecord(tx, "location", { site_id: site, name: "Hall" })
      ).id;
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: ["Planner"],
      });
    });
    planner = { id, token: (await h.signIn(id)).token };
    admin = (await h.signIn(h.admin)).token;
  });
  after(() => h?.close());

  async function api(
    token: string,
    method: string,
    path: string,
    body?: unknown,
    status = 200,
  ): Promise<Answer> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { ...h.bearer(token), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = (await res.json()) as Answer;
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  }
  const pmPath = (id: string) => `/api/sites/${site}/pms/${id}`;
  const newAsset = (name: string, type: string | null, id = randomUUID()) => ({
    id,
    name,
    location_id: hall,
    parent_id: null,
    asset_type_id: type,
    field_values: {},
  });
  const createAsset = (body: Answer, status = 201) =>
    api(admin, "POST", `/api/sites/${site}/assets`, body, status);
  const push = async (token: string, change: Answer) => {
    const { receipts } = await api(token, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          base: {},
          made_at: clock.toISOString(),
          made_offline: true,
          ...change,
        },
      ],
    });
    return (receipts as Receipt[])[0];
  };
  const copiesOf = async (asset: string) =>
    (
      await h.pool.query(
        `SELECT p.*, p.start_on::text FROM pm p WHERE asset_id=$1
          ORDER BY copied_position NULLS LAST, title`,
        [asset],
      )
    ).rows;

  it("a REST create copies the type's default PMs in order, switched off by Hum with no schedule, once", async () => {
    const body = newAsset("Feed pump", pump);
    await createAsset(body);
    const copies = await copiesOf(body.id);
    assert.deepEqual(
      copies.map((p) => [p.title, p.interval_days, p.lead_days]),
      [
        ["Pump inspection", 30, 3],
        ["Pump yearly service", 365, 7],
      ],
    );
    for (const [i, pm] of copies.entries()) {
      assert.equal(pm.copied_from_type_id, pump);
      assert.equal(pm.copied_from_type_name, "Pump");
      assert.equal(pm.copied_position, i + 1);
      assert.equal(pm.mode, "fixed");
      assert.equal(pm.urgency, "normal");
      assert.equal(pm.tolerance_share, null);
      assert.equal(pm.default_crew_id, null);
      assert.equal(pm.estimated_hours, null);
      assert.deepEqual(pm.parts, []);
      assert.equal(pm.switched_off, true);
      assert.equal(pm.not_switched_on_yet, true);
      assert.equal(pm.switched_off_reason, PUMP_REASON);
      assert.equal(pm.switched_off_by, "system:pm");
      assert.equal(pm.switched_off_by_name, null);
      assert.equal(pm.switched_off_by_import, false);
      assert.equal(pm.start_on_chosen, false);
      assert.equal(pm.schedule, null);
      assert.equal(pm.next_due_on, null);
    }
    assert.ok(copies[0]?.checklist.length > 0);
    for (const step of copies[0]?.checklist ?? [])
      assert.deepEqual(
        { ...step, title: "" },
        {
          section: "",
          kind: "pass_fail",
          title: "",
          required: false,
          reading_min: null,
          reading_max: null,
          reading_unit: null,
        },
      );
    const made = await h.pool.query(
      `SELECT created_by, source FROM audit_entry
        WHERE table_name='pm' AND action='create' AND record_id = ANY($1::uuid[])`,
      [copies.map((p) => p.id)],
    );
    assert.deepEqual(
      made.rows.map((r) => [r.created_by, r.source]),
      [
        ["system:pm", "hum"],
        ["system:pm", "hum"],
      ],
    );

    await createAsset(body, 200);
    assert.equal((await copiesOf(body.id)).length, 2);
  });

  it("a sync create copies them too, and the same create sent again makes no second set", async () => {
    const id = randomUUID();
    const { id: _, ...fields } = newAsset("Return pump", pump, id);
    const create = {
      table: "asset",
      record_id: id,
      op: "create",
      fields: {
        ...fields,
        state: "in_service",
        make: null,
        model: null,
        serial_number: null,
        installed_on: null,
      },
    };
    assert.equal((await push(admin, create))?.outcome, "applied");
    assert.deepEqual(
      (await copiesOf(id)).map((p) => [p.copied_position, p.title]),
      [
        [1, "Pump inspection"],
        [2, "Pump yearly service"],
      ],
    );
    await push(admin, create);
    assert.equal((await copiesOf(id)).length, 2);
  });

  it("copies nothing on a later type change or for no type, and a changed list reaches only assets added after it", async () => {
    const untyped = newAsset("Spare drive", null);
    await createAsset(untyped);
    assert.deepEqual(await copiesOf(untyped.id), []);
    const moved = await push(admin, {
      table: "asset",
      record_id: untyped.id,
      op: "update",
      fields: { asset_type_id: pump },
    });
    assert.equal(moved?.outcome, "applied");
    assert.deepEqual(await copiesOf(untyped.id), []);

    const before = newAsset("Fan motor", motor);
    await createAsset(before);
    const kept = await copiesOf(before.id);
    const list = (
      await h.pool.query("SELECT default_pms FROM asset_type WHERE id=$1", [
        motor,
      ])
    ).rows[0]?.default_pms;
    await withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "asset_type", motor, {
        default_pms: JSON.stringify([
          { ...list[0], title: "Motor check", interval_days: 60, steps: [] },
        ]),
      }),
    );
    assert.deepEqual(await copiesOf(before.id), kept);
    const later = newAsset("Hoist motor", motor);
    await createAsset(later);
    assert.deepEqual(
      (await copiesOf(later.id)).map((p) => [p.title, p.interval_days]),
      [["Motor check", 60]],
    );
  });

  it("the sweep makes no cycles, outcomes or work orders for a copy nobody switched on, and raising one is refused", async () => {
    const body = newAsset("Idle pump", pump);
    await createAsset(body);
    for (const iso of ["2026-12-13", "2027-02-01", "2028-01-01"]) {
      clock = day(iso);
      await runPmSweep(h.appPool, clock);
    }
    const copies = await copiesOf(body.id);
    for (const pm of copies) {
      assert.equal(pm.schedule, null);
      assert.equal(pm.not_switched_on_yet, true);
    }
    const ids = copies.map((p) => p.id);
    const counts = await h.pool.query(
      `SELECT (SELECT count(*) FROM pm_cycle_outcome WHERE pm_id = ANY($1::uuid[]))::int AS outcomes,
        (SELECT count(*) FROM work_order WHERE pm_id = ANY($1::uuid[]))::int AS orders`,
      [ids],
    );
    assert.deepEqual(counts.rows[0], { outcomes: 0, orders: 0 });
    const raised = await api(
      planner.token,
      "POST",
      `${pmPath(ids[0])}/raise`,
      undefined,
      409,
    );
    assert.equal(raised.error, "pm_switched_off");
    clock = day("2026-12-12");
  });

  it("the first switch-on counts from that day with no switched-off cycle; a chosen start date keeps the PM form's rule", async () => {
    clock = day("2026-12-12");
    const body = newAsset("Booster pump", pump);
    await createAsset(body);
    const [inspection, yearly] = await copiesOf(body.id);

    const on = await api(
      planner.token,
      "POST",
      `${pmPath(inspection.id)}/switch-on`,
    );
    assert.equal(on.pm.switched_off, false);
    assert.equal(on.pm.not_switched_on_yet, false);
    assert.equal(on.pm.start_on, "2026-12-12");
    assert.equal(on.pm.start_on_chosen, true);
    assert.equal(on.pm.next_due_on, "2027-01-11");
    assert.deepEqual(on.outcomes, []);

    // A planner sets a start date before switching the copy on.
    const read = await api(planner.token, "GET", pmPath(yearly.id));
    const edited = await api(planner.token, "PATCH", pmPath(yearly.id), {
      version: read.pm.version,
      start_on: "2026-12-20",
    });
    assert.equal(edited.pm.start_on_chosen, true);
    assert.equal(edited.pm.switched_off, true);
    assert.equal(edited.pm.next_due_on, null);
    clock = day("2026-12-15");
    const chosen = await api(
      planner.token,
      "POST",
      `${pmPath(yearly.id)}/switch-on`,
    );
    const plain = await api(
      planner.token,
      "POST",
      `/api/sites/${site}/pms`,
      {
        asset_id: body.id,
        title: "Plain yearly service",
        interval_days: 365,
        lead_days: 7,
        start_on: "2026-12-20",
      },
      201,
    );
    assert.equal(chosen.pm.start_on, "2026-12-20");
    assert.equal(chosen.pm.next_due_on, plain.pm.next_due_on);
    assert.deepEqual(chosen.outcomes, []);

    // Saying so, with the date unchanged, counts as chosen too.
    const other = newAsset("Second booster", pump);
    await createAsset(other);
    const [copy] = await copiesOf(other.id);
    const said = await api(planner.token, "PATCH", pmPath(copy.id), {
      version: copy.version,
      start_on_chosen: true,
    });
    assert.equal(said.pm.start_on, copy.start_on);
    assert.equal(said.pm.start_on_chosen, true);
    await api(
      planner.token,
      "PATCH",
      pmPath(copy.id),
      { version: said.pm.version, start_on_chosen: false },
      400,
    );
    clock = day("2026-12-12");
  });

  it("switching a copy off again records the person and reason, and on again is the normal path", async () => {
    clock = day("2026-12-12");
    const body = newAsset("Sump pump", pump);
    await createAsset(body);
    const [copy] = await copiesOf(body.id);
    await api(planner.token, "POST", `${pmPath(copy.id)}/switch-on`);
    clock = day("2026-12-20");
    const off = await api(
      planner.token,
      "POST",
      `${pmPath(copy.id)}/switch-off`,
      {
        reason: "Line stopped for the season",
      },
    );
    assert.equal(off.pm.switched_off, true);
    assert.equal(off.pm.not_switched_on_yet, false);
    assert.equal(off.pm.switched_off_reason, "Line stopped for the season");
    assert.equal(off.pm.switched_off_by, planner.id);
    assert.equal(off.pm.switched_off_by_name, "Pia Planner");
    clock = day("2027-01-20");
    const on = await api(planner.token, "POST", `${pmPath(copy.id)}/switch-on`);
    assert.equal(on.pm.start_on, "2026-12-12");
    assert.deepEqual(
      on.outcomes.map((o: Answer) => [o.due_on, o.outcome]),
      [["2027-01-11", "switched_off"]],
    );
    clock = day("2026-12-12");
  });

  const activity = async (query: Record<string, string>) =>
    (
      await api(
        admin,
        "GET",
        `/api/sites/${site}/audit?${new URLSearchParams(query)}`,
      )
    ).entries as Answer[];
  const words = (entry: Answer) => [
    entry.action,
    entry.fields.map((f: Answer) => [f.name, f.before, f.after]),
  ];

  it("a type's default PM changes read in DESIGN's words on its Activity, the site trail and the CSV", async () => {
    const gearbox = (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM asset_type WHERE name = 'Gearbox'",
      )
    ).rows[0]?.id as string;
    const read = async () =>
      (
        await h.pool.query("SELECT default_pms FROM asset_type WHERE id = $1", [
          gearbox,
        ])
      ).rows[0]?.default_pms as Answer[];
    const save = (list: Answer[]) =>
      withActor(h.appPool, h.admin, (tx) =>
        updateRecord(tx, "asset_type", gearbox, {
          default_pms: JSON.stringify(list),
        }),
      );
    const [inspection, oil] = await read();
    const check = {
      id: randomUUID(),
      title: "Breather check",
      interval_days: 30,
      lead_days: 3,
      steps: ["Clean the breather", "Check for dust"],
    };
    await save([inspection, oil, check] as Answer[]);
    await save([
      inspection,
      oil,
      { ...check, interval_days: 28, steps: [] },
    ] as Answer[]);
    await save([
      inspection,
      { ...check, interval_days: 28, steps: [] },
      oil,
    ] as Answer[]);
    await save([inspection, oil] as Answer[]);

    const entries = await activity({
      table: "asset_type",
      record: gearbox,
      activity: "Defaults and drawing",
    });
    assert.deepEqual(entries.map(words), [
      [
        "Removed default PM",
        [
          [
            "Breather check",
            "Every 28 days · opens 3 days before · No steps",
            null,
          ],
          ["Copies already on assets", null, "Stay as they are"],
        ],
      ],
      [
        "Moved default PM",
        [["Breather check", "Third in the list", "Second in the list"]],
      ],
      [
        "Edited default PM",
        [
          ["Default PM", null, "Breather check"],
          ["Repeats every", "30 days", "28 days"],
          ["Steps", "Clean the breather\nCheck for dust", "No steps"],
          ["Copies already on assets", null, "Keep 30 days"],
        ],
      ],
      [
        "Added default PM",
        [
          ["Title", null, "Breather check"],
          ["Repeats every", null, "30 days"],
          ["Work order opens", null, "3 days before it is due"],
          ["Steps", null, "Clean the breather\nCheck for dust"],
        ],
      ],
    ]);
    assert.ok(entries.every((e) => e.activityKind === "Defaults and drawing"));

    const trail = await activity({ q: "Gearbox" });
    assert.deepEqual(
      trail
        .filter((e) => e.table === "asset_type" && !e.created)
        .map((e) => e.action),
      [
        "Removed default PM",
        "Moved default PM",
        "Edited default PM",
        "Added default PM",
      ],
    );
    const res = await h.app.request(
      `http://hum.test/api/sites/${site}/audit/exports`,
      {
        method: "POST",
        headers: { ...h.bearer(admin), "content-type": "application/json" },
        body: JSON.stringify({ q: "Gearbox" }),
      },
    );
    assert.equal(res.status, 200);
    const csv = await res.text();
    for (const line of [
      "Added default PM",
      "Moved default PM",
      "Third in the list",
      "Keep 30 days",
    ])
      assert.ok(csv.includes(line), line);
  });

  it("a new asset's Activity has one entry by Hum for its copies, and a copy's filler start date doesn't show", async () => {
    clock = day("2026-12-12");
    const body = newAsset("Transfer pump", pump);
    await createAsset(body);
    const entries = await activity({ table: "asset", record: body.id });
    const copied = entries.filter((e) => e.actorName === "Hum");
    assert.deepEqual(copied.map(words), [
      [
        "Copied 2 PMs from Pump defaults",
        [["Switched off", null, "All 2 not switched on yet"]],
      ],
    ]);
    assert.equal(copied[0]?.source, "Hum");
    assert.equal(copied[0]?.created, false);

    const [copy] = await copiesOf(body.id);
    const made = (await activity({ table: "pm", record: copy.id })).at(-1);
    const names = made?.fields.map((f: Answer) => f.name);
    assert.ok(!names.includes("Start date"), JSON.stringify(names));
    assert.ok(made?.fields.some((f: Answer) => f.after === PUMP_REASON));

    const read = await api(planner.token, "GET", pmPath(copy.id));
    await api(planner.token, "PATCH", pmPath(copy.id), {
      version: read.pm.version,
      start_on: "2026-12-20",
    });
    const [chosen] = await activity({ table: "pm", record: copy.id });
    assert.deepEqual(
      chosen?.fields.map((f: Answer) => f.name),
      ["Start date"],
    );
  });

  it("a person who switches a copy off with Hum's words reads as that person", async () => {
    clock = day("2026-12-12");
    const body = newAsset("Wash pump", pump);
    await createAsset(body);
    const [copy] = await copiesOf(body.id);
    await api(planner.token, "POST", `${pmPath(copy.id)}/switch-on`);
    const off = await api(
      planner.token,
      "POST",
      `${pmPath(copy.id)}/switch-off`,
      { reason: PUMP_REASON },
    );
    assert.equal(off.pm.switched_off_by_name, "Pia Planner");
    assert.equal(off.pm.not_switched_on_yet, false);
    const [latest] = await activity({ table: "pm", record: copy.id });
    assert.equal(latest?.actorName, "Pia Planner");
    assert.equal(latest?.source, "Person");
  });
});
