import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditPage,
  type Backlog,
  parseAssetWorkView,
  parseSimilarFixes,
  parseWorkOrderDetail,
  searchWorkOrders,
  stepperOf,
  type WorkOrder,
  workOrderLists,
  workOrderOf,
} from "@hum/session";
import { assetsOf } from "../../mobile/src/assets/store.ts";
import { inboxOf } from "../../mobile/src/inbox/model.ts";
import {
  workOrderRemoved,
  workOrdersOf,
} from "../../mobile/src/work-orders/store.ts";
import { CSV_COPIES, csvQuery } from "../src/full-export-records.ts";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import { undoImportedWorkOrders } from "../src/import-work-order-undo.ts";
import { createReportRelationshipsService } from "../src/report-relationships.ts";
import {
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// How work an import brought in reads afterwards (#1489): written through the
// real writer and triggers as the app's own role, read over the API.

const FILE = "orders.csv";
const YEARS = { from: "2024-01-01", to: "2024-12-31" };

type Order = ValidWorkOrder["order"];
type Row = Partial<Omit<ValidWorkOrder, "order">> & { order?: Partial<Order> };

describe("imported work orders as history (#1489)", () => {
  let h: SyncHarness;
  let site: Site;
  let planner: string;
  let manager: string;
  let viewer: string;
  let outsider: string;
  let line: string;
  let fan: string;
  let numbers = 0;

  before(async () => {
    h = await startSyncHarness();
    planner = await h.person("Priya Planner");
    manager = await h.person("Mona Manager");
    viewer = await h.person("Vera Viewer");
    outsider = await h.person("Olive Outsider");
  });
  after(() => h.close());

  beforeEach(async () => {
    site = await h.createSite(
      "Dallas Plant 02",
      [planner],
      ["Planner", "Technician"],
    );
    await withActor(h.pool, h.admin, async (tx) => {
      for (const [person_id, role] of [
        [manager, "Manager"],
        [viewer, "Viewer"],
      ])
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id,
          roles: [role],
        });
      line = (
        await createRecord(tx, "location", { site_id: site.id, name: "Line 3" })
      ).id;
      fan = (
        await createRecord(tx, "asset", {
          site_id: site.id,
          name: "Quench fan",
          location_id: line,
        })
      ).id;
    });
  });

  const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(h.appPool, actor, fn);

  const valid = ({ order, ...row }: Row): ValidWorkOrder => ({
    result: "valid",
    source_id: null,
    rows: [2],
    origins: [{ source: FILE, row: 2 }],
    people: [],
    ...row,
    order: {
      imported: true,
      site_id: site.id,
      asset_id: fan,
      location_id: line,
      title: "Fan rattles",
      description: null,
      estimated_hours: null,
      work_type: "breakdown",
      urgency: "normal",
      priority: 3,
      status: "closed",
      assignee_ids: [],
      history: [],
      ...order,
    },
  });

  /** What the import runner does around the writer. */
  const bring = (...rows: Row[]) =>
    as(h.admin, async (tx) => {
      const id = randomUUID();
      const role = { role: "Admin", company: true };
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
        site_id: site.id,
        number: ++numbers,
        kind: "asset",
        file_name: FILE,
        headers: "[]",
        columns: "[]",
        digest: "0".repeat(64),
      });
      const batch = { id, site_id: site.id };
      const ids = await writeImportedWorkOrders(tx, batch, rows.map(valid));
      return { batch, ids: ids as [string, ...string[]] };
    });

  const change = (id: string, values: Record<string, unknown>, reason = "") =>
    as(planner, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          reason,
        ]);
      await updateRecord(tx, "work_order", id, values);
    });

  async function get(person: string, path: string) {
    const { token } = await h.signIn(person);
    const res = await h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(token),
    });
    return { status: res.status, body: (await res.json()) as unknown };
  }
  async function read<T>(person: string, path: string): Promise<T> {
    const { status, body } = await get(person, path);
    assert.equal(status, 200, `${path}: ${JSON.stringify(body)}`);
    return body as T;
  }
  const must = <T>(value: T | null | undefined): T => {
    assert.ok(value, "reads as its type");
    return value;
  };
  const detail = async (id: string, person = viewer) =>
    must(parseWorkOrderDetail(await read(person, `/api/work-orders/${id}`)));
  const list = async (person = viewer): Promise<WorkOrder[]> =>
    (
      await read<{ work_orders: unknown[] }>(
        person,
        `/api/sites/${site.id}/work-orders`,
      )
    ).work_orders.map((row) => must(workOrderOf(row)));
  const onAsset = async () =>
    must(
      parseAssetWorkView(await read(viewer, `/api/assets/${fan}/work-orders`)),
    );
  /** The work orders a combined report counts in a period. */
  const reported = async (period: { from: string; to: string }) => {
    const answer = await createReportRelationshipsService({
      pool: h.appPool,
    }).combine(viewer, site.id, {
      period,
      report: {
        activity: "all",
        filters: [{ field: "work_order.status", is: ["closed"] }],
        group: null,
        measures: [{ kind: "count", record: "work_order" }],
      },
    });
    return JSON.stringify(answer);
  };

  // Its days contradict each other: closed before it was completed or raised.
  const conflicting: Row = {
    source_id: "OLD-778",
    rows: [2, 3],
    origins: [
      { source: FILE, row: 2 },
      { source: FILE, row: 3 },
    ],
    people: [2, 3].flatMap((row) => [
      {
        origin: { source: FILE, row },
        field: "completed_by" as const,
        name: "Sam Sample",
        person_id: null,
      },
    ]),
    order: {
      created_on: "2024-05-09",
      due: "2024-05-01",
      started_on: "2024-05-12",
      completed_on: "2024-05-20",
      closed_on: "2024-05-03",
      history: [
        {
          problem: "Bearing noise",
          cause: "Dry bearing",
          remedy: "Greased",
          time_taken: "2 hrs approx",
          parts_used: "Grease x1, seal",
          origins: [{ source: FILE, row: 2 }],
        },
        {
          problem: "Bearing noise",
          remedy: "Bearing replaced",
          origins: [{ source: FILE, row: 3 }],
        },
      ],
    },
  };

  it("shows a Closed order with its own days, people and every line, as the file gave them", async () => {
    const { ids } = await bring(conflicting);
    const mark = {
      source_id: "OLD-778",
      created_on: "2024-05-09",
      due: "2024-05-01",
      started_on: "2024-05-12",
      completed_on: "2024-05-20",
      closed_on: "2024-05-03",
      closed_there: true,
    };
    const shown = await detail(ids[0]);
    assert.deepEqual(shown.work_order.imported, mark);
    assert.match(shown.work_order.code ?? "", /^WO-\d+$/);
    assert.deepEqual(shown.imported_history, {
      people: [{ field: "completed_by", name: "Sam Sample" }],
      lines: [
        {
          problem: "Bearing noise",
          cause: "Dry bearing",
          remedy: "Greased",
          time_taken: "2 hrs approx",
          parts_used: "Grease x1, seal",
        },
        {
          problem: "Bearing noise",
          cause: null,
          remedy: "Bearing replaced",
          time_taken: null,
          parts_used: null,
        },
      ],
    });
    assert.deepEqual(
      stepperOf("closed", shown.events, shown.work_order.imported).map((s) => [
        s.at,
        s.old_day,
      ]),
      [
        [null, "2024-05-09"],
        [null, null],
        [null, null],
        [null, "2024-05-12"],
        [null, "2024-05-20"],
        [null, "2024-05-03"],
      ],
    );
    // History only: nobody's time, no close-out, stock or cost stands behind it.
    assert.deepEqual([shown.time, shown.closeout], [[], null]);
    const posted = await h.pool.query(
      `SELECT (SELECT count(*)::int FROM work_order_time WHERE work_order_id = $1) AS time,
         (SELECT count(*)::int FROM part_movement WHERE work_order_id = $1) AS stock,
         (SELECT count(*)::int FROM work_order_other_cost WHERE work_order_id = $1) AS cost`,
      [ids[0]],
    );
    assert.deepEqual(posted.rows, [{ time: 0, stock: 0, cost: 0 }]);

    for (const orders of [await list(), (await onAsset()).work_orders]) {
      assert.deepEqual(
        orders.map((w) => w.imported),
        [mark],
      );
      assert.deepEqual(
        searchWorkOrders(orders, "old-778").map((w) => w.id),
        [ids[0]],
      );
    }
    assert.equal(
      (await get(outsider, `/api/work-orders/${ids[0]}`)).status,
      404,
    );
  });

  it("says when a file gave no closing day, and sorts that work last", async () => {
    const { ids } = await bring(
      { source_id: "A" },
      { source_id: "B", order: { completed_on: "2023-02-01" } },
      { source_id: "C", order: { closed_on: "2024-02-01" } },
    );
    assert.deepEqual(
      workOrderLists(await list()).closed.map((w) => w.imported?.source_id),
      ["C", "B", "A"],
    );
    const open = await as(planner, async (tx) => {
      const at = new Date();
      return createRecord(tx, "work_order", {
        site_id: site.id,
        asset_id: fan,
        title: "Fan rattles again",
        work_type: "breakdown",
        urgency: "normal",
        status: "approved",
        priority: 3,
        target_from: at,
        finish_by: at,
      });
    });
    const similar = parseSimilarFixes(
      await read(viewer, `/api/work-orders/${open.id}/similar-fixes`),
    );
    assert.deepEqual(
      similar.map((fix) => [ids.indexOf(fix.id), fix.completed_at]),
      [
        [2, "2024-01-31T23:00:00.000Z"],
        [1, "2023-01-31T23:00:00.000Z"],
      ],
    );
    // Work with no closing day is out of similar fixes only.
    assert.equal((await detail(ids[0])).work_order.imported?.source_id, "A");
    assert.ok(
      (await onAsset()).work_orders.some((order) => order.id === ids[0]),
    );
  });

  it("leaves work with no closing day out of similar fixes before the three are picked", async () => {
    const dated = (closed_on: string): Row => ({
      order: { work_type: "corrective", closed_on },
    });
    // The undated ones share the open order's type, so they would rank first.
    const { ids } = await bring(
      { order: { status: "approved" } },
      {},
      {},
      {},
      dated("2024-02-01"),
      dated("2024-02-02"),
      dated("2024-02-03"),
      dated("2024-02-04"),
    );
    const similarTo = async (at: number) => {
      const body = await read<{
        fixes: { id: string; completed_at: unknown }[];
      }>(viewer, `/api/work-orders/${ids[at]}/similar-fixes`);
      for (const fix of body.fixes)
        assert.equal(typeof fix.completed_at, "string");
      return parseSimilarFixes(body).map((fix) => ids.indexOf(fix.id));
    };
    assert.deepEqual(await similarTo(0), [7, 6, 5]);
    // Nothing says what came before a Closed one with no day of its own.
    assert.deepEqual(await similarTo(1), []);
    // A dated Closed one still has the ones before it.
    assert.deepEqual(await similarTo(6), [5, 4]);
  });

  it("keeps completed_at a required date in the published API", () => {
    const { paths, components } = JSON.parse(
      readFileSync(
        new URL("../data/api/openapi.json", import.meta.url),
        "utf8",
      ),
    );
    const found: unknown[] = [];
    const walk = (node: unknown) => {
      if (typeof node !== "object" || node === null) return;
      const { properties, required } = node as {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      if (properties?.completed_at && properties.worked_ms)
        found.push([
          (properties.completed_at as { type: unknown }).type,
          required?.includes("completed_at"),
        ]);
      Object.values(node).forEach(walk);
    };
    walk(paths);
    walk(components);
    assert.ok(found.length > 0);
    for (const shape of found) assert.deepEqual(shape, ["string", true]);
  });

  it("offers an old fix in the words of its own lines", async () => {
    const { ids } = await bring(conflicting, { order: { status: "approved" } });
    const [fix] = parseSimilarFixes(
      await read(viewer, `/api/work-orders/${ids[1]}/similar-fixes`),
    );
    assert.deepEqual(
      [fix?.problem, fix?.cause, fix?.remedy, fix?.parts, fix?.worked_ms],
      ["Bearing noise", "Dry bearing", "Greased; Bearing replaced", [], 0],
    );
    assert.equal(fix?.completed_at, "2024-05-19T22:00:00.000Z");
  });

  it("counts it in reports on the days it carries, never the day Hum got it", async () => {
    await bring(conflicting, { source_id: "NO-DAY" });
    const now = new Date();
    const day = (away: number) =>
      new Date(now.getTime() + away * 86_400_000).toISOString().slice(0, 10);
    const [then, today, before] = [
      await reported(YEARS),
      await reported({ from: day(-2), to: day(2) }),
      await reported({ from: "2024-05-10", to: "2024-12-31" }),
    ];
    assert.match(then, /"value":1\b/);
    assert.match(today, /"value":0\b/);
    assert.match(before, /"value":0\b/);
  });

  it("gives the backlog an open order's own age, or none", async () => {
    const { ids } = await bring(
      { order: { status: "approved", created_on: "2024-03-01" } },
      { order: { status: "planned" } },
    );
    const { orders } = await read<Backlog>(
      viewer,
      `/api/sites/${site.id}/backlog`,
    );
    const opened = new Map(orders.map((o) => [o.id, o.opened_at]));
    assert.equal(opened.get(ids[0]), "2024-02-29T23:00:00.000Z");
    assert.equal(opened.get(ids[1] as string), null);
  });

  it("shows a guest the work, and nobody's name or time", async () => {
    const { ids } = await bring({
      ...conflicting,
      order: { ...conflicting.order, status: "approved" },
    });
    const post = async (path: string, body: object, token = "") => {
      const res = await h.app.request(`http://hum.test${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token && h.bearer(token)),
        },
        body: JSON.stringify(body),
      });
      assert.ok(res.ok, await res.clone().text());
      return (await res.json()) as {
        guest: { id: string };
        link: { token: string };
        token: string;
      };
    };
    const invited = await post(
      `/api/sites/${site.id}/guests`,
      {
        name: "Kai Brandt",
        email: `kai-${randomUUID()}@northside.example`,
        ends_on: "2099-12-31",
      },
      (await h.signIn(planner)).token,
    );
    const { token } = await post(`/api/links/${invited.link.token}`, {
      password: "sample password for tests",
      client: "phone",
      device_id: randomUUID(),
    });
    const ask = () =>
      h.app.request(`http://hum.test/api/work-orders/${ids[0]}`, {
        headers: h.bearer(token),
      });
    assert.equal((await ask()).status, 404);
    await change(ids[0], { assignee_ids: JSON.stringify([invited.guest.id]) });
    const body = await (await ask()).json();
    const shown = must(parseWorkOrderDetail(body));
    assert.equal(shown.work_order.imported?.source_id, "OLD-778");
    assert.deepEqual(shown.imported_history?.people, []);
    assert.deepEqual(
      shown.imported_history?.lines.map((l) => [l.remedy, l.time_taken]),
      [
        ["Greased", null],
        ["Bearing replaced", null],
      ],
    );
    assert.doesNotMatch(JSON.stringify(body), /Sam Sample|2 hrs/);
  });

  it("goes by Hum's own days once reopened, and can no longer be undone", async () => {
    const { batch, ids } = await bring(conflicting);
    await as(manager, async (tx) => {
      await setAuditContext(tx, { role: { role: "Manager", company: false } });
      await tx.client.query("SELECT set_config('hum.reason', 'Noisy', true)");
      await updateRecord(tx, "work_order", ids[0], { status: "in_progress" });
    });
    const shown = await detail(ids[0]);
    assert.equal(shown.work_order.imported?.closed_there, false);
    assert.equal(shown.work_order.imported?.closed_on, "2024-05-03");
    const [step] = stepperOf(
      "in_progress",
      shown.events,
      shown.work_order.imported,
    ).filter((s) => s.state === "current");
    assert.ok(step?.at);
    const undone = await as(h.admin, (tx) => undoImportedWorkOrders(tx, batch));
    assert.equal(undone.result, "blocked");
    assert.equal((await list()).length, 1);
  });

  it("stays out of every read once undone, Cancelled or not, and no phone brings it back", async () => {
    const { batch, ids } = await bring(
      { source_id: "GONE", order: { status: "approved" } },
      { source_id: "KEPT", order: { status: "approved" } },
      { source_id: "SHUT", order: { created_on: "2024-06-01" } },
    );
    const [open, cancelled] = ids as [string, string, string];
    const phone = await h.device(planner, `old-${randomUUID()}`);
    await phone.engine.syncUntilDrained();
    await change(cancelled, { status: "cancelled" }, "Made twice");
    // Edited offline before the undo, and sent after it.
    phone.store.update("work_order", open, { title: "Edited offline" });
    const undone = await as(h.admin, (tx) => undoImportedWorkOrders(tx, batch));
    assert.equal(undone.result, "undone");
    await phone.engine.syncUntilDrained();
    phone.restart();
    await phone.engine.syncUntilDrained();
    assert.deepEqual(
      phone.store
        .records("work_order")
        .filter((r) => ids.includes(r.id) && !r.data.deleted_at),
      [],
    );
    assert.deepEqual(await list(), []);
    assert.deepEqual((await onAsset()).work_orders, []);
    assert.match(await reported(YEARS), /"value":0\b/);
    for (const id of ids)
      assert.equal((await get(viewer, `/api/work-orders/${id}`)).status, 404);
    const { rows } = await h.pool.query<{ title: string; undone: boolean }>(
      "SELECT title, undone_at IS NOT NULL AS undone FROM work_order WHERE id = $1",
      [open],
    );
    assert.deepEqual(rows, [{ title: "Fan rattles", undone: true }]);
  });

  it("leaves a phone's History and open work once undone, at once and reopened offline", async () => {
    const { batch, ids } = await bring(
      { source_id: "SHUT-1", order: { title: "Shut one" } },
      { source_id: "SHUT-2", order: { title: "Shut two" } },
      { source_id: "SHUT-3", order: { title: "Shut three" } },
      { source_id: "OPEN", order: { title: "Open", status: "approved" } },
    );
    const { ids: others } = await bring(
      { source_id: "STAYS", order: { title: "Stays shut" } },
      {
        source_id: "EDITED",
        order: { title: "Stays open", status: "approved" },
      },
    );
    const [shut, , , open] = ids as [string, string, string, string];
    const [stays, edited] = others as [string, string];
    const phone: Device = await h.device(planner, `undo-${randomUUID()}`);
    const shown = (tab: "open" | "closed") =>
      workOrderLists(
        workOrdersOf(
          phone.store,
          site.id,
          { id: planner, name: "Priya Planner", role: "Planner" },
          assetsOf(phone.store, site.id),
        ).orders,
      )
        [tab].map((o) => o.title)
        .sort();
    await phone.engine.syncUntilDrained();
    assert.deepEqual(shown("closed"), [
      "Shut one",
      "Shut three",
      "Shut two",
      "Stays shut",
    ]);
    assert.deepEqual(shown("open"), ["Open", "Stays open"]);

    await change(open, { status: "cancelled" }, "Made twice");
    await phone.engine.syncUntilDrained();
    assert.equal(shown("closed").length, 5);
    const undone = await as(h.admin, (tx) => undoImportedWorkOrders(tx, batch));
    assert.ok(undone.result === "undone");
    assert.deepEqual([undone.removed.length, undone.kept.length], [3, 1]);
    // Made with no signal: one on work the undo took, one on work it left.
    phone.store.update("work_order", open, { title: "Lost edit" });
    phone.store.update("work_order", edited, { title: "Kept edit" });
    assert.equal(phone.store.outbox().length, 2);

    await phone.engine.pull();
    const after = () => {
      assert.deepEqual(shown("closed"), ["Stays shut"]);
      assert.deepEqual(shown("open"), ["Kept edit"]);
      assert.deepEqual(
        [...ids, stays, edited].map((id) => workOrderRemoved(phone.store, id)),
        [true, true, true, true, false, false],
      );
      // The marked rows stay: only the lists leave them out.
      assert.ok(phone.store.record("work_order", shut)?.data.deleted_at);
    };
    after();
    phone.restart();
    after();
    assert.equal(phone.store.outbox().length, 2);

    // Hum refuses the edit on the undone order, and the Inbox still says so.
    await phone.engine.syncUntilDrained();
    after();
    assert.deepEqual(
      inboxOf(phone.store, site.id, ["Planner"], new Map(), planner).items.map(
        (i) => [i.kind, i.record?.id],
      ),
      [["not_applied", open]],
    );
    assert.equal(phone.store.record("work_order", edited)?.version, 2);
  });

  it("is told apart in the export's copy, and in the audit trail after a restore", async () => {
    const { batch, ids } = await bring(conflicting, {
      order: { status: "approved" },
    });
    await change(ids[1] as string, { status: "cancelled" }, "Made twice");
    const { ids: later } = await bring({ source_id: "STAYS" });
    await as(h.admin, (tx) => undoImportedWorkOrders(tx, batch));
    const copy = must(CSV_COPIES.find((c) => c.name === "work-orders"));
    const { rows } = await h.pool.query<{ cells: (string | null)[] }>(
      csvQuery(copy),
    );
    const heads = Object.keys(copy.columns);
    const cell = (id: string, name: string) =>
      rows.find((r) => r.cells[heads.indexOf("id")] === id)?.cells[
        heads.indexOf(name)
      ] ?? null;
    assert.equal(cell(ids[0], "imported_number"), "OLD-778");
    assert.equal(cell(ids[0], "imported_closed_on"), "2024-05-03");
    assert.match(cell(ids[0], "imported_history") ?? "", /Bearing replaced/);
    assert.ok(cell(ids[0], "undone_at") && cell(ids[0], "removed_at"));
    assert.ok(cell(ids[1] as string, "undone_at"));
    assert.equal(cell(ids[1] as string, "removed_at"), null);
    assert.equal(cell(later[0], "undone_at"), null);

    const trail = async () =>
      (
        await read<AuditPage>(
          manager,
          `/api/sites/${site.id}/audit?kind=Work+orders`,
        )
      ).entries.map((row) => JSON.stringify(row));
    const was = await trail();
    // What a restore does last (docs/full-export.md, For restore, 4).
    await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    assert.deepEqual(await trail(), was);
    const text = was.join("\n");
    assert.match(text, /Removed by undoing an import/);
    assert.match(text, /Kept, with its import undone/);
    assert.match(text, /orders\.csv/);
    assert.equal(
      (await detail(later[0])).work_order.imported?.source_id,
      "STAYS",
    );
  });
});
