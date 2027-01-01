import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  conflictsFor,
  conflictWord,
  type WeekConflicts,
  weekConflictsAnswered,
  weekConflictsAnswerOf,
  weekConflictsCutOff,
  weekConflictsSaid,
  weekConflictsShown,
  weekConflictsSlow,
  weekConflictsStart,
} from "../src/week-conflicts-view.ts";

const ZONE = "America/Chicago";
const job = (id: string, code: string, title: string) => ({
  id,
  code,
  title,
  status: "scheduled" as const,
  scheduled_day: "2026-12-08",
});
const claim = (work_order_id: string, reserved: number, shortage: number) => ({
  reservation_id: `r-${work_order_id}`,
  work_order_id,
  part_id: "seal",
  part_bin_id: "bin",
  requested: 1,
  picked: 0,
  reserved,
  shortage,
});
const answer: WeekConflicts = {
  time: [
    {
      kind: "uncertain",
      person_id: "dana",
      work_order_ids: ["pump", "belt"],
      unknown: [{ work_order_id: "belt", start: true, estimate: false }],
    },
    {
      kind: "overlap",
      person_id: "dana",
      work_order_ids: ["pump", "standby"],
      from: "2026-12-08T15:00:00.000Z",
      to: "2026-12-08T16:30:00.000Z",
    },
  ],
  parts: [
    {
      part_id: "seal",
      code: "MS-40",
      name: "Mechanical seal",
      stock_unit: "each",
      short: 1,
      available: 0,
      claims: [claim("standby", 1, 0), claim("pump", 0, 1)],
    },
  ],
  work_orders: [
    job("pump", "WO-1", "Repair pump"),
    job("standby", "WO-2", "Service standby pump"),
    job("belt", "WO-3", "Track the belt"),
  ],
  people: [{ id: "dana", name: "Dana Reyes" }],
};
const words = (...ids: string[]) =>
  conflictsFor(answer, ids, ZONE).map((c) => [
    conflictWord(c.kind),
    c.reason,
    c.own,
    c.jobs.map((j) => [j.label, j.detail].filter(Boolean).join(" | ")),
  ]);

const stateOf = (...of: Parameters<typeof weekConflictsShown>) => {
  const { answer: known, note } = weekConflictsShown(...of);
  return { answer: known, note };
};

describe("a job's conflicts in the week (#1704)", () => {
  it("lists every one, surest first, with why and the other jobs", () => {
    assert.deepEqual(words("pump"), [
      [
        "Overlap",
        "Dana Reyes is planned on both from Tue 8 Dec, 09:00 to 10:30.",
        null,
        ["WO-2 · Service standby pump"],
      ],
      [
        "Part contested",
        "Mechanical seal · MS-40. Jobs are 1 each short, and 0 is free.",
        "This work order: 0 reserved · 1 short",
        ["WO-2 · Service standby pump | 1 reserved · 0 short"],
      ],
      [
        "Possible overlap",
        "Dana Reyes may be needed on these at the same time. WO-3 has no start time.",
        null,
        ["WO-3 · Track the belt"],
      ],
    ]);
    assert.deepEqual(
      words("belt").map(([word]) => word),
      ["Possible overlap"],
    );
    assert.deepEqual(words("fan"), []);
    assert.deepEqual(conflictsFor(null, ["pump"], ZONE), []);
  });

  it("says a certain overlap apart from a possible one, and what isn't known", () => {
    const time = (conflict: WeekConflicts["time"][number]) =>
      conflictsFor(
        { ...answer, time: [conflict], parts: [] },
        ["pump"],
        ZONE,
      )[0]?.reason;
    const overlap = answer.time[1];
    const unsure = answer.time[0];
    assert.ok(overlap?.kind === "overlap" && unsure?.kind === "uncertain");
    assert.equal(
      time({ ...overlap, to: null }),
      "Dana Reyes is planned on both from Tue 8 Dec, 09:00. Without an estimate, the end isn’t known.",
    );
    // Past midnight at the site, the end says its day.
    assert.match(
      time({ ...overlap, to: "2026-12-09T07:00:00.000Z" }) ?? "",
      /from Tue 8 Dec, 09:00 to Wed 9 Dec, 01:00\.$/,
    );
    assert.match(
      time({
        ...unsure,
        unknown: [
          { work_order_id: "pump", start: false, estimate: true },
          { work_order_id: "belt", start: true, estimate: true },
        ],
      }) ?? "",
      /WO-1 has no estimate\. WO-3 has no start time or estimate\.$/,
    );
    assert.match(
      time({ ...unsure, unknown: [] }) ?? "",
      /run past its shift\.$/,
    );
  });

  it("links a PM group to its own members too, and lists a conflict once", () => {
    const group = conflictsFor(answer, ["pump", "standby"], ZONE);
    assert.deepEqual(
      group.map((c) => [c.kind, c.own, c.jobs.map((j) => j.id)]),
      [
        ["overlap", null, ["pump", "standby"]],
        ["contested", null, ["pump", "standby"]],
        ["uncertain", null, ["pump", "belt"]],
      ],
    );
  });

  it("reads the server's answer and refuses one it can't explain", () => {
    assert.deepEqual(weekConflictsAnswerOf(structuredClone(answer)), answer);
    const by = { agent_name: "Line Watch", kind: "agent" };
    const agent = structuredClone(answer) as WeekConflicts;
    Object.assign(agent.work_orders[1] ?? {}, { title_by: by });
    const read = weekConflictsAnswerOf(agent);
    assert.match(
      conflictsFor(read, ["pump"], ZONE)[0]?.jobs[0]?.label ?? "",
      /Service standby pump.*Line Watch/,
    );
    for (const broken of [
      null,
      {},
      { ...answer, people: [] },
      { ...answer, work_orders: answer.work_orders.slice(1) },
      { ...answer, time: [{ ...answer.time[1], from: "soon" }] },
      { ...answer, time: [{ ...answer.time[1], kind: "other" }] },
      { ...answer, parts: [{ ...answer.parts[0], short: "1" }] },
    ])
      assert.equal(weekConflictsAnswerOf(broken), null);
  });

  it("never lets a week it couldn't check read as one with no conflicts", () => {
    const start = weekConflictsStart("a");
    const good = weekConflictsAnswered(start, "a", "a", answer);
    assert.deepEqual(stateOf(good, "a", true), {
      answer,
      note: null,
    });
    const again = weekConflictsAnswered(good, "a", "a", null);
    assert.deepEqual(stateOf(again, "a", true), {
      answer,
      note: "failed",
    });
    // Another week: nothing carries over, and a late answer is dropped.
    assert.deepEqual(stateOf(again, "b", true), {
      answer: null,
      note: null,
    });
    assert.equal(weekConflictsAnswered(good, "b", "a", null), good);
    assert.deepEqual(
      stateOf(weekConflictsAnswered(good, "b", "b", null), "b", true),
      { answer: null, note: "failed" },
    );
    assert.equal(stateOf(start, "a", false).note, "offline");
    assert.equal(stateOf(good, "a", false).note, null);

    // A failed check stays said offline, above all over an empty answer.
    const clear = { ...answer, time: [], parts: [] };
    for (const last of [answer, clear]) {
      const held = weekConflictsAnswered(start, "a", "a", last);
      const failed = weekConflictsAnswered(held, "a", "a", null);
      assert.deepEqual(stateOf(failed, "a", false), {
        answer: last,
        note: "offline",
      });
      assert.equal(stateOf(failed, "a", true).note, "failed");
      const back = weekConflictsAnswered(failed, "a", "a", clear);
      assert.equal(stateOf(back, "a", true).note, null);
      assert.equal(stateOf(back, "a", false).note, null);
    }
  });

  it("says a slow check of the shown week, then what it found", () => {
    const start = weekConflictsStart("a");
    const at = (held: typeof start, week = "a", online = true) => {
      const shown = weekConflictsShown(held, week, online);
      const { pending, checking, late } = shown;
      return { pending, checking, late, said: weekConflictsSaid(shown) };
    };
    const quiet = { pending: false, checking: false, late: false, said: "" };
    assert.deepEqual(at(start), { ...quiet, pending: true });
    assert.deepEqual(at(weekConflictsAnswered(start, "a", "a", answer)), quiet);

    const slow = weekConflictsSlow(start, "a");
    const checking = "Checking this week for conflicts…";
    assert.deepEqual(at(slow), {
      pending: true,
      checking: true,
      late: false,
      said: checking,
    });
    const done = weekConflictsAnswered(slow, "a", "a", answer);
    const count = answer.time.length + answer.parts.length;
    assert.deepEqual(at(done), {
      ...quiet,
      late: true,
      said: `${count} conflicts found`,
    });
    const clear = { ...answer, time: [], parts: [] };
    assert.equal(
      at(weekConflictsAnswered(slow, "a", "a", clear)).said,
      "No conflicts found",
    );
    // A slow refresh keeps the answer shown and is said too.
    const again = weekConflictsSlow(done, "a");
    assert.deepEqual(at(again), {
      pending: false,
      checking: true,
      late: true,
      said: checking,
    });
    // Another week starts over, and a check cut off is not still running.
    assert.deepEqual(at(again, "b"), { ...quiet, pending: true });
    assert.equal(at(weekConflictsCutOff(slow, "a")).checking, false);
    assert.equal(at(slow, "a", false).checking, false);
    // A failure says so itself; the answer after it is late.
    const failed = weekConflictsAnswered(start, "a", "a", null);
    assert.deepEqual(at(failed), quiet);
    assert.equal(
      at(weekConflictsAnswered(failed, "a", "a", answer)).late,
      true,
    );
  });

  it("keeps each conflict's key when a refresh adds, ends or settles others", () => {
    const keys = (of: WeekConflicts, id: string) =>
      conflictsFor(of, [id], "UTC").map((c) => [c.jobs[0]?.id, c.key]);
    const [clash] = answer.time;
    assert.ok(clash);
    const [job] = clash.work_order_ids;
    assert.ok(job);
    const before = keys(answer, job);
    assert.equal(new Set(before.map(([, key]) => key)).size, before.length);
    // Another conflict of the same person comes first in the next answer.
    const other = answer.work_orders.find(
      ({ id }) => !clash.work_order_ids.includes(id),
    );
    assert.ok(other);
    const added = {
      ...answer,
      time: [{ ...clash, work_order_ids: [job, other.id] }, ...answer.time],
    };
    const after = keys(added as WeekConflicts, job);
    for (const pair of before)
      assert.ok(
        after.some((a) => a.join() === pair.join()),
        String(pair),
      );
    assert.equal(new Set(after.map(([, key]) => key)).size, after.length);
  });
});
