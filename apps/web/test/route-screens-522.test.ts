import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { RouteDetail } from "@hum/session";
import ts from "typescript";
import {
  assetId,
  assets,
  LINE,
  locations,
  openOrder,
  outcome,
  ROUTE,
  routeDetail,
  routePm,
  SITE,
  step,
  stopBody,
  uuid,
} from "./routes-522-samples.ts";

// Routes on the real web screens (#522): the list, the page and the builder,
// rendered from `PmsPage` with a fake read state, as pm-screens-519 does.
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

// The page's Activity reads a store with no server copy; a static render reads
// the client one.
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
const { CurrentRoute } = await import("../src/pms/RoutePage.tsx");
const { createPmsApi } = await import("../src/pms-api.ts");
const { pmCapabilities, readPmRow, readRouteRow } = await import(
  "@hum/session"
);

// The builder reads the window's width; a static render has none.
let narrow = false;
Object.assign(globalThis, {
  window: {
    matchMedia: () => ({
      matches: narrow,
      addEventListener() {},
      removeEventListener() {},
    }),
  },
});

const timeZone = "America/Chicago";
const none = () => {};
const read = <T>(value: T | null, failed: string | null = null) => ({
  saved: value === null ? undefined : { value, at: "2026-12-12T15:00:00Z" },
  failed,
  busy: false,
  reload: none,
  put: none,
});

const LOCATION = { id: LINE, name: "Line 3", path: ["Packaging", "Line 3"] };
const routeRow = (more: Record<string, unknown> = {}) => {
  const row = readRouteRow({
    ...routePm(),
    location: LOCATION,
    stops: [stopBody(0), stopBody(1), stopBody(3)],
    open_work_order: null,
    last_outcome: null,
    ...more,
  });
  assert.ok(row);
  return row;
};
const assetPm = (n: number, asset: number, title: string) => {
  const row = readPmRow({
    ...routePm({
      id: uuid(200 + n),
      code: `PM-03${n}0`,
      kind: "asset",
      asset_id: assetId(asset),
      location_id: null,
      title,
    }),
    asset_name: assets[asset]?.name,
    asset_code: assets[asset]?.code,
    asset_state: assets[asset]?.state,
    open_work_order: null,
    last_outcome: null,
  });
  assert.ok(row);
  return row;
};

interface At {
  role?: string;
  online?: boolean;
  route?: RouteDetail;
  pms?: unknown[];
  routes?: unknown[] | null;
  routesFailed?: string;
  kind?: "all" | "asset" | "route";
  query?: string;
}

const text = (html: string) =>
  html
    // The spoken copy of a dotted line.
    .replace(/<span class="sr-only sr-spoken">[^<]*<\/span>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

function html(
  screen:
    | { kind: "list" | "new_route" }
    | { kind: "page" | "setup"; id: string; from?: "pm-compliance" },
  at: At = {},
): string {
  const pms = {
    api: createPmsApi(),
    siteId: SITE,
    online: at.online ?? true,
    may: pmCapabilities([(at.role ?? "Planner") as never], false),
    deny: none,
    screen,
    pmId: "id" in screen ? screen.id : "",
    openList: none,
    openStale: none,
    openPm: none,
    openSetup: none,
    openNewRoute: none,
    closeSetup: none,
    openVersions: none,
    openVersion: none,
    versions: read(null),
    version: read(null),
    afterSave: null,
    setAfterSave: none,
    query: at.query ?? "",
    setQuery: none,
    filter: "all",
    setFilter: none,
    kind: at.kind ?? "all",
    setKind: none,
    listScroll: { current: 0 },
    leftFrom: { current: null },
    list: read(at.pms ?? []),
    routes: read(
      at.routes === undefined ? [] : at.routes,
      at.routesFailed ?? null,
    ),
    route: at.route && { value: at.route, at: "2026-12-12T15:00:00Z" },
    detail: read(null),
    siteShare: 0.1,
    reloadShare: none,
    lookups: {
      assets,
      locations,
      subTypes: [],
      crews: [],
      assetsFailed: false,
      locationsFailed: false,
      workFailed: false,
    },
    reloadLookups: none,
    skipping: false,
    setSkipping: none,
    onSignedOut: none,
  };
  const pmMeters = {
    assetId: "",
    setAssetId: none,
    meters: {
      list: read(null),
      actions: { read: true, add: true, edit: true, record: true },
      task: null,
      showTask: none,
    },
  };
  return renderToStaticMarkup(
    createElement(PmsPage, {
      pms,
      pmMeters,
      siteName: "North plant",
      timeZone,
      notify: none,
      onOpenWorkOrder: none,
      onOpenAsset: none,
      onDirty: none,
      onBackToReport: none,
      // biome-ignore lint/suspicious/noExplicitAny: a fake of the hooks' state
    } as any),
  );
}

const show = (...args: Parameters<typeof html>) => text(html(...args));
const list = (at: At) => show({ kind: "list" }, at);
const page = (route: RouteDetail, at: At = {}) =>
  show({ kind: "page", id: ROUTE }, { ...at, route });
const edit = (route: RouteDetail, at: At = {}) =>
  show({ kind: "setup", id: ROUTE }, { ...at, route });

const lubricate = assetPm(1, 0, "Lubricate chain");
const inspect = assetPm(2, 4, "Inspect gearbox");

describe("routes in the PM list (#522)", () => {
  it("counts both kinds and puts Routes first", () => {
    const shown = list({
      pms: [lubricate, inspect],
      routes: [
        routeRow({
          open_work_order: openOrder,
          last_outcome: outcome(2, "late", ["on_time", "on_time", "late"]),
        }),
      ],
    });
    assert.match(shown, /North plant · 2 asset PMs · 1 route\b/);
    assert.match(shown, /Line 3 weekly walk PM-0210/);
    assert.match(shown, /Packaging › Line 3 · 3 checkpoints/);
    assert.match(shown, /Every 7 days/);
    assert.match(shown, /Mon 21 Dec/);
    assert.match(shown, /WO-2531 open · due Mon 14 Dec/);
    assert.match(shown, /2 of 3 on time 1 late/);
    assert.ok(
      shown.indexOf("Line 3 weekly walk") < shown.indexOf("Lubricate chain"),
    );
  });

  it("says at an asset's head that a route also covers it", () => {
    const other = routeRow({
      id: uuid(10),
      title: "Guards",
      stops: [stopBody(0)],
    });
    const two = list({ pms: [lubricate], routes: [routeRow(), other] });
    assert.match(two, /Also on 2 routes/);
    assert.match(
      list({ pms: [lubricate], routes: [routeRow()] }),
      /Also on 1 route\b/,
    );
    assert.doesNotMatch(
      list({ pms: [inspect], routes: [routeRow()] }),
      /Also on/,
    );
  });

  it("shows one kind at a time", () => {
    const both = { pms: [lubricate], routes: [routeRow()] };
    const routes = list({ ...both, kind: "route" });
    assert.match(routes, /Line 3 weekly walk/);
    assert.doesNotMatch(routes, /Lubricate chain/);
    const asset = list({ ...both, kind: "asset" });
    assert.match(asset, /Lubricate chain/);
    assert.doesNotMatch(asset, /Line 3 weekly walk/);
  });

  it("finds a route by its location, and keeps a query with no match", () => {
    const both = { pms: [lubricate], routes: [routeRow()] };
    const found = list({ ...both, query: "packaging" });
    assert.match(found, /Line 3 weekly walk/);
    const missed = list({ ...both, query: "boiler" });
    assert.match(missed, /Clear filters/);
    assert.doesNotMatch(missed, /Line 3 weekly walk|Lubricate chain/);
  });

  it("says there are no routes yet only under Routes when asset PMs exist", () => {
    assert.doesNotMatch(list({ pms: [lubricate] }), /No routes yet/);
    const routes = list({ pms: [lubricate], kind: "route" });
    assert.match(routes, /No routes yet/);
    assert.match(
      routes,
      /A route checks many assets in one location on one work order\./,
    );
  });

  it("keeps the asset PMs when routes can't load", () => {
    const shown = list({
      pms: [lubricate],
      routes: null,
      routesFailed: "server_error",
    });
    assert.match(shown, /Lubricate chain/);
    assert.match(shown, /Try again/);
    assert.doesNotMatch(shown, /No routes yet|0 routes/);
  });

  it("says why Routes alone is empty while the routes are missing", () => {
    const missing = { pms: [lubricate], routes: null, kind: "route" as const };
    const failed = list({ ...missing, routesFailed: "server_error" });
    assert.match(failed, /Couldn.t load routes Try again Clear filters/);
    const offline = list({ ...missing, online: false });
    assert.match(offline, /Routes aren.t saved on this device/);
    assert.match(offline, /Clear filters/);
    for (const shown of [failed, offline])
      assert.doesNotMatch(shown, /Asset or route|No routes yet|Try again.*Try/);
  });

  it("says a site with routes has no asset PMs, and offers the way back", () => {
    const shown = list({ routes: [routeRow()], kind: "asset" });
    assert.match(shown, /No asset PMs at this site/);
    assert.match(shown, /Clear filters/);
    const reader = list({
      routes: [routeRow()],
      kind: "asset",
      role: "Viewer",
    });
    assert.match(reader, /Clear filters/);
    assert.doesNotMatch(reader, /New PM/);
    assert.doesNotMatch(list({ kind: "asset" }), /Clear filters/);
  });

  it("offers New route to the roles that set one up, and to nobody offline", () => {
    const both = { pms: [lubricate], routes: [routeRow()] };
    for (const role of ["Planner", "Supervisor", "Manager", "Admin"])
      assert.match(list({ ...both, role }), /New route/, role);
    for (const role of ["Team lead", "Technician", "Viewer", "Storekeeper"])
      assert.doesNotMatch(list({ ...both, role }), /New route/, role);
    assert.doesNotMatch(list({ ...both, online: false }), /New route/);
    assert.doesNotMatch(list({ kind: "route", role: "Viewer" }), /New route/);
  });
});

describe("the route page (#522)", () => {
  it("opens from the PM id, with the caller never saying it is a route", () => {
    const shown = page(routeDetail());
    assert.match(shown, /Line 3 weekly walk PM-0210/);
    assert.match(
      shown,
      /Route · Packaging › Line 3 · 4 checkpoints · Every 7 days/,
    );
    assert.match(shown, /Walked in this order · one work order per cycle/);
  });

  it("leads back to the PM compliance report when it was opened there (#523)", () => {
    const from = "pm-compliance" as const;
    const route = routeDetail();
    const opened = show({ kind: "page", id: ROUTE, from }, { route });
    assert.match(opened, /^PM compliance Line 3 weekly walk/);
    assert.match(page(route), /^PMs Line 3 weekly walk/);
    const loading = show({ kind: "page", id: ROUTE, from });
    assert.match(loading, /^PM compliance/);
  });

  it("keeps due, open order and last outcome in one group, and the due day in the head of a one-column page", () => {
    const route = routeDetail({}, { open_work_order: openOrder });
    const head = (shown: string) =>
      shown.slice(0, shown.indexOf("Checkpoints"));
    const wide = page(route);
    assert.doesNotMatch(head(wide), /Next due/);
    assert.match(
      wide,
      /Due and last outcome Open work order .*Next due .*Last outcome .*Schedule Repeats /,
    );
    narrow = true;
    try {
      const shown = page(route);
      assert.match(head(shown), /Next due Mon 21 Dec/);
      for (const word of ["Open work order", "Last outcome"])
        assert.equal(shown.split(word).length, 2, word);
    } finally {
      narrow = false;
    }
  });

  it("counts the open order without what was left out", () => {
    const shown = page(routeDetail({}, { open_work_order: openOrder }));
    assert.match(shown, /Next due Mon 21 Dec/);
    assert.match(
      shown,
      /WO-2531 .*Due Mon 14 Dec Marco Vélez · 2 of 7 checkpoints done/,
    );
  });

  it("shows a paused asset's checkpoint in its place, as left out", () => {
    const shown = page(routeDetail());
    assert.match(shown, /2 steps · 1 reading/);
    assert.match(
      shown,
      /Case Sealer CS-4 1 step · asset is Out of service Left out · asset paused/,
    );
  });

  it("notes a retired asset with its date and drops its checkpoint", () => {
    const shown = page(
      routeDetail(
        {},
        {
          stops: [
            stopBody(0),
            stopBody(6, { retired_at: "2026-12-02T18:00:00.000Z" }),
          ],
        },
      ),
    );
    assert.match(
      shown,
      /Old Wrapper SW-9 was retired and dropped from this route\.? Wed 2 Dec/,
    );
    assert.match(shown, /· 1 checkpoint ·/);
  });

  it("says when nothing can come due because every asset is paused", () => {
    const shown = page(
      routeDetail(
        { next_due_on: null },
        {
          stops: [stopBody(3)],
          outcomes: [outcome(3, "paused", [], { work_order_code: "WO-2519" })],
        },
      ),
    );
    assert.match(shown, /No next due/);
    assert.match(shown, /Resumes when an asset is back in service/);
    assert.match(shown, /WO-2519 was cancelled/);
    assert.match(shown, /every asset on the route is paused/i);
    assert.match(shown, /No work order/);
    assert.doesNotMatch(shown, /Skip cycle/);
  });

  it("gives each cycle its count, and a skipped one who and why", () => {
    const shown = page(
      routeDetail(
        {},
        {
          outcomes: [
            outcome(3, "late", ["on_time", "early", "late"]),
            outcome(2, "skipped", [], {
              reason: "Line 3 down for the changeover",
              skipped_by_name: "Dana Reyes",
              work_order_id: null,
              work_order_code: null,
            }),
            outcome(1, "on_time", ["on_time", "on_time", "paused"]),
          ],
        },
      ),
    );
    assert.match(shown, /1 of 3 on time/);
    assert.match(shown, /1 early · 1 late, Palletizer PZ-1/);
    assert.match(
      shown,
      /Cycle skipped Dana Reyes · “Line 3 down for the changeover”/,
    );
    assert.match(shown, /2 of 2 on time 1 left out, asset paused/);
    assert.match(
      shown,
      /Due point Outcome Work order Mon 7 Dec 1 of 3 on time/,
      "the cycles are a table with today's columns",
    );
  });

  it("names each checkpoint's place beside its asset", () => {
    const stops = [
      stopBody(0, { place: { id: LINE, name: "Infeed end" } }),
      stopBody(1, { place: null }),
    ];
    const shown = page(routeDetail({}, { stops }));
    assert.match(shown, /Conveyor CV-3 1 step .*Infeed end 2 Air Compressor/);
    assert.equal(shown.split("Infeed end").length, 2);
  });

  it("says an open order is late once its window has closed", () => {
    const at = (
      due: string,
      progress = {},
      more: Record<string, unknown> = {},
    ) =>
      page(
        routeDetail(
          {},
          {
            open_work_order: {
              ...openOrder,
              pm_due_on: due,
              pm_tolerance_days: 1,
              progress: { ...openOrder.progress, ...progress },
            },
            ...more,
          },
        ),
      );
    const late = /WO-2531 .*Late · still open Due /;
    assert.match(at("2020-12-14"), late);
    assert.doesNotMatch(at("2099-12-14"), /still open/);
    // Every checkpoint is walked: nothing is late, whoever closes the order.
    assert.doesNotMatch(at("2020-12-14", { done: 7, to_do: 0 }), /still open/);
    // Every asset is paused, so its cycle waits.
    assert.doesNotMatch(
      at("2020-12-14", {}, { stops: [stopBody(3)] }),
      /still open/,
    );
  });

  it("shows four cycles, then offers the rest", () => {
    const outcomes = [6, 5, 4, 3, 2, 1].map((n) =>
      outcome(n, "on_time", ["on_time"]),
    );
    const shown = page(routeDetail({}, { outcomes }));
    assert.match(shown, /Show all 6 cycles/);
    assert.match(shown, /WO-2430/);
    assert.doesNotMatch(shown, /WO-2420/);
  });

  it("shows each role only what it may do", () => {
    const actions = (role: string, online = true) => {
      const shown = page(routeDetail(), { role, online });
      return ["Skip cycle", "Edit route", "Switch off"].filter((name) =>
        shown.includes(name),
      );
    };
    const all = ["Skip cycle", "Edit route", "Switch off"];
    assert.deepEqual(actions("Planner"), all);
    assert.deepEqual(actions("Supervisor"), all);
    assert.deepEqual(actions("Manager"), ["Edit route", "Switch off"]);
    assert.deepEqual(actions("Admin"), ["Edit route", "Switch off"]);
    assert.deepEqual(actions("Team lead"), ["Skip cycle"]);
    for (const role of ["Technician", "Viewer", "Storekeeper"])
      assert.deepEqual(actions(role), [], role);
    assert.deepEqual(actions("Planner", false), []);
  });
});

describe("the route builder (#522)", () => {
  it("opens a new route with its fields and an empty walk", () => {
    const shown = show({ kind: "new_route" });
    assert.match(
      shown,
      /One work order each cycle, with a checkpoint for each asset in this order\./,
    );
    for (const words of [
      "Name",
      "Location",
      "Repeats every",
      "Start date",
      "The first due date is one interval after this.",
      "Create work order",
      "More schedule and work order fields",
      "Add asset",
      "Save route",
    ])
      assert.ok(shown.includes(words), words);
    assert.doesNotMatch(shown, /Trigger|Parts/);
  });

  it("lists the walk with the ends' arrows off and the first checkpoint open", () => {
    const markup = html({ kind: "setup", id: ROUTE }, { route: routeDetail() });
    const shown = text(markup);
    assert.match(shown, /Checkpoint 1 of 4/);
    assert.match(shown, /From Packaging › Line 3/);
    assert.match(shown, /1 step · Left out · asset paused/);
    const off = (name: string) => {
      const [button] =
        markup.match(new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`)) ??
        [];
      assert.ok(button, name);
      return /disabled/.test(button);
    };
    assert.equal(off("Move Conveyor CV-3 up"), true);
    assert.equal(off("Move Conveyor CV-3 down"), false);
    assert.equal(off("Move Air Compressor AC-2 up"), false);
    assert.equal(off("Move Case Sealer CS-4 down"), true);
  });

  it("previews three due points and when their orders open", () => {
    assert.match(
      edit(routeDetail()),
      /Mon 21 Dec · Mon 28 Dec · Mon 4 Jan · work orders open on the Saturday before/i,
    );
  });

  it("opens the other fields by itself when one of them is set", () => {
    assert.doesNotMatch(edit(routeDetail()), /Estimated hours/);
    assert.match(edit(routeDetail({ estimated_hours: 2 })), /Estimated hours/);
  });

  it("keeps an open builder offline, but can't save it", () => {
    const markup = html(
      { kind: "setup", id: ROUTE },
      { route: routeDetail(), online: false },
    );
    assert.match(text(markup), /No connection · Connect to save this route/);
    const [save] = markup.match(/<button[^>]*type="submit"[^>]*>/) ?? [];
    assert.match(save ?? "", /disabled/);
  });

  it("folds a long walk on a narrow page and opens the checkpoint in place", () => {
    narrow = true;
    try {
      const shown = edit(
        routeDetail(
          {},
          {
            stops: [0, 1, 2, 3, 4].map((i) =>
              stopBody(i, { checklist: [step(`Check ${i}`)] }),
            ),
          },
        ),
      );
      assert.match(shown, /\d more checkpoints?/);
      assert.match(shown, /Check 0/);
    } finally {
      narrow = false;
    }
  });

  // The same recovery as an asset PM: the draft stays, and the saved one is
  // shown before a save can replace it.
  it("shows the route someone else saved, its schedule and walk, with a draft", () => {
    const shown = text(
      renderToStaticMarkup(
        createElement(CurrentRoute, {
          detail: routeDetail({ title: "Line 3 morning walk", lead_days: 4 }),
          today: "2026-12-12",
          timeZone,
          pms: {
            siteId: SITE,
            online: true,
            onSignedOut: none,
            lookups: null,
          },
        }),
      ),
    );
    assert.match(shown, /^Current route Line 3 morning walk Schedule/);
    assert.match(shown, /4 days before/);
    assert.match(shown, /Checkpoints/);
    for (const asset of routeDetail().pm.stops)
      assert.ok(shown.includes(String(asset.asset_name)));
  });
});
