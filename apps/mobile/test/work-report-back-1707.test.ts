import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as after } from "node:timers/promises";
import { t as sessionText } from "@hum/i18n/session";
import * as movement from "@hum/session/work-movement";
import * as report from "@hum/session/work-report";
import * as reportWords from "@hum/session/work-report-words";
import { humTheme, phoneType } from "@hum/tokens";
import * as model from "../src/reports/work-report-model.ts";
import * as plot from "../src/reports/work-report-plot.ts";
import * as storeOf from "../src/reports/work-report-store.ts";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import type { WorkOrderOpen } from "../src/work-orders/WorkOrdersScreen";
import type { Look } from "./draw-part.ts";
import { iosWindows } from "./ios-windows.ts";
import { at, settle } from "./phone-reports-1350-draw.ts";
import { press } from "./phone-reports-1350-samples.ts";
import { asShipped, createContext, type Drawn, h } from "./render-bar.ts";
import { type Names, wiring } from "./shell-wiring.ts";
import {
  asked,
  jobId,
  movesOf,
  ok,
  phoneWork,
  reportOf,
  sent,
  ZONE,
} from "./work-report-1707-samples.ts";

// Back from a job opened from the Work report's jobs (#1707). On an iPhone
// the job was a window, and the jobs sheet asked to come up in the commit that
// closed it: UIKit refuses that, and React Native never asks again.

const reportWiring = wiring("WorkReportScreen", ["covered", "onOpenOrder"]);
const jobWiring = wiring("WorkOrderScreens", ["layered", "onOpen", "onClose"]);
const ROW = `${jobId(1)}:0`;

async function phone(platform: "ios" | "android") {
  const windows = iosWindows((path) =>
    /DetentSheet/.test(path)
      ? "jobs"
      : /LayerWindow|\/Modal>.*\/Modal>/.test(path)
        ? "job’s sheet"
        : "job",
  );
  const work = phoneWork({
    report: (query) => ok(sent(reportOf(asked(query)))),
    moves: (query) => ok(movesOf(query, 6)),
  });
  const shell = {
    open: null as WorkOrderOpen | null,
    here: true,
    sheet: false,
    /** Every window the phone was told of for the job. */
    jobWindows: 0,
  };
  const focused: { host: string }[] = [];
  const windowsOver = new Map();
  const NativeModal =
    platform === "ios"
      ? windows.NativeModal
      : ({ visible = true, children }: Record<string, unknown>) =>
          visible ? h("View", { androidWindow: true, children }) : null;
  const draw = at(
    "../test/work-report-back-probe.tsx",
    "WorkReportBackProbe",
    {
      platform,
      more: [
        "reports/WorkReportScreen.tsx",
        "reports/WorkReportSheets.tsx",
        "shell/window.tsx",
        "work-orders/job-layer.ts",
        "work-orders/WorkOrdersScreen.tsx",
      ],
    } as Look,
    {
      ...movement,
      ...report,
      ...reportWords,
      ...model,
      ...plot,
      ...storeOf,
      sessionText,
      createContext,
      useContext: (which: unknown) =>
        which && typeof which === "object" && "current" in which
          ? (which as { current: unknown }).current
          : undefined,
      Modal: asShipped,
      NativeModal,
      DetentSheet: ({ children }: Record<string, unknown>) =>
        h(NativeModal, { visible: true, children }),
      windowsOver,
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: { host: string }) => focused.push(node),
        announceForAccessibility: () => {},
      },
      useShell: () => ({
        platform,
        scheme: "light",
        fontScale: 1,
        reduceMotion: false,
        colors: humTheme.light,
        type: phoneType[platform],
      }),
      initialWindowMetrics: null,
      SafeAreaProvider: ({ children }: Record<string, unknown>) => children,
    },
  );
  const setWorkOrderOpen = (open: WorkOrderOpen | null) => {
    shell.open = open;
  };
  const show = (): Drawn => {
    const id = shell.open?.kind === "page" ? shell.open.id : null;
    let sheetUp = false;
    const drawn = draw({
      report: {
        store: work.store,
        timeZone: ZONE,
        online: true,
        openable: new Set([0, 1, 2].map(jobId)),
        nowOpener: () => () => {},
      },
      wired: (orderRemoved: boolean) => {
        const ios = platform === "ios";
        const jobClosing = orderRemoved && onJobLayer(shell.open, ios);
        // As the shell reads it while the job goes.
        sheetUp = jobClosing && windowsOver.size > 0;
        const names: Names = {
          ios,
          jobClosing,
          onJobLayer,
          sameLayer,
          sessionText,
          setWorkOrderOpen,
          workOrderOpen: shell.open,
          backlogOpen: false,
          countedWork: null,
          overReports: shell.open !== null && !orderRemoved,
          feedOpened: () => {},
        };
        return { report: reportWiring(names), job: jobWiring(names) };
      },
      job: id && { id, here: shell.here },
      onLeft: () => {
        if (sheetUp) work.store.closeJobs();
        setWorkOrderOpen(null);
      },
      sheet: shell.sheet,
    });
    if (platform === "ios") windows.commit(drawn);
    if (windows.up().includes("job")) shell.jobWindows += 1;
    return drawn;
  };
  const all = async () => {
    show();
    await settle();
    show();
    for (let n = 0; windows.moving(); n += 1) {
      assert.ok(n < 20, "the windows never come to rest");
      windows.settle();
      show();
      await settle();
    }
    await settle();
    return show();
  };
  const open = (drawn: Drawn, n: number) => {
    const row = drawn.parts.find(({ props }) => props.key === `${jobId(n)}:0`);
    const [job] = [row?.props.children].flat() as {
      props: { onPress: () => void };
    }[];
    assert.ok(job);
    job.props.onPress();
  };
  await all();
  press(await all(), "21 to 27 Dec");
  open(await all(), 1);
  return { windows, work, shell, focused, show, all };
}
type At = Awaited<ReturnType<typeof phone>>;

/** The jobs are on the phone, with their row and focus on it. */
const jobsBack = async ({ windows, work, focused, all }: At) => {
  const drawn = await all();
  assert.deepEqual(windows.refused, [], "the phone refused a window");
  assert.deepEqual(windows.up(), ["jobs"]);
  assert.equal(work.store.jobs()?.back, ROW);
  focused.length = 0;
  await after(600);
  await all();
  const row = drawn.parts.find(({ props }) => props.key === ROW);
  assert.ok(row);
  assert.equal(focused.length, 1, "focus moves once");
  assert.ok(focused[0]?.host.startsWith(row.path), "to the job’s row");
};

describe("back from a job opened from the Work report’s jobs", () => {
  it("shows the jobs again on an iPhone, with no window to wait for", async () => {
    const at = await phone("ios");
    press(await at.all(), "Back to Work");
    await jobsBack(at);
    assert.equal(at.shell.jobWindows, 0, "the job is in the app’s own window");
  });

  it("shows them on an iPhone when the job leaves the phone", async () => {
    const at = await phone("ios");
    await at.all();
    at.shell.here = false;
    await jobsBack(at);
    assert.equal(at.shell.jobWindows, 0);
  });

  it("leaves the report in sight when a sheet of that job goes too", async () => {
    const at = await phone("ios");
    await at.all();
    at.shell.sheet = true;
    await at.all();
    assert.deepEqual(at.windows.up(), ["job’s sheet"]);
    at.shell.here = false;
    await at.all();
    assert.deepEqual(at.windows.refused, []);
    assert.deepEqual(at.windows.up(), []);
    assert.equal(at.work.store.jobs(), null, "not a sheet no one can see");
  });

  it("stays where it is for another job from that one", async () => {
    const at = await phone("ios");
    await at.all();
    const next = sameLayer(at.shell.open, { kind: "page", id: jobId(2) });
    at.shell.open = next;
    await at.all();
    press(await at.all(), "Back to Work");
    await jobsBack(at);
    assert.equal(at.shell.jobWindows, 0);
  });

  it("keeps the job in a window on Android", async () => {
    const at = await phone("android");
    const drawn = await at.all();
    const back = drawn.parts.find(
      ({ props }) => props.label === "Back to Work",
    );
    assert.ok(
      drawn.parts.some(
        ({ path, props }) => props.androidWindow && back?.path.startsWith(path),
      ),
    );
    press(drawn, "Back to Work");
    await at.all();
    assert.equal(at.work.store.jobs()?.back, ROW);
  });
});
