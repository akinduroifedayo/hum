import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type {
  PmComplianceCyclesAnswer,
  PmCycleOutcome,
  PmRecoveryAnswer,
} from "@hum/session";
import * as session from "@hum/session";
import { phoneType } from "@hum/tokens";
import type { Answer } from "../src/auth/api.ts";
import { chartCard } from "../src/charts/plot.ts";
import type { ComplianceError } from "../src/pm-compliance/api.ts";
import { complianceCache } from "../src/pm-compliance/cache.ts";
import * as copy from "../src/pm-compliance/copy.ts";
import * as model from "../src/pm-compliance/model.ts";
import type { ComplianceReportProps } from "../src/pm-compliance/PmComplianceScreens";
import * as pageModel from "../src/pm-compliance/page-model.ts";
import { complianceStore } from "../src/pm-compliance/store.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// The #523 phone report drawn over its real store, with the API answering as
// the server does: `due` asks for no outcome, so left-out cycles come too.

const { PM_COMPLIANCE_START } = model;

const cycle = (
  outcome: PmCycleOutcome,
  over: Record<string, unknown> = {},
) => ({
  pm: {
    id: `pm-${outcome}`,
    number: "PM-0121",
    name: `Service ${outcome}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: { id: "as1", name: "Case Sealer CS-3", code: "CS-3" },
  crew: { id: "c1", name: "Packaging crew" },
  cycle: 1,
  due_on: "2026-11-20",
  due_reading: null,
  on: "2026-11-20",
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
  ...over,
});

const route = (asset: string) =>
  cycle("on_time", {
    pm: {
      id: "route",
      number: "PM-0300",
      name: "Compressor round",
      kind: "route",
      mode: "fixed",
    },
    asset: { id: asset, name: `Air Compressor ${asset}`, code: asset },
    done_on: "2026-11-20",
  });

const range = { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" };
const definition = { metric: "Metric words.", target: null, route: "Route." };
const everyCycle = session.parsePmComplianceCyclesAnswer({
  range,
  definition,
  cycles: [
    route("AC-1"),
    route("AC-2"),
    cycle("late", { done_on: "2026-11-24", still_open: true }),
    cycle("paused"),
    cycle("switched_off"),
  ],
});

const totals = {
  due: 3,
  left_out: 2,
  rate: 67,
  counts: {
    on_time: 2,
    early: 0,
    late: 1,
    overdue: 0,
    skipped: 0,
    paused: 1,
    switched_off: 1,
  },
  shares: { on_time: 67, early: 0, late: 33, overdue: 0, skipped: 0 },
};
const report = session.parsePmComplianceAnswer({
  range,
  site: {
    ...totals,
    target: null,
    state: "no_target_set",
    more_on_time_needed: null,
  },
  crews: [{ crew: { id: "c1", name: "Packaging crew" }, ...totals }],
  assets: [],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 0,
  definition,
});

const recovery = session.parsePmRecoveryAnswer({
  today: "2026-12-12",
  rows: [
    {
      pm: { id: "pm-dated", number: "PM-0121", name: "Inspect seals" },
      work_order: { id: "a", number: "WO-a" },
      window: {
        kind: "time",
        due_on: "2026-12-03",
        from: "2026-12-02",
        through: "2026-12-04",
      },
      status: "late",
      missing_reading: false,
    },
    {
      pm: { id: "pm-metered", number: "PM-0122", name: "Change oil" },
      work_order: { id: "b", number: "WO-b" },
      window: {
        kind: "meter",
        due: 1500,
        from: 1450,
        through: 1550,
        reading: null,
        unit: "hr",
      },
      status: null,
      missing_reading: true,
    },
  ],
});

type Reply<T> = Answer<T, ComplianceError>;
const refused = { kind: "refused", error: { error: "not_found" } } as const;

function phone() {
  const saved = new Map<string, string>();
  const cache = complianceCache(
    {
      get: (key) => saved.get(key) ?? null,
      set: (key, value) => void saved.set(key, value),
      clear: () => saved.clear(),
    },
    { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
  );
  const replies = {
    summary: { kind: "ok", value: report } as Reply<typeof report>,
    cycles: {
      kind: "ok",
      value: everyCycle,
    } as Reply<PmComplianceCyclesAnswer>,
    recovery: { kind: "ok", value: recovery } as Reply<PmRecoveryAnswer>,
  };
  const store = complianceStore({
    api: {
      summary: async () => replies.summary,
      cycles: async () => replies.cycles,
      recovery: async () => replies.recovery,
    },
    cache,
    now: () => 1,
    onLost: () => assert.fail("no session ends here"),
  });
  return { store, replies, saved };
}

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const parts = [
  "Chip",
  "DateField",
  "EmptyBlock",
  "FieldGroup",
  "FormSheet",
  "ChoiceField",
  "SearchField",
  "InfoRow",
  "Layer",
  "LoadFailedNote",
  "MetaLine",
  "Note",
  "OptionSheet",
  "PeriodComparison",
  "ActionButton",
  "PrimaryButton",
  "PushedPage",
  "SecondaryAction",
  "Section",
  "Segments",
  "SkeletonBars",
  "SkeletonRows",
  "TextAction",
];
const extra = {
  ...Object.fromEntries(
    ["Svg", "Defs", "Pattern", "Path", "Rect"].map((name) => [
      name,
      stub(name),
    ]),
  ),
  iconSize: { small: 16 },
  t,
  useBottomInset: () => 24,
  ...session,
  ...copy,
  ...model,
  ...pageModel,
  PM_SCOPE: ["asset", "location"],
  PM_WITHIN: ["crew", "plan"],
  dueKey: (...of: unknown[]) => JSON.stringify(of),
  LEFT_OUT: ["paused", "switched_off"],
  noStore: { subscribe: () => () => {}, version: () => 0 },
  chartCard,
  fieldBox: () => ({}),
  usePad: () => ({}),
  useSyncExternalStore: (_: unknown, version: () => number) => version(),
  ...Object.fromEntries(parts.map((name) => [name, stub(name)])),
};
const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced" } as never,
};

const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);

const said = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.type === "HumText")
    .map((p) => p.props.children)
    .filter((words) => typeof words === "string");

/** The state in place of what didn't load, top to bottom. */
function failedLoad(drawn: Drawn) {
  const pages = drawn.parts.filter((p) => p.path.endsWith("/LoadFailed"));
  assert.equal(pages.length, 1);
  const at = `${pages[0]?.path}>`;
  const inside = drawn.parts.filter((p) => p.path.startsWith(at));
  const button = named({ ...drawn, parts: inside }, "ActionButton")[0];
  return {
    words: [
      ...said({ ...drawn, parts: inside }),
      ...(button ? [button.label] : []),
    ],
    icons: inside.filter((p) => p.type === "Icon").map((p) => p.props.name),
    retry: () => {
      assert.ok(button);
      (button.onPress as () => void)();
    },
  };
}

function opened(
  store: ReturnType<typeof phone>["store"],
  online = true,
  platform: World["platform"] = "ios",
  more: Record<string, unknown> = {},
  onOpenPm: ComplianceReportProps["onOpenPm"] = () => {},
  orderLinks: ComplianceReportProps["orderLinks"] = null,
  planning: ComplianceReportProps["planning"] = null,
  back = { label: "Home", onPress: () => {} },
  recoveryPlan: ComplianceReportProps["recoveryPlan"] = undefined,
  ask: ComplianceReportProps["ask"] = null,
  opening: ComplianceReportProps["opening"] = null,
  over: Partial<ComplianceReportProps> = {},
) {
  const m = mount(
    { ...world, platform },
    "pm-compliance/PmComplianceScreens.tsx",
    "PmComplianceReport",
    { ...extra, ...more },
    [
      "reports/ReportParts.tsx",
      "pm-compliance/PmPageCards.tsx",
      "pm-compliance/PmPageLists.tsx",
      "pm-compliance/PmPageParts.tsx",
    ],
  );
  const props = {
    store,
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    online,
    covered: false,
    backLabel: back.label,
    onClose: back.onPress,
    onOpenPm,
    orderLinks,
    planning,
    recoveryPlan,
    ask,
    opening,
    ...over,
  };
  return async (now = online) => {
    props.online = now;
    m.show(() => props);
    await new Promise((done) => setImmediate(done));
    const drawn = m.show(() => props).at(-1);
    assert.ok(drawn);
    return drawn;
  };
}

type Show = (online?: boolean) => Promise<Drawn>;
const tap = (part: Record<string, unknown> | undefined, what: string) => {
  assert.ok(typeof part?.onPress === "function", what);
  part.onPress();
};
/** Opens one of `More on due work`. */
const openMore = async (show: Show, more: pageModel.PmMore) =>
  tap(
    named(await show(), "MoreRow").find((p) => p.more === more),
    more,
  );
const openRow = (drawn: Drawn, label: string) =>
  tap(
    named(drawn, "InfoRow").find((p) => p.label === label),
    label,
  );
const openDue = async (show: Show) => {
  await openMore(show, "cycles");
  openRow(await show(), copy.cyclesTitle("due"));
};
const openCrew = async (show: Show) => {
  await openMore(show, "crew");
  openRow(await show(), "Packaging crew");
};
/** What the head's `More` offers; picks one when named. */
const headMore = async (show: Show, pick?: string) => {
  const { trailing } = named(await show(), "PushedPage")[0] ?? {};
  const row = trailing as { props: { children: unknown[] } };
  const more = row.props.children.flat().at(-1);
  tap((more as { props: Record<string, unknown> }).props, "More");
  const sheet = named(await show(), "OptionSheet")[0];
  assert.ok(typeof sheet?.onPick === "function");
  if (pick) sheet.onPick(pick);
  return (sheet.options as { id: string }[]).map(({ id }) => id);
};
/** A control over the numbers, by what it opens. */
const picker = (drawn: Drawn, label: string) =>
  named(drawn, "PmPicker").find((p) =>
    String(p.spoken ?? p.label).startsWith(label),
  );
const openRecovery = (show: Show) => headMore(show, "attention");
const dueCards = (drawn: Drawn) => named(drawn, "PmDueCard").length;
const dueScope = { number: "due", group: { kind: "site" } } as const;
const loadBoth = async (store: ReturnType<typeof phone>["store"]) => {
  await store.loadSummary(PM_COMPLIANCE_START);
  await store.loadCycles(PM_COMPLIANCE_START, dueScope);
};

describe("the PM compliance report on a phone", () => {
  it("offers Ask Hum once on the report and on every page over it", async () => {
    for (const open of [openDue, openCrew, openRecovery]) {
      const show = opened(
        phone().store,
        true,
        "ios",
        {},
        undefined,
        null,
        null,
        undefined,
        undefined,
        { trigger: () => "Ask Hum", strip: "Minimized", panel: null },
      );
      await open(show);
      const pages = named(await show(), "PushedPage");
      assert.equal(pages.length, open === openRecovery ? 2 : 3);
      for (const [at, page] of pages.entries()) {
        // The report's own page has `More` beside it.
        const asks =
          at === 0
            ? JSON.stringify(page.trailing).includes("Ask Hum")
            : page.trailing === "Ask Hum";
        assert.ok(asks, String(page.title));
        assert.equal(page.underBar, "Minimized", String(page.title));
      }
    }
  });

  it("opens only the due cycles from Due cycles, as many as its count", async () => {
    const { store } = phone();
    const show = opened(store);
    await openDue(show);
    const drawn = await show();
    const rows = named(drawn, "CycleRow").map(
      (p) => (p.cycle as { outcome: string }).outcome,
    );
    assert.deepEqual(rows, ["on_time", "on_time", "late"]);
    assert.equal(rows.length, report.site.due);
    const page = named(drawn, "PushedPage").find(
      (p) => p.title === copy.cyclesTitle("due"),
    );
    assert.match(String(page?.detail), /^3 cycles/);
  });

  it("links a cycle directly to the permitted order while keeping the report return label", async () => {
    const { store, replies } = phone();
    const orders = ["a", "b"].map((id) => ({ id, number: `WO-${id}` }));
    replies.cycles = {
      kind: "ok",
      value: {
        ...everyCycle,
        cycles: everyCycle.cycles.map((row, i) => ({
          ...row,
          work_order: orders[i] ?? null,
        })),
      },
    };
    const open = mock.fn<(id: string, source: string) => void>();
    const visible = new Set(["b"]);
    const show = opened(store, true, "android", {}, null, { visible, open });
    await openDue(show);
    const orderPress = async () =>
      (await show()).parts.filter(
        (part) =>
          part.type === "Press" && String(part.props.label).includes("WO-"),
      );
    const buttons = await orderPress();
    assert.equal(buttons.length, 1);
    const link = buttons[0];
    assert.ok(link && typeof link.props.onPress === "function");
    assert.equal(link.props.label, copy.complianceCopy.openOrder("WO-b"));
    link.props.onPress();
    assert.deepEqual(open.mock.calls[0]?.arguments, [
      "b",
      copy.cyclesTitle("due"),
    ]);
    visible.clear();
    assert.deepEqual(await orderPress(), []);
  });

  it("offers direct Back to PM compliance for a route from Due cycles", async () => {
    const { store } = phone();
    const openedPm = mock.fn<NonNullable<ComplianceReportProps["onOpenPm"]>>();
    const show = opened(store, true, "ios", {}, openedPm);
    await openDue(show);
    const drawn = await show();
    const due = named(drawn, "PushedPage").find(
      (p) => p.title === copy.cyclesTitle("due"),
    );
    assert.ok(due);
    const routeButton = drawn.parts.find(
      (part) =>
        part.type === "Press" &&
        String(part.props.label).startsWith("Compressor round,"),
    );
    assert.equal(typeof routeButton?.props.onPress, "function");
    if (typeof routeButton?.props.onPress === "function")
      routeButton.props.onPress();
    const [call] = openedPm.mock.calls;
    assert.ok(call);
    const [id, previousPage, reportBack] = call.arguments;
    assert.equal(id, "route");
    assert.equal(previousPage, copy.cyclesTitle("due"));
    assert.equal(reportBack?.label, copy.complianceCopy.title);
    reportBack?.onPress();
    const reportAgain = await show();
    assert.equal(named(reportAgain, "CycleRow").length, 0);
    assert.equal(dueCards(reportAgain), 1);
  });

  it("keeps two stops of one route cycle apart", async () => {
    const { store } = phone();
    const show = opened(store);
    await openDue(show);
    const keys = named(await show(), "CycleRow").map((p) => p.key);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("says a refresh failed above the numbers it keeps, and tries again", async () => {
    const { store, replies } = phone();
    await loadBoth(store);
    replies.summary = { kind: "unreachable" };
    const show = opened(store);
    const failed = await show();
    assert.equal(dueCards(failed), 1);
    const { words, icons, retry } = failedLoad(failed);
    assert.deepEqual(words, [
      "Load failed",
      "Couldn’t load PM compliance",
      "Nothing was changed. The range stays at Last 30 days.",
      "Try again",
    ]);
    assert.deepEqual(icons, ["alert"]);
    replies.summary = { kind: "ok", value: report };
    retry();
    const back = await show();
    assert.equal(named(back, "LoadFailed").length, 0);
    assert.equal(dueCards(back), 1);
  });

  it("drops the report and every copy when Hum refuses its cycles", async () => {
    const { store, replies, saved } = phone();
    const show = opened(store);
    await openMore(show, "cycles");
    assert.ok(saved.size > 0);
    const first = await show();
    replies.summary = refused;
    replies.cycles = refused;
    openRow(first, copy.cyclesTitle("due"));
    const drawn = await show();
    assert.equal(dueCards(drawn), 0);
    assert.equal(named(drawn, "CycleRow").length, 0);
    assert.equal(saved.size, 0);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "gone");
  });

  it("withholds saved cycles while Hum checks again, and keeps them offline", async () => {
    const { store, replies } = phone();
    const scope = { number: "due", group: { kind: "site" } } as const;
    await store.loadCycles(PM_COMPLIANCE_START, scope);
    let answer = (_: Reply<PmComplianceCyclesAnswer>) => {};
    replies.cycles = new Promise<Reply<PmComplianceCyclesAnswer>>((done) => {
      answer = done;
    }) as never;
    const show = opened(store);
    // The report's own rows wait as well.
    assert.equal(dueCards(await show()), 0);
    assert.equal(named(await show(), "PmWaiting").length, 1);
    assert.equal(dueCards(await show(false)), 1);
    assert.equal(dueCards(await show()), 0);
    await openDue(show);
    const page = async (online = true) =>
      within(await show(online), "CyclesPage");
    const waiting = await page();
    assert.equal(named(waiting, "CycleRow").length, 0);
    assert.equal(named(waiting, "SkeletonRows").length, 1);
    assert.equal(named(waiting, "PushedPage")[0]?.detail, undefined);
    assert.equal(named(await page(false), "CycleRow").length, 3);
    assert.equal(named(await page(), "CycleRow").length, 0);

    answer({ kind: "unreachable" });
    const failed = await page();
    assert.equal(named(failed, "CycleRow").length, 3);
    replies.cycles = refused;
    failedLoad(failed).retry();
    const ended = await page();
    assert.equal(named(ended, "CycleRow").length, 0);
    assert.equal(named(ended, "AccessEnded").length, 1);
    assert.equal(named(await page(false), "CycleRow").length, 0);
  });

  it("hides the report and crew details on a cycle refusal alone", async () => {
    const { store, replies, saved } = phone();
    const show = opened(store);
    await openCrew(show);
    const crew = within(await show(), "ListPage");
    replies.cycles = refused;
    openRow(crew, copy.cyclesTitle("due"));
    const drawn = await show();
    assert.equal(dueCards(drawn), 0);
    assert.equal(named(drawn, "GroupNumbers").length, 0);
    assert.equal(named(drawn, "CycleRow").length, 0);
    assert.equal(saved.size, 0);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "gone");
    const pages = named(drawn, "PushedPage");
    assert.ok(pages.every((page) => page.title !== "Packaging crew"));
    assert.partialDeepStrictEqual(
      pages.find((page) => page.title === copy.cyclesTitle("due"))?.back,
      { label: copy.complianceCopy.title },
    );
  });

  it("says a first load failed, for the report and for its cycles", async () => {
    const { store, replies } = phone();
    replies.summary = { kind: "unreachable" };
    const show = opened(store);
    const first = await show();
    assert.equal(named(first, "PmWaiting").length, 0);
    const { retry } = failedLoad(first);
    replies.summary = { kind: "ok", value: report };
    retry();
    await openMore(show, "cycles");
    const late = outcomeRows(await show()).find((r) => r.outcome === "late");
    replies.cycles = { kind: "unreachable" };
    assert.ok(late?.press);
    late.press();
    assert.deepEqual(failedLoad(await show()).words.slice(0, 2), [
      "Load failed",
      "Couldn’t load these cycles",
    ]);
  });

  it("says offline what loads once there is a connection", async () => {
    const { store } = phone();
    const cold = await opened(store, false)();
    const { words, icons } = failedLoad(cold);
    assert.deepEqual(words, [
      "Couldn’t load PM compliance",
      "Connect to Hum to load PM compliance.",
    ]);
    assert.deepEqual(icons, ["no-connection"]);
    assert.equal(named(cold, "OfflineLines").length, 0);
    await store.loadSummary(PM_COMPLIANCE_START);
    const show = opened(store, false);
    await openDue(show);
    const cycles = failedLoad(await show());
    assert.deepEqual(cycles.words, [
      "Couldn’t load these cycles",
      "Connect to Hum to load these cycles.",
    ]);
    assert.deepEqual(cycles.icons, ["no-connection"]);
  });

  it("keeps a crew's numbers offline under when they loaded", async () => {
    const show = opened(phone().store);
    await openCrew(show);
    const list = (drawn: Drawn) =>
      drawn.parts.filter((p) => p.path.includes("ListPage"));
    const online = await show();
    assert.equal(
      named({ ...online, parts: list(online) }, "OfflineLines").length,
      0,
    );
    const offline = await show(false);
    const parts = { ...offline, parts: list(offline) };
    assert.equal(named(parts, "OfflineLines")[0]?.savedAt, 1);
    assert.equal(named(parts, "GroupNumbers").length, 1);
  });

  it("opens a location's and a PM's cycles from its row, with no target there", async () => {
    const location = { id: "l1", name: "Filler bay", code: "LOC-0002" };
    const plan = route("AC-1").pm;
    for (const [name, code, group] of [
      [location.name, location.code, { kind: "location", location }],
      [plan.name, plan.number, { kind: "plan", plan }],
    ] as const) {
      const { store, replies } = phone();
      replies.summary = {
        kind: "ok",
        value: session.parsePmComplianceAnswer({
          ...report,
          site: { ...report.site, target: 95, state: "below_target" },
          assets: [{ ...totals, asset: compressor }],
          locations: [{ ...totals, location }],
          plans: [{ ...totals, plan }],
        }),
      };
      const show = opened(store);
      await openMore(show, "asset");
      const row = named(await show(), "InfoRow").find((p) => p.label === name);
      assert.ok(row, name);
      assert.ok(String(row.detail).startsWith(`${code} · `));
      (row.onPress as () => void)();
      const list = within(await show(), "ListPage");
      const words = said(list).join(" ");
      assert.doesNotMatch(words, /target/i);
      const late = outcomeRows(list).find((r) => r.outcome === "late");
      assert.ok(late?.press);
      late.press();
      assert.deepEqual(named(await show(), "CyclesPage")[0]?.scope, {
        number: "late",
        group,
      });
    }
  });

  it("leaves out the location and PM breakdowns on a copy saved before them", async () => {
    const { store, replies } = phone();
    replies.summary = { kind: "ok", value: loaded };
    const show = opened(store);
    await openMore(show, "asset");
    const drawn = await show();
    const titles = named(drawn, "Section").map((p) => p.title);
    assert.ok(titles.includes("By asset"));
    assert.ok(!titles.includes("By location"));
    assert.ok(!titles.includes("By PM"));
  });

  it("opens the earlier period's cycles from the comparison, which a copy saved before it leaves out", async () => {
    const before = opened(phone().store);
    await openMore(before, "cycles");
    const old = await before();
    assert.equal(named(old, "PeriodComparison").length, 0);

    const { store, replies } = phone();
    const period = {
      from: "2026-10-14",
      to: "2026-11-12",
      due: 4,
      on_time: 3,
    };
    replies.summary = {
      kind: "ok",
      value: session.parsePmComplianceAnswer({
        ...report,
        comparison: {
          previous: { ...period, left_out: 0 },
          recorded_from: "2025-01-01",
          trend: { current: [], previous: [] },
        },
      }),
    };
    const show = opened(store);
    await openMore(show, "cycles");
    const [compared] = named(await show(), "PeriodComparison");
    assert.ok(compared);
    (compared.onOpen as (opened: typeof period) => void)(period);
    assert.deepEqual(named(await show(), "CyclesPage")[0]?.scope, {
      number: "due",
      group: { kind: "site" },
      period,
    });
  });

  it("says access ended on a crew's page too", async () => {
    const { store, replies } = phone();
    const show = opened(store);
    await openCrew(show);
    replies.summary = refused;
    await store.loadSummary(PM_COMPLIANCE_START);
    const drawn = await show();
    const parts = drawn.parts.filter((p) => p.path.includes("ListPage"));
    assert.equal(named({ ...drawn, parts }, "AccessEnded").length, 1);
    assert.equal(named({ ...drawn, parts }, "EmptyBlock").length, 0);
  });

  it("closes the range menu when the connection drops", async () => {
    const show = opened(phone().store);
    const button = picker(await show(), "Range:");
    assert.ok(button);
    (button.onPress as () => void)();
    assert.equal(named(await show(), "OptionSheet").length, 1);
    await show(false);
    assert.equal(named(await show(false), "OptionSheet").length, 0);
    assert.equal(named(await show(true), "OptionSheet").length, 0);
  });

  it("tells the shell the range on show, not one still being read", async () => {
    const heard: model.PmComplianceRange[] = [];
    const { store, replies } = phone();
    const show = opened(
      store,
      true,
      "ios",
      { AccessibilityInfo: { announceForAccessibility: () => {} } },
      undefined,
      null,
      null,
      undefined,
      undefined,
      null,
      null,
      { onRange: (range) => heard.push(range) },
    );
    const pick = async (id: string) => {
      const button = picker(await show(), "Range:");
      assert.ok(typeof button?.onPress === "function");
      button.onPress();
      const sheet = named(await show(), "OptionSheet")[0];
      assert.ok(typeof sheet?.onPick === "function");
      const option = (sheet.options as { id: string }[]).find(
        (each) => each.id === id,
      );
      assert.ok(option, JSON.stringify(sheet.options));
      sheet.onPick(id);
      await show();
      await show();
    };
    await show();
    assert.deepEqual(heard, [PM_COMPLIANCE_START]);
    replies.summary = { kind: "unreachable" };
    await pick("d90");
    assert.deepEqual(heard, [PM_COMPLIANCE_START]);
    replies.summary = { kind: "ok", value: report };
    await pick("d90");
    assert.equal(heard.length, 2);
    assert.notDeepEqual(heard[1], PM_COMPLIANCE_START);
  });

  it("says a failed refresh in Android's Snackbar, and a failed first load on the page", async () => {
    const { store, replies } = phone();
    replies.summary = { kind: "unreachable" };
    const show = opened(store, true, "android");
    const first = await show();
    assert.equal(named(first, "RefreshFailed").length, 0);
    const { retry } = failedLoad(first);
    replies.summary = { kind: "ok", value: report };
    retry();
    await show();
    replies.summary = { kind: "unreachable" };
    await store.loadSummary(PM_COMPLIANCE_START);
    const drawn = await show();
    assert.equal(named(drawn, "LoadFailed").length, 0);
    assert.equal(dueCards(drawn), 1);
    const bar = named(drawn, "LoadFailedNote")[0];
    assert.equal(bar?.title, "Couldn’t load PM compliance");
    assert.equal(typeof bar?.snackbarBottom, "number");
    // Outside the page, whose content scrolls.
    const at = drawn.parts.find((p) => p.path.endsWith("/RefreshFailed"));
    assert.ok(at && !at.path.includes("PushedPage"));
  });

  it("names the site under the title", async () => {
    const page = named(await opened(phone().store)(), "PushedPage")[0];
    assert.equal(page?.detail, "Dallas Plant 02 · Whole site");
  });
});

describe("a saved PM compliance view reopened on a phone", () => {
  const opening = {
    range: { kind: "days", days: 90 },
    filters: {
      ...session.openingPmComplianceView.filters,
      crew: "c1",
      asset: "gone",
    },
    presentation: "timeline",
  } as const;
  function filtered(
    over: Partial<ComplianceReportProps> = {},
    more: Record<string, unknown> = {},
  ) {
    const asked: [string, model.PmComplianceRange, unknown][] = [];
    const store = complianceStore({
      api: {
        summary: async (range, filters) => {
          asked.push(["summary", range, filters]);
          return {
            kind: "ok",
            value: filters?.crew ? { ...report, scope: "subset" } : report,
          };
        },
        cycles: async (range, _scope, filters) => {
          asked.push(["cycles", range, filters]);
          return { kind: "ok", value: everyCycle };
        },
        recovery: async () => ({ kind: "ok", value: recovery }),
      },
      cache: complianceCache(
        { get: () => null, set: () => {}, clear: () => {} },
        { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
      ),
      now: () => 1,
      onLost: () => assert.fail("no session ends here"),
    });
    const show = opened(
      store,
      true,
      "ios",
      more,
      undefined,
      null,
      null,
      undefined,
      undefined,
      null,
      opening,
      over,
    );
    return { asked, show };
  }
  const title = (drawn: Drawn) => named(drawn, "PushedPage")[0]?.detail;
  /** What the page is narrowed to, as its two filter controls say it. */
  const filters = (drawn: Drawn) =>
    [session.pmPageText.scope(), session.pmPageText.crewAndPm()].map(
      (label) => picker(drawn, label)?.spoken,
    );
  const scoped = "Scope, Not in these dates · All locations";

  it("asks with the view's range and filters, shows them, and judges no target", async () => {
    const { asked, show } = filtered();
    const drawn = await show();
    assert.deepEqual(asked, [
      ["summary", opening.range, opening.filters],
      ["cycles", opening.range, opening.filters],
    ]);
    assert.equal(title(drawn), "Dallas Plant 02 · Part of the site");
    assert.deepEqual(filters(drawn), [
      `${scoped} · applies to both sections`,
      "Crew and PM, Crew: Packaging crew",
    ]);
    const words = said(within(drawn, "PmDueCard"));
    assert.ok(words.includes("Targets apply to the whole site"));
    assert.ok(!words.includes("No target set"));
  });

  it("opens the cycles behind its number inside the same filters", async () => {
    const { asked, show } = filtered();
    // It opens where the charts are, as the view was saved.
    openRow(await show(), copy.cyclesTitle("due"));
    const page = named(await show(), "PushedPage").at(-1);
    assert.deepEqual(asked.at(-1), ["cycles", opening.range, opening.filters]);
    assert.match(String(page?.detail), /part of the site/);
  });

  it("shows the whole site once its filters are cleared, in the same range", async () => {
    const { asked, show } = filtered();
    for (const sheet of [
      session.pmPageText.scope(),
      session.pmPageText.crewAndPm(),
    ]) {
      tap(picker(await show(), sheet), sheet);
      const clear = named(await show(), "TextAction").find(
        (part) => part.label === session.pmScopeText.clear(),
      );
      tap(clear, `${sheet}, clear`);
      assert.equal(named(await show(), "PmFilterSheet").length, 0);
    }
    const drawn = await show();
    assert.deepEqual(
      asked.slice(-2),
      ["summary", "cycles"].map((each) => [
        each,
        opening.range,
        model.wholeSiteFilters,
      ]),
    );
    assert.equal(title(drawn), "Dallas Plant 02 · Whole site");
    assert.ok(said(drawn).includes("No target set"));
  });

  it("shows first the part the view was saved with", async () => {
    const { store, replies } = phone();
    const due = { from: "2026-11-13", to: "2026-12-12", due: 3, on_time: 2 };
    const before = { from: "2026-10-14", to: "2026-11-12", due: 4, on_time: 3 };
    replies.summary = {
      kind: "ok",
      value: session.parsePmComplianceAnswer({
        ...report,
        periods: [due],
        comparison: {
          previous: { ...before, left_out: 0 },
          recorded_from: "2025-01-01",
          trend: { current: [], previous: [] },
        },
      }),
    };
    const order = async (presentation: session.PmCompliancePresentation) => {
      const show = opened(
        store,
        true,
        "ios",
        { CycleTimeline: stub("CycleTimeline") },
        undefined,
        null,
        null,
        undefined,
        undefined,
        null,
        { ...session.openingPmComplianceView, presentation },
      );
      if (presentation === "headline") await openMore(show, "cycles");
      const drawn = within(await show(), "CyclesInRange");
      assert.equal(named(drawn, "Segments")[0]?.value, presentation);
      const drawnAs = (name: string) =>
        drawn.parts.findIndex(
          (p) => typeof p.type === "function" && p.type.name === name,
        );
      const places: [string, number][] = [
        ["counts", drawnAs("GroupNumbers")],
        ["timeline", drawnAs("CycleTimeline")],
        ["comparison", drawnAs("PeriodComparison")],
      ];
      assert.ok(places.every(([, at]) => at >= 0));
      return places.sort((a, b) => a[1] - b[1]).map(([name]) => name);
    };
    assert.deepEqual(await order("headline"), [
      "counts",
      "timeline",
      "comparison",
    ]);
    assert.deepEqual(await order("timeline"), [
      "timeline",
      "counts",
      "comparison",
    ]);
    assert.equal((await order("comparison"))[0], "comparison");
  });

  const openFilter = async (show: Show, sheet: string, field: string) => {
    tap(picker(await show(), sheet), sheet);
    tap(
      named(await show(), "ChoiceField").find((p) => p.label === field),
      field,
    );
  };

  it("offers the whole site's groups, keeps one that is gone, and tells the shell", async () => {
    const heard: session.PmComplianceFilters[] = [];
    const { asked, show } = filtered({
      onFilters: (filters) => heard.push(filters),
    });
    const ids = async () => {
      const sheet = named(await show(), "OptionSheet")[0];
      assert.ok(sheet);
      return (sheet.options as { id: string }[]).map(({ id }) => id);
    };
    await openFilter(show, "Scope", "Assets");
    assert.deepEqual(await ids(), ["", "gone"]);
    assert.equal(asked.length, 3);
    assert.deepEqual(asked[2], ["summary", opening.range, undefined]);
    const assets = named(await show(), "OptionSheet")[0];
    assert.ok(typeof assets?.onClose === "function");
    assets.onClose();

    await openFilter(show, "Crew and PM", "Crew");
    assert.deepEqual(await ids(), ["", "c1"]);
    const crews = named(await show(), "OptionSheet")[0];
    assert.ok(typeof crews?.onPick === "function");
    crews.onPick("");
    const drawn = await show();
    const next = { ...opening.filters, crew: null };
    assert.deepEqual(asked.slice(-2), [
      ["summary", opening.range, next],
      ["cycles", opening.range, next],
    ]);
    assert.deepEqual(heard, [opening.filters, next]);
    assert.equal(named(drawn, "OptionSheet").length, 0);
    assert.equal(filters(drawn)[1], "Crew and PM");
  });

  it("saves the range, filters and part on screen, only with a connection", async () => {
    const views = {
      api: { save: async () => assert.fail("the sheet saves, not the page") },
      onSaved: () => {},
      onLost: () => {},
    };
    const { show } = filtered(
      { views },
      { SaveViewSheet: stub("SaveViewSheet") },
    );
    const segments = named(
      within(await show(), "CyclesInRange"),
      "Segments",
    )[0];
    assert.ok(typeof segments?.onChange === "function");
    segments.onChange("comparison");
    assert.deepEqual(await headMore(show, "save"), ["attention", "save"]);
    assert.deepEqual(named(await show(), "SaveViewSheet")[0]?.settings, {
      ...opening,
      presentation: "comparison",
    });

    await show(false);
    const offline = await show(false);
    assert.equal(named(offline, "SaveViewSheet").length, 0);
    // Offline they are words only, and only the ones that narrow the page.
    assert.deepEqual(filters(offline), [undefined, undefined]);
    const words = said(offline);
    assert.ok(words.includes("Crew: Packaging crew"));
    assert.ok(
      words.some((line) => String(line).includes("Not in these dates")),
    );
    assert.deepEqual(await headMore(() => show(false)), ["attention"]);
  });
});

describe("PM compliance from the Reports tab (#1263)", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

  it("names on Back the tab it returns to", async () => {
    const onPress = mock.fn();
    const back = { label: "Reports", onPress };
    const show = opened(phone().store, true, "ios", {}, null, null, null, back);
    const page = named(await show(), "PushedPage")[0]?.back as typeof back;
    assert.equal(page.label, "Reports");
    page.onPress();
    assert.equal(onPress.mock.callCount(), 1);
  });

  it("opens over the overview, which rests while the report covers it", () => {
    const shell = source("shell/PhoneShell.tsx");
    assert.match(
      shell,
      /<ReportsOverview\s[\s\S]*?onOpenCompliance=\{\(\) => setComplianceSite\(site\.id\)\}/,
    );
    assert.match(
      shell,
      /const backlogReading = \{[^}]*covered:\s*complianceOpen \|\|/,
    );
    assert.match(
      shell,
      /const backlogView = [\s\S]*?\.\.\.backlogReading,\s*store: backlog,[\s\S]*?<BacklogChangeSection\s+\{\.\.\.backlogReading\}\s+store=\{backlogChange\}/,
    );
    assert.match(
      shell,
      /<PmComplianceReport[\s\S]*?backLabel=\{tabLabels\[tab\]\}/,
    );
    assert.match(
      shell,
      /setComplianceSite\(\(was\) =>\s*readsCompliance && was === site\.id \? was : null,?\s*\)/,
    );
  });

  it("is held for every site reader but loads unopened only for a Manager or Supervisor", () => {
    const signedIn = source("SignedIn.tsx");
    assert.match(
      signedIn,
      /const compliance = useMemo\(\s*\(\) =>\s*siteId && backlogFor\s*\? complianceStore\(/,
    );
    assert.match(signedIn, /access: backlogFor,/);
    assert.match(
      signedIn,
      /homeShowsReports =\s*held\.includes\("Manager"\) \|\| held\.includes\("Supervisor"\);\s*useEffect\(\(\) => \{\s*if \(!homeShowsReports \|\| !compliance\) return;/,
    );
    assert.equal(signedIn.match(/\.loadSummary\(/g)?.length, 1);
  });
});

describe("PM work needing attention on a phone (#1263)", () => {
  it("lists the open work with its state, due point and missing reading", async () => {
    const show = opened(phone().store);
    await openRecovery(show);
    const page = within(await show(), "RecoveryPage");
    assert.equal(named(page, "RecoveryRow").length, 2);
    assert.deepEqual(
      named(page, "MetaLine").map((p) => p.parts),
      [
        ["PM-0121", "due 3 Dec 2026"],
        ["PM-0122", "due at 1,500 hr"],
      ],
    );
    assert.deepEqual(said(page), [
      "Inspect seals",
      "Late · window closed 4 Dec 2026",
      "Change oil",
      "Reading needed · window is 1,450 to 1,550 hr",
      "This meter has no confirmed reading, so Hum can’t tell if the work is late.",
    ]);
  });

  it("opens the PM, and the work order only when this phone may see it", async () => {
    const openPm = mock.fn<NonNullable<ComplianceReportProps["onOpenPm"]>>();
    const open = mock.fn<(id: string, source: string) => void>();
    const links = { visible: new Set(["b"]), open };
    const show = opened(phone().store, true, "ios", {}, openPm, links);
    await openRecovery(show);
    const presses = within(await show(), "RecoveryPage").parts.filter(
      (p) => p.type === "Press",
    );
    assert.equal(presses.length, 3);
    for (const press of presses) (press.props.onPress as () => void)();
    const { title } = copy.recoveryCopy;
    assert.deepEqual(
      openPm.mock.calls.map((call) => call.arguments),
      [
        ["pm-dated", title],
        ["pm-metered", title],
      ],
    );
    assert.deepEqual(
      open.mock.calls.map((call) => call.arguments),
      [["b", title]],
    );
  });

  it("lets only a Planner with a connection pick work to change (#1264)", async () => {
    const planning = {} as NonNullable<ComplianceReportProps["planning"]>;
    const RecoveryPlanSheet = stub("RecoveryPlanSheet");
    const boxes = (drawn: Drawn) =>
      within(drawn, "RecoveryPage").parts.filter(
        (p) => p.type === "Press" && p.props.role === "checkbox",
      );
    const reader = opened(phone().store);
    await openRecovery(reader);
    assert.equal(boxes(await reader()).length, 0);

    const more = { RecoveryPlanSheet };
    const show = opened(
      phone().store,
      true,
      "ios",
      more,
      () => {},
      null,
      planning,
    );
    await openRecovery(show);
    const change = async () => {
      const page = within(await show(), "RecoveryPage");
      return named(page, "PrimaryButton")[0];
    };
    assert.equal((await change())?.disabled, true);
    const second = boxes(await show())[1];
    assert.ok(second);
    (second.props.onPress as () => void)();
    const button = await change();
    assert.equal(button?.label, session.pmRecoverySelectedText(1));
    assert.ok(typeof button?.onPress === "function");
    button.onPress();
    assert.deepEqual(named(await show(), "RecoveryPlanSheet")[0]?.ids, ["b"]);
    assert.equal(boxes(await show(false)).length, 0);
  });

  it("keeps the suggested plan beside changes by hand, and tells it of each one (#1264, #1265)", async () => {
    const Suggested = stub("Suggested");
    const show = opened(
      phone().store,
      true,
      "ios",
      { RecoveryPlanSheet: stub("RecoveryPlanSheet") },
      () => {},
      null,
      {} as NonNullable<ComplianceReportProps["planning"]>,
      undefined,
      (changes) => h(Suggested, { changes }) as never,
    );
    await openRecovery(show);
    const page = async () => within(await show(), "RecoveryPage");
    assert.equal(named(await page(), "Suggested")[0]?.changes, 0);
    const all = named(await page(), "SecondaryAction")[0];
    assert.ok(typeof all?.onPress === "function");
    all.onPress();
    const change = named(await page(), "PrimaryButton")[0];
    assert.ok(typeof change?.onPress === "function");
    change.onPress();
    const sheet = named(await page(), "RecoveryPlanSheet")[0];
    assert.deepEqual(sheet?.ids, ["a", "b"]);
    assert.ok(typeof sheet?.onChanged === "function");
    sheet.onChanged();
    assert.equal(named(await page(), "Suggested")[0]?.changes, 1);
    assert.equal(named(await page(), "RecoveryRow").length, 2);
  });

  it("drops the report too when Hum refuses the list", async () => {
    const { store, replies, saved } = phone();
    const show = opened(store);
    await show();
    replies.recovery = refused;
    await openRecovery(show);
    const drawn = await show();
    assert.equal(named(drawn, "RecoveryRow").length, 0);
    assert.equal(dueCards(drawn), 0);
    assert.equal(named(within(drawn, "RecoveryPage"), "AccessEnded").length, 1);
    assert.equal(saved.size, 0);
  });

  it("says when nothing is open, when it fails, and when there is no connection", async () => {
    const { store, replies } = phone();
    replies.recovery = { kind: "ok", value: { ...recovery, rows: [] } };
    const empty = opened(store);
    await openRecovery(empty);
    assert.equal(
      named(within(await empty(), "RecoveryPage"), "EmptyBlock")[0]?.body,
      "No PM work orders are open.",
    );

    const failing = phone();
    failing.replies.recovery = { kind: "unreachable" };
    const show = opened(failing.store);
    await openRecovery(show);
    const { words, retry } = failedLoad(await show());
    assert.deepEqual(words, [
      "Load failed",
      "Couldn’t load PM work needing attention",
      "Nothing was changed.",
      "Try again",
    ]);
    failing.replies.recovery = { kind: "ok", value: recovery };
    retry();
    assert.equal(named(await show(), "RecoveryRow").length, 2);
    const offline = within(await show(false), "RecoveryPage");
    assert.equal(named(offline, "OfflineLines")[0]?.savedAt, 1);
    assert.equal(named(offline, "RecoveryRow").length, 2);

    const cold = phone().store;
    await cold.loadSummary(PM_COMPLIANCE_START);
    const without = opened(cold, false);
    await openRecovery(without);
    assert.deepEqual(failedLoad(await without()).words, [
      "Couldn’t load PM work needing attention",
      "Connect to Hum to load this list.",
    ]);
  });
});

const noCounts = {
  on_time: 0,
  early: 0,
  late: 0,
  overdue: 0,
  skipped: 0,
  paused: 0,
  switched_off: 0,
};
const compressor = { id: "as1", name: "Air Compressor AC-2", code: "AC-2" };

/** A report whose site, one crew and one asset all have the same totals. */
const reportOf = (over: Record<string, unknown>, target: number | null) => {
  const all = { ...totals, ...over };
  return session.parsePmComplianceAnswer({
    range,
    site: {
      ...all,
      target,
      state:
        target === null
          ? "no_target_set"
          : all.rate === null
            ? "no_data"
            : "below_target",
      more_on_time_needed: null,
    },
    crews: [{ crew: { id: "c1", name: "Packaging crew" }, ...all }],
    assets: [{ asset: compressor, ...all }],
    switched_off: { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: 1,
    definition,
  });
};
const zeroLeft = { ...totals.counts, paused: 0, switched_off: 0 };
const loaded = reportOf({}, null);
const withZeros = reportOf({ left_out: 0, counts: zeroLeft }, null);
const nothingDue = (target: number | null, paused = 1) =>
  reportOf(
    {
      due: 0,
      left_out: paused,
      rate: null,
      counts: { ...noCounts, paused },
      shares: {
        on_time: null,
        early: null,
        late: null,
        overdue: null,
        skipped: null,
      },
    },
    target,
  );

/** The parts drawn inside the first component called `name`. */
function within(drawn: Drawn, name: string): Drawn {
  const at = drawn.parts.find(
    (p) => typeof p.type === "function" && p.type.name === name,
  )?.path;
  assert.ok(at, `${name} is drawn`);
  return { ...drawn, parts: drawn.parts.filter((p) => p.path.startsWith(at)) };
}

const outcomeRows = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === "OutcomeRow")
    .map((row) => {
      const inside = drawn.parts.filter((p) =>
        p.path.startsWith(`${row.path}>`),
      );
      return {
        outcome: row.props.outcome as string,
        count: row.props.count as number,
        ink: inside.find((p) => p.type === "HumText")?.props.color,
        press: inside.find((p) => p.type === "Press")?.props.onPress as
          | (() => void)
          | undefined,
      };
    });

const everyOutcome = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
  "paused",
  "switched_off",
];

/** All seven rows show; the ones in `live` open, the others are muted. */
function assertRows(drawn: Drawn, live: string[]) {
  const rows = outcomeRows(drawn);
  assert.deepEqual(
    rows.map((r) => r.outcome),
    everyOutcome,
  );
  for (const row of rows) {
    const opens = live.includes(row.outcome);
    assert.equal(row.count > 0, opens, row.outcome);
    assert.equal(row.press !== undefined, opens, row.outcome);
    assert.equal(row.ink, opens ? "textPrimary" : "textMuted", row.outcome);
  }
}

/** The shell with each colour as its own name, so a row's ink can be read. */
const inks = (platform: World["platform"]) => ({
  useShell: () => ({
    colors: new Proxy({}, { get: (_, name) => name }),
    platform,
    scheme: "light",
    type: phoneType[platform],
  }),
});

/** Opens the report, then its crew's, its asset's and one number's page. */
async function walk(
  platform: World["platform"],
  answer: typeof report,
  number: PmCycleOutcome,
  online = true,
) {
  const { store, replies } = phone();
  replies.summary = { kind: "ok", value: answer };
  replies.cycles = {
    kind: "ok",
    value: {
      ...everyCycle,
      // The page counts from its cycles, so they say what the report says.
      cycles: everyCycle.cycles.filter(
        (c) => answer.site.due > 0 || c.outcome === number,
      ),
    },
  };
  if (!online) {
    await store.loadSummary(PM_COMPLIANCE_START);
    await store.loadCycles(PM_COMPLIANCE_START, {
      number,
      group: { kind: "site" },
    });
  }
  const start = async (more: pageModel.PmMore) => {
    const show = opened(store, online, platform, inks(platform));
    const page = await show();
    await openMore(show, more);
    return { show, page, first: within(await show(), "MorePage") };
  };
  const group = async (more: pageModel.PmMore, name: string) => {
    const { show, first } = await start(more);
    openRow(first, name);
    return within(await show(), "ListPage");
  };
  const { show, page, first } = await start("cycles");
  const row = outcomeRows(first).find((r) => r.outcome === number);
  assert.ok(row?.press, number);
  row.press();
  return {
    page,
    report: first,
    crew: await group("crew", "Packaging crew"),
    asset: await group("asset", compressor.name),
    cycles: within(await show(), "CyclesPage"),
  };
}

const counted = ["on_time", "late"];

for (const platform of ["ios", "android"] as const)
  describe(`every page of the report on ${platform}`, () => {
    it("shows its numbers once loaded", async () => {
      const pages = await walk(platform, loaded, "late");
      for (const page of [pages.report, pages.crew, pages.asset]) {
        assertRows(page, [...counted, "paused", "switched_off"]);
        assert.equal(named(page, "OfflineLines").length, 0);
      }
      assert.ok(said(pages.page).includes("67%"));
      assert.ok(said(pages.page).includes("No target set"));
      assert.equal(named(pages.cycles, "CycleRow").length, 1);
      assert.ok(said(pages.cycles).includes("Late · done 24 Nov"));
    });

    it("keeps Paused and Switched off, muted, when nothing was left out", async () => {
      const pages = await walk(platform, withZeros, "late");
      for (const page of [pages.report, pages.crew, pages.asset])
        assertRows(page, counted);
      assert.equal(named(pages.cycles, "CycleRow").length, 1);
    });

    it("says No target set when nothing fell due, and never a share", async () => {
      const pages = await walk(platform, nothingDue(null), "paused");
      const words = said(within(pages.page, "PmDueCard"));
      assert.ok(words.includes("No PM cycles fell due"));
      assert.equal(named(pages.page, "PmDoughnutRing").length, 0);
      assert.equal(words.filter((w) => w === "No target set").length, 1);
      assert.ok(
        ![...said(pages.page), ...said(pages.report)].some((w) =>
          String(w).includes("%"),
        ),
      );
      for (const page of [pages.report, pages.crew, pages.asset])
        assertRows(page, ["paused"]);
      for (const page of [pages.crew, pages.asset])
        assert.ok(!said(page).includes("No target set"));
      assert.equal(named(pages.cycles, "CycleRow").length, 1);

      const { store, replies } = phone();
      replies.summary = { kind: "ok", value: nothingDue(95, 0) };
      const show = opened(store, true, platform);
      const card = said(within(await show(), "PmDueCard"));
      await openMore(show, "cycles");
      const aimed = await show();
      assert.ok(card.includes("Target at least 95%"));
      assert.ok(!card.includes("No target set"));
      assert.deepEqual(
        outcomeRows(aimed).map((r) => [r.outcome, r.press]),
        everyOutcome.map((outcome) => [outcome, undefined]),
      );
    });

    it("keeps saved numbers offline under when they loaded", async () => {
      const pages = await walk(platform, loaded, "late", false);
      for (const page of Object.values(pages))
        assert.equal(named(page, "OfflineLines")[0]?.savedAt, 1);
      for (const page of [pages.report, pages.crew, pages.asset])
        assertRows(page, [...counted, "paused", "switched_off"]);
      assert.ok(said(pages.page).includes("67%"));
      assert.equal(picker(pages.page, "Range:"), undefined);
      assert.equal(named(pages.cycles, "CycleRow").length, 1);
    });
  });
