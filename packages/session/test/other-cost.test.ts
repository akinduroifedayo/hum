import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LabourLine, WorkOrderLabour } from "../src/labour-cost.ts";
import {
  costInPeriod,
  DEFAULT_OTHER_COST_CATEGORIES,
  mayAddOtherCostOn,
  type OtherCostRow,
  otherCostKind,
  otherCostLines,
  parseOtherCostCategories,
  parseOtherCostCategoriesInput,
  parseOtherCostCorrection,
  parseOtherCostInput,
  savedOtherCostCategories,
} from "../src/other-cost.ts";
import type { Role } from "../src/roles.ts";

// Other cost (#416; Labour and other cost rules 5 and 6).
// Sample: WO-1039 Realign conveyor drive, Dana Reyes and Sam Okafor.

const WO = "00000000-0000-4000-8000-000000000002";
const DANA = "00000000-0000-4000-8000-0000000000da";
const SAM = "00000000-0000-4000-8000-0000000000bb";
const PHOTO = "00000000-0000-4000-8000-0000000000f0";
const CREW = "00000000-0000-4000-8000-0000000000c1";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function row(
  n: number,
  over: Partial<OtherCostRow> & Pick<OtherCostRow, "amount">,
): OtherCostRow {
  return {
    id: id(n),
    work_order_id: WO,
    kind: "added",
    description: "Scissor lift, one day",
    category_key: "equipment_hire",
    category_name: "Equipment hire",
    category_message_key: null,
    receipt_media_id: null,
    replaces_id: null,
    reason: null,
    recorded_at: "2026-12-07T10:00:00.000Z",
    made_offline: false,
    actor_name: "Dana Reyes",
    created_by: DANA,
    created_at: "2026-12-07T10:00:01.000Z",
    ...over,
  };
}

describe("an other cost's input (rule 5)", () => {
  const good = {
    description: "  Scissor lift, one day ",
    amount: "185.50",
    category_key: "equipment_hire",
    receipt_media_id: PHOTO.toUpperCase(),
  };

  it("takes a line, trimming the words and keeping the amount as decimal text", () => {
    assert.deepEqual(parseOtherCostInput(good), {
      description: "Scissor lift, one day",
      amount: "185.50",
      category_key: "equipment_hire",
      receipt_media_id: PHOTO,
    });
    assert.deepEqual(
      parseOtherCostInput({
        ...good,
        receipt_media_id: null,
        recorded_at: "2026-12-07T09:00:00.000Z",
      }),
      {
        description: "Scissor lift, one day",
        amount: "185.50",
        category_key: "equipment_hire",
        receipt_media_id: null,
        recorded_at: "2026-12-07T09:00:00.000Z",
      },
    );
  });

  it("refuses a bad amount, an unknown field and blank words", () => {
    for (const amount of ["-1", "1.234", "1e3", "", "12345678901", 12])
      assert.equal(parseOtherCostInput({ ...good, amount }), null, `${amount}`);
    assert.equal(parseOtherCostInput({ ...good, reason: "x" }), null);
    assert.equal(parseOtherCostInput({ ...good, recorded_at: "soon" }), null);
    assert.deepEqual(parseOtherCostInput({ ...good, description: "   " }), {
      error: "invalid",
      field: "description",
      problem: "blank",
    });
  });

  it("asks a correction for the row it replaces and a reason", () => {
    const fix = {
      ...good,
      replaces: id(1),
      reason: " Receipt said 158.50 ",
    };
    assert.equal(
      (parseOtherCostCorrection(fix) as { reason: string }).reason,
      "Receipt said 158.50",
    );
    assert.deepEqual(parseOtherCostCorrection({ ...fix, reason: " " }), {
      error: "invalid",
      field: "reason",
      problem: "blank",
    });
    const { reason: _reason, ...noReason } = fix;
    assert.equal(parseOtherCostCorrection(noReason), null);
    assert.equal(parseOtherCostCorrection({ ...fix, replaces: "x" }), null);
  });
});

describe("the site's categories", () => {
  it("starts with Equipment hire, Travel, Consumables and Other", () => {
    assert.deepEqual(
      DEFAULT_OTHER_COST_CATEGORIES.map((c) => c.key),
      ["equipment_hire", "travel", "consumables", "other"],
    );
  });

  it("never drops a key and keeps one live", () => {
    const stamp = { by: DANA, at: "2026-12-07T10:00:00Z", newKey: () => "k" };
    const keep = DEFAULT_OTHER_COST_CATEGORIES.map((c) => ({
      key: c.key,
      name: c.name,
      retired: false,
    }));
    assert.deepEqual(
      savedOtherCostCategories(
        DEFAULT_OTHER_COST_CATEGORIES,
        keep.slice(1),
        stamp,
      ),
      { error: "other_cost_category_kept" },
    );
    assert.deepEqual(
      savedOtherCostCategories(
        DEFAULT_OTHER_COST_CATEGORIES,
        keep.map((c) => ({ ...c, retired: true })),
        stamp,
      ),
      { error: "other_cost_categories_none_live" },
    );
  });

  it("does not expose hold icons on cost categories", () => {
    const category = DEFAULT_OTHER_COST_CATEGORIES[0];
    assert.deepEqual(
      parseOtherCostCategories({ categories: [category], version: 1 }),
      { categories: [category], version: 1 },
    );
    assert.equal(
      parseOtherCostCategoriesInput({
        categories: [
          { key: null, name: "Fuel", retired: false, icon_key: "hold" },
        ],
        version: 1,
      }),
      null,
    );
  });
});

describe("who adds an other cost", () => {
  const unassigned = { lead_id: null, assignee_ids: [], crew_id: null };
  const assigned = { lead_id: SAM, assignee_ids: [], crew_id: CREW };
  const crews = [{ id: CREW, member_ids: [SAM] }];
  const may = (
    plan: typeof assigned | typeof unassigned,
    person: string,
    role: Role,
  ) => mayAddOtherCostOn(plan, person, crews, [role]);

  it("lets each adding role work on an unassigned order or one they are on", () => {
    for (const role of ["Technician", "Team lead", "Planner", "Supervisor"])
      assert.equal(may(unassigned, DANA, role as Role), true, role);
    for (const role of ["Viewer", "Requester", "Storekeeper", "Manager"])
      assert.equal(may(unassigned, DANA, role as Role), false, role);
    assert.equal(may(assigned, DANA, "Technician"), false);
    assert.equal(may(assigned, SAM, "Technician"), true);
    for (const role of ["Team lead", "Planner", "Supervisor"] as const) {
      assert.equal(may(assigned, DANA, role), false);
      assert.equal(may(assigned, SAM, role), true);
    }
    assert.equal(may({ ...assigned, lead_id: DANA }, SAM, "Team lead"), true);
  });
});

describe("lines and corrections (rule 5)", () => {
  it("shows each line's newest row and keeps what it was", () => {
    const rows = [
      row(1, { amount: "185.50" }),
      row(2, {
        amount: "42.00",
        description: "Mileage to supplier",
        category_key: "travel",
        category_name: "Travel",
        recorded_at: "2026-12-07T08:00:00.000Z",
      }),
      row(3, {
        kind: "corrected",
        amount: "158.50",
        replaces_id: id(1),
        reason: "Receipt said 158.50",
        actor_name: "Sam Okafor",
        created_by: SAM,
      }),
      row(4, {
        kind: "corrected",
        amount: "158.50",
        receipt_media_id: PHOTO,
        replaces_id: id(3),
        reason: "Receipt attached",
        actor_name: "Sam Okafor",
        created_by: SAM,
      }),
    ];
    const lines = otherCostLines(rows);
    assert.deepEqual(
      lines.map((l) => [l.id, l.cost_id, l.amount]),
      [
        [id(2), id(2), "42.00"],
        [id(1), id(4), "158.50"],
      ],
    );
    const lift = lines[1];
    assert.equal(lift?.added_by_name, "Dana Reyes");
    assert.equal(lift?.receipt_media_id, PHOTO);
    assert.deepEqual(
      lift?.corrections.map((c) => [c.id, c.was.amount, c.reason]),
      [
        [id(3), "185.50", "Receipt said 158.50"],
        [id(4), "158.50", "Receipt attached"],
      ],
    );
    assert.deepEqual(otherCostKind(lines), { amount: "200.50", lines: 2 });
    assert.deepEqual(otherCostKind([]), { amount: "0.00", lines: 0 });
  });
});

describe("cost over a period (rule 6)", () => {
  const labourLine = (
    started: string,
    ms: number,
    cost: string,
  ): LabourLine => ({
    person_id: DANA,
    person_name: "Dana Reyes",
    started_at: started,
    ended_at: new Date(Date.parse(started) + ms).toISOString(),
    manual: false,
    ms,
    time_id: id(90),
    cost_id: id(91),
    category: null,
    corrections: [],
    cost,
  });
  const labour = (lines: LabourLine[]): WorkOrderLabour => ({
    currency: "USD",
    lines,
    total_ms: 0,
    excludes_labour: false,
  });
  const HOUR = 3_600_000;
  // New York days: 01:30Z on the 8th is still the 7th there.
  const orders = [
    {
      labour: labour([
        labourLine("2026-12-07T14:00:00.000Z", 2 * HOUR, "90.00"),
        labourLine("2026-12-08T01:30:00.000Z", HOUR, "45.00"),
        labourLine("2026-12-09T14:00:00.000Z", HOUR, "45.00"),
      ]),
      other: otherCostLines([row(1, { amount: "185.50" })]),
    },
    {
      labour: labour([]),
      other: otherCostLines([
        row(2, { amount: "10.25", recorded_at: "2026-12-06T23:00:00.000Z" }),
      ]),
    },
  ];
  const base = {
    currency: "USD",
    timeZone: "America/New_York",
    from: "2026-12-07",
    to: "2026-12-07",
    workOrders: orders,
  };

  it("adds up labour and other cost started in the site's days, parts and direct at zero", () => {
    const cost = costInPeriod({ ...base, access: { cost: true } });
    assert.deepEqual(cost.labour, {
      ms: 3 * HOUR,
      lines: 2,
      amount: "135.00",
    });
    assert.deepEqual(cost.other, { amount: "185.50", lines: 1 });
    assert.deepEqual(cost.parts, { amount: "0.00", lines: 0 });
    assert.deepEqual(cost.direct, { amount: "0.00", lines: 0 });
    assert.equal(cost.total, "320.50");
    assert.equal(cost.excludes_labour, false);
    assert.equal(cost.work_orders, 1);
  });

  it("leaves labour money out of the total without access, and says so", () => {
    const cost = costInPeriod({ ...base, access: { cost: false } });
    assert.deepEqual(cost.labour, { ms: 3 * HOUR, lines: 2 });
    assert.equal(cost.total, "185.50");
    assert.equal(cost.excludes_labour, true);
  });

  it("reports zero where nothing falls in the period", () => {
    const cost = costInPeriod({
      ...base,
      from: "2026-11-01",
      to: "2026-11-30",
      access: { cost: true },
    });
    assert.equal(cost.total, "0.00");
    assert.equal(cost.work_orders, 0);
  });

  it("includes stock parts, returns, direct charges and rounds once on the sum", () => {
    const [firstOrder] = orders;
    assert.ok(firstOrder);
    const cost = costInPeriod({
      currency: "USD",
      timeZone: "America/New_York",
      from: "2026-12-07",
      to: "2026-12-07",
      access: { cost: true },
      workOrders: [
        {
          labour: firstOrder.labour,
          other: [],
          purchases: [
            {
              id: "dp-1",
              kind: "parts",
              order_id: "po-1",
              allocated: false,
              name: "Valve",
              amount: "60.00",
              units: 1,
              recorded_at: "2026-12-07T14:00:00.000Z",
            },
          ],
          stockParts: [
            {
              id: "st-1",
              kind: "parts",
              returned: false,
              name: "Belt",
              quantity: 1.5,
              unit: "each",
              issuer: "Dana Reyes",
              amount: "36.2540",
              recorded_at: "2026-12-07T15:00:00.000Z",
            },
            {
              id: "st-2",
              kind: "parts",
              returned: false,
              name: "Washer",
              quantity: 0.25,
              unit: "each",
              issuer: "Dana Reyes",
              amount: "0.0040",
              recorded_at: "2026-12-07T16:00:00.000Z",
            },
          ],
        },
      ],
      directParts: [
        {
          id: "dir-1",
          kind: "parts",
          returned: true,
          name: "Seal Kit",
          quantity: 1,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "-8.0000",
          recorded_at: "2026-12-07T17:00:00.000Z",
        },
      ],
    });
    // 60.0000 + 36.2540 + 0.0040 - 8.0000 = 88.2580 -> rounds ONCE to 88.26
    assert.deepEqual(cost.parts, { amount: "88.26", lines: 4 });
    assert.deepEqual(cost.direct, { amount: "-8.00", lines: 1 });
    assert.equal(cost.total, "223.26");
    assert.equal(cost.work_orders, 1);

    const noLabour = costInPeriod({
      currency: "USD",
      timeZone: "America/New_York",
      from: "2026-12-07",
      to: "2026-12-07",
      access: { cost: false },
      workOrders: [
        {
          labour: firstOrder.labour,
          other: [],
          stockParts: [
            {
              id: "st-1",
              kind: "parts",
              returned: false,
              name: "Seal Kit",
              quantity: 3,
              unit: "each",
              issuer: "Dana Reyes",
              amount: "24.0000",
              recorded_at: "2026-12-07T15:00:00.000Z",
            },
          ],
        },
      ],
      directParts: [
        {
          id: "dir-1",
          kind: "parts",
          returned: true,
          name: "Seal Kit",
          quantity: 1,
          unit: "each",
          issuer: "Dana Reyes",
          amount: "-8.0000",
          recorded_at: "2026-12-07T17:00:00.000Z",
        },
      ],
    });
    assert.equal(noLabour.excludes_labour, true);
    assert.deepEqual(noLabour.parts, { amount: "16.00", lines: 2 });
    assert.deepEqual(noLabour.direct, { amount: "-8.00", lines: 1 });
    assert.equal(noLabour.total, "16.00");
  });
});
