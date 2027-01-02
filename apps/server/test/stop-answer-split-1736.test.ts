import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Json } from "@hum/sync";
import {
  changeAssetDowntime,
  stopsByAsset,
} from "../../mobile/src/assets/downtime.ts";
import {
  type Answer,
  ago,
  type StopPerson,
  stopScene,
} from "./stop-scene-1736.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Two people report one machine, so Hum files the second report under the first
// stop. A later restart can show they saw two stops (#1734). What a person
// answered belongs to their own report and goes with it (#1736).

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

const UNKNOWN = { key: "unknown", text: "Unknown reason" };

/** A has reported a stop. B reports the same machine, and can end theirs at a time that makes it another stop. */
async function grouped({
  overlap = false,
  first = {},
}: {
  overlap?: boolean;
  first?: Record<string, Json>;
} = {}) {
  const p = await stopScene(h);
  for (const who of ["other", "tech", "supervisor"] as const)
    await p.grant(who);
  const a = await p.phone("operator");
  const b = await p.phone("other");
  const [aFrom, bFrom, bTo] = overlap ? [40, 38, 5] : [20, 60, 50];
  const stop = a.queue(
    p.stop({ stopped_at: ago(aFrom), restarted_at: null, ...first }),
  );
  if (overlap)
    a.send(stop, { kind: "downtime_restart", restarted_at: ago(10) });
  await a.sync();
  const ends = ago(bTo);
  let mine = "";
  const state = async (id: string) => {
    const row = id ? await p.row(id) : undefined;
    return row && [row.failed, row.answered.failed?.by ?? null];
  };
  return {
    ...p,
    a,
    b,
    stop,
    ends,
    get mine() {
      return mine;
    },
    /** B's own report, as their phone queues it. */
    report: (over: Record<string, Json> = {}) => {
      mine = b.queue(
        p.stop({ stopped_at: ago(bFrom), restarted_at: null, ...over }),
      );
      return mine;
    },
    answer: (fields: Record<string, Json>) =>
      b.send(mine, { kind: "downtime_classify", ...fields }),
    end: () => b.send(mine, { kind: "downtime_restart", restarted_at: ends }),
    /** Who says what of a failure on each stop, as Hum holds them. */
    said: async () => ({ a: await state(stop), b: await state(mine) }),
    /** What each phone shows after it downloads, by stop. */
    shown: async () => {
      await a.sync();
      await b.sync();
      const read = (store: typeof a.store) =>
        Object.fromEntries(
          (stopsByAsset(store, p.site.id).get(p.motor.id) ?? []).map((s) => [
            s.id === stop ? "a" : s.id === mine ? "b" : s.id,
            [s.failed, s.restarted_at !== null, s.sync],
          ]),
        );
      return [read(a.store), read(b.store)];
    },
    counts: async () => {
      const { body, status, text } = await p.impact("reader");
      assert.equal(status, 200, text);
      const { confirmed_failures, unknown_failures, disputed_failures } = body;
      return [confirmed_failures, disputed_failures, unknown_failures];
    },
    third: async (over: Record<string, Json>) => {
      const c = await p.phone("tech");
      c.queue(p.stop({ stopped_at: ago(15), restarted_at: null, ...over }));
      await c.sync();
    },
    /** Every answer on the machine, and the stop whose correction settled it. */
    settled: async () => {
      const { body } = await p.impact("reader");
      const name = (id: string | null) =>
        id && (id === stop ? "a" : id === mine ? "b" : "c");
      return Object.fromEntries(
        body.assets
          .flatMap((asset: Answer) => asset.stops)
          .flatMap((each: Answer) => [each, ...each.also_reported])
          .map((each: Answer) => [
            name(each.id),
            [each.failed, name(each.failed_settled_by)],
          ]),
      );
    },
    correct: async (failed: string, reason: string, on = stop) => {
      const row = await p.row(on);
      const res = await p.command("supervisor", on, {
        kind: "downtime_correct",
        from_version: row.version,
        reason,
        stopped_at: row.stopped_at.toISOString(),
        restarted_at: row.restarted_at?.toISOString() ?? null,
        failed,
      });
      assert.equal(res.status, 200, res.text);
    },
    by: (who: StopPerson) => p.people[who].id,
  };
}

describe("a report that turns out to be a stop of its own", () => {
  for (const overlap of [false, true])
    for (const how of ["in the report", "in a later answer"] as const)
      for (const pushes of ["one push", "separate pushes"] as const)
        it(`takes its answer with it: ${overlap ? "overlapping" : "apart"}, ${how}, ${pushes}`, async () => {
          const s = await grouped({ overlap });
          s.report(how === "in the report" ? { failed: "yes" } : {});
          const step = async () => {
            if (pushes === "separate pushes") await s.b.sync();
          };
          await step();
          if (how !== "in the report") s.answer({ failed: "yes" });
          const given = s.b.store
            .outbox()
            .find((e) => e.change.fields.failed === "yes")?.change.made_at;
          await step();
          if (pushes === "separate pushes")
            assert.deepEqual((await s.said()).a, ["yes", s.by("other")]);
          s.end();
          if (pushes === "one push") {
            const changes = s.b.store.outbox().map((e) => e.change);
            const { receipts } = await s.b.transport.push({ changes });
            assert.ok(receipts.every((r) => r.outcome === "applied"));
            s.b.store.applyReceipts(receipts);
          }
          await s.b.sync();
          assert.deepEqual(s.b.store.notApplied(), []);
          assert.deepEqual(await s.said(), {
            a: ["unknown", null],
            b: ["yes", s.by("other")],
          });
          const { failed } = (await s.row(s.mine)).answered;
          assert.equal(failed.corrected, false);
          if (given) assert.equal(failed.at, given);
          // One person said one machine failed, once.
          assert.deepEqual(await s.counts(), overlap ? [1, 0, 0] : [1, 0, 1]);
          const both = {
            a: ["unknown", overlap, "synced"],
            b: ["yes", true, "synced"],
          };
          assert.deepEqual(await s.shown(), [both, both]);
          s.b.restart();
          assert.deepEqual(await s.shown(), [both, both]);
          assert.deepEqual(s.b.store.commandsShown("asset_downtime"), []);
        });

  it("does so once when every reply is lost and every change sent again", async () => {
    const s = await grouped();
    s.report();
    s.answer({ failed: "yes" });
    s.end();
    const changes = s.b.store.outbox().map((e) => e.change);
    for (const change of changes)
      await s.b.transport.push({ changes: [change] });
    const was = [await s.row(s.stop), await s.row(s.mine)];
    s.b.restart();
    await s.b.sync();
    const again = await s.b.transport.push({ changes });
    assert.ok(again.receipts.every((r) => r.replayed));
    assert.deepEqual([await s.row(s.stop), await s.row(s.mine)], was);
    assert.deepEqual(await s.said(), {
      a: ["unknown", null],
      b: ["yes", s.by("other")],
    });
    assert.deepEqual(await s.counts(), [1, 0, 1]);
    assert.equal(
      (
        await h.pool.query("SELECT 1 FROM stop_answer WHERE report_id = $1", [
          s.mine,
        ])
      ).rowCount,
      1,
    );
  });

  for (const how of ["in the report", "in a later answer"] as const)
    it(`takes all three answers, each with its own stamp: ${how}`, async () => {
      const s = await grouped();
      const key = (await s.named("Jam")).Jam as string;
      const three = {
        stop_reason: { key, text: "Jam" },
        failed: "yes",
        component: { kind: "asset", asset_id: s.bearing.id, text: "Bearing" },
      };
      s.report(how === "in the report" ? three : {});
      if (how !== "in the report") s.answer(three);
      await s.b.sync();
      assert.equal((await s.row(s.stop)).stop_reason.text, "Jam");
      s.end();
      await s.b.sync();
      const a = await s.row(s.stop);
      assert.deepEqual(
        [a.stop_reason, a.failed, a.component, Object.keys(a.answered)],
        [null, "unknown", null, ["planned"]],
      );
      const b = await s.row(s.mine);
      assert.deepEqual(
        [b.stop_reason, b.failed, b.component.asset_id],
        [{ key, text: "Jam" }, "yes", s.bearing.id],
      );
      for (const field of ["stop_reason", "failed", "component"])
        assert.equal(b.answered[field].by, s.by("other"));
      assert.equal(a.answered.planned.by, s.by("operator"));
    });
});

describe("what stays on the stop it left", () => {
  const split = async (s: Awaited<ReturnType<typeof grouped>>) => {
    s.end();
    await s.b.sync();
    assert.deepEqual(s.b.store.notApplied(), []);
  };

  it("the person's own answer given before", async () => {
    const s = await grouped({ first: { failed: "yes" } });
    const was = (await s.row(s.stop)).answered.failed;
    s.report();
    s.answer({ failed: "yes" });
    await split(s);
    assert.deepEqual((await s.row(s.stop)).answered.failed, was);
    assert.deepEqual(await s.said(), {
      a: ["yes", s.by("operator")],
      b: ["yes", s.by("other")],
    });
    // Two stops, and two people who each saw one failure.
    assert.deepEqual(await s.counts(), [2, 0, 0]);
  });

  it("the person's own answer given after, though the stop already said so", async () => {
    const s = await grouped();
    s.report({ failed: "yes" });
    await s.b.sync();
    const { version } = await s.row(s.stop);
    s.a.send(s.stop, { kind: "downtime_classify", failed: "yes" });
    const at = s.a.store.commandsShown("asset_downtime")[0]?.made_at;
    await s.a.sync();
    assert.equal((await s.row(s.stop)).version, version, "nothing changed yet");
    await split(s);
    assert.deepEqual((await s.said()).a, ["yes", s.by("operator")]);
    assert.equal((await s.row(s.stop)).answered.failed.at, at);
  });

  for (const where of ["with the stop", "in an answer"] as const)
    it(`an explicit Unknown given ${where}, with its stamp`, async () => {
      const unknown = { failed: "unknown", stop_reason: UNKNOWN };
      const s = await grouped({
        first: where === "with the stop" ? unknown : {},
      });
      if (where !== "with the stop") {
        s.a.send(s.stop, { kind: "downtime_classify", ...unknown });
        await s.a.sync();
      }
      const key = (await s.named("Jam")).Jam as string;
      const { answered: was } = await s.row(s.stop);
      assert.equal(was.failed.by, s.by("operator"));
      s.report();
      s.answer({ failed: "yes", stop_reason: { key, text: "Jam" } });
      await s.b.sync();
      assert.equal((await s.row(s.stop)).stop_reason.key, key);
      await split(s);
      const row = await s.row(s.stop);
      assert.deepEqual(
        [row.failed, row.stop_reason, row.answered],
        ["unknown", UNKNOWN, was],
      );
    });

  for (const failed of ["yes", "no"])
    it(`a third person's ${failed}, kept on their report until then`, async () => {
      const s = await grouped();
      s.report({ failed: "yes" });
      await s.b.sync();
      await s.third({ failed });
      assert.deepEqual(
        await s.counts(),
        failed === "no" ? [0, 1, 0] : [1, 0, 0],
      );
      await split(s);
      assert.deepEqual(await s.said(), {
        a: [failed, s.by("tech")],
        b: ["yes", s.by("other")],
      });
      assert.deepEqual(
        await s.counts(),
        failed === "no" ? [1, 0, 0] : [2, 0, 0],
      );
    });

  it("nothing, when all that is left is a report that didn't know", async () => {
    const s = await grouped();
    await s.third({ failed: "unknown" });
    s.report({ failed: "yes" });
    await split(s);
    // That report says so for itself. It never put its Unknown on the stop.
    assert.deepEqual((await s.said()).a, ["unknown", null]);
    assert.deepEqual(await s.counts(), [1, 0, 1]);
  });

  it("an answer someone gave on the stop itself", async () => {
    const s = await grouped();
    const given = await s.command("supervisor", s.stop, {
      kind: "downtime_classify",
      failed: "no",
    });
    assert.equal(given.status, 200, given.text);
    s.report();
    await split(s);
    assert.deepEqual(await s.said(), {
      a: ["no", s.by("supervisor")],
      b: ["unknown", null],
    });
  });

  for (const when of ["before", "after"] as const)
    it(`a Supervisor's correction made ${when} it left, with its reason`, async () => {
      const s = await grouped();
      s.report();
      s.answer({ failed: "yes" });
      await s.b.sync();
      if (when === "before") await s.correct("no", "The belt upstream was off");
      await split(s);
      if (when === "after") await s.correct("no", "The belt upstream was off");
      const a = await s.row(s.stop);
      assert.equal(a.correction_reason, "The belt upstream was off");
      assert.deepEqual(
        [a.failed, a.answered.failed.by, a.answered.failed.corrected],
        ["no", s.by("supervisor"), true],
      );
      const b = await s.row(s.mine);
      assert.equal(b.correction_reason, null);
      assert.deepEqual(
        [b.failed, b.answered.failed.by, b.answered.failed.corrected],
        ["yes", s.by("other"), false],
      );
      assert.deepEqual(await s.counts(), [1, 0, 0]);
    });

  for (const overlap of [false, true])
    it(`each side of a dispute, each on its own stop: ${overlap ? "overlapping" : "apart"}`, async () => {
      const s = await grouped({ overlap, first: { failed: "no" } });
      s.report({ failed: "yes" });
      await s.b.sync();
      assert.deepEqual(await s.counts(), [0, 1, 0]);
      await split(s);
      assert.deepEqual(await s.said(), {
        a: ["no", s.by("operator")],
        b: ["yes", s.by("other")],
      });
      // Apart they are two stops that agree with themselves. Overlapping, they
      // are one interruption two people still answer differently.
      assert.deepEqual(await s.counts(), overlap ? [0, 1, 0] : [1, 0, 0]);
    });

  it("says so in the machine's history, and names no work order", async () => {
    const s = await grouped();
    const order = await s.order("other");
    s.report({ work_order_id: order, failed: "yes" });
    await split(s);
    const { entries: trail } = await s.ok(
      "admin",
      "GET",
      `/api/sites/${s.site.id}/audit`,
    );
    const entry = trail.find(
      (e: Answer) => e.action === "An answer moved to another stop",
    );
    assert.ok(entry, JSON.stringify(trail.map((e: Answer) => e.action)));
    assert.deepEqual(
      entry.fields.map((f: Answer) => [f.name, f.before, f.after]),
      [["Did this machine fail?", "Yes", "Unknown"]],
    );
    // Nor the work order B's report named, which A's reader may not open.
    assert.ok(!JSON.stringify(entry).includes(order));
    // The answer itself is told once, by the stop's own entry.
    assert.equal(
      trail.filter((e: Answer) => /details added/.test(e.action)).length,
      1,
    );
  });
});

describe("a correction and a split that overlaps it", () => {
  const split = async (s: Awaited<ReturnType<typeof grouped>>) => {
    s.end();
    await s.b.sync();
    assert.deepEqual(s.b.store.notApplied(), []);
  };
  for (const when of ["before", "after"] as const)
    for (const [failed, said, counts] of [
      ["no", "yes", [0, 0, 0]],
      ["yes", "no", [1, 0, 0]],
      ["unknown", "yes", [0, 0, 1]],
    ] as const)
      it(`stays settled at ${failed}, made ${when} it`, async () => {
        const s = await grouped({ overlap: true });
        s.report({ failed: said });
        await s.b.sync();
        if (when === "after") await split(s);
        await s.correct(failed, "Checked the motor");
        assert.deepEqual(await s.counts(), counts);
        if (when === "before") await split(s);
        assert.deepEqual(await s.counts(), counts);
        // B's stop keeps what B said. The evidence says what settled it.
        assert.deepEqual(await s.said(), {
          a: [failed, s.by("supervisor")],
          b: [said, s.by("other")],
        });
        assert.deepEqual(await s.settled(), {
          a: [failed, null],
          b: [said, "a"],
        });
      });

  it("is disputed again by an answer Hum receives later", async () => {
    const s = await grouped({ overlap: true });
    s.report({ failed: "yes" });
    await s.b.sync();
    await s.correct("no", "Checked the motor");
    await split(s);
    await s.third({ failed: "yes" });
    assert.deepEqual(await s.counts(), [0, 1, 0]);
    assert.deepEqual(await s.settled(), {
      a: ["no", null],
      b: ["yes", "a"],
      c: ["yes", null],
    });
  });

  it("settles what Hum had by the time it arrived, though it was made before", async () => {
    const s = await grouped({ overlap: true, first: { failed: "yes" } });
    const boss = await s.phone("supervisor");
    const row = await s.row(s.stop);
    boss.send(s.stop, {
      kind: "downtime_correct",
      from_version: row.version,
      reason: "Checked the motor",
      stopped_at: row.stopped_at.toISOString(),
      restarted_at: row.restarted_at.toISOString(),
      failed: "yes",
    });
    s.report({ failed: "no" });
    await s.b.sync();
    assert.deepEqual(await s.counts(), [0, 1, 0]);
    await boss.sync();
    assert.deepEqual(boss.store.notApplied(), []);
    assert.deepEqual(await s.counts(), [1, 0, 0]);
    await split(s);
    assert.deepEqual(await s.counts(), [1, 0, 0]);
  });

  it("is disputed by another on the other stop, until they agree", async () => {
    const s = await grouped({ overlap: true });
    s.report({ failed: "yes" });
    await s.b.sync();
    await split(s);
    await s.correct("no", "Checked the motor");
    await s.correct("yes", "Found the bearing seized", s.mine);
    assert.deepEqual(await s.counts(), [0, 1, 0]);
    assert.deepEqual(await s.settled(), { a: ["no", null], b: ["yes", null] });
    await s.correct("no", "It was the upstream belt");
    assert.deepEqual(await s.counts(), [0, 1, 0]);
    await s.correct("no", "It was the upstream belt", s.mine);
    assert.deepEqual(await s.counts(), [0, 0, 0]);
  });

  it("settles nothing on a stop apart from it", async () => {
    const s = await grouped();
    s.report({ failed: "yes" });
    await s.b.sync();
    await split(s);
    await s.correct("no", "Checked the motor");
    assert.deepEqual(await s.counts(), [1, 0, 0]);
    assert.deepEqual(await s.settled(), {
      a: ["no", null],
      b: ["yes", null],
    });
  });
});

describe("a report that stays with the stop", () => {
  it("fills what is open, counts once and shows as that person's own account", async () => {
    const s = await grouped();
    s.report();
    s.answer({ failed: "yes" });
    await s.b.sync();
    const account = async () =>
      (await s.history("reader"))[0]?.also_reported.map((r: Answer) => [
        r.id,
        r.failed,
        r.recorded_by_id,
      ]);
    assert.deepEqual(await account(), [[s.mine, "yes", s.by("other")]]);
    assert.deepEqual(await s.counts(), [1, 0, 0]);
    // B ends the stop they both saw: still one stop, and B's answer on it.
    changeAssetDowntime(s.b.store, s.stop, {
      kind: "downtime_restart",
      restarted_at: ago(2),
    });
    await s.b.sync();
    assert.deepEqual(await s.said(), {
      a: ["yes", s.by("other")],
      b: undefined,
    });
    assert.deepEqual(await s.counts(), [1, 0, 0]);
    // A correction settles it, as before.
    await s.correct("no", "It was upstream");
    assert.deepEqual(await s.counts(), [0, 0, 0]);
  });

  it("keeps an answer that agrees, so it isn't lost, and changes nothing on the stop", async () => {
    const s = await grouped({ first: { failed: "yes" } });
    const was = await s.row(s.stop);
    s.report();
    await s.b.sync();
    s.answer({ failed: "yes" });
    await s.b.sync();
    assert.deepEqual(await s.row(s.stop), was);
    assert.equal(
      (await s.history("reader"))[0]?.also_reported[0].failed,
      "yes",
    );
    // Nothing else says B answered, so the trail does.
    const { entries } = await s.ok(
      "admin",
      "GET",
      `/api/sites/${s.site.id}/audit`,
    );
    assert.deepEqual(
      entries
        .filter((e: Answer) => e.action === "Downtime details added")
        .map((e: Answer) => e.fields.map((f: Answer) => [f.name, f.after])),
      [[["Did this machine fail?", "Yes"]]],
    );
    const work = await s.ok(
      "reader",
      "GET",
      `/api/sites/${s.site.id}/audit?table=asset&record=${s.motor.id}&activity=Work`,
    );
    assert.deepEqual(
      work.entries
        .filter((e: Answer) => e.action === "Downtime details added")
        .map((e: Answer) => e.activityKind),
      ["Work"],
    );
  });

  it("still refuses a second, different answer, and keeps a dispute one", async () => {
    const s = await grouped({ first: { failed: "no" } });
    s.report({ failed: "yes" });
    await s.b.sync();
    // B says no after all: their report said yes, and only a correction settles it.
    s.answer({ failed: "no" });
    await s.b.sync();
    assert.deepEqual(s.b.store.notApplied(), []);
    assert.deepEqual(await s.counts(), [0, 1, 0]);
    s.answer({ failed: "yes" });
    await s.b.sync();
    assert.equal(
      s.b.store.notApplied()[0]?.detail,
      "downtime_already_answered",
    );
  });

  it("never splits work started on the spot", async () => {
    const s = await grouped();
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
        person_id: s.by("other"),
        machine_stopped: true,
        timer_snapshot: [],
      },
    );
    changeAssetDowntime(s.b.store, order, {
      kind: "downtime_classify",
      failed: "yes",
    });
    await s.b.sync();
    await s.command("operator", s.stop, {
      kind: "downtime_restart",
      restarted_at: new Date().toISOString(),
    });
    const other = await s.command("other", order, {
      kind: "downtime_restart",
      restarted_at: new Date(Date.now() - 1).toISOString(),
    });
    assert.equal(other.body.error, "downtime_already_restarted");
    assert.equal(await s.row(order), undefined);
    assert.deepEqual((await s.said()).a, ["yes", s.by("other")]);
  });
});

describe("the record of who answered", () => {
  it("is never changed, and is only for a report Hum holds", async () => {
    const s = await grouped({ first: { failed: "yes" } });
    for (const sql of [
      "UPDATE stop_answer SET failed = 'no' WHERE report_id = $1",
      "DELETE FROM stop_answer WHERE report_id = $1",
    ])
      await assert.rejects(h.pool.query(sql, [s.stop]));
    await assert.rejects(
      h.pool.query(
        "INSERT INTO stop_answer (report_id, site_id, asset_id, failed) VALUES ($1, $2, $3, 'yes')",
        [randomUUID(), s.site.id, s.motor.id],
      ),
      /stop_answer_report_missing|hum/,
    );
  });
});
