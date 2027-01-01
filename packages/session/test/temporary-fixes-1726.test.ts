import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ChecklistResult,
  type ChecklistStep,
  checklistFindings,
  decideTemporaryFix,
  eventKindOf,
  type FindingResponse,
  type FixRef,
  fixesAskedOn,
  type Role,
  remedyOutcome,
  roundOf,
  type TemporaryFixCommand,
  type TemporaryFixDecision,
  type TemporaryFixEvent,
  type TemporaryFixReceipt,
  type TemporaryFixRecord,
  temporaryFixes,
  viewerMay,
  type WorkOrderStatus,
  type WorkType,
  workTypes,
} from "../src/index.ts";

// Temporary fixes (#1726). Sample: at Dallas Plant 02, Dana Reyes clamps a
// leaking pipe on one work order and a cracked guard on another. Luis Ortega
// does the lasting repair; Priya Shah supervises.

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = id(1);
const OTHER_SITE = id(2);
const PIPE = id(10);
const GUARD = id(11);
const REPAIR = id(20);
const REPAIR_B = id(21);
const UNKNOWN_ORDER = id(99);
const dana = { id: id(30), name: "Dana Reyes" };
const luis = { id: id(31), name: "Luis Ortega" };
const priya = { id: id(32), name: "Priya Shah" };

interface Viewer {
  roles: readonly Role[];
  guest?: boolean;
}
const technician: Viewer = { roles: ["Technician"] };
const supervisor: Viewer = { roles: ["Supervisor"] };

/** A small Hum: work orders with their events, the records, and the receipts. */
class Plant {
  #minute = 0;
  #seq = 0;
  #commands = 100;
  orders = new Map<
    string,
    { site_id: string; status: WorkOrderStatus; work_type: WorkType }
  >();
  events: TemporaryFixEvent[] = [];
  records: TemporaryFixRecord[] = [];
  receipts = new Map<string, TemporaryFixReceipt>();

  constructor() {
    for (const order of [PIPE, GUARD, REPAIR, REPAIR_B])
      this.orders.set(order, {
        site_id: SITE,
        status: "in_progress",
        work_type: "breakdown",
      });
  }

  /** Changes a work order as somebody else would. */
  set(
    order: string,
    over: Partial<{
      site_id: string;
      status: WorkOrderStatus;
      work_type: WorkType;
    }>,
  ) {
    const row = this.orders.get(order);
    assert.ok(row);
    Object.assign(row, over);
  }

  now() {
    this.#minute += 1;
    return new Date(Date.UTC(2026, 11, 30, 8, this.#minute)).toISOString();
  }

  move(order: string, to: WorkOrderStatus, made_at: string | null = null) {
    const row = this.orders.get(order);
    assert.ok(row);
    this.events.push({
      work_order_id: order,
      from_status: row.status,
      to_status: to,
      made_at,
      created_at: this.now(),
      sync_seq: String(++this.#seq),
      queued: null,
    });
    row.status = to;
  }

  /** What Hum answers, without keeping anything. */
  ask(
    command: TemporaryFixCommand,
    person = dana,
    viewer: Viewer = technician,
    over: {
      works_on?: boolean;
      hidden?: readonly string[];
      site_id?: string;
    } = {},
  ): TemporaryFixDecision {
    return decideTemporaryFix(command, {
      person,
      site_id: over.site_id ?? SITE,
      now: this.now(),
      orders: [...this.orders]
        .filter(([order]) => !over.hidden?.includes(order))
        .map(([order, row]) => ({
          id: order,
          ...row,
          may: (action) => viewerMay(viewer, action),
          works_on: over.works_on ?? true,
        })),
      events: this.events,
      records: this.records,
      receipt: this.receipts.get(command.id) ?? null,
    });
  }

  /** Sends a command and keeps what Hum would keep. */
  send(...args: Parameters<Plant["ask"]>): TemporaryFixDecision {
    const decision = this.ask(...args);
    const [command, person = dana] = args;
    if ("record" in decision && decision.write)
      this.records.push(decision.record);
    if (!this.receipts.has(command.id))
      this.receipts.set(command.id, {
        person_id: person.id,
        command,
        decision,
      });
    return decision;
  }

  ok(...args: Parameters<Plant["ask"]>): TemporaryFixRecord {
    const decision = this.send(...args);
    assert.ok("record" in decision, JSON.stringify(decision));
    return decision.record;
  }

  nextId = () => id(++this.#commands);
  mark = (fix: FixRef): TemporaryFixCommand => ({
    kind: "mark",
    id: this.nextId(),
    fix,
    at: this.now(),
  });
  link = (fix: FixRef, repair_id = REPAIR): TemporaryFixCommand => ({
    kind: "link",
    id: this.nextId(),
    fix,
    repair_id,
    at: this.now(),
  });
  answer = (
    fix: FixRef,
    answer: "yes" | "no" | "unsure",
    over: {
      repair_id?: string;
      repair_round?: number;
      replaces?: string[];
    } = {},
  ): TemporaryFixCommand => ({
    kind: "answer",
    id: this.nextId(),
    fix,
    repair_id: REPAIR,
    repair_round: 0,
    replaces: [],
    at: this.now(),
    ...over,
    answer,
  });
  resolve = (
    fix: FixRef,
    reason = "Replaced the pipe section during the shutdown",
  ): TemporaryFixCommand => ({
    kind: "resolve",
    id: this.nextId(),
    fix,
    reason,
    at: this.now(),
  });

  fixes = () => temporaryFixes(this);
  outstanding = () =>
    this.fixes()
      .filter((f) => f.outstanding)
      .map((f) => f.fix.work_order_id);
}

const pipe: FixRef = { work_order_id: PIPE, round: 0 };
const guard: FixRef = { work_order_id: GUARD, round: 0 };

/** The pipe clamped and finished, with the repair linked and under way. */
function clamped({ linked = true } = {}) {
  const plant = new Plant();
  plant.ok(plant.mark(pipe));
  plant.move(PIPE, "complete");
  plant.move(PIPE, "closed");
  if (linked) plant.ok(plant.link(pipe));
  return plant;
}

describe("1. an unmarked remedy has no known outcome", () => {
  it("says unknown, and lists nothing, for old finished work", () => {
    const plant = new Plant();
    plant.move(PIPE, "complete");
    plant.move(PIPE, "closed");
    assert.equal(remedyOutcome(pipe, plant.records), "unknown");
    assert.deepEqual(plant.fixes(), []);
  });

  it("keeps a repair unknown even when it resolved a fix", () => {
    const plant = clamped();
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), []);
    assert.equal(
      remedyOutcome({ work_order_id: REPAIR, round: 0 }, plant.records),
      "unknown",
    );
    assert.equal(remedyOutcome(pipe, plant.records), "temporary");
  });

  it("says nothing of a later round from an earlier mark", () => {
    const plant = clamped();
    plant.move(PIPE, "in_progress");
    assert.equal(roundOf(PIPE, plant.events).round, 1);
    assert.equal(
      remedyOutcome({ work_order_id: PIPE, round: 1 }, plant.records),
      "unknown",
    );
  });

  it("refuses to link, answer or resolve a fix nobody marked", () => {
    const plant = new Plant();
    for (const command of [
      plant.link(pipe),
      plant.answer(pipe, "yes"),
      plant.resolve(pipe),
    ])
      assert.deepEqual(plant.ask(command, priya, supervisor), {
        error: "temporary_fix_missing",
      });
  });
});

describe("2. temporary without a follow-up", () => {
  it("lists the fix with no linked repair and keeps the original finish", () => {
    const plant = new Plant();
    plant.ok(plant.mark(pipe));
    // Finished with no signal at 07:10; it reached Hum later.
    plant.move(PIPE, "complete", "2026-12-30T07:10:00.000Z");
    plant.move(PIPE, "closed");
    const [fix] = plant.fixes();
    assert.equal(fix?.outstanding, true);
    assert.deepEqual(fix?.repair_ids, []);
    assert.deepEqual(fix?.support, []);
    assert.equal(fix?.finished_at, "2026-12-30T07:10:00.000Z");
    assert.equal(fix?.marked.by, dana.id);

    plant.ok(plant.link(pipe), priya, supervisor);
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "complete");
    assert.equal(plant.fixes()[0]?.finished_at, "2026-12-30T07:10:00.000Z");
    plant.move(PIPE, "in_progress");
    plant.move(PIPE, "complete");
    assert.equal(plant.fixes()[0]?.finished_at, "2026-12-30T07:10:00.000Z");
  });

  it("stays listed while the work is under way and if it is then cancelled", () => {
    const plant = new Plant();
    plant.ok(plant.mark(pipe));
    assert.deepEqual(plant.outstanding(), [PIPE]);
    plant.move(PIPE, "cancelled");
    assert.deepEqual(plant.outstanding(), [PIPE]);
    assert.equal(plant.fixes()[0]?.finished_at, null);
  });

  it("takes a mark until the work is closed, for the round it is on", () => {
    const plant = new Plant();
    plant.move(PIPE, "complete");
    assert.ok("record" in plant.ask(plant.mark(pipe)));
    plant.move(PIPE, "closed");
    assert.deepEqual(plant.ask(plant.mark(pipe)), {
      error: "work_order_locked",
    });
    plant.move(PIPE, "in_progress");
    assert.deepEqual(plant.ask(plant.mark(pipe)), {
      error: "work_order_status_changed",
    });
    assert.ok("record" in plant.ask(plant.mark({ ...pipe, round: 1 })));
  });

  for (const work_type of workTypes) {
    const takes = work_type === "breakdown" || work_type === "corrective";
    it(`${takes ? "takes" : "refuses"} a mark on ${work_type} work`, () => {
      const plant = new Plant();
      plant.set(PIPE, { work_type });
      const decision = plant.ask(plant.mark(pipe));
      if (takes) assert.ok("record" in decision && decision.write);
      else
        assert.deepEqual(decision, {
          error: "work_order_closeout_entry_invalid",
        });
      // Who may see it and act on it comes first, whatever the type.
      assert.deepEqual(
        plant.ask(plant.mark(pipe), dana, technician, { hidden: [PIPE] }),
        { error: "not_found" },
      );
      assert.deepEqual(
        plant.ask(plant.mark(pipe), dana, { roles: ["Viewer"] }),
        { error: "role_refused" },
      );
      assert.deepEqual(
        plant.ask(plant.mark(pipe), dana, technician, { works_on: false }),
        { error: "work_order_not_assigned" },
      );
    });

    it(`lets a linked ${work_type} repair resolve a fix`, () => {
      const plant = clamped({ linked: false });
      plant.set(REPAIR, { work_type });
      plant.ok(plant.link(pipe));
      plant.ok(plant.answer(pipe, "yes"), luis);
      plant.move(REPAIR, "complete");
      assert.deepEqual(plant.outstanding(), []);
    });
  }

  it("keeps a fix already marked when the work's type is changed", () => {
    const plant = new Plant();
    plant.ok(plant.mark(pipe));
    plant.set(PIPE, { work_type: "preventive" });
    assert.deepEqual(plant.outstanding(), [PIPE]);
    plant.ok(plant.link(pipe));
    assert.ok("record" in plant.ask(plant.resolve(pipe), priya, supervisor));
  });

  it("needs someone who works on it", () => {
    const plant = new Plant();
    assert.deepEqual(
      plant.ask(plant.mark(pipe), dana, technician, { works_on: false }),
      { error: "work_order_not_assigned" },
    );
    assert.deepEqual(plant.ask(plant.mark(pipe), dana, { roles: ["Viewer"] }), {
      error: "role_refused",
    });
  });
});

describe("3. only an explicit Yes on a finished, linked, lasting repair resolves it", () => {
  it("asks on the linked repair, and nowhere else", () => {
    const plant = clamped();
    assert.deepEqual(
      fixesAskedOn(REPAIR, plant).map((q) => [q.fix, q.repair_round]),
      [[pipe, 0]],
    );
    assert.deepEqual(fixesAskedOn(REPAIR_B, plant), []);
    assert.deepEqual(
      plant.ask(plant.answer(pipe, "yes", { repair_id: REPAIR_B })),
      {
        error: "temporary_fix_not_linked",
      },
    );
  });

  it("resolves on Yes once the repair is finished, not before", () => {
    const plant = clamped();
    const yes = plant.ok(plant.answer(pipe, "yes"), luis);
    assert.deepEqual(plant.outstanding(), [PIPE]);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), []);
    assert.deepEqual(plant.fixes()[0]?.support, [yes]);
    plant.move(REPAIR, "closed");
    assert.deepEqual(plant.outstanding(), []);
  });

  for (const said of ["no", "unsure", null] as const)
    it(`stays outstanding when the answer is ${said ?? "missing"}`, () => {
      const plant = clamped();
      if (said) plant.ok(plant.answer(pipe, said), luis);
      plant.move(REPAIR, "complete");
      plant.move(REPAIR, "closed");
      assert.deepEqual(plant.outstanding(), [PIPE]);
    });

  it("stays outstanding when the repair is itself temporary, whichever was said first", () => {
    for (const markFirst of [true, false]) {
      const plant = clamped();
      const mark = plant.mark({ work_order_id: REPAIR, round: 0 });
      if (markFirst) plant.ok(mark, luis);
      plant.ok(plant.answer(pipe, "yes"), luis);
      if (!markFirst) plant.ok(mark, luis);
      plant.move(REPAIR, "complete");
      assert.deepEqual(plant.outstanding(), [PIPE, REPAIR]);
    }
  });

  it("stays outstanding when the repair is cancelled", () => {
    const plant = clamped();
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "cancelled");
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });

  it("gives an unlinked repair's Yes no weight, even if one was stored", () => {
    const plant = clamped();
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "complete");
    plant.records = plant.records.filter((r) => r.kind !== "link");
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });

  it("clears only the fix the Yes names, when one repair is linked to two", () => {
    const plant = clamped();
    plant.ok(plant.mark(guard));
    plant.move(GUARD, "complete");
    plant.ok(plant.link(guard));
    plant.ok(plant.answer(guard, "yes"), luis);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });

  it("takes an answer only while the repair can still change, from someone on it", () => {
    const plant = clamped();
    plant.ok(plant.link(pipe, REPAIR_B));
    plant.set(REPAIR_B, { site_id: SITE, status: "scheduled" });
    assert.deepEqual(
      plant.ask(plant.answer(pipe, "yes", { repair_id: REPAIR_B })),
      { error: "work_order_status_changed" },
    );
    assert.deepEqual(
      plant.ask(plant.answer(pipe, "yes"), luis, technician, {
        works_on: false,
      }),
      { error: "work_order_not_assigned" },
    );
    plant.move(REPAIR, "complete");
    plant.move(REPAIR, "closed");
    assert.deepEqual(plant.ask(plant.answer(pipe, "yes"), luis), {
      error: "work_order_locked",
    });
  });

  it("links only other open or complete work at the site", () => {
    const plant = clamped({ linked: false });
    const refused = { error: "temporary_fix_repair_unlinkable" };
    assert.deepEqual(plant.ask(plant.link(pipe, PIPE)), refused);
    for (const status of ["cancelled", "closed"] as const) {
      plant.set(REPAIR, { site_id: SITE, status });
      assert.deepEqual(plant.ask(plant.link(pipe)), refused);
    }
    plant.set(REPAIR, { site_id: OTHER_SITE, status: "in_progress" });
    assert.deepEqual(plant.ask(plant.link(pipe)), { error: "not_found" });
    assert.deepEqual(
      plant.ask(plant.link(pipe, REPAIR_B), dana, technician, {
        works_on: false,
      }),
      { error: "work_order_not_assigned" },
    );
    assert.ok(
      "record" in
        plant.ask(
          plant.link(pipe, REPAIR_B),
          luis,
          { roles: ["Planner"] },
          { works_on: false },
        ),
    );
  });
});

describe("4. reopening the repair takes back only that completion", () => {
  const resolved = () => {
    const plant = clamped();
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "complete");
    plant.move(REPAIR, "closed");
    assert.deepEqual(plant.outstanding(), []);
    return plant;
  };

  it("returns the flag on Reopen, and on Move back from Complete", () => {
    const reopened = resolved();
    assert.equal(eventKindOf("closed", "in_progress"), "reopened");
    reopened.move(REPAIR, "in_progress");
    assert.deepEqual(reopened.outstanding(), [PIPE]);

    const back = clamped();
    back.ok(back.answer(pipe, "yes"), luis);
    back.move(REPAIR, "complete");
    back.move(REPAIR, "in_progress");
    assert.deepEqual(back.outstanding(), [PIPE]);
  });

  it("needs a new Yes when it is finished again", () => {
    const plant = resolved();
    plant.move(REPAIR, "in_progress");
    const [question] = fixesAskedOn(REPAIR, plant);
    assert.deepEqual([question?.repair_round, question?.answers], [1, []]);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), [PIPE]);
    // An answer queued before the reopening names the earlier round.
    assert.deepEqual(plant.ask(plant.answer(pipe, "yes"), luis), {
      error: "work_order_status_changed",
    });
    plant.ok(plant.answer(pipe, "yes", { repair_round: 1 }), luis);
    assert.deepEqual(plant.outstanding(), []);
  });

  it("stays resolved by another repair's completion", () => {
    const plant = resolved();
    plant.ok(plant.link(pipe, REPAIR_B), priya, supervisor);
    const other = plant.ok(
      plant.answer(pipe, "yes", { repair_id: REPAIR_B }),
      luis,
    );
    plant.move(REPAIR_B, "complete");
    assert.equal(plant.fixes()[0]?.support.length, 2);
    plant.move(REPAIR, "in_progress");
    assert.deepEqual(plant.fixes()[0]?.support, [other]);
    assert.deepEqual(plant.outstanding(), []);
    plant.move(REPAIR_B, "in_progress");
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });

  it("stays resolved by a supervisor's resolution", () => {
    const plant = resolved();
    plant.ok(plant.resolve(pipe), priya, supervisor);
    plant.move(REPAIR, "in_progress");
    assert.deepEqual(plant.outstanding(), []);
  });

  it("keeps a second clamp on the reopened original apart from the first", () => {
    const plant = resolved();
    plant.move(PIPE, "in_progress");
    plant.ok(plant.mark({ ...pipe, round: 1 }));
    plant.move(PIPE, "complete");
    assert.deepEqual(
      plant.fixes().map((f) => [f.fix.round, f.outstanding]),
      [
        [0, false],
        [1, true],
      ],
    );
  });
});

describe("5. a supervisor's resolution elsewhere", () => {
  it("keeps who, when and why, and resolves only that fix", () => {
    const plant = clamped({ linked: false });
    plant.ok(plant.mark(guard));
    const command = plant.resolve(pipe, "  Replaced by the contractor ");
    const kept = plant.ok(command, priya, supervisor);
    assert.deepEqual(kept, {
      ...command,
      reason: "Replaced by the contractor",
      site_id: SITE,
      by: priya.id,
      by_name: "Priya Shah",
    });
    assert.deepEqual(plant.outstanding(), [GUARD]);
  });

  it("is for the roles that may close work, never a technician, planner or guest", () => {
    const plant = clamped({ linked: false });
    const ask = (viewer: Viewer) =>
      plant.ask(plant.resolve(pipe), priya, viewer);
    for (const role of ["Supervisor", "Manager", "Admin"] as const)
      assert.ok("record" in ask({ roles: [role] }), role);
    for (const viewer of [
      technician,
      { roles: ["Team lead"] },
      { roles: ["Planner"] },
      { roles: [], guest: true },
    ] satisfies Viewer[])
      assert.deepEqual(ask(viewer), { error: "role_refused" });
  });

  it("needs a reason in words, short enough to keep", () => {
    const plant = clamped({ linked: false });
    const ask = (reason: string) =>
      plant.ask(plant.resolve(pipe, reason), priya, supervisor);
    for (const [reason, problem] of [
      ["", "blank"],
      [" \n\t", "blank"],
      ["x".repeat(501), "too_long"],
    ] as const)
      assert.deepEqual(ask(reason), {
        error: "invalid",
        field: "reason",
        problem,
      });
  });

  it("never dates a decision later than Hum's clock", () => {
    const plant = clamped({ linked: false });
    const late = plant.ok(
      { ...plant.resolve(pipe), at: "2031-01-01T00:00:00.000Z" },
      priya,
      supervisor,
    );
    assert.ok(late.at < "2026-12-31");
  });

  it("judges by the roles held now, and keeps what was recorded before they ended", () => {
    const plant = clamped({ linked: false });
    plant.ok(plant.mark(guard));
    plant.ok(plant.resolve(pipe), priya, supervisor);
    assert.deepEqual(plant.ask(plant.resolve(guard), priya, technician), {
      error: "role_refused",
    });
    assert.deepEqual(plant.ask(plant.resolve(guard), priya, { roles: [] }), {
      error: "not_found",
    });
    assert.deepEqual(plant.outstanding(), [GUARD]);
  });

  it("answers a hidden record exactly as one that does not exist", () => {
    const plant = clamped();
    plant.ok(plant.resolve(pipe), priya, supervisor);
    const missing: FixRef = { work_order_id: UNKNOWN_ORDER, round: 0 };
    const over = { hidden: [PIPE] };
    for (const make of [
      plant.mark,
      plant.link,
      plant.resolve,
      (fix: FixRef) => plant.answer(fix, "yes"),
    ]) {
      const hidden = plant.ask(make(pipe), priya, supervisor, over);
      assert.deepEqual(hidden, { error: "not_found" });
      assert.deepEqual(hidden, plant.ask(make(missing), priya, supervisor));
      // Sent for a site the order is not at.
      assert.deepEqual(
        plant.ask(make(pipe), priya, supervisor, { site_id: OTHER_SITE }),
        hidden,
      );
      // No access left at the site, whatever the role would have said.
      assert.deepEqual(plant.ask(make(pipe), priya, { roles: [] }), hidden);
    }
    assert.deepEqual(
      plant.ask(plant.link(pipe), priya, supervisor, { hidden: [REPAIR] }),
      plant.ask(plant.link(pipe, UNKNOWN_ORDER), priya, supervisor),
    );
    assert.deepEqual(
      plant.ask(plant.answer(pipe, "yes"), priya, supervisor, {
        hidden: [REPAIR],
      }),
      { error: "not_found" },
    );
  });
});

describe("6. retries, two devices and late arrival", () => {
  it("answers a replay with the same result and keeps nothing more", () => {
    const plant = new Plant();
    const commands: [TemporaryFixCommand, typeof dana, Viewer][] = [
      [plant.mark(pipe), dana, technician],
      [plant.link(pipe), dana, technician],
      [plant.answer(pipe, "yes"), luis, technician],
      [plant.resolve(pipe), priya, supervisor],
    ];
    const first = commands.map((c) => plant.send(...c));
    const kept = structuredClone(plant.records);
    assert.equal(kept.length, 4);
    // The world moves on between the send and its retry.
    for (const order of [PIPE, REPAIR]) plant.move(order, "complete");
    for (const order of [PIPE, REPAIR]) plant.move(order, "closed");
    const before = plant.fixes();
    for (const _ of [1, 2])
      commands.forEach(([command, person], n) => {
        const was = first[n];
        assert.ok(was && "record" in was);
        // A JSON column may hand the command back with its keys reordered.
        const again = Object.fromEntries(
          Object.entries(command).reverse(),
        ) as TemporaryFixCommand;
        assert.deepEqual(plant.send(again, person, { roles: [] }), {
          record: was.record,
          write: false,
        });
      });
    assert.deepEqual(plant.records, kept);
    assert.deepEqual(plant.fixes(), before);
  });

  it("repeats a refusal too, though it would pass now", () => {
    const plant = clamped({ linked: false });
    const early = plant.answer(pipe, "yes");
    const refused = plant.send(early);
    assert.deepEqual(refused, { error: "temporary_fix_not_linked" });
    plant.ok(plant.link(pipe));
    assert.deepEqual(plant.send(early), refused);
  });

  it("refuses an id used again for anything else, or by anyone else", () => {
    const plant = clamped();
    const yes = plant.answer(pipe, "yes");
    plant.ok(yes, luis);
    const kept = structuredClone(plant.records);
    const taken = { error: "id_taken" };
    assert.deepEqual(
      plant.send({ ...yes, answer: "no" } as TemporaryFixCommand, luis),
      taken,
    );
    assert.deepEqual(
      plant.send({ ...yes, fix: guard } as TemporaryFixCommand, luis),
      taken,
    );
    assert.deepEqual(
      plant.send({ ...plant.resolve(pipe), id: yes.id }, luis, supervisor),
      taken,
    );
    assert.deepEqual(plant.send(yes, dana), taken);
    assert.deepEqual(plant.records, kept);
  });

  it("keeps one mark and one link when two devices send the same thing", () => {
    const plant = new Plant();
    const mark = plant.ok(plant.mark(pipe), dana);
    assert.deepEqual(plant.send(plant.mark(pipe), luis), {
      record: mark,
      write: false,
    });
    plant.move(PIPE, "complete");
    const link = plant.link(pipe);
    const kept = plant.ok(link, dana);
    for (const again of [link, link, plant.link(pipe)])
      assert.deepEqual(plant.send(again, dana), { record: kept, write: false });
    assert.deepEqual(
      plant.records.map((r) => r.kind),
      ["mark", "link"],
    );
    assert.deepEqual(plant.fixes()[0]?.repair_ids, [REPAIR]);
  });

  it("shows one fix and one question while a phone still holds its own copies", () => {
    const plant = clamped();
    const queued = plant.records.map((r) => ({ ...r, id: plant.nextId() }));
    plant.records.push(...queued);
    assert.equal(plant.fixes().length, 1);
    assert.deepEqual(plant.fixes()[0]?.repair_ids, [REPAIR]);
    assert.equal(fixesAskedOn(REPAIR, plant).length, 1);
  });

  it("keeps both of two devices' conflicting answers, outstanding until someone settles them", () => {
    for (const order of [
      ["yes", "no"],
      ["no", "yes"],
    ] as const) {
      const plant = clamped();
      const sent = order.map((said, n) =>
        plant.ok(plant.answer(pipe, said), n === 0 ? dana : luis),
      );
      plant.move(REPAIR, "complete");
      assert.deepEqual(plant.outstanding(), [PIPE]);
      const [question] = fixesAskedOn(REPAIR, plant);
      assert.deepEqual(question?.answers, sent);
      plant.ok(
        plant.answer(pipe, "yes", { replaces: sent.map((r) => r.id) }),
        luis,
      );
      assert.deepEqual(plant.outstanding(), []);
      assert.equal(fixesAskedOn(REPAIR, plant)[0]?.answers.length, 1);
    }
  });

  it("lets a person correct Yes to No before it is closed", () => {
    const plant = clamped();
    const yes = plant.ok(plant.answer(pipe, "yes"), luis);
    plant.move(REPAIR, "complete");
    plant.ok(plant.answer(pipe, "no", { replaces: [yes.id] }), luis);
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });

  it("cannot replace an answer about another fix or round", () => {
    const plant = clamped();
    plant.ok(plant.mark(guard));
    plant.ok(plant.link(guard));
    const no = plant.ok(plant.answer(guard, "no"), luis);
    plant.ok(plant.answer(pipe, "yes", { replaces: [no.id] }), luis);
    plant.ok(plant.answer(guard, "yes"), luis);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), [GUARD]);
  });

  it("reads the same whatever order the records and events arrive in", () => {
    const plant = clamped();
    const no = plant.ok(plant.answer(pipe, "no"), luis);
    plant.ok(plant.answer(pipe, "yes", { replaces: [no.id] }), luis);
    plant.move(REPAIR, "complete");
    plant.move(REPAIR, "in_progress");
    plant.ok(plant.answer(pipe, "yes", { repair_round: 1 }), luis);
    plant.move(REPAIR, "complete");
    plant.move(PIPE, "in_progress");
    plant.move(PIPE, "complete");
    const { records, events } = plant;
    const facts = (r: typeof records, e: typeof events) =>
      temporaryFixes({ records: r, events: e });
    const expected = facts(records, events);
    assert.equal(expected[0]?.outstanding, false);
    for (let n = 0; n < records.length; n++) {
      const turned = [...records.slice(n), ...records.slice(0, n)];
      assert.deepEqual(facts(turned, [...events].reverse()), expected);
      assert.deepEqual(facts(turned.reverse(), events), expected);
    }
    // Until the completion arrives, its Yes waits.
    const late = events.filter(
      (e) => !(e.work_order_id === REPAIR && e.to_status === "complete"),
    );
    assert.equal(facts(records, late)[0]?.outstanding, true);
  });
});

describe("7. an inspection's recheck is independent", () => {
  const INSPECTION = id(40);
  const step: ChecklistStep = {
    id: id(41),
    site_id: SITE,
    work_order_id: INSPECTION,
    position: 1,
    section: "",
    kind: "reading",
    title: "Pipe vibration",
    required: true,
    reading_min: null,
    reading_max: 11,
    reading_unit: "mm/s",
    from_template_id: null,
    version: 1,
  };
  const reading = (n: number, value: number): ChecklistResult => ({
    id: id(n),
    site_id: SITE,
    work_order_id: INSPECTION,
    step_id: step.id,
    value: { kind: "reading", reading: value },
    recorded_at: "2026-12-29T10:00:00.000Z",
    recorded_by: dana.id,
    recorded_by_name: dana.name,
    made_offline: false,
    sync_seq: n,
  });
  const response: FindingResponse = {
    id: id(44),
    site_id: SITE,
    work_order_id: INSPECTION,
    result_id: id(42),
    kind: "link",
    linked_work_order_id: REPAIR,
    reason: null,
    decided_at: "2026-12-29T11:00:00.000Z",
    decided_by: dana.id,
    decided_by_name: dana.name,
    made_offline: false,
    created_at: "2026-12-29T11:00:00.000Z",
  };
  const finding = (plant: Plant, results = [reading(42, 12.4)]) =>
    checklistFindings({
      steps: [step],
      results,
      responses: [response],
      orders: [
        {
          id: REPAIR,
          status: plant.orders.get(REPAIR)?.status ?? "cancelled",
          lead_id: luis.id,
          follow_up_step_id: null,
          created_at: "2026-12-29T11:00:00.000Z",
        },
      ],
    })[0];

  it("stays open when the same repair resolves the fix, or a supervisor does", () => {
    const plant = clamped();
    plant.ok(plant.answer(pipe, "yes"), luis);
    plant.ok(plant.resolve(pipe), priya, supervisor);
    plant.move(REPAIR, "complete");
    assert.deepEqual(plant.outstanding(), []);
    assert.equal(finding(plant)?.status, "work_done");
    assert.equal(finding(plant)?.open, true);
  });

  it("leaves the fix outstanding after a normal recheck reading", () => {
    const plant = clamped();
    plant.move(REPAIR, "complete");
    const before = plant.fixes();
    assert.ok(finding(plant, [reading(42, 12.4), reading(43, 2.1)]));
    assert.deepEqual(plant.fixes(), before);
    assert.deepEqual(plant.outstanding(), [PIPE]);
    // Even if a recheck's row reached this evidence by mistake.
    plant.records.push({ ...response, kind: "recheck" } as never);
    assert.deepEqual(plant.outstanding(), [PIPE]);
  });
});

describe("8. the same mark or link from a second device (#1726)", () => {
  const locked = ["complete", "closed"] as const;
  /** Everyone who couldn't make it now, with the answer a first try gets. */
  const without = [
    ["the fix's job hidden", { hidden: [PIPE] }, technician, "not_found"],
    ["no access at the site", {}, { roles: [] }, "not_found"],
    ["a role that only reads", {}, { roles: ["Storekeeper"] }, "role_refused"],
    [
      "the work no longer theirs",
      { works_on: false },
      technician,
      "work_order_not_assigned",
    ],
  ] as const;

  for (const status of locked)
    it(`returns the link there is once its repair is ${status}`, () => {
      const plant = clamped();
      const kept = plant.records.find((r) => r.kind === "link");
      plant.move(REPAIR, "complete");
      if (status === "closed") plant.move(REPAIR, "closed");
      for (const [person, viewer] of [
        [dana, technician],
        [luis, technician],
        [priya, supervisor],
      ] as const)
        assert.deepEqual(plant.ask(plant.link(pipe), person, viewer), {
          record: kept,
          write: false,
        });
    });

  it("returns the link there is once its repair is cancelled, and refuses a new one", () => {
    for (const over of [["cancelled"], ["complete", "closed"]] as const) {
      const plant = clamped();
      for (const to of over) {
        plant.move(REPAIR, to);
        plant.move(REPAIR_B, to);
      }
      assert.ok("record" in plant.ask(plant.link(pipe)));
      assert.deepEqual(plant.ask(plant.link(pipe, REPAIR_B)), {
        error: "temporary_fix_repair_unlinkable",
      });
      assert.deepEqual(plant.ask(plant.link(pipe, PIPE)), {
        error: "temporary_fix_repair_unlinkable",
      });
    }
  });

  for (const status of locked)
    for (const [who, over, viewer, error] of without)
      it(`says nothing of the link to someone with ${who}, its repair ${status}`, () => {
        const plant = clamped();
        plant.move(REPAIR, "complete");
        if (status === "closed") plant.move(REPAIR, "closed");
        const again = plant.ask(plant.link(pipe), luis, viewer, over);
        assert.deepEqual(again, { error });
        // Word for word what a link that was never made gets.
        assert.deepEqual(
          plant.ask(plant.link(pipe, REPAIR_B), luis, viewer, over),
          again,
        );
      });

  it("says nothing of a link to a hidden repair", () => {
    const plant = clamped();
    for (const to of locked) {
      plant.move(REPAIR, to);
      const hidden = plant.ask(plant.link(pipe), luis, technician, {
        hidden: [REPAIR],
      });
      assert.deepEqual(hidden, { error: "not_found" });
      assert.deepEqual(hidden, plant.ask(plant.link(pipe, UNKNOWN_ORDER)));
    }
  });

  it("returns the mark there is once its job is closed, cancelled, on a later round or of another type", () => {
    const moves: [string, (plant: Plant) => void][] = [
      ["complete", () => {}],
      ["closed", (p) => p.move(PIPE, "closed")],
      ["reopened", (p) => p.move(PIPE, "in_progress")],
      [
        "cancelled",
        (p) => {
          p.move(PIPE, "in_progress");
          p.move(PIPE, "cancelled");
        },
      ],
      ["retyped", (p) => p.set(PIPE, { work_type: "inspection" })],
    ];
    for (const [now, move] of moves) {
      const plant = new Plant();
      const kept = plant.ok(plant.mark(pipe));
      plant.move(PIPE, "complete");
      move(plant);
      assert.deepEqual(
        plant.ask(plant.mark(pipe), luis),
        { record: kept, write: false },
        now,
      );
      for (const [who, over, viewer, error] of without)
        assert.deepEqual(
          plant.ask(plant.mark(pipe), luis, viewer, over),
          { error },
          `${now}, ${who}`,
        );
    }
  });

  it("still refuses a first mark that comes too late", () => {
    const plant = new Plant();
    plant.move(PIPE, "complete");
    plant.move(PIPE, "in_progress");
    assert.deepEqual(plant.ask(plant.mark(pipe)), {
      error: "work_order_status_changed",
    });
  });

  it("answers a stored receipt by its id, whatever the person may do now", () => {
    const plant = clamped();
    const link = plant.link(guard);
    plant.ok(plant.mark(guard));
    const kept = plant.ok(link);
    plant.move(REPAIR, "complete");
    plant.move(REPAIR, "closed");
    // As the sync route does, which answers from `sync_change` before it asks
    // what the person may do. The online service asks first (`temporaryFixAccess`).
    assert.deepEqual(plant.ask(link, dana, { roles: [] }), {
      record: kept,
      write: false,
    });
    // Another id gets no answer from that receipt.
    assert.deepEqual(plant.ask(plant.link(guard), dana, { roles: [] }), {
      error: "not_found",
    });
  });
});

describe("9. finish times come from Hum's own order (#1726)", () => {
  const at = "2026-12-30T08:00:00.123";
  const event = (
    from_status: WorkOrderStatus,
    to_status: WorkOrderStatus,
    made_at: string | null,
    over: Partial<TemporaryFixEvent> = {},
  ): TemporaryFixEvent => ({
    work_order_id: PIPE,
    from_status,
    to_status,
    made_at,
    created_at: `${at}Z`,
    sync_seq: null,
    queued: null,
    ...over,
  });
  const first = "2026-12-30T07:10:00.000Z";
  const second = "2026-12-30T07:55:00.000Z";
  /** Every order three or four events can arrive in. */
  const orders = <T>(items: readonly T[]): T[][] =>
    items.length < 2
      ? [[...items]]
      : items.flatMap((item, n) =>
          orders(items.filter((_, m) => m !== n)).map((rest) => [
            item,
            ...rest,
          ]),
        );
  const twice = (stamp: (n: number) => Partial<TemporaryFixEvent>) => [
    event("in_progress", "complete", first, stamp(0)),
    event("complete", "in_progress", null, stamp(1)),
    event("in_progress", "complete", second, stamp(2)),
  ];

  for (const [name, stamp] of [
    [
      "in one millisecond",
      (n: number) => ({
        created_at: `${at}${["101", "102", "103"][n]}+00:00`,
        sync_seq: String(9 + n),
      }),
    ],
    [
      "at the very same time",
      (n: number) => ({
        created_at: `${at}456+00:00`,
        sync_seq: String(9 + n),
      }),
    ],
    [
      "with Hum's clock set back between them",
      (n: number) => ({
        created_at: `2026-12-30T0${9 - n}:00:00Z`,
        sync_seq: String(9 + n),
      }),
    ],
  ] as const)
    it(`keeps two completions ${name} apart, in any input order`, () => {
      for (const events of orders(twice(stamp)))
        assert.deepEqual(roundOf(PIPE, events), {
          round: 1,
          finished: [first, second],
        });
    });

  it("puts a phone's own unsent moves after Hum's, in the order it made them", () => {
    const third = "2026-12-30T06:00:00.000Z";
    const events = [
      event("in_progress", "complete", first, { sync_seq: "9" }),
      // Its clock is behind, and is not asked.
      event("complete", "in_progress", third, { queued: 0, created_at: third }),
      event("in_progress", "complete", third, { queued: 1, created_at: third }),
    ];
    for (const turned of orders(events))
      assert.deepEqual(roundOf(PIPE, turned).finished, [first, third]);
  });

  it("says a finish time is unknown, never guesses it, when the order is lost", () => {
    for (const events of [
      twice(() => ({})),
      twice((n) => (n === 2 ? {} : { sync_seq: String(n + 1) })),
      twice(() => ({ sync_seq: "7" })),
    ])
      for (const turned of orders(events)) {
        assert.deepEqual(roundOf(PIPE, turned), {
          round: 1,
          finished: [null, null],
        });
        const plant = new Plant();
        plant.ok(plant.mark(pipe));
        const [fix] = temporaryFixes({
          records: plant.records,
          events: turned,
        });
        assert.equal(fix?.finished, true);
        assert.equal(fix?.finished_at, null);
      }
    // One completion needs no order.
    assert.deepEqual(
      roundOf(PIPE, [event("in_progress", "complete", first)]).finished,
      [first],
    );
  });
});
