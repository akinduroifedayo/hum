import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { defaultPriorityTable } from "@hum/session";
import {
  ImportPriorityChanged,
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import {
  reviewWorkOrders,
  type WorkOrderReview,
  type WorkOrderRow,
} from "../src/import-work-orders.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Everything here writes as the app's own database role, which is no
// superuser, through the real triggers.

const REFUSED = /work_order_import_refused/;
const START = /work_order_start_status/;

describe("storing imported work orders (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let north: Site;
  let siteAdmin: string;
  let planner: string;
  let former: string;
  let line: string;
  let farLine: string;
  let fan: string;
  let farFan: string;
  let review: WorkOrderReview;

  before(async () => {
    h = await startSyncHarness();
    former = await h.person("Vexa Quillbeam");
    siteAdmin = await h.person("Site Admin");
    planner = await h.person("Priya Planner");
    site = await h.createSite("Dallas Plant 02", [siteAdmin], ["Admin"]);
    north = await h.createSite("North Plant 03", [planner], ["Admin"]);
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: planner,
        roles: ["Planner"],
      });
      const place = async (at: Site) => {
        const location = await createRecord(tx, "location", {
          site_id: at.id,
          name: "Line 3",
        });
        const asset = await createRecord(tx, "asset", {
          site_id: at.id,
          name: "Quench fan",
          location_id: location.id,
        });
        return [location.id, asset.id] as const;
      };
      [line, fan] = await place(site);
      [farLine, farFan] = await place(north);
    });
    review = {
      site_id: site.id,
      priority_table: defaultPriorityTable,
      assets: new Map([
        [
          "Quench fan",
          [
            {
              id: fan,
              site_id: site.id,
              location_id: line,
              state: "in_service",
              criticality: null,
            },
          ],
        ],
      ]),
      locations: new Map([["Line 3", [{ id: line, site_id: site.id }]]]),
      statuses: new Map([
        ["Done", "closed"],
        ["Open", "approved"],
        ["Ready", "planned"],
      ]),
      urgencies: new Map([["Normal", "normal"]]),
      workTypes: new Map([["Repair", "breakdown"]]),
      dates: new Map(
        ["2024-03-01", "2024-03-04", "2024-03-05", "2024-03-09"].map((d) => [
          d,
          d,
        ]),
      ),
      people: new Map([
        ["Vexa Quillbeam", { id: former, assignable: false }],
        ["Priya Planner", { id: planner, assignable: true }],
      ]),
    };
  });
  after(() => h.close());

  const row = (over: Partial<WorkOrderRow> = {}): WorkOrderRow => ({
    origin: { source: "orders.csv", row: 2 },
    source_id: null,
    title: "Fan rattles",
    asset: "Quench fan",
    status: "Done",
    priority: "Normal",
    work_type: "Repair",
    ...over,
  });

  function reviewed(...rows: WorkOrderRow[]): ValidWorkOrder[] {
    return reviewWorkOrders(rows, review).map((outcome) => {
      assert.ok(outcome.result === "valid", JSON.stringify(outcome));
      return outcome;
    });
  }

  /** What the import runner does before it writes records. */
  async function startBatch(tx: ActorTx, at = site.id, by = tx.actor) {
    const id = randomUUID();
    await setAuditContext(tx, {
      role: { role: "Admin", company: by === h.admin },
      source: {
        kind: "import",
        id,
        name: "orders.csv",
        by: { personId: by, role: { role: "Admin", company: by === h.admin } },
      },
    });
    const last = await tx.client.query<{ n: number }>(
      "SELECT coalesce(max(number), 0) + 1 AS n FROM import_batch WHERE site_id = $1",
      [at],
    );
    await createRecord(tx, "import_batch", {
      id,
      site_id: at,
      number: last.rows[0]?.n,
      kind: "asset",
      file_name: "orders.csv",
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    return { id, site_id: at };
  }

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(h.appPool, actor, fn);

  const run = (orders: ValidWorkOrder[], actor = h.admin) =>
    as(actor, async (tx) =>
      writeImportedWorkOrders(tx, await startBatch(tx), orders),
    );

  const one = async (table: string, column: string, id: string | undefined) => {
    const res = await h.pool.query(
      `SELECT * FROM ${table} WHERE ${column} = $1`,
      [id],
    );
    assert.equal(res.rows.length, 1, `${table} ${id}`);
    return res.rows[0];
  };

  /** Rows of everything an import must not leave behind it, or behind a refusal. */
  const totals = async () =>
    (
      await h.pool.query(`SELECT
        (SELECT count(*) FROM work_order)::int AS orders,
        (SELECT count(*) FROM work_order_import)::int AS imported,
        (SELECT count(*) FROM import_batch)::int AS batches,
        (SELECT count(*) FROM audit_entry)::int AS audit,
        (SELECT count(*) FROM hum_event)::int AS events`)
    ).rows[0];

  const side = async () =>
    (
      await h.pool.query(`SELECT
        (SELECT count(*) FROM hum_event)::int AS events,
        (SELECT count(*) FROM notification)::int AS notices,
        (SELECT count(*) FROM work_order_time)::int AS clocks,
        (SELECT count(*) FROM work_order_time_cost)::int AS time_cost,
        (SELECT count(*) FROM work_order_other_cost)::int AS other_cost,
        (SELECT count(*) FROM part_movement)::int AS stock,
        (SELECT count(*) FROM work_order_part_reservation)::int AS reserved,
        (SELECT count(*) FROM work_order_closeout)::int AS closeouts,
        (SELECT count(*) FROM approval_rule)::int AS approvals`)
    ).rows[0];

  async function refusedWhole(attempt: () => Promise<unknown>, why: RegExp) {
    const was = await totals();
    await assert.rejects(attempt(), why);
    assert.deepEqual(await totals(), was, "nothing is left of a refused write");
  }

  /** A bare work order, as any path into the table could try to write it. */
  const bare = (over: Record<string, unknown> = {}) => ({
    site_id: site.id,
    asset_id: fan,
    location_id: line,
    title: "Forged",
    work_type: "corrective",
    urgency: "normal",
    status: "closed",
    priority: 3,
    target_from: new Date(),
    finish_by: new Date(),
    ...over,
  });

  /** An outside program with an Admin role, the most one could hold. */
  const outside = (kind: "agent" | "integration") =>
    withActor(h.pool, h.admin, async (tx) => {
      const { id } = await createRecord(tx, "person", {
        organisation_id: site.organisation_id,
        name: `Example ${kind}`,
        company_role: "Admin",
      });
      await createRecord(tx, "agent", {
        id,
        organisation_id: site.organisation_id,
        kind,
      });
      return id;
    });

  const link = (batch: string, id: string, over: Record<string, unknown>) => {
    const values = {
      site_id: site.id,
      work_order_id: id,
      batch_id: batch,
      status: "closed",
      origins: '[{"source":"f","row":2}]',
      people: "[]",
      history: "[]",
      ...over,
    };
    const keys = Object.keys(values);
    return {
      text: `INSERT INTO work_order_import (${keys}) VALUES (${keys.map((_, i) => `$${i + 1}`)})`,
      values: Object.values(values),
    };
  };

  it("keeps finished work as Closed history, with its own days, people and words, and nothing else", async () => {
    const was = await side();
    const [id] = await run(
      reviewed(
        row({
          source_id: "OLD-77",
          created_on: "2024-03-01",
          started_on: "2024-03-04",
          completed_on: "2024-03-05",
          due: "2024-03-09",
          completed_by: ["Vexa Quillbeam"],
          problem: "Rattle",
          cause: "Loose clip",
          remedy: "Refit",
          time_taken: "40 min",
          parts_used: "Clip x 2",
        }),
        row({
          source_id: "OLD-77",
          origin: { source: "more.csv", row: 9 },
          parts_used: "Seal",
        }),
      ),
    );
    const order = await one("work_order", "id", id);
    assert.equal(order.status, "closed");
    assert.match(order.code, /^WO-\d{4}$/);
    assert.deepEqual(order.assignee_ids, []);
    // Midnight in Berlin, the site's zone.
    assert.equal(order.status_since.toISOString(), "2024-03-04T23:00:00.000Z");
    assert.equal(order.target_from.toISOString(), "2024-02-29T23:00:00.000Z");
    assert.equal(order.finish_by.toISOString(), "2024-03-09T22:59:00.000Z");
    const kept = await one("work_order_import", "work_order_id", id);
    assert.equal(kept.source_id, "OLD-77");
    assert.equal(kept.created_by, h.admin);
    assert.equal(kept.closed_on, null, "a day the file lacks is not guessed");
    assert.deepEqual(kept.origins, [
      { source: "orders.csv", row: 2 },
      { source: "more.csv", row: 9 },
    ]);
    assert.deepEqual(kept.people, [
      {
        origin: { source: "orders.csv", row: 2 },
        field: "completed_by",
        name: "Vexa Quillbeam",
        person_id: former,
      },
    ]);
    assert.deepEqual(kept.history, [
      {
        problem: "Rattle",
        cause: "Loose clip",
        remedy: "Refit",
        time_taken: "40 min",
        parts_used: "Clip x 2",
        origins: [{ source: "orders.csv", row: 2 }],
      },
      { parts_used: "Seal", origins: [{ source: "more.csv", row: 9 }] },
    ]);
    assert.deepEqual(await side(), was, "no event, clock, cost or stock");

    const moves = await h.pool.query(
      "SELECT kind, from_status, to_status FROM work_order_event WHERE work_order_id = $1",
      [id],
    );
    assert.deepEqual(moves.rows, [
      { kind: "created", from_status: null, to_status: "closed" },
    ]);
    const trail = await readAuditTrail(h.pool, "work_order", order.id);
    assert.deepEqual(
      trail.map((e) => [e.action, e.source, e.source_id, e.source_by_id]),
      [["create", "import", kept.batch_id, h.admin]],
    );
  });

  it("reads through the app like any other work order", async () => {
    const [id] = await run(reviewed(row({ completed_on: "2024-03-05" })));
    const { token } = await h.signIn(h.admin);
    const res = await h.app.request(`http://hum.test/api/work-orders/${id}`, {
      headers: h.bearer(token),
    });
    const body = (await res.json()) as { work_order: { status: string } };
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.work_order.status, "closed");
  });

  it("Closed work without a day says only when Hum got it", async () => {
    const [id] = await run(reviewed(row()));
    const order = await one("work_order", "id", id);
    assert.ok(Date.now() - order.status_since.getTime() < 60_000);
    const kept = await one("work_order_import", "work_order_id", id);
    assert.deepEqual(
      [kept.source_id, kept.completed_on, kept.closed_on],
      [null, null, null],
    );
  });

  it("brings open work in as To plan or Planned, assigned but not started, for a site Admin too", async () => {
    const was = await side();
    const ids = await run(
      reviewed(
        row({ status: "Open", assigned_to: ["Priya Planner"] }),
        row({ status: "Ready", started_on: "2024-03-04" }),
      ),
      siteAdmin,
    );
    const open = await one("work_order", "id", ids[0]);
    const ready = await one("work_order", "id", ids[1]);
    assert.deepEqual([open.status, ready.status], ["approved", "planned"]);
    assert.deepEqual(open.assignee_ids, [planner]);
    assert.equal(open.lead_id, null);
    assert.equal(ready.scheduled_day, null);
    assert.deepEqual(await side(), was);
  });

  it("holds imported work to today's close-out once a person works on it", async () => {
    const [done, open] = await run(
      reviewed(row(), row({ status: "Ready", source_id: null })),
    );
    await as(h.admin, async (tx) => {
      await tx.client.query("SELECT set_config('hum.reason', 'Again', true)");
      await updateRecord(tx, "work_order", String(done), {
        status: "in_progress",
      });
    });
    for (const status of ["complete", "closed"])
      await assert.rejects(
        as(h.admin, (tx) =>
          updateRecord(tx, "work_order", String(done), { status }),
        ),
        /work_order_(closeout|move)/,
      );
    await assert.rejects(
      as(h.admin, (tx) =>
        updateRecord(tx, "work_order", String(open), { status: "closed" }),
      ),
      /work_order_move_invalid/,
    );
    await assert.rejects(
      as(h.admin, async (tx) => {
        await startBatch(tx);
        await updateRecord(tx, "work_order", String(done), {
          status: "complete",
        });
      }),
      /work_order_closeout/,
      "an import is no way round it either",
    );
  });

  it("refuses the same old number twice at a site, not at another", async () => {
    const orders = reviewed(row({ source_id: "OLD-90" }));
    await run(orders);
    await refusedWhole(() => run(orders), /work_order_import_duplicate/);
    const [there] = orders;
    assert.ok(there);
    await as(h.admin, async (tx) =>
      writeImportedWorkOrders(tx, await startBatch(tx, north.id), [
        {
          ...there,
          order: {
            ...there.order,
            site_id: north.id,
            asset_id: farFan,
            location_id: farLine,
          },
        },
      ]),
    );
  });

  it("refuses a site that isn't the orders' own before it reads that site's settings", async () => {
    const [good, other] = reviewed(row(), row({ title: "Second" }));
    assert.ok(good && other);
    const forged = (orders: ValidWorkOrder[]) =>
      as(h.admin, async (tx) => {
        const { id } = await startBatch(tx);
        return writeImportedWorkOrders(tx, { id, site_id: north.id }, orders);
      });
    await refusedWhole(() => forged([good]), REFUSED);
    // A priority that would be refused, had the settings been read first.
    const wrong = { ...good, order: { ...good.order, priority: 1 as const } };
    await refusedWhole(() => forged([wrong]), REFUSED);
    await refusedWhole(
      () =>
        run([
          wrong,
          { ...other, order: { ...other.order, site_id: north.id } },
        ]),
      REFUSED,
    );
  });

  it("refuses anything of another site, and people of another company", async () => {
    const [good] = reviewed(row());
    assert.ok(good);
    const like = (order: Partial<ValidWorkOrder["order"]>): ValidWorkOrder => ({
      ...good,
      order: { ...good.order, ...order },
    });
    await refusedWhole(() => run([like({ site_id: north.id })]), REFUSED);
    await refusedWhole(
      () => run([like({ asset_id: farFan })]),
      /work_order_asset_missing/,
    );
    await refusedWhole(
      () => run([like({ asset_id: null, location_id: farLine })]),
      /work_order_location_missing/,
    );
    const stranger = await withActor(h.pool, h.admin, async (tx) => {
      const organisation = await createRecord(tx, "organisation", {
        name: "Another Company",
      });
      return createRecord(tx, "person", {
        organisation_id: organisation.id,
        name: "Max Sample",
      });
    });
    await refusedWhole(
      () =>
        run([
          {
            ...good,
            people: [
              {
                origin: { source: "orders.csv", row: 2 },
                field: "completed_by",
                name: "Max Sample",
                person_id: stranger.id,
              },
            ],
          },
        ]),
      /work_order_import_person_invalid/,
    );
    await refusedWhole(
      () => run([like({ status: "approved", assignee_ids: [former] })]),
      /work_order_person_invalid/,
    );
  });

  it("puts back the batch and every record when one cannot come in", async () => {
    const [first, second] = reviewed(row(), row({ title: "Second" }));
    assert.ok(first && second);
    await refusedWhole(
      () =>
        run([
          first,
          { ...second, order: { ...second.order, asset_id: farFan } },
        ]),
      /work_order_asset_missing/,
    );
    await refusedWhole(
      () =>
        run([first, { ...second, order: { ...second.order, priority: 1 } }]),
      /work_order_import_priority_changed/,
    );
    await assert.rejects(
      run([first, { ...second, order: { ...second.order, priority: 1 } }]),
      (err) => err instanceof ImportPriorityChanged && err.outcome === 1,
    );
  });

  describe("no other way in", () => {
    const forge = (
      actor: string,
      before: (tx: ActorTx) => Promise<unknown>,
      status = "closed",
    ) =>
      refusedWhole(
        () =>
          as(actor, async (tx) => {
            await before(tx);
            await createRecord(tx, "work_order", bare({ status }));
          }),
        START,
      );

    it("a person, an agent, an integration, a rule or a phone starts work only To plan", async () => {
      const plain = async () => {};
      const ways: Array<[string, (tx: ActorTx) => Promise<unknown>]> = [
        [h.admin, plain],
        [await outside("agent"), plain],
        [await outside("integration"), plain],
        ["system:pm", plain],
        [
          h.admin,
          (tx) =>
            setAuditContext(tx, {
              source: {
                kind: "automation_rule",
                id: randomUUID(),
                name: "Night rule",
                by: { personId: h.admin, role: null },
              },
            }),
        ],
        [
          h.admin,
          (tx) =>
            setAuditContext(tx, {
              source: "person",
              device: { id: "phone", changeId: "c1", madeAt: new Date() },
            }),
        ],
      ];
      for (const [actor, context] of ways) {
        for (const status of ["planned", "closed", "complete", "in_progress"])
          await forge(actor, context, status);
        await as(actor, async (tx) => {
          await context(tx);
          await createRecord(tx, "work_order", bare({ status: "approved" }));
        });
      }
    });

    it("saying import, even with a real batch open, is not enough", async () => {
      await forge(h.admin, (tx) => setAuditContext(tx, { source: "import" }));
      await forge(h.admin, (tx) => startBatch(tx));
      await forge(h.admin, async (tx) => {
        await startBatch(tx);
        await tx.client.query("SELECT set_config('hum.quiet', 'true', true)");
      });
    });

    /** Tries the import row itself, then its work order. */
    const direct = (
      actor: string,
      open: (tx: ActorTx) => Promise<string>,
      over: Record<string, unknown> = {},
      order: Record<string, unknown> = {},
    ) =>
      as(actor, async (tx) => {
        const batch = await open(tx);
        const id = randomUUID();
        await tx.client.query(link(batch, id, over));
        await createRecord(tx, "work_order", bare({ id, ...order }));
        return batch;
      });
    const fresh = async (tx: ActorTx) => (await startBatch(tx)).id;

    it("the batch must be this transaction's, untouched, this site's and this person's", async () => {
      const old = await direct(h.admin, fresh);
      const claim = (tx: ActorTx, id: string) =>
        setAuditContext(tx, {
          source: {
            kind: "import",
            id,
            name: "orders.csv",
            by: { personId: tx.actor, role: null },
          },
        });
      const reuse = async (tx: ActorTx) => {
        await claim(tx, old);
        return old;
      };
      await refusedWhole(() => direct(h.admin, reuse), REFUSED);
      await refusedWhole(
        () =>
          direct(h.admin, async (tx) => {
            await claim(tx, old);
            // A new stamp doesn't make an old batch this transaction's.
            await updateRecord(tx, "import_batch", old, { file_name: "x.csv" });
            return old;
          }),
        REFUSED,
      );
      await refusedWhole(
        () =>
          direct(h.admin, async (tx) => {
            const id = randomUUID();
            await claim(tx, id);
            return id;
          }),
        REFUSED,
      );
      await refusedWhole(
        () =>
          direct(h.admin, async (tx) => (await startBatch(tx, north.id)).id),
        REFUSED,
      );
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            const { id } = await startBatch(tx);
            await tx.client.query("SELECT set_config('hum.actor', $1, true)", [
              siteAdmin,
            ]);
            await tx.client.query(link(id, randomUUID(), {}));
          }),
        REFUSED,
      );
      await refusedWhole(
        () =>
          direct(h.admin, async (tx) => {
            const id = await fresh(tx);
            await tx.client.query("SELECT set_config('hum.source', '', true)");
            return id;
          }),
        REFUSED,
      );
    });

    /** Sets who and which batch the transaction says it is, after the batch was made. */
    const say = (tx: ActorTx, actor: string, batch: string) =>
      tx.client.query(
        `SELECT set_config('hum.actor', $1, true),
                set_config('hum.source', 'import', true),
                set_config('hum.source_named', $2, true)`,
        [
          actor,
          JSON.stringify({
            kind: "import",
            id: batch,
            name: "orders.csv",
            by_id: actor,
          }),
        ],
      );

    it("each check holds when the settings agree with everything else", async () => {
      const link1 = (tx: ActorTx, batch: string) =>
        tx.client.query(link(batch, randomUUID(), {}));
      // Another batch named as the source.
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            const batch = await fresh(tx);
            await say(tx, h.admin, randomUUID());
            await link1(tx, batch);
          }),
        REFUSED,
      );
      // Another Admin's batch.
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            const batch = await fresh(tx);
            await say(tx, siteAdmin, batch);
            await link1(tx, batch);
          }),
        REFUSED,
      );
      // An outside program's own batch.
      for (const kind of ["agent", "integration"] as const) {
        const program = await outside(kind);
        await refusedWhole(
          () =>
            as(program, async (tx) => {
              const batch = await createRecord(tx, "import_batch", {
                site_id: site.id,
                number: 9999,
                kind: "asset",
                file_name: "orders.csv",
                headers: "[]",
                columns: "[]",
                digest: "0".repeat(64),
              });
              await say(tx, program, batch.id);
              await link1(tx, batch.id);
            }),
          REFUSED,
        );
      }
      // Settings dropped between the import row and its work order.
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            const id = randomUUID();
            await tx.client.query(link(await fresh(tx), id, {}));
            await tx.client.query("SELECT set_config('hum.source', '', true)");
            await createRecord(tx, "work_order", bare({ id }));
          }),
        REFUSED,
      );
    });

    it("the person must be an Admin there whose access stands, and no agent or system actor", async () => {
      // An Admin at North only, a Planner here.
      await refusedWhole(() => direct(planner, fresh), REFUSED);
      await refusedWhole(() => direct(former, fresh), REFUSED);
      await direct(siteAdmin, fresh);
      const ended = await h.person("Ended Admin", "Admin");
      await direct(ended, fresh);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "person", ended, {
          access_ended_at: new Date(),
          access_ended_by: h.admin,
        }),
      );
      await refusedWhole(() => direct(ended, fresh), REFUSED);
      for (const kind of ["agent", "integration"] as const) {
        const program = await outside(kind);
        await refusedWhole(
          () => direct(program, fresh),
          /import_refused|audit_entry/,
        );
        await refusedWhole(
          () =>
            as(program, async (tx) => {
              const { id } = await startBatch(tx, site.id, h.admin);
              await tx.client.query(link(id, randomUUID(), {}));
            }),
          REFUSED,
        );
      }
      await refusedWhole(
        () =>
          as("system:import", async (tx) => {
            const { id } = await startBatch(tx, site.id, h.admin);
            await tx.client.query(link(id, randomUUID(), {}));
          }),
        REFUSED,
      );
    });

    it("the work order must be the one the row describes, with no plan, cost or started work", async () => {
      for (const order of [
        { status: "planned" },
        { site_id: north.id, asset_id: farFan, location_id: farLine },
        { unplanned: true },
        { estimated_cost: 5 },
        { lead_id: planner },
        { assignee_ids: JSON.stringify([planner]) },
      ])
        await refusedWhole(() => direct(h.admin, fresh, {}, order), REFUSED);
      await refusedWhole(
        () => direct(h.admin, fresh, { status: "in_progress" }),
        /work_order_import_status_check/,
      );
    });

    it("two rows with one old number are refused before either has its work order", async () => {
      const pair = (source_id: string | null) =>
        as(h.admin, async (tx) => {
          const batch = await fresh(tx);
          const ids = [randomUUID(), randomUUID()];
          for (const id of ids)
            await tx.client.query(link(batch, id, { source_id }));
          for (const id of ids)
            await createRecord(tx, "work_order", bare({ id }));
        });
      await refusedWhole(() => pair("OLD-91"), /work_order_import_duplicate/);
      await pair(null);
    });

    it("an old number is free again once its work order is removed", async () => {
      const id = randomUUID();
      const add = (order: string) =>
        as(h.admin, async (tx) => {
          const row = link(await fresh(tx), order, { source_id: "OLD-92" });
          await tx.client.query(row);
          await createRecord(tx, "work_order", bare({ id: order }));
        });
      await add(id);
      await refusedWhole(() => add(randomUUID()), /import_duplicate/);
      // Undo (#1478) will remove one; today's rules refuse it, so set it here.
      const client = await h.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");
        await client.query(
          "UPDATE work_order SET deleted_at = now() WHERE id = $1",
          [id],
        );
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      await add(randomUUID());
    });

    it("a row can't mark work already in Hum, stand alone, or change", async () => {
      const own = await as(h.admin, (tx) =>
        createRecord(tx, "work_order", bare({ status: "approved" })),
      );
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            await tx.client.query(link(await fresh(tx), own.id, {}));
          }),
        REFUSED,
      );
      await refusedWhole(
        () =>
          as(h.admin, async (tx) => {
            await tx.client.query(link(await fresh(tx), randomUUID(), {}));
          }),
        /foreign key/,
      );
      await assert.rejects(
        as(h.admin, (tx) =>
          tx.client.query("UPDATE work_order_import SET source_id = 'X'"),
        ),
        /add-only/,
      );
    });

    it("a phone or an API caller sending Closed is refused, and To plan still works", async () => {
      const { token } = await h.signIn(planner);
      const send = async (status: string) => {
        const id = randomUUID();
        const res = await h.app.request("http://hum.test/api/sync/push", {
          method: "POST",
          headers: { ...h.bearer(token), "content-type": "application/json" },
          body: JSON.stringify({
            changes: [
              {
                change_id: randomUUID(),
                table: "work_order",
                record_id: id,
                site_id: site.id,
                op: "create",
                base: {},
                fields: {
                  asset_id: fan,
                  location_id: line,
                  status,
                  title: "From a phone",
                  work_type: "corrective",
                  sub_type_id: null,
                  description: null,
                  estimated_hours: null,
                  urgency: "normal",
                },
                made_at: new Date().toISOString(),
              },
            ],
          }),
        });
        const body = await res.text();
        const made = await h.pool.query(
          "SELECT status FROM work_order WHERE id = $1",
          [id],
        );
        return { made: made.rows, body };
      };
      const closed = await send("closed");
      assert.deepEqual(closed.made, [], closed.body);
      const open = await send("approved");
      assert.deepEqual(open.made, [{ status: "approved" }], open.body);
    });
  });
});
