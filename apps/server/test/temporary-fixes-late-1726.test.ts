import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { AuditEntryView, FixRef, TemporaryFixCommand } from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { lockOpening } from "../src/ready-alternatives.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { temporaryFixesAt, temporaryFixesOn } from "../src/temporary-fixes.ts";
import { closeOutRuleAt } from "./sync-harness.ts";
import {
  answer,
  changeOf,
  kept,
  link,
  mark,
  type Plant,
  resolve,
  startPlant,
} from "./temporary-fixes-harness.ts";

// What a phone says about temporary fixes, and what of it reaches Hum too late
// (#1726). A late report puts the resolution it touches in doubt at once. A
// late Yes resolves nothing. Accepting either never reopens the job.

let p: Plant;
// Hum's clock, moved past an Undo time by `pastUndo`.
let skew = 0;
before(async () => {
  p = await startPlant({ now: () => Date.now() + skew });
});
after(() => p?.h.close());

/** A job as its form sends it, approved and not started. */
const NEW_JOB = {
  asset_id: null,
  title: "Replace pipe later",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: null,
  urgency: "normal",
};

const devices = new Map<string, string>();
const deviceOf = (who: string) => {
  const id = devices.get(who) ?? randomUUID();
  devices.set(who, id);
  return id;
};

async function pushed(
  who: string,
  change: Change,
  device = who,
): Promise<Receipt> {
  const [receipt] = await p.h.sync.push(
    {
      person_id: p.person(who.split(" ")[0] as string),
      device_id: deviceOf(device),
      client: "phone",
    },
    [change],
  );
  assert.ok(receipt);
  return receipt;
}

/** Sends one statement from a phone, as its own change. */
const phone = (
  who: string,
  command: TemporaryFixCommand,
  over: Partial<Change> = {},
  device = who,
) => pushed(who, changeOf(command, p.site, over), device);

const applied = (receipt: Receipt) =>
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
const late = (receipt: Receipt): string => {
  assert.equal(receipt.outcome, "late", JSON.stringify(receipt));
  return receipt.outcome === "late" ? receipt.review_id : "";
};
const refused = (receipt: Receipt, reason: string, detail?: string) =>
  assert.deepEqual(
    receipt.outcome === "refused"
      ? [receipt.reason, receipt.detail]
      : [receipt.outcome],
    [reason, detail],
    JSON.stringify(receipt),
  );

const decide = (
  who: string,
  review: string,
  fields: Record<string, string | number>,
) =>
  pushed(who, {
    change_id: randomUUID(),
    table: "sync_conflict",
    record_id: review,
    site_id: p.site,
    op: "command",
    fields,
    base: {},
    made_at: new Date().toISOString(),
  });
const accept = (review: string, who = "Priya") =>
  decide(who, review, { kind: "accept", seen: 0 });
const reject = (review: string, who = "Priya") =>
  decide(who, review, { kind: "reject", reason: "It was the lasting part" });
/** Moves Hum's clock past every Undo time so far and makes the decisions final. */
async function pastUndo() {
  skew += REVIEW_UNDO_GRACE_MS + 1;
  await p.h.sync.finalizeDue();
}
async function accepted(review: string) {
  applied(await accept(review));
  await pastUndo();
  const entry = await entryOf(review);
  assert.deepEqual([entry.status, entry.resolution], ["resolved", "accepted"]);
}
async function rejected(review: string) {
  applied(await reject(review));
  await pastUndo();
  const entry = await entryOf(review);
  assert.deepEqual([entry.status, entry.resolution], ["resolved", "rejected"]);
}

const entryOf = async (review: string) =>
  (await p.h.pool.query("SELECT * FROM sync_conflict WHERE id = $1", [review]))
    .rows[0];
const entriesFor = async (id: string) =>
  (
    await p.h.pool.query("SELECT id FROM sync_conflict WHERE record_id = $1", [
      id,
    ])
  ).rows.length;

/** All of a job that accepting may not move: its row, its events and its close-out. */
async function jobOf(order: string) {
  const { rows } = await p.h.pool.query(
    `SELECT to_jsonb(w) AS job,
       (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.sync_seq) FROM work_order_event e
        WHERE e.work_order_id = w.id) AS events,
       (SELECT to_jsonb(c) FROM work_order_closeout c WHERE c.id = w.id) AS closeout
     FROM work_order w WHERE w.id = $1`,
    [order],
  );
  return rows[0];
}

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
const fixOf = async (fix: FixRef) => {
  const found = (await on(fix.work_order_id)).fixes.find(
    (f) => f.fix.round === fix.round,
  );
  assert.ok(found, "the fix is listed");
  return found;
};
/** Whether it is outstanding, and the waiting entries that make it so. */
const stateOf = async (fix: FixRef) => {
  const found = await fixOf(fix);
  return [found.outstanding, found.doubts.map((d) => d.review_id).sort()];
};

/** A fix resolved by Luis's Yes on his repair, which is then Closed. */
async function resolvedFix() {
  const made = await p.linked();
  kept(await p.send("Luis", answer(made.fix, made.repair)));
  await p.complete(made.repair, "Luis");
  await p.close(made.repair);
  assert.deepEqual(await stateOf(made.fix), [false, []]);
  return { ...made, repaired: { work_order_id: made.repair, round: 0 } };
}

/** A fix linked to a repair that was Closed with no answer. */
async function unanswered() {
  const made = await p.linked();
  await p.complete(made.repair, "Luis");
  await p.close(made.repair);
  return made;
}

async function automatically(close_automatically: boolean) {
  await closeOutRuleAt(p.h.appPool, p.site, "corrective", {
    required: [],
    close_automatically,
  });
}

describe("a phone says it on time (#1726)", () => {
  it("keeps every kind, as who said it, when and from which phone", async () => {
    const order = await p.job();
    const repair = await p.job("Luis", "Replace pipe");
    const fix = { work_order_id: order, round: 0 };
    const said = mark(fix);
    applied(await phone("Dana", said));
    applied(await phone("Paul", link(fix, repair)));
    applied(await phone("Luis", answer(fix, repair)));
    applied(await phone("Priya", resolve(fix)));
    const { records, audited } = await p.stored(order);
    assert.deepEqual(
      records.map((r) => [r.kind, r.created_by]),
      [
        ["mark", p.person("Dana")],
        ["link", p.person("Paul")],
        ["answer", p.person("Luis")],
        ["resolve", p.person("Priya")],
      ],
    );
    assert.equal(records[0].id, said.id);
    assert.equal(records[0].decided_at.toISOString(), said.at);
    assert.equal(audited.length, 4);
    assert.equal(await entriesFor(said.id), 0);
  });

  it("before Complete is saved before Hum closes the job automatically", async () => {
    const { fix, repair } = await p.linked();
    await automatically(true);
    try {
      // A real phone with no signal: answer and mark first, then Complete.
      const luis = await p.h.device(p.person("Luis"), "luis-on-time");
      await luis.engine.pull();
      const yes = answer(fix, repair);
      const own = mark({ work_order_id: repair, round: 0 });
      for (const command of [yes, own]) {
        const { fields } = changeOf(command, p.site);
        luis.store.create(
          "temporary_fix_record",
          p.site,
          fields,
          undefined,
          command.id,
        );
      }
      luis.store.command("work_order", repair, {
        kind: "complete",
        from: "in_progress",
      });
      luis.store.queueSaved();
      assert.equal(await luis.engine.push(), true);
      assert.equal((await jobOf(repair)).job.status, "closed");
      const said = await p.h.pool.query(
        "SELECT id FROM temporary_fix_record WHERE id = ANY ($1)",
        [[yes.id, own.id]],
      );
      assert.equal(said.rowCount, 2);
      assert.equal(await entriesFor(own.id), 0);
      // A confirmed mark, so the repair resolves nothing and nothing waits.
      assert.deepEqual(await stateOf(fix), [true, []]);
    } finally {
      await automatically(false);
    }
  });

  it("after Complete waits once Hum closed the job by itself, or a person did", async () => {
    for (const automatic of [true, false]) {
      await automatically(automatic);
      try {
        const { fix, repair } = await p.linked();
        kept(await p.send("Luis", answer(fix, repair)));
        await p.complete(repair, "Luis");
        if (!automatic) await p.close(repair);
        const review = late(
          await phone("Luis", mark({ work_order_id: repair, round: 0 })),
        );
        assert.equal((await entryOf(review)).late_reason, "closed");
        assert.deepEqual(await stateOf(fix), [true, [review]]);
      } finally {
        await automatically(false);
      }
    }
  });

  it("on Complete work that is still open to change is kept at once", async () => {
    const { fix, repair } = await p.linked();
    await p.complete(repair, "Luis");
    applied(await phone("Luis", answer(fix, repair)));
    assert.deepEqual(await stateOf(fix), [false, []]);
    applied(await phone("Luis", mark({ work_order_id: repair, round: 0 })));
    assert.deepEqual(await stateOf(fix), [true, []]);
  });

  it("a supervisor's resolution of a Closed job is never late", async () => {
    const { fix, order } = await p.linked();
    await p.complete(order, "Dana");
    await p.close(order);
    applied(await phone("Priya", resolve(fix)));
    assert.deepEqual(await stateOf(fix), [false, []]);
  });

  it("refuses what says nothing Hum can keep, and who may not say it", async () => {
    const order = await p.job();
    const fix = { work_order_id: order, round: 0 };
    const good = changeOf(mark(fix), p.site);
    for (const fields of [
      { ...good.fields, kind: "guess" },
      { ...good.fields, round: -1 },
      { ...good.fields, round: 0.5 },
      { ...good.fields, work_order_id: "pump" },
      { ...good.fields, decided_at: "yesterday" },
      { ...good.fields, reason: "why" },
      { ...good.fields, kind: "link" },
      { ...good.fields, kind: "answer", repair_id: order, answer: "yes" },
      { ...good.fields, kind: "resolve" },
    ])
      refused(
        await pushed("Dana", { ...good, change_id: randomUUID(), fields }),
        "invalid",
        "bad_request",
      );
    refused(await phone("Vera", mark(fix)), "not_allowed");
    refused(
      await phone("Luis", mark(fix)),
      "invalid",
      "work_order_not_assigned",
    );
    refused(
      await phone("Dana", mark({ ...fix, round: 1 })),
      "invalid",
      "work_order_status_changed",
    );
    refused(await phone("Dana", resolve(fix)), "not_allowed");
    assert.equal((await p.stored(order)).records.length, 0);
  });
});

describe("what is late (#1726)", () => {
  it("a job Closed or Cancelled, one someone else completed first, an earlier round, a Retired asset, or access that ended", async () => {
    const reasons: Record<string, unknown> = {};
    const first = async (name: string, receipt: Receipt) => {
      reasons[name] = (await entryOf(late(receipt))).late_reason;
    };
    const closed = await p.job();
    await p.complete(closed);
    await p.close(closed);
    await first(
      "closed",
      await phone("Dana", mark({ work_order_id: closed, round: 0 })),
    );
    const cancelled = await p.job();
    await p.cancel(cancelled);
    await first(
      "cancelled",
      await phone("Dana", mark({ work_order_id: cancelled, round: 0 })),
    );
    const done = await p.job();
    await p.complete(done, "Priya");
    await first(
      "completed by someone else",
      await phone("Dana", mark({ work_order_id: done, round: 0 }), {
        seen_status: 1,
      }),
    );
    const again = await p.job();
    await p.complete(again);
    await p.back(again);
    await first(
      "an earlier round",
      await phone("Dana", mark({ work_order_id: again, round: 0 })),
    );
    const access = await p.job();
    await first(
      "access ended",
      await phone("Dana", mark({ work_order_id: access, round: 0 }), {
        access: 7,
      }),
    );
    const pump = await p.api("Ada", "POST", `/api/sites/${p.site}/assets`, {
      name: "Brine pump",
      location_id: (await jobOf(access)).job.location_id,
    });
    const asset = (pump.asset ?? pump).id as string;
    const gone = await p.job("Dana", "Clamp pump", {
      asset_id: asset,
      location_id: null,
    });
    await p.api("Ada", "POST", `/api/assets/${asset}/retire`, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
    const before = await jobOf(gone);
    const onRetired = late(
      await phone("Dana", mark({ work_order_id: gone, round: 0 })),
    );
    reasons["a Retired asset"] = (await entryOf(onRetired)).late_reason;
    assert.deepEqual(reasons, {
      closed: "closed",
      cancelled: "cancelled",
      "completed by someone else": "completed",
      "an earlier round": "completed",
      "access ended": "access_ended",
      "a Retired asset": "retired",
    });
    // Saved, not kept as a note: it changes neither the job nor the asset.
    await accepted(onRetired);
    assert.equal((await p.stored(gone)).records.length, 1);
    assert.deepEqual(await jobOf(gone), before);
  });

  it("an answer by its repair, never by the job the fix was made on", async () => {
    const { fix, order, repair } = await p.linked();
    await p.complete(order, "Dana");
    await p.close(order);
    applied(await phone("Luis", answer(fix, repair)));
    const other = await p.job("Luis", "Replace valve");
    applied(await phone("Paul", link(fix, other)));
    await p.complete(other, "Luis");
    await p.close(other);
    late(await phone("Luis", answer(fix, other)));
  });

  it("a link, answer or resolution whose mark still waits, which then waits with it", async () => {
    const order = await p.job();
    const fix = { work_order_id: order, round: 0 };
    await p.complete(order, "Dana");
    await p.close(order);
    const repair = await p.job("Luis", "Replace pipe");
    refused(
      await phone("Paul", link(fix, repair)),
      "invalid",
      "temporary_fix_missing",
    );
    const waiting = [
      late(await phone("Dana", mark(fix))),
      late(await phone("Paul", link(fix, repair))),
      late(await phone("Luis", answer(fix, repair))),
      late(await phone("Priya", resolve(fix))),
    ] as const;
    assert.deepEqual((await on(order)).fixes, []);
    // Each needs the one before it, so a reviewer takes them in that order.
    refused(await accept(waiting[1]), "invalid", "temporary_fix_missing");
    await accepted(waiting[0]);
    refused(await accept(waiting[2]), "invalid", "temporary_fix_not_linked");
    for (const review of waiting.slice(1)) await accepted(review);
    assert.equal((await p.stored(order)).records.length, 4);
    assert.deepEqual(await stateOf(fix), [false, []]);
  });

  it("only for the mark or link still missing: anything else wrong is refused at once, as it is once they are kept", async () => {
    const repair = await p.job("Luis", "Replace pipe");
    // A job no one has started, and one whose second round is under way.
    const planned = (
      await p.api("Paul", "POST", `/api/sites/${p.site}/work-orders`, {
        ...NEW_JOB,
        location_id: (
          await p.api("Paul", "GET", `/api/work-orders/${repair}`)
        ).work_order.location_id,
      })
    ).work_order.id as string;
    const again = await p.job("Luis", "Replace pipe twice");
    await p.complete(again, "Luis");
    await p.back(again);
    const repairs = [repair, planned, again];
    const fixWith = async (send: (c: TemporaryFixCommand) => unknown) => {
      const order = await p.job();
      const fix = { work_order_id: order, round: 0 };
      if (send === waits) {
        await p.complete(order, "Dana");
        await p.close(order);
      }
      await send(mark(fix));
      for (const id of repairs) await send(link(fix, id));
      return fix;
    };
    const keeps = async (c: TemporaryFixCommand) =>
      kept(await p.send(c.kind === "mark" ? "Dana" : "Paul", c));
    const waits = async (c: TemporaryFixCommand) =>
      late(await phone(c.kind === "mark" ? "Dana" : "Paul", c));
    const fixes = [await fixWith(keeps), await fixWith(waits)];
    const unlinked = await p.job("Luis", "Replace valve");

    for (const [what, who, say, reason, detail] of [
      [
        "a blank reason",
        "Priya",
        (f) => resolve(f, { reason: "  " }),
        "invalid",
        "reason_invalid",
      ],
      [
        "a long reason",
        "Priya",
        (f) => resolve(f, { reason: "x".repeat(5000) }),
        "invalid",
        "reason_invalid",
      ],
      ["a resolution by role", "Dana", (f) => resolve(f), "not_allowed"],
      [
        "a link to itself",
        "Paul",
        (f) => link(f, f.work_order_id),
        "invalid",
        "temporary_fix_repair_unlinkable",
      ],
      [
        "a repair that isn't there",
        "Paul",
        (f) => link(f, randomUUID()),
        "unknown_record",
      ],
      ["a link by role", "Vera", (f) => link(f, unlinked), "not_allowed"],
      [
        "a repair not linked",
        "Luis",
        (f) => answer(f, unlinked),
        "invalid",
        "temporary_fix_not_linked",
      ],
      [
        "a round to come",
        "Luis",
        (f) => answer(f, repair, { repair_round: 1 }),
        "invalid",
        "work_order_status_changed",
      ],
      [
        "a repair not started",
        "Priya",
        (f) => answer(f, planned),
        "invalid",
        "work_order_status_changed",
      ],
      [
        "someone else's repair",
        "Dana",
        (f) => answer(f, repair),
        "invalid",
        "work_order_not_assigned",
      ],
      [
        "a mark for a round to come",
        "Dana",
        (f) => mark({ ...f, round: 1 }),
        "invalid",
        "work_order_status_changed",
      ],
    ] as [
      string,
      string,
      (fix: FixRef) => TemporaryFixCommand,
      string,
      string?,
    ][])
      for (const [n, fix] of fixes.entries()) {
        const said = say(fix);
        const receipt = await phone(who, said);
        const why = `${what}, ${n ? "waiting" : "kept"}: ${JSON.stringify(receipt)}`;
        assert.equal(receipt.outcome, "refused", why);
        if (receipt.outcome !== "refused") continue;
        assert.equal(receipt.reason, reason, why);
        if (detail) assert.equal(receipt.detail, detail, why);
        assert.equal(await entriesFor(said.id), 0, why);
      }

    // What only the waiting mark and link hold back does wait, in its round.
    const [, waiting] = fixes as [FixRef, FixRef];
    late(await phone("Luis", answer(waiting, repair)));
    late(await phone("Luis", answer(waiting, again, { repair_round: 1 })));
    late(await phone("Luis", answer(waiting, again)));
    late(await phone("Priya", resolve(waiting)));
  });

  it("a link to a repair Closed meanwhile, which counts once accepted", async () => {
    const order = await p.job();
    const fix = { work_order_id: order, round: 0 };
    kept(await p.send("Dana", mark(fix)));
    const repair = await p.job("Luis", "Replace pipe");
    await p.complete(repair, "Luis");
    await p.close(repair);
    const before = await jobOf(repair);
    const linked = late(await phone("Dana", link(fix, repair)));
    const yes = late(await phone("Luis", answer(fix, repair)));
    assert.deepEqual((await fixOf(fix)).repair_ids, []);
    await accepted(linked);
    assert.deepEqual((await fixOf(fix)).repair_ids, [repair]);
    assert.deepEqual(await stateOf(fix), [true, []]);
    await accepted(yes);
    assert.deepEqual(await stateOf(fix), [false, []]);
    assert.deepEqual(await jobOf(repair), before);
  });
});

describe("a late report that a repair was temporary (#1726)", () => {
  it("puts what it resolved in doubt at once, and accepting it leaves the Closed job as it was", async () => {
    const { fix, repair, repaired } = await resolvedFix();
    const before = await jobOf(repair);
    assert.equal(before.job.status, "closed");
    const said = mark(repaired);
    const review = late(await phone("Luis", said));
    const doubted = await fixOf(fix);
    assert.equal(doubted.outstanding, true);
    assert.deepEqual(doubted.support, []);
    assert.deepEqual(doubted.doubts, [
      { review_id: review, repair_id: repair },
    ]);
    assert.equal(doubted.doubt_out_of_sight, false);
    // Nobody confirmed it, so the repair has no temporary fix of its own.
    assert.deepEqual((await on(repair)).fixes, []);
    const all = await temporaryFixesAt(p.h.appPool, p.person("Vera"), p.site);
    assert.ok("fixes" in all);
    assert.ok(!all.fixes.some((f) => f.fix.work_order_id === repair));
    assert.equal((await p.stored(repair)).records.length, 0);

    // While the reviewer can still take it back, the doubt stands.
    applied(await accept(review));
    assert.deepEqual(await stateOf(fix), [true, [review]]);
    assert.equal((await p.stored(repair)).records.length, 0);
    await pastUndo();
    assert.deepEqual(await stateOf(fix), [true, []]);
    const own = await fixOf(repaired);
    assert.equal(own.marked.by, p.person("Luis"));
    assert.equal(own.marked.by_name, "Luis");
    assert.equal(own.finished, true);
    assert.equal(own.outstanding, true);
    assert.deepEqual(await jobOf(repair), before);
    const { records, receipts } = await p.stored(repair);
    assert.deepEqual(
      [records.length, records[0].id, records[0].created_by],
      [1, said.id, p.person("Luis")],
    );
    assert.equal(receipts.length, 1);
  });

  it("stops counting when rejected, and nothing else changes", async () => {
    const { fix, repair, repaired } = await resolvedFix();
    const before = await jobOf(repair);
    const review = late(await phone("Luis", mark(repaired)));
    assert.deepEqual(await stateOf(fix), [true, [review]]);
    await rejected(review);
    assert.deepEqual(await stateOf(fix), [false, []]);
    assert.deepEqual(await jobOf(repair), before);
    assert.deepEqual(await p.stored(repair), {
      records: [],
      receipts: [],
      audited: [],
    });
  });

  it("is in doubt again when its reviewer takes the decision back", async () => {
    const { fix, repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    for (const act of [accept, reject]) {
      const decision = await act(review);
      applied(decision);
      assert.deepEqual(await stateOf(fix), [true, [review]]);
      applied(
        await decide("Priya", review, {
          kind: "undo",
          change_id: decision.change_id,
        }),
      );
      await pastUndo();
      assert.equal((await entryOf(review)).status, "open");
      assert.deepEqual(await stateOf(fix), [true, [review]]);
    }
  });

  it("leaves a fix resolved by a supervisor, or by another repair", async () => {
    const { fix, repaired } = await resolvedFix();
    kept(await p.send("Priya", resolve(fix)));
    const one = late(await phone("Luis", mark(repaired)));
    const stands = await fixOf(fix);
    assert.equal(stands.outstanding, false);
    assert.deepEqual(
      stands.support.map((r) => r.kind),
      ["resolve"],
    );
    assert.deepEqual(
      stands.doubts.map((d) => d.review_id),
      [one],
    );

    const two = await resolvedFix();
    const second = await p.job("Luis", "Replace flange");
    kept(await p.send("Paul", link(two.fix, second)));
    kept(await p.send("Luis", answer(two.fix, second)));
    await p.complete(second, "Luis");
    late(await phone("Luis", mark(two.repaired)));
    const left = await fixOf(two.fix);
    assert.equal(left.outstanding, false);
    assert.deepEqual(
      left.support.map((r) => r.kind === "answer" && r.repair_id),
      [second],
    );
  });

  it("touches only the round it names, also when the repair is reopened while it waits", async () => {
    const { fix, repair, repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    await p.reopen(repair);
    // The reopening took the support away itself: no doubt is left to name.
    assert.deepEqual(await stateOf(fix), [true, []]);
    kept(await p.send("Luis", answer(fix, repair, { repair_round: 1 })));
    await p.complete(repair, "Luis");
    assert.deepEqual(await stateOf(fix), [false, []]);
    const before = await jobOf(repair);
    await accepted(review);
    assert.deepEqual(await stateOf(fix), [false, []]);
    assert.deepEqual(await jobOf(repair), before);
    assert.deepEqual(
      (await on(repair)).fixes.map((f) => f.fix.round),
      [0],
    );
  });

  it("about an earlier round waits though the repair is under way, and leaves it so", async () => {
    const { repair, repaired } = await resolvedFix();
    await p.reopen(repair);
    const before = await jobOf(repair);
    assert.equal(before.job.status, "in_progress");
    const review = late(await phone("Luis", mark(repaired)));
    await accepted(review);
    assert.deepEqual(await jobOf(repair), before);
    assert.equal((await fixOf(repaired)).outstanding, true);
  });

  it("on a repair marked temporary in another round changes nothing it resolves now", async () => {
    const { fix, repair } = await p.linked();
    kept(await p.send("Luis", mark({ work_order_id: repair, round: 0 })));
    await p.complete(repair, "Luis");
    await p.back(repair);
    kept(await p.send("Luis", answer(fix, repair, { repair_round: 1 })));
    await p.complete(repair, "Luis");
    await p.close(repair);
    assert.deepEqual(await stateOf(fix), [false, []]);
    // Said again from another phone, it is the mark there is: nothing waits.
    applied(await phone("Luis", mark({ work_order_id: repair, round: 0 })));
    assert.deepEqual(await stateOf(fix), [false, []]);
    const now = late(
      await phone("Luis", mark({ work_order_id: repair, round: 1 })),
    );
    assert.deepEqual(await stateOf(fix), [true, [now]]);
  });

  it("touches every fix its repair had resolved", async () => {
    const { fix, repair, order } = await p.linked();
    const other = { work_order_id: await p.job(), round: 0 };
    kept(await p.send("Dana", mark(other)));
    kept(await p.send("Paul", link(other, repair)));
    for (const each of [fix, other])
      kept(await p.send("Luis", answer(each, repair)));
    await p.complete(repair, "Luis");
    await p.close(repair);
    const apart = await resolvedFix();
    const review = late(
      await phone("Luis", mark({ work_order_id: repair, round: 0 })),
    );
    for (const each of [fix, other])
      assert.deepEqual(await stateOf(each), [true, [review]]);
    assert.deepEqual(await stateOf(apart.fix), [false, []]);
    assert.ok(order);
  });
});

describe("an earlier Yes stays in the history (#1726)", () => {
  /** The one Yes on a fix as `who` reads it, and what is shown against it. */
  const yesOf = async (fix: FixRef, who = "Vera") => {
    const { history } = (await on(fix.work_order_id, who)).fixes[0] ?? {};
    const yes = history?.filter((h) => h.answer.answer === "yes") ?? [];
    assert.equal(yes.length, 1);
    return yes[0] as NonNullable<(typeof yes)[0]>;
  };

  it("with who said it and when, in doubt, and after the report is accepted or rejected", async () => {
    for (const decided of [accepted, rejected]) {
      const { fix, repaired } = await resolvedFix();
      const was = await yesOf(fix);
      assert.deepEqual([was.counts, was.against], [true, []]);
      assert.equal(was.answer.by, p.person("Luis"));
      assert.equal(was.answer.by_name, "Luis");
      assert.ok(Date.parse(was.answer.at) > 0);

      const said = mark(repaired);
      const review = late(await phone("Luis", said));
      const doubted = await yesOf(fix, "Priya");
      assert.deepEqual(doubted.answer, was.answer);
      assert.equal(doubted.counts, false);
      const [report, ...more] = doubted.against;
      assert.ok(report);
      assert.deepEqual(more, []);
      assert.deepEqual(
        { ...report, at: Date.parse(report.at) },
        {
          id: said.id,
          said: "mark",
          at: Date.parse(said.at),
          by: p.person("Luis"),
          by_name: "Luis",
          awaiting_review: true,
          review_id: review,
        },
      );
      const all = await temporaryFixesAt(
        p.h.appPool,
        p.person("Priya"),
        p.site,
      );
      assert.ok("fixes" in all);
      assert.deepEqual(
        all.fixes.find((f) => f.fix.work_order_id === fix.work_order_id)
          ?.history,
        [doubted],
      );

      await decided(review);
      const after = await yesOf(fix);
      assert.deepEqual(after.answer, was.answer);
      if (decided === rejected)
        assert.deepEqual([after.counts, after.against], [true, []]);
      else {
        assert.equal(after.counts, false);
        assert.deepEqual(
          after.against.map((r) => [
            r.id,
            r.by_name,
            r.awaiting_review,
            r.review_id,
          ]),
          [[said.id, "Luis", false, null]],
        );
      }
    }
  });

  it("beside a late No or unsure, and beside a supervisor's own resolution", async () => {
    for (const said of ["no", "unsure"] as const) {
      const { fix, repair } = await resolvedFix();
      kept(await p.send("Priya", resolve(fix)));
      const was = await yesOf(fix);
      const review = late(
        await phone(
          "Luis",
          answer(fix, repair, { answer: said, replaces: [was.answer.id] }),
        ),
      );
      const doubted = await yesOf(fix);
      assert.deepEqual(doubted.answer, was.answer);
      assert.deepEqual(
        doubted.against.map((r) => [r.said, r.awaiting_review]),
        [[said, true]],
      );
      assert.equal((await fixOf(fix)).outstanding, false);
      await accepted(review);
      const after = await yesOf(fix);
      assert.deepEqual(after.answer, was.answer);
      assert.deepEqual(
        after.against.map((r) => [r.said, r.awaiting_review]),
        [[said, false]],
      );
    }
  });

  it("tells who sent a waiting report only to its author and who may settle it", async () => {
    const { fix, repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    for (const [who, told] of [
      ["Luis", true],
      ["Priya", true],
      ["Ada", true],
      ["Dana", false],
      ["Paul", false],
      ["Vera", false],
    ] as const) {
      const { against } = await yesOf(fix, who);
      assert.deepEqual(
        against.map((r) => [r.review_id, r.by, r.by_name]),
        [[review, told ? p.person("Luis") : null, told ? "Luis" : null]],
        who,
      );
    }
  });
});

describe("a late answer (#1726)", () => {
  it("of Yes resolves nothing until accepted, and then only its own fix", async () => {
    const { fix, repair } = await p.linked();
    const other = { work_order_id: await p.job(), round: 0 };
    kept(await p.send("Dana", mark(other)));
    kept(await p.send("Paul", link(other, repair)));
    await p.complete(repair, "Luis");
    await p.close(repair);
    const before = await jobOf(repair);
    const yes = answer(fix, repair);
    const review = late(await phone("Luis", yes));
    assert.deepEqual(await stateOf(fix), [true, []]);
    applied(await accept(review));
    assert.deepEqual(await stateOf(fix), [true, []], "not before it is final");
    await pastUndo();
    const now = await fixOf(fix);
    assert.equal(now.outstanding, false);
    assert.deepEqual(
      now.support.map((r) => [r.id, r.by]),
      [[yes.id, p.person("Luis")]],
    );
    assert.deepEqual(await stateOf(other), [true, []]);
    assert.deepEqual(await jobOf(repair), before);
  });

  it("of Yes never counts when rejected", async () => {
    const { fix, repair } = await unanswered();
    const before = await jobOf(repair);
    await rejected(late(await phone("Luis", answer(fix, repair))));
    assert.deepEqual(await stateOf(fix), [true, []]);
    assert.deepEqual(await jobOf(repair), before);
  });

  it("of Yes counts only for the round it names when the repair was reopened meanwhile", async () => {
    const { fix, repair } = await unanswered();
    const review = late(await phone("Luis", answer(fix, repair)));
    await p.reopen(repair);
    const before = await jobOf(repair);
    await accepted(review);
    assert.deepEqual(await stateOf(fix), [true, []]);
    assert.deepEqual(await jobOf(repair), before);
    await p.complete(repair, "Luis");
    assert.deepEqual(await stateOf(fix), [true, []]);
  });

  it("of No or unsure puts an accepted Yes in doubt, on the fix it names only", async () => {
    for (const said of ["no", "unsure"] as const) {
      const { fix, repair } = await p.linked();
      const other = { work_order_id: await p.job(), round: 0 };
      kept(await p.send("Dana", mark(other)));
      kept(await p.send("Paul", link(other, repair)));
      const yes = kept(await p.send("Luis", answer(fix, repair)));
      kept(await p.send("Luis", answer(other, repair)));
      await p.complete(repair, "Luis");
      await p.close(repair);
      const no = () =>
        phone(
          "Luis",
          answer(fix, repair, { answer: said, replaces: [yes.id] }),
        );
      const review = late(await no());
      assert.deepEqual(await stateOf(fix), [true, [review]], said);
      assert.deepEqual(await stateOf(other), [false, []], said);
      await rejected(review);
      assert.deepEqual(await stateOf(fix), [false, []], said);
      await accepted(late(await no()));
      assert.deepEqual(await stateOf(fix), [true, []], said);
      assert.deepEqual(await stateOf(other), [false, []], said);
    }
  });

  for (const said of ["no", "unsure"] as const)
    it(`of ${said} moves nothing on the Closed job, and keeps the Yes readable, waiting, dismissed and accepted`, async () => {
      const { fix, repair } = await resolvedFix();
      const before = await jobOf(repair);
      const yesCounts = async (counts: boolean, why: string) => {
        assert.deepEqual(await jobOf(repair), before, why);
        const [first] = (await fixOf(fix)).history;
        assert.deepEqual(
          [first?.answer.answer, first?.counts],
          ["yes", counts],
        );
      };
      const send = () => phone("Luis", answer(fix, repair, { answer: said }));
      const dismissed = late(await send());
      assert.deepEqual(await stateOf(fix), [true, [dismissed]]);
      await yesCounts(false, "waiting");
      await rejected(dismissed);
      assert.deepEqual(await stateOf(fix), [false, []]);
      await yesCounts(true, "dismissed");
      const taken = late(await send());
      await accepted(taken);
      assert.deepEqual(await stateOf(fix), [true, []]);
      await yesCounts(false, "accepted");
      // It spoke of that round only: the next one's Yes resolves the fix.
      await p.reopen(repair);
      kept(await p.send("Luis", answer(fix, repair, { repair_round: 1 })));
      await p.complete(repair, "Luis");
      await p.close(repair);
      assert.deepEqual(await stateOf(fix), [false, []]);
      const earlier = late(
        await phone("Luis", answer(fix, repair, { answer: said })),
      );
      assert.deepEqual(await stateOf(fix), [false, []]);
      await rejected(earlier);
    });

  for (const said of ["no", "unsure"] as const)
    it(`of ${said} beside other doubts: the Yes counts again only once the last is dismissed`, async () => {
      const other = said === "no" ? "unsure" : "no";
      const doubts = (fix: FixRef, repair: string) => ({
        answer: answer(fix, repair, { answer: said }),
        other: answer(fix, repair, { answer: other }),
        mark: mark({ work_order_id: repair, round: 0 }),
      });
      for (const order of [
        ["answer", "other", "mark"],
        ["mark", "other", "answer"],
      ] as const)
        for (const accepts of [null, 0, 1, 2]) {
          const { fix, repair } = await resolvedFix();
          const before = await jobOf(repair);
          const sent = doubts(fix, repair);
          const waiting: string[] = [];
          for (const which of order)
            waiting.push(late(await phone("Luis", sent[which])));
          assert.deepEqual(await stateOf(fix), [true, [...waiting].sort()]);
          for (const [n, review] of waiting.entries()) {
            await (n === accepts ? accepted(review) : rejected(review));
            const left = waiting.slice(n + 1);
            const stays = left.length > 0 || (accepts !== null && accepts <= n);
            const why = `${order.join()} accepting ${accepts}, decided ${n + 1}`;
            const found = await fixOf(fix);
            assert.equal(found.outstanding, stays, why);
            assert.equal(found.history[0]?.answer.answer, "yes", why);
            assert.deepEqual(await jobOf(repair), before, why);
          }
          kept(await p.send("Priya", resolve(fix)));
          assert.equal((await fixOf(fix)).outstanding, false);
        }
    });

  it("of Yes that changes a No leaves the No standing until accepted", async () => {
    const { fix, repair } = await p.linked();
    const no = kept(
      await p.send("Luis", answer(fix, repair, { answer: "no" })),
    );
    await p.complete(repair, "Luis");
    await p.close(repair);
    const review = late(
      await phone("Luis", answer(fix, repair, { replaces: [no.id] })),
    );
    assert.deepEqual(await stateOf(fix), [true, []]);
    await accepted(review);
    assert.deepEqual(await stateOf(fix), [false, []]);
  });
});

describe("one command, one record (#1726)", () => {
  it("sent again is answered the same, waiting or kept, whatever its change is called", async () => {
    const { repaired, repair } = await resolvedFix();
    const change = changeOf(mark(repaired), p.site);
    const first = await pushed("Luis", change);
    const review = late(first);
    assert.deepEqual(await pushed("Luis", change), {
      ...first,
      replayed: true,
    });
    const again = { ...change, change_id: randomUUID() };
    assert.equal(late(await pushed("Luis", again)), review);
    assert.equal(await entriesFor(change.record_id), 1);
    // The same id with other content, or from someone else, is not it.
    refused(
      await pushed("Luis", {
        ...change,
        change_id: randomUUID(),
        fields: { ...change.fields, round: 1 },
      }),
      "invalid",
      "id_taken",
    );
    refused(
      await pushed("Priya", { ...change, change_id: randomUUID() }),
      "invalid",
      "id_taken",
    );
    await accepted(review);
    for (const id of [change.change_id, again.change_id])
      assert.equal(
        late(await pushed("Luis", { ...change, change_id: id })),
        review,
      );
    applied(await pushed("Luis", { ...change, change_id: randomUUID() }));
    const { records, receipts } = await p.stored(repair);
    assert.deepEqual([records.length, receipts.length], [1, 1]);
  });

  it("stays rejected when it is sent again", async () => {
    const { fix, repaired } = await resolvedFix();
    const change = changeOf(mark(repaired), p.site);
    const review = late(await pushed("Luis", change));
    await rejected(review);
    assert.equal(
      late(await pushed("Luis", { ...change, change_id: randomUUID() })),
      review,
    );
    assert.deepEqual(await stateOf(fix), [false, []]);
  });

  it("is not recorded twice by a phone and the server's own route", async () => {
    // Kept by the server's route, then sent by a phone.
    const order = await p.job();
    const said = mark({ work_order_id: order, round: 0 });
    kept(await p.send("Dana", said));
    applied(await phone("Dana", said));
    // Kept from a phone, then sent the other way.
    const second = await p.job();
    const other = mark({ work_order_id: second, round: 0 });
    applied(await phone("Dana", other));
    const repeat = await p.send("Dana", other);
    assert.ok("record" in repeat && !repeat.write, JSON.stringify(repeat));
    // Waiting from a phone, when the other route would still take it.
    const third = await p.job();
    const waits = mark({ work_order_id: third, round: 0 });
    await p.complete(third);
    const review = late(await phone("Dana", waits, { seen_status: 1 }));
    assert.deepEqual(await p.send("Dana", waits), { error: "id_taken" });
    await accepted(review);
    for (const each of [order, second, third]) {
      const { records, receipts } = await p.stored(each);
      assert.deepEqual([records.length, receipts.length], [1, 1]);
    }
    const back = await p.send("Dana", waits);
    assert.ok("record" in back && !back.write);
  });

  it("said on two phones waits as two entries and is kept once", async () => {
    const { fix, repair, repaired } = await resolvedFix();
    const one = late(await phone("Luis", mark(repaired)));
    const two = late(await phone("Priya", mark(repaired)));
    assert.notEqual(one, two);
    assert.deepEqual(await stateOf(fix), [true, [one, two].sort()]);
    await rejected(one);
    assert.deepEqual(await stateOf(fix), [true, [two]]);
    await accepted(two);
    const three = await phone("Luis", mark(repaired), {}, "Luis tablet");
    applied(three);
    assert.equal((await p.stored(repair)).records.length, 1);

    const more = await resolvedFix();
    const first = late(await phone("Luis", mark(more.repaired)));
    const other = late(await phone("Priya", mark(more.repaired)));
    await accepted(first);
    await accepted(other);
    assert.equal((await p.stored(more.repair)).records.length, 1);
  });

  it("sent many times at once waits once", async () => {
    const { repaired } = await resolvedFix();
    const change = changeOf(mark(repaired), p.site);
    const receipts = await Promise.all(
      Array.from({ length: 8 }, (_, n) =>
        pushed("Luis", {
          ...change,
          change_id: n % 2 ? randomUUID() : change.change_id,
        }),
      ),
    );
    assert.equal(new Set(receipts.map(late)).size, 1);
    assert.equal(await entriesFor(change.record_id), 1);
  });
});

describe("who decides, and what they race (#1726)", () => {
  const outcomes = (receipts: readonly Receipt[]) =>
    receipts.map((r) => (r.outcome === "refused" ? r.reason : r.outcome));

  it("the first of two accepts, or of an accept and a reject, stands", async () => {
    for (const [first, second, resolution] of [
      [accept, accept, "accepted"],
      [accept, reject, "accepted"],
      [reject, accept, "rejected"],
    ] as const) {
      const { fix, repair, repaired } = await resolvedFix();
      const before = await jobOf(repair);
      const review = late(await phone("Luis", mark(repaired)));
      const race = await p.inTurn(
        "sync_conflict",
        review,
        () => first(review, "Priya"),
        () => second(review, "Ada"),
      );
      assert.deepEqual(outcomes(race), ["applied", "settled_first"]);
      await pastUndo();
      refused(await accept(review), "settled_first");
      assert.equal((await entryOf(review)).resolution, resolution);
      const taken = resolution === "accepted";
      assert.equal((await p.stored(repair)).records.length, taken ? 1 : 0);
      assert.deepEqual(await stateOf(fix), [taken, []]);
      assert.deepEqual(await jobOf(repair), before);
    }
  });

  it("an accept and a reopening both happen, in either order, and the entry keeps its round", async () => {
    for (const acceptFirst of [true, false]) {
      const { fix, repair } = await unanswered();
      const review = late(await phone("Luis", answer(fix, repair)));
      const acts = [() => accept(review), () => p.reopen(repair)] as const;
      await p.inTurn<unknown[]>(
        "work_order",
        repair,
        ...(acceptFirst ? acts : ([acts[1], acts[0]] as const)),
      );
      const before = await jobOf(repair);
      assert.equal(before.job.status, "in_progress");
      await pastUndo();
      assert.equal((await entryOf(review)).resolution, "accepted");
      assert.deepEqual(await jobOf(repair), before);
      const { records } = await p.stored(fix.work_order_id);
      assert.deepEqual(
        records.filter((r) => r.kind === "answer").map((r) => r.repair_round),
        [0],
      );
      assert.deepEqual(await stateOf(fix), [true, []]);
    }
  });

  it("an accept holds the job without writing it, beside a start, a reopening and an opening being filled", async () => {
    // Accepting locks the fix's job and the repair by id. A start or a reopening
    // holds its job, then waits for its people's time while a confirmation has
    // it (0267). The accept asks for neither, so no wait can come back to it.
    const deadlocks = async () =>
      (
        await p.h.pool.query(
          "SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()",
        )
      ).rows[0].deadlocks;
    /** The version of the row: a lock leaves it, any write moves it. */
    const written = async (...orders: string[]) =>
      (
        await p.h.pool.query(
          "SELECT id, xmin::text, ctid::text FROM work_order WHERE id = ANY ($1) ORDER BY id",
          [orders],
        )
      ).rows;
    const was = await deadlocks();
    for (const first of ["accept", "start"])
      for (const final of [false, true]) {
        const { fix, repair } = await unanswered();
        const opened = await p.job("Luis", "Grease bearing");
        const review = late(await phone("Luis", answer(fix, repair)));
        if (final) {
          const before = await written(fix.work_order_id, repair);
          applied(await accept(review));
          skew += REVIEW_UNDO_GRACE_MS + 1;
          assert.deepEqual(await written(fix.work_order_id, repair), before);
        }
        const deciding = async () =>
          final ? p.h.sync.finalizeDue() : applied(await accept(review));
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
          // Held by the opening, the accept still goes through alone.
          if (first === "accept") {
            const before = await written(fix.work_order_id, repair);
            await deciding();
            assert.deepEqual(await written(fix.work_order_id, repair), before);
          }
          // Under way again: it holds the repair and waits for Luis's time.
          const back = p.reopen(repair);
          back.catch(() => {});
          await p.waits(1);
          const after = first === "start" ? deciding() : undefined;
          after?.catch(() => {});
          if (after) await p.waits(2);
          // What a confirmation goes on to lock: its own job again.
          await confirm.query(
            "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
            [opened],
          );
          await confirm.query("COMMIT");
          await back;
          await after;
        } finally {
          await confirm.query("ROLLBACK");
          confirm.release();
        }
        await pastUndo();
        const job = await jobOf(repair);
        assert.equal(job.job.status, "in_progress");
        assert.equal((await entryOf(review)).resolution, "accepted");
        assert.equal((await p.stored(fix.work_order_id)).records.length, 3);
      }
    assert.equal(await deadlocks(), was);
  });

  it("an accept and its author's access being changed both finish, in either order", async () => {
    // The accept holds the jobs when it asks for the author's row. Whoever
    // changes their access holds that row and asks for no job.
    const both = ["Technician", "Supervisor"] as const;
    for (const [author, acceptFirst] of [
      ["Ines", true],
      ["Omar", false],
    ] as const) {
      const { fix, repair, repaired } = await resolvedFix();
      const who = await p.member(author, [...both]);
      const review = late(await phone(who, mark(repaired)));
      const acts = [
        () => accept(review),
        () => p.setRoles(who, ["Technician"], [...both]),
      ] as const;
      const ended = await p.inTurn<unknown[]>(
        "person",
        p.person(who),
        ...(acceptFirst ? acts : ([acts[1], acts[0]] as const)),
      );
      assert.equal(ended.length, 2);
      assert.equal((await jobOf(repair)).job.status, "closed");
      assert.equal((await fixOf(fix)).outstanding, true);
    }
  });

  it("only someone who may settle late entries when they decide", async () => {
    const { fix, repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    for (const who of ["Luis", "Dana", "Vera", "Paul"])
      for (const act of [accept, reject])
        refused(await act(review, who), "not_allowed");
    const lead = await p.member("Lena", ["Supervisor"]);
    await p.setRoles(lead, ["Viewer"], ["Supervisor"]);
    refused(await accept(review, lead), "not_allowed");
    assert.deepEqual(await stateOf(fix), [true, [review]]);
    // A decision made while they could stands, as for any late entry.
    await p.setRoles(lead, ["Supervisor"], ["Viewer"]);
    applied(await accept(review, lead));
    await p.setRoles(lead, ["Viewer"], ["Supervisor"]);
    await pastUndo();
    assert.equal((await entryOf(review)).resolution, "accepted");
    assert.equal((await fixOf(repaired)).outstanding, true);
  });

  it("not for an author who may no longer say it: it waits, and can be rejected", async () => {
    const tess = await p.member("Tess", ["Technician"]);
    const repair = await p.job(tess, "Replace pipe");
    const order = await p.job();
    const fix = { work_order_id: order, round: 0 };
    kept(await p.send("Dana", mark(fix)));
    kept(await p.send("Paul", link(fix, repair)));
    kept(await p.send(tess, answer(fix, repair)));
    await p.complete(repair, tess);
    await p.close(repair);
    const review = late(
      await phone(tess, mark({ work_order_id: repair, round: 0 })),
    );
    await p.setRoles(tess, ["Viewer"], ["Technician"]);
    refused(await accept(review), "not_allowed", "author_not_allowed");
    assert.deepEqual(await stateOf(fix), [true, [review]]);
    await p.setRoles(tess, ["Technician"], ["Viewer"]);
    applied(await accept(review));
    await p.setRoles(tess, ["Viewer"], ["Technician"]);
    await pastUndo();
    assert.equal((await entryOf(review)).status, "open");
    assert.equal((await p.stored(repair)).records.length, 0);
    assert.deepEqual(await stateOf(fix), [true, [review]]);
    await rejected(review);
    assert.deepEqual(await stateOf(fix), [false, []]);
  });

  it("shows in the audit trail who said it, who decided and when, on the job it is about", async () => {
    const { fix, repair } = await unanswered();
    const review = late(await phone("Luis", answer(fix, repair)));
    await accepted(review);
    const turned = late(
      await phone("Luis", answer(fix, repair, { answer: "no" })),
    );
    await rejected(turned);
    const trail = async (order: string) =>
      (
        (
          await p.api(
            "Priya",
            "GET",
            `/api/sites/${p.site}/audit?record=${order}&table=work_order`,
          )
        ).entries as AuditEntryView[]
      ).map((e) => [e.actorName, e.action]);
    const about = await trail(repair);
    for (const [who, action] of [
      ["Luis", "create"],
      ["Priya", "accepted"],
      ["Priya", "rejected"],
    ])
      assert.ok(
        about.some(
          ([name, words]) =>
            name === who &&
            (action === "create" ||
              String(words).toLowerCase().includes(String(action))),
        ),
        `${who} ${action}: ${JSON.stringify(about)}`,
      );
    const { rows } = await p.h.pool.query(
      `SELECT created_by, action, after_value ->> 'resolution' AS resolution, created_at
       FROM audit_entry WHERE table_name = 'sync_conflict' AND record_id = ANY ($1)
         AND (action = 'create' OR after_value ->> 'undo_until' IS NOT NULL) ORDER BY id`,
      [[review, turned]],
    );
    assert.deepEqual(
      rows.map((r) => [r.created_by, r.resolution]),
      [
        [p.person("Luis"), null],
        [p.person("Priya"), "accepted"],
        [p.person("Luis"), null],
        [p.person("Priya"), "rejected"],
      ],
    );
    assert.ok(rows.every((r) => r.created_at instanceof Date));
    // The record itself is its author's, from their own phone and change.
    const { rows: said } = await p.h.pool.query(
      `SELECT created_by, device_id FROM audit_entry
       WHERE table_name = 'temporary_fix_record' AND after_value ->> 'kind' = 'answer'
         AND after_value ->> 'repair_id' = $1`,
      [repair],
    );
    assert.deepEqual(said, [
      { created_by: p.person("Luis"), device_id: deviceOf("Luis") },
    ]);
  });
});

describe("late evidence sent with its ids in another case (#1726)", () => {
  /** Every other letter in upper case, so it is neither way a uuid is stored. */
  const mixed = (id: string) => {
    let letters = 0;
    const sent = id.replace(/[a-f]/g, (c) =>
      letters++ % 2 ? c : c.toUpperCase(),
    );
    assert.notEqual(sent, id);
    return sent;
  };
  /** The entries about a review that a work order's history holds, with their link. */
  const inHistory = async (review: string, order: string) => {
    const { rows } = await p.h.pool.query(
      `SELECT id::text FROM audit_entry
       WHERE table_name = 'sync_conflict' AND record_id = $1 ORDER BY id`,
      [review],
    );
    const written = rows.map((r) => r.id as string);
    assert.ok(written.length > 0);
    const { entries } = (await p.api(
      "Priya",
      "GET",
      `/api/sites/${p.site}/audit?record=${order}&table=work_order`,
    )) as { entries: AuditEntryView[] };
    return {
      written: written.length,
      links: entries
        .filter((e) => written.includes(String(e.id)))
        .map((e) => [e.table, e.recordId, e.codeTable, e.code]),
    };
  };
  const codeOf = async (order: string) =>
    (await p.h.pool.query("SELECT code FROM work_order WHERE id = $1", [order]))
      .rows[0].code;

  for (const kind of ["answer", "mark", "resolve"] as const)
    it(`of ${kind} is in the history of the work order it is about, and of no other`, async () => {
      const { fix, order, repair } = await unanswered();
      const again = { work_order_id: mixed(repair), round: 0 };
      // A resolution is late only while the mark it rests on waits.
      if (kind === "resolve") late(await phone("Luis", mark(again)));
      const review = late(
        kind === "answer"
          ? await phone(
              "Luis",
              answer({ ...fix, work_order_id: mixed(order) }, mixed(repair)),
            )
          : kind === "mark"
            ? await phone("Luis", mark(again))
            : await phone("Priya", resolve(again)),
      );
      if (kind !== "resolve") await rejected(review);
      const about = await inHistory(review, repair);
      const link = ["work_order", repair, "work_order", await codeOf(repair)];
      assert.deepEqual(
        about.links,
        Array.from({ length: about.written }, () => link),
      );
      assert.deepEqual((await inHistory(review, order)).links, []);
    });
});

describe("late evidence on work a person can't open (#1726)", () => {
  const hide = (order: string, where = p.otherSite) =>
    p.directly(
      "work_order",
      "UPDATE work_order SET site_id = $2 WHERE id = $1",
      [order, where],
    );

  it("is refused alike for hidden, missing and other-site work, and keeps nothing", async () => {
    const { fix, repair } = await unanswered();
    const far = await p.member("Farah", ["Supervisor"], p.otherSite);
    const missing = randomUUID();
    refused(await phone(far, mark(fix)), "not_a_member");
    const sent = [
      changeOf(mark(fix), p.otherSite),
      changeOf(answer(fix, repair), p.otherSite),
    ];
    for (const change of sent)
      refused(await pushed(far, change), "unknown_record");
    await hide(fix.work_order_id);
    // The repair is Closed and here, but the fix it is asked about isn't.
    const answers = [
      answer(fix, repair),
      answer({ ...fix, work_order_id: missing }, repair),
    ];
    for (const command of answers)
      refused(await phone("Luis", command), "unknown_record");
    await hide(fix.work_order_id, p.site);
    const { rowCount } = await p.h.pool.query(
      "SELECT 1 FROM sync_conflict WHERE record_id = ANY ($1)",
      [[...sent.map((c) => c.record_id), ...answers.map((c) => c.id)]],
    );
    assert.equal(rowCount, 0);
  });

  it("says a hidden repair's report casts the doubt, and nothing of it", async () => {
    const { fix, repair, repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    await hide(repair);
    const seen = await fixOf(fix);
    assert.equal(seen.outstanding, true);
    assert.deepEqual(seen.doubts, []);
    assert.equal(seen.doubt_out_of_sight, true);
    assert.deepEqual(seen.history, []);
    assert.equal(seen.resolved_out_of_sight, false);
    for (const secret of [repair, review, p.person("Luis"), "Luis"])
      assert.ok(!JSON.stringify(seen).includes(secret), secret);
    await hide(repair, p.site);
  });

  it("gives a phone only the marker of someone else's entry", async () => {
    const { repaired } = await resolvedFix();
    const review = late(await phone("Luis", mark(repaired)));
    const held = async (who: string) => {
      const device = await p.h.device(p.person(who), `${who}-marker`);
      await device.engine.pull();
      return device.store.records("sync_conflict").find((r) => r.id === review)
        ?.data;
    };
    const own = await held("Priya");
    assert.equal(own?.detail, true);
    assert.equal(
      (own?.entry_fields as { kind?: string } | undefined)?.kind,
      "mark",
    );
    const marker = await held("Dana");
    assert.equal(marker?.detail, false);
    assert.ok(!JSON.stringify(marker).includes(p.person("Luis")));
    const list = await p.api("Priya", "GET", `/api/sites/${p.site}/conflicts`);
    const shown = list.review.find(
      (r: { row: { id: string } }) => r.row.id === review,
    );
    assert.equal(shown.record.work_order_id, repaired.work_order_id);
    assert.equal(shown.record.state, "closed");
  });

  it("gives a reviewer the code of the job the fix was made on, while it can be opened", async () => {
    const { fix, repair } = await unanswered();
    const review = late(await phone("Luis", answer(fix, repair)));
    const shown = async () =>
      (
        await p.api("Priya", "GET", `/api/sites/${p.site}/conflicts`)
      ).review.find((r: { row: { id: string } }) => r.row.id === review);
    const codeOf = async (order: string): Promise<string> =>
      (
        await p.h.pool.query("SELECT code FROM work_order WHERE id = $1", [
          order,
        ])
      ).rows[0].code;
    const code = await codeOf(fix.work_order_id);
    const answering = await codeOf(repair);
    assert.notEqual(answering, code);
    const open = await shown();
    assert.equal(open.record.work_order_id, repair);
    assert.equal(open.record.current_fields.temporary_fix_code, code);
    assert.equal(open.record.code, answering);
    const removed = (order: string, at: string) =>
      p.directly(
        "work_order",
        `UPDATE work_order SET deleted_at = ${at} WHERE id = $1`,
        [order],
      );
    for (const [away, back] of [
      [() => hide(fix.work_order_id), () => hide(fix.work_order_id, p.site)],
      [
        () => removed(fix.work_order_id, "now()"),
        () => removed(fix.work_order_id, "NULL"),
      ],
    ] as const) {
      await away();
      const gone = await shown();
      assert.equal(gone.record.current_fields.temporary_fix_code, null);
      assert.ok(!JSON.stringify(gone.record).includes(code));
      assert.equal(gone.record.code, answering);
      await back();
    }
    for (const [away, back] of [
      [() => hide(repair), () => hide(repair, p.site)],
      [() => removed(repair, "now()"), () => removed(repair, "NULL")],
    ] as const) {
      await away();
      const gone = await shown();
      assert.equal(gone.record, null);
      assert.ok(!JSON.stringify(gone).includes(answering));
      await back();
    }
  });
});

it("a member of both sites can't report across them (#1726)", async () => {
  const { fix, repair } = await unanswered();
  const both = await p.member("Bo", ["Supervisor"]);
  await withActor(p.h.appPool, p.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: p.otherSite,
      person_id: p.person(both),
      roles: ["Supervisor"],
    }),
  );
  for (const command of [mark(fix), answer(fix, repair), resolve(fix)])
    refused(
      await pushed(both, changeOf(command, p.otherSite)),
      "unknown_record",
    );
});
