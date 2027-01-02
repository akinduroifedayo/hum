import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as after } from "node:timers/promises";
import { t as sessionText } from "@hum/i18n/session";
import { openingBacklogView } from "@hum/session";
import * as movement from "@hum/session/work-movement";
import * as report from "@hum/session/work-report";
import * as reportWords from "@hum/session/work-report-words";
import ts from "typescript";
import * as model from "../src/reports/work-report-model.ts";
import * as plot from "../src/reports/work-report-plot.ts";
import * as storeOf from "../src/reports/work-report-store.ts";
import { createBackStack } from "../src/shell/back.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import * as list from "../src/work-orders/list.ts";
import type { WorkOrderOpen } from "../src/work-orders/WorkOrdersScreen";
import { type Look, platforms } from "./draw-part.ts";
import { at, settle } from "./phone-reports-1350-draw.ts";
import { press } from "./phone-reports-1350-samples.ts";
import { type Drawn, standInHooks } from "./render-bar.ts";
import { found, type Names, wiring } from "./shell-wiring.ts";
import { AS_OF, jobId, phoneWork, ZONE } from "./work-report-1707-samples.ts";

// Each `Right now` count opens its work over the report, and either Back
// returns to it (Ife, 2027-01-02, #1707).

const openCounted = found("openCounted", (node) =>
  ts.isVariableDeclaration(node) && node.name.getText() === "openCounted"
    ? node.initializer
    : undefined,
);
const reportWiring = wiring("WorkReportScreen", ["covered", "onClose"]);
const countedWiring = wiring("CountedWorkPage", [
  "visit",
  "covered",
  "back",
  "onOpen",
  "onOpenWeek",
]);
const backlogWiring = wiring("BacklogScreen", ["backLabel", "onClose"]);

const ASSET = { ...report.NO_WORK_FILTERS, asset: "a1" };
const order = (n: number, over: object = {}) => ({
  id: jobId(n),
  code: `WO-${n}`,
  title: `Job ${n}`,
  status: "in_progress",
  finish_by: "2026-12-28T10:00:00Z",
  status_since: "2026-12-20T10:00:00Z",
  created_at: "2026-12-20T10:00:00Z",
  scheduled_day: null,
  shift_id: null,
  scheduled_start_time: null,
  asset_id: "a1",
  location_id: null,
  priority: 2,
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  readiness: [],
  unplanned: false,
  sync: "synced",
  media: null,
  refusal: null,
  ...over,
});
const site = {
  orders: [
    order(1),
    order(2, { status: "on_hold" }),
    order(3, { status: "complete" }),
    order(4, { asset_id: "a2" }),
  ],
  assets: [
    { id: "a1", name: "Filler 2", code: "F-02", location_id: "p1" },
    { id: "a2", name: "Palletizer 1", code: "P-01", location_id: "p1" },
  ],
  places: [{ id: "p1", name: "Line 3" }],
  holds: [],
  schedule: { shifts: [], crews: [], people: [] },
  timeZone: ZONE,
  personId: "me",
  guest: false,
  timeSheetOf: () => null,
};

async function phone(look: Look = {}) {
  const work = phoneWork();
  const stack = createBackStack();
  const shell = {
    counted: null as { choice: list.ListChoice } | null,
    reportOpen: true,
    open: null as WorkOrderOpen | null,
    backlog: null as string | null,
    visited: null as unknown,
    orders: site as unknown,
    readsReport: true,
    online: true,
    /** The Work tab, which nothing here may move. */
    tab: [] as unknown[],
  };
  const focused: { host?: string }[] = [];
  const useBack = (onBack: () => void, enabled = true) => {
    const [place] = standInHooks.useState(stack.place) as [number];
    standInHooks.useEffect(() => {
      if (!enabled) return;
      return stack.open(place, onBack);
    }, [place, enabled, onBack]);
  };
  const draw = at(
    "../test/work-report-now-probe.tsx",
    "WorkReportNowProbe",
    {
      ...look,
      more: [
        "reports/WorkReportScreen.tsx",
        "reports/WorkReportSheets.tsx",
        "pm-compliance/PmPageParts.tsx",
        "work-orders/CountedWorkPage.tsx",
        "work-orders/WorkOrderList.tsx",
      ],
    } as Look,
    {
      ...movement,
      ...report,
      ...reportWords,
      ...model,
      ...plot,
      ...list,
      ...storeOf,
      sessionText,
      workOrderCopy,
      useBack,
      useClock: () => Date.parse(AS_OF),
      runningJobOf: () => null,
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: { host?: string }) => focused.push(node),
        announceForAccessibility: () => {},
        setAccessibilityFocus: () => {},
      },
    },
  );
  const nameOf = (field: string, id: string) =>
    field === "asset"
      ? (site.assets.find((each) => each.id === id)?.name ?? null)
      : null;
  const names = (): Names => ({
    workReport: shell.readsReport ? work.store : null,
    workOrders: shell.orders,
    setWorkReportIn: (next: { counted: typeof shell.counted } | null) => {
      shell.reportOpen = next !== null;
      shell.counted = next?.counted ?? null;
    },
    countedWork: shell.counted,
    workReportOpen: shell.reportOpen,
    setWorkOrderOpen: (next: WorkOrderOpen | null) => {
      shell.open = next;
    },
    workOrderOpen: shell.open,
    backlog: {
      visit: (view: unknown) => {
        shell.visited = view;
      },
    },
    openingBacklogView,
    backlogOpen: shell.backlog !== null,
    setBacklogSite: (id: string | null) => {
      shell.backlog = id;
    },
    overReports: shell.open !== null,
    jobClosing: false,
    nowTarget: model.nowTarget,
    workFilterName: nameOf,
    assets: { assetTree: { locations: { descendantIds: () => [] } } },
    layout: {},
    reaches: () => true,
    site: { id: "s1", name: "Plant 2" },
    sessionText,
    workOrderCopy,
    tabLabels: { reports: "Reports" },
    tab: "reports",
    selectTab: (tab: string) => shell.tab.push(tab),
    setReadyWork: (ready: unknown) => shell.tab.push(ready),
  });
  const drawOnce = (): Drawn => {
    const has = names();
    const counted =
      shell.reportOpen && shell.readsReport && shell.orders && shell.counted;
    const backlog = backlogWiring(has);
    const { open } = shell;
    return draw({
      report: shell.reportOpen &&
        shell.readsReport && {
          ...reportWiring(has),
          nowOpener: openCounted(has),
          store: work.store,
          siteName: "Plant 2",
          backLabel: "Reports",
          timeZone: ZONE,
          online: shell.online,
          openable: new Set(),
          onOpenOrder: () => {},
          nameOf,
          choices: { asset: [], location: [], priority: [], assignee: [] },
        },
      counted: counted && {
        ...countedWiring(has),
        data: shell.orders,
        loaded: true,
        offline: !shell.online,
        failure: null,
        add: null,
        siteName: "Plant 2",
      },
      over: open
        ? {
            title: open.kind === "week" ? "Week" : "Job",
            back: {
              label: ("returnLabel" in open && open.returnLabel) || "",
              onPress: () => {
                shell.open = null;
              },
            },
          }
        : shell.backlog
          ? {
              title: "Backlog",
              back: { label: backlog.backLabel, onPress: backlog.onClose },
            }
          : null,
    });
  };
  const show = async () => {
    drawOnce();
    await settle();
    drawOnce();
    await settle();
    return drawOnce();
  };
  /** Back as a person does it: the page's own button, or Android's. */
  const back = async (how: "button" | "Android Back", label: string) => {
    if (how === "Android Back") assert.ok(stack.back());
    else {
      const bars = (await show()).parts.filter(
        ({ type, props }) =>
          type === "ScreenBar" ||
          (props.back && typeof props.back === "object"),
      );
      const bar = bars.at(-1)?.props.back as {
        label: string;
        onPress: () => void;
      };
      assert.equal(bar.label, label);
      bar.onPress();
    }
    return show();
  };
  return { work, shell, show, back, stack, focused };
}

const hostOf = ([node]: { host?: string }[]) => node?.host;
const titled = (drawn: Drawn, label: string) =>
  drawn.parts.some(({ props }) => props.label === label);
/** The report's scroll, by what its page tells the phone. */
const scroller = (drawn: Drawn) =>
  drawn.parts.find(
    ({ props }) =>
      typeof props.onScroll === "function" && props.contentContainerStyle,
  );

const ROWS = [
  ["Unfinished", "work"],
  ["Late", "work"],
  ["On hold", "work"],
  ["Waiting for sign-off", "work"],
  ["In Backlog", "backlog"],
  ["This week’s plan", "week"],
] as const;

describe("Back from a Right now count", () => {
  for (const platform of platforms)
    for (const how of ["button", "Android Back"] as const) {
      if (platform === "ios" && how === "Android Back") continue;
      for (const [row, kind] of ROWS)
        it(`returns to the report from ${row}, ${platform}, by ${how}`, async () => {
          const at = await phone({ platform });
          at.work.store.choose({ dates: "week", filters: ASSET });
          const before = await at.show();
          const scroll = scroller(before);
          (scroll?.props.onScroll as (event: object) => void)?.({
            nativeEvent: { contentOffset: { y: 640 } },
          });
          const figures = before.parts.find(
            ({ props }) =>
              typeof props.label === "string" &&
              props.label.startsWith(row) &&
              props.onPress,
          );
          assert.ok(figures, row);
          at.focused.length = 0;
          (figures.props.onPress as () => void)();
          const over = await at.show();
          assert.deepEqual(at.shell.tab, [], "the Work tab stays as it was");
          assert.ok(at.shell.reportOpen, "the report stays under it");
          assert.equal(
            scroller(over)?.path,
            scroll?.path,
            "the same page, still scrolled",
          );
          if (kind === "work") {
            assert.ok(titled(over, "Remove Asset: Filler 2"));
            const jobs = over.parts.flatMap(({ props }) =>
              /\bJob \d/.test(String(props.label)) ? [String(props.label)] : [],
            );
            assert.ok(jobs.length > 0, "its jobs");
            assert.ok(
              !jobs.some((job) => job.includes("Job 4")),
              "of that asset",
            );
          }
          if (kind === "backlog")
            assert.deepEqual(
              (at.shell.visited as { filters: unknown }).filters,
              ASSET,
            );
          await after(150);
          assert.deepEqual(at.focused, [], "no focus moves as it opens");
          const back = await at.back(how, "Work");
          assert.ok(at.shell.reportOpen);
          assert.equal(at.shell.counted, null);
          assert.equal(at.shell.open, null);
          assert.equal(at.shell.backlog, null);
          assert.deepEqual(at.work.store.choice(), {
            dates: "week",
            filters: ASSET,
          });
          assert.equal(scroller(back)?.path, scroll?.path);
          await after(150);
          assert.equal(at.focused.length, 1, "focus moves once");
          const again = back.parts.find(({ path }) => path === figures.path);
          assert.ok(
            String(again?.props.label).startsWith(row),
            "the row is still there",
          );
          assert.equal(hostOf(at.focused), figures.path, "to the row pressed");
          assert.ok(titled(back, "Remove filter, Asset: Filler 2"));
        });
    }

  it("goes from a job to the list, then to the report", async () => {
    for (const how of ["button", "Android Back"] as const) {
      const at = await phone({ platform: "android" });
      press(await at.show(), "Late, 13");
      const row = (await at.show()).parts.find(
        ({ type, props }) =>
          /WorkOrderRow/.test(String(type)) ||
          /^Job 1/.test(String(props.label)),
      );
      assert.ok(row);
      (row.props.onPress as () => void)();
      assert.ok(titled(await at.show(), "On Job"));
      await at.back(how, "Work orders");
      assert.ok(at.shell.counted, "the list first");
      assert.equal(at.shell.open, null);
      await at.back(how, "Work");
      assert.equal(at.shell.counted, null);
      assert.ok(at.shell.reportOpen);
    }
  });

  it("closes an open search first, by Android Back", async () => {
    const at = await phone({ platform: "android" });
    press(await at.show(), "Late, 13");
    press(await at.show(), "Search work");
    await at.show();
    await at.back("Android Back", "");
    assert.ok(at.shell.counted, "the list is still there");
    await at.back("Android Back", "");
    assert.equal(at.shell.counted, null);
  });

  it("opens the list again as it was counted, not as it was left", async () => {
    const at = await phone();
    at.work.store.choose({ filters: ASSET });
    press(await at.show(), "Late, 13");
    press(await at.show(), "Remove Asset: Filler 2");
    assert.ok(!titled(await at.show(), "Remove Asset: Filler 2"));
    await at.back("button", "Work");
    assert.deepEqual(at.work.store.choice().filters, ASSET);
    press(await at.show(), "Late, 13");
    assert.ok(titled(await at.show(), "Remove Asset: Filler 2"));
  });

  it("offline, returns to the report this phone holds", async () => {
    const at = await phone();
    await at.show();
    at.shell.online = false;
    press(await at.show(), "Late, 13");
    await at.show();
    const back = await at.back("button", "Work");
    assert.ok(titled(back, "Late, 13"));
  });

  it("leaves nothing over the report once access has gone", async () => {
    const at = await phone();
    press(await at.show(), "Late, 13");
    await at.show();
    at.shell.orders = null;
    const without = await at.show();
    assert.ok(!titled(without, "Search work"));
    assert.ok(titled(without, "Late, 13"), "the report is still there");
  });
});
