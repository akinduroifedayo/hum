import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Role } from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Invented sample data only.
const PART = 64 * 1024;

let h: SyncHarness;
let site: string;
let clock: Date;
const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const on = (n: number) => date(n).toISOString().slice(0, 10);
const people = new Map<Role, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several HTTP response shapes
type Answer = Record<string, any>;

async function call(
  role: Role,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(role)?.token ?? ""),
      "content-type": raw ? "application/octet-stream" : "application/json",
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    body: (type.includes("json")
      ? await res.json()
      : { bytes: (await res.arrayBuffer()).byteLength }) as Answer,
  };
}

async function api(
  role: Role,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
) {
  const res = await call(role, method, path, body);
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
}

const list = () => `/api/sites/${site}/pms`;
const path = (id: string) => `${list()}/${id}`;

async function makeAsset(name: string) {
  return withActor(h.appPool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site,
      name,
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: "Sample Pump",
      })
    ).id;
  });
}

const steps = [
  {
    section: "Before",
    kind: "pass_fail",
    title: "Lock out the drive",
    required: true,
    reading_min: null,
    reading_max: null,
    reading_unit: null,
  },
  {
    section: "Checks",
    kind: "reading",
    title: "Seal temperature",
    required: true,
    reading_min: 10,
    reading_max: 60,
    reading_unit: "°C",
  },
];
const parts = [
  { name: "Seal kit", quantity: 1 },
  { name: "Grease", quantity: 0.25 },
];

async function make(name: string, overrides: Record<string, unknown> = {}) {
  return api(
    "Planner",
    "POST",
    list(),
    {
      asset_id: await makeAsset(name),
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      ...overrides,
    },
    201,
  );
}

async function patch(pm: string, fields: Record<string, unknown>) {
  const current = await api("Planner", "GET", path(pm));
  return api("Planner", "PATCH", path(pm), {
    version: current.pm.version,
    ...fields,
  });
}

async function sweep(day: number) {
  clock = date(day);
  return runPmSweep(h.appPool, clock);
}

function fileOf(name: string) {
  const bytes = randomBytes(PART + 10);
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    chunks.push(bytes.subarray(at, at + PART));
  return {
    chunks,
    meta: {
      version_id: randomUUID(),
      file_name: name,
      mime_type: "application/pdf",
      byte_size: bytes.length,
      part_size: PART,
      part_count: chunks.length,
      digest: mediaDigest(chunks.map((p) => sha256(p))),
    },
  };
}

async function upload(versionId: string, file: ReturnType<typeof fileOf>) {
  let last: Answer | undefined;
  for (const [i, chunk] of file.chunks.entries())
    last = (
      await call(
        "Planner",
        "PUT",
        `/api/document-versions/${versionId}/parts/${i}`,
        chunk,
        {
          "x-hum-part-sha256": createHash("sha256").update(chunk).digest("hex"),
        },
      )
    ).body;
  assert.ok(last?.verified_at, JSON.stringify(last));
}

/** Adds an instruction to the PM and uploads its first version. */
async function instruct(pm: string, title: string) {
  const file = fileOf("seal-change.pdf");
  const made = await api(
    "Planner",
    "POST",
    "/api/documents",
    {
      owner: { kind: "pm", id: pm },
      kind: "instruction",
      title,
      file: file.meta,
    },
    201,
  );
  await upload(made.version_id, file);
  return { id: made.document_id as string, version: made.version_id as string };
}

async function newVersion(documentId: string) {
  const file = fileOf("seal-change-v2.pdf");
  const made = await api(
    "Planner",
    "POST",
    `/api/documents/${documentId}/versions`,
    file.meta,
    201,
  );
  await upload(made.version_id, file);
  return made.version_id as string;
}

async function openOrder(pm: string): Promise<string> {
  const detail = await api("Planner", "GET", path(pm));
  assert.ok(detail.open_work_order?.id, "an open work order");
  return detail.open_work_order.id;
}

async function order(id: string) {
  return (
    await h.pool.query(
      "SELECT pm_version, pm_version_id, planned_parts, pm_due_on::text FROM work_order WHERE id=$1",
      [id],
    )
  ).rows[0];
}

async function orderSteps(id: string) {
  return (
    await h.pool.query(
      `SELECT title, from_pm_version_id, from_template_id FROM checklist_step
        WHERE work_order_id=$1 AND deleted_at IS NULL ORDER BY position`,
      [id],
    )
  ).rows;
}

async function orderInstructions(id: string) {
  return (
    await h.pool.query(
      `SELECT d.id, d.title, d.archived_at, v.id AS version_id, v.copied_from_id, v.number
        FROM document d JOIN document_version v ON v.id = d.issued_version_id
        WHERE d.work_order_id=$1 ORDER BY d.created_at`,
      [id],
    )
  ).rows;
}

async function move(
  id: string,
  kind: string,
  from: string,
  role: Role = "Planner",
  reason?: string,
) {
  return api(role, "POST", `/api/work-orders/${id}/${kind}`, {
    from,
    ...(reason && { reason }),
  });
}

const apply = (
  pm: string,
  body: { pm_version: number; work_order_id: string },
  status = 200,
  role: Role = "Planner",
) => api(role, "POST", `${path(pm)}/apply`, body, status);

before(async () => {
  clock = date(5);
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  for (const role of [
    "Planner",
    "Supervisor",
    "Admin",
    "Manager",
    "Storekeeper",
    "Team lead",
    "Technician",
    "Viewer",
    "Requester",
  ] as const) {
    const id = await h.person(`Sample Carry ${role}`);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("writes one version per PM change, with who and when, and reads each snapshot back", async () => {
  clock = date(5);
  const { pm, version } = await make("Versions");
  assert.equal(version.number, 1);
  await patch(pm.id, { title: "Inspect seals and bearings" });
  await patch(pm.id, { checklist: steps, parts });
  const same = await patch(pm.id, { checklist: steps });
  assert.equal(same.version.number, 3, "an unchanged save writes no version");
  await instruct(pm.id, "Seal change");

  const { versions } = await api(
    "Technician",
    "GET",
    `${path(pm.id)}/versions`,
  );
  assert.deepEqual(
    versions.map((v: Answer) => v.number),
    [4, 3, 2, 1],
  );
  for (const v of versions) {
    assert.equal(v.created_by, people.get("Planner")?.id);
    assert.equal(v.created_by_name, "Sample Carry Planner");
    assert.ok(Date.parse(v.created_at));
  }
  const v1 = await api("Technician", "GET", `${path(pm.id)}/versions/1`);
  assert.equal(v1.snapshot.title, "Inspect seals");
  assert.deepEqual(v1.snapshot.checklist, []);
  assert.deepEqual(v1.snapshot.parts, []);
  const v3 = await api("Technician", "GET", `${path(pm.id)}/versions/3`);
  assert.equal(v3.snapshot.title, "Inspect seals and bearings");
  assert.deepEqual(v3.snapshot.checklist, steps);
  assert.deepEqual(v3.snapshot.parts, parts);
  assert.deepEqual(v3.snapshot.instructions, []);
  const v4 = await api("Technician", "GET", `${path(pm.id)}/versions/4`);
  assert.equal(v4.snapshot.instructions.length, 1);
  assert.equal(v4.snapshot.instructions[0].title, "Seal change");
  await api("Technician", "GET", `${path(pm.id)}/versions/9`, undefined, 404);
  await api("Technician", "GET", `${path(pm.id)}/versions/x`, undefined, 400);

  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      tx.client.query("UPDATE pm_version SET number = 7 WHERE pm_id=$1", [
        pm.id,
      ]),
    ),
  );
  const bad = await api(
    "Planner",
    "PATCH",
    path(pm.id),
    {
      version: (await api("Planner", "GET", path(pm.id))).pm.version,
      parts: [{ name: " ", quantity: 1 }],
    },
    400,
  );
  assert.deepEqual(
    [bad.field, bad.problem, bad.index],
    ["parts", "part_name_blank", 0],
  );
});

it("copies the checklist, instructions and planned parts into the work order it makes and links the version", async () => {
  clock = date(5);
  const { pm } = await make("Generate", { checklist: steps, parts });
  const instruction = await instruct(pm.id, "Seal change");
  const latest = (await api("Planner", "GET", path(pm.id))).version;
  assert.equal(latest.number, 2);
  await sweep(6);
  const id = await openOrder(pm.id);
  const made = await order(id);
  assert.equal(made.pm_version, 2);
  assert.equal(made.pm_version_id, latest.id);
  assert.deepEqual(made.planned_parts, parts);
  const { work_order: issued } = await api(
    "Planner",
    "GET",
    `/api/work-orders/${id}`,
  );
  assert.equal(issued.pm_version_id, latest.id);
  assert.deepEqual(issued.planned_parts, parts);
  const copied = await orderSteps(id);
  assert.deepEqual(
    copied.map((s) => s.title),
    steps.map((s) => s.title),
  );
  assert.ok(copied.every((s) => s.from_pm_version_id === latest.id));
  const [copy] = await orderInstructions(id);
  assert.equal(copy?.title, "Seal change");
  assert.equal(copy?.copied_from_id, instruction.version);
  assert.notEqual(copy?.version_id, instruction.version);
  const content = await call(
    "Technician",
    "GET",
    `/api/document-versions/${copy?.version_id}/content`,
  );
  assert.equal(content.status, 200);
  assert.equal(content.body.bytes, PART + 10);
  const shown = await api(
    "Technician",
    "GET",
    `/api/work-orders/${id}/documents`,
  );
  assert.ok(JSON.stringify(shown).includes("Seal change"));

  // Later PM edits don't reach the order until a Planner applies them.
  await patch(pm.id, { parts: [{ name: "Seal kit", quantity: 2 }] });
  assert.deepEqual((await order(id)).planned_parts, parts);
});

it("links a catalogue part on a new PM version and carries it only to newly issued work", async () => {
  clock = date(5);
  const other = (await h.createSite("Sample Annex", [])).id;
  const {
    rows: [scope],
  } = await h.pool.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id=$1",
    [site],
  );
  assert.ok(scope);
  const makePart = (siteId: string | null) =>
    withActor(h.appPool, h.admin, (tx) =>
      createRecord<RecordFields & { code: string }>(tx, "part", {
        organisation_id: scope.organisation_id,
        site_id: siteId,
        name: "Seal kit",
        stock_unit: "kit",
      }),
    );
  const shared = await makePart(null);
  const foreign = await makePart(other);
  const placement = await withActor(h.appPool, h.admin, async (tx) => {
    const store = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Example PM Parts Store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: store.id,
      name: "PM-A01",
    });
    return createRecord(tx, "part_bin", {
      site_id: site,
      storeroom_id: store.id,
      bin_id: bin.id,
      part_id: shared.id,
      on_hand: 0.25,
    });
  });
  const { pm } = await make("Legacy part", { parts });
  await sweep(6);
  const earlier = await openOrder(pm.id);
  const link = { part_id: shared.id, quantity: 0.5 };
  const latest = await api("Planner", "GET", path(pm.id));
  const change = { version: latest.pm.version, parts: [link, parts[1]] };
  await api("Technician", "PATCH", path(pm.id), change, 403);
  const bad = await api(
    "Planner",
    "PATCH",
    path(pm.id),
    {
      ...change,
      parts: [{ part_id: foreign.id, quantity: 1 }],
    },
    400,
  );
  assert.equal(bad.problem, "part_not_found");

  const current = await patch(pm.id, {
    parts: [{ ...link, name: "Client supplied name" }, parts[1]],
  });
  const expected = [
    { ...link, part_code: shared.code, name: "Seal kit", stock_unit: "kit" },
    parts[1],
  ];
  const savedVersion = await api(
    "Planner",
    "GET",
    `${path(pm.id)}/versions/${current.version.number}`,
  );
  assert.deepEqual(savedVersion.snapshot.parts, expected);
  const old = await api("Planner", "GET", `${path(pm.id)}/versions/1`);
  assert.deepEqual(old.snapshot.parts, parts);
  assert.deepEqual((await order(earlier)).planned_parts, parts);
  const audit = await h.pool.query(
    `SELECT before_value -> 'parts' AS before, after_value -> 'parts' AS after
       FROM audit_entry
      WHERE table_name = 'pm' AND record_id = $1 AND action = 'update'
        AND before_value -> 'parts' IS DISTINCT FROM after_value -> 'parts'
      ORDER BY id DESC LIMIT 1`,
    [pm.id],
  );
  assert.deepEqual(audit.rows, [{ before: parts, after: expected }]);
  await patch(pm.id, { parts: [link, parts[1]] });
  const events = await h.pool.query(
    "SELECT payload, actor_role FROM hum_event WHERE record_id=$1 AND kind='pm_part_linked'",
    [pm.id],
  );
  assert.deepEqual(events.rows, [
    { payload: { part_ids: [shared.id] }, actor_role: "Planner" },
  ]);

  clock = date(5);
  const linked = await make("Catalogue part", { parts: [link, parts[1]] });
  await sweep(6);
  const issued = await openOrder(linked.pm.id);
  assert.deepEqual((await order(issued)).planned_parts, expected);
  await sweep(6);
  const reservations = await h.pool.query(
    `SELECT work_order_id, part_bin_id, requested::float8, reserved::float8,
            shortage::float8
       FROM work_order_part_reservation
      WHERE work_order_id IN ($1, $2) AND deleted_at IS NULL`,
    [earlier, issued],
  );
  assert.deepEqual(reservations.rows, [
    {
      work_order_id: issued,
      part_bin_id: placement.id,
      requested: 0.5,
      reserved: 0.25,
      shortage: 0.25,
    },
  ]);

  const stock = await h.pool.query(
    "SELECT on_hand::float8, reserved::float8, on_order::float8 FROM part_bin WHERE id=$1",
    [placement.id],
  );
  assert.deepEqual(stock.rows, [
    { on_hand: 0.25, reserved: 0.25, on_order: 0 },
  ]);
  const reservation = await h.pool.query<{ id: string; created_by: string }>(
    "SELECT id, created_by FROM work_order_part_reservation WHERE work_order_id=$1",
    [issued],
  );
  assert.equal(reservation.rows[0]?.created_by, "system:pm");
  const shortageEvents = await h.pool.query(
    "SELECT kind FROM hum_event WHERE record_id=$1 AND kind IN ('work_parts_reserved', 'work_parts_short') ORDER BY id",
    [issued],
  );
  assert.deepEqual(shortageEvents.rows.map(({ kind }) => kind).sort(), [
    "work_parts_reserved",
    "work_parts_short",
  ]);
  const purchase = await h.pool.query(
    "SELECT id FROM purchase_request WHERE site_id=$1 AND part_id=$2",
    [site, shared.id],
  );
  assert.deepEqual(purchase.rows, []);
  const phone = await h.device(people.get("Technician")?.id ?? "", "pm-parts");
  assert.equal(await phone.engine.pull(), true);
  assert.deepEqual(
    phone.store.record("work_order", issued)?.data.planned_parts,
    expected,
  );
  assert.equal(
    phone.store.record("work_order", issued)?.data.parts_kitted_stock_met,
    false,
  );
  const opened = await api("Technician", "GET", `/api/work-orders/${issued}`);
  assert.equal(
    opened.work_order.readiness.find(
      (check: { check: string }) => check.check === "parts_kitted",
    )?.met,
    false,
  );
  const reservationId = reservation.rows[0]?.id;
  assert.ok(reservationId);
  assert.equal(
    Number(
      phone.store.record("work_order_part_reservation", reservationId)?.data
        .shortage,
    ),
    0.25,
  );
});

it("carries an unplaced catalogue need as zero cover without inventing a bin", async () => {
  const {
    rows: [scope],
  } = await h.pool.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id=$1",
    [site],
  );
  assert.ok(scope);
  const part = await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "part", {
      site_id: site,
      organisation_id: scope.organisation_id,
      name: "Sample Unplaced Bearing",
      stock_unit: "each",
    }),
  );
  clock = date(5);
  const { pm } = await make("Unplaced bearing", {
    parts: [{ part_id: part.id, quantity: 1.5 }],
  });
  await sweep(6);
  const issued = await openOrder(pm.id);
  await sweep(6);
  const stocked = await h.pool.query(
    "SELECT part_bin_id FROM work_order_part_reservation WHERE work_order_id=$1",
    [issued],
  );
  assert.deepEqual(stocked.rows, []);
  const detail = await api("Technician", "GET", `/api/work-orders/${issued}`);
  const { work_order: job } = detail;
  assert.equal(job.pm_unplaced_parts[0]?.part_id, part.id);
  assert.equal(job.pm_unplaced_parts[0]?.quantity, 1.5);
  assert.equal(
    job.readiness.find(
      ({ check }: { check: string }) => check === "parts_kitted",
    )?.met,
    false,
  );
  const phone = await h.device(
    people.get("Technician")?.id ?? "",
    "pm-unplaced",
  );
  assert.equal(await phone.engine.pull(), true);
  assert.deepEqual(
    phone.store.record("work_order", issued)?.data.pm_unplaced_parts,
    job.pm_unplaced_parts,
  );
});

it("saves a PM checklist as a template and copies a template into another PM", async () => {
  clock = date(5);
  const source = await make("Template source", { checklist: steps });
  await api(
    "Supervisor",
    "POST",
    `${path(source.pm.id)}/checklist/template`,
    { name: "Seal checks" },
    403,
  );
  const saved = await api(
    "Planner",
    "POST",
    `${path(source.pm.id)}/checklist/template`,
    { name: "Seal checks" },
  );
  assert.equal(saved.template.steps.length, 2);
  assert.equal(saved.template.source_work_order_id, null);
  const taken = await api(
    "Planner",
    "POST",
    `${path(source.pm.id)}/checklist/template`,
    { name: "seal checks" },
    409,
  );
  assert.equal(taken.error, "checklist_template_name_taken");
  const empty = await make("Template empty");
  assert.equal(
    (
      await api(
        "Planner",
        "POST",
        `${path(empty.pm.id)}/checklist/template`,
        { name: "Nothing" },
        409,
      )
    ).error,
    "checklist_empty",
  );

  const target = await make("Template target", { checklist: [steps[0]] });
  await api(
    "Supervisor",
    "POST",
    `${path(target.pm.id)}/checklist/apply-template`,
    { version: target.pm.version - 1, template_id: saved.template.id },
    409,
  );
  const applied = await api(
    "Supervisor",
    "POST",
    `${path(target.pm.id)}/checklist/apply-template`,
    { version: target.pm.version, template_id: saved.template.id },
  );
  assert.deepEqual(
    applied.pm.checklist.map((s: Answer) => s.title),
    ["Lock out the drive", "Lock out the drive", "Seal temperature"],
  );
  assert.equal(applied.version.number, 2);
  await api(
    "Technician",
    "POST",
    `${path(target.pm.id)}/checklist/apply-template`,
    { version: applied.pm.version, template_id: saved.template.id },
    403,
  );
  await api(
    "Planner",
    "PATCH",
    `/api/checklist-templates/${saved.template.id}`,
    {
      retired: true,
    },
  );
  const retired = await api(
    "Planner",
    "POST",
    `${path(target.pm.id)}/checklist/apply-template`,
    { version: applied.pm.version, template_id: saved.template.id },
    409,
  );
  assert.equal(retired.error, "checklist_template_retired");
});

it("applies the latest version to the open work order that hasn't started", async () => {
  clock = date(5);
  const { pm } = await make("Apply", { checklist: steps, parts });
  const kept = await instruct(pm.id, "Seal change");
  const dropped = await instruct(pm.id, "Old guard notes");
  await sweep(6);
  const id = await openOrder(pm.id);
  const before = await order(id);
  await api(
    "Planner",
    "POST",
    `/api/work-orders/${id}/checklist/steps`,
    {
      section: "Extra",
      kind: "note",
      title: "Note the noise",
      required: false,
      reading_min: null,
      reading_max: null,
      reading_unit: null,
    },
    201,
  );

  const replacement = await newVersion(kept.id);
  await api("Planner", "POST", `/api/documents/${dropped.id}/archive`, {});
  const added = await instruct(pm.id, "Bearing check");
  const changed = await patch(pm.id, {
    checklist: [steps[1]],
    parts: [{ name: "Seal kit", quantity: 2 }],
  });
  const latest = changed.version.number;
  assert.ok(latest > before.pm_version);
  assert.equal(changed.open_work_order.pm_version, before.pm_version);
  assert.equal(changed.open_work_order.started, false);

  assert.equal(
    (await apply(pm.id, { pm_version: latest - 1, work_order_id: id }, 409))
      .error,
    "pm_version_changed",
  );
  assert.equal(
    (
      await apply(
        pm.id,
        { pm_version: latest, work_order_id: randomUUID() },
        409,
      )
    ).error,
    "pm_work_order_changed",
  );
  const answer = await apply(pm.id, { pm_version: latest, work_order_id: id });
  assert.equal(answer.open_work_order.pm_version, latest);
  const now = await order(id);
  assert.equal(now.pm_version, latest);
  assert.equal(now.pm_version_id, changed.version.id);
  assert.deepEqual(now.planned_parts, [{ name: "Seal kit", quantity: 2 }]);
  const { work_order: updated } = await api(
    "Planner",
    "GET",
    `/api/work-orders/${id}`,
  );
  assert.equal(updated.pm_version_id, changed.version.id);
  assert.deepEqual(updated.planned_parts, now.planned_parts);
  assert.equal(now.pm_due_on, before.pm_due_on);
  assert.deepEqual(
    (await orderSteps(id)).map((s) => s.title),
    ["Note the noise", "Seal temperature"],
  );
  const copies = await orderInstructions(id);
  const byTitle = new Map(copies.map((c) => [c.title, c]));
  assert.equal(byTitle.get("Seal change")?.copied_from_id, replacement);
  assert.equal(byTitle.get("Seal change")?.number, 2);
  assert.ok(byTitle.get("Old guard notes")?.archived_at);
  assert.equal(byTitle.get("Bearing check")?.copied_from_id, added.version);

  const again = await apply(pm.id, { pm_version: latest, work_order_id: id });
  assert.equal(again.open_work_order.pm_version, latest);
  assert.equal((await orderInstructions(id)).length, 3);

  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      updateRecord(tx, "work_order", id, { pm_version: 1 }),
    ),
    /work_order_pm_origin_fixed/,
  );
});

it("refuses to move a started order, even one moved back to Scheduled", async () => {
  clock = date(6);
  const { pm } = await make("Started", { checklist: steps });
  const id = await openOrder(pm.id);
  await move(id, "plan", "approved");
  await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled", "Technician");
  const changed = await patch(pm.id, { parts });
  assert.equal(changed.open_work_order.started, true);
  const body = { pm_version: changed.version.number, work_order_id: id };
  assert.equal((await apply(pm.id, body, 409)).error, "work_order_started");
  await move(id, "back", "in_progress", "Supervisor", "Wrong shift");
  const back = await api("Planner", "GET", `/api/work-orders/${id}`);
  assert.equal(back.work_order.status, "scheduled");
  const scheduled = await api("Planner", "GET", path(pm.id));
  assert.equal(scheduled.open_work_order.status, "scheduled");
  assert.equal(scheduled.open_work_order.started, true);
  assert.equal((await apply(pm.id, body, 409)).error, "work_order_started");
  assert.equal((await order(id)).pm_version, 1);
});

it("answers no_open_work_order when there is nothing to apply", async () => {
  clock = date(6);
  const { pm } = await make("No order", { start_on: on(60) });
  const changed = await patch(pm.id, { parts });
  assert.equal(changed.open_work_order, null);
  const refused = await apply(
    pm.id,
    { pm_version: changed.version.number, work_order_id: randomUUID() },
    409,
  );
  assert.equal(refused.error, "no_open_work_order");
});

it("lets only a Planner apply and only PM builders edit what a PM carries", async () => {
  clock = date(6);
  const { pm } = await make("Roles");
  const id = await openOrder(pm.id);
  const changed = await patch(pm.id, { parts });
  const body = { pm_version: changed.version.number, work_order_id: id };
  for (const role of ["Supervisor", "Admin", "Technician"] as const)
    await apply(pm.id, body, 403, role);
  await apply(pm.id, body, 404, "Requester");
  await api(
    "Technician",
    "PATCH",
    path(pm.id),
    { version: changed.pm.version, checklist: steps },
    403,
  );
  await api("Supervisor", "PATCH", path(pm.id), {
    version: changed.pm.version,
    checklist: steps,
  });
  await api("Requester", "GET", `${path(pm.id)}/versions`, undefined, 404);
  const added = await call("Technician", "POST", "/api/documents", {
    owner: { kind: "pm", id: pm.id },
    kind: "instruction",
    title: "Not mine",
    file: fileOf("x.pdf").meta,
  });
  assert.equal(added.status, 403, JSON.stringify(added.body));
});

it("lists a PM's work instructions as its next work order issues them", async () => {
  clock = date(6);
  const { pm } = await make("Instruction rows");
  const guide = await instruct(pm.id, "Seal change");
  const document = await api("Planner", "GET", `/api/documents/${guide.id}`);
  assert.match(pm.code, /^PM-/);
  assert.deepEqual(document.owner, {
    kind: "pm",
    id: pm.id,
    name: pm.title,
    code: pm.code,
  });
  await newVersion(guide.id);
  const file = fileOf("isolation.pdf");
  const made = await api(
    "Planner",
    "POST",
    "/api/documents",
    {
      owner: { kind: "pm", id: pm.id },
      kind: "instruction",
      title: "Isolate the drive",
      safety: true,
      file: file.meta,
    },
    201,
  );
  await upload(made.version_id, file);

  const rows = async (role: Role) =>
    (await api(role, "GET", `/api/pms/${pm.id}/documents`)).instructions;
  const planner = await rows("Planner");
  assert.deepEqual(
    planner.map((r: Answer) => [r.title, r.state.kind]),
    [
      ["Isolate the drive", "unapproved"],
      ["Seal change", "issued"],
    ],
  );
  assert.equal(planner[1].state.issued.number, 2);
  const supervisor = await rows("Supervisor");
  assert.equal(supervisor[0].state.waiting.approve, true);
  assert.deepEqual(
    (await rows("Technician")).map((r: Answer) => r.title),
    ["Seal change"],
    "an unapproved safety procedure isn't issued",
  );
});

it("names no file waiting for approval to someone who can't see it, in any part of a PM's documents", async () => {
  clock = date(6);
  const { pm } = await make("Waiting files");
  const add = async (
    url: string,
    name: string,
    wrap: (file: unknown) => unknown,
  ) => {
    const file = fileOf(name);
    const made = await api("Planner", "POST", url, wrap(file.meta), 201);
    await upload(made.version_id, file);
    return {
      document: made.document_id as string,
      id: made.version_id as string,
      digest: file.meta.digest,
    };
  };
  const procedure = (title: string, name: string, safety = true) =>
    add("/api/documents", name, (file) => ({
      owner: { kind: "pm", id: pm.id },
      kind: "instruction",
      title,
      safety,
      file,
    }));
  const replace = (document: string, name: string) =>
    add(`/api/documents/${document}/versions`, name, (file) => file);
  const approve = (version: { id: string; digest: string }) =>
    api("Supervisor", "POST", `/api/document-versions/${version.id}/approve`, {
      digest: version.digest,
    });

  const first = await procedure("Guard check", "first.pdf");
  const approved = await procedure("Isolate the drive", "approved-v1.pdf");
  await approve(approved);
  const waiting = await replace(approved.document, "waiting-v2.pdf");
  const guide = await procedure("Seal change", "guide-v1.pdf", false);
  const newer = await replace(guide.document, "guide-v2.pdf");

  const url = `/api/pms/${pm.id}/documents`;
  const newest = (body: Answer) =>
    body.documents.map((d: Answer) => [
      d.title,
      d.newest.id,
      d.newest.number,
      d.newest.file_name,
    ]);
  const drive = ["Isolate the drive", approved.id, 1, "approved-v1.pdf"];
  const seal = ["Seal change", newer.id, 2, "guide-v2.pdf"];

  const manager = await api("Planner", "GET", url);
  // A Storekeeper edits other documents, but a PM's need the right to build PMs.
  for (const role of [
    "Technician",
    "Team lead",
    "Storekeeper",
    "Viewer",
  ] as const) {
    const body = await api(role, "GET", url);
    assert.deepEqual(newest(body), [drive, seal], role);
    const said = JSON.stringify(body);
    for (const hidden of [
      first.id,
      first.digest,
      "first.pdf",
      waiting.id,
      waiting.digest,
      "waiting-v2.pdf",
    ])
      assert.ok(!said.includes(hidden), `${role} is told ${hidden}`);
    // The same summary, field for field, as someone who manages them gets.
    assert.deepEqual(
      body.documents.map((d: Answer) => [
        Object.keys(d).sort(),
        Object.keys(d.newest).sort(),
      ]),
      manager.documents
        .slice(1)
        .map((d: Answer) => [
          Object.keys(d).sort(),
          Object.keys(d.newest).sort(),
        ]),
    );
    assert.deepEqual(
      body.instructions.map((r: Answer) => r.open.id),
      [approved.id, newer.id],
    );
    const content = (id: string) =>
      call(role, "GET", `/api/document-versions/${id}/content`);
    assert.equal((await content(approved.id)).body.bytes, PART + 10);
    assert.equal((await content(first.id)).status, 404);
    assert.equal((await content(waiting.id)).status, 404);
  }

  for (const role of ["Planner", "Supervisor", "Manager", "Admin"] as const)
    assert.deepEqual(
      newest(await api(role, "GET", url)),
      [
        ["Guard check", first.id, 1, "first.pdf"],
        ["Isolate the drive", waiting.id, 2, "waiting-v2.pdf"],
        seal,
      ],
      role,
    );

  // Approval publishes it to everyone.
  await approve(waiting);
  assert.deepEqual(newest(await api("Technician", "GET", url)), [
    ["Isolate the drive", waiting.id, 2, "waiting-v2.pdf"],
    seal,
  ]);
});

it("opens a PM's waiting safety file only to someone who builds PMs at its site, on every read", async () => {
  clock = date(6);
  const { pm } = await make("Waiting file access");
  type Added = { document: string; id: string; bytes: Buffer };
  const send = async (url: string, name: string, extra?: object) => {
    const file = fileOf(name);
    const made = await api(
      "Planner",
      "POST",
      url,
      extra ? { ...extra, file: file.meta } : file.meta,
      201,
    );
    await upload(made.version_id, file);
    return {
      document: made.document_id,
      id: made.version_id,
      bytes: Buffer.concat(file.chunks),
      digest: file.meta.digest,
    } as Added & { digest: string };
  };
  const instruction = (owner: object, title: string, safety: boolean) =>
    send("/api/documents", `${title}-v1.pdf`, {
      owner,
      kind: "instruction",
      title,
      safety,
    });
  const replace = (of: Added, name: string) =>
    send(`/api/documents/${of.document}/versions`, name);
  const approve = (of: Added & { digest: string }) =>
    api("Supervisor", "POST", `/api/document-versions/${of.id}/approve`, {
      digest: of.digest,
    });

  const owner = { kind: "pm", id: pm.id };
  const first = await instruction(owner, "Guard check", true);
  const approved = await instruction(owner, "Isolate the drive", true);
  await approve(approved);
  const waiting = await replace(approved, "waiting-v2.pdf");
  const guide = await instruction(owner, "Seal change", false);
  const newer = await replace(guide, "guide-v2.pdf");
  const part = await withActor(h.appPool, h.admin, async (tx) => {
    const site_row = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    return createRecord(tx, "part", {
      organisation_id: site_row.rows[0]?.organisation_id ?? "",
      site_id: site,
      name: "Sample seal",
      stock_unit: "each",
    });
  });
  const drawing = await send("/api/documents", "drawing-v1.pdf", {
    owner: { kind: "part", id: part.id },
    title: "Seal drawing",
  });
  const redrawn = await replace(drawing, "drawing-v2.pdf");

  const elsewhere = (await h.createSite("Sample Annex", [])).id;
  const someone = async (
    name: string,
    roles: Record<string, Role[]>,
    company?: Role,
  ) => {
    const id = await h.person(`Sample Access ${name}`, company);
    await withActor(h.appPool, h.admin, async (tx) => {
      for (const [site_id, held] of Object.entries(roles))
        await createRecord(tx, "site_member", {
          site_id,
          person_id: id,
          roles: held,
        });
    });
    return (await h.signIn(id)).token;
  };
  const own = (role: Role) => people.get(role)?.token ?? "";
  const get = (token: string, url: string) =>
    h.app.request(url, { headers: h.bearer(token) });
  const opens = async (token: string, of: Added, who: string) => {
    const res = await get(token, `/api/document-versions/${of.id}/content`);
    if (res.status !== 200) return res.status;
    assert.ok(of.bytes.equals(Buffer.from(await res.arrayBuffer())), who);
    return 200;
  };
  const versions = async (token: string, of: Added) =>
    (
      (await (
        await get(token, `/api/documents/${of.document}`)
      ).json()) as Answer
    ).versions.map((v: Answer) => v.id);
  const listed = async (token: string) => {
    const body = (await (
      await get(token, `/api/pms/${pm.id}/documents`)
    ).json()) as Answer;
    return [
      body.documents.map((d: Answer) => d.newest.id),
      body.instructions.map((r: Answer) => r.open.id),
    ];
  };

  const readers: [string, string][] = [
    ["Storekeeper", own("Storekeeper")],
    ["Technician", own("Technician")],
    ["Team lead", own("Team lead")],
    ["Viewer", own("Viewer")],
    [
      "Storekeeper and Technician",
      await someone("Two field roles", {
        [site]: ["Storekeeper", "Technician"],
      }),
    ],
    [
      "Storekeeper here, Planner at another site",
      await someone("Two sites", {
        [site]: ["Storekeeper"],
        [elsewhere]: ["Planner"],
      }),
    ],
    [
      "Storekeeper of the company",
      await someone("Company stores", {}, "Storekeeper"),
    ],
  ];
  const builders: [string, string][] = [
    ["Planner", own("Planner")],
    ["Supervisor", own("Supervisor")],
    ["Manager", own("Manager")],
    ["Admin", own("Admin")],
    [
      "Storekeeper and Planner",
      await someone("Stores and plans", { [site]: ["Storekeeper", "Planner"] }),
    ],
    [
      "Storekeeper here, Manager of the company",
      await someone("Company manager", { [site]: ["Storekeeper"] }, "Manager"),
    ],
  ];

  for (const [who, token] of [...readers, ...builders]) {
    // What everyone at the site may open, whoever may see a waiting file.
    for (const file of [approved, guide, newer, drawing, redrawn])
      assert.equal(await opens(token, file, who), 200, who);
    assert.deepEqual(await versions(token, guide), [newer.id, guide.id], who);
    assert.deepEqual(
      await versions(token, drawing),
      [redrawn.id, drawing.id],
      who,
    );
  }
  for (const [who, token] of readers) {
    assert.deepEqual(
      await listed(token),
      [
        [approved.id, newer.id],
        [approved.id, newer.id],
      ],
      who,
    );
    assert.deepEqual(await versions(token, first), [], who);
    assert.deepEqual(await versions(token, approved), [approved.id], who);
    assert.equal(await opens(token, first, who), 404, `${who}: first`);
    assert.equal(await opens(token, waiting, who), 404, `${who}: waiting`);
    const part_of_it = await h.app.request(
      `/api/document-versions/${waiting.id}/content?download`,
      { headers: { ...h.bearer(token), range: "bytes=0-9" } },
    );
    assert.equal(part_of_it.status, 404, `${who}: a range of it`);
  }
  for (const [who, token] of builders) {
    assert.deepEqual(
      (await listed(token))[0],
      [first.id, waiting.id, newer.id],
      who,
    );
    assert.deepEqual(
      await versions(token, approved),
      [waiting.id, approved.id],
      who,
    );
    assert.equal(await opens(token, first, who), 200, who);
    assert.equal(await opens(token, waiting, who), 200, who);
  }

  // No role at the PM's site: nothing, approved or not.
  const outsider = await someone("Annex planner", {
    [elsewhere]: ["Planner", "Storekeeper", "Admin"],
  });
  for (const file of [first, approved, waiting, guide, newer, drawing])
    assert.equal(await opens(outsider, file, "outsider"), 404);
  for (const url of [
    `/api/pms/${pm.id}/documents`,
    `/api/documents/${approved.document}`,
  ])
    assert.equal((await get(outsider, url)).status, 404);

  // A work order's own procedure isn't the PM's: a Storekeeper edits it.
  await sweep(6);
  const order = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE pm_id = $1",
    [pm.id],
  );
  const added = await instruction(
    { kind: "work_order", id: order.rows[0]?.id },
    "Added on the job",
    true,
  );
  assert.equal(await opens(own("Storekeeper"), added, "Storekeeper"), 200);
  assert.equal(await opens(own("Technician"), added, "Technician"), 404);

  // Approval replaces the file for readers, and a third version waits in its
  // turn; builders keep every one.
  await approve(waiting);
  const third = await replace(approved, "waiting-v3.pdf");
  for (const [who, token] of readers) {
    assert.equal(await opens(token, waiting, who), 200, who);
    assert.equal(await opens(token, approved, who), 404, who);
    assert.equal(await opens(token, third, who), 404, who);
    assert.deepEqual((await listed(token))[0], [waiting.id, newer.id], who);
    assert.deepEqual(await versions(token, approved), [waiting.id], who);
  }
  for (const [who, token] of builders)
    for (const file of [approved, waiting, third])
      assert.equal(await opens(token, file, who), 200, who);
});

it("leaves an archived instruction out of a PM's list and the work order it updates, and keeps it in history", async () => {
  clock = date(6);
  const { pm } = await make("Archived instruction");
  await instruct(pm.id, "Seal change");
  const old = await instruct(pm.id, "Old guard notes");
  const before = (await api("Planner", "GET", path(pm.id))).version.number;
  await api("Planner", "POST", `/api/documents/${old.id}/archive`, {});

  for (const role of ["Planner", "Technician"] as const) {
    const list = await api(role, "GET", `/api/pms/${pm.id}/documents`);
    assert.deepEqual(
      list.instructions.map((r: Answer) => r.title),
      ["Seal change"],
      role,
    );
  }
  const titles = async (number: number) =>
    (
      await api("Planner", "GET", `${path(pm.id)}/versions/${number}`)
    ).snapshot.instructions.map((i: Answer) => i.title);
  assert.deepEqual(await titles(before), ["Old guard notes", "Seal change"]);
  assert.deepEqual(await titles(before + 1), ["Seal change"]);
  const id = await openOrder(pm.id);
  await apply(pm.id, { pm_version: before + 1, work_order_id: id });
  assert.deepEqual(
    (await orderInstructions(id)).map((c) => c.title),
    ["Seal change"],
  );
});

it("keeps one open order and its due point when a schedule edit comes with a new version", async () => {
  clock = date(6);
  const { pm } = await make("Schedule edit", { checklist: steps });
  const id = await openOrder(pm.id);
  const due = (await order(id)).pm_due_on;
  const changed = await patch(pm.id, {
    interval_days: 20,
    lead_days: 5,
    parts,
  });
  assert.equal(changed.open_work_order.id, id);
  assert.equal(changed.open_work_order.pm_due_on, due);
  await apply(pm.id, {
    pm_version: changed.version.number,
    work_order_id: id,
  });
  const open = await h.pool.query(
    `SELECT id FROM work_order WHERE pm_id=$1 AND NOT pm_cycle_ended
      AND status NOT IN ('complete','closed','cancelled') AND deleted_at IS NULL`,
    [pm.id],
  );
  assert.deepEqual(
    open.rows.map((r) => r.id),
    [id],
  );
  await move(id, "plan", "approved");
  await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled", "Technician");
  for (const step of await h.pool
    .query(
      "SELECT id, kind FROM checklist_step WHERE work_order_id=$1 AND deleted_at IS NULL",
      [id],
    )
    .then((r) => r.rows))
    await api(
      "Technician",
      "POST",
      `/api/work-orders/${id}/checklist/results`,
      {
        id: randomUUID(),
        step_id: step.id,
        ...(step.kind === "reading" ? { reading: 20 } : { outcome: "pass" }),
        recorded_at: clock.toISOString(),
      },
      201,
    );
  clock = date(10);
  await move(id, "complete", "in_progress", "Technician");
  const after = await api("Planner", "GET", path(pm.id));
  assert.equal(after.outcomes[0].due_on, due);
  const next = after.open_work_order?.pm_due_on ?? after.pm.next_due_on;
  assert.equal(next, on(30));
  assert.ok(next > due);
});
