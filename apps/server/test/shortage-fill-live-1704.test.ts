import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  AuditPage,
  PartShortageSource,
  WeekConflicts,
  WorkOrderDetail,
} from "@hum/session";
import type { PullResponse } from "@hum/sync";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const DAY = "2026-12-08";
const WEEK = "2026-12-07";

interface Line {
  id: string;
  requested: number;
  reserved: number;
  shortage: number;
}
interface Answer {
  bin: { on_hand: number; reserved: number; available: number };
  work_orders: { id: string; reservations: Line[] }[];
  before?: Answer;
  time?: WeekConflicts["time"];
  review_token?: string;
}

describe("the week's conflicts, and filling an existing shortage (#1704)", () => {
  let h: SyncHarness;
  let planner: string;
  let otherPlanner: string;
  let technician: string;
  let storekeeper: string;
  let viewer: string;
  let outsider: string;
  let siteId: string;
  let shift: string;
  let place: string;
  let seals = 0;
  const tokens = new Map<string, string>();

  async function send(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const response = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, json: await response.json() };
  }
  async function api<T>(
    who: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const { status, json } = await send(who, method, path, body);
    assert.ok(
      status < 300,
      `${method} ${path}: ${status} ${JSON.stringify(json)}`,
    );
    return json as T;
  }
  const conflicts = (who = planner, site = siteId) =>
    api<WeekConflicts>(
      who,
      "GET",
      `/api/sites/${site}/weeks/${WEEK}/conflicts`,
    );

  async function job(title: string, start: string | null, day = DAY) {
    const { work_order } = await api<WorkOrderDetail>(
      planner,
      "POST",
      `/api/sites/${siteId}/work-orders`,
      {
        asset_id: null,
        location_id: place,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    await api(planner, "PATCH", `/api/work-orders/${work_order.id}`, {
      // Only work with a start names a person, so tests share no conflict.
      lead_id: start ? technician : null,
      scheduled_day: day,
      scheduled_shift_id: shift,
      scheduled_start_time: start,
    });
    return work_order.id;
  }

  /** A seal of its own, with `stock` on the shelf, so tests don't share a bin. */
  async function seal(stock: number) {
    const name = `Example seal ${++seals}`;
    const { part, bin, placement } = await withActor(
      h.pool,
      h.admin,
      async (tx) => {
        const store = await createRecord(tx, "storeroom", {
          site_id: siteId,
          name,
        });
        const bin = await createRecord(tx, "storeroom_bin", {
          site_id: siteId,
          storeroom_id: store.id,
          name: "A01",
        });
        const { rows } = await tx.client.query(
          "SELECT organisation_id FROM site WHERE id = $1",
          [siteId],
        );
        const part = await createRecord(tx, "part", {
          site_id: siteId,
          organisation_id: rows[0].organisation_id,
          name,
          code: `SEAL-${seals}`,
          stock_unit: "each",
        });
        const placement = await createRecord(tx, "part_bin", {
          site_id: siteId,
          storeroom_id: store.id,
          bin_id: bin.id,
          part_id: part.id,
        });
        return { part: part.id, bin: bin.id, placement: placement.id };
      },
    );
    if (stock)
      await api(
        h.admin,
        "POST",
        `/api/sites/${siteId}/parts/opening-balances`,
        {
          source: "person",
          rows: [
            {
              source_ref: name,
              part_id: part,
              bin_id: bin,
              quantity: stock,
              unit_cost: 2,
            },
          ],
        },
      );
    return { part, placement };
  }
  async function reserve(order: string, placement: string, quantity = 1) {
    const reservation_id = randomUUID();
    await api(planner, "POST", `/api/work-orders/${order}/part-reservations`, {
      kind: "reserve_part",
      reservation_id,
      part_bin_id: placement,
      quantity,
    });
    return reservation_id;
  }
  /** Standby holds the one seal, and the pump already asks for one. */
  async function contested(start: string | null = null) {
    const { part, placement } = await seal(1);
    const standby = await job("Example standby service", start);
    const pump = await job("Example pump repair", start);
    const source_id = await reserve(standby, placement);
    const demand_id = await reserve(pump, placement);
    const fill = { fill_id: randomUUID(), source_id, demand_id, quantity: 1 };
    return { part, placement, standby, pump, fill };
  }
  const path = (order: string) =>
    `/api/work-orders/${order}/part-shortage-fills`;
  const review = (order: string, fill: object, who = planner) =>
    api<Answer>(who, "POST", `${path(order)}/preview`, fill);
  const cover = async (order: string) =>
    (
      await api<{ reservations: Line[] }>(
        planner,
        "GET",
        `/api/work-orders/${order}/part-reservations`,
      )
    ).reservations.map((l) => [l.requested, l.reserved, l.shortage]);
  const fills = async (pump: string) =>
    (
      await h.pool.query(
        "SELECT * FROM work_order_part_fill WHERE work_order_id = $1",
        [pump],
      )
    ).rows;

  before(async () => {
    h = await startSyncHarness();
    planner = await h.person("Example Planner");
    otherPlanner = await h.person("Example Second Planner");
    technician = await h.person("Example Technician");
    viewer = await h.person("Example Viewer");
    storekeeper = await h.person("Example Storekeeper");
    outsider = await h.person("Example Outside Planner");
    const site = await h.createSite(
      "Example Assembly",
      [planner, otherPlanner],
      ["Planner"],
    );
    siteId = site.id;
    await h.createSite("Example Packaging", [outsider], ["Planner"]);
    await withActor(h.pool, h.admin, async (tx) => {
      for (const [person_id, role] of [
        [technician, "Technician"],
        [viewer, "Viewer"],
        [storekeeper, "Storekeeper"],
      ])
        await createRecord(tx, "site_member", {
          site_id: siteId,
          person_id,
          roles: [role],
        });
      place = (
        await createRecord(tx, "location", {
          site_id: siteId,
          name: "Example Line",
        })
      ).id;
      shift = (
        await createRecord(tx, "site_shift", {
          site_id: siteId,
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-01-01",
        })
      ).id;
    });
    for (const person of [
      planner,
      otherPlanner,
      technician,
      viewer,
      storekeeper,
      outsider,
      h.admin,
    ])
      tokens.set(person, (await h.signIn(person)).token);
  });
  after(() => h.close());

  it("shows both conflicts, names the jobs, and changes nothing", async () => {
    const { part, standby, pump } = await contested("09:00");
    const answer = await conflicts();
    const [time, ...others] = answer.time;
    assert.deepEqual(others, []);
    assert.equal(time?.kind, "overlap");
    assert.deepEqual(
      [...(time?.work_order_ids ?? [])].sort(),
      [standby, pump].sort(),
    );
    assert.deepEqual(answer.people, [
      { id: technician, name: "Example Technician" },
    ]);
    const [stock, ...more] = answer.parts;
    assert.deepEqual(more, []);
    assert.deepEqual(
      [stock?.part_id, stock?.short, stock?.available, stock?.stock_unit],
      [part, 1, 0, "each"],
    );
    assert.deepEqual(
      stock?.claims.map((c) => [c.work_order_id, c.reserved, c.shortage]),
      [
        [standby, 1, 0],
        [pump, 0, 1],
      ],
    );
    assert.deepEqual(answer.work_orders.map((w) => w.title).sort(), [
      "Example pump repair",
      "Example standby service",
    ]);
    assert.deepEqual(await cover(standby), [[1, 1, 0]]);
    // The other week has neither.
    const other = await api<WeekConflicts>(
      planner,
      "GET",
      `/api/sites/${siteId}/weeks/2026-12-21/conflicts`,
    );
    assert.deepEqual(
      [other.time, other.parts, other.work_orders],
      [[], [], []],
    );
    for (const id of [standby, pump])
      await api(planner, "PATCH", `/api/work-orders/${id}`, { lead_id: null });
    assert.deepEqual((await conflicts()).time, []);
  });

  it("lets a site reader see them, and nobody outside the site", async () => {
    await conflicts(viewer);
    assert.deepEqual(
      await send(
        outsider,
        "GET",
        `/api/sites/${siteId}/weeks/${WEEK}/conflicts`,
      ),
      { status: 404, json: { error: "not_found" } },
    );
    assert.equal(
      (
        await send(
          planner,
          "GET",
          `/api/sites/${siteId}/weeks/2026-12-08/conflicts`,
        )
      ).status,
      400,
    );
  });

  it("fills the pump's own need once, and a retry changes nothing", async () => {
    const { part, placement, standby, pump, fill } = await contested();
    const shown = await review(pump, fill);
    assert.deepEqual(
      [shown.bin.on_hand, shown.bin.reserved, shown.bin.available],
      [1, 1, 0],
    );
    assert.deepEqual(await cover(pump), [[1, 0, 1]], "a review moves nothing");
    const confirm = { ...fill, review_token: shown.review_token };
    const done = await api<Answer>(planner, "POST", path(pump), confirm);
    const again = await api<Answer>(planner, "POST", path(pump), confirm);
    assert.deepEqual(again, done);
    // Requested, reserved, short: one need each, still, and one seal.
    assert.deepEqual(await cover(pump), [[1, 1, 0]]);
    assert.deepEqual(await cover(standby), [[1, 0, 1]]);
    assert.deepEqual([done.bin.on_hand, done.bin.available], [1, 0]);
    assert.equal((await fills(pump)).length, 1);

    // The receipt is one person's one intent.
    for (const [who, body] of [
      [planner, { ...confirm, quantity: 0.5 }],
      [otherPlanner, confirm],
    ] as const)
      assert.deepEqual(await send(who, "POST", path(pump), body), {
        status: 409,
        json: { error: "id_taken" },
      });

    // The displaced need is still first in line, and the pump keeps its seal.
    const { rows } = await h.pool.query(
      "SELECT work_order_id FROM work_order_part_reservation WHERE part_bin_id = $1 ORDER BY queue_position",
      [placement],
    );
    assert.deepEqual(
      rows.map((r) => r.work_order_id),
      [standby, pump],
    );

    // Issue it once and retry: none on hand, and standby still lacks its one.
    const issue = {
      part_bin_id: placement,
      quantity: 1,
      work_order_id: pump,
    };
    const id = randomUUID();
    for (let n = 0; n < 2; n++)
      await api(storekeeper, "POST", `/api/sites/${siteId}/part-issues`, {
        id,
        ...issue,
      });
    const bin = await h.pool.query(
      "SELECT on_hand::float8, reserved::float8 FROM part_bin WHERE id = $1",
      [placement],
    );
    assert.deepEqual(bin.rows, [{ on_hand: 0, reserved: 0 }]);
    assert.deepEqual(await cover(standby), [[1, 0, 1]]);
    assert.ok(!(await conflicts()).parts.some((p) => p.part_id === part));
  });

  it("offers the short job each open job that holds its part, and only those", async () => {
    const { standby, pump, placement, fill } = await contested();
    const sources = async (order: string, who = planner) =>
      (await api<{ sources: PartShortageSource[] }>(who, "GET", path(order)))
        .sources;
    const offer = {
      demand_id: fill.demand_id,
      source_id: fill.source_id,
      part_bin_id: placement,
      reserved: 1,
      quantity: 1,
    };
    const [found, ...others] = await sources(pump);
    assert.deepEqual(others, []);
    const { work_order, ...held } = found ?? {};
    assert.deepEqual(held, offer);
    assert.deepEqual(
      [work_order?.id, work_order?.title],
      [standby, "Example standby service"],
    );
    assert.deepEqual(await sources(standby), [], "it lacks nothing");
    assert.equal((await send(outsider, "GET", path(pump))).status, 404);

    // A second need for it offers the same seal once.
    await reserve(pump, placement);
    assert.deepEqual(
      (await sources(pump)).map((s) => [s.source_id, s.demand_id]),
      [[fill.source_id, fill.demand_id]],
    );

    await api(planner, "POST", `/api/work-orders/${standby}/cancel`, {
      from: "approved",
      reason: "Example service no longer needed",
    });
    assert.deepEqual(await sources(pump), []);
  });

  it("refuses a confirmation once another job has the seal", async () => {
    const { standby, pump, placement, fill } = await contested();
    const third = await job("Example fan repair", null);
    const rival = {
      fill_id: randomUUID(),
      source_id: fill.source_id,
      demand_id: await reserve(third, placement),
      quantity: 1,
    };
    const [a, b] = [
      await review(pump, fill),
      await review(third, rival, otherPlanner),
    ];
    const answers = await Promise.all([
      send(planner, "POST", path(pump), {
        ...fill,
        review_token: a.review_token,
      }),
      send(otherPlanner, "POST", path(third), {
        ...rival,
        review_token: b.review_token,
      }),
    ]);
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
    assert.deepEqual(answers.find((r) => r.status === 409)?.json, {
      error: "part_reservation_review_required",
    });
    const held = [
      ...(await cover(standby)),
      ...(await cover(pump)),
      ...(await cover(third)),
    ];
    assert.equal(
      held.reduce((sum, [, reserved]) => sum + (reserved ?? 0), 0),
      1,
    );
    assert.equal(held.length, 3, "every need is kept, and none is added");
  });

  it("asks for another review when a check or the plan changed, and warns of the overlap", async () => {
    const { pump, fill } = await contested("10:00");
    const confirm = async (token?: string) =>
      send(planner, "POST", path(pump), {
        ...fill,
        ...(token ? { review_token: token } : {}),
      });
    const refused = {
      status: 409,
      json: { error: "part_reservation_review_required" },
    };
    assert.deepEqual(await confirm(), refused);
    const first = await review(pump, fill);
    assert.equal(first.time?.[0]?.kind, "overlap");
    await api(
      planner,
      "PUT",
      `/api/work-orders/${pump}/readiness/permit_or_lockout`,
      {
        applies: true,
      },
    );
    assert.deepEqual(await confirm(first.review_token), refused);
    const second = await review(pump, fill);
    await api(planner, "PATCH", `/api/work-orders/${pump}`, {
      scheduled_start_time: "07:00",
    });
    assert.deepEqual(await confirm(second.review_token), refused);
    assert.deepEqual(await cover(pump), [[1, 0, 1]]);
    const third = await review(pump, fill);
    assert.deepEqual(third.time, []);
    assert.equal((await confirm(third.review_token)).status, 200);
    // Filling stock meets no permit, and starts and moves nothing else.
    const { work_order } = await api<WorkOrderDetail>(
      planner,
      "GET",
      `/api/work-orders/${pump}`,
    );
    assert.equal(
      work_order.readiness.find((c) => c.check === "permit_or_lockout")?.met,
      false,
    );
    assert.equal(work_order.scheduled_start_time, "07:00");
  });

  it("keeps it to planners of the site, between two open jobs' own lines", async () => {
    const { pump, standby, fill, placement } = await contested();
    for (const end of ["", "/preview"]) {
      assert.equal(
        (await send(technician, "POST", path(pump) + end, fill)).status,
        403,
      );
      assert.equal(
        (await send(outsider, "POST", path(pump) + end, fill)).status,
        404,
      );
    }
    const status = async (order: string, body: object) =>
      (await send(planner, "POST", `${path(order)}/preview`, body)).status;
    assert.equal(await status(standby, fill), 404, "the need isn't that job's");
    assert.equal(await status(pump, { ...fill, quantity: 2 }), 409);
    assert.equal(await status(pump, { ...fill, quantity: 0.0001 }), 400);
    assert.equal(await status(pump, { ...fill, extra: 1 }), 400);
    const elsewhere = await reserve(standby, (await seal(1)).placement);
    assert.equal(await status(pump, { ...fill, source_id: elsewhere }), 400);
    const own = await reserve(pump, placement);
    assert.equal(
      await status(pump, {
        ...fill,
        demand_id: own,
        source_id: fill.demand_id,
      }),
      400,
    );
    const { review_token } = await review(pump, fill);
    await api(planner, "POST", `/api/work-orders/${standby}/cancel`, {
      from: "approved",
      reason: "Example service no longer needed",
    });
    assert.deepEqual(
      await send(planner, "POST", path(pump), { ...fill, review_token }),
      { status: 409, json: { error: "work_order_locked" } },
    );
    assert.deepEqual(await fills(pump), []);
  });

  it("leaves the general move adding its own need", async () => {
    const { pump, standby, fill } = await contested();
    const move = {
      kind: "move_part_reservation",
      reservation_id: randomUUID(),
      source_id: fill.source_id,
      destination_work_order_id: pump,
      quantity: 1,
    };
    const at = `/api/work-orders/${standby}/part-reservations`;
    const { review_token } = await api<Answer>(
      planner,
      "POST",
      `${at}/preview`,
      move,
    );
    await api(planner, "POST", at, { ...move, review_token });
    assert.deepEqual((await cover(pump)).sort(), [
      [1, 0, 1],
      [1, 1, 0],
    ]);
  });

  it("puts the fill in both jobs' records, once, and sends phones the new cover", async () => {
    const { pump, standby, fill } = await contested();
    const { review_token } = await review(pump, fill);
    await api(planner, "POST", path(pump), { ...fill, review_token });
    const { rows } = await h.pool.query(
      `SELECT table_name, action, created_by, after_value ->> 'quantity' AS quantity
       FROM audit_entry WHERE record_id = $1`,
      [fill.fill_id],
    );
    assert.deepEqual(rows, [
      {
        table_name: "work_order_part_fill",
        action: "create",
        created_by: planner,
        quantity: "1.000",
      },
    ]);
    const trail = await api<AuditPage>(
      h.admin,
      "GET",
      `/api/sites/${siteId}/audit`,
    );
    assert.ok(
      JSON.stringify(trail).includes("Shortage filled from another job"),
    );
    await assert.rejects(
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "work_order_part_fill", fill.fill_id, { quantity: 2 }),
      ),
      /part_fill_immutable/,
    );
    const events = await h.pool.query(
      `SELECT record_id FROM hum_event WHERE kind = 'work_parts_moved'
         AND payload ->> 'reservation_id' = $1`,
      [fill.demand_id],
    );
    assert.deepEqual(
      events.rows.map((e) => e.record_id).sort(),
      [pump, standby].sort(),
    );
    const pulled = await api<PullResponse>(
      technician,
      "POST",
      "/api/sync/pull",
      {
        cursors: {},
      },
    );
    const pulledRows =
      pulled.pages.find((page) => page.site_id === siteId)?.rows ?? [];
    const synced = (id: string) => {
      const row = pulledRows.find((r) => r.row.id === id)?.row;
      return [Number(row?.reserved), Number(row?.shortage)];
    };
    assert.deepEqual(
      [synced(fill.demand_id), synced(fill.source_id)],
      [
        [1, 0],
        [0, 1],
      ],
    );
    // The receipt is the server's own bookkeeping.
    assert.ok(
      !pulledRows.some((r) => String(r.table) === "work_order_part_fill"),
    );
  });
});
