#!/usr/bin/env node
/**
 * Time-based asset PMs (#518) on top of the base fixture, at Dallas Plant 02,
 * for the PM list, PM page, setup and a work order made by a PM. Every name
 * is made up.
 *
 *   HUM_FIXTURE=pms pnpm dev:fixture
 *   node scripts/dev-fixture-pms.mjs        (again later; safe to repeat)
 *
 * Dates count from today, so each run shows the same states:
 * - two PMs on Drive Motor M-304: the bearing one has opened its work
 *   order; the terminal box one finished its first cycle early
 * - a floating filter change on Cooling Fan F-304 with work defaults, not due yet
 * - a weekly guard check on Palletizer PZ-1 with a 20% tolerance of its own
 *   and one skipped cycle in its history
 * - a hinge check on Dock Leveller DL-1, paused because DL-1 is Out of service
 * - a film carriage check on Stretch Wrapper SW-2, ended because SW-2 is retired
 * and, for what a PM carries (#521), on Air Compressor AC-2 and others:
 * - the checklist template "Air intake inspection"
 * - "Inspect air intake and filters": a sectioned checklist, an ordinary and
 *   an approved safety instruction, planned parts and four versions by Priya
 *   and Sam; its open work order never started and is still on version 1
 * - "Check palletizer drive chain": its work order started and went back to
 *   Scheduled, so it keeps its version
 * - "Drain compressor receiver": what it carries, and no open order yet
 * - "Check cooling fan vibration": its work order is In progress with Dana,
 *   for running a PM checklist on a phone
 * and, for a PM's state and early raise (#520):
 * - "Tighten case sealer belts": paused, with its open work order flagged
 * - "Check dock leveller safety legs": paused and switched off by Priya
 * - "Test compressor relief valve": switched off by Priya, its work order open
 * - "Inspect compressor belt guard": imported switched off for review
 * - every PM on Conveyor C-14: copied from the Conveyor type's defaults and
 *   not switched on yet
 * - "Grease tray former bearings": last done more than one interval ago with
 *   no open work order, so Priya can raise one early (for three weeks after
 *   the run that adds it)
 * - "Check label applicator rollers": last done more than one interval ago,
 *   with its next work order open
 * and adds Hana Kowalczyk, a Viewer at D02.
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { mediaDigest, sha256 } from "../packages/sync/src/sha256.ts";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
const { hashPassword } = await import("../apps/server/src/passwords.ts");
const { applyAssetCommand } = await import("../apps/server/src/assets.ts");
const { createPmsService } = await import("../apps/server/src/pms.ts");
const { applyWorkOrderCommand } = await import(
  "../apps/server/src/work-orders.ts"
);

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

const viewer = ["Hana Kowalczyk", "hana.kowalczyk@example.test"];

async function api(path, { token, body, method = "POST" } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function tokenFor(email) {
  const res = await api("/api/auth/sign-in", {
    body: {
      email,
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-17900000d518",
    },
  });
  if (res.status !== 200 || !res.json?.token)
    throw new Error(`sign-in for ${email} failed: ${res.status}`);
  return res.json.token;
}

const dayFrom = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Day shift works Monday to Friday. */
const weekdayFrom = (days) =>
  [0, 1, 2]
    .map((n) => dayFrom(days + n))
    .find((day) => new Date(day).getUTCDay() % 6 !== 0);

const one = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];

export async function seedPms(pool) {
  const found = await one(
    pool,
    `SELECT p.id AS admin, p.organisation_id, s.id AS site
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.code = 'D02' AND s.deleted_at IS NULL
     ORDER BY p.created_at LIMIT 1`,
  );
  if (!found) throw new Error("run pnpm dev:fixture first (no D02 site)");
  const { admin, organisation_id: organisation, site } = found;

  const wrapper = "Stretch Wrapper SW-2";
  for (const name of [
    wrapper,
    "Air Compressor AC-2",
    "Case Sealer CS-1",
    "Tray Former TF-1",
    "Label Applicator LA-1",
  ])
    await withActor(pool, admin, async (tx) => {
      if (
        await one(
          tx.client,
          "SELECT 1 FROM asset WHERE site_id = $1 AND name = $2",
          [site, name],
        )
      )
        return;
      const line = await one(
        tx.client,
        "SELECT location_id FROM asset WHERE site_id = $1 AND name = 'Drive Motor M-304'",
        [site],
      );
      await createRecord(tx, "asset", {
        site_id: site,
        name,
        location_id: line.location_id,
        parent_id: null,
      });
    });

  await withActor(pool, admin, async (tx) => {
    const there = await one(tx.client, "SELECT 1 FROM login WHERE email = $1", [
      viewer[1],
    ]);
    if (there) return;
    const person = await createRecord(tx, "person", {
      organisation_id: organisation,
      name: viewer[0],
    });
    await createRecord(tx, "login", {
      organisation_id: organisation,
      person_id: person.id,
      email: viewer[1],
      password_hash: await hashPassword(password),
    });
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: person.id,
      roles: ["Viewer"],
    });
  });

  const assetId = async (name) => {
    const row = await one(
      pool,
      "SELECT id, state FROM asset WHERE site_id = $1 AND name = $2",
      [site, name],
    );
    if (!row) throw new Error(`run pnpm dev:fixture first (no ${name})`);
    return row;
  };
  const refs = await one(
    pool,
    `SELECT (SELECT id FROM site_crew WHERE site_id = $1 AND name = 'Crew A') AS crew,
            (SELECT t.id FROM work_sub_type t JOIN site s ON s.organisation_id = t.organisation_id
              WHERE s.id = $1 AND t.work_type = 'preventive' AND t.name = 'Filter change') AS filter`,
    [site],
  );

  const priya = await tokenFor("priya.nair@example.test");
  const ada = await tokenFor("ada.admin@example.test");
  const dana = await tokenFor("dana.reyes@example.test");
  const sam = await tokenFor("sam.kim@example.test");
  const must = async (what, path, token, body, method = "POST") => {
    const res = await api(path, { token, body, method });
    if (res.status !== 200)
      throw new Error(`${what}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  const pmPath = `/api/sites/${site}/pms`;
  const listed = await api(pmPath, { method: "GET", token: priya });
  if (listed.status !== 200)
    throw new Error(
      `listing PMs: ${listed.status} ${JSON.stringify(listed.json)}`,
    );
  const have = new Set(listed.json.pms.map((pm) => pm.title));

  const personOf = async (email) =>
    (await one(pool, "SELECT person_id FROM login WHERE email = $1", [email]))
      .person_id;
  const priyaId = await personOf("priya.nair@example.test");
  const danaId = await personOf("dana.reyes@example.test");

  /** Plans and schedules a PM's order on Day shift, then Dana starts it. */
  const startOrder = async (orderId, fields = {}) => {
    const wo = `/api/work-orders/${orderId}`;
    await must("planning", `${wo}/plan`, priya, { from: "approved" });
    await withActor(pool, priyaId, async (tx) =>
      updateRecord(tx, "work_order", orderId, {
        scheduled_day: weekdayFrom(0),
        scheduled_shift_id: (
          await one(
            tx.client,
            "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Day shift'",
            [site],
          )
        ).id,
        ...fields,
      }),
    );
    await must("scheduling", `${wo}/schedule`, priya, { from: "planned" });
    await must("starting", `${wo}/start`, dana, { from: "scheduled" });
    return wo;
  };

  /**
   * Preventive close-out needs a checklist and fields this fixture doesn't
   * fill, so Ada lifts the site's rule for one completion and puts it back.
   */
  const withoutCloseOut = async (complete) => {
    const settingPath = `/api/sites/${site}/close-out-settings`;
    const setting = await must(
      "reading close-out",
      settingPath,
      ada,
      undefined,
      "GET",
    );
    const lists = Object.fromEntries(
      Object.entries(setting.lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([list, entries]) => [
            list,
            entries.map((e) => ({
              key: e.key,
              name: e.name,
              retired: e.retired_at !== null,
            })),
          ]),
        ),
      ]),
    );
    const save = async (rules) =>
      await must(
        "saving close-out",
        settingPath,
        ada,
        {
          version: (
            await must("reading close-out", settingPath, ada, undefined, "GET")
          ).version,
          rules,
          lists,
        },
        "PUT",
      );
    await save({
      ...setting.rules,
      preventive: { required: [], close_automatically: false },
    });
    try {
      await complete();
    } finally {
      await save(setting.rules);
    }
  };

  const add = async (token, asset, fields) => {
    if (have.has(fields.title)) return null;
    const made = await api(pmPath, {
      token,
      body: {
        asset_id: (await assetId(asset)).id,
        mode: "fixed",
        lead_days: 0,
        sub_type_id: null,
        estimated_hours: null,
        default_crew_id: null,
        urgency: "normal",
        ...fields,
      },
    });
    if (made.status !== 201)
      throw new Error(
        `adding ${fields.title}: ${made.status} ${JSON.stringify(made.json)}`,
      );
    return made.json;
  };

  await add(priya, "Drive Motor M-304", {
    title: "Inspect drive motor bearings",
    interval_days: 28,
    start_on: dayFrom(-20),
    lead_days: 10,
    estimated_hours: 1,
    default_crew_id: refs.crew,
  });
  const terminal = await add(priya, "Drive Motor M-304", {
    title: "Check drive motor terminal box",
    interval_days: 28,
    start_on: dayFrom(-19),
    lead_days: 10,
  });
  if (terminal) {
    // Through the work order's own steps, so the PM scores the cycle itself.
    const order = await one(
      pool,
      "SELECT id FROM work_order WHERE pm_id = $1 AND status = 'approved'",
      [terminal.pm.id],
    );
    const wo = await startOrder(order.id);
    await withoutCloseOut(() =>
      must("completing", `${wo}/complete`, dana, { from: "in_progress" }),
    );
  }
  await add(priya, "Cooling Fan F-304", {
    title: "Change cooling fan filter",
    mode: "floating",
    interval_days: 90,
    start_on: dayFrom(30),
    lead_days: 7,
    sub_type_id: refs.filter,
    estimated_hours: 1.5,
    default_crew_id: refs.crew,
    urgency: "high",
  });
  const guards = await add(ada, "Palletizer PZ-1", {
    title: "Check palletizer guards and interlocks",
    interval_days: 7,
    start_on: dayFrom(-1),
    lead_days: 2,
    tolerance_share: 0.2,
  });
  if (guards) {
    const skipped = await api(`${pmPath}/${guards.pm.id}/skip`, {
      token: priya,
      body: {
        cycle_index: guards.pm.cycle_index,
        reason: "Line 3 stopped all week for the conveyor refit.",
      },
    });
    if (skipped.status !== 200)
      throw new Error(
        `skipping a guards cycle: ${skipped.status} ${JSON.stringify(skipped.json)}`,
      );
  }
  await add(priya, "Dock Leveller DL-1", {
    title: "Lubricate dock leveller hinges",
    interval_days: 60,
    start_on: dayFrom(10),
    lead_days: 5,
  });
  const leveller = await assetId("Dock Leveller DL-1");
  if (leveller.state === "in_service") {
    const paused = await api(`/api/assets/${leveller.id}/state`, {
      token: priya,
      body: {
        from: "in_service",
        to: "out_of_service",
        reason: "Hydraulic pump sent out for repair.",
      },
    });
    if (paused.status !== 200)
      throw new Error(
        `taking DL-1 out of service: ${paused.status} ${JSON.stringify(paused.json)}`,
      );
  }

  const ended = await add(priya, wrapper, {
    title: "Check stretch wrapper film carriage",
    interval_days: 14,
    start_on: dayFrom(-3),
    lead_days: 2,
  });
  if (ended)
    await must(
      `retiring ${wrapper}`,
      `/api/assets/${ended.pm.asset_id}/retire`,
      ada,
      {
        reason: "Replaced by the new wrapper on Line 3.",
        children: "move_up",
        child_ids: [],
      },
    );

  await seedContents({
    pmPath,
    priya,
    sam,
    add,
    must,
    startOrder,
    danaId,
  });
  await seedStates({
    pool,
    site,
    admin,
    priya,
    priyaId,
    pmPath,
    have,
    add,
    must,
    assetId,
    withoutCloseOut,
  });

  console.log(
    `PMs at D02: six on five assets, one open work order made by a PM, ` +
      `one cycle done early, one skipped, one paused, one ended; ` +
      `four more carry checklists, instructions and parts. ` +
      `States: paused with a flagged order on CS-1, paused and switched off ` +
      `on DL-1, switched off and imported on AC-2, copied from defaults on ` +
      `C-14, last done over one interval ago on TF-1 (raise it) and LA-1 ` +
      `(order open). ` +
      `${viewer[0]} (${viewer[1]}) is a Viewer.`,
  );
}

/** A fixed PM is first due one interval after its start date. */
async function seedStates({
  pool,
  site,
  admin,
  priya,
  priyaId,
  pmPath,
  have,
  add,
  must,
  assetId,
  withoutCloseOut,
}) {
  const setState = (id, from, to, reason) =>
    must(`moving an asset to ${to}`, `/api/assets/${id}/state`, priya, {
      from,
      to,
      reason,
    });
  const switchOff = (made, reason) =>
    must(
      `switching off ${made.pm.title}`,
      `${pmPath}/${made.pm.id}/switch-off`,
      priya,
      { reason },
    );

  const sealer = await add(priya, "Case Sealer CS-1", {
    title: "Tighten case sealer belts",
    interval_days: 30,
    start_on: dayFrom(2 - 30),
    lead_days: 7,
  });
  if (sealer)
    await setState(
      sealer.pm.asset_id,
      "in_service",
      "out_of_service",
      "Waiting for a replacement drive belt.",
    );

  const legs = await add(priya, "Dock Leveller DL-1", {
    title: "Check dock leveller safety legs",
    interval_days: 30,
    start_on: dayFrom(6 - 30),
    lead_days: 3,
  });
  if (legs)
    await switchOff(legs, "The safety legs are replaced with the pump.");

  const valve = await add(priya, "Air Compressor AC-2", {
    title: "Test compressor relief valve",
    interval_days: 90,
    start_on: dayFrom(4 - 90),
    lead_days: 10,
  });
  if (valve) await switchOff(valve, "The insurer's engineer tests it now.");

  const imported = "Inspect compressor belt guard";
  if (!have.has(imported)) {
    const { id: asset_id } = await assetId("Air Compressor AC-2");
    await withActor(pool, admin, async (tx) => {
      await tx.client.query("SELECT set_config('hum.source', 'import', true)");
      await createRecord(tx, "pm", {
        site_id: site,
        asset_id,
        title: imported,
        interval_days: 30,
        start_on: dayFrom(12 - 30),
        lead_days: 5,
      });
    });
  }

  const conveyor = "Conveyor C-14";
  const there = await one(
    pool,
    "SELECT 1 FROM asset WHERE site_id = $1 AND name = $2",
    [site, conveyor],
  );
  if (!there) {
    const refs = await one(
      pool,
      `SELECT (SELECT location_id FROM asset WHERE site_id = $1 AND name = 'Drive Motor M-304') AS location,
              (SELECT t.id FROM asset_type t JOIN site s ON s.organisation_id = t.organisation_id
                WHERE s.id = $1 AND t.name = 'Conveyor' AND t.deleted_at IS NULL) AS type`,
      [site],
    );
    // Only the API copies a type's default PMs to a new asset.
    const made = await api(`/api/sites/${site}/assets`, {
      token: priya,
      body: {
        id: randomUUID(),
        name: conveyor,
        location_id: refs.location,
        parent_id: null,
        asset_type_id: refs.type,
        field_values: {},
      },
    });
    if (made.status !== 201)
      throw new Error(
        `adding ${conveyor}: ${made.status} ${JSON.stringify(made.json)}`,
      );
  }

  // One transaction, so the running server's sweep can't open the next order
  // half way.
  const finishedBefore = async (asset, fields, done, after) => {
    if (have.has(fields.title)) return null;
    const { id: asset_id } = await assetId(asset);
    const at = new Date(Date.now() + done * 86_400_000);
    const now = () => at.getTime();
    const ok = (what, result) => {
      if ("error" in result)
        throw new Error(`${what} ${fields.title}: ${JSON.stringify(result)}`);
      return result;
    };
    await withoutCloseOut(() =>
      withActor(pool, priyaId, async (tx) => {
        const made = ok(
          "adding",
          await createPmsService(pool, now).save(
            priyaId,
            site,
            null,
            {
              asset_id,
              mode: "fixed",
              sub_type_id: null,
              estimated_hours: null,
              default_crew_id: null,
              urgency: "normal",
              ...fields,
            },
            { tx, id: randomUUID() },
          ),
        );
        const order = made.open_work_order.id;
        const move = async (kind, from) =>
          ok(
            kind,
            await applyWorkOrderCommand(
              tx,
              priyaId,
              order,
              { kind, from },
              site,
              null,
              now,
            ),
          );
        await move("plan", "approved");
        const shift = await one(
          tx.client,
          "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Day shift'",
          [site],
        );
        await updateRecord(tx, "work_order", order, {
          // The fixture's shifts start later than that day, so it can't go there.
          scheduled_day: weekdayFrom(0),
          scheduled_shift_id: shift.id,
        });
        await move("schedule", "planned");
        await move("start", "scheduled");
        await move("complete", "in_progress");
        if (after) ok("after", await after(tx, asset_id, at));
      }),
    );
    return asset_id;
  };

  const former = await finishedBefore(
    "Tray Former TF-1",
    {
      title: "Grease tray former bearings",
      interval_days: 30,
      start_on: dayFrom(-62 - 30),
      lead_days: 5,
    },
    -62,
    // Out of service since, so no cycle in between opened a work order.
    (tx, id, at) =>
      applyAssetCommand(
        tx,
        priyaId,
        id,
        {
          kind: "state",
          from: "in_service",
          to: "out_of_service",
          reason: "The tray line stopped for the season.",
        },
        undefined,
        null,
        at,
      ),
  );
  if (former)
    await setState(
      former,
      "out_of_service",
      "in_service",
      "The tray line runs again.",
    );

  await finishedBefore(
    "Label Applicator LA-1",
    {
      title: "Check label applicator rollers",
      interval_days: 30,
      start_on: dayFrom(-28 - 30),
      lead_days: 10,
    },
    -34,
  );
}

const step = (section, title, over = {}) => ({
  section,
  kind: "pass_fail",
  title,
  required: false,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  ...over,
});

const intakeSteps = [
  step("Intake", "Check intake grille is clear", { required: true }),
  step("Intake", "Record filter condition", { kind: "note" }),
  step("Pressure", "Read differential pressure across the filter", {
    kind: "reading",
    required: true,
    reading_min: 0,
    reading_max: 5,
    reading_unit: "kPa",
  }),
  step("Pressure", "Check filter housing seal"),
];

/** A one-page PDF, so the approval view can show it. */
function pdfOf(text) {
  const body = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  objects.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const n of at) out += `${String(n).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

async function seedContents({
  pmPath,
  priya,
  sam,
  add,
  must,
  startOrder,
  danaId,
}) {
  const patch = async (token, id, fields) => {
    const current = await must(
      "reading a PM",
      `${pmPath}/${id}`,
      token,
      undefined,
      "GET",
    );
    return must(
      "changing a PM",
      `${pmPath}/${id}`,
      token,
      { version: current.pm.version, ...fields },
      "PATCH",
    );
  };
  const instruct = async (token, pm, title, safety, fileName) => {
    const bytes = pdfOf(title);
    const file = {
      version_id: crypto.randomUUID(),
      file_name: fileName,
      mime_type: "application/pdf",
      byte_size: bytes.length,
      part_size: 64 * 1024,
      part_count: 1,
      digest: mediaDigest([sha256(bytes)]),
    };
    const made = await api("/api/documents", {
      token,
      body: {
        owner: { kind: "pm", id: pm },
        kind: "instruction",
        title,
        safety,
        file,
      },
    });
    if (made.status !== 201)
      throw new Error(
        `adding ${title}: ${made.status} ${JSON.stringify(made.json)}`,
      );
    const res = await fetch(
      `${server}/api/document-versions/${made.json.version_id}/parts/0`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": Buffer.from(sha256(bytes)).toString("hex"),
        },
        body: bytes,
      },
    );
    if (!res.ok)
      throw new Error(`uploading ${title}: ${res.status} ${await res.text()}`);
    return { version: made.json.version_id, digest: file.digest };
  };
  const openOrder = async (token, id) =>
    (await must("reading a PM", `${pmPath}/${id}`, token, undefined, "GET"))
      .open_work_order;

  const intake = await add(priya, "Air Compressor AC-2", {
    title: "Inspect air intake and filters",
    interval_days: 30,
    start_on: dayFrom(-25),
    lead_days: 7,
    estimated_hours: 1,
    checklist: intakeSteps,
  });
  if (intake) {
    const id = intake.pm.id;
    await must(
      "saving a template",
      `${pmPath}/${id}/checklist/template`,
      priya,
      {
        name: "Air intake inspection",
      },
    );
    await instruct(
      priya,
      id,
      "Filter change guide",
      false,
      "filter-change-guide.pdf",
    );
    const safety = await instruct(
      sam,
      id,
      "Compressor intake isolation",
      true,
      "compressor-intake-isolation.pdf",
    );
    await must(
      "approving",
      `/api/document-versions/${safety.version}/approve`,
      sam,
      {
        digest: safety.digest,
      },
    );
    await patch(priya, id, {
      parts: [
        { name: "Intake filter FIL-20", quantity: 2 },
        { name: "Housing gasket", quantity: 1 },
      ],
    });
  }

  const chain = await add(priya, "Palletizer PZ-1", {
    title: "Check palletizer drive chain",
    interval_days: 14,
    start_on: dayFrom(-11),
    lead_days: 5,
    checklist: [
      step("", "Check chain tension", { required: true }),
      step("", "Measure chain slack", {
        kind: "reading",
        reading_min: 10,
        reading_max: 20,
        reading_unit: "mm",
      }),
    ],
  });
  if (chain) {
    const order = await openOrder(priya, chain.pm.id);
    const wo = await startOrder(order.id);
    await must("moving back", `${wo}/back`, sam, {
      from: "in_progress",
      reason: "Line 3 needed the palletizer for the rush order.",
    });
    await patch(priya, chain.pm.id, {
      parts: [{ name: "Chain lubricant", quantity: 0.5 }],
    });
  }

  await add(priya, "Air Compressor AC-2", {
    title: "Drain compressor receiver",
    interval_days: 90,
    start_on: dayFrom(40),
    lead_days: 5,
    checklist: [
      step("", "Open the drain valve until the water stops", {
        required: true,
      }),
      step("", "Note how much water came out", { kind: "note" }),
    ],
    parts: [{ name: "Drain valve seal", quantity: 1 }],
  });

  const fan = await add(priya, "Cooling Fan F-304", {
    title: "Check cooling fan vibration",
    interval_days: 30,
    start_on: dayFrom(-28),
    lead_days: 5,
    checklist: [
      step("Before", "Lock out the fan", { required: true }),
      step("Checks", "Read vibration at the bearing", {
        kind: "reading",
        required: true,
        reading_min: 0,
        reading_max: 4.5,
        reading_unit: "mm/s",
      }),
      step("Checks", "Blades clean and undamaged"),
      step("After", "Remove the lockout", { required: true }),
    ],
    parts: [{ name: "Fan bearing grease", quantity: 0.25 }],
  });
  if (fan) {
    const order = await openOrder(priya, fan.pm.id);
    await startOrder(order.id, { lead_id: danaId });
  }
}

export async function runPms() {
  if (!password) throw new Error("cannot read the fixture password");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await seedPms(pool);
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runPms();
