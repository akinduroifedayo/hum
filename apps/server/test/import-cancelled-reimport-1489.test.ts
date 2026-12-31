import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { takingSuggestions } from "./import-answers.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A Cancelled order an undo kept comes back when its file is imported again
// (#1489; Import rules 2, 3, 15, 16 and 17): the same order, as Hum has it,
// through the routes and the real triggers.

type Body = Record<string, unknown>;

const FIELDS: Partial<Record<ImportKind, Record<string, ImportField>>> = {
  location: { Name: "name" },
  asset: { Name: "name", At: "location" },
  work_order: { Title: "name", Asset: "asset", Hours: "estimated_hours" },
};
const PLACES = ["ID,Name", "L1,Bay"];
const MACHINES = ["ID,Name,At", "A1,Mill,L1"];
const WORK = ["ID,Title,Asset", "X1,Paint,A1", "X2,Oil,A1"];

function file(name: string, kind: ImportKind, lines: string[], says: Body) {
  const heads = lines[0]?.split(",") ?? [];
  const mapping: ImportMapping = {
    kind,
    columns: heads.map((head) => FIELDS[kind]?.[head] ?? null),
    identify: heads.indexOf("ID"),
    ...(kind === "work_order" && {
      blanks: {
        status: "approved",
        priority: "normal",
        work_type: "corrective",
      },
    }),
  };
  return {
    file_name: name,
    file: Buffer.from(lines.join("\n")).toString("base64"),
    sources: [{ sheet: null, header_row: 1, mappings: [mapping], ...says }],
  };
}
const plant = (work = WORK, says: Body = {}) => [
  file("places.csv", "location", PLACES, says),
  file("machines.csv", "asset", MACHINES, says),
  file("work.csv", "work_order", work, says),
];

describe("importing a kept Cancelled order again (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let importer: string;
  let planner: string;
  let ada: Record<string, string>;
  let n = 0;

  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h.close());
  beforeEach(async () => {
    importer = await h.person(`Importer ${++n}`);
    planner = await h.person(`Planner ${n}`);
    site = await h.createSite(`Plant ${n}`, [importer], ["Admin"]);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: planner,
        roles: ["Planner", "Technician"],
      }),
    );
    ada = h.bearer((await h.signIn(importer)).token);
  });

  async function call(method: string, path: string, body?: Body, who = ada) {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...who },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: (text.startsWith("{") ? JSON.parse(text) : {}) as Body,
    };
  }
  const imports = (id = "") => `/sites/${site.id}/imports${id}`;
  const answers = takingSuggestions((body) =>
    call("POST", imports("/preview"), body),
  );
  type Files = ReturnType<typeof file>[];
  async function preview(files: Files) {
    const res = await answers.preview({ files });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  const run = (files: Files, digest: string, id: string = randomUUID()) =>
    call("POST", imports(), { ...answers.sent({ files }), id, digest });
  async function load(files: Files) {
    const res = await run(files, (await preview(files)).digest);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  const look = async (id: string): Promise<ImportUndo> =>
    parseImportUndo((await call("GET", imports(`/${id}/undo`))).body);
  const sendUndo = async (id: string) => {
    const plan = await look(id);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    return call("POST", imports(`/${id}/undo`), { digest: plan.digest });
  };
  async function undo(id: string) {
    const res = await sendUndo(id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  const of = ({ outcomes }: ImportPreview | ImportReport, source: string) => {
    const found = outcomes.find((o) => o.source_id === source);
    assert.ok(found, source);
    return found;
  };
  const idOf = (report: ImportReport, source: string) => {
    const id = report.outcomes.find((o) => o.source_id === source)?.record_id;
    assert.ok(id, source);
    return id;
  };
  const rows = async (sql: string, ...params: unknown[]) =>
    (await h.pool.query(sql, params)).rows;
  const order = async (id: string) =>
    (
      await rows(
        "SELECT to_jsonb(w) AS row FROM work_order w WHERE id = $1",
        id,
      )
    )[0].row;
  /** The order without the stamps every write moves. */
  const own = async (id: string) => {
    const {
      version,
      field_versions,
      sync_seq,
      sync_txid,
      updated_at,
      updated_by,
      ...rest
    } = await order(id);
    return rest;
  };
  /** What stands behind the order: its imported facts and its own history. */
  const story = (id: string) =>
    rows(
      `SELECT to_jsonb(i) AS row FROM work_order_import i WHERE work_order_id = $1
       UNION ALL SELECT to_jsonb(e) FROM work_order_event e WHERE work_order_id = $1
       UNION ALL SELECT to_jsonb(c) FROM comment c WHERE work_order_id = $1
       ORDER BY 1`,
      id,
    );
  const listed = async () => {
    const res = await call(
      "GET",
      `/sites/${site.id}/work-orders`,
      undefined,
      h.bearer((await h.signIn(planner)).token),
    );
    return (res.body.work_orders as { title: string }[])
      .map((w) => w.title)
      .sort();
  };
  const change = (id: string, values: Body, reason = "") =>
    withActor(h.appPool, planner, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
        reason,
      ]);
      await updateRecord(tx, "work_order", id, values);
    });
  const cancel = (id: string) =>
    change(id, { status: "cancelled" }, "Made twice");
  async function everything() {
    const tables = await rows(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const found = await rows(
      tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`,
        )
        .join(" UNION ALL "),
    );
    return Object.fromEntries(found.map((r) => [r.name, r.digest]));
  }
  /** One plant brought in, its X2 cancelled in Hum, and the import undone. */
  async function kept() {
    const first = await load(plant());
    const id = idOf(first, "X2");
    await cancel(id);
    const cancelled = await own(id);
    await undo(first.id);
    const hidden = await order(id);
    assert.ok(hidden.undone_at && !hidden.deleted_at);
    return { first, id, cancelled, hidden };
  }
  const say = (tx: ActorTx, batch: string, name: string) => {
    const role = { role: "Admin", company: false };
    return setAuditContext(tx, {
      role,
      source: {
        kind: "import",
        id: batch,
        name,
        by: { personId: tx.actor, role },
      },
    });
  };

  it("keeps each order's own Activity to who may open the order, and the site's trail whole", async () => {
    const viewer = await h.person(`Viewer ${n}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: viewer,
        roles: ["Viewer"],
      }),
    );
    // Someone at both sites still gets each one's work in its own trail.
    const elsewhere = await h.createSite(
      `Other plant ${n}`,
      [importer],
      ["Admin", "Planner"],
    );
    const bay = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: elsewhere.id, name: "Far bay" }),
    );
    const made = await call("POST", `/sites/${elsewhere.id}/work-orders`, {
      asset_id: null,
      location_id: bay.id,
      work_type: "corrective",
      sub_type_id: null,
      title: "Far work",
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const afar = (made.body.work_order as { id: string }).id;
    const readers = [ada, h.bearer((await h.signIn(viewer)).token)];
    const trail = (query: string, who: Record<string, string>) =>
      call("GET", `/sites/${site.id}/audit?${query}`, undefined, who);
    /** Whether an Admin and a Viewer each get the order's own Activity. */
    const activity = async (id: string) =>
      Promise.all(
        readers.map(async (who) => {
          const own = await trail(`table=work_order&record=${id}`, who);
          const page = await call("GET", `/work-orders/${id}`, undefined, who);
          assert.equal(own.status, page.status, "as the order itself");
          if (own.status === 200)
            assert.ok((own.body.entries as unknown[]).length > 0);
          else assert.deepEqual(own.body, { error: "not_found" });
          return own.status;
        }),
      );
    /** The order's entries in the site's trail and in its CSV, for an Admin. */
    const kept = async (id: string) => {
      const { status, body } = await trail(`record=${id}`, ada);
      assert.equal(status, 200);
      const csv = await h.app.request(
        `http://hum.test/api/sites/${site.id}/audit/exports`,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...ada },
          body: JSON.stringify({ record: id }),
        },
      );
      assert.equal(csv.status, 200);
      const actions = (body.entries as { action: string }[]).map(
        (e) => e.action,
      );
      const text = await csv.text();
      for (const action of actions) assert.ok(text.includes(action), action);
      return actions;
    };
    const stored = (id: string) =>
      rows(
        "SELECT to_jsonb(e) AS row FROM audit_entry e WHERE record_id = $1 ORDER BY id",
        id,
      );

    const first = await load(plant());
    const [open, cancelled] = [idOf(first, "X1"), idOf(first, "X2")];
    await cancel(cancelled);
    assert.deepEqual(await activity(open), [200, 200]);
    assert.deepEqual(await activity(cancelled), [200, 200]);
    const far = `table=work_order&record=${afar}`;
    assert.equal((await trail(far, ada)).status, 404);
    assert.equal(
      (await call("GET", `/sites/${elsewhere.id}/audit?${far}`)).status,
      200,
    );
    const was = await Promise.all([open, cancelled].map(kept));
    const before = await Promise.all([open, cancelled].map(stored));

    await undo(first.id);
    assert.deepEqual(await activity(open), [404, 404]);
    assert.deepEqual(await activity(cancelled), [404, 404]);
    for (const [i, id] of [open, cancelled].entries()) {
      const now = await kept(id);
      assert.equal(now.length, (was[i]?.length ?? 0) + 1, "and the undo");
      assert.deepEqual(now.slice(1), was[i]);
      assert.deepEqual((await stored(id)).slice(0, -1), before[i]);
      const site = await trail(`record=${id}`, readers[1] ?? {});
      assert.equal(site.status, 403);
    }

    const again = await load(plant());
    assert.equal(idOf(again, "X2"), cancelled);
    assert.deepEqual(await activity(cancelled), [200, 200]);
    assert.deepEqual(await activity(open), [404, 404]);
  });

  it("brings back the same order, Cancelled and as Hum has it, with its history", async () => {
    const { id, cancelled, hidden } = await kept();
    const was = await story(id);
    const noise = () =>
      rows(`SELECT (SELECT count(*) FROM hum_event) AS events,
        (SELECT count(*) FROM notification) AS notices,
        (SELECT count(*) FROM mail_delivery) AS mail`);
    const quiet = await noise();
    // The newer file says it differently; what a person cancelled stands.
    const again = plant(["ID,Title,Asset", "X1,Paint,A1", "X2,Oil it all,A1"]);
    const asked = await preview(again);
    assert.deepEqual(
      [of(asked, "X2").result, of(asked, "X2").reason],
      ["refreshed", { code: "refreshed", revived: true, differences: [] }],
    );
    const id2 = randomUUID();
    const res = await run(again, asked.digest, id2);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const back = parseImportReport(res.body);
    assert.equal(idOf(back, "X2"), id);
    assert.deepEqual(await own(id), cancelled);
    assert.deepEqual(await story(id), was);
    assert.deepEqual(await noise(), quiet);
    assert.deepEqual(await listed(), ["Oil", "Paint"]);
    assert.equal((await order(id)).version, hidden.version + 1);
    const last = (await readAuditTrail(h.pool, "work_order", id)).at(-1);
    assert.deepEqual(
      [last?.action, last?.source, last?.source_id, last?.created_by],
      ["update", "import", id2, importer],
    );
    // Who had cancelled it, as for any record an import brings back.
    const [saved] = await rows(
      `SELECT kind, before, undone_at = $2::timestamptz AS same, edited_by
       FROM import_batch_refresh WHERE batch_id = $1 AND kind = 'work_order'`,
      id2,
      hidden.undone_at,
    );
    assert.deepEqual(saved, {
      kind: "work_order",
      before: {},
      same: true,
      edited_by: "person",
    });

    // Sent twice it is one import, and the next one finds the order in use.
    const state = await everything();
    assert.equal((await run(again, asked.digest, id2)).status, 201);
    assert.deepEqual(await everything(), state);
    assert.equal(of(await preview(again), "X2").reason?.code, "differs");
  });

  it("two runs at once bring it back once", async () => {
    const { id } = await kept();
    const files = plant();
    const { digest } = await preview(files);
    const both = await Promise.all([run(files, digest), run(files, digest)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await order(id)).undone_at, null);
  });

  it("hides it again when that import is undone, exactly as it was, as often as asked", async () => {
    const { id, hidden, cancelled } = await kept();
    const hiddenAs = await own(id);
    for (const round of [1, 2]) {
      const back = await load(plant());
      const plan = await look(back.id);
      assert.ok(plan.state === "ready", JSON.stringify(plan));
      // X1 is new again; the order, its asset and its location came back.
      assert.deepEqual([plan.removed, plan.refreshes?.restored], [1, 3]);
      const done = await undo(back.id);
      assert.deepEqual(done.refreshes, { restored: 3, edited: [] }, `${round}`);
      assert.deepEqual(await own(id), hiddenAs);
      assert.equal((await order(id)).undone_at, hidden.undone_at);
      assert.deepEqual(await listed(), []);
      const last = (await readAuditTrail(h.pool, "work_order", id)).at(-1);
      assert.deepEqual(
        [last?.action, last?.source, last?.source_id, last?.created_by],
        ["update", "import", back.id, importer],
      );
      // Sent twice, it is as asked.
      const state = await everything();
      const again = await call("POST", imports(`/${back.id}/undo`), {
        digest: plan.digest,
      });
      assert.equal(again.status, 200);
      assert.deepEqual(await everything(), state);
    }
    await load(plant());
    assert.deepEqual(await own(id), cancelled);
  });

  it("leaves one edited since in use, and keeps what it is on until then", async () => {
    // The asset and location were in Hum before, so only the orders come in.
    const places = await load(plant().slice(0, 2));
    const work = () => plant().slice(2);
    const first = await load(work());
    const id = idOf(first, "X2");
    await cancel(id);
    await undo(first.id);
    const back = await load(work());
    // Cancelled work is locked, but for the kit left standing at a spot.
    await change(id, { parts_kit_staging_spot: "Shelf 2" });
    await change(id, { parts_kit_staging_spot: null });
    const edited = await order(id);
    const plan = await look(back.id);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    assert.equal(plan.refreshes?.restored, 0);
    assert.deepEqual(
      plan.refreshes?.edited.map((e) => [e.kind, e.name]),
      [["work_order", "Oil"]],
    );
    const done = await undo(back.id);
    assert.deepEqual(
      done.refreshes?.edited.map((e) => e.id),
      [id],
    );
    assert.deepEqual(await order(id), edited);
    assert.deepEqual(await listed(), ["Oil"]);
    // It still stands on the asset, so that import stays too.
    const under = await look(places.id);
    assert.ok(under.state === "blocked", JSON.stringify(under));
  });

  it("stops the undo when an edited one is on an asset it would hide", async () => {
    const { id } = await kept();
    const back = await load(plant());
    await change(id, { parts_kit_staging_spot: "Shelf 2" });
    const plan = await look(back.id);
    assert.ok(plan.state === "blocked", JSON.stringify(plan));
    assert.deepEqual(
      plan.dependents.map((d) => [d.kind, d.records.map((r) => r.name)]),
      [["work_order", ["Oil"]]],
    );
  });

  it("waits for the asset it is on, and an undo of the asset alone leaves it be", async () => {
    const { id, hidden } = await kept();
    const alone = await preview(plant().slice(2));
    assert.deepEqual(
      [of(alone, "X2").result, of(alone, "X2").reason?.code],
      ["error", "unknown"],
    );
    const assets = await load(plant().slice(0, 2));
    assert.deepEqual(await order(id), hidden);
    await undo(assets.id);
    assert.deepEqual(await order(id), hidden);
    await load(plant().slice(0, 2));
    const back = await load(plant().slice(2));
    assert.equal(of(back, "X2").result, "refreshed");
    assert.equal((await order(id)).undone_at, null);
  });

  it("comes back alone in a file that holds nothing else to import", async () => {
    await load(plant().slice(0, 2));
    const one = () => [
      file("work.csv", "work_order", ["ID,Title,Asset", "X2,Oil,A1"], {}),
    ];
    const first = await load(one());
    const id = idOf(first, "X2");
    await cancel(id);
    await undo(first.id);
    const back = await load(one());
    assert.deepEqual([back.counts.new, back.counts.refreshed], [0, 1]);
    assert.equal((await order(id)).undone_at, null);
    await undo(back.id);
    assert.ok((await order(id)).undone_at);
  });

  it("comes back on an asset Retired since, with the asset", async () => {
    const first = await load(plant());
    const [id, mill] = [idOf(first, "X2"), idOf(first, "A1")];
    await cancel(id);
    await cancel(idOf(first, "X1"));
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", mill, { state: "retired" }),
    );
    await undo(first.id);
    const back = await load(plant());
    assert.equal(of(back, "X2").result, "refreshed", JSON.stringify(back));
    assert.equal((await order(id)).undone_at, null);
    // Undoing that hides all of it again.
    await undo(back.id);
    assert.ok((await order(id)).undone_at);
  });

  it("another system's same number is another order, and a bad row brings nothing back", async () => {
    const { id, hidden } = await kept();
    const other = await preview(
      plant(WORK, { continues: null, system: "other" }),
    );
    assert.equal(of(other, "X2").result, "new");
    const bad = await preview(
      plant(["ID,Title,Asset,Hours", "X1,Paint,A1,2", "X2,Oil,A1,lots"]),
    );
    assert.equal(of(bad, "X2").reason?.code, "invalid_hours");
    await load(
      plant(["ID,Title,Asset,Hours", "X1,Paint,A1,2", "X2,Oil,A1,lots"]),
    );
    assert.deepEqual(await order(id), hidden);
  });

  it("reaches a phone again with its comments, and overwrites nothing for what the phone kept", async () => {
    const first = await load(plant());
    const id = idOf(first, "X2");
    const ask = async (path: string, body: Body) =>
      call("POST", path, body, h.bearer((await h.signIn(planner)).token));
    await cancel(id);
    const said = await ask("/comments", {
      table: "work_order",
      record: id,
      id: randomUUID(),
      photos: [],
      body: "Was a double",
      mentions: [],
    });
    assert.equal(said.status, 201, JSON.stringify(said.body));
    const phone = await h.device(planner, `back-${randomUUID()}`);
    const offline = await h.device(planner, `away-${randomUUID()}`);
    const live = (device: typeof phone, table: string, key: string) =>
      device.store
        .records(table)
        .filter((r) => r.data[key] === id && !r.data.deleted_at).length;
    await phone.engine.syncUntilDrained();
    await offline.engine.syncUntilDrained();
    const held = () => [
      live(phone, "work_order", "id"),
      live(phone, "comment", "work_order_id"),
    ];
    const before = held();
    assert.deepEqual(before, [1, 1]);
    const seen = (await order(id)).version;
    await undo(first.id);
    await phone.engine.syncUntilDrained();
    assert.equal(held()[0], 0);
    const back = await load(plant());
    await phone.engine.syncUntilDrained();
    assert.deepEqual(held(), before);
    // This one was away the whole time and never lost it.
    await offline.engine.syncUntilDrained();
    assert.equal(live(offline, "work_order", "id"), 1);

    // An edit queued before all of it, on work that is Cancelled.
    const was = await own(id);
    const sent = await ask("/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          site_id: site.id,
          made_at: new Date().toISOString(),
          table: "work_order",
          op: "update",
          record_id: id,
          fields: { title: "Late" },
          base: { title: seen },
        },
      ],
    });
    const [receipt] = sent.body.receipts as { outcome: string }[];
    assert.equal(receipt?.outcome, "late");
    assert.deepEqual(await own(id), was);
    // Someone still has to decide on it, so the order can't be hidden yet.
    const plan = await look(back.id);
    assert.ok(plan.state === "blocked", JSON.stringify(plan));
    assert.deepEqual(
      plan.dependents.map((d) => [d.kind, d.records.map((r) => r.name)]),
      [["work_order_use", ["Oil"]]],
    );
  });

  it("puts everything back when it fails after the order came back, or was hidden", async () => {
    const { id } = await kept();
    const files = plant();
    const { digest } = await preview(files);
    const failing = async (
      table: string,
      when: string,
      act: () => Promise<{ status: number }>,
    ) => {
      await h.pool.query(`
        CREATE FUNCTION test_stop() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'test_stop'; END $$;
        CREATE CONSTRAINT TRIGGER test_stop AFTER ${when} ON ${table}
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_stop()`);
      const was = await everything();
      try {
        assert.equal((await act()).status, 500);
        assert.deepEqual(await everything(), was);
      } finally {
        await h.pool.query(`DROP TRIGGER test_stop ON ${table};
          DROP FUNCTION test_stop()`);
      }
    };
    await failing("import_batch_row", "INSERT", () => run(files, digest));
    const back = await load(files);
    await failing("import_batch", "UPDATE", () => sendUndo(back.id));
    assert.equal((await order(id)).undone_at, null);
    await undo(back.id);
  });

  it("the database takes no other way to show or hide one", async () => {
    const { id, hidden, first } = await kept();
    const refused = async (
      fn: (tx: ActorTx) => Promise<unknown>,
      who = importer,
    ) => {
      const was = await everything();
      await assert.rejects(withActor(h.appPool, who, fn), /work_order_kept/);
      assert.deepEqual(await everything(), was);
    };
    /** Everything the import itself does first: its batch, and the note of what it brings back. */
    const batch = async (tx: ActorTx, note: Body | null = {}) => {
      const made = randomUUID();
      await say(tx, made, "work.csv");
      await createRecord(tx, "import_batch", {
        id: made,
        site_id: site.id,
        number: 90,
        kind: "work_order",
        file_name: "work.csv",
        headers: "[]",
        columns: "[]",
        digest: "0".repeat(64),
      });
      if (note)
        await tx.client.query(
          `INSERT INTO import_batch_refresh (site_id, batch_id, record_id, kind, before, undone_at)
           VALUES ($1, $2, $3, 'work_order', $4, $5)`,
          [
            site.id,
            made,
            id,
            note.before ?? "{}",
            note.undone_at ?? hidden.undone_at,
          ],
        );
      return made;
    };
    const show = (tx: ActorTx, more = "") =>
      tx.client.query(
        `UPDATE work_order SET undone_at = NULL${more} WHERE id = $1`,
        [id],
      );
    const places = (tx: ActorTx) =>
      Promise.all(
        ["location", "asset"].map((table) =>
          tx.client.query(
            `UPDATE ${table} SET undone_at = NULL WHERE site_id = $1`,
            [site.id],
          ),
        ),
      );
    await refused((tx) => show(tx));
    await refused(async (tx) => {
      await say(tx, first.id, "places.csv");
      await show(tx);
    });
    // No note of it, a note of another time, or one that changed something.
    await refused(async (tx) => {
      await places(tx);
      await batch(tx, null);
      await show(tx);
    });
    await refused(async (tx) => {
      await places(tx);
      await batch(tx, { undone_at: new Date() });
      await show(tx);
    });
    await refused(async (tx) => {
      await places(tx);
      await batch(tx, { before: '{"name":"Oil"}' });
      await show(tx);
    });
    // Its asset is still hidden.
    await refused(async (tx) => {
      await batch(tx);
      await show(tx);
    });
    for (const more of [
      ", title = 'Changed'",
      ", status = 'approved'",
      ", assignee_ids = '[\"x\"]'",
      ", deleted_at = clock_timestamp()",
    ])
      await refused(async (tx) => {
        await places(tx);
        await batch(tx);
        await show(tx, more);
      });
    // Not an Admin.
    await refused(async (tx) => {
      await batch(tx);
      await show(tx);
    }, planner);

    const back = await load(plant());
    const hide = (tx: ActorTx, at: unknown = hidden.undone_at) =>
      tx.client.query("UPDATE work_order SET undone_at = $2 WHERE id = $1", [
        id,
        at,
      ]);
    const end = (tx: ActorTx) =>
      updateRecord(tx, "import_batch", back.id, {
        undone_at: new Date(),
        undone_by: tx.actor,
      });
    // Only with its own import undone in the same transaction, and to the same time.
    await refused(async (tx) => {
      await say(tx, back.id, "places.csv");
      await hide(tx);
    });
    await refused(async (tx) => {
      await say(tx, back.id, "places.csv");
      await end(tx);
      await hide(tx, new Date());
    });
    await refused(async (tx) => {
      await say(tx, first.id, "places.csv");
      await end(tx);
      await hide(tx);
    });
    const newer = await load([
      file("more.csv", "location", ["ID,Name", "L9,Yard"], {
        continues: null,
        system: "more",
      }),
    ]);
    await refused(async (tx) => {
      await say(tx, back.id, "places.csv");
      await end(tx);
      await hide(tx);
    });
    await undo(newer.id);
    await undo(back.id);
    assert.equal((await order(id)).undone_at, hidden.undone_at);
  });

  it("after a restore it still comes back, and only the new import can be undone", async () => {
    const restore = () =>
      h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const { id, cancelled, hidden } = await kept();
    await restore();
    const back = await load(plant());
    assert.deepEqual(await own(id), cancelled);
    await undo(back.id);
    assert.equal((await order(id)).undone_at, hidden.undone_at);
    const again = await load(plant());
    await restore();
    assert.equal((await look(again.id)).state, "unavailable");
    await assert.rejects(
      withActor(h.appPool, importer, async (tx) => {
        await say(tx, again.id, "places.csv");
        await updateRecord(tx, "import_batch", again.id, {
          undone_at: new Date(),
          undone_by: tx.actor,
        });
        await tx.client.query(
          "UPDATE work_order SET undone_at = $2 WHERE id = $1",
          [id, hidden.undone_at],
        );
      }),
      /work_order_kept/,
    );
    assert.deepEqual(await own(id), cancelled);
  });
});
