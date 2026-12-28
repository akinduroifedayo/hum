import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, readAuditTrail, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  type ImportField,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { httpTransport, SyncEngine } from "@hum/sync/device";
import {
  assetsOf,
  commandAsset,
  editAssets,
} from "../../mobile/src/assets/store.ts";
import { notAppliedChoices } from "../../mobile/src/inbox/model.ts";
import { createApp } from "../src/app.ts";
import { planRefreshUndo } from "../src/import-refresh-undo.ts";
import { takingSuggestions } from "./import-answers.ts";
import { restoreInto } from "./restore-into.ts";
import {
  callHeaders,
  conflictsBy,
  count,
  type SyncHarness,
  services,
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

  const answers = takingSuggestions((body) =>
    call("POST", `${imports()}/preview`, body),
  );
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
    const seen = await answers.preview({ files });
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const { digest } = parseImportPreview(seen.body);
    return parseImportReport(
      await ok("POST", imports(), {
        ...answers.sent({ files }),
        id: randomUUID(),
        digest,
      }),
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

    it("asks again if a listed edit changes name, then replays the confirmed plan", async () => {
      const { again, yard, fan } = await ready();
      await move(fan, yard);
      const old = await look(again);
      assert.ok(old.state === "ready");
      await edit("asset", fan, { name: "North fan" });
      const before = await everything();
      const send = (digest: string) => call("POST", undoOf(again), { digest });
      const stale = await send(old.digest);
      assert.equal(stale.status, 409);
      assert.deepEqual(await everything(), before);
      const now = parseImportUndo(stale.body.undo);
      assert.ok(now.state === "ready");
      assert.notEqual(now.digest, old.digest);
      assert.deepEqual(now, await look(again));
      assert.equal(now.refreshes?.edited[0]?.name, "North fan");
      const confirmed = await send(now.digest);
      assert.equal(confirmed.status, 200);
      assert.deepEqual(confirmed.body.refreshes, now.refreshes);
      const done = await everything();
      assert.deepEqual(await send(now.digest), confirmed);
      assert.deepEqual(await everything(), done);
      assert.deepEqual(
        await ok("GET", `${imports()}/${again.id}`),
        confirmed.body,
      );
    });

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

  describe("a move a phone made with no signal", () => {
    const TO_BAY = {
      location: `${PLACES}L2,Bay,\n`,
      asset: UNITS.replaceAll("L1", "L2"),
    };
    const PLACED = ["location_id", "parent_id"] as const;

    async function ready() {
      const first = await load({ location: PLACES, asset: UNITS });
      const dock = await add("location", { name: "Dock" });
      const tess = await h.person(`Tess ${randomUUID().slice(0, 8)}`);
      const member = await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: tess,
          roles: ["Manager"],
        }),
      );
      const phone = await h.device(tess, randomUUID());
      await phone.engine.syncUntilDrained();
      const [yard, pump, fan] = [
        idOf(first, "L1"),
        idOf(first, "A1"),
        idOf(first, "A2"),
      ];
      return { member, phone, tess, yard, dock, pump, fan };
    }
    type Phone = Awaited<ReturnType<typeof ready>>["phone"];

    /** Moves it on the phone from where the phone shows it, as the Assets tab does. */
    function moveOn(
      phone: Phone,
      id: string,
      location_id: string,
      parent_id: string | null = null,
    ) {
      const at = assetsOf(phone.store, site).find((a) => a.id === id);
      assert.ok(at);
      const said = commandAsset(phone.store, site, id, {
        kind: "move",
        from: { location_id: at.location_id, parent_id: at.parent_id },
        to: { location_id, parent_id },
      });
      assert.deepEqual(said, { ok: true });
    }
    const placeOf = async (id: string) => {
      const { location_id, parent_id } = await rowOf("asset", id);
      return [location_id, parent_id];
    };
    const movesOf = async (id: string) =>
      (
        await h.pool.query(
          "SELECT kind, to_location_id, created_by FROM asset_event WHERE asset_id = $1 ORDER BY sync_seq",
          [id],
        )
      ).rows;
    /** What the phone's Conflict Inbox holds for it, and what a person may do there. */
    const inbox = (phone: Phone, id: string) =>
      phone.store
        .notApplied()
        .filter((r) => r.change.record_id === id)
        .map((r) => [r.reason, r.detail, notAppliedChoices(r)]);
    const MOVED = [["invalid", "asset_moved", { correct: false }]];

    it("made before a refresh and its undo: the asset is back where the phone saw it, and a person still decides", async () => {
      const { phone, tess, yard, dock, pump, fan } = await ready();
      moveOn(phone, pump, dock);
      phone.store.update("asset", fan, { model: "QF-9" });
      phone.restart();
      await undo(await load(TO_BAY));
      const history = await movesOf(pump);

      await phone.engine.syncUntilDrained();
      assert.deepEqual(await placeOf(pump), [yard, null]);
      assert.deepEqual(await movesOf(pump), history);
      assert.deepEqual(inbox(phone, pump), MOVED);
      assert.equal(phone.store.recordSyncState("asset", pump), "needs_review");
      // It is shown where Hum has it, and what else was queued still applies.
      const shown = assetsOf(phone.store, site).find((a) => a.id === pump);
      assert.equal(shown?.location_id, yard);
      assert.equal((await rowOf("asset", fan)).model, "QF-9");

      // Move it again, from what the phone shows now: that is a new decision.
      const [refusal] = phone.store.notApplied();
      assert.ok(refusal);
      moveOn(phone, pump, dock);
      phone.store.discard(refusal.change.change_id);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(await placeOf(pump), [dock, null]);
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(phone.store.outbox(), []);
      assert.deepEqual((await movesOf(pump)).slice(history.length), [
        { kind: "move", to_location_id: dock, created_by: tess },
      ]);
    });

    it("discarded instead, nothing is written and the asset stays", async () => {
      const { phone, yard, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      await undo(await load(TO_BAY));
      await phone.engine.syncUntilDrained();
      const row = await rowOf("asset", pump);
      const [refusal] = phone.store.notApplied();
      assert.ok(refusal);
      // A refused command is never sent again as it was.
      assert.throws(() => phone.store.resend(refusal.change.change_id, {}));
      phone.store.discard(refusal.change.change_id);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.outbox(), []);
      assert.deepEqual(await rowOf("asset", pump), row);
      assert.equal(row.location_id, yard);
    });

    it("sent between the refresh and its undo it is refused, and the undo still puts the asset back", async () => {
      const { phone, yard, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      const again = await load(TO_BAY);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), MOVED);
      assert.deepEqual(await placeOf(pump), [idOf(again, "L2"), null]);
      const report = await undo(again);
      assert.equal(report.refreshes?.restored, 2);
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    it("sent before the undo, by a phone that saw the refresh, it applies, and the undo leaves the asset there", async () => {
      const { phone, yard, dock, pump, fan } = await ready();
      const again = await load(TO_BAY);
      await phone.engine.syncUntilDrained();
      moveOn(phone, pump, dock);
      await phone.engine.syncUntilDrained();
      const report = await undo(again);
      assert.deepEqual(
        report.refreshes?.edited.map((r) => r.id),
        [pump],
      );
      assert.deepEqual(await placeOf(pump), [dock, null]);
      assert.deepEqual(await placeOf(fan), [yard, null]);
    });

    it("made by a phone that saw the refresh, but not its undo, goes to a person", async () => {
      const { phone, yard, dock, pump } = await ready();
      const again = await load(TO_BAY);
      await phone.engine.syncUntilDrained();
      moveOn(phone, pump, dock);
      await undo(again);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), MOVED);
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    it("racing the undo, one of them wins whole", async () => {
      for (const undoFirst of [true, false]) {
        site = (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
        const { phone, yard, dock, pump } = await ready();
        const again = await load(TO_BAY);
        await phone.engine.syncUntilDrained();
        moveOn(phone, pump, dock);
        const plan = await look(again);
        assert.ok(plan.state === "ready");
        const undoing = () =>
          call("POST", undoOf(again), { digest: plan.digest });
        const client = await h.pool.connect();
        let answer: ReturnType<typeof call>;
        let pushed: Promise<unknown>;
        try {
          await client.query("BEGIN");
          // Both take this lock first, and get it in the order they asked.
          await client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
            [site],
          );
          if (undoFirst) {
            answer = undoing();
            await waiting(1);
            pushed = phone.engine.syncUntilDrained();
          } else {
            pushed = phone.engine.syncUntilDrained();
            await waiting(1);
            answer = undoing();
          }
          await waiting(2);
        } finally {
          await client.query("COMMIT");
          client.release();
        }
        const { status } = await answer;
        await pushed;
        assert.equal(status, undoFirst ? 200 : 409);
        assert.deepEqual(await placeOf(pump), [undoFirst ? yard : dock, null]);
        assert.deepEqual(inbox(phone, pump), undoFirst ? MOVED : []);
      }
    });

    it("to where Hum already has it agrees with Hum, however it got there", async () => {
      const { phone, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      await undo(await load(TO_BAY));
      await move(pump, dock);
      const history = await movesOf(pump);
      const { version } = await rowOf("asset", pump);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(phone.store.outbox(), []);
      assert.equal((await rowOf("asset", pump)).version, version);
      assert.deepEqual(await movesOf(pump), history);
    });

    it("sent twice because the answer was lost, it applies once, also after a refresh and its undo", async () => {
      const { phone, yard, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      phone.store.queueSaved();
      const [entry] = phone.store.outbox();
      assert.ok(entry);
      const changes = [entry.change];
      const { receipts } = await phone.transport.push({ changes });
      assert.equal(receipts[0]?.outcome, "applied");
      await move(pump, yard);
      await undo(await load(TO_BAY));
      // The phone never heard: it asks again, and hears what was decided then.
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(phone.store.outbox(), []);
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    it("isn't held up by changes to anything but its place", async () => {
      const { phone, dock, pump, fan, yard } = await ready();
      moveOn(phone, pump, dock);
      moveOn(phone, fan, dock);
      await edit("asset", pump, { name: "North pump" });
      await edit("location", yard, { name: "Old yard" });
      await undo(
        await load({ asset: UNITS.replace("Fan,L1,S2", "Fan II,L1,S9") }),
      );
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      for (const id of [pump, fan])
        assert.deepEqual(await placeOf(id), [dock, null]);
    });

    it("isn't held up by the phone's own moves before it, its own or its parent's", async () => {
      const { phone, yard, dock, pump, fan } = await ready();
      moveOn(phone, fan, yard, pump);
      moveOn(phone, pump, dock);
      moveOn(phone, fan, dock);
      moveOn(phone, pump, yard);
      // Somebody else's change to another detail arrives among them.
      for (const id of [pump, fan]) await edit("asset", id, { make: "Oslo" });
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(await placeOf(fan), [dock, null]);
      assert.deepEqual(await placeOf(pump), [yard, null]);

      // Answered but not yet pulled, the next one is still the phone's own.
      moveOn(phone, pump, dock);
      await phone.engine.push();
      moveOn(phone, pump, yard);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    it("of one person's other phone is somebody else's move", async () => {
      const { phone, tess, yard, dock, pump } = await ready();
      const other = await h.device(tess, randomUUID());
      await other.engine.syncUntilDrained();
      moveOn(phone, pump, dock);
      for (const to of [dock, yard]) {
        moveOn(other, pump, to);
        await other.engine.syncUntilDrained();
      }
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), MOVED);
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    it("of an asset made on the phone, before Hum has it, applies", async () => {
      const { phone, yard, dock } = await ready();
      const made = editAssets(phone.store, site, {
        kind: "add",
        input: {
          name: "Hose",
          location_id: yard,
          parent_id: null,
          asset_type_id: null,
          make: null,
          model: null,
          serial_number: null,
          installed_on: null,
          field_values: {},
        },
      });
      assert.ok(made.ok);
      moveOn(phone, made.id, dock);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(phone.store.notApplied(), []);
      assert.deepEqual(await placeOf(made.id), [dock, null]);
    });

    it("of an asset that went along with its parent goes to a person", async () => {
      const { phone, yard, dock, pump, fan } = await ready();
      await move(fan, yard, pump);
      await phone.engine.syncUntilDrained();
      moveOn(phone, fan, dock);
      const bay = await add("location", { name: "Bay" });
      await move(pump, bay);
      await move(pump, yard);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, fan), MOVED);
      assert.deepEqual(await placeOf(fan), [yard, pump]);
    });

    it("leaves the edited pump in the new bay when the whole undo is refused", async () => {
      const { phone, dock, pump, fan } = await ready();
      for (const id of [pump, fan]) moveOn(phone, id, dock);
      const again = await load(TO_BAY);
      const bay = idOf(again, "L2");
      await edit("asset", pump, { name: "North pump" });
      assert.deepEqual(await stops(again), ["asset North pump"]);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(await stops(again), ["asset North pump"]);
      for (const id of [pump, fan]) {
        assert.deepEqual(inbox(phone, id), MOVED);
        assert.deepEqual(await placeOf(id), [bay, null]);
      }
    });

    it("still needs the right to move, at the moment it arrives", async () => {
      const { member, phone, yard, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", String(member.id), {
          roles: ["Technician"],
        }),
      );
      await undo(await load(TO_BAY));
      await phone.engine.syncUntilDrained();
      assert.deepEqual(
        inbox(phone, pump).map(([reason]) => reason),
        ["not_allowed"],
      );
      assert.deepEqual(await placeOf(pump), [yard, null]);
    });

    /** Reopen the SQLite state the version-only app left, including its cursor. */
    function upgrade(phone: Phone) {
      phone.store.close();
      const db = new DatabaseSync(phone.dbPath);
      db.exec(`DELETE FROM sync_meta WHERE key LIKE 'move:%';
        UPDATE outbox SET change = json_remove(change, '$.move_origin', '$.queued_install')`);
      db.close();
      phone.restart();
    }

    it("upgrades an unconfirmed move and the next one on that phone without losing the receipt", async () => {
      const { phone, yard, dock, pump } = await ready();
      moveOn(phone, pump, dock);
      const [first] = phone.store.outbox();
      assert.ok(first);
      const { move_origin, ...old } = first.change;
      assert.ok(move_origin);
      const { receipts } = await phone.transport.push({ changes: [old] });
      assert.equal(receipts[0]?.outcome, "applied");
      moveOn(phone, pump, yard);
      upgrade(phone);
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), []);
      assert.deepEqual(await placeOf(pump), [yard, null]);
      assert.deepEqual(
        (await movesOf(pump)).map((m) => m.to_location_id),
        [dock, yard],
      );
    });

    // Rotate the shared install only after the ordinary upgrade control.
    it("keeps to the same rule once Hum was restored, on what the restored Hum holds", async () => {
      const { phone, yard, dock, pump, fan } = await ready();
      const valve = await add("asset", { name: "Valve", location_id: yard });
      await phone.engine.syncUntilDrained();
      for (const id of [pump, fan, valve]) moveOn(phone, id, dock);
      await undo(
        await load({ ...TO_BAY, asset: UNITS.replace("Pump,L1", "Pump,L2") }),
      );
      await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
      // The phone downloads the site again first, which leaves its queue alone.
      await phone.engine.pull();
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), MOVED);
      assert.deepEqual(await placeOf(pump), [yard, null]);
      for (const id of [fan, valve])
        assert.deepEqual(await placeOf(id), [dock, null]);
      assert.equal(phone.store.notApplied().length, 1);
    });

    it("a new permission view on the same install still lets a Planner move", async () => {
      const { member, phone, dock, pump } = await ready();
      const cursor = phone.store.cursors()[site];
      moveOn(phone, pump, dock);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", String(member.id), {
          roles: ["Planner"],
        }),
      );
      assert.ok(await phone.engine.pull());
      assert.notEqual(
        phone.store.cursors()[site]?.split(":")[0],
        cursor?.split(":")[0],
      );
      await phone.engine.syncUntilDrained();
      assert.deepEqual(inbox(phone, pump), []);
      assert.deepEqual(await placeOf(pump), [dock, null]);
    });

    for (const [order, client] of [
      ["pull v1", "current"],
      ["pull v3", "current"],
      ["restore before enqueue", "current"],
      ["catch up after pull", "current"],
      ["push first", "current"],
      ["pull v3", "upgrade"],
      ["push first", "upgrade"],
      ["pull v3", "upgrade during redownload"],
      ["pull v3", "upgrade after redownload"],
    ] as const) {
      it(`restored Yard, ${order}, ${client}: a move from the lost v3 needs a decision`, async (t) => {
        const { phone, yard, dock, pump, fan, tess } = await ready();
        const original = h;
        const restored = await freshDatabase();
        t.after(async () => {
          h = original;
          await restored.close();
        });
        assert.equal((await rowOf("asset", pump)).version, 1);
        await restoreInto(h.pool, restored.pool);
        await undo(await load(TO_BAY));
        await phone.engine.syncUntilDrained();
        const rotate = () =>
          restored.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
        if (order === "restore before enqueue") await rotate();
        moveOn(phone, pump, dock);
        phone.store.update("asset", fan, { model: "QF-9" });
        if (client === "upgrade during redownload")
          phone.store.startRedownload(site);
        const upgraded =
          client === "upgrade" || client === "upgrade during redownload";
        if (upgraded) upgrade(phone);
        const [queued] = phone.store.outbox();
        assert.ok(queued);
        assert.equal(queued.change.base.location_id, 3);
        if (upgraded)
          assert.equal(
            queued.change.move_origin,
            phone.store.cursors()[site] ?? "unknown",
          );
        else
          assert.equal(
            queued.change.move_origin,
            (await h.pool.query("SELECT id FROM sync_epoch")).rows[0].id,
          );

        if (order !== "restore before enqueue") await rotate();
        const app = createApp({
          checkDatabase: async () => ({ version: "test" }),
          services: services(restored.appPool),
        });
        h = { ...original, pool: restored.pool, app };
        const transport = httpTransport({
          baseUrl: "http://restored.test",
          token: () => phone.token,
          fetch: async (url, init) => app.request(url, init),
        });
        let engine = new SyncEngine(phone.store, transport);
        assert.equal((await rowOf("asset", pump)).version, 1);
        if (order === "pull v1" || order === "catch up after pull")
          assert.ok(await engine.pull());
        if (order !== "pull v1") {
          await move(pump, dock);
          await move(pump, yard);
          assert.equal(
            (await rowOf("asset", pump)).field_versions.location_id,
            3,
          );
        }
        if (order === "pull v3") assert.ok(await engine.pull());
        assert.deepEqual(phone.store.outbox()[0]?.change, queued.change);
        const history = await movesOf(pump);
        if (client === "upgrade after redownload") {
          // The old app already replaced its cursor. It kept the move's
          // versions but has no record of the install they came from.
          upgrade(phone);
          engine = new SyncEngine(phone.store, transport);
          assert.equal(
            phone.store.outbox()[0]?.change.move_origin,
            phone.store.cursors()[site],
          );
        }
        await engine.syncUntilDrained();
        assert.deepEqual(inbox(phone, pump), MOVED);
        assert.deepEqual(await placeOf(pump), [yard, null]);
        assert.deepEqual(await movesOf(pump), history);
        // The unrelated queued field also came from the lost history.
        assert.equal((await rowOf("asset", fan)).model, null);
        assert.deepEqual(
          (
            await h.pool.query(
              "SELECT client_value FROM sync_conflict WHERE record_id=$1 AND field='model' AND status='open'",
              [fan],
            )
          ).rows,
          [{ client_value: "QF-9" }],
        );

        if (client === "upgrade after redownload") {
          const { move_origin, ...legacy } = queued.change;
          assert.ok(move_origin);
          const inherited = { ...legacy, change_id: randomUUID() };
          delete inherited.queued_install;
          await assert.rejects(transport.push({ changes: [inherited] }), {
            status: 409,
            error: "phone_update_required",
          });
          const reply = await transport.push({
            changes: [{ ...inherited, queued_install: null }],
          });
          const [receipt] = reply.receipts;
          assert.ok(receipt?.outcome === "refused");
          assert.equal(receipt.detail, "asset_moved");
        }

        // From the restored copy Tess decides again. A lost refusal
        // still replays, and a different move to the same target agrees.
        moveOn(phone, pump, dock);
        phone.store.discard(queued.change.change_id);
        await engine.syncUntilDrained();
        assert.deepEqual(inbox(phone, pump), []);
        const { receipts } = await transport.push({
          changes: [
            queued.change,
            { queued_install: null, ...queued.change, change_id: randomUUID() },
          ],
        });
        assert.equal(receipts[0]?.replayed, true);
        assert.equal(receipts[0]?.outcome, "refused");
        assert.equal(receipts[1]?.outcome, "applied");
        assert.deepEqual((await movesOf(pump)).slice(history.length), [
          { kind: "move", to_location_id: dock, created_by: tess },
        ]);
      });
    }

    it("names the versions it saw, and one that names none is judged by its place alone", async () => {
      const { phone, yard, dock, pump, fan } = await ready();
      await undo(await load(TO_BAY));
      await phone.engine.syncUntilDrained();
      moveOn(phone, pump, dock);
      const [entry] = phone.store.outbox();
      assert.ok(entry);
      const seen = (await rowOf("asset", pump)).field_versions;
      assert.deepEqual(entry.change.base, {
        location_id: seen.location_id,
        parent_id: seen.parent_id ?? 0,
      });
      // An old client with no pull identity: Hum only has the supplied
      // versions and, for base: {}, the place in the command.
      const { move_origin, ...legacy } = entry.change;
      assert.ok(move_origin);
      const push = async (base: Record<string, number>, from = yard) => {
        const { receipts } = await phone.transport.push({
          changes: [
            {
              ...legacy,
              change_id: randomUUID(),
              record_id: fan,
              base,
              fields: {
                kind: "move",
                from: { location_id: from, parent_id: null },
                to: { location_id: dock, parent_id: null },
              },
            },
          ],
        });
        const [r] = receipts;
        return r?.outcome === "refused" ? r.detail : r?.outcome;
      };
      for (const field of PLACED)
        assert.equal(
          await push({ [field]: 0 }),
          field === "location_id" ? "asset_moved" : "applied",
        );
      await move(fan, yard);
      assert.equal(
        await push({ location_id: 99, parent_id: 99 }),
        "asset_moved",
      );
      assert.equal(await push({}, dock), "asset_moved");
      assert.equal(await push({}), "applied");
    });
  });

  it("doesn't blame a restore when a refreshed record is missing", async () => {
    await load({ location: PLACES, asset: UNITS });
    const batch = await load({ asset: UNITS.replace("Pump", "Pump II") });
    // A refresh with no live counterpart, without deleting a fixture record.
    await withActor(h.pool, h.admin, async (tx) => {
      await tx.client.query(
        `INSERT INTO import_batch_refresh (site_id,batch_id,record_id,kind,before)
         VALUES ($1,$2,gen_random_uuid(),'asset','{"name":"Missing pump"}')`,
        [site, batch.id],
      );
    });
    const report = parseImportReport(
      await ok("GET", `${imports()}/${batch.id}`),
    );
    assert.equal(report.before_restore, undefined);
    assert.deepEqual(await look(batch), { state: "unavailable" });
    const sent = await call("POST", undoOf(batch), { digest: "0" });
    assert.deepEqual(
      [sent.status, sent.body.undo],
      [409, { state: "unavailable" }],
    );
  });

  it("protects create-only and refreshed imports across a restore, even with a later import", async () => {
    const first = await load({ location: PLACES, asset: UNITS });
    const again = await load({ asset: UNITS.replace("Pump", "Pump II") });
    const report = async (batch: ImportReport) =>
      parseImportReport(await ok("GET", `${imports()}/${batch.id}`));
    const newer = await load({ location: "ID,Name,Parent\nL3,Mill,\n" });
    await undo(newer);
    const mixed = await load({
      asset: `${UNITS.replace("Fan", "Fan II")}A3,Press,L1,S3\n`,
    });
    const pending = await look(mixed);
    assert.ok(pending.state === "ready");
    assert.equal(pending.removed, 1);
    assert.equal(pending.refreshes?.restored, 2);
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const refused = { state: "unavailable", before_restore: true };
    assert.deepEqual(await look(mixed), refused);
    const stale = await call("POST", undoOf(mixed), { digest: pending.digest });
    assert.deepEqual([stale.status, stale.body.undo], [409, refused]);
    assert.deepEqual(await look(again), refused);
    const later = await load({ location: "ID,Name,Parent\nL4,Hall,\n" });
    assert.equal((await look(later)).state, "ready");
    assert.deepEqual(await look(newer), { state: "undone" });
    const undone = await report(newer);
    assert.ok(undone.undone);
    assert.equal(undone.before_restore, undefined);
    const before = await everything();
    for (const batch of [first, again, mixed]) {
      const restored = await report(batch);
      assert.equal(restored.before_restore, true);
      assert.equal(restored.undo_first, null);
      assert.deepEqual(await look(batch), refused);
      const sent = await call("POST", undoOf(batch), { digest: "0" });
      assert.deepEqual([sent.status, sent.body.undo], [409, refused]);
    }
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
