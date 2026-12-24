import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateFormula,
  explainFormula,
  FORMULA_LIMITS,
  type Formula,
  type FormulaCondition,
  type FormulaExpression,
  type FormulaOutcome,
  type FormulaProblemDetail,
  type FormulaRecord,
  type FormulaSource,
  type FormulaUnit,
  formulaAmountText,
  formulaFields,
  formulaFunctions,
  formulaOutcomeText,
  parseFormula,
  previewFormula,
} from "../src/index.ts";

const USD = { kind: "money", currency: "USD" } as const;
const PLAIN = { kind: "number" } as const;

const source = (
  records: Record<string, string | null>[],
  over: Partial<FormulaSource> = {},
): FormulaSource => ({
  counts: "work_orders",
  fields: [
    { id: "cost", label: "Cost", unit: USD, access: "allowed" },
    { id: "labour", label: "Labour", unit: USD, access: "allowed" },
    { id: "hours", label: "Hours", unit: { kind: "hours" }, access: "allowed" },
  ],
  records: records.map((values, n): FormulaRecord => ({ id: `r${n}`, values })),
  ...over,
});
const costs = (...values: (string | null)[]) =>
  source(values.map((cost) => ({ cost })));

const field = (id: string): FormulaExpression => ({ kind: "field", field: id });
const sum = (
  of: FormulaExpression,
  where: FormulaCondition | null = null,
): FormulaExpression => ({ kind: "sum", of, where });
const count = (where: FormulaCondition | null = null): FormulaExpression => ({
  kind: "count",
  where,
});
const number = (
  value: string,
  unit: { kind: "number" | "percent" | "hours" } | typeof USD = PLAIN,
): FormulaExpression => ({ kind: "number", value, unit });
const math = (
  kind: "add" | "subtract" | "multiply" | "divide" | "percentage",
  left: FormulaExpression,
  right: FormulaExpression,
): FormulaExpression => ({ kind, left, right });
const formula = (
  expression: FormulaExpression,
  over: Partial<Formula> = {},
): Formula => ({ expression, classes: null, formats: [], ...over });

const totalCost = sum(field("cost"));
const totalHours = sum(field("hours"));
const costClasses: Formula["classes"] = {
  bands: [
    { name: "Low", to: { value: "1000", inclusive: false } },
    { name: "Moderate", to: { value: "5000", inclusive: true } },
  ],
  above: "High",
};
const byCost = formula(totalCost, { classes: costClasses });
const alert = { tone: "critical", label: "Check now" } as const;
const resultIsZero: FormulaCondition = {
  kind: "compare",
  left: { kind: "result" },
  op: "eq",
  right: number("0", USD),
};

function known(outcome: FormulaOutcome) {
  assert.ok(outcome.state === "known", JSON.stringify(outcome));
  return outcome;
}
const answer = (
  expression: FormulaExpression,
  from: FormulaSource,
): [string, FormulaUnit] => {
  const { value, unit } = known(evaluateFormula(formula(expression), from));
  return [value, unit];
};
const className = (from: FormulaSource) =>
  known(evaluateFormula(byCost, from)).class?.name;
const refuses = (
  value: unknown,
  kind: FormulaProblemDetail["kind"],
  from = costs("1"),
) => {
  const outcome = previewFormula(value, from);
  assert.ok(outcome.state === "invalid", JSON.stringify(outcome));
  assert.equal(outcome.problem.kind, kind);
  return formulaOutcomeText(outcome, "en-US");
};

describe("calculating", () => {
  const work = source([
    { cost: "100.10", hours: "1.5" },
    { cost: "200.20", hours: "2.5" },
    { cost: "0", hours: "0" },
  ]);

  it("adds, counts and averages in the records' own units", () => {
    assert.deepEqual(answer(totalCost, work), ["300.3", USD]);
    assert.deepEqual(answer(count(), work), ["3", { kind: "work_orders" }]);
    assert.deepEqual(
      answer({ kind: "average", of: field("cost"), where: null }, work),
      ["100.1", USD],
    );
    assert.deepEqual(
      answer({ kind: "largest", of: field("hours"), where: null }, work),
      ["2.5", { kind: "hours" }],
    );
    assert.deepEqual(
      answer({ kind: "smallest", of: field("hours"), where: null }, work),
      ["0", { kind: "hours" }],
    );
  });

  it("carries units through arithmetic", () => {
    assert.deepEqual(
      answer(math("subtract", totalCost, number("0.30", USD)), work),
      ["300", USD],
    );
    assert.deepEqual(answer(math("multiply", totalCost, number("2")), work), [
      "600.6",
      USD,
    ]);
    assert.deepEqual(
      answer(
        math("multiply", number("20", { kind: "percent" }), totalCost),
        work,
      ),
      ["60.06", USD],
    );
    const perHour = math("divide", totalCost, totalHours);
    assert.deepEqual(answer(perHour, work), [
      "75.08",
      { kind: "rate", over: USD, per: "hours" },
    ]);
    assert.deepEqual(answer(math("multiply", perHour, totalHours), work), [
      "300.3",
      USD,
    ]);
    assert.deepEqual(answer(math("divide", totalCost, totalCost), work), [
      "1",
      PLAIN,
    ]);
  });

  it("works a percentage out from the totals, never from other percentages", () => {
    const records = [
      ...Array.from({ length: 59 }, () => ({ hours: "1" })),
      ...Array.from({ length: 51 }, () => ({ hours: "0" })),
    ];
    const onTime = count({
      kind: "compare",
      left: field("hours"),
      op: "gt",
      right: number("0", { kind: "hours" }),
    });
    assert.deepEqual(
      answer(math("percentage", onTime, count()), source(records)),
      ["53.6", { kind: "percent" }],
    );
    assert.match(
      refuses(
        formula(sum(math("percentage", field("cost"), field("cost")))),
        "ratio_per_record",
      ),
      /Total both sides first/,
    );
  });

  it("rounds halves up once, after the whole calculation", () => {
    assert.deepEqual(
      answer(totalHours, source([{ hours: "0.10" }, { hours: "149.95" }])),
      ["150.1", { kind: "hours" }],
    );
    const third = math("divide", number("1", USD), number("3"));
    assert.deepEqual(answer(math("multiply", third, number("3")), costs()), [
      "1",
      USD,
    ]);
    assert.deepEqual(answer(totalCost, costs("-0.005")), ["-0.01", USD]);
    const yen = { kind: "money", currency: "JPY" } as const;
    assert.deepEqual(
      answer({ kind: "number", value: "10.5", unit: yen }, costs()),
      ["11", yen],
    );
  });
});

describe("showing figures too long for a JS number", () => {
  const LONG = "999999999998000000000001";
  const GROUPED = "999,999,999,998,000,000,000,001";

  it("keeps every digit of a product, its sign and its working", () => {
    for (const [left, sign] of [
      ["999999999999", ""],
      ["-999999999999", "-"],
    ] as const) {
      const outcome = known(
        evaluateFormula(
          formula(math("multiply", number(left), number("999999999999"))),
          costs(),
        ),
      );
      assert.equal(outcome.value, `${sign}${LONG}`);
      assert.equal(formulaOutcomeText(outcome, "en-US"), `${sign}${GROUPED}`);
      assert.match(
        explainFormula(outcome, costs(), "en-US").join(" "),
        new RegExp(`: ${sign}${GROUPED}$`),
      );
    }
  });

  it("keeps every digit in every unit and language", () => {
    const shown = (unit: FormulaUnit, value: string, locale = "en-US") =>
      formulaAmountText({ state: "known", value, unit }, locale);
    assert.deepEqual(
      [
        shown(USD, `-${LONG}.75`),
        shown({ kind: "rate", over: USD, per: "hours" }, `${LONG}.75`),
        shown({ kind: "hours" }, `${LONG}.5`),
        shown({ kind: "percent" }, `-${LONG}.5`),
        shown({ kind: "work_orders" }, LONG),
        shown({ kind: "records" }, `-${LONG}`),
        shown(PLAIN, `-${LONG}.75`, "de-DE"),
      ],
      [
        `-$${GROUPED}.75`,
        `$${GROUPED}.75 per hour`,
        `${GROUPED}.5 h`,
        `-${GROUPED}.5%`,
        `${LONG} work orders`,
        `-${LONG} records`,
        "-999.999.999.998.000.000.000.001,75",
      ],
    );
  });

  it("still counts one of something in the singular", () => {
    const one = (kind: "work_orders" | "records", value: string) =>
      formulaAmountText({ state: "known", value, unit: { kind } }, "en-US");
    assert.deepEqual(
      [one("work_orders", "1"), one("records", "1"), one("records", "1234.5")],
      ["1 work order", "1 record", "1234.5 records"],
    );
  });
});

describe("showing many figures", () => {
  it("builds one formatter for each language and way of writing a number", () => {
    const real = Intl.NumberFormat;
    let built = 0;
    Intl.NumberFormat = new Proxy(real, {
      construct(target, args: ConstructorParameters<typeof real>) {
        built += 1;
        return new target(...args);
      },
    });
    try {
      const shown = (unit: FormulaUnit, locale: string) =>
        [1234.5, 20, 3].map((value) =>
          formulaAmountText(
            { state: "known", value: String(value), unit },
            locale,
          ),
        );
      const euros = { kind: "money", currency: "EUR" } as const;
      assert.deepEqual(
        [
          shown({ kind: "hours" }, "en-IE"),
          shown({ kind: "percent" }, "en-IE"),
          shown(euros, "en-IE"),
          shown({ kind: "hours" }, "de-AT"),
        ],
        [
          ["1,234.5 h", "20 h", "3 h"],
          ["1,234.5%", "20%", "3%"],
          ["€1,234.50", "€20.00", "€3.00"],
          ["1 234,5 h", "20 h", "3 h"],
        ],
      );
      assert.equal(built, 3);
    } finally {
      Intl.NumberFormat = real;
    }
  });
});

describe("zero, missing, no result and restricted", () => {
  const average: FormulaExpression = {
    kind: "average",
    of: field("cost"),
    where: null,
  };

  it("shows a true zero as zero", () => {
    for (const from of [costs("0"), costs()])
      assert.equal(
        formulaOutcomeText(evaluateFormula(byCost, from), "en-US"),
        "$0.00",
      );
  });

  it("keeps a missing cost unknown and says what is known", () => {
    const from = costs("6000", null);
    const outcome = evaluateFormula(byCost, from);
    assert.ok(outcome.state === "missing");
    assert.equal(formulaOutcomeText(outcome, "en-US"), "Unknown");
    assert.ok(!("class" in outcome));
    assert.deepEqual(explainFormula(outcome, from, "en-US"), [
      "Sum of Cost: Unknown. 1 record is missing a value. The known values come to $6,000.00.",
      "This stays unknown until the missing values are recorded.",
    ]);
  });

  it("counts only recorded values when the author asks for that", () => {
    const recorded: FormulaExpression = {
      ...average,
      where: { kind: "known", of: field("cost") },
    };
    assert.deepEqual(answer(recorded, costs("10", null, "20")), ["15", USD]);
  });

  it("gives no result for nothing to average or a zero to divide by", () => {
    const none = evaluateFormula(formula(average), costs());
    assert.ok(none.state === "no_result");
    assert.equal(none.reason, "no_records");
    const divided = evaluateFormula(
      formula(math("percentage", totalCost, totalCost)),
      costs("0"),
    );
    assert.ok(divided.state === "no_result");
    assert.equal(divided.reason, "divide_by_zero");
    assert.equal(formulaOutcomeText(divided, "en-US"), "No result");
  });

  it("tells a reader without access nothing but that", () => {
    const hidden = (records: Record<string, string | null>[]) => {
      const open = source(records);
      return {
        ...open,
        fields: open.fields.map((each) =>
          each.id === "labour"
            ? { ...each, access: "restricted" as const }
            : each,
        ),
      };
    };
    const aboveZero: FormulaCondition = {
      kind: "compare",
      left: field("labour"),
      op: "gt",
      right: number("0", USD),
    };
    const uses: Formula[] = [
      formula(math("subtract", totalCost, sum(field("labour")))),
      formula(count(aboveZero)),
      formula(count({ kind: "known", of: field("labour") })),
      formula(
        sum(field("cost"), {
          kind: "or",
          of: [{ kind: "known", of: field("cost") }, aboveZero],
        }),
      ),
      formula(math("add", sum(field("labour")), totalHours)),
      formula(totalCost, {
        formats: [
          { when: { ...aboveZero, left: sum(field("labour")) }, ...alert },
        ],
      }),
    ];
    for (const each of uses)
      for (const records of [
        [],
        [{ cost: "10", labour: "7777" }],
        [{ cost: "10", labour: null }],
      ]) {
        const from = hidden(records);
        const outcome = previewFormula(each, from);
        assert.deepEqual(outcome, { state: "restricted" });
        assert.deepEqual(explainFormula(outcome, from, "en-US"), [
          "This uses information you don’t have access to.",
        ]);
      }
    assert.deepEqual(answer(totalCost, hidden([{ cost: "10" }])), ["10", USD]);
  });
});

describe("classifying", () => {
  it("puts each boundary in its own class", () => {
    assert.deepEqual(
      ["0", "999.99", "1000", "5000", "5000.01"].map((cost) =>
        className(costs(cost)),
      ),
      ["Low", "Low", "Moderate", "Moderate", "High"],
    );
  });

  it("classifies the figure shown, so the two never disagree", () => {
    const outcome = evaluateFormula(byCost, costs("999.995"));
    assert.equal(formulaOutcomeText(outcome, "en-US"), "$1,000.00");
    assert.equal(known(outcome).class?.name, "Moderate");
  });

  it("classifies two $3,000 repairs as Moderate each and High together", () => {
    assert.equal(className(costs("3000")), "Moderate");
    const both = costs("3000", "3000");
    const outcome = known(evaluateFormula(byCost, both));
    assert.equal(outcome.value, "6000");
    assert.deepEqual(explainFormula(outcome, both, "en-US"), [
      "Sum of Cost: $6,000.00. From 2 records.",
      "High: above $5,000.00",
    ]);
  });

  it("explains a class with both its ends", () => {
    const from = costs("3000");
    assert.equal(
      explainFormula(evaluateFormula(byCost, from), from, "en-US").at(-1),
      "Moderate: at least $1,000.00 and at most $5,000.00",
    );
  });

  it("refuses classes that repeat or run backwards", () => {
    const [low, moderate] = costClasses?.bands ?? [];
    for (const [classes, kind] of [
      [{ bands: [moderate, low], above: "High" }, "classes"],
      [{ bands: [low, moderate], above: "low" }, "classes"],
      [{ bands: [], above: "High" }, "classes"],
      [{ bands: [low, moderate], above: " " }, "name"],
    ] as const)
      refuses({ ...byCost, classes }, kind);
  });
});

describe("conditions", () => {
  const isAtLeast = (id: string, value: string): FormulaCondition => ({
    kind: "compare",
    left: field(id),
    op: "gte",
    right: number(value, id === "hours" ? { kind: "hours" } : USD),
  });
  const between: FormulaCondition = {
    kind: "range",
    of: field("cost"),
    from: { value: "10", inclusive: true },
    to: { value: "20", inclusive: false },
  };

  it("nests AND and OR, and keeps each end of a range as set", () => {
    const from = source([
      { cost: "9.99", hours: "9" },
      { cost: "10", hours: "0" },
      { cost: "19.99", hours: "9" },
      { cost: "20", hours: "9" },
      { cost: "500", hours: "0" },
    ]);
    assert.equal(answer(count(between), from)[0], "2");
    const nested: FormulaCondition = {
      kind: "or",
      of: [
        { kind: "and", of: [between, isAtLeast("hours", "1")] },
        isAtLeast("cost", "100"),
      ],
    };
    assert.equal(answer(count(nested), from)[0], "2");
  });

  it("stays unknown only when the missing value could change the answer", () => {
    const from = source([{ cost: "5", hours: null }]);
    const parts = (kind: "and" | "or", cost: string): FormulaExpression =>
      count({ kind, of: [isAtLeast("cost", cost), isAtLeast("hours", "1")] });
    assert.equal(answer(parts("and", "6"), from)[0], "0");
    assert.equal(answer(parts("or", "5"), from)[0], "1");
    for (const open of [parts("and", "5"), parts("or", "6")])
      assert.equal(evaluateFormula(formula(open), from).state, "missing");
  });

  it("chooses between two calculations", () => {
    const capped: FormulaExpression = {
      kind: "if",
      when: {
        kind: "compare",
        left: totalCost,
        op: "gt",
        right: number("100", USD),
      },
      yes: number("100", USD),
      no: totalCost,
    };
    assert.equal(answer(capped, costs("250"))[0], "100");
    assert.equal(answer(capped, costs("40"))[0], "40");
    assert.equal(
      evaluateFormula(formula(capped), costs("250", null)).state,
      "missing",
    );
  });
});

describe("conditional formatting", () => {
  const formatted = formula(totalCost, {
    classes: costClasses,
    formats: [
      {
        when: {
          kind: "and",
          of: [
            { kind: "class", name: "High" },
            {
              kind: "compare",
              left: count(),
              op: "gte",
              right: {
                kind: "number",
                value: "2",
                unit: { kind: "work_orders" },
              },
            },
          ],
        },
        ...alert,
      },
      {
        when: {
          kind: "range",
          of: { kind: "result" },
          from: { value: "1000", inclusive: true },
          to: null,
        },
        tone: "attention",
        label: "Worth a look",
      },
    ],
  });
  const shown = (...values: string[]) =>
    known(evaluateFormula(formatted, costs(...values))).format;

  it("uses the first rule that holds, always with words", () => {
    assert.deepEqual(shown("3000", "3000"), alert);
    assert.deepEqual(shown("6000"), {
      tone: "attention",
      label: "Worth a look",
    });
    assert.equal(shown("10"), null);
  });

  it("formats nothing while an earlier rule is unknown", () => {
    const [, second] = formatted.formats;
    assert.ok(second);
    const unsure = formula(totalCost, {
      formats: [
        {
          when: {
            kind: "compare",
            left: totalHours,
            op: "gt",
            right: number("1", { kind: "hours" }),
          },
          ...alert,
        },
        second,
      ],
    });
    const from = source([{ cost: "2000", hours: null }]);
    assert.equal(known(evaluateFormula(unsure, from)).format, null);
  });

  it("refuses a rule about a class the formula doesn't have", () => {
    refuses({ ...formatted, classes: null }, "unknown_class");
  });
});

describe("reading a formula", () => {
  it("keeps a valid one whole through JSON, and lists its fields once", () => {
    const whole = formula(
      math("divide", sum(math("add", field("cost"), field("labour"))), {
        ...totalHours,
      }),
      { classes: costClasses, formats: [{ when: resultIsZero, ...alert }] },
    );
    assert.deepEqual(parseFormula(JSON.parse(JSON.stringify(whole))), whole);
    assert.deepEqual(formulaFields(whole), ["cost", "labour", "hours"]);
  });

  it("refuses anything it doesn't know", () => {
    for (const expression of [
      null,
      "sum(cost)",
      { kind: "constructor" },
      { kind: "eval", code: "process.exit()" },
      { ...totalCost, extra: true },
      { kind: "sum", of: field("cost") },
      { kind: "field", field: "cost; DROP TABLE report" },
      { kind: "result" },
      { kind: "number", value: "1", unit: { kind: "money", currency: "usd" } },
    ])
      refuses({ ...formula(totalCost), expression }, "malformed");
    refuses({ expression: totalCost }, "malformed");
    for (const value of ["1e9", "Infinity", "", "1,000", 5, "1".repeat(13)])
      refuses(
        { ...formula(totalCost), expression: { ...number("1"), value } },
        "number",
      );
  });

  it("stops at its limits before reading further", () => {
    let deep: FormulaExpression = number("1");
    for (let n = 0; n < 5000; n += 1) deep = math("add", deep, number("1"));
    refuses(formula(deep), "too_large");
    const wide = (n: number): FormulaExpression =>
      n === 0 ? number("1") : math("add", wide(n - 1), wide(n - 1));
    refuses(formula(wide(8)), "too_large");
    const many = Array.from(
      { length: FORMULA_LIMITS.choices + 1 },
      (): FormulaCondition => ({ kind: "known", of: field("cost") }),
    );
    refuses(formula(count({ kind: "or", of: many })), "too_large");
  });

  it("says in plain words how to fix a calculation", () => {
    for (const [expression, kind, words] of [
      [
        math("add", totalCost, totalHours),
        "units_differ",
        "These use different units: USD and hours. Choose two values with the same unit.",
      ],
      [
        math("multiply", totalCost, totalHours),
        "units_unsupported",
        "Hum can’t multiply or divide USD and hours together.",
      ],
      [
        field("cost"),
        "needs_total",
        "Choose how to combine the records first, such as a sum or an average.",
      ],
      [
        sum(totalCost),
        "nested_total",
        "This already combines the records. Use the value from each record instead.",
      ],
      [
        sum(field("salary")),
        "unknown_field",
        "This uses a value that isn’t available here. Choose another one.",
      ],
    ] as const)
      assert.equal(refuses(formula(expression), kind), words);
    const euros = sum(field("cost"));
    refuses(
      formula(
        math("add", euros, {
          kind: "number",
          value: "1",
          unit: { kind: "money", currency: "EUR" },
        }),
      ),
      "units_differ",
    );
  });
});

it("offers advanced functions only on demand", () => {
  const basic = formulaFunctions(false).map(({ kind }) => kind);
  assert.deepEqual(basic, [
    "count",
    "sum",
    "average",
    "add",
    "subtract",
    "multiply",
    "divide",
    "percentage",
  ]);
  const all = formulaFunctions(true);
  assert.deepEqual(
    all.slice(basic.length).map(({ kind }) => kind),
    ["smallest", "largest", "if"],
  );
  for (const { name, help } of all) assert.ok(name && help);
});
