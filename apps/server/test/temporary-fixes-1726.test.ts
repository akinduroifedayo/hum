import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AuditEntryView,
  auditDisplayFields,
  type FixRef,
  type TemporaryFixCommand,
} from "@hum/session";
import { lockOpening } from "../src/ready-alternatives.ts";
import {
  applyTemporaryFix,
  temporaryFixesAt,
  temporaryFixesOn,
} from "../src/temporary-fixes.ts";
import { csv, importRunner, onlyId, upload } from "./import-runner.ts";
import { readyToSchedule } from "./sync-harness.ts";
import {
  answer,
  kept,
  link,
  mark,
  type Plant,
  resolve,
  type Sent,
  startPlant,
} from "./temporary-fixes-harness.ts";

// Temporary fixes in PostgreSQL (#1726). Races use connections of their own.
// `inTurn` holds the row they all need until each is waiting for it, so each
// order of a race is run on purpose, and the free races are repeated.

const TIMES = 12;

let p: Plant;
before(async () => {
  p = await startPlant();
});
after(() => p?.h.close());

const on = async (order: string, who = "Vera") => {
  const read = await temporaryFixesOn(
    p.h.appPool,
    p.person(who),
    p.site,
    order,
  );
  assert.ok("fixes" in read, JSON.stringify(read));
  return read;
};
const outstanding = async (fix: FixRef) =>
  (await on(fix.work_order_id)).fixes.find((f) => f.fix.round === fix.round)
    ?.outstanding;
const marked = async () => {
  const order = await p.job();
  const fix = { work_order_id: order, round: 0 };
  kept(await p.send("Dana", mark(fix)));
  return fix;
};

describe("one command (#1726)", () => {
  it("keeps the record, its receipt and its history together, with who, when and why", async () => {
    const { fix, order, repair } = await p.linked();
    await p.complete(repair, "Luis");
    const no = kept(
      await p.send("Luis", answer(fix, repair, { answer: "no" })),
    );
    const said = kept(await p.send("Priya", resolve(fix)));
    assert.equal(said.by, p.person("Priya"));
    assert.equal(said.by_name, "Priya");
    const { records, receipts, audited } = await p.stored(order);
    assert.deepEqual(
      records.map((r) => [r.kind, r.created_by, r.decided_by_name]),
      [
        ["mark", p.person("Dana"), "Dana"],
        ["link", p.person("Paul"), "Paul"],
        ["answer", p.person("Luis"), "Luis"],
        ["resolve", p.person("Priya"), "Priya"],
      ],
    );
    assert.deepEqual(
      receipts.map((r) => r.record_id),
      records.map((r) => r.id),
    );
    assert.equal(audited.length, 4);

    const { entries } = await p.api(
      "Vera",
      "GET",
      `/api/sites/${p.site}/audit?table=work_order&record=${order}`,
    );
    const shown = (entries as AuditEntryView[]).filter(
      (e) => e.table === "temporary_fix_record",
    );
    assert.deepEqual(shown.map((e) => e.action).sort(), [
      "Fix marked temporary",
      "Linked work didn’t resolve temporary fix",
      "Temporary fix resolved elsewhere",
      "Work order linked to temporary fix",
    ]);
    const why = shown.find((e) => e.action.endsWith("elsewhere"));
    assert.ok(why);
    assert.deepEqual(
      auditDisplayFields(why).map((f) => [f.name, f.after]),
      [["Reason", "Pipe replaced in the shutdown"]],
    );
    // The whole entry, as the audit trail lists it, says when they decided.
    assert.ok(why.fields.find((f) => f.name === "Decided")?.after);
    assert.equal(no.id, records[2]?.id);
  });

  it("repeats its answer and writes nothing, and refuses the id for anything else", async () => {
    const fix = await marked();
    const first = resolve(fix, { reason: "  Pipe replaced  " });
    const was = await p.send("Priya", first);
    assert.ok("record" in was && was.write);
    const before = await p.stored(fix.work_order_id);
    assert.deepEqual(await p.send("Priya", { ...first }), {
      record: was.record,
      write: false,
    });
    for (const [who, command] of [
      ["Priya", { ...first, reason: "Another reason" }],
      ["Priya", mark(fix, { id: first.id })],
      ["Ada", first],
    ] as const)
      assert.deepEqual(await p.send(who, command), { error: "id_taken" });
    assert.deepEqual(await p.stored(fix.work_order_id), before);
  });

  it("keeps nothing for a refusal, so the same command is judged again", async () => {
    const order = await p.job();
    const fix = { work_order_id: order, round: 0 };
    const early = resolve(fix);
    assert.deepEqual(await p.send("Priya", early), {
      error: "temporary_fix_missing",
    });
    assert.equal((await p.stored(order)).receipts.length, 0);
    kept(await p.send("Dana", mark(fix)));
    kept(await p.send("Priya", early));
  });

  it("leaves neither record nor receipt when either can't be written", async () => {
    for (const table of ["temporary_fix_record", "sync_change"]) {
      const order = await p.job();
      const command = mark({ work_order_id: order, round: 0 });
      await p.h.pool.query(
        `CREATE FUNCTION test_fails() RETURNS trigger LANGUAGE plpgsql AS
           $$ BEGIN RAISE EXCEPTION 'the disk is full'; END $$;
         CREATE TRIGGER zz_test_fails AFTER INSERT ON ${table}
           FOR EACH ROW EXECUTE FUNCTION test_fails()`,
      );
      try {
        await assert.rejects(p.send("Dana", command), /the disk is full/);
      } finally {
        await p.h.pool.query("DROP FUNCTION test_fails CASCADE");
      }
      assert.deepEqual(await p.stored(order), {
        records: [],
        receipts: [],
        audited: [],
      });
      assert.ok("record" in (await p.send("Dana", command)));
    }
    // And when what the caller does next fails.
    const order = await p.job();
    await assert.rejects(
      withActor(p.h.appPool, p.person("Dana"), async (tx) => {
        kept(
          await applyTemporaryFix(
            tx,
            p.site,
            mark({ work_order_id: order, round: 0 }),
          ),
        );
        throw new Error("the close-out failed");
      }),
      /the close-out failed/,
    );
    assert.equal((await p.stored(order)).records.length, 0);
    assert.equal((await p.stored(order)).receipts.length, 0);
  });

  it("is not fooled by a phone's own change that took its key", async () => {
    const fix = await marked();
    const command = resolve(fix);
    await p.directly(
      "sync_change",
      `INSERT INTO sync_change (change_id, site_id, device_id, person_id, table_name,
         record_id, outcome, response, payload, created_by)
       VALUES ($1, $2, $3, $4, 'work_order', $5, 'applied', '{}', '{"op": "update"}', $4)`,
      [
        `temporary-fix:${command.id}`,
        p.site,
        randomUUID(),
        p.person("Priya"),
        fix.work_order_id,
      ],
    );
    assert.deepEqual(await p.send("Priya", command), { error: "id_taken" });
    assert.equal((await p.stored(fix.work_order_id)).records.length, 1);
  });
});

describe("races (#1726)", () => {
  it("the same command several times at once is one record with one answer", async () => {
    for (let n = 0; n < TIMES; n++) {
      const order = await p.job();
      const command = mark({ work_order_id: order, round: 0 });
      const sent = await Promise.all(
        [1, 2, 3, 4].map(() => p.send("Dana", command)),
      );
      assert.equal(
        sent.filter((s) => "record" in s && s.write).length,
        1,
        JSON.stringify(sent),
      );
      for (const s of sent) assert.deepEqual(kept(s), kept(sent[0] as Sent));
      const { records, receipts, audited } = await p.stored(order);
      assert.deepEqual(
        [records.length, receipts.length, audited.length],
        [1, 1, 1],
      );
    }
  });

  it("the same mark, and the same link, from two people at once is one record both are given", async () => {
    for (let n = 0; n < TIMES; n++) {
      const order = await p.job();
      const repair = await p.job("Luis", "Replace pipe");
      const fix = { work_order_id: order, round: 0 };
      for (const say of [
        () => mark(fix),
        () => link(fix, repair),
      ] as (() => TemporaryFixCommand)[]) {
        const sent = await Promise.all([
          p.send("Dana", say()),
          p.send("Priya", say()),
        ]);
        assert.equal(
          sent.filter((s) => "record" in s && s.write).length,
          1,
          JSON.stringify(sent),
        );
        assert.deepEqual(kept(sent[0]), kept(sent[1]));
      }
      const { records, receipts } = await p.stored(order);
      assert.deepEqual(
        records.map((r) => r.kind),
        ["mark", "link"],
      );
      assert.equal(receipts.length, 4);
    }
  });

  it("one id with different content, or from two people, at once is one record and one conflict", async () => {
    for (let n = 0; n < TIMES; n++)
      for (const other of ["content", "person", "work order"] as const) {
        const fix = await marked();
        const second = other === "work order" ? await marked() : fix;
        const command = resolve(fix);
        const sent = await Promise.all([
          p.send("Priya", command),
          p.send(other === "person" ? "Ada" : "Priya", {
            ...command,
            fix: second,
            ...(other === "content" && { reason: "Another reason" }),
          }),
        ]);
        assert.equal(sent.filter((s) => "record" in s).length, 1);
        assert.deepEqual(
          sent.filter((s) => "error" in s),
          [{ error: "id_taken" }],
        );
        const { rows } = await p.h.pool.query(
          "SELECT 1 FROM temporary_fix_record WHERE id = $1",
          [command.id],
        );
        assert.equal(rows.length, 1);
      }
  });

  it("links in opposite directions never wait for each other", async () => {
    for (let n = 0; n < TIMES; n++) {
      const [a, b] = [await marked(), await marked()];
      const there = () => p.send("Priya", link(a, b.work_order_id));
      const back = () => p.send("Paul", link(b, a.work_order_id));
      // Both wait for the lower id first, so neither holds what the other needs.
      const low = [a.work_order_id, b.work_order_id].sort()[0] as string;
      const sent =
        n % 3 === 0
          ? await Promise.all([there(), back()])
          : n % 3 === 1
            ? await p.inTurn<[Sent, Sent]>("work_order", low, there, back)
            : await p.inTurn<[Sent, Sent]>("work_order", low, back, there);
      for (const s of sent) assert.ok("record" in s && s.write);
    }
  });

  it("a Yes and a repair moved back: whichever is first, the fix is outstanding", async () => {
    for (let n = 0; n < 4; n++)
      for (const first of ["yes", "back"] as const) {
        const { fix, repair } = await p.linked();
        await p.complete(repair, "Luis");
        const yes = () => p.send("Luis", answer(fix, repair));
        const back = () => p.back(repair);
        const sent =
          first === "yes"
            ? (
                await p.inTurn<[Sent, unknown]>("work_order", repair, yes, back)
              )[0]
            : (
                await p.inTurn<[unknown, Sent]>("work_order", repair, back, yes)
              )[1];
        if (first === "yes") kept(sent);
        else assert.deepEqual(sent, { error: "work_order_status_changed" });
        assert.equal(await outstanding(fix), true);
      }
  });

  it("a mark and a close or cancel: kept if it came first, refused if it came second", async () => {
    for (const end of ["close", "cancel"] as const)
      for (const first of ["mark", "end"] as const) {
        const order = await p.job();
        if (end === "close") await p.complete(order, "Dana");
        const say = () =>
          p.send("Dana", mark({ work_order_id: order, round: 0 }));
        const finish = () => p[end](order);
        const sent =
          first === "mark"
            ? (
                await p.inTurn<[Sent, unknown]>(
                  "work_order",
                  order,
                  say,
                  finish,
                )
              )[0]
            : (
                await p.inTurn<[unknown, Sent]>(
                  "work_order",
                  order,
                  finish,
                  say,
                )
              )[1];
        if (first === "mark") kept(sent);
        else assert.deepEqual(sent, { error: "work_order_locked" });
        assert.equal(
          (await p.stored(order)).records.length,
          first === "mark" ? 1 : 0,
        );
      }
  });

  it("a link and its repair closed or cancelled: kept if it came first, refused if it came second", async () => {
    for (const end of ["close", "cancel"] as const)
      for (const first of ["link", "end"] as const) {
        const fix = await marked();
        const repair = await p.job("Luis", "Replace pipe");
        if (end === "close") await p.complete(repair, "Luis");
        const say = () => p.send("Dana", link(fix, repair));
        const finish = () => p[end](repair);
        const sent =
          first === "link"
            ? (
                await p.inTurn<[Sent, unknown]>(
                  "work_order",
                  repair,
                  say,
                  finish,
                )
              )[0]
            : (
                await p.inTurn<[unknown, Sent]>(
                  "work_order",
                  repair,
                  finish,
                  say,
                )
              )[1];
        if (first === "link") kept(sent);
        else
          assert.deepEqual(sent, { error: "temporary_fix_repair_unlinkable" });
        assert.equal(await outstanding(fix), true);
      }
  });

  it("a resolution and its author's role or access taken away, in both orders", async () => {
    let n = 0;
    for (const loss of ["role", "site", "ended"] as const)
      for (const first of ["resolve", "loss"] as const) {
        const who = await p.member(`Lead ${++n}`, ["Supervisor"]);
        const fix = await marked();
        const say = () => p.send(who, resolve(fix));
        const lose = () =>
          loss === "ended"
            ? p.api(
                "Ada",
                "POST",
                `/api/people/${p.person(who)}/end-access`,
                {},
              )
            : p.setRoles(who, loss === "role" ? ["Technician"] : [], [
                "Supervisor",
              ]);
        const sent =
          first === "resolve"
            ? (
                await p.inTurn<[Sent, unknown]>(
                  "person",
                  p.person(who),
                  say,
                  lose,
                )
              )[0]
            : (
                await p.inTurn<[unknown, Sent]>(
                  "person",
                  p.person(who),
                  lose,
                  say,
                )
              )[1];
        if (first === "resolve") kept(sent);
        else
          assert.deepEqual(sent, {
            error: loss === "role" ? "role_refused" : "not_found",
          });
        assert.equal(
          await outstanding(fix),
          first === "loss",
          `${loss} ${first}`,
        );
      }
  });

  it("a mark and its work given to somebody else, in both orders", async () => {
    for (const first of ["mark", "loss"] as const) {
      const order = await p.job();
      const say = () =>
        p.send("Dana", mark({ work_order_id: order, round: 0 }));
      const give = () =>
        p.api("Paul", "PATCH", `/api/work-orders/${order}`, {
          lead_id: p.person("Luis"),
          assignee_ids: [],
        });
      const sent =
        first === "mark"
          ? (await p.inTurn<[Sent, unknown]>("work_order", order, say, give))[0]
          : (
              await p.inTurn<[unknown, Sent]>("work_order", order, give, say)
            )[1];
      if (first === "mark") kept(sent);
      else assert.deepEqual(sent, { error: "work_order_not_assigned" });
    }
  });
});

describe("what is outstanding (#1726)", () => {
  it("returns when a repair is reopened, until a new Yes; a supervisor's resolution stays", async () => {
    const { fix, repair } = await p.linked();
    const other = await marked();
    kept(await p.send("Paul", link(other, repair)));
    await p.complete(repair, "Luis");
    const yes = answer(fix, repair);
    kept(await p.send("Luis", yes));
    kept(await p.send("Luis", answer(other, repair)));
    kept(await p.send("Priya", resolve(other)));
    assert.equal(await outstanding(fix), false);
    await p.close(repair);
    assert.equal(await outstanding(fix), false);

    await p.reopen(repair);
    assert.equal(await outstanding(fix), true);
    await p.complete(repair, "Luis");
    assert.equal(await outstanding(fix), true);
    // The old Yes, sent again, is the old Yes.
    assert.ok("record" in (await p.send("Luis", yes)));
    assert.equal(await outstanding(fix), true);
    assert.equal(await outstanding(other), false);

    assert.deepEqual((await on(repair)).asked[0]?.repair_round, 1);
    kept(await p.send("Luis", answer(fix, repair, { repair_round: 1 })));
    assert.equal(await outstanding(fix), false);
  });

  it("stays while the repair is itself marked temporary", async () => {
    const { fix, repair } = await p.linked();
    await p.complete(repair, "Luis");
    kept(await p.send("Luis", answer(fix, repair)));
    assert.equal(await outstanding(fix), false);
    kept(await p.send("Luis", mark({ work_order_id: repair, round: 0 })));
    assert.equal(await outstanding(fix), true);
  });
});

describe("the same mark or link from a second device (#1726)", () => {
  it("is the one there is, whatever became of the work since, and writes no record", async () => {
    for (const end of ["complete", "closed", "cancelled"] as const) {
      const { fix, order, repair } = await p.linked();
      const was = (await p.stored(order)).records;
      if (end === "cancelled") {
        await p.cancel(repair);
        await p.cancel(order);
      } else
        for (const w of [repair, order]) {
          await p.complete(w);
          if (end === "closed") await p.close(w);
        }
      const again = [
        await p.send("Priya", mark(fix)),
        await p.send("Priya", link(fix, repair)),
      ];
      assert.deepEqual(
        again.map((s) => "record" in s && [s.record.id, s.write]),
        was.map((r) => [r.id, false]),
        end,
      );
      assert.deepEqual((await p.stored(order)).records, was);
      // A link that isn't there yet is still refused once its repair has ended.
      if (end !== "complete") {
        const fresh = await marked();
        assert.deepEqual(await p.send("Priya", link(fresh, repair)), {
          error: "temporary_fix_repair_unlinkable",
        });
      }
    }
    const later = await marked();
    await p.complete(later.work_order_id);
    await p.back(later.work_order_id);
    assert.equal(
      kept(await p.send("Dana", mark(later))).id,
      (await p.stored(later.work_order_id)).records[0]?.id,
    );
  });

  it("tells nothing of it to someone who couldn't make it now, nor repeats them a stored answer", async () => {
    let n = 0;
    for (const loss of ["role", "site", "assignment"] as const) {
      const who = await p.member(`Tech ${++n}`, ["Technician"]);
      const order = await p.job(who);
      const repair = await p.job("Luis", "Replace pipe");
      const fix = { work_order_id: order, round: 0 };
      const mine = [mark(fix), link(fix, repair)];
      for (const command of mine) kept(await p.send(who, command));
      await p.complete(repair, "Luis");
      await p.close(repair);
      if (loss === "assignment")
        await p.api("Paul", "PATCH", `/api/work-orders/${order}`, {
          lead_id: p.person("Dana"),
          assignee_ids: [],
        });
      else
        await p.setRoles(who, loss === "role" ? ["Viewer"] : [], [
          "Technician",
        ]);
      const error = {
        role: "role_refused",
        site: "not_found",
        assignment: "work_order_not_assigned",
      }[loss];
      const before = await p.stored(order);
      for (const command of [...mine, mark(fix), link(fix, repair)])
        assert.deepEqual(await p.send(who, command), { error }, loss);
      // The same as for a fix and a link that never were.
      const bare = await p.job("Dana");
      assert.deepEqual(
        await p.send(who, mark({ work_order_id: bare, round: 0 })),
        { error },
      );
      assert.deepEqual(await p.stored(order), before);
      // Back with their access, they get the answer they had.
      if (loss === "role") {
        await p.setRoles(who, ["Technician"], ["Viewer"]);
        assert.deepEqual(
          kept(await p.send(who, mine[1] as TemporaryFixCommand)).id,
          mine[1]?.id,
        );
      }
    }
  });
});

describe("beside an opening being filled (#1705)", () => {
  // `hum_planner_work_time` (0267) makes whoever starts a job wait, with the
  // job held, for a confirmation that holds the person's time. A statement
  // changes no work order, so it never waits for a person's time itself.
  it("waits behind a start that waits for the confirmation, and all three finish", {
    timeout: 60_000,
  }, async () => {
    for (let n = 0; n < 4; n++) {
      const { fix, order } = await p.linked();
      const repair = await p.job("Luis", "Replace valve");
      await p.complete(repair, "Luis");
      const opened = await p.job("Luis", "Grease bearing");
      const elsewhere = await marked();
      const confirm = await p.h.appPool.connect();
      try {
        await confirm.query("BEGIN");
        await lockOpening(
          { client: confirm, actor: p.person("Paul") },
          p.site,
          opened,
          {
            day: "2027-01-04",
            shift_id: randomUUID(),
            scheduled_start_time: "08:00",
            crew_id: null,
            lead_id: p.person("Luis"),
          },
        );
        // Under way again, so it holds the repair and waits for Luis's time.
        const back = p.back(repair);
        await waits(1);
        // Both orders by id: whichever it holds first, it asks for no more.
        const linked = p.send("Paul", link(fix, repair));
        await waits(2);
        // Work nobody else names goes on meanwhile.
        kept(await p.send("Priya", resolve(elsewhere)));
        await confirm.query(
          "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
          [opened],
        );
        await confirm.query("COMMIT");
        await back;
        kept(await linked);
      } finally {
        await confirm.query("ROLLBACK");
        confirm.release();
      }
      assert.equal((await p.stored(order)).records.length, 3);
    }
  });

  /** Until this many connections to this database wait for a lock. */
  async function waits(count: number) {
    const until = Date.now() + 10_000;
    for (;;) {
      const { rows } = await p.h.pool.query(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows[0].n >= count) return;
      assert.ok(Date.now() < until, `${count} never waited`);
      await new Promise((done) => setTimeout(done, 5));
    }
  }
});

describe("what a person can't open (#1726)", () => {
  /** Moves a work order where its reader can't follow, which no writer can do. */
  const hide = (order: string, where = p.otherSite) =>
    p.directly(
      "work_order",
      "UPDATE work_order SET site_id = $2 WHERE id = $1",
      [order, where],
    );

  it("answers alike for hidden, missing and other-site work", async () => {
    const { fix, order, repair } = await p.linked();
    const far = await p.member("Far lead", ["Supervisor"], p.otherSite);
    const missing = randomUUID();
    for (const command of [
      mark(fix),
      link(fix, repair),
      answer(fix, repair),
      resolve(fix),
    ])
      for (const where of [p.site, p.otherSite])
        assert.deepEqual(await p.send(far, command, where), {
          error: "not_found",
        });
    for (const command of [
      mark({ work_order_id: missing, round: 0 }),
      link(fix, missing),
      link({ work_order_id: missing, round: 0 }, repair),
      resolve({ work_order_id: missing, round: 0 }),
    ])
      assert.deepEqual(await p.send("Priya", command), { error: "not_found" });
    for (const read of [
      await temporaryFixesAt(p.h.appPool, p.person(far), p.site),
      await temporaryFixesOn(p.h.appPool, p.person(far), p.site, order),
      await temporaryFixesOn(p.h.appPool, p.person(far), p.otherSite, order),
      await temporaryFixesOn(p.h.appPool, p.person("Vera"), p.site, missing),
    ])
      assert.deepEqual(read, { error: "not_found" });

    await hide(repair);
    assert.deepEqual(await p.send("Priya", link(fix, repair)), {
      error: "not_found",
    });
    await hide(repair, p.site);
    await hide(order);
    assert.deepEqual(await p.send("Priya", link(fix, repair)), {
      error: "not_found",
    });
    assert.equal((await p.stored(order)).records.length, 2);
  });

  it("leaves out a fix on hidden work, and says only that hidden work resolved a visible one", async () => {
    const { fix, order, repair } = await p.linked();
    await p.complete(repair, "Luis");
    const yes = kept(await p.send("Luis", answer(fix, repair)));
    await hide(repair);
    const [seen] = (await on(order)).fixes;
    assert.ok(seen);
    assert.equal(seen.outstanding, false);
    assert.equal(seen.resolved_out_of_sight, true);
    assert.deepEqual([seen.repair_ids, seen.support], [[], []]);
    const all = await temporaryFixesAt(p.h.appPool, p.person("Vera"), p.site);
    for (const secret of [repair, yes.id])
      assert.ok(!JSON.stringify([seen, all]).includes(secret), secret);
    for (const secret of [p.person("Luis"), "Luis"])
      assert.ok(!JSON.stringify(seen).includes(secret), secret);
    // Somebody who can open both sees it all.
    const whole = (await on(order, "Ada")).fixes[0];
    assert.equal(whole?.resolved_out_of_sight, false);
    assert.deepEqual(whole?.repair_ids, [repair]);

    // A resolution on the fix itself is there to read, hidden repair or not.
    kept(await p.send("Priya", resolve(fix)));
    assert.equal((await on(order)).fixes[0]?.resolved_out_of_sight, false);

    await hide(repair, p.site);
    await hide(order);
    assert.deepEqual((await on(repair)).asked, []);
    const left = await temporaryFixesAt(p.h.appPool, p.person("Vera"), p.site);
    assert.ok(!JSON.stringify(left).includes(order));
  });

  /** A viewer at both sites, and nothing more. */
  async function viewerOfBoth(name: string) {
    await p.member(name, ["Viewer"]);
    await withActor(p.h.appPool, p.h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: p.otherSite,
        person_id: p.person(name),
        roles: ["Viewer"],
      }),
    );
    return (where: string, order: string) =>
      temporaryFixesOn(p.h.appPool, p.person(name), where, order);
  }

  /** What `p.linked` makes, at the other site, all by one person there. */
  async function linkedElsewhere() {
    const who = await p.member(
      "Mill lead",
      ["Planner", "Supervisor"],
      p.otherSite,
    );
    const bay = await withActor(p.h.appPool, p.h.admin, (tx) =>
      createRecord(tx, "location", { site_id: p.otherSite, name: "Mill bay" }),
    );
    const job = async (title: string) => {
      const made = await p.api(
        who,
        "POST",
        `/api/sites/${p.otherSite}/work-orders`,
        {
          asset_id: null,
          location_id: bay.id,
          title,
          work_type: "corrective",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "normal",
        },
      );
      const id = made.work_order.id as string;
      await p.move(who, id, "plan", "approved");
      await readyToSchedule(p.h.appPool, p.person(who), id);
      await p.move(who, id, "schedule", "planned");
      await p.move(who, id, "start", "scheduled");
      return id;
    };
    const order = await job("Clamp leaking valve");
    const repair = await job("Replace valve");
    const fix = { work_order_id: order, round: 0 };
    kept(await p.send(who, mark(fix), p.otherSite));
    kept(await p.send(who, link(fix, repair), p.otherSite));
    return { fix, order, repair };
  }

  it("answers for a work order at its own site only, for someone who reads both", async () => {
    const read = await viewerOfBoth("Vic");
    const here = await p.linked();
    const there = await linkedElsewhere();
    const wrong: Record<string, unknown> = {};
    for (const [name, own, other, { fix, order, repair }] of [
      ["Works", p.site, p.otherSite, here],
      ["Mill", p.otherSite, p.site, there],
    ] as const) {
      const made = await read(own, order);
      assert.ok("fixes" in made, JSON.stringify(made));
      assert.deepEqual(
        made.fixes.map((f) => [f.fix, f.repair_ids, f.outstanding]),
        [[fix, [repair], true]],
      );
      assert.deepEqual(made.asked, []);
      const asked = await read(own, repair);
      assert.ok("asked" in asked, JSON.stringify(asked));
      assert.deepEqual(asked, {
        fixes: [],
        asked: [{ fix, repair_round: 0, answers: [] }],
      });
      wrong[`${name} fix`] = await read(other, order);
      wrong[`${name} repair`] = await read(other, repair);
      wrong[`${name} missing`] = await read(other, randomUUID());
    }
    const none = { error: "not_found" };
    assert.deepEqual(wrong, {
      "Works fix": none,
      "Works repair": none,
      "Works missing": none,
      "Mill fix": none,
      "Mill repair": none,
      "Mill missing": none,
    });
  });

  it("doesn't answer for a repair at another site because a record here names it", async () => {
    const read = await viewerOfBoth("Viv");
    const { order, repair } = await p.linked();
    await hide(repair);
    assert.deepEqual(await read(p.site, repair), { error: "not_found" });
    // The fix it was to resolve is at this site, and still names it.
    const made = await read(p.site, order);
    assert.ok("fixes" in made, JSON.stringify(made));
    assert.deepEqual(made.fixes[0]?.repair_ids, [repair]);
  });

  it("still hears a mark on a hidden repair, which then resolves nothing", async () => {
    const { fix, order, repair } = await p.linked();
    await p.complete(repair, "Luis");
    kept(await p.send("Luis", answer(fix, repair)));
    kept(await p.send("Luis", mark({ work_order_id: repair, round: 0 })));
    await hide(repair);
    const [seen] = (await on(order)).fixes;
    assert.equal(seen?.outstanding, true);
    assert.equal(seen?.resolved_out_of_sight, false);
    assert.ok(!JSON.stringify(seen).includes(repair));
  });
});

describe("imported work (#1726)", () => {
  const imported = async (title: string) => {
    const imports = importRunner(
      p.h,
      p.people.get("Ada")?.token as string,
      p.site,
    );
    const work = upload(
      csv("work.csv", [
        ["ID", "Title", "Place"],
        [`W-${title}`, title, "L1"],
      ]),
      { kind: "work_order", heads: { Title: "name", Place: "location" } },
    );
    const report = await imports.load(
      upload(
        csv("places.csv", [
          ["ID", "Name"],
          ["L1", `${title} bay`],
        ]),
        {
          kind: "location",
          heads: { Name: "name" },
        },
      ),
      {
        ...work,
        sources: work.sources.map((source) => ({
          ...source,
          mappings: source.mappings.map((mapping) => ({
            ...mapping,
            blanks: {
              status: "approved",
              priority: "normal",
              work_type: "corrective",
            },
          })),
        })),
      },
    );
    return { imports, report, order: onlyId(report, "work_order") };
  };

  it("that a temporary fix names stops its import being undone, as other records of work do", async () => {
    const fix = await marked();
    const { imports, report, order } = await imported("Imported repair");
    kept(await p.send("Priya", link(fix, order)));
    const undo = await imports.look(report.id);
    assert.ok(undo.state === "blocked", JSON.stringify(undo));
    assert.deepEqual(
      undo.dependents.map((d) => [d.kind, d.records.map((r) => r.id)]),
      [["work_order_use", [order]]],
    );
    const { rows } = await p.h.pool.query(
      "SELECT undone_at, deleted_at FROM work_order WHERE id = $1",
      [order],
    );
    assert.deepEqual(rows, [{ undone_at: null, deleted_at: null }]);
    assert.deepEqual((await on(fix.work_order_id)).fixes[0]?.repair_ids, [
      order,
    ]);
  });

  it("that was cancelled and then undone is gone from the fix, and can't be linked", async () => {
    const fix = await marked();
    const { imports, report, order } = await imported("Cancelled repair");
    kept(await p.send("Priya", link(fix, order)));
    await p.cancel(order, "approved");
    await imports.undo(report.id);
    const { rows } = await p.h.pool.query(
      "SELECT undone_at IS NOT NULL AS undone FROM work_order WHERE id = $1",
      [order],
    );
    assert.deepEqual(rows, [{ undone: true }]);
    const [seen] = (await on(fix.work_order_id)).fixes;
    assert.deepEqual(seen?.repair_ids, []);
    assert.equal(seen?.outstanding, true);
    for (const command of [link(fix, order), link(await marked(), order)])
      assert.deepEqual(await p.send("Priya", command), { error: "not_found" });
  });
});
