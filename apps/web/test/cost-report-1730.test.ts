import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type CostPageAnswer,
  type CostPlace,
  costCharges,
  costPage,
  costPageFile,
  openingCostPlace,
} from "@hum/session/cost-page";
import ts from "typescript";
import {
  answerOf,
  blind,
  december,
  FAN,
  november,
  olderBlind,
  PUMP,
  place,
  posting,
  unrated,
  withoutLabour,
} from "../../../packages/session/test/cost-page-fixture.ts";
import {
  COST_EDGE,
  changeBars,
  changeColumns,
  spendColumns,
  stepColumns,
} from "../src/reports/cost/cost-layout.ts";
import {
  costChosen,
  costLanding,
  costReportAddress,
  costReportLink,
  heldAt,
  placeAt,
} from "../src/reports/cost/cost-place.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { CostReport, costFile } = await import(
  "../src/reports/cost/CostReport.tsx"
);
const { ChangeTable, SpendChart, SpendTable, Waterfall } = await import(
  "../src/reports/cost/CostWide.tsx"
);
const { SpendLists, ChangeLists } = await import(
  "../src/reports/cost/CostNarrow.tsx"
);
const { costShown } = await import("../src/reports/cost/useCostReport.ts");

const SITE = "0c000000-0000-4000-8000-000000000001";
const sample = () => answerOf(december(), november());
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const table = (answer: CostPageAnswer, over: Partial<CostPlace> = {}) => {
  const at = place(over);
  const view = costPage(answer, at);
  return renderToStaticMarkup(
    createElement(SpendTable, {
      view,
      open: at.open,
      charges: at.open ? costCharges(answer, at, at.open) : null,
      columns: spendColumns(view, 1090),
      onToggle: () => {},
      onOpen: () => {},
    }),
  );
};
const rowsOf = (html: string) =>
  (html.match(/<tr.*?<\/tr>/gs) ?? []).map((row) => text(row));

const page = (
  value: CostPageAnswer | null,
  over: Record<string, unknown> = {},
  at: CostPlace = place(),
) =>
  renderToStaticMarkup(
    createElement(CostReport, {
      report: {
        place: at,
        choose: () => {},
        shown: value && {
          scope: "s",
          asked: "a",
          value,
          at: "2026-12-29T12:00:00.000Z",
        },
        waiting: false,
        may: true,
        failed: null,
        loading: false,
        online: true,
        retry: () => {},
        back: { current: null },
        width: { current: 0 },
        address: "/",
        arrive: () => {},
        ...over,
      },
      siteName: "Example Plant",
      timeZone: "UTC",
      views: null,
      onExport: () => {},
      onOpen: () => {},
    }),
  );

describe("the Cost page's address (#1730)", () => {
  it("brings back every choice", () => {
    for (const at of [
      openingCostPlace,
      place(),
      place({ compare: false, view: "change" }),
      place({ asset: PUMP.id, location: FAN.id }),
      place({ period: { kind: "to_date", unit: "month" } }),
      place({ open: { by: "asset", key: PUMP.id }, earlier: true }),
      place({ open: { by: "asset", key: null } }),
      place({ open: { by: "work_type", key: "corrective" } }),
      place({ open: { by: "left_out" }, view: "change" }),
    ])
      assert.deepEqual(costReportLink(costReportAddress(SITE, at).slice(1)), {
        siteId: SITE,
        place: at,
      });
  });

  it("opens on the usual choices when a link's can't be read", () => {
    assert.deepEqual(
      costReportLink(
        `?page=cost-report&site=${SITE}&days=-4&asset=x&view=pie&open=zebra&dates=earlier`,
      ),
      { siteId: SITE, place: openingCostPlace },
    );
  });

  it("is no other page's", () => {
    assert.equal(costReportLink(`?site=${SITE}`), null);
    assert.equal(costReportLink("?page=cost-report"), null);
    assert.equal(costReportLink("?page=cost-report&site=nope"), null);
  });
});

describe("the Cost page at more than one site (#1730)", () => {
  const OTHER = "0c000000-0000-4000-8000-000000000002";
  const CLOSED = "0c000000-0000-4000-8000-000000000003";
  const sites = [{ id: SITE }, { id: OTHER }];
  const narrowed = place({
    asset: PUMP.id,
    location: FAN.id,
    open: { by: "asset", key: PUMP.id },
    earlier: true,
  });

  it("opens another site on the usual choices, never on the last site's", () => {
    const chosen = { siteId: SITE, place: narrowed };
    assert.deepEqual(placeAt(chosen, OTHER), openingCostPlace);
    assert.deepEqual(placeAt(chosen, SITE), narrowed);
  });

  it("adds a choice to the usual ones there, not to the last site's", () => {
    const chosen = { siteId: SITE, place: narrowed };
    assert.deepEqual(costChosen(chosen, OTHER, { view: "change" }), {
      siteId: OTHER,
      place: { ...openingCostPlace, view: "change" },
    });
    assert.deepEqual(costChosen(chosen, SITE, { asset: null }), {
      siteId: SITE,
      place: { ...narrowed, asset: null },
    });
  });

  it("lands each address on its own site, with its own choices", () => {
    const link = costReportLink(
      costReportAddress(OTHER, narrowed).replace("/", ""),
    );
    assert.ok(link);
    assert.equal(costLanding(link, SITE, sites), "switch");
    assert.equal(costLanding(link, OTHER, sites), "show");
    assert.deepEqual(placeAt(link, SITE), openingCostPlace, "until it opens");
    assert.deepEqual(placeAt(link, OTHER), narrowed);
  });

  it("refuses a site the reader can't open", () => {
    const link = { siteId: CLOSED, place: narrowed };
    assert.equal(costLanding(link, SITE, sites), "refuse");
    assert.deepEqual(placeAt(link, SITE), openingCostPlace);
  });

  it("returns to a row only at the site it was left at", () => {
    const fresh = () => ({ current: null });
    const left = heldAt<{ current: string | null }>(null, SITE, fresh);
    left.value.current = "row";
    assert.equal(heldAt(left, SITE, fresh).value.current, "row");
    assert.equal(heldAt(left, OTHER, fresh).value.current, null);
  });
});

describe("the Cost page's columns (#1730)", () => {
  const view = costPage(sample(), place());

  it("are the board's at its own width", () => {
    assert.deepEqual(
      spendColumns(view, 1090),
      [298, 116, 116, 116, 116, 104, 62, 90, 24],
    );
    assert.deepEqual(changeColumns(view, 1090), [298, 144, 332, 100, 144, 24]);
    assert.deepEqual(
      stepColumns(5, changeColumns(view, 1090) ?? []),
      [298, 144, 144, 144, 144, 144],
    );
  });

  it("fill any wider card in whole pixels, and give way to lists below it", () => {
    for (let width = 1090; width < 2000; width += 7) {
      const columns = spendColumns(view, width) ?? [];
      assert.equal(
        columns.reduce((all, each) => all + each, 0),
        width - 2 * COST_EDGE,
      );
      assert.ok(columns.every(Number.isInteger));
      // The four kinds are one width, so the chart's columns are too.
      assert.equal(new Set(columns.slice(1, 5)).size, 1);
    }
    assert.equal(spendColumns(view, 1089), null);
  });

  it("widen for an amount that needs it", () => {
    const large = costPage(
      answerOf([posting("2026-12-08", "parts", 123456789012, "Press")], []),
      place(),
    );
    assert.equal(spendColumns(large, 1090), null);
    assert.ok((spendColumns(large, 1700)?.[1] ?? 0) > 150);
  });

  it("draw each chart column to the right edge of its table column", () => {
    const columns = spendColumns(view, 1311) ?? [];
    const html = renderToStaticMarkup(
      createElement(SpendChart, { view, open: null, columns }),
    );
    assert.ok(
      html.includes(
        `grid-template-columns:${columns
          .slice(1, 5)
          .map((each) => `${each}px`)
          .join(" ")}`,
      ),
    );
    const cols = [
      ...table(sample()).matchAll(/<col style="width:(\d+)px"/g),
    ].map(([, each]) => Number(each));
    assert.deepEqual(cols, [322, 116, 116, 116, 116, 104, 62, 90, 48]);
  });

  it("run change bars both ways from one line, on one scale", () => {
    const bars = changeBars([1400, -500, 0], { zero: 120, width: 332 });
    assert.deepEqual(bars[0], { left: 120, width: 204 });
    assert.deepEqual(bars[1], { left: 47, width: 73 });
    assert.deepEqual(bars[2], { left: 120, width: 0 });
    // A fall across the whole side still stops short of the figure beside it.
    assert.deepEqual(changeBars([-50], { zero: 120, width: 332 })[0], {
      left: 8,
      width: 112,
    });
    assert.equal(
      changeBars([1, -1_000_000], { zero: 120, width: 332 })[0]?.width,
      2,
    );
  });

  it("gives up the waterfall once its steps are too narrow", () => {
    const columns = changeColumns(view, 1090) ?? [];
    assert.ok(stepColumns(8, columns));
    assert.equal(stepColumns(9, columns), null);
  });
});

describe("where it went, as a table (#1730)", () => {
  it("says the sample's figures", () => {
    const rows = rowsOf(table(sample()));
    assert.equal(
      rows[0],
      "What we paid for Services Labour Parts Other Total Share 3 to 30 Nov",
    );
    assert.equal(
      rows[1],
      "All spend $2,000 $1,900 $1,000 $500 $5,400 100% $4,500",
    );
    assert.match(
      rows.find((row) => row.includes("Glycol Pump")) ?? "",
      /1,000 1,900 800 500 4,200 78% 2,800$/,
    );
    assert.match(
      rows.find((row) => row.startsWith("Preventive")) ?? "",
      /1,000 0 0 0 1,000 19% 1,500$/,
    );
  });

  it("says which row is open, and lists its charges in their own columns", () => {
    const html = table(sample(), { open: { by: "asset", key: PUMP.id } });
    assert.equal(html.match(/aria-expanded="true"/g)?.length, 1);
    const euro = html.match(/<tr[^>]*data-excluded.*?<\/tr>/s)?.[0] ?? "";
    assert.match(text(euro), /€260 Not in total$/);
    assert.match(html, />Direct, no job</);
  });

  it("leaves labour out the same way in every row", () => {
    const html = table(withoutLabour());
    const rows = rowsOf(html);
    assert.match(rows[1] ?? "", /^Excluding labour \$2,000 Not shown/);
    assert.doesNotMatch(html, /1,900|38 h|5,400|4,200/);
    assert.match(
      rows.find((row) => row.includes("Glycol Pump")) ?? "",
      /1,000 Not shown 800 500 2,300 66%$/,
    );
  });

  it("names the hours with no rate in place of shares", () => {
    const rows = rowsOf(table(answerOf(unrated(), november())));
    assert.match(rows[0] ?? "", /Known Hours with no rate$/);
    assert.match(rows[1] ?? "", /^Known spend .* \$5,000 8 of 38 h$/);
    assert.ok(rows.some((row) => /None$/.test(row)));
  });

  it("draws a part with no price from another currency as just that", () => {
    const answer = answerOf([
      ...december(),
      posting("2026-12-20", "parts", 0, "Coupling", {
        currency: "EUR",
        no_cost: true,
        assets: [FAN],
        work_order: null,
      }),
    ]);
    const open = { by: "unpriced" } as const;
    const said = text(page(answer, {}, place({ open })));
    assert.match(said, /known so far/);
    assert.match(said, /1 part charge has no price/);
    assert.match(said, /€260 Freight is not in this total/);
    assert.match(said, /Charges with no rate or price, 1 to 28 Dec No price/);
    assert.match(said, /Coupling.*No price/);
    assert.doesNotMatch(said, /€0|Coupling is not|Coupling[^.]*Not in total/);
    const rows = rowsOf(table(answer, { open: { by: "asset", key: FAN.id } }));
    assert.match(rows[0] ?? "", /Known Parts with no price$/);
    assert.ok(rows.some((row) => /Exhaust Fan.* 1 part$/.test(row)));
    assert.ok(
      rows.some((row) => /Coupling.* No price$/.test(row)),
      rows.join(),
    );
  });
});

describe("what changed (#1730)", () => {
  const drawn = (answer: CostPageAnswer) => {
    const view = costPage(answer, place({ view: "change" }));
    assert.ok(view.moves && view.compared);
    const columns = changeColumns(view, 1090) ?? [];
    const shared = { moves: view.moves, open: null, onToggle: () => {} };
    return {
      wide:
        renderToStaticMarkup(
          createElement(Waterfall, {
            ...shared,
            head: (chart: unknown) => chart,
            columns: stepColumns(view.moves.steps.length, columns),
          }),
        ) +
        renderToStaticMarkup(
          createElement(ChangeTable, {
            ...shared,
            columns,
            compared: view.compared,
            dates: view.dates,
            panel: null,
          }),
        ),
      narrow: renderToStaticMarkup(
        createElement(ChangeLists, { ...shared, panel: null }),
      ),
    };
  };

  it("says the sample's steps, wide and narrow", () => {
    const { wide, narrow } = drawn(sample());
    for (const html of [wide, narrow])
      for (const words of ["+$1,300", "−$500", "+$100", "2,600 to 3,900"])
        assert.ok(text(html).includes(words), words);
    // Solid and outlined, not colour alone.
    assert.match(wide, /crp-block is-less/);
    assert.match(narrow, /crp-block is-less/);
  });

  it("never says spending fell when only the site's own money did", () => {
    const now = [
      posting("2026-12-08", "parts", 100, "Belt"),
      posting("2026-12-09", "services", 900, "Lift", {
        currency: "EUR",
      } as never),
    ];
    const before = [posting("2026-11-08", "parts", 150, "Belt")];
    for (const [a, b, said] of [
      [now, before, "$50 less in US dollars than"],
      [
        before.map((each) => ({ ...each, at: "2026-12-08T15:00:00.000Z" })),
        now.map((each) => ({
          ...each,
          at: each.at.replace("2026-12", "2026-11"),
        })),
        "$50 more in US dollars than",
      ],
    ] as const) {
      const html = text(page(answerOf([...a], [...b])));
      assert.ok(html.includes(said), html);
      assert.ok(html.includes("€900"), html);
      assert.doesNotMatch(html, /\$50 (less|more) than/);
    }
  });
});

describe("the Cost page's states (#1730)", () => {
  it("shows the headline, what is left out, and every choice it offers", () => {
    const html = text(page(sample()));
    assert.ok(html.includes("$5,400"));
    assert.ok(html.includes("$900 more in US dollars than 3 to 30 Nov"));
    assert.ok(html.includes("€260 Freight is not in this total."));
    assert.ok(html.includes("Show 6 charges and 1 return"));
    assert.ok(html.includes("All 38 h have a labour rate."));
  });

  it("compares nothing without labour, and says so", () => {
    const html = text(page(withoutLabour(), {}, place({ view: "change" })));
    assert.ok(html.includes("$3,500"));
    assert.doesNotMatch(html, /5,400|1,900|38 h|more than|less than/);
  });

  it("compares nothing for someone who may not know what has no rate", () => {
    const why =
      "Not compared with 3 to 30 Nov, because only an Admin can see whether every hour has a rate.";
    for (const answer of [blind(), blind(unrated()), olderBlind()])
      for (const view of ["spend", "change"] as const) {
        const html = text(page(answer, {}, place({ view, earlier: true })));
        assert.equal(html.split(why).length, 2, `${view} says it once`);
        assert.doesNotMatch(
          html,
          /Compared with|more than|less than|no rate|Show 3 to 30 Nov/,
        );
      }
    const whole = text(page(blind()));
    assert.ok(whole.includes("$5,400") && whole.includes("Freight"));
  });

  it("offers a retry, and keeps figures a refresh couldn't replace", () => {
    const failed = { failed: "unreachable" };
    assert.ok(text(page(null, failed)).includes("Try again"));
    const kept = text(page(sample(), failed));
    assert.ok(kept.includes("$5,400") && kept.includes("Try again"));
    // But never under dates they aren't for.
    assert.ok(
      !text(page(sample(), { ...failed, waiting: true })).includes("$5,400"),
    );
  });

  it("shows no figure once Hum refuses", () => {
    const html = text(page(null, { may: false, failed: "role_refused" }));
    assert.doesNotMatch(html, /\$/);
  });

  it("says nothing was spent", () => {
    assert.ok(
      text(page(answerOf([], []))).includes("Nothing"),
      text(page(answerOf([], []))),
    );
  });
});

describe("which figures the Cost page keeps (#1730)", () => {
  const value = sample();
  const last = { scope: "plant|ada", asked: "a", value, at: "x" };

  it("keeps the last ones while new dates are read", () => {
    assert.equal(
      costShown(undefined, last, { scope: "plant|ada", asked: "b" }, null),
      last,
    );
  });
  it("drops them for another reader, another site, or a refusal", () => {
    for (const [scope, failed] of [
      ["plant|sam", null],
      ["other|ada", null],
      ["plant|ada", "role_refused"],
    ] as const)
      assert.equal(
        costShown(undefined, last, { scope, asked: "b" }, failed),
        null,
      );
  });
});

describe("the Cost page's file (#1730)", () => {
  it("says what the page says, for the same reader", async () => {
    for (const answer of [
      sample(),
      withoutLabour(),
      blind(),
      olderBlind(),
      answerOf(unrated(), november()),
    ]) {
      const at = place();
      const view = costPage(answer, at);
      const csv = await costFile(answer, at).blob.text();
      const html = text(page(answer));
      for (const words of [view.total, ...view.leftOut.map((l) => l.text)]) {
        assert.ok(csv.includes(words.replaceAll('"', '""')), words);
        assert.ok(html.includes(words), words);
      }
      if (view.change) assert.ok(csv.includes(view.change), view.change);
      assert.equal(csv.includes("no rate"), html.includes("no rate"));
      assert.match(costPageFile(answer, at).name, /\.csv$/);
    }
  });
});

it("draws the phone's lists from the same view", () => {
  const view = costPage(sample(), place());
  const html = text(
    renderToStaticMarkup(
      createElement(SpendLists, {
        view,
        open: null,
        panel: null,
        onToggle: () => {},
      }),
    ),
  );
  assert.ok(html.includes("78% of spend"));
  assert.ok(html.includes("2,800 before"));
});

describe("Cost and Work in one tab's history", () => {
  const shell = readFileSync(
    new URL("../src/shell/Shell.tsx", import.meta.url),
    "utf8",
  );

  it("leaves a Work address for Work to read when Back goes past Cost", () => {
    assert.match(
      shell,
      /\} else if \(showsCost && !workReportLink\(window\.location\.search\)\)\s+(?:\/\/[^\n]*\s+)*setReportView\(costFrom\.current\);/,
    );
    assert.match(shell, /if \(landingElsewhere \|\| workLink\) return;/);
  });

  it("keeps Cost on screen when Work's listener hears the same Back", () => {
    assert.match(
      shell,
      /\} else if \(showsWork\.current\)\s+(?:\/\/[^\n]*\s+)*setReportView\(\(view\) => \(view === "work" \? "overview" : view\)\);/,
    );
  });
});
