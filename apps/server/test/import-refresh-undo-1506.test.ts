import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, readAuditTrail, updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { planRefreshUndo } from "../src/import-refresh-undo.ts";
import {
  callHeaders,
  conflictsBy,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Kind = "asset" | "location";
type Values = Record<string, unknown>;

const HEADS: Readonly<Record<string, ImportField>> = {
  Name: "name",
  Parent: "parent",
  Location: "location",
  Serial: "serial_number",
  Make: "make",
};
const PLACES = "ID,Name,Parent\nL1,Yard,\n";
const UNITS = "ID,Name,Location,Serial\nA1,Pump,L1,S1\nA2,Fan,L1,S2\n";

describe("undoing a refresh (#1506)", () => {
  let h: SyncHarness;
  let ada: Record<string, string>;
  let site: string;

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  beforeEach(async () => {
    site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
  });

  async function call(method: string, path: string, body?: Values) {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(ada),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Values };
  }
  async function ok(method: string, path: string, body?: Values) {
    const res = await call(method, path, body);
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
    return res.body;
  }
  const imports = () => `/api/sites/${site}/imports`;
  const undoOf = (batch: { id: string }) => `${imports()}/${batch.id}/undo`;

  async function load(csvs: Partial<Record<Kind, string>>) {
    const files = (["location", "asset"] as const).flatMap((kind) => {
      const csv = csvs[kind];
      if (csv === undefined) return [];
      const heads = csv.split("\n")[0]?.split(",") ?? [];
      const columns = heads.map((head) => HEADS[head] ?? null);
      return {
        file_name: `${kind}s.csv`,
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [{ kind, columns, identify: 0 }],
          },
        ],
      };
    });
    const { digest } = parseImportPreview(
      await ok("POST", `${imports()}/preview`, { files }),
    );
    return parseImportReport(
      await ok("POST", imports(), { files, id: randomUUID(), digest }),
    );
  }
  const idOf = (report: ImportReport, source: string): string => {
    const id = report.outcomes.find((o) => o.source_id === source)?.record_id;
    assert.ok(id, `${source} came in`);
    return id;
  };
  const look = async (batch: { id: string }): Promise<ImportUndo> =>
    parseImportUndo(await ok("GET", undoOf(batch)));
  async function undo(batch: { id: string }) {
    const plan = await look(batch);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    return parseImportReport(
      await ok("POST", undoOf(batch), { digest: plan.digest }),
    );
  }
  const rowOf = async (kind: Kind, id: string) =>
    (await h.pool.query(`SELECT * FROM ${kind} WHERE id = $1`, [id])).rows[0];
  async function move(id: string, to: string, under: string | null = null) {
    const { location_id, parent_id } = await rowOf("asset", id);
    return ok("POST", `/api/assets/${id}/move`, {
      from: { location_id, parent_id },
      to: { location_id: to, parent_id: under },
    });
  }
  const edit = (kind: Kind, id: string, changes: Values) =>
    ok("PATCH", `/api/${kind}s/${id}`, changes);
  const retire = (id: string) =>
    ok("POST", `/api/assets/${id}/retire`, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
  const add = async (kind: Kind, values: Values) => {
    const made = await ok("POST", `/api/sites/${site}/${kind}s`, values);
    const { id } = made[kind] as { id: string };
    return id;
  };
  /** The names of what stops an undo, by kind. */
  async function stops(batch: { id: string }) {
    const before = await everything();
    const plan = await look(batch);
    assert.ok(plan.state === "blocked", JSON.stringify(plan));
    const sent = await call("POST", undoOf(batch), { digest: "0" });
    assert.deepEqual([sent.status, sent.body.undo], [409, plan]);
    assert.deepEqual(await everything(), before);
    return plan.dependents.flatMap((d) =>
      d.records.map((r) => `${d.kind} ${r.name}`),
    );
  }
  /** Each record's own values, without the stamps every write moves. */
  const valuesOf = async (kind: Kind) =>
    (
      await h.pool.query(
        `SELECT to_jsonb(x) - ARRAY['version', 'field_versions', 'sync_seq',
           'sync_txid', 'updated_at', 'updated_by'] AS row
         FROM ${kind} x WHERE site_id = $1 AND deleted_at IS NULL ORDER BY id`,
        [site],
      )
    ).rows.map((r) => r.row);
  /** Every row an undo could write, for proving that it wrote none. */
  const everything = async () =>
    (
      await h.pool.query(
        `SELECT to_jsonb(x) AS row FROM asset x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM location x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch_kept x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM asset_event x WHERE site_id = $1
         UNION ALL SELECT jsonb_build_object('audit', count(*)) FROM audit_entry WHERE site_id = $1
         ORDER BY 1`,
        [site],
      )
    ).rows;
  const noise = () =>
    Promise.all(
      ["hum_event", "notification", "notification_item", "mail_queue"].map(
        (table) => count(h.pool, `SELECT count(*) AS n FROM ${table}`),
      ),
    );
  /** Waits until this many backends of this database are held up by another. */
  async function waiting(n = 1) {
    for (let i = 0; i < 400; i++) {
      const held = await count(
        h.pool,
        `SELECT count(*) AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (held >= n) return;
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.fail("nothing waited for a lock");
  }

  it("an edited pump in the new bay stops the whole undo by name; once it moves out, only the fan goes back", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const [yard, pump, fan] = [
      idOf(first, "L1"),
      idOf(first, "A1"),
      idOf(first, "A2"),
    ];
    const again = await load({
      location: `${PLACES}L2,Bay,\n`,
      asset: UNITS.replaceAll("L1", "L2"),
    });
    const bay = idOf(again, "L2");
    await edit("asset", pump, { name: "North pump" });

    assert.deepEqual(await stops(again), ["asset North pump"]);
    assert.equal((await rowOf("asset", fan)).location_id, bay);

    await move(pump, yard);
    const left = {
      kind: "asset" as const,
      id: pump,
      code: (await rowOf("asset", pump)).code,
      name: "North pump",
    };
    const plan = await look(again);
    assert.ok(plan.state === "ready");
    assert.deepEqual(
      [plan.removed, plan.refreshes],
      [1, { restored: 1, edited: [left] }],
    );
    const report = await undo(again);
    assert.deepEqual(report.refreshes, { restored: 1, edited: [left] });
    const [p, f] = [await rowOf("asset", pump), await rowOf("asset", fan)];
    assert.deepEqual([p.name, p.location_id], ["North pump", yard]);
    assert.deepEqual([f.name, f.location_id], ["Fan", yard]);
    assert.ok((await rowOf("location", bay)).deleted_at);
    // Sent again, it is as asked, and nothing more is written.
    const done = await everything();
    const twice = await call("POST", undoOf(again), { digest: plan.digest });
    assert.deepEqual([twice.status, twice.body], [200, report]);
    assert.deepEqual(await everything(), done);
  });

  it("puts back exactly what two refreshes in a row changed, newest first, and nothing else", async () => {
    const first = await load({
      location: "ID,Name,Parent\nL1,Yard,\nL2,Shed,L1\n",
      asset: UNITS,
    });
    const start = [await valuesOf("location"), await valuesOf("asset")];
    // A blank that was filled in, a value that was cleared, and a tree turned over.
    const second = await load({
      location: "ID,Name,Parent\nL2,Shed II,\nL1,Yard,L2\n",
      asset:
        "ID,Name,Location,Serial,Make\nA1,Pump II,L2,,Acme\nA2,Fan,L1,S2,\n",
    });
    const middle = [await valuesOf("location"), await valuesOf("asset")];
    const third = await load({
      asset: "ID,Name,Location,Serial\nA1,Pump III,L1,S9\nA2,Fan III,L2,S2\n",
    });
    assert.deepEqual(await look(second), {
      state: "later",
      first: { id: third.id, number: 3 },
    });
    const early = await call("POST", undoOf(second), { digest: "0" });
    assert.equal(early.status, 409);

    await undo(third);
    assert.deepEqual(
      [await valuesOf("location"), await valuesOf("asset")],
      middle,
    );
    const report = await undo(second);
    assert.deepEqual(report.refreshes, { restored: 3, edited: [] });
    assert.deepEqual(
      [await valuesOf("location"), await valuesOf("asset")],
      start,
    );
    await undo(first);
    assert.deepEqual(await valuesOf("asset"), []);
  });

  it("leaves a record alone that was edited since, even when the edit was put back, and a newer undo doesn't forget it", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const pump = idOf(first, "A1");
    const second = await load({ asset: UNITS.replace("Pump", "Pump II") });
    const third = await load({
      asset: UNITS.replace("Pump", "Pump III").replace("Fan", "Fan III"),
    });
    await edit("asset", pump, { name: "Mine" });
    await edit("asset", pump, { name: "Pump III" });
    for (const batch of [third, second]) {
      const before = await rowOf("asset", pump);
      const { refreshes } = await undo(batch);
      assert.deepEqual(
        refreshes?.edited.map((r) => r.id),
        [pump],
      );
      assert.deepEqual(await rowOf("asset", pump), before);
    }
    const again = await load({
      asset: `${UNITS.replace("Pump", "Pump IV")}A3,Saw,L1,\n`,
    });
    assert.equal(again.counts.skipped, 1);
  });

  describe("a record an undo had hidden", () => {
    const TREE =
      "ID,Name,Location,Parent\nA1,Frame,L1,\nA2,Pump,L1,A1\nA3,Fan,L1,\n";
    async function hidden() {
      const first = await load({ location: PLACES, asset: TREE });
      const [yard, frame, pump] = [
        idOf(first, "L1"),
        idOf(first, "A1"),
        idOf(first, "A2"),
      ];
      await edit("asset", frame, { name: "Frame by hand" });
      await retire(pump);
      await undo(first);
      return { yard, frame, pump };
    }
    const baseline = async (batch: { id: string }) =>
      (
        await h.pool.query(
          `SELECT record_id, before, undone_at::text, edited_by, edited_at::text
           FROM import_batch_refresh WHERE batch_id = $1 ORDER BY record_id`,
          [batch.id],
        )
      ).rows;

    it("goes back to hidden with its values, when it was hidden and its last edit, to the microsecond", async () => {
      const { frame } = await hidden();
      const start = [await valuesOf("location"), await valuesOf("asset")];
      const times = async () =>
        (
          await h.pool.query(
            "SELECT id, undone_at::text FROM asset WHERE site_id = $1 AND deleted_at IS NULL ORDER BY id",
            [site],
          )
        ).rows;
      const at = await times();
      const again = () => load({ location: PLACES, asset: TREE });
      const second = await again();
      const was = await baseline(second);
      const edited = was.find((r) => r.record_id === frame);
      assert.equal(edited.edited_by, "person");
      assert.ok(edited.edited_at && edited.undone_at);
      await undo(second);
      assert.deepEqual(
        [await valuesOf("location"), await valuesOf("asset")],
        start,
      );
      assert.deepEqual(await times(), at);
      // The next import reads the same edit, from the same moment.
      assert.deepEqual(await baseline(await again()), was);
    });

    it("goes back under a place that stayed hidden", async () => {
      const { yard, frame, pump } = await hidden();
      const start = await valuesOf("asset");
      const again = await load({
        location: "ID,Name,Parent\nL9,Dock,\n",
        asset: "ID,Name,Location,Parent\nA1,Frame,L9,\nA2,Pump,L9,A1\n",
      });
      assert.equal((await rowOf("asset", pump)).location_id, idOf(again, "L9"));
      await undo(again);
      assert.deepEqual(await valuesOf("asset"), start);
      assert.equal((await rowOf("asset", frame)).location_id, yard);
      // Nobody else can put anything in a hidden place.
      const refused = await call("POST", `/api/sites/${site}/assets`, {
        name: "Hose",
        location_id: yard,
      });
      assert.ok(refused.status >= 400);
    });

    it("stays while something made since is on it", async () => {
      await hidden();
      const again = await load({ location: PLACES, asset: TREE });
      const id = await add("asset", {
        name: "Gauge",
        location_id: idOf(again, "L1"),
        parent_id: idOf(again, "A1"),
      });
      assert.deepEqual(await stops(again), ["asset Gauge"]);
      await move(id, await add("location", { name: "Dock" }));
      await undo(again);
    });
  });

  it("a Retired asset it made goes along with the one above it, and frees the place it was in", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const again = await load({
      location: `${PLACES}L2,Bay,\n`,
      asset:
        "ID,Name,Location,Parent\nA1,Pump,L2,\nA2,Fan,L1,\nA3,Motor,L2,A1\nA4,Seal,L2,A3\n",
    });
    const [yard, motor, seal] = [
      idOf(first, "L1"),
      idOf(again, "A3"),
      idOf(again, "A4"),
    ];
    await retire(seal);
    const report = await undo(again);
    assert.deepEqual(
      report.kept.map((k) => [k.name, k.reason]),
      [
        ["Seal", "retired"],
        ["Motor", "linked"],
      ],
    );
    for (const id of [motor, seal]) {
      const row = await rowOf("asset", id);
      assert.ok(row.undone_at && !row.deleted_at);
      assert.equal(row.location_id, yard);
    }
    assert.ok((await rowOf("location", idOf(again, "L2"))).deleted_at);
  });

  describe("when Hum's tree can't take a record back, the undo names what stands there and writes nothing", () => {
    const PAIR = "ID,Name,Location,Parent\nA1,Frame,L1,\nA2,Pump,L1,A1\n";
    const TWO = "ID,Name,Parent\nL1,Yard,\nL2,Shed,\n";

    it("the asset it was under moved away, or retired", async () => {
      const first = await load({ location: TWO, asset: PAIR });
      const [yard, shed, frame, pump] = ["L1", "L2", "A1", "A2"].map((id) =>
        idOf(first, id),
      ) as [string, string, string, string];
      const again = await load({
        asset: "ID,Name,Location,Parent\nA1,Frame,L1,\nA2,Pump,L1,\n",
      });
      await move(frame, shed);
      assert.deepEqual(await stops(again), ["asset Frame"]);
      await move(frame, yard);
      await retire(frame);
      assert.deepEqual(await stops(again), ["asset Frame"]);
      await ok("POST", `/api/assets/${frame}/restore`, { reason: "Needed" });
      await undo(again);
      assert.equal((await rowOf("asset", pump)).parent_id, frame);
    });

    it("an asset put under it since would be left behind", async () => {
      const first = await load({ location: TWO, asset: PAIR });
      const again = await load({
        asset: PAIR.replaceAll("L1", "L2"),
      });
      const gauge = await add("asset", {
        name: "Gauge",
        location_id: idOf(first, "L2"),
        parent_id: idOf(first, "A2"),
      });
      assert.deepEqual(await stops(again), ["asset Gauge"]);
      await move(gauge, idOf(first, "L2"));
      await undo(again);
      assert.equal(
        (await rowOf("asset", idOf(first, "A2"))).location_id,
        idOf(first, "L1"),
      );
    });

    it("what it was under now sits under it, for assets and for locations", async () => {
      const first = await load({
        location: "ID,Name,Parent\nL1,Yard,\nL2,Shed,L1\n",
        asset: PAIR,
      });
      const [yard, shed, frame, pump] = ["L1", "L2", "A1", "A2"].map((id) =>
        idOf(first, id),
      ) as [string, string, string, string];
      const again = await load({
        location: TWO,
        asset: "ID,Name,Location,Parent\nA1,Frame,L1,\nA2,Pump,L1,\n",
      });
      await move(frame, yard, pump);
      await edit("location", yard, { parent_id: shed });
      assert.deepEqual(await stops(again), ["asset Frame", "location Yard"]);
      await move(frame, yard);
      await edit("location", yard, { parent_id: null });
      await undo(again);
      assert.equal((await rowOf("asset", pump)).parent_id, frame);
      assert.equal((await rowOf("location", shed)).parent_id, yard);
    });
  });

  describe("confirming", () => {
    async function ready() {
      const first = await load({ location: PLACES, asset: UNITS });
      const again = await load({
        location: `${PLACES}L2,Bay,\n`,
        asset: UNITS.replaceAll("L1", "L2").replace("Fan", "Fan II"),
      });
      const plan = await look(again);
      assert.ok(plan.state === "ready");
      return {
        again,
        send: () => call("POST", undoOf(again), { digest: plan.digest }),
        yard: idOf(first, "L1"),
        pump: idOf(first, "A1"),
        fan: idOf(first, "A2"),
      };
    }

    it("after someone edits what it would put back, it writes nothing and says what it would do now", async () => {
      const { again, send, yard, fan } = await ready();
      await move(fan, yard);
      const before = await everything();
      const sent = await send();
      assert.equal(sent.status, 409);
      const now = parseImportUndo(sent.body.undo);
      assert.ok(now.state === "ready");
      assert.deepEqual(
        now.refreshes?.edited.map((r) => r.id),
        [fan],
      );
      assert.deepEqual(await everything(), before);
      await undo(again);
      assert.equal((await rowOf("asset", fan)).name, "Fan II");
    });

    it("an edit under way finishes first, and wins", async () => {
      const { send, fan } = await ready();
      let sent: ReturnType<typeof send> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "asset", fan, { name: "Mine" });
        sent = send();
        await waiting();
      });
      const answer = await sent;
      assert.equal(answer?.status, 409);
      assert.equal(parseImportUndo(answer.body.undo).state, "blocked");
      assert.equal((await rowOf("asset", fan)).name, "Mine");
    });

    it("an edit sent while it writes waits, lands on the record put back and stays; sent twice, it undoes once", async () => {
      const { send, yard, pump, fan } = await ready();
      const client = await h.pool.connect();
      let all: Promise<unknown[]>;
      try {
        await client.query("BEGIN");
        // Stops the undo once it holds its records and has written some.
        await client.query("LOCK TABLE import_batch_kept IN SHARE MODE");
        const both = [send(), send()];
        await waiting(2);
        all = Promise.all([
          ...both,
          edit("asset", fan, { serial_number: "S-new" }),
        ]);
        await waiting(3);
      } finally {
        await client.query("COMMIT");
        client.release();
      }
      const [one, two] = (await all) as { status: number; body: Values }[];
      assert.equal(one?.status, 200, JSON.stringify(one?.body));
      assert.deepEqual(two, one);
      const row = await rowOf("asset", fan);
      assert.deepEqual(
        [row.name, row.serial_number, row.location_id],
        ["Fan", "S-new", yard],
      );
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM asset_event WHERE asset_id = $1",
          [pump],
        ),
        2,
      );
    });

    it("a rename of the place it goes back to never deadlocks with it", async () => {
      const { send, yard, pump } = await ready();
      const [sent] = await Promise.all([
        send(),
        ...Array.from({ length: 4 }, (_, i) =>
          edit("location", yard, { name: `Yard ${i}` }),
        ),
      ]);
      assert.equal(sent.status, 200, JSON.stringify(sent.body));
      assert.equal((await rowOf("asset", pump)).location_id, yard);
    });

    it("a failure half-way puts everything back, and says nothing to anyone", async () => {
      const { send } = await ready();
      const before = await everything();
      const quiet = await noise();
      // By now every record is put back and the new location is gone.
      await h.pool.query(`CREATE FUNCTION fail_1506() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'out of disk'; END $$`);
      await h.pool.query(`CREATE TRIGGER fail_1506 BEFORE UPDATE ON import_batch
        FOR EACH ROW EXECUTE FUNCTION fail_1506()`);
      try {
        assert.equal((await send().catch(() => null))?.status ?? 500, 500);
      } finally {
        await h.pool.query("DROP TRIGGER fail_1506 ON import_batch");
        await h.pool.query("DROP FUNCTION fail_1506()");
      }
      assert.deepEqual(await everything(), before);
      assert.deepEqual(await noise(), quiet);
      assert.equal((await send()).status, 200);
    });
  });

  it("is quiet, moves each version on, and the trail and the asset's history name the person and the import", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const again = await load({
      location: `${PLACES}L2,Bay,\n`,
      asset: UNITS.replace("Pump,L1", "Pump II,L2"),
    });
    const [yard, bay, pump] = [
      idOf(first, "L1"),
      idOf(again, "L2"),
      idOf(first, "A1"),
    ];
    const was = await rowOf("asset", pump);
    const quiet = await noise();
    await undo(again);
    assert.deepEqual(await noise(), quiet);

    const row = await rowOf("asset", pump);
    assert.equal(row.version, was.version + 1);
    assert.deepEqual(row.field_versions, {
      ...was.field_versions,
      name: row.version,
      location_id: row.version,
    });
    const entry = (await readAuditTrail(h.pool, "asset", pump)).at(-1);
    const { rows } = await h.pool.query(
      `SELECT source, source_id, source_name, source_by_name, actor_role, created_by
       FROM audit_entry WHERE id = $1`,
      [entry?.id],
    );
    assert.deepEqual(rows, [
      {
        source: "import",
        source_id: again.id,
        source_name: "locations.csv, assets.csv",
        source_by_name: "Ada Admin",
        actor_role: "Admin",
        created_by: h.admin,
      },
    ]);
    const moves = await h.pool.query(
      `SELECT kind, from_location_id, to_location_id, actor_name FROM asset_event
       WHERE asset_id = $1 ORDER BY sync_seq`,
      [pump],
    );
    const by = { kind: "move", actor_name: "Ada Admin" };
    assert.deepEqual(moves.rows, [
      { ...by, from_location_id: yard, to_location_id: bay },
      { ...by, from_location_id: bay, to_location_id: yard },
    ]);
  });

  it("a phone that was offline throughout: a clash goes to a person even though the value is back, and the rest applies", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const [pump, fan] = [idOf(first, "A1"), idOf(first, "A2")];
    const tess = await h.person("Tess Tech");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: tess,
        roles: ["Manager"],
      }),
    );
    const phone = await h.device(tess, randomUUID());
    await phone.engine.syncUntilDrained();
    phone.store.update("asset", pump, { serial_number: "S-phone" });
    phone.store.update("asset", fan, { model: "QF-9" });

    const again = await load({
      location: `${PLACES}L2,Bay,\n`,
      asset: `${UNITS.replace("S1", "S-file")}A3,Saw,L2,\n`,
    });
    await undo(again);
    assert.equal((await rowOf("asset", pump)).serial_number, "S1");
    await phone.engine.syncUntilDrained();
    assert.equal((await rowOf("asset", pump)).serial_number, "S1");
    assert.equal((await rowOf("asset", fan)).model, "QF-9");
    const held = await h.pool.query(
      `SELECT record_id, field, client_value, server_value, status
       FROM sync_conflict WHERE id = ANY ($1::uuid[])`,
      [await conflictsBy(h.pool, tess)],
    );
    assert.deepEqual(held.rows, [
      {
        record_id: pump,
        field: "serial_number",
        client_value: "S-phone",
        server_value: "S1",
        status: "open",
      },
    ]);
    const names = phone.store
      .records("asset")
      .filter((r) => !r.data.deleted_at)
      .map((r) => r.data.name);
    assert.deepEqual(names.sort(), ["Fan", "Pump"]);
  });

  it("isn't offered once Hum itself was restored", async () => {
    await load({ location: PLACES, asset: UNITS });
    const again = await load({ asset: UNITS.replace("Pump", "Pump II") });
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const before = await everything();
    assert.deepEqual(await look(again), { state: "unavailable" });
    const sent = await call("POST", undoOf(again), { digest: "0" });
    assert.deepEqual(
      [sent.status, sent.body.undo],
      [409, { state: "unavailable" }],
    );
    assert.deepEqual(await everything(), before);
  });
});

it("can't be planned when a record, or a place it had, isn't there to put back", () => {
  const pump = {
    kind: "asset",
    id: "pump",
    parent_id: null,
    location_id: "yard",
    retired: false,
    undone: false,
  } as const;
  const was = {
    kind: "asset",
    id: "pump",
    values: { location: "dock" },
    undone_at: null,
    edited: false,
  } as const;
  const none = new Set<string>();
  assert.equal(planRefreshUndo([was], [], none), null);
  assert.equal(planRefreshUndo([was], [pump], none), null);
  assert.equal(
    planRefreshUndo(
      [{ ...was, values: {} }],
      [{ ...pump, undone: true }],
      none,
    ),
    null,
  );
});
