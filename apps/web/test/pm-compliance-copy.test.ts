import assert from "node:assert/strict";
import { it } from "node:test";
import type { PmComplianceCycle, PmComplianceSwitchedOff } from "@hum/session";
import { parsePmComplianceCycle, pmComplianceCycleLine } from "@hum/session";
import {
  pmComplianceBreakdownText,
  pmComplianceCycleMeta,
  pmComplianceDatesText,
  pmComplianceEyebrow,
  pmComplianceGroupLine,
  pmComplianceGroupText,
  pmComplianceJudgement,
  pmComplianceLeftOutNote,
  pmComplianceNumberName,
  pmComplianceOffMeta,
  pmComplianceOffPeriodText,
  pmComplianceOutcomeNote,
  pmComplianceRangeText,
  pmComplianceStatusText,
} from "../src/pm-compliance-copy.ts";

const tz = "UTC";
const packaging = { id: "crew-pack", name: "Packaging crew" };
const sealer = { id: "asset-cs3", name: "Case Sealer CS-3", code: "CS-3" };

function cycle(over: Partial<PmComplianceCycle> = {}): PmComplianceCycle {
  return {
    pm: {
      id: "pm-1",
      number: "PM-0042",
      name: "Lubricate case sealer drive",
      kind: "asset",
      mode: "fixed",
    },
    asset: sealer,
    crew: packaging,
    cycle: 3,
    due_on: "2026-11-20",
    due_reading: null,
    on: "2026-11-20",
    outcome: "on_time",
    still_open: false,
    work_order: null,
    done_on: null,
    window_closed_on: null,
    days_after_window: null,
    reason: null,
    by: null,
    at: null,
    ...over,
  };
}

const status = (c: PmComplianceCycle) =>
  pmComplianceStatusText(pmComplianceCycleLine(c).status, tz);

it("names the range as the button and the eyebrow say it", () => {
  assert.equal(
    pmComplianceRangeText({ kind: "days", days: 30 }),
    "Last 30 days",
  );
  assert.equal(
    pmComplianceEyebrow({ kind: "days", days: 7 }),
    "PM compliance · whole site · last 7 days",
  );
  assert.equal(
    pmComplianceDatesText("2026-11-13", "2026-12-12"),
    "13 Nov to 12 Dec 2026",
  );
  assert.equal(
    pmComplianceDatesText("2025-12-20", "2026-01-10"),
    "20 Dec 2025 to 10 Jan 2026",
  );
  assert.equal(
    pmComplianceRangeText({
      kind: "dates",
      from: "2026-11-01",
      to: "2026-11-30",
    }),
    "1 Nov to 30 Nov 2026",
  );
});

it("names a crew-less group No crew and the site Whole site", () => {
  assert.equal(pmComplianceGroupText({ kind: "site" }), "Whole site");
  assert.equal(pmComplianceGroupText({ kind: "crew", crew: null }), "No crew");
  assert.equal(
    pmComplianceGroupText({ kind: "crew", crew: packaging }),
    "Packaging crew",
  );
  assert.equal(
    pmComplianceGroupText({ kind: "asset", asset: sealer }),
    "Case Sealer CS-3",
  );
});

it("names a linked number in full, with its group", () => {
  assert.equal(
    pmComplianceNumberName("late", 4, { kind: "crew", crew: packaging }),
    "4 late cycles, Packaging crew",
  );
  assert.equal(
    pmComplianceNumberName("due", 1, { kind: "site" }),
    "1 due cycle, whole site",
  );
  assert.equal(
    pmComplianceNumberName("overdue", 2, { kind: "crew", crew: null }),
    "2 overdue cycles, No crew",
  );
});

it("names a location or PM with its code, and No location when there is none", () => {
  const location = { id: "loc-1", name: "Filler bay", code: "LOC-0002" };
  assert.equal(
    pmComplianceGroupText({ kind: "location", location: null }),
    "No location",
  );
  assert.equal(
    pmComplianceNumberName("late", 1, { kind: "location", location }),
    "1 late cycle, Filler bay · LOC-0002",
  );
  assert.equal(
    pmComplianceNumberName("skipped", 2, { kind: "plan", plan: cycle().pm }),
    "2 skipped cycles, Lubricate case sealer drive · PM-0042",
  );
});

it("says targets apply to the whole site under every breakdown", () => {
  for (const kind of ["asset", "location", "plan"] as const)
    for (const [shown, total] of [
      [8, 31],
      [1, 1],
      [4, 4],
    ] as const)
      assert.match(
        pmComplianceBreakdownText(kind, shown, total).foot,
        /rows show no target or state\. Targets apply to the whole site\.$/,
      );
});

it("says No target set with or without cycles; a target with nothing due has no state", () => {
  assert.deepEqual(pmComplianceJudgement(null, "no_target_set"), {
    target: null,
    state: "No target set",
  });
  assert.deepEqual(pmComplianceJudgement(90, "no_data"), {
    target: "target at least 90%",
    state: null,
  });
  assert.deepEqual(pmComplianceJudgement(95, "below_target"), {
    target: "target at least 95%",
    state: "Below target",
  });
});

it("gives a phone group row its line, and says when nothing fell due", () => {
  const counts = { on_time: 23 };
  assert.equal(
    pmComplianceGroupLine({ due: 28, left_out: 6, counts }),
    "23 of 28 on time · 6 left out",
  );
  assert.equal(
    pmComplianceGroupLine({ due: 0, left_out: 1, counts: { on_time: 0 } }),
    "No PM cycles fell due",
  );
});

it("counts left-out cycles against the due ones only when some fell due", () => {
  assert.equal(pmComplianceLeftOutNote(8, 120), "8 cycles, not in the 120");
  assert.equal(pmComplianceLeftOutNote(1, 0), "1 cycle");
});

it("says where switched-off PMs are listed only when a plate lists them", () => {
  assert.equal(
    pmComplianceOutcomeNote("switched_off", "right"),
    "The PM was switched off; listed on the right",
  );
  assert.equal(
    pmComplianceOutcomeNote("switched_off", "below"),
    "The PM was switched off; listed below",
  );
  assert.equal(
    pmComplianceOutcomeNote("switched_off"),
    "The PM was switched off",
  );
});

it("gives a cycle's asset, crew and due day; a reading has no invented unit", () => {
  assert.equal(
    pmComplianceCycleMeta(cycle()),
    "Case Sealer CS-3 · Packaging crew · due 20 Nov 2026",
  );
  assert.equal(
    pmComplianceCycleMeta(
      cycle({ crew: null, due_on: null, due_reading: 1500 }),
    ),
    "Case Sealer CS-3 · No crew · due at reading 1500",
  );
  assert.equal(
    pmComplianceCycleMeta(cycle({ due_on: null })),
    "Case Sealer CS-3 · Packaging crew",
  );
});

it("shows a late cycle with a done day as done, even while still open", () => {
  const late = cycle({
    outcome: "late",
    done_on: "2026-11-24",
    still_open: true,
    window_closed_on: "2026-11-22",
    days_after_window: 2,
  });
  assert.match(status(late), /^Late · done 24 Nov/);
  assert.match(status(late), /2 days after the window closed$/);
  assert.match(
    status(cycle({ outcome: "late", done_on: "2026-11-24" })),
    /^Late · done 24 Nov(?: 2026)?$/,
  );
});

it("shows a late open cycle as still open, and says a floating PM floats", () => {
  const fixed = cycle({
    outcome: "late",
    still_open: true,
    window_closed_on: "2026-11-22",
  });
  assert.match(status(fixed), /^Late · still open, window closed 22 Nov/);
  const floating = cycle({
    outcome: "late",
    still_open: true,
    pm: { ...cycle().pm, mode: "floating" },
  });
  assert.equal(status(floating), "Late · still open");
  const line = pmComplianceCycleLine(floating).status;
  assert.equal(line.kind === "late_open" && line.floats, true);
});

it("names who skipped a cycle and when, and leaves out who is unknown", () => {
  const skipped = cycle({
    outcome: "skipped",
    reason: "Line down for changeover",
    by: { name: "Sam Kim", role: "Supervisor" },
    at: "2026-11-30T14:10:00Z",
  });
  assert.equal(
    status(skipped),
    "Skipped · Sam Kim, Supervisor · 30 Nov 2026, 14:10",
  );
  assert.equal(
    status(cycle({ outcome: "paused", at: "2026-11-30T14:10:00Z" })),
    "Paused · 30 Nov 2026, 14:10",
  );
});

it("shows import attribution only with a known import source", () => {
  const off = cycle({
    outcome: "switched_off",
    at: "2026-11-30T14:10:00Z",
    by: { name: "Sample Planner", role: "Planner" },
    reason: "import",
  });
  const imported = pmComplianceCycleLine(
    parsePmComplianceCycle({ ...off, imported: true }),
  ).status;
  assert.equal(
    pmComplianceStatusText(imported, tz),
    "Switched off by an import · 30 Nov 2026, 14:10",
  );
  assert.ok(imported.kind === "act");
  assert.equal(imported.by, null);
  assert.equal(imported.reason, null);
  for (const source of [false, null, undefined]) {
    const human = pmComplianceCycleLine(
      parsePmComplianceCycle({ ...off, imported: source }),
    ).status;
    assert.equal(
      pmComplianceStatusText(human, tz),
      "Switched off · Sample Planner, Planner · 30 Nov 2026, 14:10",
    );
    assert.ok(human.kind === "act");
    assert.equal(human.reason, "import");
  }
});

const off = (
  over: Partial<PmComplianceSwitchedOff> = {},
): PmComplianceSwitchedOff => ({
  pm: { ...cycle().pm, id: "pm-off", number: "PM-0077" },
  asset: sealer,
  cycles: 2,
  periods: [],
  ...over,
});

it("names no asset for a switched-off route", () => {
  assert.equal(pmComplianceOffMeta(off()), "Case Sealer CS-3 · 2 cycles");
  assert.equal(
    pmComplianceOffMeta(
      off({ asset: null, cycles: 1, pm: { ...off().pm, kind: "route" } }),
    ),
    "1 cycle",
  );
});

it("says an import switched a PM off, and names nobody when no one is known", () => {
  const period = {
    from: "2026-11-01",
    to: null,
    at: "2026-11-01T08:00:00Z",
    by: null,
    reason: null,
    imported: true,
    cycles: [],
  };
  assert.equal(
    pmComplianceOffPeriodText(period, tz),
    "Switched off by an import · 1 Nov 2026, 08:00",
  );
  assert.equal(
    pmComplianceOffPeriodText({ ...period, imported: false }, tz),
    "1 Nov 2026, 08:00",
  );
  assert.equal(
    pmComplianceOffPeriodText(
      {
        ...period,
        imported: false,
        by: { name: "Ana Ruiz", role: null },
      },
      tz,
    ),
    "Ana Ruiz · 1 Nov 2026, 08:00",
  );
});
