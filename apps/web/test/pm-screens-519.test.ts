import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import type { OwnerDocuments } from "@hum/session";
import ts from "typescript";
import type { DocumentsFailure } from "../src/documents-api.ts";

// The #519 meter and combined PMs on the real web screens: list, page, setup
// and a saved version, rendered from `PmsPage` with a fake read state, as
// pm-meter-render.test.ts renders the pieces.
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
// The PM's page reads the window's width; a static render has none.
let oneColumn = false;
Object.assign(globalThis, {
  window: {
    matchMedia: () => ({
      matches: oneColumn,
      addEventListener() {},
      removeEventListener() {},
    }),
  },
});
const { renderToStaticMarkup } = await import("react-dom/server");
const { PmsPage } = await import("../src/pms/PmScreens.tsx");
const { SwitchDialog } = await import("../src/pms/PmSwitch.tsx");
const { pmDetailView } = await import("../src/pms-model.ts");
const { pmRowOf } = await import("../src/pm-state-model.ts");
const { createPmsApi } = await import("../src/pms-api.ts");
const { pmFirstProblem, pmRefusedMeterField, pmSnapshotMeter } = await import(
  "../src/pm-meter-model.ts"
);
const { cycleHappenedText, pointFormat, provenancePoints, snapshotMeterRows } =
  await import("../src/pm-meter-copy.ts");
const session = await import("@hum/session");
const samples = await import("./pm-meter-519-samples.ts");
const {
  ASSET,
  ORDER,
  PM,
  SITE,
  meterOnlyRow,
  motorStarts,
  pmRow,
  runHours,
  timeZone,
} = samples;

type Row = ReturnType<typeof pmRow>;
type Screen =
  | { kind: "list" }
  | { kind: "page"; id: string }
  | { kind: "setup"; id: string | null }
  | { kind: "version"; id: string; number: number };

const noop = () => {};
const read = <T>(value: T | null) => ({
  saved: value === null ? undefined : { value, at: "2026-12-08T15:00:00Z" },
  failed: null,
  busy: false,
  reload: noop,
  put: noop,
});

const asset = {
  id: ASSET,
  name: "Air compressor 2",
  code: "AC-02",
  state: "in_service",
  location_id: null,
  location_name: "Utility room",
};

/** A time-only PM, as main shows it. */
const timeRow = (extra: Partial<Row> = {}) =>
  pmRow({
    meter_id: null,
    meter_interval: null,
    start_reading: null,
    meter_lead_percent: undefined,
    meter: null,
    triggers: null,
    opens_at: null,
    ...extra,
  });

const meterOrder = {
  id: ORDER,
  code: "WO-0412",
  status: "scheduled" as const,
  cycle_index: 1,
  version: 1,
  on_time_from: null,
  on_time_through: null,
  group_key: null,
  due_on: null,
  due_reading: 14_520,
  tolerance_reading: 50,
  reading_from: 14_470,
  reading_through: 14_570,
};

const metered = {
  id: "f0000000-0000-4000-8000-000000000001",
  pm_id: PM,
  cycle_index: 0,
  due_on: null,
  ended_on: "2026-11-14",
  outcome: "on_time" as const,
  reason: null,
  work_order_id: "e0000000-0000-4000-8000-000000000009",
  work_order_code: "WO-0377",
  due_reading: 14_000,
  ended_reading: 14_020,
  governing: "meter" as const,
  time_share: 0.62,
  meter_share: 1,
  time_interval_days: 90,
  meter_interval: 500,
  meter_unit: "hr",
};

function detailOf(pm: Row, more: Record<string, unknown> = {}) {
  return {
    pm,
    version: {
      id: "v1",
      number: 1,
      created_at: "2026-11-14T15:00:00Z",
      created_by_name: "Dana Reyes",
    },
    instructions: [],
    outcomes: [],
    open: null,
    meter_note: null,
    ai_drafted: null,
    linked_procedures: [],
    ...more,
  };
}

function snapshotOf(pm: Row) {
  return {
    title: pm.title,
    sub_type_id: null,
    mode: pm.mode,
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    checklist: [],
    parts: [],
    instructions: [],
    interval_days: pm.interval_days,
    start_on: pm.start_on,
    lead_days: pm.lead_days,
    meter_id: pm.meter_id ?? null,
    meter_interval: pm.meter_interval ?? null,
    start_reading: pm.start_reading ?? null,
    meter_lead_percent: pm.meter_lead_percent ?? null,
  };
}

function render(
  screen: Screen,
  at: {
    list?: Row[];
    detail?: ReturnType<typeof detailOf>;
    snapshot?: ReturnType<typeof snapshotOf>;
    meters?: (typeof runHours)[];
  } = {},
) {
  const pms = {
    api: createPmsApi(),
    siteId: SITE,
    online: true,
    may: {
      read: true,
      build: true,
      skip: true,
      editTolerance: true,
      apply: true,
      templates: true,
    },
    screen,
    openList: noop,
    openPm: noop,
    openSetup: noop,
    closeSetup: noop,
    openVersions: noop,
    openVersion: noop,
    versions: read(null),
    version: read(
      at.snapshot
        ? {
            id: "v1",
            number: 1,
            created_at: "2026-11-14T15:00:00Z",
            created_by: null,
            created_by_name: "Dana Reyes",
            snapshot: at.snapshot,
          }
        : null,
    ),
    afterSave: null,
    setAfterSave: noop,
    query: "",
    setQuery: noop,
    filter: "all",
    setFilter: noop,
    listScroll: { current: 0 },
    leftFrom: { current: null },
    kind: "all",
    setKind: noop,
    openNewRoute: noop,
    pmId: "id" in screen ? (screen.id ?? "") : "",
    list: read(at.list ?? null),
    routes: read([]),
    route: undefined,
    detail: read(at.detail ?? null),
    siteShare: 0.1,
    reloadShare: noop,
    lookups: { assets: [asset], subTypes: [], crews: [] },
    reloadLookups: noop,
    skipping: false,
    setSkipping: noop,
    onSignedOut: noop,
  };
  const pmMeters = {
    assetId: at.meters ? ASSET : "",
    setAssetId: noop,
    meters: {
      list: read(at.meters ?? null),
      actions: { read: true, add: true, edit: true, record: true },
      task: null,
      showTask: noop,
    },
  };
  const html = renderToStaticMarkup(
    createElement(PmsPage, {
      pms,
      pmMeters,
      siteName: "North plant",
      timeZone,
      notify: noop,
      onOpenWorkOrder: noop,
      onOpenAsset: noop,
      onDirty: noop,
      // biome-ignore lint/suspicious/noExplicitAny: a fake of the hooks' state
    } as any),
  );
  return text(html);
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

describe("PM list with meter triggers (#519)", () => {
  it("shows a combined PM's both intervals and a meter-only PM's reading", () => {
    const shown = render(
      { kind: "list" },
      {
        list: [
          pmRow(),
          meterOnlyRow({
            id: "c0000000-0000-4000-8000-000000000002",
            code: "PM-0216",
            title: "Grease motor bearings",
          }),
        ],
      },
    );
    assert.match(shown, /90 days or 500 hr/);
    assert.match(shown, /Grease motor bearings/);
    assert.match(shown, /14,520 hr/);
  });

  it("reads a time-only PM as before", () => {
    const shown = render({ kind: "list" }, { list: [timeRow()] });
    assert.match(shown, /Every 90 days/);
    assert.doesNotMatch(shown, / hr\b/);
  });
});

describe("PM page with meter triggers (#519)", () => {
  it("orders a combined PM's due points with a Likely first chip", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(pmRow()) },
    );
    assert.match(shown, /Likely first/);
    assert.match(shown, /14,520 hr/);
    const meterAt = shown.indexOf("14,520 hr");
    const timeAt = shown.indexOf("12 Feb");
    assert.ok(meterAt >= 0 && timeAt > meterAt, shown);
  });

  it("names when the next order opens, under None, with no order open", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(meterOnlyRow()) },
    );
    assert.match(shown, /No open work order Opens at a confirmed 14,470 hr/);
  });

  it("shows no Opens at without the server's opens_at", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(meterOnlyRow({ opens_at: null })) },
    );
    assert.doesNotMatch(shown, /Opens at/);
  });

  it("shows a meter-only order open, and no Opens at", () => {
    const shown = render(
      { kind: "page", id: PM },
      {
        detail: detailOf(meterOnlyRow({ open_due_reading: 14_520 }), {
          open: meterOrder,
        }),
      },
    );
    assert.match(shown, /WO-0412/);
    assert.match(shown, /14,470–14,570 hr/);
    assert.doesNotMatch(shown, /Opens at/);
  });

  it("says an open order is late when the server does", () => {
    const shown = (open: object, pm: Partial<Row> = {}) =>
      render(
        { kind: "page", id: PM },
        { detail: detailOf(meterOnlyRow(pm), { open }) },
      );
    const late = { ...meterOrder, late: true };
    assert.match(shown(late), /WO-0412 .*Late · still open/);
    assert.doesNotMatch(shown({ ...late, late: false }), /still open/);
    // The page never works it out: a later edit can change the PM's intervals,
    // not the ones its order was raised with.
    assert.doesNotMatch(
      shown({ ...meterOrder, reading_through: 14_279 }),
      /still open/,
    );
    assert.doesNotMatch(
      shown(late, { state: "paused" }),
      /still open/,
      "a paused asset's cycle waits",
    );
  });

  it("with an order open, a combined PM's next due is a date on the time grid and no meter point", () => {
    // The server sends no meter facts while a fixed combined PM's order is open.
    const pm = pmRow({
      open_due_on: "2027-02-12",
      open_due_reading: 14_520,
      triggers: { ...samples.bothTriggers, meter: null, likely_first: null },
    });
    const shown = render(
      { kind: "page", id: PM },
      {
        detail: detailOf(pm, {
          open: { ...meterOrder, due_on: "2027-02-12" },
        }),
      },
    );
    const next = shown.slice(
      shown.indexOf("Next due"),
      shown.indexOf("Open work order"),
    );
    assert.doesNotMatch(next, /Likely first/);
    assert.doesNotMatch(next, /\bhr\b/);
    assert.match(next, /12 Feb 2027/);
  });

  it("says why a floating or ended meter PM has no next due point", () => {
    const next = (html: string) =>
      html.slice(html.indexOf("Next due"), html.indexOf("Open work order"));
    const floating = meterOnlyRow({
      mode: "floating",
      next_due_reading: null,
      open_due_reading: 14_520,
      triggers: null,
    });
    const page = { kind: "page", id: PM } as const;
    assert.match(
      next(render(page, { detail: detailOf(floating, { open: meterOrder }) })),
      /After completion/,
    );
    const ended = render(page, {
      detail: detailOf(meterOnlyRow({ state: "ended", triggers: null })),
    });
    assert.match(next(ended), /No more cycles/);
    assert.match(ended.slice(0, ended.indexOf("PM contents")), / Ended /);
    assert.match(
      render({ kind: "list" }, { list: [floating] }),
      /After completion/,
    );
  });

  it("keeps due, open order and last outcome together, and the next due point in the head of a one-column page", () => {
    const page = { kind: "page", id: PM } as const;
    const detail = detailOf(pmRow(), { outcomes: [metered] });
    const head = (shown: string) =>
      shown.slice(0, shown.indexOf("PM contents"));
    const wide = render(page, { detail });
    assert.doesNotMatch(head(wide), /Next due/);
    assert.match(
      wide,
      /Due and last outcome Next due .*Open work order .*Last outcome .*Schedule and work defaults /,
    );
    oneColumn = true;
    try {
      const narrow = render(page, { detail });
      assert.match(head(narrow), /Next due 14,520 hr /);
      assert.equal(narrow.split("Open work order").length, 2);
    } finally {
      oneColumn = false;
    }
  });

  it("names both intervals in the head, and says No outcome yet as the figure", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(pmRow(), { outcomes: [] }) },
    );
    const head = shown.slice(0, shown.indexOf("PM contents"));
    assert.match(head, / Every 90 days or 500 hr /);
    assert.match(shown, /Last outcome No outcome yet Schedule /);
  });

  it("says why there is no forecast and gives no chip", () => {
    const pm = meterOnlyRow({
      triggers: {
        time: null,
        meter: {
          ...samples.meterFacts,
          forecast: { kind: "no_forecast", reason: "no_readings" },
        },
        likely_first: null,
        same_day: false,
      },
    });
    const shown = render({ kind: "page", id: PM }, { detail: detailOf(pm) });
    assert.doesNotMatch(shown, /Likely first/);
    assert.match(shown, /14,520 hr/);
  });

  it("shows a cycle ended at a reading, and the trigger that governed", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(pmRow(), { outcomes: [metered] }) },
    );
    const today = session.siteToday(new Date(), timeZone);
    const governed = session.pmGovernedText(metered, pointFormat(today, "hr"));
    assert.ok(governed);
    assert.ok(shown.includes(text(governed)), shown);
    assert.ok(
      shown.includes(text(cycleHappenedText(metered, today, "hr"))),
      shown,
    );
    assert.match(shown, /14,020 hr/);
  });

  it("keeps an old cycle's unit after the PM moves to another meter", () => {
    const old = { ...metered, meter_unit: "km" };
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(pmRow(), { outcomes: [old] }) },
    );
    assert.match(shown, /14,000 km/);
    assert.match(shown, /14,020 km/);
    assert.match(shown, /% of 500 km/);
    assert.doesNotMatch(shown, /14,000 hr|at 14,020 hr|% of 500 hr/);
  });

  it("leads Last outcome with the failed steps of a completed cycle (#1059)", () => {
    const ran = { ...metered, outcome: "late", ended_on: "2026-11-03" };
    const cell = (outcome: object) => {
      const shown = render(
        { kind: "page", id: PM },
        { detail: detailOf(pmRow(), { outcomes: [outcome] }) },
      );
      const from = shown.indexOf("Last outcome");
      return shown.slice(from, from + 220);
    };
    const failed = cell({ ...ran, failed_steps: 3 });
    assert.match(failed, /^Last outcome Complete with 3 failed steps Late · /);
    assert.match(failed, /Tue 3 Nov 2026 at 14,020 hr/);
    assert.match(failed, /governed: /);
    assert.equal(cell({ ...ran, failed_steps: 0 }), cell(ran));
    assert.doesNotMatch(cell(ran), /failed step/);
    const skipped = { ...ran, outcome: "skipped", reason: "Line down" };
    assert.equal(cell({ ...skipped, failed_steps: 1 }), cell(skipped));
  });

  it("titles a meter-only PM's skip by its reading", () => {
    const pm = meterOnlyRow({ next_due_reading: 14_520 });
    const view = { pm, open: null, last: null, state: "on" };
    // biome-ignore lint/suspicious/noExplicitAny: the page's view, as built
    const target = session.pmRowSkipTarget(view as any, null);
    assert.ok(target);
    const title = session.pmSkipTitle(target, {
      day: (iso: string) => iso,
      days: (n: number) => `${n} days`,
      reading: (v: number) => `${v.toLocaleString("en")} hr`,
    });
    assert.match(title ?? "", /14,520 hr/);
    const shown = render({ kind: "page", id: PM }, { detail: detailOf(pm) });
    assert.match(shown, /Skip cycle/);
  });

  it("reads a time-only PM as before: no meter words", () => {
    const shown = render(
      { kind: "page", id: PM },
      { detail: detailOf(timeRow()) },
    );
    assert.doesNotMatch(shown, /Likely first|Opens at|Meter|\bhr\b/);
    assert.match(shown, /Trigger Time interval Interval 90 days/);
  });
});

describe("PM setup with meter triggers (#519)", () => {
  it("opens a combined PM on the Whichever comes first card with both blocks", () => {
    const shown = render(
      { kind: "setup", id: PM },
      { detail: detailOf(pmRow()), meters: [runHours, motorStarts] },
    );
    assert.match(shown, /Time/);
    assert.match(shown, /Meter reading/);
    assert.match(shown, /Whichever comes first/);
    assert.match(shown, /Run hours/);
    assert.match(shown, /Meter lead %/);
  });

  it("offers Add meter when the asset has no meter", () => {
    const shown = render(
      { kind: "setup", id: PM },
      { detail: detailOf(meterOnlyRow()), meters: [] },
    );
    assert.match(shown, /Add meter/);
  });

  it("shows the meter block loading until the asset's meters arrive", () => {
    const shown = render(
      { kind: "setup", id: PM },
      { detail: detailOf(meterOnlyRow()) },
    );
    assert.doesNotMatch(shown, /Add meter/);
  });

  it("keeps the time PM's setup apart from its trigger cards", () => {
    const shown = render(
      { kind: "setup", id: PM },
      { detail: detailOf(timeRow()), meters: [runHours] },
    );
    assert.match(shown, /Whichever comes first/);
    assert.doesNotMatch(shown, /Meter lead/);
  });
});

describe("PM version with a meter trigger (#519)", () => {
  it("shows a meter-only version's stored trigger, start reading and lead", () => {
    const pm = meterOnlyRow({ start_reading: 13_520 });
    const shown = render(
      { kind: "version", id: PM, number: 1 },
      {
        detail: detailOf(meterOnlyRow()),
        snapshot: snapshotOf(pm),
      },
    );
    assert.match(shown, /Meter reading/);
    assert.match(shown, /Run hours · every 500 hr/);
    assert.match(shown, /13,520 hr/);
    assert.doesNotMatch(shown, /14,020/);
    assert.match(shown, /10%/);
    assert.doesNotMatch(shown, /Every 90 days|Start date/);
  });

  it("shows a combined version's both triggers", () => {
    const shown = render(
      { kind: "version", id: PM, number: 1 },
      { detail: detailOf(pmRow()), snapshot: snapshotOf(pmRow()) },
    );
    assert.match(shown, /Whichever comes first/);
    assert.match(shown, /90 days/);
    assert.match(shown, /Run hours · every 500 hr/);
    assert.match(shown, /14,020 hr/);
    assert.match(shown, /7 days · 10%/);
  });

  it("names a meter the PM no longer uses from the asset's meters", () => {
    const shown = render(
      { kind: "version", id: PM, number: 1 },
      {
        detail: detailOf(timeRow()),
        snapshot: snapshotOf(meterOnlyRow({ meter_id: samples.STARTS })),
        meters: [runHours, motorStarts],
      },
    );
    assert.match(shown, /Motor starts · every 500 starts/);
  });

  it("with no name for the meter, shows the numbers and no unit", () => {
    const shown = render(
      { kind: "version", id: PM, number: 1 },
      {
        detail: detailOf(timeRow()),
        snapshot: snapshotOf(meterOnlyRow({ meter_id: samples.STARTS })),
      },
    );
    assert.match(shown, /Every 500\b/);
    assert.doesNotMatch(shown, /Motor starts|Run hours|\bhr\b/);
  });

  it("shows a time-only version as before", () => {
    const shown = render(
      { kind: "version", id: PM, number: 1 },
      { detail: detailOf(timeRow()), snapshot: snapshotOf(timeRow()) },
    );
    assert.match(shown, /Time/);
    assert.match(shown, /90 days/);
    assert.match(shown, /Start date/);
    assert.doesNotMatch(shown, /Meter|\bhr\b/);
  });
});

describe("#519 wiring helpers", () => {
  it("names a version's meter from the PM, else the asset's meters, else nothing", () => {
    assert.deepEqual(pmSnapshotMeter(samples.RUN_HOURS, pmRow(), undefined), {
      name: "Run hours",
      unit: "hr",
    });
    assert.deepEqual(
      pmSnapshotMeter(samples.STARTS, pmRow(), [runHours, motorStarts]),
      { name: "Motor starts", unit: "starts" },
    );
    assert.equal(pmSnapshotMeter(samples.STARTS, pmRow(), undefined), null);
    assert.equal(pmSnapshotMeter(null, pmRow(), [runHours]), null);
  });

  it("gives no meter rows for a time-only version", () => {
    assert.equal(snapshotMeterRows(snapshotOf(timeRow()), null), null);
  });

  it("finds the meter field a server refusal names", () => {
    assert.equal(
      pmRefusedMeterField({ kind: "field", field: "meter_interval" }),
      "meter_interval",
    );
    assert.equal(pmRefusedMeterField({ kind: "field", field: "title" }), null);
    assert.equal(pmRefusedMeterField(null), null);
  });

  it("focuses the title first, as the form reads", () => {
    const draft = {
      ...session.newPmDraft("2026-12-08"),
      trigger: "meter" as const,
    };
    const check = session.checkPmDraft(draft, {
      today: "2026-12-08",
      siteShare: 0.1,
      meters: [],
    });
    assert.equal(pmFirstProblem(check, "meter"), "title");
  });

  it("words a cycle ended at a reading by the reading", () => {
    const words = cycleHappenedText(metered, "2026-12-08", "hr");
    assert.match(words, /14,020 hr/);
  });

  it("saves a meter-only PM with the meter values only", async () => {
    const sent: { url: string; body: unknown }[] = [];
    const api = createPmsApi(async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(
        JSON.stringify({ error: "invalid", field: "meter_interval" }),
        {
          status: 422,
          headers: { "content-type": "application/json" },
        },
      );
    });
    const draft = session.pmDraftOf(meterOnlyRow());
    const result = await api.save(
      SITE,
      PM,
      session.pmSaveBody(draft, { editTolerance: false }),
    );
    const body = sent[0]?.body as Record<string, unknown>;
    assert.equal(body.meter_id, samples.RUN_HOURS);
    assert.equal(body.meter_interval, 500);
    assert.equal(body.interval_days, null);
    assert.equal(body.start_on, null);
    assert.equal(result.ok, false);
    assert.ok(!result.ok && "field" in result.error);
    assert.equal(
      pmRefusedMeterField({ kind: "field", field: result.error.field }),
      "meter_interval",
    );
  });
});

describe("a generated work order's due point and window (#519)", () => {
  const open = (extra: Record<string, unknown>) => {
    const order = session.readPmRowOpenOrder({
      id: ORDER,
      code: "WO-1240",
      status: "scheduled",
      pm_cycle_index: 1,
      pm_version: 2,
      ...extra,
    });
    assert.ok(order);
    return { pmId: PM, code: null, title: null, unit: "hr", order };
  };
  const reading = { pm_due_reading: 14_520, pm_tolerance_reading: 50 };
  const dates = { pm_due_on: "2027-02-12", pm_tolerance_days: 9 };

  it("shows a meter-only order's reading and its window", () => {
    assert.deepEqual(provenancePoints(open(reading)), {
      due: "14,520 hr",
      window: "14,470–14,570 hr",
    });
  });

  it("shows a combined order's reading and date", () => {
    const both = provenancePoints(open({ ...reading, ...dates }));
    assert.equal(both.due, "14,520 hr or 12 Feb 2027");
    assert.match(both.window ?? "", /^14,470–14,570 hr or 3.*21 Feb 2027$/);
  });

  it("shows a time-only order's dates as before", () => {
    const time = provenancePoints({ ...open(dates), unit: null });
    assert.equal(time.due, "12 Feb 2027");
    assert.match(time.window ?? "", /^3.*21 Feb 2027$/);
  });
});

describe("a meter or combined PM that is paused or switched (#519 with #520)", () => {
  const paused = { asset_state: "out_of_service", state: "paused" } as const;
  const bothOrder = {
    ...meterOrder,
    due_on: "2027-02-12",
    on_time_from: "2027-02-03",
    on_time_through: "2027-02-21",
  };
  const off = (detail: ReturnType<typeof detailOf>) =>
    text(
      renderToStaticMarkup(
        createElement(SwitchDialog, {
          move: "off",
          view: pmDetailView(detail),
          today: "2026-12-08",
          online: true,
          send: noop,
          read: noop,
          onDone: noop,
          onRead: noop,
          onLeft: noop,
          onOpenWorkOrder: noop,
          onClose: noop,
          // biome-ignore lint/suspicious/noExplicitAny: no write is sent
        } as any),
      ),
    );

  it("flags the open order of a paused meter-only PM, with its reading", () => {
    const shown = render(
      { kind: "page", id: PM },
      {
        detail: detailOf(
          meterOnlyRow({ ...paused, open_due_reading: 14_520 }),
          {
            open: meterOrder,
          },
        ),
      },
    );
    assert.match(shown, /Planner flag · WO-0412 stays open/);
    assert.match(shown, /Due at 14,520 hr|14,520 hr/);
  });

  it("names the due reading in the switch-off dialog, and both points when both are set", () => {
    assert.match(
      off(detailOf(meterOnlyRow(), { open: meterOrder })),
      /WO-0412 stays open · Scheduled · Due 14,520 hr/,
    );
    assert.match(
      off(detailOf(pmRow(), { open: bothOrder })),
      /WO-0412 stays open · Scheduled · Due 14,520 hr or 12 Feb/,
    );
  });

  it("puts a switched or raised meter PM back in the list with its order's reading", () => {
    const row = pmRowOf(detailOf(meterOnlyRow(), { open: meterOrder }));
    assert.equal(row.open_work_order?.due_reading, 14_520);
    assert.equal(row.open_work_order?.reading_from, 14_470);
  });
});

describe("PM safety approval after a lost reply (#1484)", () => {
  const issued = {
    id: "pdf",
    number: 2,
    digest: "read",
    approval: { by_name: "Sample Supervisor" },
  };
  const failure = { error: "server_error", status: 504 } as const;

  async function attempt(state: unknown, error: DocumentsFailure = failure) {
    const { approvePmInstruction } = await import("../src/pms/PmContents.tsx");
    const calls: string[] = [];
    const outcome = await approvePmInstruction(
      {
        async approveOnPm(id, digest) {
          calls.push(`approve ${id} ${digest}`);
          return { ok: false, error };
        },
      },
      "pdf",
      "read",
      async () => {
        calls.push("read");
        return state
          ? ({
              instructions: [{ state }],
            } as OwnerDocuments<"pm">)
          : undefined;
      },
      () => calls.push("refresh PM"),
    );
    return { outcome, calls };
  }

  it("confirms the exact approved PDF once, even with a newer version waiting", async () => {
    for (const error of [failure, { error: "no_connection" } as const]) {
      assert.deepEqual(
        await attempt(
          { kind: "issued", issued, waiting: { version_id: "later" } },
          error,
        ),
        {
          outcome: "approved",
          calls: ["approve pdf read", "read", "refresh PM"],
        },
      );
    }
  });

  it("keeps the retry when a refused PDF is still waiting", async () => {
    const error = { error: "server_error", status: 500 } as const;
    assert.deepEqual(
      await attempt(
        {
          kind: "issued",
          issued: { ...issued, id: "original" },
          waiting: { version_id: "pdf" },
        },
        error,
      ),
      { outcome: error, calls: ["approve pdf read", "read"] },
    );
  });

  it("refreshes the PM without claiming approval on an inconclusive read", async () => {
    for (const state of [
      undefined,
      { kind: "issued", issued: { ...issued, id: "another" } },
      { kind: "issued", issued: { ...issued, digest: "different" } },
      { kind: "issued", issued: { ...issued, approval: null } },
    ]) {
      assert.deepEqual(await attempt(state), {
        outcome: "unknown",
        calls: ["approve pdf read", "read", "refresh PM"],
      });
    }
  });
});
