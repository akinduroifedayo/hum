import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import type { Json } from "@hum/sync";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Why a machine stopped, and whether it failed, as separate answers (#1736).
// Invented plants, machines and people only.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
type Answer = Record<string, any>;
const MINUTE = 60_000;
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * MINUTE).toISOString();

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const STAFF = {
  operator: "Viewer",
  reader: "Viewer",
  tech: "Technician",
  other: "Technician",
  planner: "Planner",
  supervisor: "Supervisor",
  manager: "Manager",
  requester: "Requester",
} as const satisfies Record<string, Role>;
type Who = keyof typeof STAFF | "admin";

/** A plant with a feed motor that drives a conveyor, and one person of each kind. */
async function plant() {
  const site = await h.createSite(
    `Elm Plant ${randomUUID().slice(0, 6)}`,
    [],
    ["Viewer"],
    "UTC",
  );
  await noCloseOutRequired(h.pool, site.id);
  const people = {} as Record<Who, { id: string; token: string }>;
  people.admin = { id: h.admin, token: (await h.signIn(h.admin)).token };
  for (const [who, role] of Object.entries(STAFF)) {
    const id = await h.person(`${who} ${randomUUID()}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as Who] = { id, token: (await h.signIn(id)).token };
  }
  const machines = await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const machine = (name: string, parent_id: string | null = null) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        name,
        location_id: line.id,
        parent_id,
      });
    const motor = await machine("Feed motor M-12");
    return {
      line: line.id,
      motor,
      bearing: await machine("Drive-end bearing", motor.id),
      conveyor: await machine("Conveyor CV-03"),
    };
  });
  const as = async (who: Who, method: string, path: string, body?: unknown) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(people[who].token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let parsed: Answer = {};
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { status: res.status, body: parsed, text };
  };
  const ok = async (...args: Parameters<typeof as>) => {
    const res = await as(...args);
    assert.ok(
      res.status < 300,
      `${args[1]} ${args[2]} ${res.status} ${res.text}`,
    );
    return res.body;
  };
  const grant = (who: Who, on = true) => {
    const role = STAFF[who as keyof typeof STAFF];
    return ok("admin", "PATCH", `/api/people/${people[who].id}/roles`, {
      scope: "site",
      site_id: site.id,
      from: [role],
      roles: [role],
      may_record_stops: on,
    });
  };
  await grant("operator");
  const stop = (over: Record<string, Json> = {}) => ({
    id: randomUUID(),
    asset_id: machines.motor.id,
    work_order_id: null,
    stopped_at: ago(40),
    restarted_at: ago(20),
    planned: "unplanned",
    start_uncertain: false,
    ...over,
  });
  const reasons = `/api/sites/${site.id}/stop-reasons`;
  /** Saves the list with each name added or changed, and gives each reason's key by name. */
  const saveReasons = async (
    change: (was: Answer[]) => Answer[],
  ): Promise<Record<string, string>> => {
    const now = await ok("admin", "GET", reasons);
    const saved = await ok("admin", "PUT", reasons, {
      version: now.version,
      reasons: change(
        now.reasons.map((r: Answer) => ({
          key: r.key,
          name: r.name,
          retired: r.retired_at !== null,
        })),
      ),
    });
    return Object.fromEntries(
      saved.reasons.map((r: Answer) => [r.name, r.key]),
    );
  };
  return {
    site,
    people,
    ...machines,
    as,
    ok,
    grant,
    stop,
    reasons,
    saveReasons,
    named: (...names: string[]) =>
      saveReasons((was) => [
        ...was,
        ...names.map((name) => ({ key: null, name, retired: false })),
      ]),
    record: (who: Who, body: object) =>
      as(who, "POST", `/api/sites/${site.id}/asset-downtime`, body),
    command: (who: Who, id: string, body: object) =>
      as(who, "POST", `/api/asset-downtime/${id}/command`, body),
    history: async (who: Who, asset = machines.motor.id) =>
      (await ok(who, "GET", `/api/assets/${asset}/downtime`)).stops as Answer[],
    impact: (who: Who, query = "days=7") =>
      as(who, "GET", `/api/sites/${site.id}/stop-impact?${query}`),
    row: async (id: string) =>
      (
        await h.pool.query<Answer>(
          "SELECT * FROM asset_downtime WHERE id = $1",
          [id],
        )
      ).rows[0] as Answer,
    order: async (lead: Who | null = null, asset = machines.motor.id) => {
      const made = await ok(
        "planner",
        "POST",
        `/api/sites/${site.id}/work-orders`,
        {
          asset_id: asset,
          location_id: null,
          title: `Repair drive ${randomUUID().slice(0, 6)}`,
          work_type: "breakdown",
          sub_type_id: null,
          description: null,
          estimated_hours: 1,
          urgency: "normal",
        },
      );
      const id = made.work_order.id as string;
      if (lead)
        await ok("planner", "PATCH", `/api/work-orders/${id}`, {
          lead_id: people[lead].id,
        });
      return id;
    },
    phone: async (who: Who) => {
      const device = await h.device(people[who].id, `phone-${randomUUID()}`);
      await device.engine.syncUntilDrained();
      return {
        ...device,
        sync: () => device.engine.syncUntilDrained(),
        queue: (body: Record<string, Json>) => {
          const { id: _, ...fields } = body;
          return device.store.create("asset_downtime", site.id, fields)
            .record_id;
        },
        send: (id: string, fields: Record<string, Json>) =>
          device.store.command("asset_downtime", id, fields, site.id),
      };
    },
  };
}

/** An undone work order: today's only one a person at the site can't open. */
async function hide(order: string) {
  await h.pool.query("ALTER TABLE work_order DISABLE TRIGGER USER");
  await h.pool.query("UPDATE work_order SET undone_at = now() WHERE id = $1", [
    order,
  ]);
  await h.pool.query("ALTER TABLE work_order ENABLE TRIGGER USER");
}

describe("a failed motor and the healthy conveyor it stops", () => {
  it("shows two affected assets, one motor failure, no conveyor failure and no 40 minutes", async () => {
    const p = await plant();
    const key = await p.named("Mechanical fault", "Upstream interruption");
    const span = { stopped_at: ago(40), restarted_at: ago(20) };
    const motor = await p.record(
      "operator",
      p.stop({
        ...span,
        stop_reason: {
          key: key["Mechanical fault"] as string,
          text: "Mechanical fault",
        },
        failed: "yes",
        component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
      }),
    );
    assert.equal(motor.status, 200, motor.text);
    const conveyor = await p.record(
      "operator",
      p.stop({
        ...span,
        asset_id: p.conveyor.id,
        stop_reason: {
          key: key["Upstream interruption"] as string,
          text: "Upstream interruption",
        },
        failed: "no",
      }),
    );
    assert.equal(conveyor.status, 200, conveyor.text);

    const { body, text, status } = await p.impact("reader");
    assert.equal(status, 200, text);
    assert.equal(body.affected_assets, 2);
    assert.equal(body.confirmed_failures, 1);
    const of = (asset: string) =>
      body.assets.find((a: Answer) => a.asset.id === asset);
    assert.equal(of(p.motor.id).stopped_ms, 20 * MINUTE);
    assert.equal(of(p.motor.id).confirmed_failures, 1);
    assert.equal(of(p.conveyor.id).stopped_ms, 20 * MINUTE);
    assert.equal(of(p.conveyor.id).confirmed_failures, 0);
    // Nothing in the answer adds the two machines up.
    assert.ok(!text.includes(String(40 * MINUTE)));
    assert.ok(!/total|line/i.test(Object.keys(body).join(" ")));
    // The evidence: whose words, whose answer, and the component as it is named in Hum.
    const [proof] = of(p.motor.id).stops;
    assert.equal(proof.stop_reason.text, "Mechanical fault");
    assert.deepEqual(proof.component, {
      kind: "asset",
      asset_id: p.bearing.id,
      text: "Drive-end bearing",
    });
    assert.equal(proof.answered.failed.by, p.people.operator.id);
    assert.equal(proof.answered.failed.source, "person");
    assert.ok(proof.answered.failed.at);
    const assets = await h.pool.query(
      "SELECT 1 FROM asset WHERE site_id = $1",
      [p.site.id],
    );
    assert.equal(assets.rowCount, 3, "a component makes no asset");
  });
});

describe("nothing but an answer says a machine failed", () => {
  it("not planned or unplanned, the reason, the component, a flag, a spare or a repair job", async () => {
    const p = await plant();
    const key = await p.named("Mechanical fault");
    const order = await p.order("tech");
    const stops = [
      p.stop({
        stopped_at: ago(400),
        restarted_at: ago(390),
        planned: "planned",
      }),
      p.stop({ stopped_at: ago(380), restarted_at: ago(370) }),
      p.stop({
        stopped_at: ago(360),
        restarted_at: ago(350),
        stop_reason: {
          key: key["Mechanical fault"] as string,
          text: "Mechanical fault",
        },
      }),
      p.stop({
        stopped_at: ago(340),
        restarted_at: ago(330),
        component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
      }),
    ];
    for (const stop of stops)
      assert.equal((await p.record("operator", stop)).status, 200);
    const repaired = p.stop();
    assert.equal(
      (await p.record("tech", { ...repaired, work_order_id: order })).status,
      200,
    );
    await p.ok("tech", "PATCH", `/api/work-orders/${order}/close-out`, {
      cause: { key: "other", text: "Seized bearing" },
      component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
      parts_used: [{ name: "Spare bearing", quantity: 1 }],
    });
    await withActor(h.pool, p.people.operator.id, (tx) =>
      createRecord(tx, "equipment_flag", {
        site_id: p.site.id,
        name: "Motor fault light is on",
        location_id: p.line,
        near_asset_id: p.motor.id,
      }),
    );
    for (const stop of await p.history("reader")) {
      assert.equal(stop.failed, "unknown");
      assert.ok(!stop.answered.failed, "nobody answered it");
    }
    const { body } = await p.impact("reader");
    assert.equal(body.confirmed_failures, 0);
    assert.equal(body.unknown_failures, 5);
    assert.equal(body.affected_assets, 1);
  });

  it("keeps a planned changeover planned, and no failure", async () => {
    const p = await plant();
    const key = await p.named("Changeover");
    const stop = p.stop({
      planned: "planned",
      stop_reason: { key: key.Changeover as string, text: "Changeover" },
      failed: "no",
    });
    await p.record("operator", stop);
    const [seen] = await p.history("reader");
    assert.equal(seen?.planned, "planned");
    assert.equal(seen?.stop_reason.text, "Changeover");
    assert.equal(seen?.failed, "no");
    assert.equal((await p.impact("reader")).body.confirmed_failures, 0);
  });
});

describe("reasons the site keeps", () => {
  it("only an Admin edits them, every reader reads them, and nobody else's site", async () => {
    const p = await plant();
    await p.named("Changeover");
    const list = await p.ok("reader", "GET", p.reasons);
    assert.deepEqual(
      list.reasons.map((r: Answer) => r.name),
      ["Changeover"],
    );
    const body = { version: list.version, reasons: [] };
    for (const who of ["tech", "planner", "supervisor", "manager"] as const)
      assert.equal((await p.as(who, "PUT", p.reasons, body)).status, 403, who);
    assert.equal((await p.as("requester", "GET", p.reasons)).status, 404);
    const elsewhere = await plant();
    assert.equal(
      (await elsewhere.as("supervisor", "GET", p.reasons)).status,
      404,
    );
  });

  it("refuses a list from before someone else's edit, and one that drops a reason", async () => {
    const p = await plant();
    await p.named("Changeover");
    const was = await p.ok("admin", "GET", p.reasons);
    await p.named("Supply delay");
    const stale = await p.as("admin", "PUT", p.reasons, {
      version: was.version,
      reasons: [],
    });
    assert.deepEqual(
      [stale.status, stale.body.error],
      [409, "stop_reasons_changed"],
    );
    const now = await p.ok("admin", "GET", p.reasons);
    const dropped = await p.as("admin", "PUT", p.reasons, {
      version: now.version,
      reasons: [],
    });
    assert.deepEqual(
      [dropped.status, dropped.body.error],
      [409, "stop_reason_kept"],
    );
  });

  it("keeps a stop's words and meaning when the reason is renamed, then retired", async () => {
    const p = await plant();
    const key = (await p.named("Jam")).Jam as string;
    const old = p.stop({
      stopped_at: ago(90),
      restarted_at: ago(80),
      stop_reason: { key, text: "Jam" },
    });
    await p.record("operator", old);
    const phone = await p.phone("operator");
    // Picked with no signal before the rename: these words are what they saw.
    const offline = phone.queue(
      p.stop({
        stopped_at: ago(70),
        restarted_at: ago(60),
        stop_reason: { key, text: "Jam" },
      }),
    );
    await p.saveReasons((was) =>
      was.map((r) => ({ ...r, name: "Infeed blocked", retired: false })),
    );
    await phone.sync();
    assert.deepEqual(phone.store.notApplied(), []);
    const fresh = p.stop({
      stopped_at: ago(50),
      restarted_at: ago(40),
      stop_reason: { key, text: "Words nobody gave it" },
    });
    await p.record("operator", fresh);
    await p.saveReasons((was) => was.map((r) => ({ ...r, retired: true })));
    const words = Object.fromEntries(
      (await p.history("reader")).map((s) => [s.id, s.stop_reason.text]),
    );
    assert.deepEqual(words, {
      [old.id]: "Jam",
      [offline]: "Jam",
      [fresh.id]: "Infeed blocked",
    });
  });

  it("tells an unknown reason from none, and leaves old stops uncoded and in sight", async () => {
    const p = await plant();
    // As every stop from before #1736: no such answer at all.
    const old = await withActor(h.pool, p.people.operator.id, (tx) =>
      createRecord(tx, "asset_downtime", {
        site_id: p.site.id,
        asset_id: p.motor.id,
        stopped_at: ago(90),
        restarted_at: ago(80),
      }),
    );
    const unknown = p.stop({
      stop_reason: { key: "unknown", text: "No idea" },
    });
    await p.record("operator", unknown);
    const seen = new Map((await p.history("reader")).map((s) => [s.id, s]));
    assert.deepEqual(seen.get(unknown.id)?.stop_reason, {
      key: "unknown",
      text: "Unknown reason",
    });
    assert.equal(seen.get(old.id)?.stop_reason, null);
    assert.equal(seen.get(old.id)?.failed, "unknown");
    assert.deepEqual(seen.get(old.id)?.answered, {});
    const { body } = await p.impact("reader");
    assert.equal(body.assets[0].stops.length, 2);
    assert.equal(body.uncoded_stops, 1);
  });

  it("refuses a reason or a component the site doesn't have", async () => {
    const p = await plant();
    const elsewhere = await plant();
    const key = (await elsewhere.named("Jam")).Jam as string;
    for (const [over, error] of [
      [{ stop_reason: { key, text: "Jam" } }, "downtime_reason_invalid"],
      [
        { component: { kind: "entry", key: "seal", text: "Seal" } },
        "downtime_component_invalid",
      ],
      // Not inside this machine, and at another site.
      ...[p.conveyor.id, elsewhere.bearing.id].map(
        (asset_id) =>
          [
            { component: { kind: "asset", asset_id, text: "x" } },
            "downtime_component_invalid",
          ] as const,
      ),
    ] as const) {
      const res = await p.record("operator", p.stop(over as never));
      assert.deepEqual([res.status, res.body.error], [409, error]);
    }
    assert.deepEqual(await p.history("reader"), []);
  });

  it("takes a component from the site's own list", async () => {
    const p = await plant();
    await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id FROM site_closeout_setting WHERE site_id = $1",
        [p.site.id],
      );
      await updateRecord(tx, "site_closeout_setting", rows[0].id, {
        components: JSON.stringify([
          { key: "seal", name: "Seal", retired_at: null, retired_by: null },
        ]),
      });
    });
    const stop = p.stop({
      failed: "yes",
      component: { kind: "entry", key: "seal", text: "seal?" },
    });
    await p.record("operator", stop);
    assert.deepEqual((await p.row(stop.id)).component, {
      kind: "entry",
      key: "seal",
      text: "Seal",
    });
  });
});

describe("who answers, and who corrects", () => {
  it("lets whoever may record the stop answer once, then only a Supervisor with a reason", async () => {
    const p = await plant();
    const stop = p.stop();
    await p.record("operator", stop);
    const yes = { kind: "downtime_classify", failed: "yes" };
    for (const [who, status] of [
      ["reader", 403],
      ["planner", 403],
      ["tech", 403],
      ["requester", 403],
    ] as const)
      assert.equal((await p.command(who, stop.id, yes)).status, status, who);
    const elsewhere = await plant();
    assert.equal(
      (await elsewhere.command("operator", stop.id, yes)).status,
      404,
    );
    assert.equal((await p.row(stop.id)).failed, "unknown");

    const done = await p.command("operator", stop.id, yes);
    assert.equal(done.body.downtime.failed, "yes", done.text);
    // The same answer again is a retry; another one is not theirs to give.
    assert.equal((await p.command("operator", stop.id, yes)).status, 200);
    const changed = await p.command("operator", stop.id, {
      kind: "downtime_classify",
      failed: "no",
    });
    assert.deepEqual(
      [changed.status, changed.body.error],
      [409, "downtime_already_answered"],
    );
    const { version } = await p.row(stop.id);
    const correct = {
      kind: "downtime_correct",
      from_version: version,
      reason: "The breaker had tripped, the motor is fine",
      stopped_at: stop.stopped_at,
      restarted_at: stop.restarted_at,
      failed: "no",
    };
    assert.equal((await p.command("operator", stop.id, correct)).status, 403);
    assert.equal(
      (await p.command("supervisor", stop.id, { ...correct, reason: "" }))
        .status,
      400,
    );
    const ruled = await p.command("supervisor", stop.id, correct);
    assert.equal(ruled.body.downtime.failed, "no", ruled.text);
    assert.equal(
      ruled.body.downtime.answered.failed.by,
      p.people.supervisor.id,
    );
    assert.equal(ruled.body.downtime.answered.failed.corrected, true);

    const { rows } = await h.pool.query<Answer>(
      `SELECT created_by, before_value ->> 'failed' AS was, after_value ->> 'failed' AS now
       FROM audit_entry WHERE table_name = 'asset_downtime' AND record_id = $1 ORDER BY id`,
      [stop.id],
    );
    assert.deepEqual(
      rows.map((r) => [r.created_by, r.was, r.now]),
      [
        [p.people.operator.id, null, "unknown"],
        [p.people.operator.id, "unknown", "yes"],
        [p.people.supervisor.id, "yes", "no"],
      ],
    );
    const trail = await p.ok("admin", "GET", `/api/sites/${p.site.id}/audit`);
    assert.match(JSON.stringify(trail), /Did this machine fail\?/);
    // No record of who answered what reads as raw data.
    assert.ok(!/"answered"/.test(JSON.stringify(trail)));
  });

  it("won't let a later answer undo a Supervisor's Unknown", async () => {
    const p = await plant();
    const stop = p.stop({ failed: "yes" });
    await p.record("operator", stop);
    await p.command("supervisor", stop.id, {
      kind: "downtime_correct",
      from_version: 1,
      reason: "Nobody checked the motor",
      stopped_at: stop.stopped_at,
      restarted_at: stop.restarted_at,
      failed: "unknown",
    });
    const again = await p.command("operator", stop.id, {
      kind: "downtime_classify",
      failed: "yes",
    });
    assert.equal(again.body.error, "downtime_already_answered");
    assert.equal((await p.row(stop.id)).failed, "unknown");
  });

  it("words each answer in the history, an explicit Unknown too, and none nobody gave", async () => {
    const p = await plant();
    const key = (await p.named("Jam")).Jam as string;
    await p.saveReasons((was) =>
      was.map((r) => ({ ...r, name: "Infeed blocked" })),
    );
    const stop = p.stop();
    await p.record("operator", stop);
    await p.command("operator", stop.id, {
      kind: "downtime_classify",
      failed: "unknown",
    });
    await p.command("operator", stop.id, {
      kind: "downtime_classify",
      stop_reason: { key, text: "Jam" },
      component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
    });
    await p.command("supervisor", stop.id, {
      kind: "downtime_correct",
      from_version: 3,
      reason: "Checked with the operator",
      stopped_at: stop.stopped_at,
      restarted_at: stop.restarted_at,
      failed: "unknown",
    });
    const { entries } = await p.ok(
      "admin",
      "GET",
      `/api/sites/${p.site.id}/audit`,
    );
    const worded = entries
      .filter((e: Answer) =>
        /Downtime|Stop reasons/.test(JSON.stringify(e.action)),
      )
      .map((e: Answer) => [
        e.action,
        e.fields
          .filter((f: Answer) =>
            /fail|Why it stopped|component|Stop reason/i.test(f.name),
          )
          .map((f: Answer) => [f.name, f.before, f.after]),
      ]);
    assert.deepEqual(worded, [
      [
        "Downtime corrected",
        [["Did this machine fail?", "Unknown", "Unknown"]],
      ],
      [
        "Downtime details added",
        [
          ["Failed component", null, "Drive-end bearing"],
          ["Why it stopped", null, "Jam"],
        ],
      ],
      ["Downtime details added", [["Did this machine fail?", null, "Unknown"]]],
      ["Downtime recorded", []],
      ["Stop reasons changed", [["Stop reason", "Jam", "Infeed blocked"]]],
      ["Stop reasons changed", [["Stop reason", null, "Jam"]]],
    ]);
  });

  it("gives the asset's own read the answers, and who gave them only in its history", async () => {
    const p = await plant();
    await p.record(
      "operator",
      p.stop({
        failed: "yes",
        stop_reason: { key: "unknown", text: "Unknown reason" },
      }),
    );
    const { asset } = await p.ok("reader", "GET", `/api/assets/${p.motor.id}`);
    assert.equal(asset.latest_stop.failed, "yes");
    assert.equal(asset.latest_stop.stop_reason.key, "unknown");
    assert.ok(!("answered" in asset.latest_stop));
    assert.equal(asset.downtime, null);
    const [told] = await p.history("reader");
    assert.equal(told?.answered.failed.by, p.people.operator.id);
  });

  it("lets an assigned Technician answer on their own work only", async () => {
    const p = await plant();
    const order = await p.order("tech");
    const stop = p.stop();
    await p.record("tech", { ...stop, work_order_id: order });
    const yes = { kind: "downtime_classify", failed: "yes" };
    assert.equal((await p.command("other", stop.id, yes)).status, 403);
    assert.equal((await p.command("tech", stop.id, yes)).status, 200);
  });

  it("can't be given another person's name or a source of the sender's choosing", async () => {
    const p = await plant();
    const stop = {
      ...p.stop({ failed: "yes" }),
      answered: {
        failed: {
          by: p.people.supervisor.id,
          by_name: "Someone else",
          at: ago(999),
          source: "machine_mapping",
          corrected: true,
        },
      },
    };
    const res = await p.record("operator", stop);
    const { failed } = res.body.downtime.answered;
    assert.equal(failed.by, p.people.operator.id);
    assert.equal(failed.source, "person");
    assert.equal(failed.corrected, false);
    assert.ok(Date.now() - Date.parse(failed.at) < MINUTE);
  });
});

describe("a hidden work order", () => {
  it("never shows through a stop's answers or the impact", async () => {
    const p = await plant();
    const order = await p.order("tech");
    const stop = p.stop({ failed: "yes" });
    await p.record("tech", { ...stop, work_order_id: order });
    const { rows } = await h.pool.query(
      "SELECT title, code FROM work_order WHERE id = $1",
      [order],
    );
    const before = await p.impact("reader");
    assert.equal(before.body.assets[0].stops[0].work_order.id, order);
    await hide(order);
    for (const who of ["reader", "planner", "supervisor", "admin"] as const) {
      const { body, text } = await p.impact(who);
      assert.ok(!text.includes(order) && !text.includes(rows[0].title), who);
      assert.equal(body.assets[0].stops[0].work_order, null);
      assert.equal(body.confirmed_failures, 1, "the stop itself stays");
      const answer = JSON.stringify(await p.history(who));
      assert.ok(!answer.includes(order) && !answer.includes(rows[0].title));
    }
    // And no right comes from it either.
    const late = await p.command("tech", stop.id, {
      kind: "downtime_classify",
      stop_reason: { key: "unknown", text: "Unknown reason" },
    });
    assert.equal(late.status, 403);
  });
});

describe("the impact read", () => {
  it("is for those who read the site, and dates it can read", async () => {
    const p = await plant();
    const elsewhere = await plant();
    assert.equal((await p.impact("requester")).status, 404);
    const path = `/api/sites/${p.site.id}/stop-impact`;
    assert.equal((await elsewhere.as("manager", "GET", path)).status, 404);
    assert.equal((await p.impact("reader", "from=soon&to=later")).status, 400);
    assert.equal((await p.impact("reader")).status, 200);
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE site_member SET roles = '{}', deleted_at = now() WHERE site_id = $1 AND person_id = $2",
        [p.site.id, p.people.reader.id],
      ),
    );
    assert.equal((await p.impact("reader")).status, 404);
  });

  it("leaves out a stop that ended as the dates began, unless the next one goes on with it", async () => {
    const p = await plant();
    const at = (day: number, hour: number) => {
      const date = new Date(Date.now() - day * 86_400_000);
      date.setUTCHours(hour, 0, 0, 0);
      return date.toISOString();
    };
    const from = at(2, 0).slice(0, 10);
    const dates = `from=${from}&to=${from}`;
    // No reason recorded on either: both would count as uncoded.
    const before = p.stop({ stopped_at: at(3, 22), restarted_at: at(2, 0) });
    const later = p.stop({ stopped_at: at(2, 9), restarted_at: at(2, 10) });
    await p.record("operator", before);
    assert.deepEqual((await p.impact("reader", dates)).body.assets, []);
    await p.record("operator", later);
    const seen = async () => {
      const { body } = await p.impact("reader", dates);
      const [asset] = body.assets;
      return {
        uncoded: body.uncoded_stops,
        started: asset.stops_started,
        carried: asset.carried_in,
        hours: asset.stopped_ms / 3_600_000,
        stops: asset.stops.map((s: Answer) => s.id),
        keys: Object.keys(asset).includes("stop_ids"),
      };
    };
    assert.deepEqual(await seen(), {
      uncoded: 1,
      started: 1,
      carried: 0,
      hours: 1,
      stops: [later.id],
      keys: false,
    });
    const next = p.stop({ stopped_at: at(2, 0), restarted_at: at(2, 1) });
    await p.record("operator", next);
    assert.deepEqual(await seen(), {
      uncoded: 3,
      started: 1,
      carried: 1,
      hours: 2,
      stops: [before.id, next.id, later.id],
      keys: false,
    });
  });

  it("confirms no failure two people answered differently", async () => {
    const p = await plant();
    await p.grant("supervisor");
    await p.record("operator", p.stop({ restarted_at: null, failed: "yes" }));
    const phone = await p.phone("supervisor");
    const told = phone.queue(
      p.stop({ stopped_at: ago(35), restarted_at: null, failed: "no" }),
    );
    await phone.sync();
    assert.deepEqual(phone.store.notApplied(), []);
    const kept = await h.pool.query<Answer>(
      "SELECT failed FROM stop_observation WHERE id = $1",
      [told],
    );
    assert.equal(kept.rows[0]?.failed, "no");
    const { body } = await p.impact("reader");
    assert.equal(body.confirmed_failures, 0);
    assert.equal(body.disputed_failures, 1);
    const [proof] = body.assets[0].stops;
    assert.equal(proof.failed, "yes", "the first answer stands");
    assert.equal(proof.also_reported[0].failed, "no");
    assert.equal(proof.also_reported[0].recorded_by_id, p.people.supervisor.id);
  });
});

describe("with no signal, twice, and from an older phone", () => {
  it("keeps one stop and its answers through a lost reply and a retry with the same ID", async () => {
    const p = await plant();
    const stop = p.stop({
      failed: "yes",
      component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
    });
    for (let i = 0; i < 2; i++) {
      const sent = await p.record("operator", stop);
      assert.equal(sent.status, 200, sent.text);
      assert.equal(sent.body.downtime.version, 1);
    }
    for (const other of [
      { failed: "no" },
      { component: null },
      { stop_reason: { key: "unknown", text: "Unknown reason" } },
    ]) {
      const clash = await p.record("operator", { ...stop, ...other });
      assert.equal(clash.body.error, "downtime_id_taken");
    }
    assert.equal((await p.history("reader")).length, 1);
  });

  it("replays a stop and a later answer in order, once, with the time each was given", async () => {
    const p = await plant();
    const phone = await p.phone("operator");
    const id = phone.queue(p.stop());
    phone.send(id, {
      kind: "downtime_classify",
      failed: "yes",
      stop_reason: { key: "unknown", text: "Unknown reason" },
    });
    await phone.sync();
    await phone.sync();
    assert.deepEqual(phone.store.notApplied(), []);
    const row = await p.row(id);
    assert.equal(row.failed, "yes");
    assert.equal(row.version, 2);
    assert.equal(phone.store.record("asset_downtime", id)?.data.failed, "yes");
    const mine = phone.store.record("asset_downtime", id)?.data
      .answered as Answer;
    // All of what the stop itself said was said at one time, the phone's.
    const { planned } = mine;
    const created = await h.pool.query<{ made_at: string }>(
      "SELECT payload ->> 'made_at' AS made_at FROM sync_change WHERE record_id = $1 AND payload ->> 'op' = 'create'",
      [id],
    );
    assert.equal(planned.at, created.rows[0]?.made_at);
    assert.equal(mine.failed.by, p.people.operator.id);
  });

  it("keeps the first of two offline answers and holds the other on its phone", async () => {
    const p = await plant();
    await p.grant("supervisor");
    const stop = p.stop();
    await p.record("operator", stop);
    const one = await p.phone("operator");
    const two = await p.phone("supervisor");
    one.send(stop.id, { kind: "downtime_classify", failed: "yes" });
    two.send(stop.id, { kind: "downtime_classify", failed: "no" });
    await one.sync();
    await two.sync();
    assert.equal((await p.row(stop.id)).failed, "yes");
    const [held] = two.store.notApplied();
    assert.equal(held?.change.fields.failed, "no");
    assert.equal(held?.detail, "downtime_already_answered");
  });

  it("refuses what was answered before the right was taken away", async () => {
    const p = await plant();
    const stop = p.stop();
    await p.record("operator", stop);
    const phone = await p.phone("operator");
    phone.send(stop.id, { kind: "downtime_classify", failed: "yes" });
    phone.queue(p.stop({ asset_id: p.conveyor.id, failed: "yes" }));
    await p.grant("operator", false);
    await phone.sync();
    assert.equal((await p.row(stop.id)).failed, "unknown");
    assert.deepEqual(await p.history("reader", p.conveyor.id), []);
    assert.deepEqual(
      phone.store.notApplied().map((n) => n.reason),
      ["not_allowed", "not_allowed"],
    );
  });

  it("gives the running stop a second person's answer where it has none", async () => {
    const p = await plant();
    await p.grant("supervisor");
    const first = p.stop({ restarted_at: null });
    await p.record("operator", first);
    const phone = await p.phone("supervisor");
    phone.queue(
      p.stop({ stopped_at: ago(30), restarted_at: null, failed: "yes" }),
    );
    await phone.sync();
    const row = await p.row(first.id);
    assert.equal(row.failed, "yes");
    assert.equal(row.answered.failed.by, p.people.supervisor.id);
    assert.equal(row.created_by, p.people.operator.id);
  });

  it("keeps a second person's answers when their restart makes it a stop of its own", async () => {
    const p = await plant();
    await p.grant("supervisor");
    const mine = await p.phone("operator");
    const theirs = await p.phone("supervisor");
    const first = mine.queue(
      p.stop({ stopped_at: ago(20), restarted_at: null }),
    );
    mine.send(first, { kind: "downtime_restart", restarted_at: ago(10) });
    const again = theirs.queue(
      p.stop({ stopped_at: ago(18), restarted_at: null, failed: "yes" }),
    );
    theirs.send(again, { kind: "downtime_restart", restarted_at: ago(5) });
    await mine.sync();
    await theirs.sync();
    assert.deepEqual(theirs.store.notApplied(), []);
    assert.equal((await p.row(again)).failed, "yes");
    assert.equal(
      (await p.row(again)).answered.failed.by,
      p.people.supervisor.id,
    );
    assert.equal((await p.impact("reader")).body.confirmed_failures, 1);
  });

  it("changes no answer when an older client restarts or corrects the stop", async () => {
    const p = await plant();
    const key = (await p.named("Jam")).Jam as string;
    const stop = p.stop({
      restarted_at: null,
      failed: "yes",
      stop_reason: { key, text: "Jam" },
      component: { kind: "asset", asset_id: p.bearing.id, text: "Bearing" },
    });
    await p.record("operator", stop);
    const was = await p.row(stop.id);
    // As a client from before #1736 sends each: none of the new fields.
    await p.command("operator", stop.id, {
      kind: "downtime_restart",
      restarted_at: ago(15),
    });
    const fixed = await p.command("supervisor", stop.id, {
      kind: "downtime_correct",
      from_version: 2,
      reason: "The clock was an hour out",
      stopped_at: ago(50),
      restarted_at: ago(15),
      planned: "planned",
      start_uncertain: false,
    });
    assert.equal(fixed.status, 200, fixed.text);
    const now = await p.row(stop.id);
    for (const field of ["failed", "stop_reason", "component"])
      assert.deepEqual(now[field], was[field], field);
    assert.deepEqual(now.answered.failed, was.answered.failed);
    assert.equal(now.planned, "planned");
  });

  it("sends the reasons to a phone, so it can offer them offline", async () => {
    const p = await plant();
    await p.named("Changeover");
    const phone = await p.phone("operator");
    const lists = phone.store.records("site_stop_reasons");
    assert.deepEqual(
      lists.map((l) => (l.data.reasons as Answer[])[0]?.name),
      ["Changeover"],
    );
  });
});
