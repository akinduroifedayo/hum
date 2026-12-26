import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import {
  previewWorkOrderUndo,
  undoImportedWorkOrders,
  type WorkOrderUndoRefusal,
  WorkOrderUndoRefused,
} from "../src/import-work-order-undo.ts";
import {
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Undoing an import's work orders (#1489), as the app's own database role and
// through the real triggers.

type Batch = { id: string; site_id: string };
type Status = "approved" | "planned" | "closed";

const KEPT = /work_order_kept/;
const FILE = "orders.csv";

const refusedWith = (code: WorkOrderUndoRefusal) => (err: unknown) => {
  if (!(err instanceof WorkOrderUndoRefused)) throw err;
  assert.equal(err.code, code);
  return true;
};

describe("undoing imported work orders (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let north: Site;
  let siteAdmin: string;
  let planner: string;
  let line: string;
  let fan: string;
  let numbers = 0;

  before(async () => {
    h = await startSyncHarness();
    siteAdmin = await h.person("Site Admin");
    planner = await h.person("Priya Planner");
  });
  after(() => h.close());

  beforeEach(async () => {
    site = await h.createSite("Dallas Plant 02", [siteAdmin], ["Admin"]);
    north = await h.createSite("North Plant 03", [planner], ["Admin"]);
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: planner,
        roles: ["Planner", "Technician"],
      });
      [line, fan] = await place(tx);
    });
  });

  async function place(tx: ActorTx, parent: string | null = null) {
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
      parent_id: parent,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Quench fan",
      location_id: location.id,
    });
    return [location.id, asset.id] as const;
  }

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(h.appPool, actor, fn);

  /** What the import runner does before it writes records. */
  async function startBatch(tx: ActorTx, at = site.id): Promise<Batch> {
    const id = randomUUID();
    const role = { role: "Admin", company: tx.actor === h.admin };
    await setAuditContext(tx, {
      role,
      source: {
        kind: "import",
        id,
        name: FILE,
        by: { personId: tx.actor, role },
      },
    });
    await createRecord(tx, "import_batch", {
      id,
      site_id: at,
      number: ++numbers,
      kind: "asset",
      file_name: FILE,
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    return { id, site_id: at };
  }

  const outcome = (
    status: Status,
    source_id: string | null = null,
    asset_id = fan,
    location_id = line,
  ): ValidWorkOrder => ({
    result: "valid",
    source_id,
    rows: [2],
    origins: [{ source: FILE, row: 2 }],
    people: [],
    order: {
      imported: true,
      site_id: site.id,
      asset_id,
      location_id,
      title: "Fan rattles",
      description: null,
      estimated_hours: null,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      status,
      assignee_ids: [],
      history: [],
    },
  });

  /** Imports an order for each status, and gives the batch with their ids. */
  const bring = (statuses: readonly Status[], source?: string) =>
    as(h.admin, async (tx) => {
      const batch = await startBatch(tx);
      const ids = await writeImportedWorkOrders(
        tx,
        batch,
        statuses.map((s, i) => outcome(s, source ? `${source}-${i}` : null)),
      );
      return { batch, ids: ids as [string, ...string[]] };
    });

  const undo = (batch: Batch, actor = h.admin) =>
    as(actor, (tx) => undoImportedWorkOrders(tx, batch));

  const change = (id: string, values: Record<string, unknown>, reason = "") =>
    as(planner, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          reason,
        ]);
      return updateRecord(tx, "work_order", id, values);
    });
  const cancel = (id: string) =>
    change(id, { status: "cancelled" }, "Made twice");

  const order = async (id: string) =>
    (
      await h.pool.query<RecordFields & Record<string, unknown>>(
        "SELECT * FROM work_order WHERE id = $1",
        [id],
      )
    ).rows[0] as RecordFields & Record<string, unknown>;

  /** A digest of every table, so nothing can change unseen. */
  async function everything() {
    const tables = await h.pool.query<{ name: string }>(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const { rows } = await h.pool.query<{ name: string; digest: string }>(
      tables.rows
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`,
        )
        .join(" UNION ALL "),
    );
    return Object.fromEntries(rows.map(({ name, digest }) => [name, digest]));
  }

  async function nothingChanged(
    attempt: () => Promise<unknown>,
    why: RegExp | ((err: unknown) => boolean),
  ) {
    const was = await everything();
    await assert.rejects(attempt(), why);
    assert.deepEqual(await everything(), was, "a refusal leaves nothing");
  }

  async function blocked(batch: Batch, expected: [string, string][]) {
    const was = await everything();
    const answers = [
      await as(h.admin, (tx) => previewWorkOrderUndo(tx, batch)),
      await undo(batch),
    ];
    for (const answer of answers) {
      assert.equal(answer.result, "blocked");
      assert.deepEqual(
        answer.result === "blocked" &&
          answer.dependents.map((d) => [d.work_order_id, d.kind]),
        expected,
      );
    }
    assert.deepEqual(await everything(), was, "a blocked undo changes nothing");
  }

  const signedIn = async (person: string) => {
    const { token, device_id } = await h.signIn(person);
    const call = async (method: string, path: string, body?: object) => {
      const res = await h.app.request(`http://hum.test${path}`, {
        method,
        headers: { "content-type": "application/json", ...h.bearer(token) },
        ...(body && { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: (await res.json()) as never };
    };
    return { call, device_id };
  };

  it("removes every order the batch made, quietly, and keeps their rows and history", async () => {
    const { batch, ids } = await bring(["approved", "planned", "closed"], "A");
    const other = await bring(["approved"], "B");
    // Planning one since is an edit of the order, not work on it.
    await readyToSchedule(h.pool, planner, ids[1] as string);
    const before = await Promise.all(ids.map(order));
    const kept = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM work_order_import i) AS imported,
             (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM work_order_event e) AS history,
             (SELECT count(*)::int FROM hum_event) AS events,
             (SELECT count(*)::int FROM notification) AS notices`,
        )
      ).rows[0];
    const was = await kept();
    const plan = await as(siteAdmin, (tx) => previewWorkOrderUndo(tx, batch));
    assert.deepEqual(plan, { result: "clear", removed: ids, kept: [] });

    const done = await undo(batch, siteAdmin);
    assert.ok(done.result === "undone");
    assert.deepEqual([done.removed, done.kept], [ids, []]);
    assert.deepEqual(await kept(), was);

    for (const [i, id] of ids.entries()) {
      const now = await order(id);
      const old = before[i];
      assert.ok(old && now.deleted_at instanceof Date);
      assert.deepEqual(now.undone_at, now.deleted_at);
      assert.equal(now.version, old.version + 1);
      const same = ["title", "status", "status_since", "code", "scheduled_day"];
      for (const field of same) assert.deepEqual(now[field], old[field], field);
      const last = (await readAuditTrail(h.pool, "work_order", id)).at(-1);
      assert.deepEqual(
        [
          last?.action,
          last?.source,
          last?.source_id,
          last?.source_name,
          last?.created_by,
        ],
        ["remove", "import", batch.id, FILE, siteAdmin],
      );
    }
    assert.equal((await order(other.ids[0])).undone_at, null);
  });

  it("leaves every list, page and phone, and stays gone", async () => {
    const { batch, ids } = await bring(["approved", "planned"], "A");
    const [open, cancelled] = ids as [string, string];
    await cancel(cancelled);
    const phone = await h.device(planner, `gone-${randomUUID()}`);
    await phone.engine.syncUntilDrained();
    const held = () =>
      phone.store
        .records("work_order")
        .filter((r) => ids.includes(r.id) && !r.data.deleted_at).length;
    assert.equal(held(), 2);
    const { call } = await signedIn(planner);
    const listed = async () => {
      const found = [];
      for (const path of [
        `/api/sites/${site.id}/work-orders`,
        `/api/assets/${fan}/work-orders`,
      ]) {
        const res = await call("GET", path);
        assert.equal(res.status, 200, path);
        const text = JSON.stringify(res.body);
        found.push(ids.filter((id) => text.includes(id)).length);
      }
      return found;
    };
    assert.deepEqual(await listed(), [2, 2]);

    assert.equal((await undo(batch)).result, "undone");
    assert.deepEqual(await listed(), [0, 0]);
    for (const id of ids)
      for (const path of [
        `/api/work-orders/${id}`,
        `/api/comments?table=work_order&record=${id}`,
      ])
        assert.equal((await call("GET", path)).status, 404, path);
    await phone.engine.syncUntilDrained();
    assert.equal(held(), 0);
    phone.restart();
    await phone.engine.syncUntilDrained();
    assert.equal(held(), 0);
    assert.ok((await order(open)).deleted_at);
    assert.equal((await order(cancelled)).deleted_at, null);
  });

  it("keeps a person of its batch that only a Cancelled order's imported row names", async () => {
    const outsider = await h.person("Olive Outsider");
    const another = await as(h.admin, async (tx) => {
      await startBatch(tx);
      const { id } = await createRecord(tx, "person", {
        organisation_id: site.organisation_id,
        name: "Ari Another",
      });
      return id;
    });
    const made = await as(h.admin, async (tx) => {
      const batch = await startBatch(tx);
      const person = async (name: string) =>
        (
          await createRecord(tx, "person", {
            organisation_id: site.organisation_id,
            name,
          })
        ).id;
      const named = await person("Nadia New");
      const onRemoved = await person("Remy Removed");
      const unnamed = await person("Uma Unnamed");
      const row = (source: string, ids: (string | null)[]) => ({
        ...outcome("approved", source),
        people: ids.map((person_id) => ({
          origin: { source: FILE, row: 2 },
          field: "assigned_to" as const,
          name: "As written",
          person_id,
        })),
      });
      const ids = await writeImportedWorkOrders(tx, batch, [
        row("P-1", [named, outsider, another, null]),
        row("P-2", [onRemoved]),
      ]);
      return { batch, ids, named, onRemoved, unnamed };
    });
    const [cancelled, open] = made.ids as [string, string];
    await cancel(cancelled);
    assert.deepEqual((await order(cancelled)).assignee_ids, []);

    const plan = await as(h.admin, (tx) =>
      previewWorkOrderUndo(tx, made.batch),
    );
    const done = await undo(made.batch);
    assert.ok(done.result === "undone" && plan.result === "clear");
    assert.deepEqual(done.removed, [open]);
    assert.deepEqual(done.kept, [
      {
        kind: "work_order",
        id: cancelled,
        reason: "cancelled",
        source_id: "P-1",
      },
      { kind: "person", id: made.named, reason: "linked" },
    ]);
    assert.deepEqual(plan.kept, done.kept);
  });

  it("keeps a Cancelled order with everything of its batch it leads to, and nothing else", async () => {
    const made = await as(h.admin, async (tx) => {
      const batch = await startBatch(tx);
      const [hall, press] = await place(tx, line);
      const [spareHall, spare] = await place(tx);
      const pump = await createRecord(tx, "asset", {
        site_id: site.id,
        name: "Pump",
        parent_id: press,
        location_id: hall,
      });
      const part = await createRecord(tx, "part", {
        organisation_id: site.organisation_id,
        site_id: site.id,
        name: "Seal",
        stock_unit: "each",
      });
      const ids = await writeImportedWorkOrders(tx, batch, [
        outcome("approved", "K-1", pump.id, hall),
        outcome("approved", "K-2", spare, spareHall),
        outcome("planned", "K-3"),
      ]);
      return { batch, ids, hall, press, pump: pump.id, part: part.id };
    });
    const [cancelled, open, elsewhere] = made.ids as [string, string, string];
    // Its reservation is the only link to the part.
    await withActor(h.pool, h.admin, async (tx) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Main store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "A-01",
      });
      const placed = await createRecord(tx, "part_bin", {
        site_id: site.id,
        part_id: made.part,
        storeroom_id: room.id,
        bin_id: bin.id,
      });
      await createRecord(tx, "work_order_part_reservation", {
        id: randomUUID(),
        site_id: site.id,
        work_order_id: cancelled,
        part_bin_id: placed.id,
        requested: 1,
        reserved: 0,
      });
    });
    await cancel(cancelled);
    // It leads only to what was at the site before.
    await cancel(elsewhere);
    const was = await order(cancelled);

    const plan = await as(h.admin, (tx) =>
      previewWorkOrderUndo(tx, made.batch),
    );
    const done = await undo(made.batch);
    assert.ok(done.result === "undone" && plan.result === "clear");
    assert.deepEqual(plan.kept, done.kept);
    assert.deepEqual(done.removed, [open]);
    const linked = (kind: string, id: string) => ({
      kind,
      id,
      reason: "linked",
    });
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id);
    assert.deepEqual(done.kept, [
      {
        kind: "work_order",
        id: cancelled,
        reason: "cancelled",
        source_id: "K-1",
      },
      {
        kind: "work_order",
        id: elsewhere,
        reason: "cancelled",
        source_id: "K-3",
      },
      ...[linked("asset", made.press), linked("asset", made.pump)].sort(byId),
      linked("location", made.hall),
      linked("part", made.part),
    ]);
    const stored = await h.pool.query(
      "SELECT kept, removed, created_by FROM work_order_import_undo WHERE batch_id = $1",
      [made.batch.id],
    );
    assert.deepEqual(stored.rows, [
      { kept: done.kept, removed: done.removed, created_by: h.admin },
    ]);

    const now = await order(cancelled);
    assert.ok(now.undone_at);
    assert.deepEqual(
      [now.deleted_at, now.status, now.asset_id, now.location_id, now.title],
      [null, "cancelled", was.asset_id, was.location_id, was.title],
    );
    // Its old number is still its own: a second copy is refused, not made.
    await nothingChanged(
      () =>
        as(h.admin, async (tx) =>
          writeImportedWorkOrders(tx, await startBatch(tx), [
            outcome("approved", "K-1"),
          ]),
        ),
      /work_order_import_duplicate/,
    );
    await as(h.admin, async (tx) =>
      writeImportedWorkOrders(tx, await startBatch(tx), [
        outcome("approved", "K-2"),
      ]),
    );
  });

  describe("refuses, and changes nothing", () => {
    it("a second undo, an unknown or empty batch, and one named at another site", async () => {
      const { batch } = await bring(["approved"]);
      const empty = await as(h.admin, (tx) => startBatch(tx));
      await nothingChanged(
        () => undo({ id: randomUUID(), site_id: site.id }),
        refusedWith("not_found"),
      );
      await nothingChanged(() => undo(empty), refusedWith("not_found"));
      await nothingChanged(
        () => undo({ id: batch.id, site_id: north.id }),
        refusedWith("not_found"),
      );
      await undo(batch);
      await nothingChanged(() => undo(batch), refusedWith("already_undone"));
    });

    it("anyone but a current Admin of that site", async () => {
      const { batch } = await bring(["approved"]);
      // An Admin of the other site is a Planner here.
      await nothingChanged(
        () => undo(batch, planner),
        refusedWith("role_refused"),
      );
      const left = await h.person("Former Admin", "Admin");
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "person", left, {
          access_ended_at: new Date(),
          access_ended_by: h.admin,
        }),
      );
      await nothingChanged(
        () => undo(batch, left),
        refusedWith("role_refused"),
      );
      const elsewhere = await withActor(h.pool, h.admin, async (tx) => {
        const company = await createRecord(tx, "organisation", {
          name: "Other Foods Ltd",
        });
        const { id } = await createRecord(tx, "person", {
          organisation_id: company.id,
          name: "Other Admin",
          company_role: "Admin",
        });
        return id;
      });
      await nothingChanged(
        () => undo(batch, elsewhere),
        (err) => {
          assert.ok(err instanceof Error);
          return /refused/.test(err.message);
        },
      );
    });

    /** The undo's own row, as any path into the database could write it. */
    const row = (
      tx: ActorTx,
      batch: Batch,
      more: Record<string, unknown> = {},
    ) => {
      const values = { site_id: batch.site_id, batch_id: batch.id, ...more };
      const keys = Object.keys(values);
      return tx.client.query(
        `INSERT INTO work_order_import_undo (${keys})
         VALUES (${keys.map((_, i) => `$${i + 1}`)}) RETURNING *`,
        Object.values(values),
      );
    };
    const say = (
      tx: ActorTx,
      batch: Batch,
      over: { id?: string; name?: string; person?: string } = {},
    ) => {
      const role = { role: "Admin", company: true };
      return setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id: over.id ?? batch.id,
          name: over.name ?? FILE,
          by: { personId: over.person ?? tx.actor, role },
        },
      });
    };

    it("a row written past the service without the right person, name and quiet", async () => {
      const { batch } = await bring(["approved"]);
      const forged = /work_order_undo_refused/;
      const agent = await withActor(h.pool, h.admin, async (tx) => {
        const { id } = await createRecord(tx, "person", {
          organisation_id: site.organisation_id,
          name: "Example agent",
          company_role: "Admin",
        });
        await createRecord(tx, "agent", {
          id,
          organisation_id: site.organisation_id,
          kind: "agent",
        });
        return id;
      });
      const tries: [string, (tx: ActorTx) => Promise<unknown>][] = [
        [h.admin, async () => {}],
        [h.admin, (tx) => say(tx, batch, { id: randomUUID() })],
        [h.admin, (tx) => say(tx, batch, { name: "another.csv" })],
        [h.admin, (tx) => say(tx, batch, { person: siteAdmin })],
        [
          h.admin,
          async (tx) => {
            await say(tx, batch);
            await tx.client.query("SELECT set_config('hum.quiet', '', true)");
          },
        ],
        [planner, (tx) => say(tx, batch)],
        [agent, (tx) => say(tx, batch)],
        ["system:import", (tx) => say(tx, batch, { person: h.admin })],
      ];
      for (const [actor, prepare] of tries)
        await nothingChanged(
          () =>
            as(actor, async (tx) => {
              await prepare(tx);
              await row(tx, batch);
            }),
          forged,
        );
      await nothingChanged(
        () =>
          as(h.admin, async (tx) => {
            await say(tx, batch);
            await row(tx, { ...batch, site_id: north.id });
          }),
        forged,
      );
    });

    it("a caller's own list: the database decides what goes and what stays", async () => {
      const { batch, ids } = await bring(["approved", "approved"]);
      const own = await bring(["approved"]);
      const { rows } = await as(h.admin, async (tx) => {
        await say(tx, batch);
        return row(tx, batch, {
          removed: [own.ids[0]],
          kept: JSON.stringify([{ kind: "work_order", id: ids[0] }]),
          created_by: planner,
          created_at: new Date(0),
          sync_seq: 1,
        });
      });
      const made = rows[0];
      assert.deepEqual([made.removed, made.kept], [ids, []]);
      assert.equal(made.created_by, h.admin);
      assert.ok(made.created_at.getTime() > 0 && Number(made.sync_seq) > 1);
      assert.equal((await order(own.ids[0])).undone_at, null);
      for (const id of ids) assert.ok((await order(id)).undone_at);
      for (const sql of [
        "UPDATE work_order_import_undo SET kept = '[]'",
        "DELETE FROM work_order_import_undo",
      ])
        await assert.rejects(
          as(h.admin, (tx) => tx.client.query(sql)),
          /add-only|permission denied|cannot change/i,
        );
    });

    it("a second undo row, and another order for a batch undone in the same transaction", async () => {
      const { batch } = await bring(["approved"]);
      await undo(batch);
      await nothingChanged(
        () =>
          as(h.admin, async (tx) => {
            await say(tx, batch);
            await row(tx, batch);
          }),
        /work_order_undo_done/,
      );
      await nothingChanged(
        () =>
          as(h.admin, async (tx) => {
            const own = await startBatch(tx);
            await writeImportedWorkOrders(tx, own, [outcome("approved")]);
            await undoImportedWorkOrders(tx, own);
            await writeImportedWorkOrders(tx, own, [outcome("approved")]);
          }),
        /work_order_import_refused/,
      );
    });

    it("any other way to remove, mark, bring back or change an undone order", async () => {
      const { batch, ids } = await bring(["approved", "approved"]);
      const open = await bring(["approved"]);
      await cancel(ids[1] as string);
      await undo(batch);
      const at = new Date();
      const plain = await as(planner, (tx) =>
        createRecord(tx, "work_order", {
          site_id: site.id,
          asset_id: fan,
          title: "Written by hand",
          work_type: "corrective",
          urgency: "normal",
          status: "approved",
          priority: 3,
          target_from: at,
          finish_by: at,
        }),
      );
      const tries: [string, Record<string, unknown>][] = [
        [plain.id, { deleted_at: at }],
        [plain.id, { undone_at: at }],
        [open.ids[0], { deleted_at: at, undone_at: at }],
        [ids[0], { deleted_at: null }],
        [ids[0], { deleted_at: null, undone_at: null }],
        [ids[0], { title: "Changed" }],
        [ids[1] as string, { undone_at: null }],
        [ids[1] as string, { deleted_at: at }],
      ];
      for (const [id, values] of tries) {
        const sets = Object.keys(values).map((k, i) => `${k} = $${i + 2}`);
        await nothingChanged(
          () =>
            as(h.admin, async (tx) => {
              // The strongest claim there is: that batch, by name.
              await say(tx, batch);
              await tx.client.query(
                `UPDATE work_order SET ${sets} WHERE id = $1`,
                [id, ...Object.values(values)],
              );
            }),
          KEPT,
        );
      }
      await nothingChanged(
        () =>
          as(h.admin, async (tx) => {
            await undoImportedWorkOrders(tx, open.batch);
            await tx.client.query(
              "UPDATE work_order SET title = 'Slipped in' WHERE id = $1",
              [open.ids[0]],
            );
          }),
        KEPT,
      );
    });
  });

  describe("what was made since", () => {
    it("blocks on a comment, a start, a follow-up and a locked week", async () => {
      const { batch, ids } = await bring(["approved", "approved", "closed"]);
      const [first, second, third] = ids as [string, string, string];
      const { call } = await signedIn(planner);
      const said = await call("POST", "/api/comments", {
        table: "work_order",
        record: first,
        id: randomUUID(),
        photos: [],
        body: "Seen twice",
        mentions: [],
      });
      assert.equal(said.status, 201, JSON.stringify(said.body));
      await blocked(batch, [[first, "comment"]]);
      await as(planner, async (tx) => {
        await setAuditContext(tx, {
          role: { role: "Planner", company: false },
        });
        await createRecord(tx, "work_order", {
          site_id: site.id,
          asset_id: fan,
          title: "Follow-up",
          work_type: "corrective",
          urgency: "normal",
          status: "approved",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
          follow_up_of: second,
        });
      });
      await change(third, { status: "in_progress" }, "Not fixed");
      await readyToSchedule(h.pool, planner, second);
      await as(planner, (tx) =>
        tx.client.query(
          `INSERT INTO planner_week_baseline (site_id, week_start)
           VALUES ($1, date_trunc('week', current_date)::date)`,
          [site.id],
        ),
      );
      const found = await as(h.admin, (tx) => previewWorkOrderUndo(tx, batch));
      assert.ok(found.result === "blocked");
      assert.deepEqual(
        found.dependents.map((d) => [d.work_order_id, d.kind]).sort(),
        [
          [first, "comment"],
          [second, "planner_week_baseline"],
          [second, "work_order"],
          [third, "work_order_event"],
        ].sort(),
      );
    });

    it("knows every table that names a work order, and guards each", async () => {
      const { rows } = await h.pool.query<{
        name: string;
        col: string;
        guarded: string | null;
      }>(
        `SELECT c.table_name AS name, c.column_name AS col,
           (SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t
            WHERE t.tgrelid = c.table_name::regclass AND t.tgname = 'hum_undone_work_order') AS guarded
         FROM information_schema.columns c
         JOIN pg_class k ON k.oid = quote_ident(c.table_name)::regclass AND k.relkind = 'r'
         WHERE c.table_schema = 'public' AND c.data_type = 'uuid'
           AND (c.column_name ~ 'work_order_id$' OR EXISTS (
             SELECT 1 FROM pg_constraint f JOIN pg_attribute a
               ON a.attrelid = f.conrelid AND a.attnum = ANY (f.conkey)
             WHERE f.contype = 'f' AND f.confrelid = 'work_order'::regclass
               AND f.conrelid = k.oid AND a.attname = c.column_name
               AND a.attname <> 'site_id'))`,
      );
      assert.ok(rows.length > 30);
      assert.deepEqual(
        rows
          .filter(
            ({ name, col, guarded }) =>
              name !== "work_order_import" && !guarded?.includes(`'${col}'`),
          )
          .map(({ name, col }) => `${name}.${col}`),
        [],
        "add the hum_undone_work_order trigger to each of these",
      );
    });

    it("a write that waited for the undo is refused, and one before it blocks it", async () => {
      const waiting = async (pid: number) => {
        for (let i = 0; i < 200; i++) {
          const { rows } = await h.pool.query(
            "SELECT cardinality(pg_blocking_pids($1)) AS n",
            [pid],
          );
          if (rows[0]?.n > 0) return;
          await new Promise((r) => setTimeout(r, 20));
        }
        assert.fail("it never waited");
      };
      const pidOf = async (tx: ActorTx) =>
        (await tx.client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const link = (tx: ActorTx, id: string) =>
        createRecord(tx, "work_order", {
          site_id: site.id,
          asset_id: fan,
          title: "Follow-up",
          work_type: "corrective",
          urgency: "normal",
          status: "approved",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
          follow_up_of: id,
        });

      const late = await bring(["approved"]);
      let refused: Promise<unknown> = Promise.resolve();
      await as(h.admin, async (tx) => {
        await undoImportedWorkOrders(tx, late.batch);
        let started: (pid: number) => void = () => {};
        const pid = new Promise<number>((r) => {
          started = r;
        });
        refused = assert.rejects(
          as(planner, async (other) => {
            started(await pidOf(other));
            await link(other, late.ids[0]);
          }),
          /work_order_kept|work_order_follow_up/,
        );
        await waiting(await pid);
      });
      await refused;

      const early = await bring(["approved"]);
      let answer: Promise<unknown> = Promise.resolve();
      await as(planner, async (tx) => {
        await link(tx, early.ids[0]);
        let started: (pid: number) => void = () => {};
        const pid = new Promise<number>((r) => {
          started = r;
        });
        answer = as(h.admin, async (other) => {
          started(await pidOf(other));
          return undoImportedWorkOrders(other, early.batch);
        });
        await waiting(await pid);
      });
      assert.equal(((await answer) as { result: string }).result, "blocked");
      assert.equal((await order(early.ids[0])).undone_at, null);
    });
  });

  it("refuses what a phone kept for an undone order, and files nothing for review", async () => {
    const gone = await bring(["approved", "approved", "closed"]);
    const still = await bring(["approved", "approved", "closed"]);
    await cancel(gone.ids[1] as string);
    await cancel(still.ids[1] as string);
    const { call } = await signedIn(planner);
    const at = new Date().toISOString();
    const send = async (id: string, status: string) => {
      const kept = [
        ["work_order", "update", id, { title: "Late" }],
        [
          "work_order",
          "command",
          id,
          { kind: "cancel", from: status, reason: "Late" },
        ],
        ["work_order_closeout", "create", id, { note: "Late" }],
        [
          "work_order_time",
          "create",
          randomUUID(),
          {
            work_order_id: id,
            person_id: planner,
            kind: "start",
            started_at: at,
          },
        ],
        [
          "comment",
          "create",
          randomUUID(),
          { work_order_id: id, body: "Late", mentions: [] },
        ],
      ] as const;
      const res = await call("POST", "/api/sync/push", {
        changes: kept.map(([table, op, record_id, fields]) => ({
          change_id: randomUUID(),
          site_id: site.id,
          made_at: at,
          table,
          op,
          record_id,
          fields,
          base: op === "update" ? { title: 1 } : {},
        })),
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return (res.body as { receipts: { outcome: string; reason?: string }[] })
        .receipts;
    };
    const statuses = ["approved", "cancelled", "closed"];
    await undo(gone.batch);
    const was = await Promise.all(gone.ids.map(order));
    for (const [i, id] of gone.ids.entries()) {
      const receipts = await send(id, statuses[i] as string);
      assert.deepEqual(
        receipts.map((r) => [r.outcome, r.reason]),
        receipts.map(() => ["refused", "unknown_record"]),
        statuses[i],
      );
    }
    assert.deepEqual(await Promise.all(gone.ids.map(order)), was);
    const waiting = async () =>
      (
        await h.pool.query(
          "SELECT route FROM sync_conflict WHERE site_id = $1",
          [site.id],
        )
      ).rows.length;
    assert.equal(await waiting(), 0);

    // The same changes on orders that are still there are taken or reviewed.
    const taken = [];
    for (const [i, id] of still.ids.entries())
      taken.push((await send(id, statuses[i] as string)).map((r) => r.outcome));
    assert.deepEqual(taken, [
      ["applied", "applied", "late", "late", "applied"],
      ["late", "refused", "late", "late", "applied"],
      ["late", "refused", "late", "late", "applied"],
    ]);
    assert.equal(await waiting(), 8);
    const found = await as(h.admin, (tx) =>
      previewWorkOrderUndo(tx, still.batch),
    );
    assert.ok(found.result === "blocked");
    const held = found.dependents.filter((d) => d.kind === "sync_conflict");
    assert.deepEqual(held.map((d) => d.record_ids.length).sort(), [2, 3, 3]);
  });

  describe("after a restore", () => {
    const restore = () =>
      h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");

    /**
     * Writes restored rows as a loader does, with the ID this transaction has:
     * the new cluster can give out one that restored rows already carry (#1487).
     */
    async function load(tx: ActorTx, sql: string, values: unknown[]) {
      const { rows } = await tx.client.query<{ xid: string }>(
        "SELECT pg_current_xact_id()::text AS xid",
      );
      const loader = await h.pool.connect();
      try {
        await loader.query("BEGIN");
        await loader.query("SET LOCAL session_replication_role = replica");
        await loader.query(sql, [rows[0]?.xid, ...values]);
        await loader.query("COMMIT");
      } finally {
        loader.release();
      }
      await restore();
    }

    it("an import made before it is history, and a new one can be undone", async () => {
      const old = await bring(["approved"]);
      await restore();
      await nothingChanged(
        () => as(h.admin, (tx) => previewWorkOrderUndo(tx, old.batch)),
        refusedWith("restored"),
      );
      await nothingChanged(() => undo(old.batch), refusedWith("restored"));
      const now = await bring(["approved"]);
      assert.equal((await undo(now.batch)).result, "undone");
    });

    it("a restored undo or batch that carries this transaction's ID opens nothing", async () => {
      const { batch, ids } = await bring(["approved"]);
      const at = new Date("2026-01-02T03:04:05Z");
      await assert.rejects(
        as(h.admin, async (tx) => {
          await load(
            tx,
            `INSERT INTO work_order_import_undo
               (sync_txid, site_id, batch_id, removed, kept, created_at, created_by)
             VALUES ($1::xid8, $2, $3, '{}', '[]', $4, 'restored')`,
            [batch.site_id, batch.id, at],
          );
          await tx.client.query(
            "UPDATE work_order SET deleted_at = $2, undone_at = $2 WHERE id = $1",
            [ids[0], at],
          );
        }),
        KEPT,
      );

      const other = await as(h.admin, (tx) => startBatch(tx));
      await assert.rejects(
        as(h.admin, async (tx) => {
          await load(
            tx,
            "UPDATE import_batch SET sync_txid = $1::xid8 WHERE id = $2",
            [other.id],
          );
          await say(tx, other);
          await writeImportedWorkOrders(tx, other, [outcome("approved")]);
        }),
        /work_order_import_refused/,
      );
    });

    const say = (tx: ActorTx, batch: Batch) => {
      const role = { role: "Admin", company: true };
      return setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id: batch.id,
          name: FILE,
          by: { personId: tx.actor, role },
        },
      });
    };
  });

  it("rolls back whole with the transaction it is part of", async () => {
    const { batch, ids } = await bring(["approved", "approved"]);
    await cancel(ids[1] as string);
    await nothingChanged(
      () =>
        as(h.admin, async (tx) => {
          const done = await undoImportedWorkOrders(tx, batch);
          assert.equal(done.result, "undone");
          throw new Error("a later step failed");
        }),
      /a later step failed/,
    );
    await nothingChanged(
      () =>
        as(h.admin, async (tx) => {
          await undoImportedWorkOrders(tx, batch);
          const { rows } = await tx.client.query(
            "SELECT pg_backend_pid() AS pid",
          );
          await tx.client.query("SET LOCAL statement_timeout = '15s'");
          const slow = tx.client.query("SELECT pg_sleep(20)");
          setTimeout(
            () => h.pool.query("SELECT pg_cancel_backend($1)", [rows[0].pid]),
            100,
          );
          await slow;
        }),
      /due to user request/,
    );
    assert.equal((await undo(batch)).result, "undone");
  });
});
