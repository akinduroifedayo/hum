import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { can } from "@hum/session";
import type { Change, Json } from "@hum/sync";
import {
  changeAssetDowntime,
  stopsByAsset,
} from "../../mobile/src/assets/downtime.ts";
import { inboxOf } from "../../mobile/src/inbox/model.ts";
import { stopReview } from "../../mobile/src/inbox/stop-review.ts";
import { type Answer, ago, MINUTE, stopScene } from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Why a machine stopped, and whether it failed, as separate answers (#1736).
// Invented plants, machines and people only.

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const plant = () => stopScene(h);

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
    const { stopped_at, restarted_at } = p.stop();
    const span = { stopped_at, restarted_at };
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

  it("stamps every answer a new stop is saved with, without looking for earlier ones", async () => {
    const scene = await stopScene(h);
    const { Jam: key } = await scene.saveReasons(() => [
      { key: null, name: "Jam", retired: false },
    ]);
    // Counts each time the database looks for what was said about a stop.
    await h.pool.query(`
      CREATE SEQUENCE looked;
      GRANT USAGE ON SEQUENCE looked TO public;
      ALTER FUNCTION hum_stop_said(uuid, boolean) RENAME TO hum_stop_said_before;
      CREATE FUNCTION hum_stop_said(stop uuid, reports boolean DEFAULT true)
      RETURNS TABLE (answer text, value jsonb, stamp jsonb, seq bigint)
      LANGUAGE sql AS $$
        SELECT nextval('looked');
        SELECT * FROM hum_stop_said_before(stop, reports)
      $$;`);
    try {
      const looks = async () =>
        Number(
          (
            await h.pool.query(
              "SELECT last_value - (NOT is_called)::int AS n FROM looked",
            )
          ).rows[0].n,
        );
      const save = async (over: Record<string, Json>) => {
        const before = Date.now();
        const body = scene.stop(over);
        const was = await looks();
        await scene.ok(
          "operator",
          "POST",
          `/api/sites/${scene.site.id}/asset-downtime`,
          body,
        );
        const looked = (await looks()) - was;
        const { rows } = await h.pool.query(
          "SELECT answered FROM asset_downtime WHERE id = $1",
          [body.id],
        );
        const { answered } = rows[0];
        for (const stamp of Object.values(answered) as Answer[]) {
          assert.equal(stamp.by, scene.people.operator.id);
          assert.equal(stamp.source, "person");
          assert.equal(stamp.corrected, false);
          const at = Date.parse(stamp.at);
          assert.ok(at >= before - 1 && at <= Date.now() + 1, stamp.at);
        }
        return { fields: Object.keys(answered).sort(), looked };
      };
      assert.deepEqual(await save({}), { fields: ["planned"], looked: 0 });
      assert.deepEqual(
        await save({
          stop_reason: { key: key as string, text: "Jam" },
          failed: "yes",
          component: {
            kind: "asset",
            asset_id: scene.bearing.id,
            text: "Drive-end bearing",
          },
        }),
        {
          fields: ["component", "failed", "planned", "stop_reason"],
          looked: 0,
        },
      );
      // An Unknown someone chose, or a "none", is an answer. One nobody gave isn't.
      assert.deepEqual(
        (
          await save({
            planned: "unknown",
            failed: "unknown",
            stop_reason: null,
          })
        ).fields,
        ["failed", "stop_reason"],
      );
      assert.deepEqual(await save({ planned: "unknown" }), {
        fields: [],
        looked: 0,
      });
    } finally {
      await h.pool.query(`
        DROP FUNCTION hum_stop_said(uuid, boolean);
        ALTER FUNCTION hum_stop_said_before(uuid, boolean) RENAME TO hum_stop_said;
        DROP SEQUENCE looked;`);
    }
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
        outside: asset.outside_period.map((s: Answer) => s.id),
        keys: Object.keys(asset).filter((key) => key.endsWith("_ids")),
      };
    };
    assert.deepEqual(await seen(), {
      uncoded: 1,
      started: 1,
      carried: 0,
      hours: 1,
      stops: [later.id],
      outside: [],
      keys: [],
    });
    const next = p.stop({ stopped_at: at(2, 0), restarted_at: at(2, 1) });
    await p.record("operator", next);
    assert.deepEqual(await seen(), {
      uncoded: 2,
      started: 1,
      carried: 1,
      hours: 2,
      stops: [next.id, later.id],
      outside: [before.id],
      keys: [],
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

/**
 * Two phones report the same running stop, so Hum files the second report under
 * the first. What the second person then sends carries their own report's ID.
 */
describe("an answer sent under a report filed with another stop", () => {
  async function twoPhones() {
    const p = await plant();
    await p.grant("other");
    const a = await p.phone("operator");
    const b = await p.phone("other");
    const stop = a.queue(p.stop({ restarted_at: null }));
    const report = (over: Record<string, Json> = {}) =>
      b.queue(p.stop({ stopped_at: ago(30), restarted_at: null, ...over }));
    const shown = () => stopsByAsset(b.store, p.site.id).get(p.motor.id) ?? [];
    const waiting = () => b.store.commandsShown("asset_downtime");
    /** The one stop both phones show, as Hum holds it, and nothing laid over it. */
    const onlyTheStop = async (failed: string) => {
      await b.sync();
      for (const reopened of [false, true]) {
        if (reopened) b.restart();
        assert.deepEqual(
          shown().map((s) => [s.id, s.failed, s.sync]),
          [[stop, failed, "synced"]],
          reopened ? "after the store reopened" : "after the pull",
        );
        assert.deepEqual(waiting(), []);
      }
    };
    const correct = async (failed: string) => {
      const row = await p.row(stop);
      const res = await p.command("supervisor", stop, {
        kind: "downtime_correct",
        from_version: row.version,
        reason: "The belt upstream was off",
        stopped_at: row.stopped_at.toISOString(),
        restarted_at: row.restarted_at?.toISOString() ?? null,
        failed,
      });
      assert.equal(res.status, 200, res.text);
    };
    /** What each of B's commands went out as, oldest first. */
    const commands = async () =>
      (
        await h.pool.query<{ record_id: string; response: Answer }>(
          `SELECT record_id, response FROM sync_change
           WHERE person_id = $1 AND payload ->> 'op' = 'command' ORDER BY sync_seq`,
          [p.people.other.id],
        )
      ).rows;
    return {
      ...p,
      a,
      b,
      stopId: stop,
      report,
      shown,
      waiting,
      onlyTheStop,
      correct,
      commands,
    };
  }
  const answer = { kind: "downtime_classify", failed: "yes" } as const;

  it("gives way to a Supervisor's correction, and still does once the store reopens", async () => {
    const s = await twoPhones();
    await s.a.sync();
    const mine = s.report();
    await s.b.sync();
    changeAssetDowntime(s.b.store, s.stopId, answer);
    assert.equal(s.waiting()[0]?.record_id, mine);
    await s.b.sync();
    assert.equal((await s.row(s.stopId)).failed, "yes");
    await s.correct("no");
    await s.onlyTheStop("no");
  });

  it("names the stop in its receipt, and again when the first reply was lost", async () => {
    const s = await twoPhones();
    await s.a.sync();
    const mine = s.report();
    await s.b.sync();
    const change: Change = {
      change_id: randomUUID(),
      op: "command",
      table: "asset_downtime",
      record_id: mine,
      site_id: s.site.id,
      made_at: ago(5),
      made_offline: true,
      fields: { ...answer },
      base: {},
    };
    const push = async () =>
      (await s.b.transport.push({ changes: [change] })).receipts[0] as Answer;
    const first = await push();
    const { version } = await s.row(s.stopId);
    assert.equal(first.outcome, "applied");
    assert.equal(first.downtime_id, s.stopId);
    assert.equal(first.record_version, version);
    const { replayed, ...again } = await push();
    assert.equal(replayed, true);
    assert.deepEqual(again, first);
    assert.equal((await s.row(s.stopId)).version, version, "applied once");
  });

  it("does when the phone lost the reply and sent it again", async () => {
    const s = await twoPhones();
    await s.a.sync();
    s.report();
    await s.b.sync();
    changeAssetDowntime(s.b.store, s.stopId, answer);
    const [change] = s.waiting();
    assert.ok(change);
    await s.b.transport.push({ changes: [change] });
    const { version } = await s.row(s.stopId);
    s.b.restart();
    await s.b.sync();
    assert.equal((await s.row(s.stopId)).version, version, "applied once");
    await s.correct("no");
    await s.onlyTheStop("no");
  });

  it("does when the report and the answer were both queued before the phone knew", async () => {
    const s = await twoPhones();
    const mine = s.report();
    changeAssetDowntime(s.b.store, mine, answer);
    await s.a.sync();
    await s.b.sync();
    assert.equal((await s.row(s.stopId)).failed, "yes");
    await s.correct("no");
    await s.onlyTheStop("no");
  });

  it("does when the answer was already there, and the command changed nothing", async () => {
    const s = await twoPhones();
    await s.a.sync();
    s.report();
    await s.b.sync();
    changeAssetDowntime(s.b.store, s.stopId, answer);
    await s.command("operator", s.stopId, answer);
    const { version } = await s.row(s.stopId);
    await s.b.sync();
    assert.equal((await s.row(s.stopId)).version, version);
    await s.correct("no");
    await s.onlyTheStop("no");
  });

  for (const ended of [false, true])
    it(`keeps a refused one in the Inbox under its machine${ended ? ", also once the stop has ended" : ""}`, async () => {
      const s = await twoPhones();
      await s.a.sync();
      const mine = s.report();
      await s.b.sync();
      changeAssetDowntime(s.b.store, s.stopId, answer);
      await s.command("operator", s.stopId, { ...answer, failed: "no" });
      if (ended)
        await s.command("operator", s.stopId, {
          kind: "downtime_restart",
          restarted_at: ago(1),
        });
      await s.b.sync();
      for (const reopened of [false, true]) {
        if (reopened) s.b.restart();
        const { items } = inboxOf(s.b.store, s.site.id, ["Technician"]);
        assert.deepEqual(
          items.map((item) =>
            item.kind === "not_applied"
              ? [
                  item.refusal.detail,
                  item.refusal.change.record_id,
                  item.record?.table,
                  item.record?.id,
                ]
              : item.kind,
          ),
          [["downtime_already_answered", mine, "asset", s.motor.id]],
        );
        assert.deepEqual(
          s.shown().map((x) => [x.id, x.failed]),
          [[s.stopId, "no"]],
        );
      }
      // The refusal is under the ID Hum refused, so a discard still answers it.
      const [refusal] = s.b.store.notApplied();
      assert.ok(refusal);
      s.b.store.discard(refusal.change.change_id);
      await s.b.sync();
      await s.b.sync();
      assert.deepEqual(s.b.store.notApplied(), []);
      if (ended) assert.deepEqual(s.b.store.outbox(), []);
    });

  for (const together of [true, false])
    it(`does when the person then restarts it in ${together ? "the same push" : "a later push"}`, async () => {
      const s = await twoPhones();
      await s.a.sync();
      s.report();
      await s.b.sync();
      const restart = {
        kind: "downtime_restart",
        restarted_at: ago(2),
      } as const;
      changeAssetDowntime(s.b.store, s.stopId, answer);
      if (!together) await s.b.sync();
      changeAssetDowntime(s.b.store, s.stopId, restart);
      if (together) {
        const both = s.waiting();
        assert.equal(both.length, 2);
        const { receipts } = await s.b.transport.push({ changes: both });
        assert.deepEqual(
          receipts.map((r) => (r as Answer).downtime_id),
          [s.stopId, s.stopId],
        );
        s.b.store.applyReceipts(receipts);
      }
      await s.b.sync();
      const row = await s.row(s.stopId);
      assert.equal(row.failed, "yes");
      assert.equal(row.restarted_at.toISOString(), restart.restarted_at);
      await s.correct("no");
      await s.onlyTheStop("no");
      assert.deepEqual(s.b.store.outbox(), []);
    });

  for (const pulled of [true, false])
    it(`leaves a restart that made the report its own stop under its own ID, and a later answer with the stop it was given for${pulled ? "" : ", before the next pull too"}`, async () => {
      const s = await twoPhones();
      await s.a.sync();
      // B saw it stop and run again before A's stop began.
      const mine = s.report({ stopped_at: ago(60) });
      if (!pulled) await s.b.sync();
      changeAssetDowntime(s.b.store, mine, answer);
      changeAssetDowntime(s.b.store, mine, {
        kind: "downtime_restart",
        restarted_at: ago(50),
      });
      if (pulled) await s.b.sync();
      else while (s.b.store.pendingCount() > 0) await s.b.engine.push();
      assert.deepEqual(s.b.store.notApplied(), []);
      const [classified, restarted] = await s.commands();
      assert.equal(classified?.response.downtime_id, s.stopId);
      assert.equal(restarted?.response.downtime_id, undefined);
      assert.equal(
        (await s.row(mine)).restarted_at.toISOString().slice(0, 16),
        ago(50).slice(0, 16),
      );
      assert.equal((await s.row(s.stopId)).restarted_at, null);
      if (pulled) assert.deepEqual(s.waiting(), []);
      // The other stop still runs. An answer for it must not go to B's own.
      changeAssetDowntime(s.b.store, s.stopId, {
        kind: "downtime_classify",
        stop_reason: { key: "unknown", text: "Unknown reason" },
      });
      await s.b.sync();
      assert.deepEqual(s.b.store.notApplied(), []);
      assert.equal((await s.row(s.stopId)).stop_reason?.key, "unknown");
      assert.equal((await s.row(mine)).stop_reason, null);
    });

  for (const [refused, pullBetween] of [
    [false, false],
    [true, false],
    [true, true],
  ] as const)
    it(`${refused ? "keeps a refused one findable" : "gives way"} when the report was work started on the spot${pullBetween ? ", with the order pulled before the answer" : ""}`, async () => {
      const s = await twoPhones();
      await s.a.sync();
      const order = s.b.store.createAndStart(
        s.site.id,
        {
          asset_id: s.motor.id,
          location_id: s.line,
          title: "Belt off",
          work_type: "breakdown",
          urgency: "high",
        },
        {
          person_id: s.people.other.id,
          machine_stopped: true,
          timer_snapshot: [],
        },
      );
      if (pullBetween) await s.b.engine.push();
      changeAssetDowntime(s.b.store, order, answer);
      if (pullBetween) {
        await s.b.engine.pull();
        s.b.restart();
        assert.deepEqual(s.b.store.onTheSpotStarts(), []);
        assert.equal(s.b.store.pendingCount(), 1);
      }
      if (refused)
        await s.command("operator", s.stopId, { ...answer, failed: "no" });
      await s.b.sync();
      const [told] = await s.commands();
      assert.equal(told?.record_id, order);
      if (!refused) {
        assert.equal(told?.response.downtime_id, s.stopId);
        await s.correct("no");
        return s.onlyTheStop("no");
      }
      for (const reopened of [false, true]) {
        if (reopened) {
          s.b.restart();
          await s.b.sync();
        }
        const { store } = s.b;
        const [item] = inboxOf(store, s.site.id, ["Technician"]).items;
        assert.ok(item?.kind === "not_applied");
        assert.equal(item.record?.id, s.motor.id);
        assert.equal(item.refusal.change.record_id, order);
        assert.equal(item.refusal.detail, "downtime_already_answered");
        const detail = (role: "Supervisor" | "Technician", lost = false) =>
          stopReview(
            store,
            {
              personId: s.people.other.id,
              roles: [role],
              may: (action) => can(role, action),
              assets: [
                {
                  id: s.motor.id,
                  name: "Feed motor M-12",
                  code: null,
                  state: "active",
                },
              ],
              orders: [],
              schedule: { crews: [] },
            },
            lost ? { ...item.refusal, reason: "not_a_member" } : item.refusal,
            "UTC",
          );
        const supervisor = detail("Supervisor");
        assert.ok(supervisor);
        assert.equal(
          supervisor.record?.id,
          s.motor.id,
          reopened ? "after restart" : "after pull",
        );
        assert.deepEqual(supervisor.different, [
          { label: "Did this machine fail?", value: "No" },
        ]);
        assert.equal(supervisor.canOpen, true);
        assert.match(supervisor.why, /open the stop and correct it/);
        assert.equal(detail("Technician")?.canOpen, false);
        assert.match(detail("Technician")?.why ?? "", /ask a Supervisor/);
        const lost = detail("Supervisor", true);
        assert.equal(lost?.record, null);
        assert.deepEqual(lost?.different, []);
        assert.equal(lost?.canOpen, false);
        assert.equal(store.pendingCount(), 0);
        assert.deepEqual(store.onTheSpotStarts(), []);
        assert.deepEqual(
          store.outbox().map((e) => e.change.change_id),
          [item.id],
        );
      }
      const [refusal] = s.b.store.notApplied();
      assert.ok(refusal);
      s.b.store.discard(refusal.change.change_id);
      await s.b.sync();
      s.b.restart();
      assert.deepEqual(s.b.store.notApplied(), []);
      assert.deepEqual(s.b.store.outbox(), []);
      assert.equal(
        s.b.store.stopSubject(order, refusal.change.change_id).id,
        order,
      );
      assert.equal((await s.row(s.stopId)).failed, "no");
    });
});
