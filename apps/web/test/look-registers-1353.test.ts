import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import ts from "typescript";
import { cssRules } from "./css-rules.ts";

// A row's markup (#1353): a row that cuts long words carries them whole, and a
// column that leaves stays in the row's name.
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

// A static render reads the client copy of each store.
const react = createRequire(import.meta.url)("react");
const store = react.useSyncExternalStore;
react.useSyncExternalStore = (
  subscribe: unknown,
  get: () => unknown,
  server?: () => unknown,
) => store(subscribe, get, server ?? get);
const { createElement } = react;
const { renderToStaticMarkup } = await import("react-dom/server");
const { PmsPage } = await import("../src/pms/PmScreens.tsx");
const { createPmsApi } = await import("../src/pms-api.ts");
const { PurchaseRowLines, purchaseRowTitle } = await import(
  "../src/LivePurchases.tsx"
);
const { FilterFold } = await import("../src/shell/FilterFold.tsx");
const { AssetRowView } = await import("../src/locations/AssetPage.tsx");
const { InlineChange } = await import("../src/audit/AuditEntry.tsx");
const { readRouteRow } = await import("@hum/session");
const { SITE, pmRow, timeZone } = await import("./pm-meter-519-samples.ts");
const { LINE, routePm, stopBody } = await import("./routes-522-samples.ts");

const noop = () => {};
const read = <T>(value: T | null) => ({
  saved: value === null ? undefined : { value, at: "2026-12-08T15:00:00Z" },
  failed: null,
  busy: false,
  reload: noop,
  put: noop,
});

const pm = pmRow({ title: "Change the compressor oil and both filters" });

const pmList = (routes: unknown[] = [], rows = [pm]) =>
  renderToStaticMarkup(
    createElement(PmsPage, {
      pms: {
        api: createPmsApi(),
        siteId: SITE,
        online: true,
        may: { read: true },
        screen: { kind: "list" },
        openPm: noop,
        openSetup: noop,
        query: "",
        setQuery: noop,
        filter: "all",
        setFilter: noop,
        listScroll: { current: 0 },
        leftFrom: { current: null },
        kind: "all",
        setKind: noop,
        openNewRoute: noop,
        pmId: "",
        list: read(rows),
        routes: read(routes),
        detail: read(null),
        versions: read(null),
        version: read(null),
        lookups: { assets: [], subTypes: [], crews: [] },
        onSignedOut: noop,
      },
      pmMeters: { assetId: "", meters: { list: read(null) } },
      siteName: "North plant",
      timeZone,
      notify: noop,
      onOpenWorkOrder: noop,
      onOpenAsset: noop,
      onDirty: noop,
      // biome-ignore lint/suspicious/noExplicitAny: a fake of the hooks' state
    } as any),
  );

const route = readRouteRow({
  ...routePm(),
  location: { id: LINE, name: "Line 3", path: ["Packaging", "Line 3"] },
  stops: [stopBody(0), stopBody(1)],
  open_work_order: null,
  last_outcome: null,
});

const purchase = {
  code: "PO-0012",
  vendor: "Northwind Bearings",
  total: "84.00 USD",
  status: "pending" as const,
  bin: "A-04",
  part: "Conveyor bearing",
  item: "Conveyor bearing · 2 each",
};
const purchaseRow = (kind = "request") =>
  renderToStaticMarkup(createElement(PurchaseRowLines, { kind, ...purchase }));

const assetRow = () =>
  renderToStaticMarkup(
    createElement(AssetRowView, {
      row: {
        id: "a0000000-0000-4000-8000-000000000001",
        site_id: SITE,
        code: "AST-0300",
        name: "Case packer",
        state: "in_service",
        criticality: null,
        open_work_count: 2,
      },
      type: { id: "t1", name: "Packer" },
      lane: false,
      childrenBelow: 0,
      onOpen: noop,
      register: {
        counts: true,
        tabIndex: 0,
        onFocus: noop,
        onDirect: noop,
      },
      // biome-ignore lint/suspicious/noExplicitAny: only the fields a row reads
    } as any),
  );

const auditLine = (more = 0) =>
  renderToStaticMarkup(
    createElement(InlineChange, {
      entry: {
        kind: "PMs",
        fields: [
          { name: "Next due", before: "2026-12-25", after: "2027-01-24" },
          ...["Lead days", "Crew"]
            .slice(0, more)
            .map((name) => ({ name, before: null, after: "1" })),
        ],
        // biome-ignore lint/suspicious/noExplicitAny: only the fields a line reads
      } as any,
    }),
  );

const openButton = (html: string) =>
  html.match(/<button[^>]*class="pm-row-open"[^>]*>/)?.[0] ?? "";

/** What each child of the first element with this class shows, in order. */
function shown(html: string, className: string): string[] {
  const from = html.search(new RegExp(`<span class="${className}"`));
  assert.notEqual(from, -1, className);
  const parts: string[] = [];
  let depth = 0;
  let hidden = 0;
  for (const [, tag, text] of html.slice(from).matchAll(/(<[^>]+>)|([^<]+)/g)) {
    if (tag?.startsWith("</")) {
      if (depth === hidden) hidden = 0;
      if (--depth === 0) break;
    } else if (tag) {
      if (++depth === 2) parts.push("");
      if (tag.includes("sr-only")) hidden = depth;
    } else if (!hidden) {
      if (depth === 1) parts.push(text ?? "");
      else parts.push((parts.pop() ?? "") + (text ?? ""));
    }
  }
  return parts;
}

describe("register rows", () => {
  it("gives a PM row its whole title", () => {
    assert.match(openButton(pmList()), new RegExp(`title="${pm.title}`));
  });

  it("gives a PM row its whole title without a mouse", () => {
    const row = pmList().match(
      /<button[^>]*class="pm-row-open"[\s\S]*?<\/button>/,
    )?.[0];
    assert.ok(row);
    assert.ok(row.includes(`<span class="pm-row-title">${pm.title}</span>`));
    assert.doesNotMatch(row, /aria-label=/);
  });

  it("keeps each of a PM's notes whole", () => {
    const paused = pmRow({
      asset_state: "out_of_service",
      state: "paused",
      switched_off: true,
    });
    assert.deepEqual(shown(pmList([], [paused]), "pm-row-notes"), [
      "Out of service",
      " · Imported switched off for review",
    ]);
  });

  it("says what a PM search finds in words that fit a phone", () => {
    const search = pmList().match(
      /<label class="tray-filter pm-search">.*?<\/label>/,
    )?.[0];
    assert.match(search ?? "", /placeholder="Search PMs"/);
    assert.match(search ?? "", /sr-only">Search PMs and routes</);
  });

  it("keeps a PM's interval and last outcome in its name when the columns leave", () => {
    const on = pmList();
    const interval = on.match(/<td class="pm-row-interval[^>]*>([^<]+)</)?.[1];
    assert.ok(interval);
    assert.ok(
      on.includes(`<span class="pm-row-interval-line">${interval}</span>`),
    );
    assert.match(on, /pm-row-last-said">[^<]*No outcome yet<\/span>/);
    assert.doesNotMatch(on, /class="pm-muted" title="No outcome yet"/);
  });

  it("keeps a route's last outcome in its name", () => {
    assert.ok(route);
    // One for the PM and one for the route.
    assert.equal(pmList([route]).match(/pm-row-last-said/g)?.length, 2);
  });

  it("puts a purchase on two lines, with every fact in its title", () => {
    const on = purchaseRow();
    assert.equal(on.match(/class="parts-result-meta"/g)?.length, 1);
    assert.match(
      on,
      /<span class="parts-result-name">Northwind Bearings<\/span><span class="parts-result-avail">84\.00 USD</,
    );
    assert.deepEqual(shown(on, "purchase-item"), [
      "Conveyor bearing",
      " · 2 each",
      " · A-04",
    ]);
    for (const fact of ["PO-0012", "84.00 USD", purchase.item, "A-04"])
      assert.ok(purchaseRowTitle(purchase)?.includes(fact), fact);
  });

  it("starts a purchase with its type icon, hidden from its name", () => {
    const icon = (kind: string) =>
      purchaseRow(kind).match(/^<svg[^>]*aria-hidden="true".*?<\/svg>/)?.[0];
    assert.ok(icon("request"));
    assert.ok(icon("order"));
    assert.notEqual(icon("request"), icon("order"));
  });

  it("keeps an asset's type and criticality in its name when the columns leave", () => {
    const button = assetRow().match(
      /<button[^>]*class="loc-open"[\s\S]*?<\/button>/,
    )?.[0];
    assert.match(button ?? "", /register-type-said">Packer</);
    assert.match(button ?? "", /register-crit-said">Not scored</);
  });

  it("says Not scored in words alone in the criticality column", () => {
    const cell = assetRow().match(
      /<td class="asset-col-crit">[\s\S]*?<\/td>/,
    )?.[0];
    assert.match(cell ?? "", />Not scored</);
    assert.doesNotMatch(cell ?? "", /<svg/);
  });

  it("draws no picture on an empty PM list", () => {
    const empty = pmList([], []);
    assert.match(empty, /pm-empty/);
    assert.doesNotMatch(empty, /state-plate|state-tile/);
  });

  // What a page never shows is left out of it, not drawn and then hidden.
  it("hides no picture or icon at every width", () => {
    const hidden = ["assets", "audit", "people", "pms"].flatMap((sheet) =>
      cssRules(readFileSync(new URL(`${sheet}.css`, src), "utf8"))
        .filter(
          (rule) =>
            rule.within.length === 0 &&
            rule.declarations.some(
              ([name, value]) => name === "display" && value === "none",
            ),
        )
        .flatMap((rule) => rule.selectors)
        .filter((one) => /\bsvg$|state-(plate|tile)|source-tile/.test(one)),
    );
    assert.deepEqual(hidden, []);
  });

  it("keeps an audit line's arrow with its new value, apart from the old one", () => {
    assert.deepEqual(shown(auditLine(), "audit-inline-line"), [
      "2026-12-25",
      " → 2027-01-24",
    ]);
  });

  it("counts an audit line's other fields apart from their first name", () => {
    assert.deepEqual(shown(auditLine(2), "audit-inline-more"), [
      "+2 more fields",
      " · Lead days",
    ]);
    assert.doesNotMatch(auditLine(), /audit-inline-more/);
  });

  it("folds filters behind one button that counts them", () => {
    const fold = (folded: boolean, on: number) =>
      renderToStaticMarkup(
        createElement(FilterFold, {
          kind: "filter",
          folded,
          on,
          children: createElement("select", { key: "state" }),
        }),
      );
    assert.equal(fold(false, 2), "<select></select>");
    assert.match(fold(true, 2), /aria-expanded="false".*Filter · 2</);
    assert.match(fold(true, 0), />Filter(<|$)/);
    assert.doesNotMatch(fold(true, 2), /<select/);
  });
});

describe("a register's edges", () => {
  const rules = [
    "asset-record",
    "locations",
    "assets",
    "register",
    "parts-catalogue",
    "pms",
  ].flatMap((sheet) =>
    cssRules(readFileSync(new URL(`${sheet}.css`, src), "utf8")),
  );
  const set = (selector: string, name: string) =>
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .flatMap((rule) => rule.declarations)
      .filter(([property]) => property === name)
      .map(([, value]) => value);

  it("starts and ends every register's words on one side", () => {
    const table =
      ":is( .register .wo-table, .asset-register .asset-table, .pm-list-sheet .pm-table )";
    for (const [edge, padding] of [
      [":first-child", "padding-inline-start"],
      [":last-child", "padding-inline-end"],
    ] as const)
      assert.deepEqual(set(`${table} :is(th, td)${edge}`, padding), [
        "var(--gutter)",
      ]);
    // Assets fills the page, so it takes the page's sides. PMs is a panel.
    assert.deepEqual(set(".loc-sheet", "--gutter"), [
      "var(--space-page)",
      "var(--space-lg)",
    ]);
    assert.deepEqual(set(".pm-list-sheet", "--gutter"), ["var(--space-lg)"]);
  });

  it("widens the PMs panel with its table, so no column is cut off", () => {
    assert.deepEqual(set(".pm-list-sheet .pm-table-wrap", "min-width"), [
      "min-content",
    ]);
  });

  it("draws one line over a table, not two under an asset panel's head", () => {
    assert.deepEqual(set(".loc-table", "border-block-start"), [
      "1px solid var(--border-hairline)",
    ]);
    assert.deepEqual(set(".asset-page .loc-table", "border-block-start"), [
      "0",
    ]);
  });

  // Spoken words are placed on their own. Without this they pass a cut line's
  // end and the page scrolls sideways to words nobody sees.
  for (const line of [
    ".loc-open span",
    ".parts-result-meta > :is(.parts-result-bin, .purchase-item)",
  ])
    it(`holds the spoken words of a cut line: ${line}`, () => {
      assert.ok(set(line, "position").includes("relative"));
    });
});

describe("a register row's small facts", () => {
  const rules = ["assets", "audit", "parts-catalogue", "routes"].flatMap(
    (sheet) => cssRules(readFileSync(new URL(`${sheet}.css`, src), "utf8")),
  );
  const style = (line: string) =>
    Object.fromEntries(
      rules
        .filter((rule) => rule.selectors.some((one) => one.endsWith(line)))
        .flatMap((rule) => rule.declarations),
    );

  // A line one row high that wraps: what doesn't fit goes to the next line, out
  // of sight. The filler as high as the line lets the first fact wrap too.
  for (const [what, line] of [
    ["an asset's children", ".asset-register .asset-child-meta"],
    [
      "a person's role and an audit line's other fields",
      ":is(.audit-who > .audit-muted, .audit-inline-more)",
    ],
    [
      "a part's bin and a purchase's part, amount and bin",
      ":is(.parts-result-bin, .purchase-item)",
    ],
    ["a PM's notes", ".pm-row:not(.route-row) .pm-row-notes"],
  ] as const)
    it(`shows each whole or not at all: ${what}`, () => {
      const drawn = style(line);
      assert.equal(drawn["flex-wrap"], "wrap");
      assert.equal(drawn.height, "18px");
      const filler = line.includes("parts-result-bin")
        ? ".parts-result-bin::before"
        : `${line}::before`;
      assert.equal(style(filler).height, "100%");
    });
});
