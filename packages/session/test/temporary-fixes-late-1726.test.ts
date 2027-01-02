import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptEffect,
  decideTemporaryFix,
  type FixRef,
  parseTemporaryFixFields,
  type TemporaryFixCommand,
  type TemporaryFixEvent,
  type TemporaryFixRecord,
  temporaryFixes,
  temporaryFixJudgedBy,
  temporaryFixShownOn,
  temporaryFixWaitsOn,
  type WorkOrderStatus,
  wasNowOf,
} from "../src/index.ts";

// Late evidence about temporary fixes (#1726), without a database. Sample:
// Dana clamps a leaking pipe; Luis's repair is to replace it.

const id = (n: number) =>
  `0000000a-000b-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = id(1);
const PIPE = id(10);
const REPAIR = id(20);
const AT = "2026-12-30T08:00:00.000Z";
const pipe: FixRef = { work_order_id: PIPE, round: 0 };
const repaired: FixRef = { work_order_id: REPAIR, round: 0 };

const mark = (fix: FixRef, n = 101): TemporaryFixCommand => ({
  kind: "mark",
  id: id(n),
  fix,
  at: AT,
});
const answer = (
  said: "yes" | "no" | "unsure",
  n = 103,
  repair_round = 0,
): TemporaryFixCommand => ({
  kind: "answer",
  id: id(n),
  fix: pipe,
  repair_id: REPAIR,
  repair_round,
  answer: said,
  replaces: [],
  at: AT,
});
const link: TemporaryFixCommand = {
  kind: "link",
  id: id(102),
  fix: pipe,
  repair_id: REPAIR,
  at: AT,
};
const keep = (command: TemporaryFixCommand): TemporaryFixRecord => ({
  ...command,
  site_id: SITE,
  by: id(30),
  by_name: "Luis",
});
const waits = (...commands: TemporaryFixCommand[]) =>
  commands.map((command) => ({ review_id: `r-${command.id}`, command }));
const events = (...moves: [WorkOrderStatus, WorkOrderStatus][]) =>
  moves.map(
    ([from_status, to_status], n): TemporaryFixEvent => ({
      work_order_id: REPAIR,
      from_status,
      to_status,
      made_at: null,
      created_at: AT,
      sync_seq: String(n + 1),
      queued: null,
    }),
  );
const FINISHED = events(["in_progress", "complete"], ["complete", "closed"]);

describe("what a waiting statement does (#1726)", () => {
  const records = [keep(mark(pipe)), keep(link), keep(answer("yes"))];
  const read = (...waiting: TemporaryFixCommand[]) => {
    const [fix, ...more] = temporaryFixes({
      records,
      events: FINISHED,
      waiting: waits(...waiting),
    });
    assert.ok(fix);
    assert.deepEqual(more, []);
    return fix;
  };

  it("doubts the repair it names in that round, and nothing else", () => {
    assert.deepEqual(read(), { ...read(), outstanding: false, doubts: [] });
    for (const [said, doubted] of [
      [mark(repaired, 201), true],
      [mark({ work_order_id: REPAIR, round: 1 }, 202), false],
      [mark({ work_order_id: id(21), round: 0 }, 203), false],
      [answer("no", 204), true],
      [answer("unsure", 205), true],
      [answer("yes", 206), false],
      [answer("no", 207, 1), false],
    ] as const) {
      const fix = read(said);
      assert.equal(fix.outstanding, doubted, said.id);
      assert.deepEqual(
        fix.doubts,
        doubted ? [{ review_id: `r-${said.id}`, repair_id: REPAIR }] : [],
      );
    }
  });

  it("keeps the doubt until the last of several is dismissed, or for good once one is accepted", () => {
    const against = [
      mark(repaired, 201),
      answer("no", 204),
      answer("unsure", 205),
    ];
    for (const first of against)
      for (const second of against.filter((s) => s !== first)) {
        const [last] = against.filter((s) => s !== first && s !== second);
        assert.ok(last);
        const doubted = (waiting: TemporaryFixCommand[]) => {
          const fix = read(...waiting);
          assert.equal(fix.doubts.length, waiting.length);
          assert.equal(fix.history[0]?.answer.answer, "yes");
          return fix.outstanding;
        };
        assert.equal(doubted([first, second, last]), true);
        assert.equal(doubted([second, last]), true);
        assert.equal(doubted([last]), true);
        assert.equal(doubted([]), false);
        // One accepted, whatever becomes of the others.
        for (const waiting of [[second, last], [last], []])
          assert.equal(
            temporaryFixes({
              records: [...records, keep(first)],
              events: FINISHED,
              waiting: waits(...waiting),
            })[0]?.outstanding,
            true,
          );
      }
  });

  it("never lists a job only a waiting mark calls temporary, nor counts a waiting Yes", () => {
    assert.deepEqual(
      temporaryFixes({
        records: [],
        events: [],
        waiting: waits(mark(pipe), link, answer("yes")),
      }),
      [],
    );
    const [fix] = temporaryFixes({
      records: records.slice(0, 2),
      events: FINISHED,
      waiting: waits(answer("yes")),
    });
    assert.deepEqual([fix?.outstanding, fix?.doubts], [true, []]);
  });

  it("holds back what rests on it", () => {
    const on = (
      command: TemporaryFixCommand,
      kept: TemporaryFixCommand[],
      waiting: TemporaryFixCommand[],
    ) =>
      temporaryFixWaitsOn(command, {
        records: kept.map(keep),
        waiting: waits(...waiting),
      }).map((w) => w.command.kind);
    assert.deepEqual(on(link, [], [mark(pipe)]), ["mark"]);
    assert.deepEqual(on(link, [mark(pipe)], [mark(pipe)]), []);
    assert.deepEqual(on(answer("yes"), [mark(pipe)], [link]), ["link"]);
    assert.deepEqual(on(answer("yes"), [], [link, mark(pipe)]), [
      "mark",
      "link",
    ]);
    assert.deepEqual(on(answer("yes"), [mark(pipe)], []), []);
    assert.deepEqual(on(mark(pipe), [], [mark(pipe)]), []);
  });
});

describe("the history of a fix's answers (#1726)", () => {
  const yes = keep(answer("yes"));
  const read = (
    records: TemporaryFixRecord[],
    waiting: TemporaryFixCommand[] = [],
    moves = FINISHED,
  ) =>
    temporaryFixes({
      records: [keep(mark(pipe)), keep(link), ...records],
      events: moves,
      waiting: waiting.map((command) => ({
        review_id: `r-${command.id}`,
        command,
        said_by: { id: id(31), name: "Dana" },
      })),
    })[0]?.history;
  const report = (said: TemporaryFixCommand, waiting: boolean) => ({
    id: said.id,
    said: said.kind === "answer" ? said.answer : said.kind,
    at: AT,
    by: waiting ? id(31) : id(30),
    by_name: waiting ? "Dana" : "Luis",
    awaiting_review: waiting,
    review_id: waiting ? `r-${said.id}` : null,
  });

  it("keeps a Yes with every report against it, waiting or recorded", () => {
    assert.deepEqual(read([yes]), [{ answer: yes, counts: true, against: [] }]);
    for (const said of [
      mark(repaired, 201),
      answer("no", 204),
      answer("unsure", 205),
    ]) {
      assert.deepEqual(read([yes], [said]), [
        { answer: yes, counts: false, against: [report(said, true)] },
      ]);
      assert.deepEqual(read([yes, keep(said)])?.[0], {
        answer: yes,
        counts: false,
        against: [report(said, false)],
      });
    }
  });

  it("names nothing said of another round, fix or repair, nor an answer replaced since", () => {
    for (const said of [
      mark({ work_order_id: REPAIR, round: 1 }, 202),
      mark({ work_order_id: id(21), round: 0 }, 203),
      answer("no", 207, 1),
    ])
      assert.deepEqual(read([yes], [said])?.[0]?.against, []);
    const no = answer("no", 90);
    const now = keep({ ...answer("yes"), replaces: [no.id] } as typeof no);
    assert.deepEqual(read([keep(no), now]), [
      { answer: keep(no), counts: false, against: [] },
      { answer: now, counts: true, against: [] },
    ]);
  });

  it("keeps the Yes of a round that was reopened, and a report about it", () => {
    const said = mark(repaired, 201);
    const back = [
      ...FINISHED,
      ...events(["closed", "in_progress"]).map((e) => ({
        ...e,
        sync_seq: "9",
      })),
    ];
    assert.deepEqual(read([yes], [said], back), [
      { answer: yes, counts: false, against: [report(said, true)] },
    ]);
  });
});

describe("an accepted late statement (#1726)", () => {
  const decide = (
    command: TemporaryFixCommand,
    status: WorkOrderStatus,
    moves: TemporaryFixEvent[],
    late?: boolean,
  ) => {
    const decision = decideTemporaryFix(command, {
      person: { id: id(30), name: "Luis" },
      site_id: SITE,
      now: AT,
      orders: [PIPE, REPAIR].map((order) => ({
        id: order,
        site_id: SITE,
        status: order === REPAIR ? status : "in_progress",
        work_type: "breakdown",
        may: () => true,
        works_on: true,
      })),
      records: [keep(mark(pipe)), keep(link)],
      events: moves,
      receipt: null,
      late,
    });
    return "error" in decision ? decision.error : "kept";
  };
  const reopened = [
    ...FINISHED,
    ...events(["closed", "in_progress"]).map((e) => ({ ...e, sync_seq: "9" })),
  ];

  it("passes the lock and a later round, and no other check", () => {
    for (const command of [mark(repaired), answer("yes")]) {
      assert.equal(decide(command, "closed", FINISHED), "work_order_locked");
      assert.equal(decide(command, "closed", FINISHED, true), "kept");
      assert.equal(
        decide(command, "in_progress", reopened),
        "work_order_status_changed",
      );
      assert.equal(decide(command, "in_progress", reopened, true), "kept");
      assert.equal(
        decide(command, "scheduled", [], true),
        "work_order_status_changed",
      );
    }
    // A round that hasn't come, and a fix nobody marked.
    assert.equal(
      decide(answer("yes", 103, 1), "closed", FINISHED, true),
      "work_order_status_changed",
    );
    assert.equal(
      decide(
        { ...link, id: id(300), fix: { ...pipe, round: 1 } },
        "closed",
        FINISHED,
        true,
      ),
      "temporary_fix_missing",
    );
  });

  it("is saved and never reopens, whatever made it late", () => {
    for (const late_reason of [
      "retired",
      "access_ended",
      "closed",
      "cancelled",
      "completed",
    ] as const)
      for (const state of ["closed", "cancelled", "complete", "in_progress"])
        for (const retired of [true, false])
          assert.equal(
            acceptEffect(
              { table_name: "temporary_fix_record", late_reason },
              state,
              retired,
            ),
            "attach",
          );
  });
});

describe("what a phone sends (#1726)", () => {
  it("reads back as the command it was, in every kind", () => {
    const resolve: TemporaryFixCommand = {
      kind: "resolve",
      id: id(104),
      fix: pipe,
      reason: "Pipe replaced in the shutdown",
      at: AT,
    };
    for (const command of [mark(pipe), link, answer("unsure"), resolve]) {
      const { id: record, at, fix, ...said } = command;
      const fields = { ...fix, ...said, decided_at: at };
      assert.deepEqual(parseTemporaryFixFields(record, fields, "x"), command);
      // Without its own time it has the change's.
      const { decided_at: _, ...rest } = fields;
      assert.deepEqual(parseTemporaryFixFields(record, rest, AT), command);
      assert.equal(parseTemporaryFixFields(record, rest, "x"), null);
      assert.equal(
        parseTemporaryFixFields(record, { ...fields, by: id(31) }, AT),
        null,
      );
    }
  });

  it("is judged by the work order whose work it speaks of", () => {
    assert.deepEqual(
      [mark(pipe), link, answer("no")].map(temporaryFixJudgedBy),
      [PIPE, REPAIR, REPAIR],
    );
  });

  it("reads to its reviewer as what was said", () => {
    const shown = (fields: Record<string, string>) =>
      wasNowOf(
        {
          table_name: "temporary_fix_record",
          fields,
        } as unknown as Parameters<typeof wasNowOf>[0],
        { fix: "WO-101" },
      ).map((r) => r.now);
    assert.deepEqual(shown({ kind: "mark" }), [
      "This fix was temporary",
      "WO-101",
    ]);
    assert.deepEqual(shown({ kind: "answer", answer: "no" }), [
      "This work didn’t resolve it",
      "WO-101",
    ]);
    assert.deepEqual(shown({ kind: "resolve", reason: "New pipe" }), [
      "Resolved elsewhere",
      "WO-101",
      "New pipe",
    ]);
  });
});

describe("a late entry about a temporary fix, in the review queue (#1726)", () => {
  const fields = (over: object = {}) => ({
    work_order_id: PIPE,
    round: 0,
    kind: "answer",
    repair_id: REPAIR,
    repair_round: 0,
    answer: "yes",
    replaces: [],
    ...over,
  });
  const rows = (
    over: object,
    code?: string | null,
    answering?: string | null,
  ) =>
    wasNowOf(
      {
        table_name: "temporary_fix_record",
        op: "create",
        fields: fields(over),
        late_was: null,
      },
      { fix: code, answering },
    ).map(({ field, now }) => [field, now]);

  it("names the job the fix was made on, and the round once it was reopened", () => {
    const yes = ["Temporary fix", "This work resolved it"];
    assert.deepEqual(rows({}, "WO-101"), [yes, ["Repair job", "WO-101"]]);
    assert.deepEqual(rows({}, "WO-102"), [yes, ["Repair job", "WO-102"]]);
    assert.deepEqual(rows({ round: 1 }, "WO-101"), [
      yes,
      ["Repair job", "WO-101, after it was reopened"],
    ]);
    assert.deepEqual(rows({ round: 2, repair_round: 1 }, "WO-101", "WO-102"), [
      yes,
      ["Repair job", "WO-101, after it was reopened 2 times"],
      ["Times reopened", "WO-102 · 1"],
    ]);
  });

  it("counts how often the work itself was reopened, and only once it was", () => {
    const counted = (
      over: object,
      answering: string | null | undefined = "WO-102",
    ) => {
      const [, job, ...more] = rows(over, "WO-101", answering);
      assert.deepEqual(job, ["Repair job", "WO-101"]);
      return more;
    };
    const times = (now: string) => [["Times reopened", now]];
    // Another job answers: its code says whose count it is.
    assert.deepEqual(counted({ repair_round: 0 }), []);
    assert.deepEqual(counted({ repair_round: 1 }), times("WO-102 · 1"));
    assert.deepEqual(counted({ repair_round: 2 }), times("WO-102 · 2"));
    // The ids say which job it is, in either case, never the codes.
    for (const repair_id of [PIPE, PIPE.toUpperCase()])
      for (const code of ["WO-101", "WO-102", null]) {
        const own = { repair_id };
        assert.deepEqual(counted({ ...own, repair_round: 0 }, code), []);
        assert.deepEqual(
          counted({ ...own, repair_round: 1 }, code),
          times("1"),
        );
        assert.deepEqual(
          counted({ ...own, repair_round: 2 }, code),
          times("2"),
        );
      }
    assert.deepEqual(
      counted({ repair_round: 2 }, "WO-101"),
      times("WO-101 · 2"),
    );
  });

  it("never shows another job's count bare, nor its id, when its code isn't known", () => {
    for (const code of [null, undefined, ""]) {
      const shown = rows({ repair_round: 2 }, "WO-101", code);
      assert.deepEqual(shown[2], [
        "Times reopened",
        "A work order that isn’t available here · 2",
      ]);
      assert.ok(!JSON.stringify(shown).includes(REPAIR));
      assert.equal(rows({ repair_round: 0 }, "WO-101", code).length, 2);
    }
  });

  it("says a job the reader can't open isn't available, without its id", () => {
    for (const code of [null, undefined])
      assert.deepEqual(rows({ round: 1 }, code)[1], [
        "Repair job",
        "A work order that isn’t available here",
      ]);
  });

  it("belongs to the job Hum judged it by, and a resolution to the fix's own", () => {
    for (const [kind, id] of [
      ["mark", PIPE],
      ["link", REPAIR],
      ["answer", REPAIR],
      ["resolve", PIPE],
    ] as const)
      assert.equal(temporaryFixShownOn(fields({ kind })), id);
    assert.equal(temporaryFixShownOn({ kind: "answer" }), null);
  });
});
