import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TIME_CATEGORIES,
  labourAccess,
  labourMoney,
  parseCategoryCorrection,
  parseLabourRateInput,
  parseLabourSettingInput,
  savedTimeCategories,
  type TimeCostRow,
  workOrderCost,
  workOrderLabour,
} from "../src/labour-cost.ts";
import type { Role } from "../src/roles.ts";
import {
  parseTimeEntryInput,
  timeSheet,
  type WorkOrderTime,
} from "../src/work-order-time.ts";

// Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8).
// Sample: WO-1039 Realign conveyor drive, Dana Reyes and Marco Velez.

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000002";
const DANA = "00000000-0000-4000-8000-0000000000da";
const MARCO = "00000000-0000-4000-8000-0000000000ac";
const SAM = "00000000-0000-4000-8000-0000000000bb";

const at = (time: string) => `2026-12-07T${time}:00.000Z`;

describe("who sees labour money (rule 7)", () => {
  const roles: Role[] = [
    "Requester",
    "Viewer",
    "Technician",
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ];

  it("keeps cost to Managers and Admins until the site opens it, rates always, No rate to Admins", () => {
    for (const role of roles) {
      const closed = labourAccess({ roles: [role] }, false);
      const open = labourAccess({ roles: [role] }, true);
      const manages = role === "Manager" || role === "Admin";
      assert.deepEqual(
        closed,
        { rates: manages, cost: manages, no_rate: role === "Admin" },
        `${role} closed`,
      );
      // A Requester reads no site records, so opening shows them nothing.
      assert.equal(open.cost, role !== "Requester", `${role} open`);
      assert.equal(open.rates, manages, `${role} open`);
    }
  });

  it("never shows a guest labour money, even on an opened site", () => {
    for (const siteOpen of [false, true])
      assert.deepEqual(labourAccess({ roles: [], guest: true }, siteOpen), {
        rates: false,
        cost: false,
        no_rate: false,
      });
  });
});

describe("labour money", () => {
  it("is hours times rate times multiplier, in cents rounded half up", () => {
    assert.equal(labourMoney(3_600_000, "60", "1.5"), "90.00");
    assert.equal(labourMoney(120_000, "60", "1.5"), "3.00");
    // 1 minute at 0.30 is half a cent: rounds up.
    assert.equal(labourMoney(60_000, "0.30", "1"), "0.01");
    assert.equal(labourMoney(59_000, "0.30", "1"), "0.00");
    assert.equal(labourMoney(3_600_000, "0", "2"), "0.00");
  });
});

describe("time categories (rule 2)", () => {
  const stamp = { by: DANA, at: at("09:00"), newKey: () => "c-weekend" };
  const input = (retired: string[] = []) =>
    DEFAULT_TIME_CATEGORIES.map((c) => ({
      key: c.key,
      name: c.name,
      multiplier: c.multiplier,
      retired: retired.includes(c.key),
    }));

  it("reads a whole list and refuses anything else", () => {
    const body = { version: 0, labour_cost_open: true, categories: input() };
    assert.deepEqual(parseLabourSettingInput(body), body);
    for (const bad of [
      { ...body, extra: 1 },
      { ...body, categories: [] },
      { ...body, categories: [{ ...input()[0], multiplier: "0" }] },
      { ...body, categories: [{ ...input()[0], multiplier: "10.5" }] },
      { ...body, categories: [{ ...input()[0], key: "Has Space" }] },
    ])
      assert.equal(parseLabourSettingInput(bad), null);
  });

  it("keeps every category, keeps Normal live, adds new ones with a key and stamps retirement", () => {
    const before = [...DEFAULT_TIME_CATEGORIES];
    assert.deepEqual(savedTimeCategories(before, input().slice(0, 2), stamp), {
      error: "time_category_kept",
    });
    assert.deepEqual(savedTimeCategories(before, input(["normal"]), stamp), {
      error: "time_category_normal_kept",
    });
    assert.deepEqual(
      savedTimeCategories(
        before,
        [
          ...input(),
          { key: null, name: " overtime ", multiplier: "2", retired: false },
        ],
        stamp,
      ),
      { error: "time_category_name_taken" },
    );
    const saved = savedTimeCategories(
      before,
      [
        ...input(["travel"]),
        {
          key: null,
          name: " Weekend call-out ",
          multiplier: "2.00",
          retired: false,
        },
      ],
      stamp,
    );
    assert.ok(Array.isArray(saved));
    assert.deepEqual(saved.at(-1), {
      key: "c-weekend",
      name: "Weekend call-out",
      multiplier: "2",
      retired_at: null,
      retired_by: null,
    });
    assert.deepEqual(
      saved.map((c) => [c.key, c.retired_at]),
      [
        ["normal", null],
        ["overtime", null],
        ["travel", at("09:00")],
        ["c-weekend", null],
      ],
    );
  });
});

describe("rates and corrections in", () => {
  it("reads a rate for a person, the site default or the guest default", () => {
    assert.deepEqual(
      parseLabourRateInput({
        target: { kind: "person", person_id: DANA.toUpperCase() },
        rate: "62.50",
        from: "2026-12-07",
      }),
      {
        target: { kind: "person", person_id: DANA },
        rate: "62.50",
        from: "2026-12-07",
      },
    );
    assert.deepEqual(
      parseLabourRateInput({
        target: { kind: "guest_default" },
        rate: null,
        from: "2026-12-08",
      }),
      { target: { kind: "guest_default" }, rate: null, from: "2026-12-08" },
    );
    for (const bad of [
      { target: { kind: "site_default" }, rate: "-1", from: "2026-12-07" },
      { target: { kind: "site_default" }, rate: 40, from: "2026-12-07" },
      { target: { kind: "site_default" }, rate: "40.555", from: "2026-12-07" },
      { target: { kind: "site_default" }, rate: "40", from: "2026-02-30" },
      { target: { kind: "person" }, rate: "40", from: "2026-12-07" },
      { target: { kind: "crew" }, rate: "40", from: "2026-12-07" },
    ])
      assert.equal(parseLabourRateInput(bad), null, JSON.stringify(bad));
  });

  it("needs a reason for a category correction", () => {
    const replaces = "00000000-0000-4000-8000-000000000099";
    assert.deepEqual(
      parseCategoryCorrection({
        category: "travel",
        reason: "  Drive to site  ",
        replaces,
      }),
      { category: "travel", reason: "Drive to site", replaces },
    );
    assert.deepEqual(
      parseCategoryCorrection({ category: "travel", reason: " ", replaces }),
      {
        error: "invalid",
        field: "reason",
        problem: "blank",
      },
    );
    assert.deepEqual(
      parseCategoryCorrection({
        category: "travel",
        reason: "x".repeat(501),
        replaces,
      }),
      { error: "invalid", field: "reason", problem: "too_long" },
    );
    assert.equal(
      parseCategoryCorrection({ category: "travel", reason: "Drive" }),
      null,
    );
  });

  it("takes a category only on a stop or time added by hand", () => {
    assert.deepEqual(
      parseTimeEntryInput({ kind: "stop", category: "overtime" }),
      {
        kind: "stop",
        category: "overtime",
      },
    );
    assert.equal(
      parseTimeEntryInput({ kind: "start", category: "overtime" }),
      null,
    );
    assert.equal(
      parseTimeEntryInput({ kind: "stop", category: "Over Time" }),
      null,
    );
    assert.deepEqual(parseTimeEntryInput({ kind: "stop" }), { kind: "stop" });
  });
});

describe("a work order's labour (rules 3, 7 and 8)", () => {
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const time = (
    person: string,
    kind: WorkOrderTime["kind"],
    started_at: string | null,
    ended_at: string | null,
  ): WorkOrderTime => ({
    id: id(),
    site_id: SITE,
    work_order_id: WO,
    person_id: person,
    kind,
    started_at,
    ended_at,
    hold_id: null,
    stop_reason: kind === "stop" ? "stopped_by_me" : null,
    created_by: person,
    created_at: ended_at ?? started_at ?? at("12:00"),
  });
  const cost = (
    entry: WorkOrderTime,
    fields: Partial<TimeCostRow>,
    replaces?: TimeCostRow,
  ): TimeCostRow => ({
    id: id(),
    time_id: entry.id,
    kind: replaces ? "corrected" : "recorded",
    worked_at: entry.started_at ?? entry.ended_at ?? "",
    rate: null,
    rate_source: null,
    category_key: null,
    multiplier: null,
    replaces_id: replaces?.id ?? null,
    reason: null,
    actor_name: "Dana Reyes",
    created_by: DANA,
    created_at: at("12:00"),
    ...(replaces
      ? { rate: replaces.rate, rate_source: replaces.rate_source }
      : {}),
    ...fields,
  });

  // Dana: a timer 08:00 to 09:00, rate 60 at the start, Overtime 1.5 at the stop,
  // which Sam Kim corrected to Travel. Marco: half an hour added by hand, no rate.
  const start = time(DANA, "start", at("08:00"), null);
  const stop = time(DANA, "stop", null, at("09:00"));
  const manual = time(MARCO, "manual", at("10:00"), at("10:30"));
  const startCost = cost(start, { rate: "60.00", rate_source: "person" });
  const stopCost = cost(stop, { category_key: "overtime", multiplier: "1.50" });
  const corrected = cost(
    stop,
    {
      category_key: "travel",
      multiplier: "1.00",
      reason: "Drive to the Northside warehouse",
      actor_name: "Sam Kim",
      created_by: SAM,
    },
    stopCost,
  );
  const manualCost = cost(manual, {
    rate: "0.00",
    rate_source: "none",
    category_key: "normal",
    multiplier: "1.00",
  });
  const labourFor = (roles: Role[], siteOpen = false, guest = false) =>
    workOrderLabour({
      sheet: timeSheet([start, stop, manual], [], at("12:00")),
      costs: [startCost, stopCost, corrected, manualCost],
      names: new Map([
        [DANA, "Dana Reyes"],
        [MARCO, "Marco Velez"],
      ]),
      categories: DEFAULT_TIME_CATEGORIES,
      currency: "EUR",
      access: labourAccess({ roles, guest }, siteOpen),
    });

  it("costs each stretch at its recorded rate and the current category, keeping the correction's history", () => {
    const labour = labourFor(["Admin"]);
    const [dana, marco] = labour.lines;
    assert.deepEqual(
      [
        dana?.person_name,
        dana?.ms,
        dana?.rate,
        dana?.category?.key,
        dana?.cost,
        dana?.no_rate,
      ],
      ["Dana Reyes", 3_600_000, "60.00", "travel", "60.00", false],
    );
    assert.equal(dana?.time_id, stop.id);
    assert.equal(dana?.cost_id, corrected.id);
    assert.deepEqual(dana?.corrections, [
      {
        id: corrected.id,
        from_category: "Overtime",
        from_category_key: "overtime",
        to_category: "Travel",
        reason: "Drive to the Northside warehouse",
        by_name: "Sam Kim",
        at: at("12:00"),
        // An hour at 60 as Overtime 1.5, before Sam's correction.
        from_multiplier: "1.50",
        from_cost: "90.00",
      },
    ]);
    assert.deepEqual(
      [marco?.cost, marco?.no_rate, marco?.category?.name],
      ["0.00", true, "Normal"],
    );
    assert.equal(labour.total_cost, "60.00");
    assert.equal(labour.total_ms, 5_400_000);
    assert.equal(labour.excludes_labour, false);
  });

  it("keeps hours, categories and corrections and drops money for those without access", () => {
    for (const labour of [
      labourFor(["Supervisor"]),
      labourFor([], true, true),
    ]) {
      assert.equal(labour.total_cost, undefined);
      assert.equal(labour.excludes_labour, true);
      assert.equal(labour.total_ms, 5_400_000);
      for (const line of labour.lines) {
        assert.deepEqual(
          [line.cost, line.rate, line.no_rate],
          [undefined, undefined, undefined],
        );
        assert.ok(line.category);
      }
      const [correction] = labour.lines[0]?.corrections ?? [];
      assert.equal(labour.lines[0]?.corrections.length, 1);
      assert.equal(correction?.from_category, "Overtime");
      assert.equal("from_multiplier" in (correction ?? {}), false);
      assert.equal("from_cost" in (correction ?? {}), false);
    }
    // An opened site shows cost to a Technician, never the rate or No rate.
    const opened = labourFor(["Technician"], true);
    assert.equal(opened.total_cost, "60.00");
    assert.deepEqual(
      [
        opened.lines[0]?.corrections[0]?.from_multiplier,
        opened.lines[0]?.corrections[0]?.from_cost,
      ],
      ["1.50", "90.00"],
    );
    assert.deepEqual(
      [opened.lines[0]?.cost, opened.lines[0]?.rate, opened.lines[1]?.no_rate],
      ["60.00", undefined, undefined],
    );
  });

  it("adds the kinds a reader may see into the work order's cost (rules 6 and 7)", () => {
    const service = { amount: "120.50", lines: 1 };
    const full = workOrderCost(labourFor(["Manager"]), { services: service });
    assert.deepEqual(full, {
      currency: "EUR",
      labour: { ms: 5_400_000, lines: 2, amount: "60.00" },
      parts: { amount: "0.00", lines: 0 },
      services: service,
      other: { amount: "0.00", lines: 0 },
      total: "180.50",
      excludes_labour: false,
    });
    // Without access the total leaves labour out, so subtracting gives nothing.
    const without = workOrderCost(labourFor(["Technician"]), {
      services: service,
    });
    assert.equal(without.labour.amount, undefined);
    assert.equal("amount" in without.labour, false);
    assert.equal(without.labour.ms, 5_400_000);
    assert.equal(without.total, "120.50");
    assert.equal(without.excludes_labour, true);
    // Nothing recorded for parts or services yet: zero, never estimated.
    assert.equal(workOrderCost(labourFor(["Technician"])).total, "0.00");
  });
});
