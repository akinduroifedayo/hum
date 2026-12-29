import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type DocumentDetail,
  type ImportKind,
  type OwnerDocuments,
  type PmIssuedInstruction,
  type PmState,
  pmDay,
  type Role,
  readPm,
  startPmSchedule,
  stepPm,
} from "@hum/session";
import type { PoolClient } from "pg";
import { undoPmImport } from "../src/import-pm-writes.ts";
import { runPmSweep, settleMeterPms } from "../src/pms.ts";
import { isObject, refusalOf } from "./answers.ts";
import {
  csv,
  type ImportRunner,
  idIn,
  importRunner,
  onlyId,
  upload,
} from "./import-runner.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// #1484: an imported PM is on, and makes work orders, only with every
// original safety text approved and intact. All names are invented.

interface Original {
  id: string;
  document: string;
  digest: string;
  data: Buffer;
}

const CELLS = {
  steps: "  1. Isolate Ω\r\n\t2. 锁定  ",
  checklist: "\u00a0- Guard shut\t\r",
  procedure: "\ufeffRéviser 🛠️\n",
};

let h: SyncHarness;
let site: string;
let hall: string;
let clock: Date;
let imports: ImportRunner;
const people = new Map<Role, { id: string; token: string }>();
const day = (n: number) => new Date(Date.UTC(2026, 9, 1 + n, 12));
const iso = (n: number) => day(n).toISOString().slice(0, 10);

before(async () => {
  clock = day(0);
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
  await noCloseOutRequired(h.appPool, site);
  hall = await withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (await createRecord(tx, "location", { site_id: site, name: "Coil Bay" }))
        .id,
  );
  for (const role of [
    "Planner",
    "Supervisor",
    "Manager",
    "Technician",
  ] as const) {
    const id = await h.person(`Sample ${role}`);
    await member(id, role);
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
  const importer = await h.person("Sample Importer", "Admin");
  imports = importRunner(h, (await h.signIn(importer)).token, site);
});
after(() => h?.close());

const member = (person: string, role: Role) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person,
          roles: [role],
        })
      ).id,
  );
/** The install an updated phone names on each change: Hum takes no other after a restore (#1487). */
const installId = async (): Promise<string> =>
  (await h.pool.query("SELECT id FROM sync_epoch")).rows[0].id;
const personOf = (role: Role) => people.get(role)?.id ?? "";

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(path, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer: unknown = await res.json();
  return { status: res.status, body: answer };
}
const as = (role: Role, method: string, path: string, body?: unknown) =>
  call(people.get(role)?.token ?? "", method, path, body);
const pmPath = (id: string) => `/api/sites/${site}/pms/${id}`;
const switchOn = async (id: string) => {
  const { status, body } = await as(
    "Planner",
    "POST",
    `${pmPath(id)}/switch-on`,
  );
  return status === 200 ? "on" : `${status} ${refusalOf(body)}`;
};
const WAITS = "409 pm_procedures_unapproved";
const GONE = "409 pm_procedures_missing";
const REPLACED = "A replacement for an imported safety procedure was approved";

const makeAsset = (name: string) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: hall,
          name,
        })
      ).id,
  );

type Values = Partial<Record<keyof typeof CELLS, string>>;

/** Imports one record as its own file, through Hum's import routes. */
async function load(
  kind: "meter" | "pm",
  heads: Parameters<typeof upload>[1]["heads"],
  cells: Record<string, string>,
) {
  const id = randomUUID();
  const table = csv("plans.csv", [
    ["ID", ...Object.keys(cells)],
    [id, ...Object.values(cells)],
  ]);
  const report = await imports.load(upload(table, { kind, heads }));
  return { batch: report.id, id: idIn(report, id) };
}
const codeOf = async (asset: string): Promise<string> =>
  (await h.pool.query("SELECT code FROM asset WHERE id = $1", [asset])).rows[0]
    .code;

/** Imports one PM: weekly, last done today, or every 100 on the asset's "Run" meter. */
async function imported(asset: string, cells: Values, metered = false) {
  const made = await load(
    "pm",
    {
      Title: "title",
      Asset: "asset",
      Meter: "meter",
      Per: "meter_interval",
      At: "last_done_reading",
      Every: "interval_days",
      Last: "last_done_on",
      steps: "steps",
      checklist: "checklist",
      procedure: "procedure",
    },
    {
      Title: "Oil drive",
      Asset: await codeOf(asset),
      ...(metered
        ? { Meter: "Run", Per: "100", At: "50" }
        : { Every: "7", Last: clock.toISOString().slice(0, 10) }),
      ...cells,
    },
  );
  return { ...made, originals: await originalsOf(made.id) };
}
const importedMeter = async (asset: string) =>
  load(
    "meter",
    {
      Name: "name",
      Asset: "asset",
      Kind: "meter_kind",
      Unit: "unit",
      Reads: "latest_reading",
    },
    {
      Name: "Run",
      Asset: await codeOf(asset),
      Kind: "counter",
      Unit: "cycles",
      Reads: "50",
    },
  );

const originalsOf = async (pm: string): Promise<Original[]> =>
  (
    await h.pool.query(
      `SELECT v.id, v.document_id AS document, v.digest, p.data
       FROM document d JOIN document_version v ON v.document_id = d.id
       JOIN document_part p ON p.version_id = v.id
       WHERE d.pm_id = $1 ORDER BY v.id`,
      [pm],
    )
  ).rows;

/** A person's approval of one exact version, through the route, with the digest Hum recorded for it. */
async function approve(version: { id: string }, role: Role = "Supervisor") {
  const { rows } = await h.pool.query(
    "SELECT digest FROM document_version WHERE id = $1",
    [version.id],
  );
  const { status, body } = await as(
    role,
    "POST",
    `/api/document-versions/${version.id}/approve`,
    { digest: rows[0].digest },
  );
  if (status !== 200) throw new Error(`${status} ${refusalOf(body)}`);
  return body;
}
const archive = (document: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "document", document, { archived_at: clock }),
  );

/** Changes stored rows past every rule, as a damaged disk or a bad restore would. */
async function damage(work: (client: PoolClient) => Promise<unknown>) {
  const client = await h.pool.connect();
  try {
    await client.query("SET session_replication_role = replica");
    await work(client);
  } finally {
    await client.query("RESET session_replication_role");
    client.release();
  }
}

/** Adds a safety procedure version by hand: to `document`, or as the PM's own new document. */
async function pdf(
  pm: string,
  document?: string,
  mime_type = "application/pdf",
) {
  const id = randomUUID();
  const scope = (
    await h.pool.query(
      "SELECT organisation_id, id AS site_id FROM site WHERE id = $1",
      [site],
    )
  ).rows[0];
  await withActor(h.appPool, h.admin, async (tx) => {
    const document_id = document ?? randomUUID();
    if (!document)
      await createRecord(tx, "document", {
        ...scope,
        id: document_id,
        pm_id: pm,
        kind: "instruction",
        safety: true,
        title: "Lockout sheet",
      });
    const data = Buffer.from("%PDF-1.7 sample");
    const { rows } = await tx.client.query(
      `SELECT encode(sha256($1::bytea), 'hex') AS part,
        encode(sha256(sha256($1::bytea)), 'hex') AS digest`,
      [data],
    );
    await createRecord(tx, "document_version", {
      ...scope,
      id,
      document_id,
      file_name: "lockout.pdf",
      mime_type,
      byte_size: data.length,
      part_size: 4_194_304,
      part_count: 1,
      digest: rows[0].digest,
    });
    await createRecord(tx, "document_part", {
      ...scope,
      version_id: id,
      part_index: 0,
      byte_size: data.length,
      sha256: rows[0].part,
      data,
    });
    await updateRecord(tx, "document_version", id, { verified_at: clock });
  });
  return { id };
}

const pmRow = async (id: string) =>
  (await h.pool.query("SELECT * FROM pm WHERE id = $1", [id])).rows[0];
const ordersOf = async (pm: string): Promise<string[]> =>
  (
    await h.pool.query(
      "SELECT id FROM work_order WHERE pm_id = $1 ORDER BY pm_cycle_index",
      [pm],
    )
  ).rows.map((r) => r.id);
/** What a Technician downloads from a work order, by the version each file is a copy of. */
const issued = async (order: string) => {
  const { rows } = await h.pool.query(
    `SELECT v.id AS copy, v.copied_from_id AS id, v.digest FROM document d
     JOIN document_version v ON v.id = d.issued_version_id
     WHERE d.work_order_id = $1 AND d.archived_at IS NULL ORDER BY 2`,
    [order],
  );
  return Promise.all(
    rows.map(async ({ copy, id, digest }) => {
      const res = await h.app.request(
        `/api/document-versions/${copy}/content`,
        { headers: h.bearer(people.get("Technician")?.token ?? "") },
      );
      const data = Buffer.from(await res.arrayBuffer());
      if (res.status !== 200)
        return {
          id,
          refused: `${res.status} ${refusalOf(JSON.parse(`${data}`))}`,
        };
      if (!data.toString().startsWith("%PDF-"))
        assert.match(
          res.headers.get("content-disposition") ?? "",
          /^attachment/,
        );
      return { id, digest, data };
    }),
  );
};
async function checkReaders(order: string, texts: Original[]) {
  const { status, body } = await as(
    "Technician",
    "GET",
    `/api/work-orders/${order}/documents`,
  );
  assert.equal(status, 200);
  assert.ok(isObject(body) && Array.isArray(body.instructions));
  const { rows } = await h.pool.query(
    `SELECT d.id, v.id AS copy, v.copied_from_id AS source
     FROM document d JOIN document_version v ON v.id = d.issued_version_id
     WHERE d.work_order_id = $1 AND d.archived_at IS NULL`,
    [order],
  );
  assert.equal(body.instructions.length, rows.length);
  for (const { id, copy, source } of rows) {
    const row: unknown = body.instructions.find(
      (r: unknown) => isObject(r) && r.id === id,
    );
    assert.ok(isObject(row) && isObject(row.open) && isObject(row.state));
    assert.equal(row.state.kind, "issued");
    assert.deepEqual(row.open, row.state.issued);
    assert.equal(row.open.id, copy);
    const original = texts.find((text) => text.id === source);
    assert.equal(row.open.imported_text, original ? true : undefined);
    if (original) assert.equal(row.open.digest, original.digest);
  }
  return body.instructions;
}
const exactly = (originals: Original[]) =>
  originals.map(({ id, digest, data }) => ({ id, digest, data }));
async function sweep(n: number) {
  clock = day(n);
  return runPmSweep(h.appPool, clock);
}
async function ready(name: string, cells: Values = CELLS) {
  const pm = await imported(await makeAsset(name), cells);
  for (const original of pm.originals) await approve(original);
  assert.equal(await switchOn(pm.id), "on");
  return pm;
}
async function gone(
  pm: string,
  reason = "An imported safety procedure is missing or changed",
) {
  const row = await pmRow(pm);
  assert.equal(row.switched_off, true);
  assert.equal(row.switched_off_reason, reason);
  assert.equal(row.switched_off_by, "system:pm");
  assert.equal(row.switched_off_by_import, false);
}

it("stays off by every route until each original text is approved, then only a person switches it on, and its first work order carries exactly those texts", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Press"), CELLS);
  assert.deepEqual(
    pm.originals.map((o) => o.data.toString()).sort(),
    Object.values(CELLS).sort(),
  );
  const refused = async (label: string) => {
    assert.equal(await switchOn(pm.id), WAITS, label);
    // Straight to the row, past the server's own check.
    await assert.rejects(
      withActor(h.appPool, h.admin, (tx) =>
        updateRecord(tx, "pm", pm.id, {
          switched_off: false,
          switched_off_reason: null,
        }),
      ),
      /pm_procedures_unapproved/,
      label,
    );
    assert.equal((await pmRow(pm.id)).switched_off, true, label);
  };
  await refused("before its first sweep");
  await sweep(0);
  await refused("after its first sweep");
  const edited = await as("Planner", "PATCH", pmPath(pm.id), {
    version: (await pmRow(pm.id)).version,
    switched_off: false,
  });
  assert.equal(edited.status, 400);
  assert.equal(
    refusalOf((await as("Planner", "POST", `${pmPath(pm.id)}/raise`)).body),
    "pm_switched_off",
  );
  for (const [i, original] of pm.originals.entries()) {
    await refused(`${i} approved`);
    await approve(original);
  }
  // The last approval switches nothing on, however long it waits.
  await sweep(8);
  assert.equal((await pmRow(pm.id)).switched_off, true);
  assert.deepEqual(await ordersOf(pm.id), []);

  assert.equal(await switchOn(pm.id), "on");
  assert.equal(await switchOn(pm.id), "409 pm_not_switched_off");
  assert.deepEqual(await ordersOf(pm.id), []);
  await sweep(14);
  const orders = await ordersOf(pm.id);
  assert.equal(orders.length, 1);
  assert.deepEqual(await issued(orders[0] as string), exactly(pm.originals));
});

/** One import that also brings in the place, asset, meter, part and person beside the PM. */
async function importedTogether() {
  const file = (
    kind: ImportKind,
    heads: Parameters<typeof upload>[1]["heads"],
    cells: Record<string, string>,
  ) =>
    upload(csv(`${kind}.csv`, [Object.keys(cells), Object.values(cells)]), {
      kind,
      heads,
    });
  const report = await imports.load(
    file(
      "pm",
      {
        Title: "title",
        Asset: "asset",
        Meter: "meter",
        Per: "meter_interval",
        At: "last_done_reading",
        steps: "steps",
        checklist: "checklist",
        procedure: "procedure",
      },
      {
        ID: "P9",
        Title: "Oil drive",
        Asset: "A9",
        Meter: "M9",
        Per: "100",
        At: "50",
        ...CELLS,
      },
    ),
    file(
      "meter",
      {
        Name: "name",
        Asset: "asset",
        Kind: "meter_kind",
        Unit: "unit",
        Reads: "latest_reading",
      },
      {
        ID: "M9",
        Name: "Run",
        Asset: "A9",
        Kind: "counter",
        Unit: "cycles",
        Reads: "50",
      },
    ),
    file(
      "asset",
      { Name: "name", Place: "location" },
      { ID: "A9", Name: "Winder", Place: "L9" },
    ),
    file("location", { Name: "name" }, { ID: "L9", Name: "Bay 9" }),
    file(
      "part",
      { Name: "name", Unit: "stock_unit" },
      { ID: "S9", Name: "Belt", Unit: "each" },
    ),
    file(
      "person",
      { Name: "name", Email: "email" },
      { Name: "Tansy Reed", Email: "tansy.reed@example.test" },
    ),
  );
  assert.equal(report.counts.new, 6);
  const id = onlyId(report, "pm");
  return {
    meter: { id: onlyId(report, "meter") },
    pm: { id, batch: report.id, originals: await originalsOf(id) },
  };
}

const arrivals = {
  "on its own": async () => {
    const asset = await makeAsset("Every route");
    const meter = await importedMeter(asset);
    return { meter, pm: await imported(asset, CELLS, true) };
  },
  "in an import of every kind": importedTogether,
};
for (const [how, arrive] of Object.entries(arrivals))
  it(`a PM that came in ${how}: no route switches it on or makes a work order with none or some of its texts approved, and approving them all, or a replacement, switches nothing on`, async () => {
    clock = day(0);
    const { meter, pm } = await arrive();
    const push = async (
      role: Role,
      table: string,
      record_id: string,
      op: string,
      fields: Record<string, unknown>,
    ) => {
      const { status, body } = await as(role, "POST", "/api/sync/push", {
        changes: [
          {
            change_id: randomUUID(),
            queued_install: await installId(),
            site_id: site,
            table,
            record_id,
            op,
            base: {},
            fields,
            made_at: clock.toISOString(),
          },
        ],
      });
      assert.equal(status, 200, JSON.stringify(body));
      assert.ok(isObject(body) && Array.isArray(body.receipts));
      const [receipt]: unknown[] = body.receipts;
      assert.ok(isObject(receipt));
      return receipt.outcome;
    };
    const off = { switched_off: false, switched_off_reason: null };
    let reading = 160;
    const everyRoute = async (label: string, waits: boolean) => {
      if (waits) {
        assert.equal(await switchOn(pm.id), WAITS, label);
        await assert.rejects(
          withActor(h.appPool, h.admin, (tx) =>
            updateRecord(tx, "pm", pm.id, off),
          ),
          /pm_procedures_unapproved/,
          label,
        );
      }
      const raised = await as("Planner", "POST", `${pmPath(pm.id)}/raise`);
      assert.equal(refusalOf(raised.body), "pm_switched_off", label);
      const { version } = await pmRow(pm.id);
      for (const sent of [{ title: "Oil the drive" }, off])
        await as("Planner", "PATCH", pmPath(pm.id), { version, ...sent });
      for (const op of ["update", "command"])
        assert.notEqual(
          await push("Planner", "pm", pm.id, op, off),
          "applied",
          label,
        );
      clock = new Date(clock.getTime() + 86_400_000);
      reading += 100;
      const read = await push(
        "Technician",
        "meter_reading",
        randomUUID(),
        "create",
        {
          meter_id: meter.id,
          value: reading,
          source: "typed",
          recorded_at: clock.toISOString(),
        },
      );
      assert.equal(read, "applied", label);
      await runPmSweep(h.appPool, clock);
      await assert.rejects(
        orderRow(pm.id),
        waits ? /pm_procedures_unapproved/ : /pm_switched_off/,
        label,
      );
      assert.equal((await pmRow(pm.id)).switched_off, true, label);
      assert.deepEqual(await ordersOf(pm.id), [], label);
    };
    for (const [index, original] of pm.originals.entries()) {
      await everyRoute(`${index} approved`, true);
      await approve(original);
    }
    await everyRoute("all approved", false);
    const next = await pdf(pm.id, pm.originals[0]?.document);
    await everyRoute("a replacement waits", false);
    await approve(next);
    await everyRoute("the replacement approved", false);
    assert.equal(await switchOn(pm.id), "on");
  });

it("a work order made by the switch-on itself carries every text", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Shear"), CELLS);
  for (const original of pm.originals) await approve(original, "Manager");
  const { version } = await pmRow(pm.id);
  const lead = await as("Planner", "PATCH", pmPath(pm.id), {
    version,
    lead_days: 3,
  });
  assert.equal(lead.status, 200, JSON.stringify(lead.body));
  clock = day(5);
  assert.equal(await switchOn(pm.id), "on");
  const [order] = await ordersOf(pm.id);
  assert.ok(order);
  assert.deepEqual(await issued(order), exactly(pm.originals));
});

it("only the roles that may approve and switch on can, as they are at that moment", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Slitter"), { steps: "Lock out" });
  const [original] = pm.originals;
  assert.ok(original);
  await assert.rejects(approve(original, "Technician"), /403 not_allowed/);
  const id = await h.person("Sample Former Planner");
  const membership = await member(id, "Planner");
  const { token } = await h.signIn(id);
  const tryOn = () => call(token, "POST", `${pmPath(pm.id)}/switch-on`);
  assert.equal(refusalOf((await tryOn()).body), "pm_procedures_unapproved");
  await approve(original);
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", membership, { roles: ["Viewer"] }),
  );
  assert.equal((await tryOn()).status, 403);
  assert.equal((await pmRow(pm.id)).switched_off, true);
  assert.equal(await switchOn(pm.id), "on");
});

/** Ways to lose an original's own stored bytes, which its issued copies share. */
const BYTES_LOST = [
  "stored bytes gone",
  "stored bytes changed",
  "bytes and digest changed together",
  "document lost",
];
const losses: Record<
  string,
  (original: Original, pm: string) => Promise<unknown>
> = {
  archived: ({ document }) => archive(document),
  "replaced by an approved file that isn't a PDF": async ({ document }, pm) =>
    approve(await pdf(pm, document, "image/png")),
  "stored bytes gone": ({ id }) =>
    damage((c) =>
      c.query("DELETE FROM document_part WHERE version_id = $1", [id]),
    ),
  "stored bytes changed": ({ id }) =>
    damage((c) =>
      c.query(
        `UPDATE document_part SET data = 'x', byte_size = 1,
          sha256 = encode(sha256('x'), 'hex') WHERE version_id = $1`,
        [id],
      ),
    ),
  "digest changed": ({ id }) =>
    damage((c) =>
      c.query("UPDATE document_version SET digest = $2 WHERE id = $1", [
        id,
        "0".repeat(64),
      ]),
    ),
  "bytes and digest changed together": ({ id }) =>
    damage(async (c) => {
      await c.query(
        `UPDATE document_part SET data = 'x', byte_size = 1,
          sha256 = encode(sha256('x'), 'hex') WHERE version_id = $1`,
        [id],
      );
      await c.query(
        `UPDATE document_version SET byte_size = 1,
          digest = encode(sha256(sha256('x')), 'hex') WHERE id = $1`,
        [id],
      );
    }),
  "document lost": ({ id, document }) =>
    damage(async (c) => {
      await c.query("DELETE FROM document_part WHERE version_id = $1", [id]);
      await c.query("DELETE FROM document_version WHERE id = $1", [id]);
      await c.query("DELETE FROM document WHERE id = $1", [document]);
    }),
};
for (const [name, lose] of Object.entries(losses))
  it(`${name}: an off PM can't be switched on, and one that is on keeps the work order it issued and makes no other`, async () => {
    clock = day(0);
    const off = await imported(await makeAsset(`Off, ${name}`), CELLS);
    for (const original of off.originals) await approve(original);
    await lose(off.originals[1] as Original, off.id);
    assert.equal(await switchOn(off.id), GONE);

    const pm = await ready(`On, ${name}`);
    await sweep(7);
    const [order] = await ordersOf(pm.id);
    assert.ok(order);
    const version = (await pmRow(pm.id)).schedule;
    const lost = pm.originals[1] as Original;
    await lose(lost, pm.id);
    // Hum hands over a file it issued exactly, or not at all.
    const kept = () =>
      exactly(pm.originals).map((file) =>
        file.id === lost.id && BYTES_LOST.includes(name)
          ? { id: file.id, refused: "409 document_digest_mismatch" }
          : file,
      );
    assert.deepEqual(await issued(order), kept());
    // The order already out ends as usual; the PM makes no next one.
    const { status } = await as(
      "Planner",
      "POST",
      `/api/work-orders/${order}/cancel`,
      {
        from: "approved",
        reason: "Done with the line stop",
      },
    );
    assert.equal(status, 200);
    await gone(pm.id, name.startsWith("replaced") ? REPLACED : undefined);
    assert.equal(version.open.cycle, 1);
    await sweep(14);
    await sweep(28);
    assert.deepEqual(await ordersOf(pm.id), [order]);
    assert.deepEqual(await issued(order), kept());
    assert.equal(await switchOn(pm.id), GONE);
  });

it("a newer file nobody approved and a later PM version leave every work order with exactly the approved texts", async () => {
  clock = day(0);
  const pm = await ready("Newer file");
  await sweep(7);
  const [first] = await ordersOf(pm.id);
  for (const { document } of pm.originals) await pdf(pm.id, document);
  const edited = await as("Planner", "PATCH", pmPath(pm.id), {
    version: (await pmRow(pm.id)).version,
    title: "Oil both drives",
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  await complete(first ?? "");
  await sweep(14);
  const [, second] = await ordersOf(pm.id);
  assert.ok(second);
  const { rows } = await h.pool.query(
    `SELECT w.title, w.pm_version = (SELECT max(number) FROM pm_version WHERE pm_id = $1) AS newest
     FROM work_order w WHERE w.pm_id = $1 ORDER BY w.pm_cycle_index`,
    [pm.id],
  );
  assert.deepEqual(rows, [
    { title: "Oil drive", newest: false },
    { title: "Oil both drives", newest: true },
  ]);
  for (const order of [first ?? "", second])
    assert.deepEqual(await issued(order), exactly(pm.originals));
});

it("retiring the asset ends its imported PMs, whether their texts wait, are approved or are lost, and nothing brings them back", async () => {
  clock = day(0);
  const asset = await makeAsset("Retiring");
  const waiting = await imported(asset, CELLS);
  const off = await imported(asset, CELLS);
  const lost = await imported(asset, CELLS);
  for (const pm of [off, lost])
    for (const original of pm.originals) await approve(original);
  assert.equal(await switchOn(lost.id), "on");
  await sweep(7);
  const orders = await ordersOf(lost.id);
  assert.equal(orders.length, 1);
  await archive(lost.originals[0]?.document ?? "");
  // One no sweep has reached yet.
  const fresh = await imported(asset, CELLS);

  const { status, body } = await call(
    (await h.signIn(h.admin)).token,
    "POST",
    `/api/assets/${asset}/retire`,
    { reason: "Sold", children: "retire", child_ids: [] },
  );
  assert.equal(status, 200, JSON.stringify(body));
  await approve(waiting.originals[0] as Original);
  for (const pm of [waiting, off, lost, fresh]) {
    assert.equal((await pmRow(pm.id)).schedule.ended, true);
    assert.equal(await switchOn(pm.id), "409 pm_asset_retired");
  }
  await sweep(28);
  for (const pm of [waiting, off, fresh])
    assert.deepEqual(await ordersOf(pm.id), []);
  assert.deepEqual(await ordersOf(lost.id), orders);
});

it("once its import is undone, a PM's texts can't be approved and it can't be switched on", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Undone"), CELLS);
  await withActor(h.appPool, h.admin, (tx) => undoPmImport(tx, site, pm.batch));
  for (const original of pm.originals)
    await assert.rejects(approve(original), /^Error: (404|409) /);
  assert.equal(await switchOn(pm.id), "404 not_found");
});

it("the sweep, a raise, an edit and a new version on an open order all recheck, and an issued order keeps its texts", async () => {
  clock = day(0);
  const swept = await ready("Swept");
  await archive(swept.originals[0]?.document ?? "");
  const before = (await pmRow(swept.id)).schedule;
  await sweep(7);
  await gone(swept.id);
  assert.deepEqual(await ordersOf(swept.id), []);
  // The stored schedule is the engine's own: switched off on the day it stood
  // at, then advanced to the sweep's.
  const off = stepPm(before, {
    type: "switch_off",
    day: before.day,
    reason: "An imported safety procedure is missing or changed",
  });
  assert.deepEqual(
    (await pmRow(swept.id)).schedule,
    stepPm(off.state, { type: "advance", day: pmDay(iso(7)) }).state,
  );
  await sweep(8);
  const cycles = await h.pool.query(
    "SELECT outcome FROM pm_cycle_outcome WHERE pm_id = $1",
    [swept.id],
  );
  assert.deepEqual(cycles.rows, [{ outcome: "switched_off" }]);

  clock = day(0);
  const raised = await ready("Raised");
  await archive(raised.originals[0]?.document ?? "");
  assert.equal(
    refusalOf((await as("Planner", "POST", `${pmPath(raised.id)}/raise`)).body),
    "pm_switched_off",
  );
  await gone(raised.id);

  const edited = await ready("Edited");
  await archive(edited.originals[0]?.document ?? "");
  clock = day(6);
  const { version } = await pmRow(edited.id);
  const stale = await as("Planner", "PATCH", pmPath(edited.id), {
    version,
    lead_days: 3,
  });
  assert.equal(refusalOf(stale.body), "pm_changed");
  await gone(edited.id);
  assert.deepEqual(await ordersOf(edited.id), []);

  clock = day(0);
  const applied = await ready("Applied");
  await sweep(7);
  const [order] = await ordersOf(applied.id);
  assert.ok(order);
  await archive(applied.originals[0]?.document ?? "");
  const assigned = await as("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: personOf("Technician"),
  });
  assert.equal(assigned.status, 200);
  const instructions = await checkReaders(order, applied.originals);
  const { body } = await as("Technician", "GET", "/api/phone-documents");
  assert.ok(isObject(body) && Array.isArray(body.work_orders));
  const saved: unknown = body.work_orders.find(
    (w: unknown) => isObject(w) && w.work_order_id === order,
  );
  assert.ok(isObject(saved) && isObject(saved.view));
  assert.deepEqual(saved.view.instructions, instructions);
  const latest = await h.pool.query(
    "SELECT max(number) AS n FROM pm_version WHERE pm_id = $1",
    [applied.id],
  );
  const answer = await as("Planner", "POST", `${pmPath(applied.id)}/apply`, {
    pm_version: latest.rows[0].n,
    work_order_id: order,
  });
  assert.equal(refusalOf(answer.body), "pm_procedures_missing");
  assert.deepEqual(await issued(order), exactly(applied.originals));
});

const complete = async (order: string) => {
  const step = async (role: Role, kind: string, from: string) => {
    const { status, body } = await as(
      role,
      "POST",
      `/api/work-orders/${order}/${kind}`,
      { from },
    );
    assert.equal(status, 200, JSON.stringify(body));
  };
  await step("Planner", "plan", "approved");
  await readyToSchedule(h.appPool, personOf("Planner"), order);
  await step("Planner", "schedule", "planned");
  await step("Technician", "start", "scheduled");
  await step("Technician", "complete", "in_progress");
};

it("a completed order makes the next one only while every text is whole", async () => {
  clock = day(0);
  const pm = await ready("Completed");
  await sweep(7);
  const [first] = await ordersOf(pm.id);
  await complete(first ?? "");
  await sweep(14);
  const [, second] = await ordersOf(pm.id);
  assert.ok(second);
  assert.deepEqual(await issued(second), exactly(pm.originals));
  // A week late, its completion would open the next order at once.
  clock = day(21);
  await archive(pm.originals[2]?.document ?? "");
  await complete(second);
  await gone(pm.id);
  assert.equal((await ordersOf(pm.id)).length, 2);
});

it("a meter reading past the due point makes an order with every text, or none once one is lost", async () => {
  for (const lost of [false, true]) {
    clock = day(0);
    const asset = await makeAsset(`Dial ${lost}`);
    const meter = await importedMeter(asset);
    const pm = await imported(asset, CELLS, true);
    for (const original of pm.originals.slice(1)) await approve(original);
    assert.equal(await switchOn(pm.id), WAITS);
    await approve(pm.originals[0] as Original);
    assert.equal(await switchOn(pm.id), "on");
    assert.equal((await pmRow(pm.id)).next_due_reading, 150);
    if (lost) await archive(pm.originals[0]?.document ?? "");
    clock = day(1);
    await withActor(h.appPool, h.admin, async (tx) => {
      await tx.client.query(
        `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
         VALUES ($1, $2, $3, 160, 'typed', $4)`,
        [randomUUID(), site, meter.id, clock],
      );
      await settleMeterPms(tx, site, meter.id, clock);
    });
    const orders = await ordersOf(pm.id);
    if (lost) {
      assert.deepEqual(orders, []);
      await gone(pm.id);
    } else {
      assert.equal(orders.length, 1);
      assert.deepEqual(
        await issued(orders[0] as string),
        exactly(pm.originals),
      );
    }
  }
});

it("due points a reading passed while the PM was on are overdue, by a person's switch-off or a lost text, and later readings make no work order", async () => {
  const outcomes = [];
  for (const lost of [false, true]) {
    clock = day(0);
    const asset = await makeAsset(`Jumped ${lost}`);
    const meter = await importedMeter(asset);
    const pm = await imported(asset, CELLS, true);
    for (const original of pm.originals) await approve(original);
    assert.equal(await switchOn(pm.id), "on");
    const read = (value: number) =>
      withActor(h.appPool, h.admin, async (tx) => {
        await tx.client.query(
          `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
           VALUES ($1, $2, $3, $4, 'typed', $5)`,
          [randomUUID(), site, meter.id, value, clock],
        );
        await settleMeterPms(tx, site, meter.id, clock);
      });
    clock = day(1);
    await read(360);
    // The reading made the order due at 150; 250 and 350 wait for the next step.
    const before = (await pmRow(pm.id)).schedule as PmState;
    assert.equal(before.open?.due_reading, 150);
    assert.equal(before.open?.next_grid, 250);
    assert.equal(before.reading, 360);
    if (lost) {
      await archive(pm.originals[0]?.document ?? "");
    } else {
      const off = await as("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
        reason: "Line stop",
      });
      assert.equal(off.status, 200, JSON.stringify(off.body));
    }
    // A newer reading finds the loss: only the stored one counts as overdue.
    clock = day(2);
    await read(560);
    if (lost) await gone(pm.id);
    const after = (await pmRow(pm.id)).schedule as PmState;
    assert.equal(after.switched_off, true);
    assert.equal(after.open?.next_grid, 650);
    const [order] = await ordersOf(pm.id);
    await complete(order ?? "");
    clock = day(3);
    await read(960);
    await sweep(4);
    assert.equal((await pmRow(pm.id)).schedule.open, null);
    assert.deepEqual(await ordersOf(pm.id), [order]);
    outcomes.push(
      (
        await h.pool.query(
          `SELECT due_reading::float8 AS due, outcome FROM pm_cycle_outcome
           WHERE pm_id = $1 AND due_reading > 150 ORDER BY cycle_index`,
          [pm.id],
        )
      ).rows.map(({ due, outcome }) => `${due} ${outcome}`),
    );
  }
  const each = [
    "250 overdue",
    "350 overdue",
    ...[450, 550, 650, 750, 850, 950].map((due) => `${due} switched_off`),
  ];
  assert.deepEqual(outcomes, [each, each]);
});

it("a switch-on waits for an archive under way, then is refused by it", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Raced"), { steps: "Lock out" });
  await approve(pm.originals[0] as Original);
  let switching: Promise<string> | undefined;
  await withActor(h.appPool, h.admin, async (tx) => {
    await updateRecord(tx, "document", pm.originals[0]?.document ?? "", {
      archived_at: clock,
    });
    let done = false;
    switching = switchOn(pm.id).finally(() => {
      done = true;
    });
    while (!done) {
      const waiting = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
          AND wait_event_type = 'Lock'`,
      );
      if (waiting.rowCount) break;
    }
  });
  assert.equal(await switching, GONE);
});

it("the database keeps a work order from being issued without the exact texts", async () => {
  clock = day(0);
  const pm = await ready("Direct");
  await assert.rejects(
    withActor(h.appPool, "system:pm", async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id, number FROM pm_version WHERE pm_id = $1 ORDER BY number DESC LIMIT 1",
        [pm.id],
      );
      const { asset_id } = await pmRow(pm.id);
      await createRecord(tx, "work_order", {
        site_id: site,
        asset_id,
        title: "Oil drive",
        work_type: "preventive",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: clock,
        finish_by: clock,
        pm_id: pm.id,
        pm_cycle_index: 1,
        pm_due_on: iso(7),
        pm_tolerance_days: 1,
        pm_version: rows[0].number,
        pm_version_id: rows[0].id,
      });
    }),
    /pm_procedures_unapproved/,
  );
});

it("other PMs and other procedures are left as they were", async () => {
  clock = day(0);
  // An imported PM with no safety text switches on as before.
  const plain = await imported(await makeAsset("Plain"), {});
  assert.equal(await switchOn(plain.id), "on");

  // A PM made by hand still runs with an unapproved PDF, without it.
  const made = await as("Planner", "POST", `/api/sites/${site}/pms`, {
    asset_id: await makeAsset("By hand"),
    title: "Inspect seals",
    interval_days: 7,
    start_on: iso(0),
    lead_days: 0,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const saved = isObject(made.body) ? readPm(made.body.pm) : null;
  assert.ok(saved, `not a PM: ${JSON.stringify(made.body)}`);
  const hand = saved.id;
  const sheet = await pdf(hand);
  await as("Planner", "POST", `${pmPath(hand)}/switch-off`, {
    reason: "Line stop",
  });
  assert.equal(await switchOn(hand), "on");

  // A PDF someone adds to an imported PM isn't one of its originals.
  const both = await ready("Both", { steps: "Lock out" });
  await pdf(both.id);
  await sweep(7);
  assert.deepEqual(
    await issued((await ordersOf(both.id))[0] ?? ""),
    exactly(both.originals),
  );
  assert.deepEqual(await issued((await ordersOf(hand))[0] ?? ""), []);
  await approve(sheet);
  assert.equal((await pmRow(hand)).switched_off, false);
});

it("after a restore, a reused transaction ID adds nothing to an import, for the switch-on or the undo", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Restored"), { steps: "Lock out" });
  await approve(pm.originals[0] as Original);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  const other = await imported(await makeAsset("Later"), { steps: "Later" });
  // The later import's rows, given the first one's transaction and batch.
  await damage((c) =>
    c.query(
      `UPDATE audit_entry a SET sync_txid = b.sync_txid, source_id = b.source_id,
         after_value = CASE WHEN a.table_name = 'document'
           THEN a.after_value || jsonb_build_object('pm_id', b.record_id) ELSE a.after_value END
       FROM audit_entry b
       WHERE b.table_name = 'pm' AND b.record_id = $1 AND b.action = 'create'
         AND a.source_id = $2 AND a.action = 'create'`,
      [pm.id, other.batch],
    ),
  );
  assert.equal(await switchOn(pm.id), "on");
  await as("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
    reason: "Line stop",
  });
  const undone = await withActor(h.appPool, h.admin, (tx) =>
    undoPmImport(tx, site, pm.batch),
  );
  assert.deepEqual(undone, {
    blocked: [{ kind: "document", id: pm.originals[0]?.document, on: pm.id }],
  });
});

it("a deliberate switch-on after approval keeps the scheduler model's dates", async () => {
  clock = day(0);
  const asset = await makeAsset("Modelled");
  const pm = await imported(asset, CELLS);
  for (const original of pm.originals) await approve(original);
  clock = day(30);
  assert.equal(await switchOn(pm.id), "on");
  const at = pmDay(iso(30));
  const { schedule } = await pmRow(pm.id);
  assert.deepEqual(
    schedule,
    stepPm(
      startPmSchedule(schedule.plan, {
        day: at,
        assets: { [asset]: "in_service" },
        reading: null,
        switched_off_reason: "import",
      }).state,
      { type: "switch_on", day: at },
    ).state,
  );
  assert.ok((schedule.time_due ?? 0) > at);
});

const fileOf = async (id: string) =>
  (
    await h.pool.query(
      `SELECT v.id, v.digest, p.data FROM document_version v
       JOIN document_part p ON p.version_id = v.id WHERE v.id = $1`,
      [id],
    )
  ).rows[0];
/** Every row a replacement must keep: the PM's files, their bytes and approvals, and the audit trail so far. */
const kept = async (pm: string, before?: { audit: string[] }) => {
  const { rows } = await h.pool.query(
    `SELECT to_jsonb(v) AS version, to_jsonb(p) AS part FROM document d
     JOIN document_version v ON v.document_id = d.id
     JOIN document_part p ON p.version_id = v.id
     WHERE d.pm_id = $1 AND v.number = 1 ORDER BY v.id`,
    [pm],
  );
  const audit = await h.pool.query(
    `SELECT to_jsonb(a)::text AS entry FROM audit_entry a
     WHERE a.record_id = $1 OR a.after_value ->> 'pm_id' = $1::text
       OR a.record_id IN (SELECT v.id FROM document_version v JOIN document d
                          ON d.id = v.document_id WHERE d.pm_id = $1)
     ORDER BY a.id`,
    [pm],
  );
  const entries: string[] = audit.rows.map((r) => r.entry);
  return {
    files: rows,
    audit: before
      ? entries.filter((entry) => before.audit.includes(entry))
      : entries,
  };
};

it("a waiting reread can precede a timed-out approval committing Off", async () => {
  clock = day(0);
  const pm = await ready("Blocked approval", { steps: "Isolate" });
  const original = pm.originals[0];
  assert.ok(original);
  const next = await pdf(pm.id, original.document);
  const gate = await h.pool.connect();
  const before = await pmRow(pm.id);
  const documents = async () =>
    (await as("Supervisor", "GET", `/api/pms/${pm.id}/documents`)).body;
  let request: Promise<unknown>;
  try {
    await gate.query("BEGIN");
    await gate.query("SELECT 1 FROM pm WHERE id=$1 FOR UPDATE", [pm.id]);
    request = approve(next);
    await queued(request, 1);
    // A phone timeout does not cancel the Hono transaction.
    assert.equal(
      await Promise.race([
        request,
        new Promise((resolve) => setTimeout(() => resolve("timeout"), 20)),
      ]),
      "timeout",
    );
    const waiting = (await documents()) as OwnerDocuments<"pm">;
    assert.equal(
      waiting.instructions?.find((row) => row.id === original.document)?.state
        .waiting?.version_id,
      next.id,
    );
    assert.equal((await pmRow(pm.id)).version, before.version);
    assert.equal(before.switched_off, false);
  } finally {
    await gate.query("ROLLBACK");
    gate.release();
  }
  await request;
  await gone(pm.id, REPLACED);
  const detail = await as("Supervisor", "GET", pmPath(pm.id));
  assert.equal(detail.status, 200);
  const { instructions } = detail.body as {
    instructions: PmIssuedInstruction[];
  };
  assert.ok(
    instructions.some(
      (row) =>
        row.document_id === original.document &&
        row.version_id === next.id &&
        row.safety &&
        row.approved_at,
    ),
  );
  assert.equal(await switchOn(pm.id), "on");
  const enabled = await pmRow(pm.id);
  await approve(next);
  assert.equal((await pmRow(pm.id)).version, enabled.version);
  assert.equal(enabled.switched_off, false);
});

it("only an approved same-document successor closes an older approval", async () => {
  clock = day(0);
  const pm = await ready("Successive approvals", { steps: "Isolate" });
  const [original] = pm.originals;
  assert.ok(original);
  const uploadPdf = async (number: number) => {
    const bytes = Buffer.from(`%PDF-1.7 sample ${number}`);
    const hash = createHash("sha256").update(bytes).digest();
    const id = randomUUID();
    const digest = createHash("sha256").update(hash).digest("hex");
    const made = await as(
      "Planner",
      "POST",
      `/api/documents/${original.document}/versions`,
      {
        version_id: id,
        file_name: `lockout-${number}.pdf`,
        mime_type: "application/pdf",
        byte_size: bytes.length,
        part_size: 4_194_304,
        part_count: 1,
        digest,
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const put = await h.app.request(`/api/document-versions/${id}/parts/0`, {
      method: "PUT",
      headers: {
        ...h.bearer(people.get("Planner")?.token ?? ""),
        "content-type": "application/octet-stream",
        "x-hum-part-sha256": hash.toString("hex"),
      },
      body: new Uint8Array(bytes),
    });
    assert.equal(put.status, 200, await put.text());
    return { id, digest };
  };
  const issuedNow = async () => {
    const { status, body } = await as("Supervisor", "GET", pmPath(pm.id));
    assert.equal(status, 200);
    const { instructions } = body as { instructions: PmIssuedInstruction[] };
    return instructions.find((row) => row.document_id === original.document);
  };

  const second = await uploadPdf(2);
  const third = await uploadPdf(3);
  assert.equal((await issuedNow())?.version_id, original.id);
  // A newer draft permits the older approval. Only approval closes that window.
  await approve(second);
  assert.equal((await issuedNow())?.version_id, second.id);
  await approve(third, "Manager");
  const successor = await issuedNow();
  assert.equal(successor?.version_id, third.id);
  assert.equal(successor.number, 3);
  assert.ok(successor.safety && successor.approved_at);
  const history = await as(
    "Supervisor",
    "GET",
    `/api/documents/${original.document}`,
  );
  assert.equal(history.status, 200);
  const document = history.body as DocumentDetail;
  assert.equal(document.owner.id, pm.id);
  assert.equal(document.archived_at, null);
  assert.equal(
    document.versions.find((row) => row.id === second.id)?.number,
    2,
  );
  assert.equal(await switchOn(pm.id), "on");
  const enabled = await pmRow(pm.id);
  assert.equal(enabled.switched_off, false);
  await approve(second);
  assert.equal((await pmRow(pm.id)).version, enabled.version);
  const fourth = await uploadPdf(4);
  const fifth = await uploadPdf(5);
  await approve(fifth, "Manager");
  assert.equal((await issuedNow())?.version_id, fifth.id);
  assert.equal(await switchOn(pm.id), "on");
  const afterFifth = await pmRow(pm.id);
  const late = await as(
    "Supervisor",
    "POST",
    `/api/document-versions/${fourth.id}/approve`,
    {
      digest: fourth.digest,
    },
  );
  assert.equal(late.status, 409);
  assert.equal(refusalOf(late.body), "document_version_not_waiting");
  assert.equal((await pmRow(pm.id)).version, afterFifth.version);
});

it("an approved replacement switches its PM off with it, a person switches it on again, and only later work orders carry it", async () => {
  clock = day(0);
  const pm = await ready("Replaced");
  await sweep(7);
  const [first] = await ordersOf(pm.id);
  assert.ok(first);
  const [one, ...rest] = pm.originals;
  assert.ok(one);
  await checkReaders(first, pm.originals);
  const next = await pdf(pm.id, one.document);
  const untouched = async () => {
    await sweep(8);
    assert.equal((await pmRow(pm.id)).switched_off, false);
    assert.deepEqual(await issued(first), exactly(pm.originals));
  };
  await untouched();
  for (const role of ["Technician", "Planner"] as const)
    await assert.rejects(approve(next, role), /403 not_allowed/);
  const wrong = await as(
    "Supervisor",
    "POST",
    `/api/document-versions/${next.id}/approve`,
    { digest: one.digest },
  );
  assert.equal(refusalOf(wrong.body), "document_digest_mismatch");
  await untouched();

  const checkReceipt = async (answer: unknown) => {
    const row = await pmRow(pm.id);
    const epoch = await h.pool.query("SELECT id FROM sync_epoch");
    assert.deepEqual((answer as { pm_status: unknown }).pm_status, {
      id: pm.id,
      site_id: row.site_id,
      install_id: epoch.rows[0].id,
      version: row.version,
      switched_off: row.switched_off,
    });
  };
  const before = await kept(pm.id);
  await checkReceipt(await approve(next));
  await gone(pm.id, REPLACED);
  await checkReceipt(
    (await as("Supervisor", "GET", `/api/pms/${pm.id}/documents`)).body,
  );
  assert.deepEqual(await kept(pm.id, before), before);
  const together = await h.pool.query(
    `SELECT v.created_by AS approver, p.created_by AS off
     FROM audit_entry v JOIN audit_entry p ON p.sync_txid = v.sync_txid
     WHERE v.record_id = $1 AND v.after_value ->> 'approved_at' IS NOT NULL
       AND p.record_id = $2 AND p.after_value ->> 'switched_off' = 'true'
       AND p.before_value ->> 'switched_off' = 'false'`,
    [next.id, pm.id],
  );
  assert.deepEqual(together.rows, [
    { approver: personOf("Supervisor"), off: "system:pm" },
  ]);
  await sweep(14);
  assert.equal(
    (await as("Planner", "POST", `${pmPath(pm.id)}/raise`)).status,
    409,
  );
  // Sending the same approval again changes nothing.
  await checkReceipt(await approve(next));
  assert.deepEqual(await ordersOf(pm.id), [first]);
  assert.deepEqual(await issued(first), exactly(pm.originals));

  assert.equal(await switchOn(pm.id), "on");
  await checkReceipt(await approve(next));
  assert.equal((await pmRow(pm.id)).switched_off, false);
  await complete(first);
  await sweep(21);
  const [, second] = await ordersOf(pm.id);
  assert.ok(second);
  await checkReaders(first, pm.originals);
  await checkReaders(second, rest);
  const by = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  assert.deepEqual(
    (await issued(second)).sort(by),
    exactly([await fileOf(next.id), ...rest]).sort(by),
  );
  assert.deepEqual(await issued(first), exactly(pm.originals));
});

it("nobody approves a replacement by a sync push, and one refused changes nothing", async () => {
  clock = day(0);
  const pm = await ready("Pushed");
  const next = await pdf(pm.id, pm.originals[0]?.document);
  const state = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT to_jsonb(p) FROM pm p WHERE id = $1) AS pm,
          (SELECT to_jsonb(v) FROM document_version v WHERE id = $2) AS version,
          (SELECT count(*)::int FROM audit_entry
           WHERE table_name IN ('pm', 'document', 'document_version')) AS audit`,
        [pm.id, next.id],
      )
    ).rows;
  const before = await state();
  for (const role of ["Technician", "Planner", "Supervisor"] as const) {
    for (const op of ["update", "command"]) {
      const { body } = await as(role, "POST", "/api/sync/push", {
        changes: [
          {
            change_id: randomUUID(),
            queued_install: await installId(),
            site_id: site,
            table: "document_version",
            record_id: next.id,
            op,
            base: {},
            fields: { approved_at: clock.toISOString() },
            made_at: clock.toISOString(),
          },
        ],
      });
      assert.ok(!JSON.stringify(body).includes('"applied"'), `${role} ${op}`);
    }
  }
  for (const role of ["Technician", "Planner"] as const)
    await assert.rejects(approve(next, role), /403 not_allowed/);
  assert.deepEqual(await state(), before);
});

it("each imported text needs its own approval: another text's replacement never covers it", async () => {
  clock = day(0);
  const pm = await imported(await makeAsset("Two texts"), {
    steps: "Lock out",
    checklist: "Guard shut",
  });
  const [one, two] = pm.originals;
  assert.ok(one && two);
  const next = await pdf(pm.id, one.document);
  assert.equal(await switchOn(pm.id), WAITS);
  await approve(next);
  assert.equal(await switchOn(pm.id), WAITS);
  // A PDF of the PM's own, whatever it is called, is nobody's replacement.
  await approve(await pdf(pm.id));
  assert.equal(await switchOn(pm.id), WAITS);
  await approve(two);
  assert.equal(await switchOn(pm.id), "on");
  await archive(one.document);
  await sweep(7);
  await gone(pm.id);
  assert.deepEqual(await ordersOf(pm.id), []);
});

const successorLosses: Record<
  string,
  (next: { id: string }, original: Original) => Promise<unknown>
> = {
  withdrawn: (_, { document }) => archive(document),
  "with its approval taken back": ({ id }) =>
    damage((c) =>
      c.query(
        `UPDATE document_version SET approved_at = NULL, approved_by = NULL,
          approved_by_name = NULL, approved_role = NULL WHERE id = $1`,
        [id],
      ),
    ),
  missing: ({ id }) =>
    damage(async (c) => {
      await c.query("DELETE FROM document_part WHERE version_id = $1", [id]);
      await c.query("DELETE FROM document_version WHERE id = $1", [id]);
    }),
  "without its bytes": ({ id }) =>
    damage((c) =>
      c.query("DELETE FROM document_part WHERE version_id = $1", [id]),
    ),
  damaged: ({ id }) =>
    damage((c) =>
      c.query(
        `UPDATE document_part SET data = 'x', byte_size = 1,
          sha256 = encode(sha256('x'), 'hex') WHERE version_id = $1`,
        [id],
      ),
    ),
};
for (const [name, lose] of Object.entries(successorLosses))
  it(`a replacement ${name} after it took over blocks the PM, and the text before it never comes back`, async () => {
    for (const chain of [1, 2]) {
      clock = day(0);
      const pm = await ready(`Successor ${name} ${chain}`);
      const [original] = pm.originals;
      assert.ok(original);
      let next = original.id;
      for (let i = 0; i < chain; i++) {
        const newer = await pdf(pm.id, original.document);
        // While it waits, the one before it still holds.
        await sweep(1 + i);
        assert.equal((await pmRow(pm.id)).switched_off, false);
        await approve(newer);
        await gone(pm.id, REPLACED);
        next = newer.id;
        assert.equal(await switchOn(pm.id), "on");
      }
      await lose({ id: next }, original);
      await sweep(14);
      await gone(pm.id);
      assert.deepEqual(await ordersOf(pm.id), []);
      assert.equal(await switchOn(pm.id), GONE);
      await assert.rejects(
        withActor(h.appPool, h.admin, (tx) =>
          updateRecord(tx, "pm", pm.id, {
            switched_off: false,
            switched_off_reason: null,
          }),
        ),
        /pm_procedures_unapproved/,
      );
      assert.deepEqual(await ordersOf(pm.id), []);
    }
  });

it("a lost original is settled by its own approved replacement", async () => {
  clock = day(0);
  const pm = await ready("Settled");
  const [original] = pm.originals;
  assert.ok(original);
  await losses["stored bytes gone"]?.(original, pm.id);
  await sweep(7);
  await gone(pm.id);
  const next = await pdf(pm.id, original.document);
  assert.equal(await switchOn(pm.id), GONE);
  await approve(next);
  assert.equal(await switchOn(pm.id), "on");
});

/** A person's approval written straight to the row. */
const approveRow = (id: string, role = "Supervisor") =>
  withActor(h.appPool, personOf("Supervisor"), async (tx) => {
    await tx.client.query("SELECT set_config('hum.actor_role', $1, true)", [
      role,
    ]);
    await updateRecord(tx, "document_version", id, { approved_at: clock });
  });
/** A work order with everything the PM carries, written straight to the tables, then taken back. */
const orderRow = async (pm: string) => {
  const { asset_id } = await pmRow(pm);
  return withActor(h.appPool, "system:pm", async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT id, number, snapshot FROM pm_version WHERE pm_id = $1 ORDER BY number DESC LIMIT 1",
      [pm],
    );
    const made = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id,
      title: "Oil drive",
      work_type: "preventive",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: clock,
      finish_by: clock,
      pm_id: pm,
      pm_cycle_index: 1,
      pm_due_on: iso(7),
      pm_tolerance_days: 1,
      pm_version: rows[0].number,
      pm_version_id: rows[0].id,
    });
    const scope = (
      await tx.client.query(
        "SELECT organisation_id, id AS site_id FROM site WHERE id = $1",
        [site],
      )
    ).rows[0];
    for (const { version_id, title } of rows[0].snapshot.instructions) {
      const document = randomUUID();
      await createRecord(tx, "document", {
        ...scope,
        id: document,
        work_order_id: made.id,
        kind: "instruction",
        safety: true,
        title,
      });
      await createRecord(tx, "document_version", {
        ...scope,
        id: randomUUID(),
        document_id: document,
        copied_from_id: version_id,
      });
    }
    await tx.client.query("SET CONSTRAINTS ALL IMMEDIATE");
    throw new Error("the database takes it");
  });
};

it("the database itself refuses a replacement while the PM is on, one by a role that may not approve, and a work order before a person switches on again", async () => {
  clock = day(0);
  const pm = await ready("By hand in SQL");
  const next = await pdf(pm.id, pm.originals[0]?.document);
  await assert.rejects(
    approveRow(next.id, "Technician"),
    /document_approval_role_refused/,
  );
  await assert.rejects(approveRow(next.id), /pm_on_at_replacement/);
  assert.equal((await pmRow(pm.id)).switched_off, false);
  await as("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
    reason: "Line stop",
  });
  await approveRow(next.id);
  await assert.rejects(orderRow(pm.id), /pm_switched_off/);
  assert.deepEqual(await ordersOf(pm.id), []);
  assert.equal(await switchOn(pm.id), "on");
  await assert.rejects(orderRow(pm.id), /the database takes it/);
});

/** Waits until `count` sessions queue for a lock, and fails if `work` ends first. */
async function queued(work: Promise<unknown>, count: number) {
  let ended = false;
  const end = () => {
    ended = true;
  };
  work.then(end, end);
  for (let tries = 0; tries < 200 && !ended; tries++) {
    const waiting = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database()`,
    );
    if (waiting.rowCount === count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`never saw ${count} waiting for a lock`);
}

type Raced = Awaited<ReturnType<typeof imported>> & { meter: string };
const rivals: Record<
  string,
  { run: (pm: Raced) => Promise<unknown>; off?: true; makes: boolean }
> = {
  "a raise": {
    run: ({ id }) => as("Planner", "POST", `${pmPath(id)}/raise`),
    makes: true,
  },
  "a sweep": { run: () => runPmSweep(h.appPool, clock), makes: true },
  "a reading from a phone": {
    run: async ({ meter }) =>
      as("Technician", "POST", "/api/sync/push", {
        changes: [
          {
            change_id: randomUUID(),
            queued_install: await installId(),
            site_id: site,
            table: "meter_reading",
            record_id: randomUUID(),
            op: "create",
            base: {},
            fields: {
              meter_id: meter,
              value: 160,
              source: "typed",
              recorded_at: clock.toISOString(),
            },
            made_at: clock.toISOString(),
          },
        ],
      }),
    makes: true,
  },
  "a switch-on": {
    run: ({ id }) => switchOn(id),
    off: true,
    makes: false,
  },
};
for (const [what, rival] of Object.entries(rivals))
  for (const first of ["approval", "other"] as const)
    it(`an approval and ${what}, ${first} first, end one after the other, and no work order comes between the replacement and a person's switch-on`, async () => {
      clock = day(0);
      const asset = await makeAsset(`Race ${what} ${first}`);
      const metered = what === "a reading from a phone";
      const meter = (await importedMeter(asset)).id;
      const pm = { ...(await imported(asset, CELLS, metered)), meter };
      for (const original of pm.originals) await approve(original);
      if (!rival.off) assert.equal(await switchOn(pm.id), "on");
      const [original] = pm.originals;
      assert.ok(original);
      const next = await pdf(pm.id, original.document);
      clock = day(metered ? 1 : 8);
      if (what === "a raise") {
        // A person raises only what is late since its last completion.
        await sweep(7);
        await complete((await ordersOf(pm.id))[0] ?? "");
        clock = day(15);
      }
      const done = await ordersOf(pm.id);

      const gate = await h.pool.connect();
      try {
        await gate.query("BEGIN");
        // The first holds the PM and waits here: the approval for its version,
        // the other for the documents its work order would carry.
        await gate.query(
          first === "approval"
            ? "SELECT 1 FROM document_version WHERE id = $1 FOR UPDATE"
            : "SELECT 1 FROM document WHERE id = $1 FOR UPDATE",
          [first === "approval" ? next.id : original.document],
        );
        const steps = [() => approve(next), () => rival.run(pm)];
        if (first === "other") steps.reverse();
        const [one, two] = steps;
        assert.ok(one && two);
        const holding = one();
        await queued(holding, 1);
        const waiting = two();
        await queued(waiting, 2);
        await gate.query("ROLLBACK");
        await Promise.all([holding, waiting]);
      } finally {
        gate.release();
      }

      const since = async () =>
        (await ordersOf(pm.id)).filter((order) => !done.includes(order));
      const orders = await since();
      const made = first === "other" && rival.makes;
      assert.equal(orders.length, made ? 1 : 0);
      for (const order of orders)
        assert.deepEqual(await issued(order), exactly(pm.originals));
      // Only a switch-on that starts after the replacement leaves it on.
      const on = first === "approval" && rival.off === true;
      assert.equal((await pmRow(pm.id)).switched_off, !on);
      await sweep(20);
      assert.equal((await since()).length, on ? 1 : orders.length);
      if (!on) assert.equal(await switchOn(pm.id), "on");
      const newest = await h.pool.query(
        `SELECT d.id FROM work_order w JOIN document d ON d.work_order_id = w.id
         JOIN document_version v ON v.id = d.issued_version_id
         WHERE w.pm_id = $1 AND v.copied_from_id = $2`,
        [pm.id, next.id],
      );
      assert.equal(newest.rowCount, on ? 1 : 0);
    });
