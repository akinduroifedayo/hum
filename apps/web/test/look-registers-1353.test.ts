import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import ts from "typescript";

// What the new look changes in a row's markup (#1353): a row that cuts long
// words carries them whole, and a column that leaves stays in the row's name.
// With the switch off each row stays as it was.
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

const pmList = (routes: unknown[] = []) =>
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
        list: read([pm]),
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
  item: "Conveyor bearing · 2 each",
};
const purchaseRow = () =>
  renderToStaticMarkup(createElement(PurchaseRowLines, purchase));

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
        mostOpen: 2,
        tabIndex: 0,
        onFocus: noop,
        onDirect: noop,
      },
      // biome-ignore lint/suspicious/noExplicitAny: only the fields a row reads
    } as any),
  );

const lookNext = () =>
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: { dataset: { look: "next" } },
      addEventListener: noop,
    },
  });

const openButton = (html: string) =>
  html.match(/<button[^>]*class="pm-row-open"[^>]*>/)?.[0] ?? "";

describe("register rows in the new look", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "document");
  });

  it("gives a PM row its whole title only with the switch on", () => {
    const off = openButton(pmList());
    assert.ok(off);
    assert.doesNotMatch(off, /title=/);
    lookNext();
    assert.match(openButton(pmList()), new RegExp(`title="${pm.title}`));
  });

  it("keeps a PM's interval and last outcome in its name when the columns leave", () => {
    const off = pmList();
    assert.doesNotMatch(off, /pm-row-interval-line|pm-row-last-said/);
    assert.match(off, /class="pm-muted" title="No outcome yet"/);
    lookNext();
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
    assert.doesNotMatch(pmList([route]), /pm-row-last-said/);
    lookNext();
    // One for the PM and one for the route.
    assert.equal(pmList([route]).match(/pm-row-last-said/g)?.length, 2);
  });

  it("puts a purchase on two lines, with every fact in its title", () => {
    const off = purchaseRow();
    assert.equal(purchaseRowTitle(purchase), undefined);
    assert.equal(off.match(/class="parts-result-meta"/g)?.length, 2);
    assert.doesNotMatch(off, /purchase-item/);
    lookNext();
    const on = purchaseRow();
    assert.equal(on.match(/class="parts-result-meta"/g)?.length, 1);
    assert.match(
      on,
      /<span class="parts-result-name">Northwind Bearings<\/span><span class="parts-result-avail">84\.00 USD</,
    );
    assert.match(on, /purchase-item">.*Conveyor bearing · 2 each · A-04</);
    for (const fact of ["PO-0012", "84.00 USD", purchase.item, "A-04"])
      assert.ok(purchaseRowTitle(purchase)?.includes(fact), fact);
  });

  it("keeps an asset's type and criticality in its name when the columns leave", () => {
    assert.doesNotMatch(assetRow(), /register-type-said|register-crit-said/);
    lookNext();
    const button = assetRow().match(
      /<button[^>]*class="loc-open"[\s\S]*?<\/button>/,
    )?.[0];
    assert.match(button ?? "", /register-type-said">Packer</);
    assert.match(button ?? "", /register-crit-said">Not scored</);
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

  it("drops the PM list's phone filter button only with the switch on", () => {
    assert.match(pmList(), /route-filter-toggle/);
    lookNext();
    assert.doesNotMatch(pmList(), /route-filter-toggle/);
    assert.match(pmList(), /pm-filter is-open/);
  });
});
