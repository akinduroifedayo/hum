import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ReportPeriod } from "@hum/session/report-period";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";

// Read before a mount brings a document, which react-aria would take for a browser.
const { ReportsOverview } = await import(
  "../src/reports/overview/ReportsOverview.tsx"
);

type Answer = { status: number; body: unknown };
interface Asked {
  url: URL;
  answer: (reply: Answer) => void;
}

const SITE = "site-1";
const AS_OF = "2026-12-30T18:00:00.000Z";
const real = globalThis.fetch;
let asked: Asked[] = [];
let turned = 0;
let asOf = AS_OF;
/** The dates of each save, as sent. */
let savedDates: unknown[] = [];

beforeEach(() => {
  asked = [];
  asOf = AS_OF;
  savedDates = [];
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const url = new URL(input, "http://hum.test");
    const now = (body: unknown) =>
      Promise.resolve(new Response(JSON.stringify(body)));
    if (url.pathname.endsWith("/backlog"))
      return now({
        site_id: SITE,
        as_of: asOf,
        state: "available",
        orders: [],
        definition: "",
        limits: { count: null, hours: null },
      });
    if (url.pathname.endsWith("/report-overview-views"))
      return now({ views: [] });
    if (url.pathname.includes("/report-overview-views/")) {
      const { name, settings } = JSON.parse(String(init?.body));
      turned += 1;
      savedDates.push([
        JSON.parse(url.searchParams.get("period") ?? "null"),
        settings.compare,
      ]);
      return now({
        id: "v1",
        name,
        revision: turned,
        settings,
        period: JSON.parse(url.searchParams.get("period") ?? "null"),
      });
    }
    if (url.pathname.endsWith("/history"))
      return new Promise<Response>(() => {});
    return new Promise<Response>((resolve) =>
      asked.push({
        url,
        answer: ({ status, body }) =>
          resolve(new Response(JSON.stringify(body), { status })),
      }),
    );
  }) as typeof fetch;
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = real;
});

const counts = (on_time: number, late: number) => ({
  on_time,
  early: 0,
  late,
  overdue: 0,
  skipped: 0,
  paused: 0,
  switched_off: 0,
});
/** `due` tells one period's answer from another's. */
function summary({ url }: Asked, on_time: number, late: number): Answer {
  const due = on_time + late;
  const get = (name: string) => url.searchParams.get(name) ?? "";
  return {
    status: 200,
    body: {
      range: { from: get("from"), to: get("to"), today: "2026-12-30" },
      site: {
        due,
        left_out: 0,
        rate: due === 0 ? null : Math.round((100 * on_time) / due),
        counts: counts(on_time, late),
        shares: { on_time: 0, early: 0, late: 0, overdue: 0, skipped: 0 },
        target: null,
        state: "no_target_set",
        more_on_time_needed: null,
      },
      crews: [],
      assets: [],
      switched_off: { pms: 0, cycles: 0, list: [] },
      assets_with_cycles: 0,
      definition: { metric: "", target: null, route: "" },
    },
  };
}

const weeks: ReportPeriod = { kind: "rolling", days: 84 };
const today: ReportPeriod = { kind: "rolling", days: 1 };
const month: ReportPeriod = { kind: "to_date", unit: "month" };

async function opened() {
  const { useReportsOverview } = await import(
    "../src/reports/overview/useReportsOverview.ts"
  );
  const page = mount(useReportsOverview as never, {
    siteId: SITE,
    timeZone: "America/Chicago",
    may: true,
    active: true,
    online: true,
    onSignedOut: () => {},
  });
  const now = () => page.tree() as ReturnType<typeof useReportsOverview>;
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      now();
      await new Promise((done) => setImmediate(done));
    }
    return now();
  };
  const choose = async (period: ReportPeriod) => {
    now().chooseDates({ period, compare: true });
    return settle();
  };
  const latest = (path = "/pm-compliance") => {
    const found = asked.filter(({ url }) => url.pathname.endsWith(path)).at(-1);
    assert.ok(found, `${path} was asked for`);
    return found;
  };
  await settle();
  return { now, settle, choose, latest };
}

/** The dates on screen, and what stands under them. */
const shown = ({ dates, pm }: { dates: unknown; pm: { value: unknown } }) => [
  (dates as { current: { from: string } }).current.from,
  (pm.value as { range: { from: string } } | null)?.range.from ?? null,
];

describe("PM figures under the dates they were counted for", () => {
  it("never shows the last period's while the new one is slow", async () => {
    const page = await opened();
    await page.choose(weeks);
    page.latest().answer(summary(page.latest(), 1, 1));
    assert.deepEqual(shown(await page.settle()), ["2026-10-08", "2026-10-08"]);

    const slow = await page.choose(today);
    assert.deepEqual(shown(slow), ["2026-12-30", null]);
    assert.equal(slow.pm.waiting, true);
    assert.equal(slow.pm.comparison, null);
    page.latest().answer(summary(page.latest(), 0, 0));
    assert.deepEqual(shown(await page.settle()), ["2026-12-30", "2026-12-30"]);

    // Dates already read come back at once, with their own figures.
    assert.deepEqual(shown(await page.choose(weeks)), [
      "2026-10-08",
      "2026-10-08",
    ]);
  });

  it("keeps a late reply to its own dates through rapid switches", async () => {
    const page = await opened();
    await page.choose(weeks);
    const first = page.latest();
    await page.choose(month);
    const second = page.latest();
    await page.choose(today);
    first.answer(summary(first, 1, 1));
    assert.deepEqual(shown(await page.settle()), ["2026-12-30", null]);
    page.latest().answer(summary(page.latest(), 0, 0));
    second.answer(summary(second, 3, 0));
    assert.deepEqual(shown(await page.settle()), ["2026-12-30", "2026-12-30"]);
  });

  it("shows no figure when the new period fails", async () => {
    const page = await opened();
    page.latest().answer(summary(page.latest(), 1, 1));
    await page.settle();
    await page.choose(today);
    page.latest().answer({ status: 500, body: {} });
    const failed = await page.settle();
    assert.deepEqual(shown(failed), ["2026-12-30", null]);
    assert.equal(failed.pm.waiting, false);
    assert.equal(failed.pm.failed, "server_error");
  });

  it("holds the listed cycles and an asset's figures to the same rule", async () => {
    const page = await opened();
    page.now().show({ ...page.now().view, records: "pm" });
    await page.settle();
    page.latest().answer(summary(page.latest(), 1, 1));
    page.latest("/cycles").answer({
      status: 200,
      body: {
        range: { from: "2026-12-01", to: "2026-12-30", today: "2026-12-30" },
        definition: { metric: "", target: null, route: "" },
        target: null,
        cycles: [],
      },
    });
    assert.ok((await page.settle()).cycles.value);
    const { view } = page.now();
    page.now().show({
      ...view,
      backlog: {
        ...view.backlog,
        filters: { ...view.backlog.filters, asset: "asset-1" },
      },
    });
    const filtered = await page.settle();
    assert.equal(filtered.pm.value, null);
    assert.equal(filtered.cycles.value, null);
    assert.equal(filtered.cycles.waiting, true);
  });
});

const textOf = (tree: unknown): string =>
  typeof tree === "string"
    ? tree
    : Array.isArray(tree)
      ? tree.map(textOf).join("")
      : tree && typeof tree === "object" && "props" in tree
        ? textOf((tree as Drawn).props.children)
        : "";

describe("saved dates that haven't started at the site", () => {
  const browser = globalThis as { window?: unknown };
  afterEach(() => {
    Reflect.deleteProperty(browser, "window");
  });

  const coming: ReportPeriod = {
    kind: "fixed",
    from: "2027-01-05",
    to: "2027-01-09",
  };

  /** The period button, its menu and the comparison, as the page draws them. */
  async function filters(report: unknown) {
    // The page only listens on it.
    browser.window = { addEventListener() {}, removeEventListener() {} };
    const inside = (tree: unknown, name: string): Drawn => {
      const found = elements(tree).find((each) => nameOf(each) === name);
      assert.ok(found, `${name} is drawn`);
      return found;
    };
    const draw = ({ type, props }: Drawn) => mount(type, props).tree();
    const row = draw(
      inside(
        mount(ReportsOverview as never, {
          report,
          siteName: "Example Bottling",
          timeZone: "America/Chicago",
        }).tree(),
        "Filters",
      ),
    );
    const menu = draw(inside(row, "OverviewPeriodMenu"));
    const items = elements(menu).filter((each) => nameOf(each) === "MenuItem");
    const [marked] = inside(menu, "Menu").props.selectedKeys;
    return {
      button: textOf(inside(menu, "button")),
      marked: textOf(items.find(({ props }) => props.id === marked)),
      pick: (words: string) =>
        items.find((item) => textOf(item) === words)?.props.onAction(),
      compare: (value: string) => inside(row, "Choice").props.onChange(value),
    };
  }
  const said = async (report: unknown) => {
    const { button, marked } = await filters(report);
    return [button, marked];
  };

  it("names and marks the period its figures cover, and keeps the saved one", async () => {
    const page = await opened();
    const report = await page.choose(coming);
    assert.deepEqual(shown(report), ["2026-12-01", null]);
    assert.deepEqual(await said(report), ["Last 30 days", "Last 30 days"]);
    // A reply for it lands under the same words.
    page.latest().answer(summary(page.latest(), 1, 1));
    const read = await page.settle();
    assert.deepEqual(shown(read), ["2026-12-01", "2026-12-01"]);
    assert.deepEqual(await said(read), ["Last 30 days", "Last 30 days"]);
    assert.deepEqual(read.settings.period, coming);

    (await filters(read)).compare("");
    const alone = await page.settle();
    assert.deepEqual(await said(alone), ["Last 30 days", "Last 30 days"]);
    assert.deepEqual(savedDates, [
      [coming, true],
      [coming, false],
    ]);
  });

  it("takes the saved dates up on their first day", async () => {
    const page = await opened();
    await page.choose(coming);
    asOf = "2027-01-05T18:00:00.000Z";
    page.now().retry();
    const report = await page.settle();
    assert.equal(shown(report)[0], "2027-01-05");
    assert.deepEqual(await said(report), [
      "5 Jan to 9 Jan 2027",
      "Choose dates",
    ]);
  });

  it("says the saved choice while there are no figures to name", async () => {
    const page = await opened();
    const report = await page.choose(coming);
    assert.deepEqual(await said({ ...report, backlog: null, dates: null }), [
      "5 Jan to 9 Jan 2027",
      "Choose dates",
    ]);
  });

  it("keeps the words of dates that have started, and saves a new choice", async () => {
    const page = await opened();
    const partial = await page.choose({
      kind: "fixed",
      from: "2026-12-28",
      to: "2027-01-05",
    });
    assert.deepEqual(await said(partial), [
      "28 Dec 2026 to 5 Jan 2027",
      "Choose dates",
    ]);
    (await filters(await page.choose(coming))).pick("Last 30 days");
    const chosen = await page.settle();
    assert.deepEqual(chosen.settings.period, { kind: "rolling", days: 30 });
    assert.deepEqual(savedDates.at(-1), [{ kind: "rolling", days: 30 }, true]);
  });
});
