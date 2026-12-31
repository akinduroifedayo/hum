import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CloseOut,
  closeOutChangesProblem,
  closeOutMay,
  closeOutMissing,
  closeOutOf,
  closeOutRole,
  closeOutView,
  confirmForCandidates,
  confirmProblem,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  defaultCloseOutSetting,
  lateCloseOutOf,
  normaliseCloseOutChanges,
  type PickList,
  parseCloseOutChanges,
  parseCloseOutCommand,
  parseCloseOutSetting,
  parseCloseOutSettingInput,
  partSuggestions,
  pickOptions,
  savedCloseOutSetting,
  seenMatches,
} from "../src/close-out.ts";

// Close-out by hand (#162, WO rules 11 and 23). Sample: WO-1048 Pneumatic
// gripper air leak at manifold, Case Packer CP-04, Dana Reyes (lead).

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000002";
const DANA = "00000000-0000-4000-8000-0000000000da";
const SAM = "00000000-0000-4000-8000-0000000000ae";

const lists = defaultCloseOutSetting.lists.breakdown;
const firstKey = (which: "problem" | "cause" | "remedy") =>
  (lists[which][0] as { key: string }).key;
const firstName = (which: "problem" | "cause" | "remedy") =>
  (lists[which][0] as { name: string }).name;

function closeOut(extra: Partial<CloseOut> = {}): CloseOut {
  return {
    id: WO,
    site_id: SITE,
    problem: null,
    cause: null,
    remedy: null,
    parts_used: null,
    note: null,
    confirmed_at: null,
    confirmed_by: null,
    confirmed_by_name: null,
    confirmed_for: null,
    confirmed_for_name: null,
    confirm_reason: null,
    confirm_note: null,
    version: 1,
    ...extra,
  };
}

const filled = (extra: Partial<CloseOut> = {}) =>
  closeOut({
    problem: { key: firstKey("problem"), text: firstName("problem") },
    cause: { key: "other", text: "Hose rubbed on the guard" },
    remedy: { key: firstKey("remedy"), text: firstName("remedy") },
    parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
    ...extra,
  });

const HOUR = 60 * 60 * 1000;

describe("required close-out per work type (WO rule 11)", () => {
  it("starts Breakdown and Corrective with the five fields, Preventive and Inspection with checklist and time", () => {
    for (const type of ["breakdown", "corrective"] as const)
      assert.deepEqual(DEFAULT_CLOSE_OUT_RULES[type].required, [
        "problem",
        "cause",
        "remedy",
        "time",
        "parts",
      ]);
    for (const type of ["preventive", "inspection"] as const)
      assert.deepEqual(DEFAULT_CLOSE_OUT_RULES[type].required, [
        "checklist",
        "time",
      ]);
    for (const rule of Object.values(DEFAULT_CLOSE_OUT_RULES))
      assert.equal(rule.close_automatically, false);
  });

  it("starts Safety like Corrective and Improvement like Preventive (product lead, #162)", () => {
    assert.deepEqual(
      DEFAULT_CLOSE_OUT_RULES.safety.required,
      DEFAULT_CLOSE_OUT_RULES.corrective.required,
    );
    assert.deepEqual(
      DEFAULT_CLOSE_OUT_RULES.improvement.required,
      DEFAULT_CLOSE_OUT_RULES.preventive.required,
    );
    // The note is there to type on every work type and never required.
    for (const rule of Object.values(DEFAULT_CLOSE_OUT_RULES))
      assert.ok(!(rule.required as string[]).includes("note"));
  });

  it("names every missing field, in the order people see them", () => {
    const rule = DEFAULT_CLOSE_OUT_RULES.breakdown;
    assert.deepEqual(
      closeOutMissing({ closeOut: null, rule, workedMs: 0 }).missing,
      ["problem", "cause", "remedy", "time", "parts"],
    );
    assert.deepEqual(
      closeOutMissing({
        closeOut: filled({ cause: null, parts_used: null }),
        rule,
        workedMs: 4.3 * HOUR,
      }).missing,
      ["cause", "parts"],
    );
  });

  it("counts No parts used as filled, never an empty field", () => {
    const rule = DEFAULT_CLOSE_OUT_RULES.corrective;
    const none = closeOutMissing({
      closeOut: filled({ parts_used: [] }),
      rule,
      workedMs: HOUR,
    });
    assert.deepEqual(none.missing, []);
  });

  it("takes time worked from the time logged, never typed", () => {
    const rule = DEFAULT_CLOSE_OUT_RULES.breakdown;
    assert.deepEqual(
      closeOutMissing({ closeOut: filled(), rule, workedMs: 0 }).missing,
      ["time"],
    );
  });

  it("needs a typed close-out confirmed, and nothing to confirm for checklist and time", () => {
    const breakdown = closeOutMissing({
      closeOut: filled(),
      rule: DEFAULT_CLOSE_OUT_RULES.breakdown,
      workedMs: HOUR,
    });
    assert.equal(breakdown.unconfirmed, true);
    assert.equal(breakdown.ready, false);
    const confirmed = closeOutMissing({
      closeOut: filled({ confirmed_at: "2026-12-03T11:31:00.000Z" }),
      rule: DEFAULT_CLOSE_OUT_RULES.breakdown,
      workedMs: HOUR,
    });
    assert.equal(confirmed.ready, true);
    const preventive = closeOutMissing({
      closeOut: null,
      rule: DEFAULT_CLOSE_OUT_RULES.preventive,
      workedMs: HOUR,
      checklist: {
        attached: true,
        required_left: 0,
        first_missing_step_id: null,
      },
    });
    assert.deepEqual(preventive, {
      missing: [],
      unconfirmed: false,
      ready: true,
      complete: {
        missing: [],
        unconfirmed: false,
        ready: true,
        humDecides: false,
      },
      draftOpen: false,
      draftPending: false,
      checklist: {
        attached: true,
        required_left: 0,
        first_missing_step_id: null,
      },
      checklistGap: null,
    });
  });

  it("follows the site's own choice of fields", () => {
    const rule = { required: ["remedy" as const], close_automatically: true };
    assert.deepEqual(
      closeOutMissing({
        closeOut: closeOut({ remedy: { key: "other", text: "Reset" } }),
        rule,
        workedMs: 0,
      }).missing,
      [],
    );
  });
});

describe("close-out fields typed by hand", () => {
  it("reads only the close-out's own fields", () => {
    assert.deepEqual(
      parseCloseOutChanges({
        cause: { key: "other", text: "Hose rubbed" },
        parts_used: [{ name: "Fitting", quantity: 1.5 }],
        note: null,
      }),
      {
        cause: { key: "other", text: "Hose rubbed" },
        parts_used: [{ name: "Fitting", quantity: 1.5 }],
        note: null,
      },
    );
    for (const bad of [
      {},
      { confirmed_at: "2026-12-03T11:31:00Z" },
      { problem: "Leaking" },
      { problem: { key: "Bad Key", text: "x" } },
      { parts_used: [{ name: "Fitting" }] },
      { parts_used: [{ name: "Fitting", quantity: "2" }] },
      { parts_used: "none" },
      { note: 3 },
    ])
      assert.equal(parseCloseOutChanges(bad), null, JSON.stringify(bad));
  });

  it("takes a list entry's name as given, and Other's own words", () => {
    const changes = normaliseCloseOutChanges(
      {
        problem: { key: firstKey("problem"), text: "" },
        cause: { key: "other", text: "  Hose rubbed on the guard " },
        parts_used: [{ name: " 6 mm push-in fitting ", quantity: 2 }],
        note: "  ",
      },
      lists,
    );
    assert.deepEqual(changes, {
      problem: { key: firstKey("problem"), text: firstName("problem") },
      cause: { key: "other", text: "Hose rubbed on the guard" },
      parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
      note: null,
    });
  });

  it("refuses an entry the site's list doesn't have, Other with no words, and a part with no name or quantity", () => {
    assert.deepEqual(
      closeOutChangesProblem({ problem: { key: "nope", text: "" } }, lists),
      { field: "problem", problem: "entry_unknown" },
    );
    assert.deepEqual(
      closeOutChangesProblem({ cause: { key: "other", text: " " } }, lists),
      { field: "cause", problem: "blank" },
    );
    assert.deepEqual(
      closeOutChangesProblem(
        { parts_used: [{ name: " ", quantity: 1 }] },
        lists,
      ),
      { field: "parts_used", problem: "part_name_blank" },
    );
    assert.deepEqual(
      closeOutChangesProblem(
        { parts_used: [{ name: "Fitting", quantity: 0 }] },
        lists,
      ),
      { field: "parts_used", problem: "quantity" },
    );
    assert.equal(
      closeOutChangesProblem(
        {
          problem: { key: firstKey("problem"), text: "" },
          parts_used: [],
        },
        lists,
      ),
      null,
    );
  });

  it("reads a stored close-out row", () => {
    const row = {
      ...filled(),
      confirmed_at: new Date("2026-12-03T11:31:00Z"),
      confirmed_by: SAM,
      confirmed_by_name: "Sam Kim",
      confirmed_for: DANA,
      confirmed_for_name: "Dana Reyes",
      confirm_reason: "other",
      confirm_note: "Off sick today",
    };
    const read = closeOutOf(row);
    assert.equal(read?.confirmed_at, "2026-12-03T11:31:00.000Z");
    assert.equal(read?.confirm_reason, "other");
    assert.deepEqual(read?.parts_used, [
      { name: "6 mm push-in fitting", quantity: 2 },
    ]);
    assert.equal(closeOutOf({ ...row, id: "nope" }), null);
  });
});

describe("confirming a close-out (WO rule 11, Q8)", () => {
  const seen = {
    problem: { key: firstKey("problem"), text: firstName("problem") },
    cause: { key: "other", text: "Hose rubbed on the guard" },
    remedy: { key: firstKey("remedy"), text: firstName("remedy") },
    parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }],
    note: null,
  };

  it("reads a confirm and a confirm for someone who can't", () => {
    assert.deepEqual(parseCloseOutCommand({ kind: "confirm", seen }), {
      kind: "confirm",
      seen,
    });
    assert.deepEqual(
      parseCloseOutCommand({
        kind: "confirm_for",
        seen,
        for: DANA.toUpperCase(),
        reason: "other",
        note: "Off sick today",
      }),
      {
        kind: "confirm_for",
        seen,
        for: DANA,
        reason: "other",
        note: "Off sick today",
      },
    );
    for (const bad of [
      { kind: "confirm" },
      { kind: "confirm", seen, extra: 1 },
      { kind: "confirm_for", seen, for: DANA, reason: "away", note: null },
      {
        kind: "confirm_for",
        seen,
        for: "dana",
        reason: "has_left",
        note: null,
      },
    ])
      assert.equal(parseCloseOutCommand(bad), null, JSON.stringify(bad));
  });

  it("asks why in words when the reason is Other", () => {
    const command = {
      kind: "confirm_for" as const,
      seen,
      for: DANA,
      reason: "other" as const,
      note: " ",
    };
    assert.equal(confirmProblem(command), "blank");
    assert.equal(confirmProblem({ ...command, note: "Off sick today" }), null);
    assert.equal(
      confirmProblem({ ...command, reason: "has_left", note: null }),
      null,
    );
  });

  it("confirms only the close-out the person saw", () => {
    assert.equal(seenMatches(seen, filled()), true);
    assert.equal(
      seenMatches(seen, filled({ cause: { key: "other", text: "Worn hose" } })),
      false,
    );
    assert.equal(
      seenMatches(
        seen,
        filled({ parts_used: [{ name: "6 mm push-in fitting", quantity: 3 }] }),
      ),
      false,
    );
    // A list entry renamed since is the same entry.
    assert.equal(
      seenMatches(
        seen,
        filled({ problem: { key: firstKey("problem"), text: "Renamed" } }),
      ),
      true,
    );
  });
});

describe("parts typed earlier at the site (Q11)", () => {
  const earlier = [
    { parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }] },
    { parts_used: [{ name: "6mm Push-in Fitting", quantity: 1 }] },
    { parts_used: [{ name: "6 mm push-in fitting", quantity: 4 }] },
    { parts_used: [{ name: "Air hose 6 mm", quantity: 1 }] },
    { parts_used: [] },
    { parts_used: null },
  ];

  it("suggests what was typed before, most used first, starting matches ahead", () => {
    assert.deepEqual(partSuggestions(earlier, "6"), [
      "6 mm push-in fitting",
      "6mm Push-in Fitting",
      "Air hose 6 mm",
    ]);
    assert.deepEqual(partSuggestions(earlier, "hose"), ["Air hose 6 mm"]);
    assert.deepEqual(partSuggestions(earlier, "  "), [
      "6 mm push-in fitting",
      "6mm Push-in Fitting",
      "Air hose 6 mm",
    ]);
    assert.deepEqual(partSuggestions(earlier, "6", 1), [
      "6 mm push-in fitting",
    ]);
  });
});

describe("the starter lists (WO rule 23, product lead #162)", () => {
  const names = (list: readonly { name: string }[]) => list.map((e) => e.name);

  it("shares one set across Breakdown, Corrective and Safety", () => {
    assert.deepEqual(
      DEFAULT_PICK_LISTS.corrective,
      DEFAULT_PICK_LISTS.breakdown,
    );
    assert.deepEqual(DEFAULT_PICK_LISTS.safety, DEFAULT_PICK_LISTS.breakdown);
  });

  it("offers the design board's causes, with Other last", () => {
    assert.deepEqual(
      names(pickOptions(DEFAULT_PICK_LISTS.breakdown.cause, "cause")),
      [
        "Past service life",
        "Wear",
        "Lubrication",
        "Contamination or dirt",
        "Misalignment",
        "Operator error",
        "Design or installation",
        "Cause unknown",
        "Other",
      ],
    );
  });

  it("keeps every list to 8 choices or fewer beside Cause unknown, Other last and never stored", () => {
    for (const [type, three] of Object.entries(DEFAULT_PICK_LISTS))
      for (const [which, list] of Object.entries(three)) {
        const offered = pickOptions(list, which as PickList);
        assert.equal(
          offered.at(-2)?.key === "unknown",
          which === "cause",
          `${type} ${which}`,
        );
        assert.ok(
          offered.filter((o) => o.key !== "unknown").length <= 8,
          `${type} ${which}`,
        );
        assert.equal(offered.at(-1)?.key, "other");
        assert.equal(offered.at(-1)?.hint, "Say it in your own words");
        assert.ok(!list.some((e) => e.key === "other"), `${type} ${which}`);
      }
  });

  it("leaves retired entries off and keeps Other last on a site's own list", () => {
    const offered = pickOptions(
      [
        { key: "wear", name: "Wear", retired_at: null, retired_by: null },
        {
          key: "e-1",
          name: "Old one",
          retired_at: "2026-12-01T00:00:00.000Z",
          retired_by: SAM,
        },
      ],
      "problem",
    );
    assert.deepEqual(names(offered), ["Wear", "Other"]);
  });
});

describe("the site's close-out settings (#151)", () => {
  it("reads defaults for a site that saved none", () => {
    assert.equal(defaultCloseOutSetting.version, 0);
    for (const type of Object.keys(DEFAULT_CLOSE_OUT_RULES))
      for (const which of ["problem", "cause", "remedy"] as const)
        assert.ok(
          defaultCloseOutSetting.lists[
            type as keyof typeof DEFAULT_CLOSE_OUT_RULES
          ][which].length > 0,
          `${type} ${which}`,
        );
    assert.deepEqual(
      parseCloseOutSetting({
        rules: defaultCloseOutSetting.rules,
        lists: defaultCloseOutSetting.lists,
        version: 3,
      })?.version,
      3,
    );
    assert.equal(parseCloseOutSetting({ rules: {}, lists: {} }), null);
  });

  const input = () => ({
    version: 0,
    rules: {
      ...defaultCloseOutSetting.rules,
      safety: { required: ["remedy", "time"], close_automatically: true },
    },
    lists: Object.fromEntries(
      Object.entries(defaultCloseOutSetting.lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([which, entries]) => [
            which,
            entries.map((e) => ({ key: e.key, name: e.name, retired: false })),
          ]),
        ),
      ]),
    ),
  });

  it("reads what an Admin saves", () => {
    const read = parseCloseOutSettingInput(input());
    assert.ok(read);
    assert.deepEqual(read.rules.safety.required, ["remedy", "time"]);
    for (const bad of [
      { ...input(), rules: { ...input().rules, safety: { required: ["x"] } } },
      {
        ...input(),
        rules: {
          ...input().rules,
          safety: { required: ["time", "time"], close_automatically: false },
        },
      },
      { ...input(), version: -1 },
      { rules: input().rules, lists: input().lists },
    ])
      assert.equal(parseCloseOutSettingInput(bad), null);
  });

  it("keeps every entry, stamps who retired one, and keys a new one", () => {
    const sent = input();
    const problem = sent.lists.breakdown?.problem as Array<{
      key: string | null;
      name: string;
      retired: boolean;
    }>;
    (problem[0] as { retired: boolean }).retired = true;
    problem.push({ key: null, name: " Belt slipping ", retired: false });
    const read = parseCloseOutSettingInput(sent);
    assert.ok(read);
    const saved = savedCloseOutSetting(defaultCloseOutSetting, read, {
      by: SAM,
      at: "2026-12-06T09:00:00.000Z",
      newKey: () => "k-new",
    });
    assert.ok(!("error" in saved));
    const after = saved.lists.breakdown.problem;
    assert.equal(after[0]?.retired_by, SAM);
    assert.deepEqual(after.at(-1), {
      key: "k-new",
      name: "Belt slipping",
      retired_at: null,
      retired_by: null,
    });
    assert.equal(saved.rules.safety.close_automatically, true);

    const dropped = input();
    (dropped.lists.breakdown as { problem: unknown[] }).problem.shift();
    const readDropped = parseCloseOutSettingInput(dropped);
    assert.ok(readDropped);
    assert.deepEqual(
      savedCloseOutSetting(defaultCloseOutSetting, readDropped, {
        by: SAM,
        at: "2026-12-06T09:00:00.000Z",
        newKey: () => "k-new",
      }),
      { error: "closeout_entry_kept" },
    );

    const twice = input();
    (twice.lists.breakdown as { cause: unknown[] }).cause.push({
      key: null,
      name: "OTHER",
      retired: false,
    });
    const readTwice = parseCloseOutSettingInput(twice);
    assert.ok(readTwice);
    assert.deepEqual(
      savedCloseOutSetting(defaultCloseOutSetting, readTwice, {
        by: SAM,
        at: "2026-12-06T09:00:00.000Z",
        newKey: () => "k-new",
      }),
      { error: "closeout_entry_name_taken" },
    );
  });
});

describe("a late close-out edit or confirm (WO rule 18)", () => {
  it("reads a review row shown on the work order until decided", () => {
    const row = {
      review_id: SITE,
      person_id: DANA,
      kind: "confirm",
      late_reason: "closed",
      late_at: "2026-12-06T10:00:00.000Z",
      status: "resolved",
      resolution: "noted",
    };
    assert.deepEqual(lateCloseOutOf(row), row);
    assert.equal(lateCloseOutOf({ ...row, kind: "approve" }), null);
  });
});

describe("the close-out a screen shows (#162 boards)", () => {
  const MARCO = "00000000-0000-4000-8000-0000000000ac";
  const PRIYA = "00000000-0000-4000-8000-0000000000b1";
  const people = [
    { id: DANA, name: "Dana Reyes" },
    { id: MARCO, name: "Marco Vélez" },
    { id: SAM, name: "Sam Kim" },
    { id: PRIYA, name: "Priya Nair" },
  ];
  const assigned = { lead_id: MARCO, assignee_ids: [], crew_id: null };
  const view = (extra: Partial<Parameters<typeof closeOutView>[0]> = {}) =>
    closeOutView({
      status: "in_progress",
      workType: "corrective",
      plan: assigned,
      crews: [],
      viewer: { id: MARCO, roles: ["Technician"] },
      people,
      timePersonIds: [MARCO],
      setting: defaultCloseOutSetting,
      closeOut: null,
      workedMs: HOUR,
      ...extra,
    });

  it("shows failure work's fields and time, and names the first gap", () => {
    const v = view({
      closeOut: closeOut({
        problem: { key: firstKey("problem"), text: firstName("problem") },
      }),
    });
    assert.deepEqual(v.mode, { kind: "edit" });
    assert.deepEqual(
      v.rows.map((r) => [r.field, r.required, r.missing]),
      [
        ["problem", true, false],
        ["cause", true, true],
        ["remedy", true, true],
        ["parts", true, true],
        ["time", true, false],
      ],
    );
    assert.deepEqual(v.summary, { missing: 3, first: "cause" });
    assert.equal(v.state.ready, false);
  });

  it("counts No parts used as an answer and waits only for the confirm", () => {
    const v = view({ closeOut: filled({ parts_used: [] }) });
    assert.deepEqual(v.summary, { missing: 0, first: null });
    assert.equal(v.state.unconfirmed, true);
    const confirmed = view({
      closeOut: filled({ confirmed_at: "2026-12-06T10:00:00.000Z" }),
    });
    assert.equal(confirmed.state.ready, true);
  });

  it("shows routine work's checklist, time and an optional note, with no failure fields", () => {
    const v = view({ workType: "preventive" });
    assert.deepEqual(
      v.rows.map((r) => [r.field, r.required]),
      [
        ["checklist", true],
        ["time", true],
        ["note", false],
      ],
    );
    assert.equal(v.state.ready, true);
    assert.equal(v.closeAutomatically, false);
  });

  it("says when a work type closes by itself and when no time is logged", () => {
    const setting = {
      rules: {
        ...defaultCloseOutSetting.rules,
        inspection: { required: ["time" as const], close_automatically: true },
      },
    };
    const v = view({ workType: "inspection", setting, workedMs: 0 });
    assert.equal(v.closeAutomatically, true);
    assert.deepEqual(v.summary, { missing: 1, first: "time" });
  });

  it("lets anyone on unassigned work, and a Supervisor on anyone's, type it", () => {
    const open = { lead_id: null, assignee_ids: [], crew_id: null };
    assert.equal(
      view({ plan: open, viewer: { id: DANA, roles: ["Technician"] } }).mode
        .kind,
      "edit",
    );
    assert.equal(
      view({ viewer: { id: SAM, roles: ["Supervisor"] } }).mode.kind,
      "edit",
    );
  });

  it("has a Planner off the work wait for the lead and confirm in their place", () => {
    const v = view({
      viewer: { id: PRIYA, roles: ["Planner"] },
      closeOut: filled(),
    });
    assert.deepEqual(v.mode, {
      kind: "waiting_for",
      technician: { id: MARCO, name: "Marco Vélez" },
    });
  });

  it("skips the viewer and falls back to whoever logged time", () => {
    const v = view({
      plan: { lead_id: DANA, assignee_ids: [], crew_id: null },
      viewer: { id: DANA, roles: ["Manager"] },
      timePersonIds: [DANA, MARCO],
    });
    assert.deepEqual(v.mode, {
      kind: "waiting_for",
      technician: { id: MARCO, name: "Marco Vélez" },
    });
  });

  it("reads only for another technician, after the confirm, or with no one to confirm for", () => {
    assert.equal(
      view({ viewer: { id: DANA, roles: ["Technician"] } }).mode.kind,
      "read_only",
    );
    assert.equal(
      view({
        viewer: { id: PRIYA, roles: ["Admin"] },
        closeOut: filled({ confirmed_at: "2026-12-06T10:00:00.000Z" }),
      }).mode.kind,
      "read_only",
    );
    assert.equal(
      view({
        plan: { lead_id: PRIYA, assignee_ids: [], crew_id: null },
        viewer: { id: PRIYA, roles: ["Admin"] },
        timePersonIds: [],
      }).mode.kind,
      "read_only",
    );
  });

  it("reads only once Closed, or late while an entry after it is in review", () => {
    const entry = {
      review_id: SITE,
      person_id: MARCO,
      kind: "confirm" as const,
      late_reason: "closed",
      late_at: "2026-12-06T10:00:00.000Z",
      status: "open" as const,
      resolution: null,
    };
    assert.equal(view({ status: "closed" }).mode.kind, "read_only");
    assert.deepEqual(view({ status: "closed", late: [entry] }).mode, {
      kind: "late",
      entries: [entry],
    });
    assert.equal(
      view({
        status: "closed",
        late: [{ ...entry, status: "resolved", resolution: "noted" }],
      }).mode.kind,
      "read_only",
    );
  });

  it("lets whoever may Complete type, others in Q8's roles confirm, and locks Closed work", () => {
    const may = (complete: boolean, confirmFor: boolean) => ({
      complete,
      confirmFor,
    });
    assert.equal(closeOutRole("in_progress", may(true, true)), "edit");
    assert.equal(closeOutRole("in_progress", may(false, true)), "confirm_for");
    assert.equal(closeOutRole("in_progress", may(false, false)), "read");
    assert.equal(closeOutRole("closed", may(true, true)), "read");
    assert.equal(closeOutRole("cancelled", may(false, true)), "read");
  });

  it("offers the lead, others on it, anyone who logged time, then the crew, each once and never the viewer", () => {
    const found = confirmForCandidates({
      plan: { lead_id: MARCO, assignee_ids: [SAM], crew_id: "crew-a" },
      crews: [{ id: "crew-a", member_ids: [PRIYA, DANA] }],
      timePersonIds: [DANA, MARCO],
      people,
      viewerId: SAM,
    });
    assert.deepEqual(
      found.map((p) => p.name),
      ["Marco Vélez", "Dana Reyes", "Priya Nair"],
    );
  });

  it("waits for a crew member on work only a crew holds (WO rule 8, #469)", () => {
    const crewOnly = { lead_id: null, assignee_ids: [], crew_id: "crew-a" };
    const crews = [{ id: "crew-a", member_ids: [DANA, SAM] }];
    assert.deepEqual(
      view({
        plan: crewOnly,
        crews,
        viewer: { id: PRIYA, roles: ["Planner"] },
        timePersonIds: [],
        closeOut: filled(),
      }).mode,
      { kind: "waiting_for", technician: { id: DANA, name: "Dana Reyes" } },
    );
    assert.deepEqual(
      confirmForCandidates({
        plan: crewOnly,
        crews,
        timePersonIds: [],
        people,
        viewerId: PRIYA,
      }),
      [
        { id: DANA, name: "Dana Reyes" },
        { id: SAM, name: "Sam Kim" },
      ],
    );
  });

  it("counts a company-level role with the site roles (sites rule 11, #469)", () => {
    // A Technician at the site who is a Manager at company level confirms for others.
    assert.deepEqual(
      closeOutMay({
        plan: assigned,
        crews: [],
        viewer: { id: PRIYA, roles: ["Technician", "Manager"] },
      }),
      { complete: false, confirmFor: true },
    );
    // No site role, but a company-level Supervisor completes anyone's work.
    assert.deepEqual(
      closeOutMay({
        plan: assigned,
        crews: [],
        viewer: { id: PRIYA, roles: ["Supervisor"] },
      }),
      { complete: true, confirmFor: true },
    );
    assert.deepEqual(
      closeOutMay({
        plan: assigned,
        crews: [],
        viewer: { id: PRIYA, roles: ["Technician"] },
      }),
      { complete: false, confirmFor: false },
    );
    assert.deepEqual(
      view({
        viewer: { id: PRIYA, roles: ["Technician", "Manager"] },
        closeOut: filled(),
      }).mode,
      { kind: "waiting_for", technician: { id: MARCO, name: "Marco Vélez" } },
    );
  });

  it("keeps a value a site no longer asks for on show", () => {
    const v = view({
      workType: "preventive",
      closeOut: closeOut({ cause: { key: "other", text: "Belt slipped" } }),
    });
    assert.deepEqual(
      v.rows.map((r) => [r.field, r.required]),
      [
        ["cause", false],
        ["checklist", true],
        ["time", true],
        ["note", false],
      ],
    );
  });
});
