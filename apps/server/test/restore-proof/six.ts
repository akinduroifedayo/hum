import assert from "node:assert/strict";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Pool } from "pg";
import { refusalOf } from "../answers.ts";
import { csv, idIn, importRunner, upload } from "../import-runner.ts";
import { files } from "../import-six-kinds.ts";
import type { SyncHarness } from "../sync-harness.ts";
import { askSix } from "./import-ask.ts";

const keys = {
  asset: "A",
  location: "L",
  meter: "M",
  part: "B",
  pm: "P",
  work_order: "W",
};
const steps = "  1. Isolate Ω\r\n\t2. 锁定  ";

/** One system refreshes each kind and omits one of each. Two single files then
 * bring a meter and its PM, with safety text awaiting a person's approval. */
export async function seedSix(h: SyncHarness) {
  const { id: site } = await h.createSite("SX Frit Works", []);
  await withActor(h.pool, h.admin, async (tx) => {
    const store = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Spares",
    });
    await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: store.id,
      name: "Blue",
    });
  });
  const api = importRunner(h, (await h.signIn(h.admin)).token, site);
  const noise = async () =>
    (
      await h.pool.query(`SELECT
 (SELECT count(*) FROM hum_event) AS events,
 (SELECT count(*) FROM notification) AS notices,
 (SELECT count(*) FROM mail_queue) AS mail,
 (SELECT count(*) FROM mail_delivery) AS deliveries`)
    ).rows;
  const quiet = await noise();
  const ask = await askSix(h, site, files(false));
  const { first } = ask;
  assert.equal(first.counts.new, 15);
  const id = (key: string) => idIn(first, key);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "work_order", id("W4"), { title: "Local check" }),
  );
  const newer = files(true).map((f) => ({
    ...f,
    sources: f.sources.map((s) => ({
      ...s,
      continues: first.id,
      continues_file: f.file_name,
    })),
  }));
  const batch = await api.load(...newer);
  assert.equal(batch.counts.refreshed, 6);
  assert.equal(batch.missing.length, 6);
  assert.deepEqual(
    batch.outcomes
      .filter((o) => o.result === "skipped")
      .map((o) => o.source_id)
      .sort(),
    ["P3", "W3", "W4"],
  );
  const meter = await api.load(
    upload(
      csv("counts.csv", [
        ["ID", "Name", "Asset", "Unit"],
        ["M7", "Trips", "Press revised", "trips"],
      ]),
      {
        kind: "meter",
        meter_kind: "counter",
        heads: { Name: "name", Asset: "asset", Unit: "unit" },
      },
    ),
  );
  const plan = await api.load(
    upload(
      csv("checks.csv", [
        ["ID", "Title", "Asset", "Meter", "Every", "Last", "Steps"],
        ["P7", "Check drive", "Press revised", "Trips", "250", "30", steps],
      ]),
      {
        kind: "pm",
        heads: {
          Title: "title",
          Asset: "asset",
          Meter: "meter",
          Every: "meter_interval",
          Last: "last_done_reading",
          Steps: "steps",
        },
      },
    ),
  );
  assert.deepEqual(await noise(), quiet);
  const waiting = idIn(plan, "P7");
  const counter = idIn(meter, "M7");
  const early = await api.call(
    "POST",
    `/api/sites/${site}/pms/${waiting}/switch-on`,
    {},
  );
  assert.equal(early.status, 409, JSON.stringify(early.body));
  assert.equal(refusalOf(early.body), "pm_procedures_unapproved");
  const {
    rows: [version],
  } = await h.pool.query(
    `SELECT v.id,v.digest FROM document d JOIN document_version v ON v.document_id=d.id WHERE d.pm_id=$1`,
    [id("P1")],
  );
  assert.ok(version);
  const approved = await api.call(
    "POST",
    `/api/document-versions/${version.id}/approve`,
    { digest: version.digest },
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const verify = async (pool: Pool) => {
    ask.quiet();
    const read = async (text: string, ...values: unknown[]) =>
      (await pool.query({ text, values, rowMode: "array" })).rows;
    assert.deepEqual(
      await read(
        `SELECT r.kind,r.record_id,m.record_id,m.hidden FROM import_batch_refresh r
 JOIN import_batch_missing m USING(batch_id,kind) WHERE r.batch_id=$1 ORDER BY r.kind`,
        batch.id,
      ),
      Object.entries(keys).map(([kind, key]) => [
        kind,
        id(`${key}1`),
        id(`${key}2`),
        false,
      ]),
    );
    assert.deepEqual(
      await read(
        `SELECT source->>'name', source->>'continues', source->>'continues_file'
 FROM import_batch b, jsonb_array_elements(b.sources) source WHERE b.id=$1 ORDER BY 1`,
        batch.id,
      ),
      newer
        .map((f) => f.file_name)
        .sort()
        .map((name) => [name, first.id, name]),
    );
    assert.deepEqual(
      await read(
        `SELECT on_hand::float,average_cost::float,stock_value::float FROM part_site_cost WHERE part_id=$1`,
        id("B1"),
      ),
      [[4, 2, 8]],
    );
    assert.deepEqual(
      await read(
        `SELECT i.source_id,w.id,w.asset_id,w.location_id,w.title,w.status
 FROM work_order_import i JOIN work_order w ON w.id=i.work_order_id WHERE i.site_id=$1 ORDER BY 1`,
        site,
      ),
      ["Repair revised", "Old", "Prior", "Local check", "Extra", "Replace"].map(
        (title, i) => {
          const key = `W${i + 1}`;
          return [
            key,
            i < 4 ? id(key) : idIn(batch, key),
            id("A1"),
            id("L1"),
            title,
            i === 2 ? "closed" : "approved",
          ];
        },
      ),
    );
    assert.deepEqual(
      await read(
        `SELECT id,switched_off FROM pm WHERE site_id=$1 ORDER BY id`,
        site,
      ),
      [id("P1"), id("P2"), id("P3"), idIn(batch, "P4"), waiting]
        .sort()
        .map((key) => [key, true]),
    );
    assert.deepEqual(
      await read(
        `SELECT p.id,p.asset_id,p.meter_id,m.asset_id,p.meter_interval::float,v.approved_at,
 d.safety,convert_from(part.data,'UTF8') FROM pm p JOIN meter m ON m.id=p.meter_id
 JOIN document d ON d.pm_id=p.id JOIN document_version v ON v.document_id=d.id
 JOIN document_part part ON part.version_id=v.id WHERE p.id=$1`,
        waiting,
      ),
      [[waiting, id("A1"), counter, id("A1"), 250, null, true, steps]],
    );
    assert.deepEqual(
      await read(
        `SELECT p.asset_id,p.interval_days,d.issued_version_id,v.approved_by,v.approved_at IS NOT NULL
 FROM pm p JOIN document d ON d.pm_id=p.id JOIN document_version v ON v.id=d.issued_version_id WHERE p.id=$1`,
        id("P1"),
      ),
      [[id("A1"), 14, version.id, h.admin, true]],
    );
  };
  return { verify, ask };
}
