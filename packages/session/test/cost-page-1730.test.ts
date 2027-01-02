import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CostPageAnswer,
  type CostPageView,
  costCharges,
  costChoices,
  costCurrencyName,
  costDatesText,
  costOpenKey,
  costOpenOf,
  costPage,
  costPageFile,
  costPageQuery,
  parseCostPageAnswer,
} from "../src/cost-page.ts";
import {
  compareMaintenanceCost,
  type MaintenanceCostPosting,
  parseMaintenanceCost,
  withoutLabourCost,
  withoutMissingRates,
} from "../src/report-cost.ts";
import {
  answerOf,
  blind,
  cost,
  december,
  FAN,
  hours,
  november,
  olderBlind,
  PUMP,
  period,
  place,
  posting,
  SEAL,
  SERVICE,
  unrated,
  withoutLabour,
} from "./cost-page-fixture.ts";

const cells = (row: CostPageView["all"]) => [
  row.cells.services.text,
  row.cells.labour.text,
  row.cells.parts.text,
  row.cells.other.text,
  row.total.text,
];
const table = (view: CostPageView) =>
  Object.fromEntries(
    [...view.assets, ...view.workTypes].map((row) => [
      row.name,
      [...cells(row), row.share, row.earlier],
    ]),
  );
const added = (rows: CostPageView["assets"]) =>
  rows.reduce((all, { total }) => all + (total.value ?? Number.NaN), 0);
/** Everything a screen or a file could show. */
const never = (text: string, hint: RegExp) =>
  assert.deepEqual(
    [...text.matchAll(new RegExp(hint, `g${hint.flags}`))].map(({ index }) =>
      text.slice(Math.max(0, index - 30), index + 30),
    ),
    [],
  );
const everything = (answer: CostPageAnswer, at = place()) =>
  JSON.stringify([
    answer,
    costPage(answer, at),
    costPageFile(answer, at),
    costChoices(answer, at),
    ...(["all", "left_out", "unpriced"] as const).flatMap((by) =>
      [false, true].map((earlier) =>
        costCharges(answer, { ...at, earlier }, { by }),
      ),
    ),
  ]);

describe("where it went", () => {
  const view = costPage(answerOf(), place());

  it("adds up the approved sample", () => {
    assert.equal(view.title, "What maintenance cost");
    assert.equal(view.posted, "Posted 1 to 28 Dec, US dollars");
    assert.equal(view.total, "$5,400");
    assert.deepEqual(cells(view.all), [
      "$2,000",
      "$1,900",
      "$1,000",
      "$500",
      "$5,400",
    ]);
    assert.deepEqual([view.all.share, view.all.earlier], ["100%", "$4,500"]);
    assert.deepEqual(table(view), {
      "GP-401 Glycol Pump": [
        "1,000",
        "1,900",
        "800",
        "500",
        "4,200",
        "78%",
        "2,800",
      ],
      "EF-3 Exhaust Fan": ["1,000", "0", "200", "0", "1,200", "22%", "1,700"],
      Corrective: ["1,000", "1,900", "1,000", "0", "3,900", "72%", "2,600"],
      Preventive: ["1,000", "0", "0", "0", "1,000", "19%", "1,500"],
      "Direct, no job": ["0", "0", "0", "500", "500", "9%", "400"],
    });
    assert.equal(view.columns.earlier, "3 to 30 Nov");
  });

  it("makes both lists add up to the total, after the return", () => {
    assert.equal(added(view.assets), 5400);
    assert.equal(added(view.workTypes), 5400);
    assert.equal(
      view.foot,
      "Both lists add up to $5,400, after a $100 parts return. All 38 h have a labour rate.",
    );
    assert.equal(view.show, "Show 6 charges and 1 return");
  });

  it("stacks the asset that cost most under the rest", () => {
    assert.equal(view.chart.lead?.name, "GP-401 Glycol Pump");
    assert.equal(view.chart.rest, "All other assets");
    assert.deepEqual(
      view.chart.columns.map(({ parts }) => parts),
      [
        { lead: 1000, rest: 1000 },
        { lead: 1900, rest: 0 },
        { lead: 800, rest: 200 },
        { lead: 500, rest: 0 },
      ],
    );
    assert.deepEqual(
      view.chart.scale.lines.map(({ text }) => text),
      ["$2,000", "1,500", "1,000", "500"],
    );
  });

  it("says what the money was for from the jobs and charges themselves", () => {
    assert.equal(
      view.assets[0]?.detail,
      "Replace mechanical seal, Annual pump service, Pump rental, 2 days",
    );
  });

  it("names no other assets beside the only one, and sets apart a charge with none", () => {
    const one = december().filter(({ assets }) => assets[0]?.id === PUMP.id);
    assert.equal(costPage(answerOf(one), place()).chart.rest, null);
    const loose = posting("2026-12-20", "other", 50, "Skip hire", {
      work_order: null,
      assets: [],
      cost_centre: "CC-1",
    });
    const page = costPage(answerOf([...one, loose]), place());
    assert.equal(page.assets.at(-1)?.name, "No asset");
    assert.equal(page.chart.rest, "No asset");
    assert.equal(added(page.assets), added(page.workTypes));
  });

  it("counts a charge once, at the asset it was made on, and filters by its parent", () => {
    const line = { id: "line", code: "L-1", name: "Example Line" };
    const rows = december().map((row) => ({
      ...row,
      assets: [line, ...row.assets],
    }));
    const page = costPage(answerOf(rows), place());
    assert.equal(added(page.assets), 5400);
    assert.ok(page.assets.every(({ key }) => key !== "line"));
    assert.equal(
      costPage(answerOf(rows), place({ asset: "line" })).total,
      "$5,400",
    );
    assert.equal(
      costPage(answerOf(rows), place({ asset: FAN.id })).total,
      "$1,200",
    );
  });

  it("keeps an unknown work type apart from the six and from direct charges", () => {
    const old = posting("2026-12-20", "other", 50, "Crane hire", {
      work_order: { id: "old", code: "WO-1" },
    });
    const page = costPage(answerOf([...december(), old]), place());
    assert.deepEqual(
      page.workTypes.map(({ name }) => name),
      ["Corrective", "Preventive", "Direct, no job", "Work type not recorded"],
    );
  });

  it("rounds shares as they are, and never to nothing or all", () => {
    const small = posting("2026-12-20", "other", 1, "Tape", {
      assets: [FAN],
    });
    const big = posting("2026-12-20", "other", 999, "Crane hire");
    const page = costPage(answerOf([small, big], null), place());
    assert.deepEqual(
      page.assets.map(({ share }) => share),
      ["Over 99%", "Under 1%"],
    );
  });

  it("draws a figure below zero, and then gives no shares", () => {
    const rows = [
      posting("2026-12-20", "parts", -300, "Bearing", { assets: [FAN] }),
      posting("2026-12-20", "other", 1000, "Crane hire"),
    ];
    const page = costPage(answerOf(rows, null), place());
    assert.equal(page.total, "$700");
    assert.equal(page.assets[1]?.total.text, "−300");
    assert.deepEqual(
      [page.all, ...page.assets].map(({ share }) => share),
      [null, null, null],
    );
    assert.ok(page.chart.scale.bottom <= -300);
    assert.match(page.foot, /No shares/);
    const below = costPage(answerOf(rows.slice(0, 1), null), place());
    assert.equal(below.total, "−$300");
    assert.equal(below.chart.lead, null);
  });

  it("shows cents everywhere once one charge has them", () => {
    const cents = posting("2026-12-20", "parts", 0.5, "Washer");
    const page = costPage(answerOf([...december(), cents]), place());
    assert.equal(page.total, "$5,400.50");
    assert.equal(page.assets[1]?.total.text, "1,200.00");
  });

  it("says nothing was spent, and never names a percentage of nothing", () => {
    const page = costPage(answerOf([], []), place());
    assert.equal(page.empty, "Nothing was spent 1 to 28 Dec.");
    assert.equal(page.show, null);
    assert.doesNotMatch(JSON.stringify(page), /NaN|Infinity|%/);
  });

  it("adds up 200 assets and 1,000 charges over every one of them", () => {
    const rows = Array.from({ length: 1000 }, (_, n) =>
      posting("2026-12-20", "parts", 1, `Part ${n}`, {
        assets: [{ id: `a${n % 200}`, code: null, name: `Asset ${n % 200}` }],
      }),
    );
    const page = costPage(answerOf(rows, null), place());
    assert.deepEqual(
      [page.assets.length, added(page.assets), page.total],
      [200, 1000, "$1,000"],
    );
    assert.equal(
      costCharges(answerOf(rows, null), place(), { by: "all" }).count,
      1000,
    );
  });
});

describe("what changed", () => {
  const moves = (answer = answerOf()) => {
    const { moves } = costPage(answer, place({ view: "change" }));
    assert.ok(moves);
    return moves;
  };

  it("walks from the earlier total to this one, a work type at a time", () => {
    assert.deepEqual(
      moves().steps.map(({ name, amount, between, from, to, kind }) => [
        name,
        amount,
        between,
        from,
        to,
        kind,
      ]),
      [
        ["3 to 30 Nov", "$4,500", null, 0, 4500, "total"],
        ["Corrective", "+$1,300", "2,600 to 3,900", 4500, 5800, "more"],
        ["Preventive", "−$500", "1,500 to 1,000", 5800, 5300, "less"],
        ["Direct, no job", "+$100", "400 to 500", 5300, 5400, "more"],
        ["1 to 28 Dec", "$5,400", null, 0, 5400, "total"],
      ],
    );
    assert.deepEqual(
      moves().scale.lines.map(({ text }) => text),
      ["$6,000", "4,000", "2,000"],
    );
  });

  it("explains the same change by asset, and says the sign in words", () => {
    assert.deepEqual(
      moves().assets.map(({ name, earlier, change, now, spoken }) => [
        name,
        earlier,
        change,
        now,
        spoken,
      ]),
      [
        [
          "GP-401 Glycol Pump",
          "2,800",
          "+1,400",
          "4,200",
          "GP-401 Glycol Pump, $1,400 more in US dollars, 2,800 to 4,200",
        ],
        [
          "EF-3 Exhaust Fan",
          "1,700",
          "−500",
          "1,200",
          "EF-3 Exhaust Fan, $500 less in US dollars, 1,700 to 1,200",
        ],
      ],
    );
    assert.equal(
      moves().assets.reduce((all, { value }) => all + value, 0),
      900,
    );
  });

  it("uses the board's plain words when nothing is left out", () => {
    const own = december().filter(({ currency }) => !currency);
    const page = costPage(answerOf(own), place());
    assert.equal(page.change, "$900 more than 3 to 30 Nov");
    assert.equal(
      page.moves?.foot,
      "Work types and assets explain the same $900. Open either to see its charges.",
    );
    assert.equal(page.moves?.more, "Cost more");
  });

  it("lands exactly on the new total whatever the cents and returns", () => {
    const rows = [0.1, 0.2, 0.7, -0.35].map((amount, n) =>
      posting("2026-12-20", "parts", amount, "Washer", {
        work_order: n % 2 ? SEAL : SERVICE,
      }),
    );
    const { steps } = moves(answerOf(rows));
    assert.equal(steps.at(-2)?.to, steps.at(-1)?.to);
    assert.equal(steps.at(-1)?.to, 0.65);
  });

  it("keeps a type or an asset that cost something only before", () => {
    const rows = december().filter(({ assets }) => assets[0]?.id !== FAN.id);
    const page = costPage(answerOf(rows), place());
    assert.equal(
      page.moves?.assets.find(({ key }) => key === FAN.id)?.change,
      "−1,700",
    );
    assert.equal(added(page.assets), 4200);
  });

  it("compares with an earlier total of nothing without a percentage", () => {
    const page = costPage(answerOf(december(), []), place());
    assert.equal(page.change, "$5,400 more in US dollars than 3 to 30 Nov");
    assert.equal(page.all.earlier, "$0");
  });

  it("has nothing to say with no comparison chosen", () => {
    const page = costPage(answerOf(december(), null), place());
    assert.deepEqual(
      [page.change, page.moves, page.compared, page.columns.earlier],
      [null, null, null, null],
    );
    assert.match(page.withheld ?? "", /Choose dates to compare/);
  });
});

describe("money in another currency", () => {
  const usd = (day: string, amount: number) =>
    posting(day, "other", amount, "Lift hire");
  const eur = (day: string) =>
    posting(day, "other", 900, "Freight", { currency: "EUR" });
  /** No sentence may say spending moved without naming the currency it moved in. */
  const claims = (text: string) =>
    (text.match(/[^"]*\b(?:less|more|fell|rose|same)\b[^"]*/gi) ?? []).filter(
      (said) =>
        !/US dollars/.test(said) && !/^(?:less|more|moves|same)$/.test(said),
    );

  it("names what the sample leaves out, and the currency of the change", () => {
    const page = costPage(answerOf(), place());
    assert.equal(page.change, "$900 more in US dollars than 3 to 30 Nov");
    assert.deepEqual(page.leftOut, [
      {
        text: "€260 Freight is not in this total.",
        link: {
          label: "Open it on WO-2857",
          to: { record: "work_order", id: SEAL.id },
        },
      },
    ]);
  });

  it("compares $100 and €900 now with $150 before in US dollars only", () => {
    const answer = answerOf(
      [usd("2026-12-08", 100), eur("2026-12-09")],
      [usd("2026-11-08", 150)],
    );
    const page = costPage(answer, place());
    assert.equal(page.total, "$100");
    assert.equal(page.change, "$50 less in US dollars than 3 to 30 Nov");
    assert.deepEqual(
      page.leftOut.map(({ text }) => text),
      ["€900 Freight is not in this total."],
    );
    assert.deepEqual(claims(JSON.stringify(page)), []);
    assert.deepEqual(
      claims(JSON.stringify(costPageFile(answer, place()).rows)),
      [],
    );
    assert.match(page.moves?.foot ?? "", /\$50 in US dollars/);
  });

  it("names it against the earlier dates when they leave it out", () => {
    const answer = answerOf(
      [usd("2026-12-08", 150)],
      [usd("2026-11-08", 100), eur("2026-11-09")],
    );
    const page = costPage(answer, place());
    assert.equal(page.change, "$50 more in US dollars than 3 to 30 Nov");
    assert.deepEqual(
      page.leftOut.map(({ text, link }) => [text, link?.label]),
      [
        [
          "€900 Freight is not in the total for 3 to 30 Nov.",
          "Open it on WO-2857",
        ],
      ],
    );
    assert.deepEqual(claims(JSON.stringify(page)), []);
  });

  it("gives each currency one line, and dates both periods' lines", () => {
    const answer = answerOf(
      [
        usd("2026-12-08", 100),
        eur("2026-12-09"),
        { ...eur("2026-12-10"), work_order: SERVICE },
        posting("2026-12-11", "other", 40, "Permit", { currency: "GBP" }),
      ],
      [usd("2026-11-08", 150), eur("2026-11-09")],
    );
    assert.deepEqual(
      costPage(answer, place()).leftOut.map(({ text }) => text),
      [
        "€1,800 from 2 charges is not in the total for 1 to 28 Dec.",
        "£40 Permit is not in the total for 1 to 28 Dec.",
        "€900 Freight is not in the total for 3 to 30 Nov.",
      ],
    );
  });

  it("claims no change when a period's money was all in another currency", () => {
    for (const [now, before, dates] of [
      [[eur("2026-12-09")], [usd("2026-11-08", 150)], "1 to 28 Dec"],
      [[usd("2026-12-08", 100)], [eur("2026-11-09")], "3 to 30 Nov"],
    ] as const) {
      const page = costPage(answerOf([...now], [...before]), place());
      assert.deepEqual([page.change, page.moves], [null, null]);
      assert.equal(
        page.withheld,
        `Not compared, because ${dates} has no charges in US dollars.`,
      );
    }
    assert.equal(
      costPage(answerOf([eur("2026-12-09")], []), place()).total,
      "No charges in US dollars",
    );
  });

  it("is an option only this page takes: everyone else still gets no change", () => {
    const { current, previous } = answerOf();
    assert.ok(previous);
    const view = {
      measure: "cost_total",
      group: "asset",
      filters: { asset: null, location: null },
      sort: { field: "date", direction: "desc" },
    } as const;
    assert.equal(compareMaintenanceCost(current, previous, view).change, null);
    assert.notEqual(
      compareMaintenanceCost(current, previous, view, {
        own_currency_only: true,
      }).change,
      null,
    );
  });
});

describe("a reader who can't see labour", () => {
  const answer = withoutLabour();
  const page = costPage(answer, place());

  it("gets the permitted total, blank labour and no comparison", () => {
    assert.deepEqual([page.total, page.change], ["$3,500", "Excluding labour"]);
    assert.deepEqual(cells(page.all), [
      "$2,000",
      "Not shown",
      "$1,000",
      "$500",
      "$3,500",
    ]);
    assert.deepEqual(table(page), {
      "GP-401 Glycol Pump": ["1,000", "", "800", "500", "2,300", "66%", null],
      "EF-3 Exhaust Fan": ["1,000", "", "200", "0", "1,200", "34%", null],
      Corrective: ["1,000", "", "1,000", "0", "2,000", "57%", null],
      Preventive: ["1,000", "", "0", "0", "1,000", "29%", null],
      "Direct, no job": ["0", "", "0", "500", "500", "14%", null],
    });
    assert.equal(
      page.foot,
      "Both lists add up to $3,500, excluding labour, after a $100 parts return.",
    );
    assert.equal(page.show, "Show 5 charges and 1 return");
    assert.deepEqual([page.moves, page.columns.earlier], [null, null]);
    assert.match(page.withheld ?? "", /leave labour out/);
    assert.ok(page.assets.every(({ detail }) => detail === null));
  });

  it("is never given a trace of it by the page, its charges or its file", () => {
    never(everything(answer), /worked_ms|Dana|1,?900|\b38\b|\brate\b/);
  });

  it("is refused an answer that also carries an earlier period", () => {
    assert.throws(() =>
      parseCostPageAnswer({
        ...answer,
        previous: { ...cost([]), excludes_labour: true },
      }),
    );
  });
});

describe("hours with no rate", () => {
  const page = costPage(answerOf(unrated()), place());

  it("calls the total known so far and says what is missing and where", () => {
    assert.equal(page.title, "What maintenance cost, known so far");
    assert.equal(page.total, "$5,000");
    assert.deepEqual(page.missing, [
      {
        text: "8 h have no rate",
        link: {
          label: "Open the 8 h on WO-2857",
          to: { record: "work_order", id: SEAL.id },
        },
      },
    ]);
    assert.deepEqual(page.columns, {
      total: "Known",
      share: false,
      earlier: null,
      gap: "Hours with no rate",
    });
    assert.deepEqual(
      [page.all.name, page.all.gap],
      ["Known spend", "8 of 38 h"],
    );
    assert.deepEqual(
      [...page.assets, ...page.workTypes].map(({ gap }) => gap),
      ["8 h", "None", "8 h", "None", "None"],
    );
    assert.ok(page.assets.every(({ detail }) => detail === null));
  });

  it("compares nothing, whichever period they are in", () => {
    const why = "Not compared with 3 to 30 Nov while hours have no rate.";
    const lately = answerOf(december(), [
      ...november(),
      posting("2026-11-20", "labour", 0, "Dana Reyes", {
        no_cost: true,
        worked_ms: hours(2),
      }),
    ]);
    const earlier = costPage(lately, place());
    for (const each of [page, earlier]) {
      assert.deepEqual(
        [each.change, each.moves, each.columns.earlier, each.withheld],
        [null, null, null, why],
      );
      assert.ok(each.foot.endsWith(why));
    }
    // `What changed` says it where the change would be drawn, so never below.
    for (const view of ["spend", "change"] as const)
      for (const answer of [answerOf(unrated(), november()), lately]) {
        const at = place({ view });
        if (view === "change")
          assert.doesNotMatch(costPage(answer, at).foot, /compared/i);
        const file = costPageFile(answer, at).rows.flat().join("\n");
        assert.equal(file.split(why).length, 2, `${view}: the file, once`);
      }
    assert.equal(page.foot, why);
    assert.equal(earlier.title, "What maintenance cost");
    assert.equal(earlier.all.share, "100%");
  });

  it("calls a part with no price just that, never hours", () => {
    const rows = [
      ...december(),
      posting("2026-12-20", "parts", 0, "Coupling", { no_cost: true }),
    ];
    const parts = costPage(answerOf(rows), place());
    assert.equal(parts.title, "What maintenance cost, known so far");
    assert.equal(parts.missing[0]?.text, "1 part charge has no price");
    assert.equal(parts.columns.gap, "Parts with no price");
    assert.equal(
      parts.foot,
      "Not compared with 3 to 30 Nov while a part has no price.",
    );
    assert.doesNotMatch(JSON.stringify(parts), /hour|\brate\b/);
  });

  it("tells someone who may not know them nothing, not even that all is well", () => {
    const { states_missing_rates: _, ...shared } = cost([]);
    const answer = answerOf(
      unrated().filter((row) => !row.no_cost),
      november(),
    );
    const blind = {
      ...answer,
      current: {
        ...shared,
        postings: withoutMissingRates(answer.current).postings,
      },
    };
    const why = costPage(blind, place()).withheld ?? "";
    assert.match(why, /only an Admin can see/);
    const text = everything(blind).replaceAll(why, "");
    never(text, /worked_ms|\bh\b|\brate\b|known so far/i);
    assert.equal(costPage(blind, place()).total, "$5,000");
  });
});

describe("a part with no price, posted in another currency", () => {
  const ON_FAN = { assets: [FAN], work_order: SERVICE };
  const euro = (
    day: string,
    amount: number | null,
    name: string,
    over: Partial<MaintenanceCostPosting> = {},
  ) =>
    posting(day, "parts", amount ?? 0, name, {
      currency: "EUR",
      no_cost: amount === null,
      ...over,
    });
  const coupling = (day = "2026-12-20", over = {}) =>
    euro(day, null, "Coupling", over);
  /** A zero of its own, or the coupling said to be left out of a total. */
  const ZERO = /(?:€|EUR )\s?0(?![\d.]*[1-9])|Coupling is not in/;
  const notes = (view: CostPageView, kind: "missing" | "leftOut") =>
    view[kind].map(({ text }) => text);

  it("has no price, and is never money left out of the total", () => {
    const view = costPage(answerOf([...december(), coupling()]), place());
    assert.equal(view.title, "What maintenance cost, known so far");
    assert.equal(view.total, "$5,400");
    assert.deepEqual(view.missing, [
      {
        text: "1 part charge has no price",
        link: {
          label: "Open it on WO-2857",
          to: { record: "work_order", id: SEAL.id },
        },
      },
    ]);
    // The sample's own €260 is the only money left out.
    assert.deepEqual(notes(view, "leftOut"), [
      "€260 Freight is not in this total.",
    ]);
    assert.equal(view.columns.gap, "Parts with no price");
    assert.equal(view.columns.share, false);
    assert.deepEqual(
      view.assets.map(({ name, gap, share }) => [name, gap, share]),
      [
        ["GP-401 Glycol Pump", "1 part", null],
        ["EF-3 Exhaust Fan", "None", null],
      ],
    );
    assert.equal(view.change, null);
    assert.equal(view.moves, null);
    assert.equal(
      view.withheld,
      "Not compared with 3 to 30 Nov while a part has no price.",
    );
  });

  it("compares nothing, whichever period it is in, and says so once", () => {
    for (const [now, before] of [
      [[...december(), coupling()], november()],
      [december(), [...november(), coupling("2026-11-20")]],
      [
        [...december(), coupling()],
        [...november(), coupling("2026-11-20")],
      ],
    ] as const) {
      const answer = answerOf([...now], [...before]);
      for (const view of ["spend", "change"] as const)
        for (const open of ["all", "left_out", "unpriced"] as const) {
          const at = place({ view, open: { by: open }, earlier: true });
          const page = costPage(answer, at);
          assert.equal(page.change, null);
          assert.equal(page.columns.earlier, null);
          assert.equal(page.asked.compared, null);
          assert.match(page.withheld ?? "", /while a part has no price/);
          assert.deepEqual(notes(page, "leftOut"), [
            "€260 Freight is not in this total.",
          ]);
        }
      never(everything(answer), ZERO);
    }
  });

  it("names only the priced money where both are in that currency", () => {
    const answer = answerOf([
      posting("2026-12-08", "parts", 900, "Seal kit"),
      euro("2026-12-09", 40, "Gasket"),
      euro("2026-12-10", 60, "Shim"),
      coupling(),
      coupling("2026-12-21"),
    ]);
    const view = costPage(answer, place());
    assert.deepEqual(notes(view, "leftOut"), [
      "€100 from 2 charges is not in this total.",
    ]);
    assert.deepEqual(notes(view, "missing"), ["2 part charges have no price"]);
    const opened = (by: "left_out" | "unpriced") =>
      costCharges(answer, place(), { by }).groups.flatMap(({ charges }) =>
        charges.map(({ text, amount, note, excluded }) => [
          text,
          amount,
          note,
          excluded,
        ]),
      );
    assert.deepEqual(opened("left_out"), [
      ["Gasket", "€40", "Not in total", true],
      ["Shim", "€60", "Not in total", true],
    ]);
    assert.deepEqual(opened("unpriced"), [
      ["Coupling", "", "No price", false],
      ["Coupling", "", "No price", false],
    ]);
    never(everything(answer), ZERO);
  });

  it("keeps its asset and its work type in the lists when it is all they have", () => {
    const answer = answerOf([
      posting("2026-12-08", "parts", 900, "Seal kit"),
      coupling("2026-12-20", ON_FAN),
    ]);
    const view = costPage(answer, place());
    const gaps = (rows: CostPageView["assets"]) =>
      rows.map(({ name, gap }) => [name, gap]);
    assert.deepEqual(gaps(view.assets), [
      ["GP-401 Glycol Pump", "None"],
      ["EF-3 Exhaust Fan", "1 part"],
    ]);
    assert.deepEqual(gaps(view.workTypes), [
      ["Corrective", "None"],
      ["Preventive", "1 part"],
    ]);
    for (const open of [
      { by: "asset", key: FAN.id },
      { by: "work_type", key: "preventive" },
      { by: "unpriced" },
    ] as const) {
      const charges = costCharges(answer, place(), open);
      assert.equal(charges.total, "No price");
      assert.equal(charges.groups[0]?.subtotal, "No price");
      assert.equal(charges.groups[0]?.charges[0]?.amount, "");
      assert.doesNotMatch(charges.groups[0]?.charges[0]?.meta ?? "", /Not in/);
      never(JSON.stringify(charges), /[€$]\s?0|"0"/);
    }
  });

  it("says so for the only charge there is, without inventing a figure", () => {
    const answer = answerOf([coupling()], null);
    const view = costPage(answer, place());
    assert.equal(view.total, "No charges in US dollars");
    assert.equal(view.title, "What maintenance cost, known so far");
    assert.equal(view.empty, null);
    assert.deepEqual(notes(view, "missing"), ["1 part charge has no price"]);
    assert.deepEqual(view.leftOut, []);
    assert.equal(view.show, "Show 1 charge");
  });

  it("follows the filters, and is gone with them", () => {
    const answer = answerOf([...december(), coupling("2026-12-20", ON_FAN)]);
    const fan = costPage(answer, place({ asset: FAN.id }));
    assert.deepEqual(notes(fan, "missing"), ["1 part charge has no price"]);
    assert.deepEqual(fan.leftOut, []);
    const pump = costPage(answer, place({ asset: PUMP.id }));
    assert.deepEqual(pump.missing, []);
    assert.equal(pump.title, "What maintenance cost");
    assert.match(pump.change ?? "", /in US dollars than 3 to 30 Nov/);
  });

  it("is the same in the file: no price, and no amount", () => {
    for (const answer of [
      answerOf([...december(), coupling()]),
      withoutLabour([...december(), coupling()]),
    ]) {
      const { rows } = costPageFile(answer, place());
      const line = rows.find((row) => row.includes("Coupling")) ?? [];
      assert.deepEqual(line.slice(3, 7), ["Parts", "", "EUR", "No price"]);
      const text = rows.map((row) => row.join("|")).join("\n");
      assert.match(text, /known so far/);
      assert.match(text, /Note\|1 part charge has no price/);
      never(text, ZERO);
    }
  });

  it("says of hours with no rate what it says in the site's own currency", () => {
    const rows = unrated().map((row) =>
      row.no_cost ? { ...row, currency: "EUR" } : row,
    );
    assert.deepEqual(
      costPage(answerOf(rows), place()),
      costPage(answerOf(unrated()), place()),
    );
  });
});

describe("the charges behind a figure", () => {
  const opened = (
    open: Parameters<typeof costCharges>[2],
    over = {},
    answer = answerOf(),
  ) => costCharges(answer, place(over), open);
  const rows = (of: ReturnType<typeof opened>) =>
    of.groups.map((group) => [
      group.job?.code ?? null,
      group.workType,
      group.subtotal,
      group.charges.map(({ date, text, amount, note }) =>
        [date, text, amount, note].filter(Boolean).join(" | "),
      ),
    ]);

  it("groups an asset's by job, the excluded one among them but not counted", () => {
    assert.deepEqual(rows(opened({ by: "asset", key: PUMP.id })), [
      [
        "WO-2857",
        "Corrective",
        "2,700",
        [
          "8 Dec | Seal kit and bearings | 900",
          "9 Dec | Dana Reyes, 38 h | 1,900",
          "10 Dec | Freight | €260 | Not in total",
          "12 Dec | Bearing returned to stock | −100",
        ],
      ],
      ["WO-2831", "Preventive", "1,000", ["4 Dec | Annual service | 1,000"]],
      [null, "Direct, no job", "500", ["18 Dec | Pump rental, 2 days | 500"]],
    ]);
  });

  it("opens a work type with its change, and swaps to the earlier dates", () => {
    const type = { by: "work_type", key: "corrective" } as const;
    const now = opened(type);
    assert.deepEqual(
      [now.title, now.total, now.change, now.other],
      [
        "Corrective, 1 to 28 Dec",
        "$3,900",
        "$1,300 more in US dollars than 3 to 30 Nov",
        { label: "Show 3 to 30 Nov", earlier: true },
      ],
    );
    const before = opened(type, { earlier: true });
    assert.deepEqual(
      [before.title, before.total, before.change, before.other],
      [
        "Corrective, 3 to 30 Nov",
        "$2,600",
        null,
        { label: "Show 1 to 28 Dec", earlier: false },
      ],
    );
  });

  it("offers no earlier charges to a reader who gets no comparison", () => {
    const answer = withoutLabour();
    const all = opened({ by: "all" }, { earlier: true }, answer);
    assert.deepEqual([all.other, all.dates], [null, "1 to 28 Dec"]);
  });

  it("opens what the earlier dates left out even when nothing is compared", () => {
    const answer = answerOf(
      [posting("2026-12-08", "other", 100, "Lift hire")],
      [posting("2026-11-08", "other", 900, "Freight", { currency: "EUR" })],
    );
    const out = opened({ by: "left_out" }, { earlier: true }, answer);
    assert.deepEqual(
      [out.count, out.total, out.dates],
      [1, "Not in total", "3 to 30 Nov"],
    );
  });
});

describe("the file", () => {
  const says = (answer: CostPageAnswer) =>
    costPageFile(answer, place()).rows.map((row) => row.join(" | "));

  it("says what the page says, for every kind of reader", () => {
    for (const answer of [
      answerOf(),
      withoutLabour(),
      answerOf(unrated()),
      answerOf(december(), null),
    ]) {
      const page = costPage(answer, place());
      const text = says(answer).join("\n");
      for (const said of [
        page.total,
        page.change,
        page.foot,
        ...[...page.missing, ...page.leftOut].map(({ text }) => text),
        ...[page.all, ...page.assets, ...page.workTypes].map(
          ({ total }) => total.text,
        ),
        page.compared && page.withheld,
      ])
        if (said) assert.ok(text.includes(said), said);
    }
  });

  it("lists every charge, in its own currency", () => {
    const text = says(answerOf());
    assert.ok(
      text.some((row) =>
        /10 Dec \| Freight .*€260 \| EUR \| Not in total/.test(row),
      ),
    );
    assert.equal(
      text.filter((row) => row.startsWith("1 to 28 Dec |")).length,
      8,
    );
    assert.equal(
      text.filter((row) => row.startsWith("3 to 30 Nov |")).length,
      4,
    );
  });

  it("compares nothing where the page doesn't", () => {
    for (const answer of [withoutLabour(), answerOf(unrated())])
      assert.doesNotMatch(
        says(answer).join("\n"),
        /By (?:asset|work type) .*(?:more|less)|^3 to 30 Nov \|/m,
      );
  });
});

describe("someone who sees labour but may not know which hours have no rate", () => {
  const WHY =
    "Not compared with 3 to 30 Nov, because only an Admin can see whether every hour has a rate.";
  const free = (day: string) =>
    posting(day, "parts", 0, "Coupling", { no_cost: true });
  const euros = (day: string) =>
    posting(day, "services", 70, "Old crane", { currency: "EUR" });

  it("is never given a comparison, and is told why in the same words", () => {
    const unpriced = [...december(), free("2026-12-20")];
    for (const [name, answer] of [
      ["as sent", blind()],
      ["a part with no price", blind(unpriced)],
      ["only another currency", blind([euros("2026-12-20")])],
      ["nothing", blind([])],
      ["no hours with no rate", blind(unrated())],
      ["an earlier period", olderBlind()],
      ["one with no price", olderBlind(december(), [free("2026-11-20")])],
      [
        "one in another currency",
        olderBlind(december(), [euros("2026-11-20")]),
      ],
      ["one before the records", { ...blind(), withheld: "records" as const }],
    ] as const)
      for (const view of ["spend", "change"] as const) {
        const page = costPage(answer, place({ view, earlier: true }));
        assert.equal(page.withheld, WHY, name);
        // `What changed` says it where the change would be drawn, once.
        assert.equal(page.change, view === "spend" ? WHY : null, name);
        assert.equal(page.moves, null, name);
        assert.equal(page.columns.earlier, null, name);
        assert.equal(page.all.earlier, null, name);
        assert.equal(page.asked.compared, null, name);
        assert.doesNotMatch(page.foot, /compared/i, name);
      }
  });

  it("sees and saves the same where an answer still carries the earlier dates", () => {
    const now = december();
    const older = olderBlind(now, [
      ...november(),
      euros("2026-11-20"),
      posting("2026-11-21", "parts", 31, "Old seal", {
        assets: [{ ...FAN, id: SEAL.id, code: "OLD-1" }],
      }),
    ]);
    const sent = blind(now);
    assert.deepEqual(costChoices(older, place()), costChoices(sent, place()));
    for (const view of ["spend", "change"] as const) {
      const at = place({ view, earlier: true });
      assert.deepEqual(costPage(older, at), costPage(sent, at));
      assert.deepEqual(costPageFile(older, at), costPageFile(sent, at));
      for (const open of [
        { by: "all" },
        { by: "left_out" },
        { by: "unpriced" },
        { by: "asset", key: PUMP.id },
        { by: "asset", key: SEAL.id },
        { by: "work_type", key: "corrective" },
      ] as const) {
        const charges = costCharges(older, at, open);
        assert.deepEqual(charges, costCharges(sent, at, open));
        assert.equal(charges.other, null);
        assert.equal(charges.change, null);
      }
    }
    const kept = parseCostPageAnswer(JSON.parse(JSON.stringify(older)));
    assert.equal(kept.previous, null);
    assert.equal(kept.withheld, "rates");
    assert.doesNotMatch(
      everything(kept) + JSON.stringify(costPageFile(older, place())),
      /Old |OLD-1|more than|less than/,
    );
  });

  it("keeps every figure, list and note of its own", () => {
    const rows = [...december(), free("2026-12-20")];
    for (const now of [december(), rows]) {
      const { change, withheld, foot, ...mine } = costPage(blind(now), place());
      const all = costPage(answerOf(now, null), place());
      assert.deepEqual(mine.all, all.all);
      assert.deepEqual(mine.assets, all.assets);
      assert.deepEqual(mine.workTypes, all.workTypes);
      assert.deepEqual(mine.missing, all.missing);
      assert.deepEqual(mine.leftOut, all.leftOut);
      assert.deepEqual(mine.chart, all.chart);
      assert.equal(mine.total, all.total);
    }
  });

  it("is told nothing of the kind when no comparison was asked for", () => {
    const answer = olderBlind(december(), null);
    const page = costPage(answer, place({ compare: false }));
    assert.equal(page.change, null);
    assert.equal(
      page.withheld,
      "Choose dates to compare with to see what changed.",
    );
    assert.deepEqual(
      parseCostPageAnswer(JSON.parse(JSON.stringify(answer))),
      answer,
    );
  });

  it("is told why once in the file", () => {
    const { rows } = costPageFile(blind(), place());
    assert.deepEqual(
      rows.filter((row) => row.join().includes("Not compared")),
      [["Change from the earlier dates", WHY]],
    );
  });
});

describe("the answer and the address", () => {
  it("takes hours only on labour, and only with the right to them", () => {
    const answer = answerOf();
    assert.deepEqual(
      parseCostPageAnswer(JSON.parse(JSON.stringify(answer))),
      answer,
    );
    const { states_missing_rates: _, ...blind } = answer.current;
    assert.throws(() => parseMaintenanceCost(blind));
    assert.throws(() =>
      parseMaintenanceCost(
        cost([{ ...posting("2026-12-08", "parts", 1, "Seal"), worked_ms: 5 }]),
      ),
    );
    for (const strip of [withoutMissingRates, withoutLabourCost])
      assert.ok(
        strip(answer.current).postings.every(
          (row: MaintenanceCostPosting) => !("worked_ms" in row),
        ),
      );
  });

  it("reads back every opened row, and nothing else", () => {
    for (const open of [
      { by: "asset", key: PUMP.id },
      { by: "asset", key: null },
      { by: "work_type", key: "direct" },
      { by: "left_out" },
    ] as const)
      assert.deepEqual(costOpenOf(costOpenKey(open)), open);
    for (const text of [
      null,
      "",
      "asset:",
      "asset:x",
      "work_type:repair",
      "all:1",
    ])
      assert.equal(costOpenOf(text), null, String(text));
  });

  it("asks for the chosen dates", () => {
    assert.equal(costPageQuery(place()), "days=30");
    assert.equal(
      costPageQuery({
        period: { kind: "fixed", from: "2026-12-01", to: "2026-12-28" },
        compare: false,
      }),
      "from=2026-12-01&to=2026-12-28&compare=none",
    );
  });

  it("writes dates and currencies as people say them", () => {
    const today = "2027-01-01";
    for (const [from, to, text] of [
      ["2026-12-01", "2026-12-28", "1 to 28 Dec 2026"],
      ["2026-12-20", "2027-01-01", "20 Dec 2026 to 1 Jan 2027"],
      ["2027-01-01", "2027-01-01", "1 Jan"],
    ] as const)
      assert.equal(costDatesText({ from, to }, today), text);
    assert.equal(costCurrencyName("USD"), "US dollars");
    assert.equal(costCurrencyName("EUR"), "euros");
  });
});

it("names a year once, and again only for dates in another", () => {
  const answer = answerOf();
  answer.current.range.today = "2027-01-01";
  const view = costPage(answer, place());
  assert.equal(view.posted, "Posted 1 to 28 Dec 2026, US dollars");
  assert.equal(view.asked.compared, "3 to 30 Nov 2026");
  assert.equal(view.columns.earlier, "3 to 30 Nov");
  const { groups } = costCharges(answer, place(), { by: "all" });
  assert.equal(groups[0]?.charges[0]?.date, "8 Dec");
  // January against December: the earlier dates need their year.
  answer.dates.current = period("2027-01-01", "2027-01-28");
  assert.equal(costPage(answer, place()).columns.earlier, "3 to 30 Nov 2026");
});

it("the dates line claims a comparison only when there is one", () => {
  const compared = (answer: CostPageAnswer, over = {}) =>
    costPage(answer, place(over)).asked.compared;
  assert.equal(compared(answerOf()), "3 to 30 Nov");
  assert.equal(compared(withoutLabour()), null);
  assert.equal(compared(answerOf(unrated())), null);
  assert.equal(compared(answerOf(december(), null)), null);
});
