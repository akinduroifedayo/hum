import assert from "node:assert/strict";
import { it } from "node:test";
import {
  groupReportChart,
  isReportCostChart,
  newReportChart,
  reportCostResult,
  reportEvidencePage,
} from "@hum/session";
import type {
  MaintenanceCost,
  MaintenanceCostPosting,
} from "@hum/session/report-cost";
import type { ReadSiteFigure } from "@hum/session/site-performance";
import { breakdownRows, figureRow, widgetFace } from "../src/home/figures.ts";
import {
  headlineOf,
  pictureOf,
  recordRows,
} from "../src/reports/custom-report-model.ts";

const CHART = "30000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T08:00:00.000Z";
const LEFT = "Not included, in another currency: €900.00";
const EURO = { currency: "EUR", value: 900, records: 1 };

const charge = (
  id: string,
  over: Partial<MaintenanceCostPosting>,
): MaintenanceCostPosting => ({
  id,
  source: "stock",
  kind: "parts",
  at: "2026-12-10T12:00:00.000Z",
  amount: "0.0000",
  no_cost: false,
  name: id,
  work_order: null,
  assets: [],
  locations: [],
  cost_centre: null,
  ...over,
});
const SPENT = [
  charge("dollars", { amount: "100.0000" }),
  charge("euros", { amount: "900.0000", currency: "EUR", kind: "services" }),
];
function resultOf(
  postings: MaintenanceCostPosting[],
  presentation?: "table" | "bar",
) {
  const plain = newReportChart(CHART, "cost_total");
  const chart = presentation
    ? { ...groupReportChart(plain, "kind"), presentation }
    : plain;
  assert.ok(isReportCostChart(chart));
  const cost: MaintenanceCost = {
    site_id: "site-1",
    as_of: AT,
    definition: "How cost is counted",
    currency: "USD",
    time_zone: "UTC",
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    excludes_labour: false,
    postings,
  };
  return reportCostResult(chart, cost);
}

it("shows each record in the currency it was charged in", () => {
  const page = reportEvidencePage(resultOf(SPENT), {
    from: 0,
    limit: 10,
  });
  assert.ok(page);
  const text = JSON.stringify(recordRows(page, "UTC", "USD"));
  assert.match(text, /\$100\.00/);
  assert.match(text, /€900\.00/);
  assert.doesNotMatch(text, /\$900/);
});

it("says a figure spent only in another currency has none in this one", () => {
  const text = JSON.stringify([
    pictureOf(resultOf(SPENT, "bar"), "UTC"),
    pictureOf(resultOf(SPENT, "table"), "UTC"),
  ]);
  assert.equal(text.split("No figure in USD").length - 1, 2, text);
  assert.doesNotMatch(text, /\$(0|900)/);
  assert.equal(headlineOf(resultOf(SPENT)).now, "$100.00");
  assert.equal(headlineOf(resultOf(SPENT.slice(1))).now, "No figure in USD");
});

const figure = (over: Partial<ReadSiteFigure>): ReadSiteFigure => ({
  id: "cost",
  state: "read",
  value: 100,
  target: null,
  change: { state: "no_data", before_other_currencies: [] },
  left_out: 2,
  definition: [],
  money: { currency: "USD", excludes_labour: false, other_currencies: [EURO] },
  ...over,
});

it("names on Home what either period leaves out, and claims no change", () => {
  const row = figureRow(figure({}), true);
  assert.equal(
    row.change,
    "One of the figures to compare is missing information.",
  );
  // One of the two left out has no price; the other is named with its money.
  assert.equal(row.notes.length, 2);
  assert.match(row.notes[0] ?? "", /^1 /);
  assert.equal(row.notes[1], LEFT);
  const none = figureRow(figure({ value: null, left_out: 1 }), true);
  assert.deepEqual([none.value, none.notes], ["No figure in USD", [LEFT]]);
  const earlier = figureRow(
    figure({
      left_out: 0,
      money: { currency: "USD", excludes_labour: false },
      change: { state: "no_data", before_other_currencies: [EURO] },
    }),
    true,
  );
  assert.deepEqual(earlier.notes, [
    "Not included in the earlier period, in another currency: €900.00",
  ]);
  const [group] = breakdownRows({
    figures: [figure({})],
    groups: [
      {
        key: "a",
        label: "Example Filler",
        values: { cost: null },
        other_currencies: [EURO],
      },
    ],
  });
  assert.equal(group?.values, `No figure in USD · ${LEFT}`);
});

it("says on a pinned cost chart what its total leaves out", () => {
  const face = (postings: MaintenanceCostPosting[]) => {
    const result = resultOf(postings);
    return JSON.stringify(
      widgetFace(CHART, {
        value: {
          site_id: "site-1",
          as_of: AT,
          filters: {},
          data: {
            widget: { id: CHART, revision: 1, chart: result.chart, home: [] },
            home: {},
            result,
          },
        },
        failure: null,
        refreshing: false,
        stale: false,
        expired: false,
      } as unknown as Parameters<typeof widgetFace>[1]),
    );
  };
  assert.ok(face(SPENT).includes(LEFT));
  assert.match(face(SPENT.slice(1)), /No figure in USD/);
  assert.doesNotMatch(face(SPENT.slice(0, 1)), /another currency/);
});
