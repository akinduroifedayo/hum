import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { ReportEvidenceAsk, ReportEvidencePage } from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import ts from "typescript";
import { stateTag } from "../src/locations/view.ts";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import type { WorkOrderOpen } from "../src/work-orders/WorkOrdersScreen";
import { type Look, platforms } from "./draw-part.ts";
import { iosWindows, type LastDismiss, type Touches } from "./ios-windows.ts";
import {
  chartId,
  customProps,
  definition,
  type Net,
  REPORT,
} from "./phone-reports-1350-custom.ts";
import { at, scrolls, settle } from "./phone-reports-1350-draw.ts";
import { NOW, press, uuid } from "./phone-reports-1350-samples.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import { asShipped, createContext, type Drawn, h } from "./render-bar.ts";

// A job opened from a stop, or from a report's Records (#1734). On an iPhone
// it came up behind windows still on their way out: UIKit refused it, and the
// shell stayed covered by nothing. Once it waited for the last one to go, that
// one's event came late or never. Now it is drawn in the app itself, under the
// sheets, and waits for nothing. Drawn from the shipped source with
// `PhoneShell`'s own wiring, over an iPhone that refuses to present while it is
// presenting or dismissing. Invented data.

mock.timers.enable({ apis: ["Date", "setInterval"], now: NOW });
after(() => mock.timers.reset());

const say = t as (key: string, given?: Record<string, string>) => string;
const LINK = say("mobile.stops.link");
const ORDER = say("mobile.stops.workOrder");
const RECORDS = "View records behind Work orders";
const PUMP = uuid(700);
const minutes = (n: number) => new Date(NOW + n * 60_000).toISOString();
const order = (n: number) => ({
  id: uuid(800 + n),
  asset_id: PUMP,
  status: "in_progress",
  code: `WO-07${10 + n}`,
  title: "Align case sealer drive",
  lead_id: "bo",
  assignee_ids: [],
  crew_id: null,
});
const ROW_ORDER = 1;
type StopEvent = Extract<
  ReportEvidencePage,
  { source: "asset_stops" }
>["rows"][number];

/** Only the chart whose records are read: the rest is slow to draw. */
const { pages } = definition;
const tab = pages?.tabs[0];
assert.ok(pages && tab);
const oneChart = {
  ...definition,
  charts: definition.charts.filter(({ id }) => id === chartId(1)),
  pages: {
    ...pages,
    tabs: [
      {
        ...tab,
        groups: tab.groups.map((group) => ({
          ...group,
          blocks: group.blocks.slice(0, 1),
        })),
      },
    ],
    connections: [],
    links: [],
  },
} as typeof definition;

/** What `PhoneShell` hands a report and a job, read out of its own source. */
const shellTree = ts.createSourceFile(
  "PhoneShell.tsx",
  readFileSync(new URL("../src/shell/PhoneShell.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
type Names = Record<string, unknown>;
const found = (
  what: string,
  is: (node: ts.Node) => ts.Expression | undefined,
) => {
  const find = (node: ts.Node): ts.Expression | undefined =>
    is(node) ?? ts.forEachChild(node, find);
  const expression = find(shellTree);
  assert.ok(expression, `PhoneShell has no ${what}`);
  const { outputText } = ts.transpileModule(`(${expression.getText()})`, {
    fileName: "attribute.tsx",
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const js = outputText.replace(/^"use strict";/, "").trim();
  return new Function("names", `with (names) { return ${js} }`) as (
    names: Names,
  ) => unknown;
};
const wiring = (tag: string, attributes: string[]) => {
  const read = attributes.map(
    (name) =>
      [
        name,
        found(`${tag} ${name}`, (node) =>
          ts.isJsxAttribute(node) &&
          node.name.getText() === name &&
          node.parent.parent.tagName.getText() === tag &&
          node.initializer &&
          ts.isJsxExpression(node.initializer)
            ? node.initializer.expression
            : undefined,
        ),
      ] as const,
  );
  return (names: Names) =>
    Object.fromEntries(read.map(([name, value]) => [name, value(names)]));
};
const reportWiring = wiring("CustomReportScreen", [
  "covered",
  "openable",
  "onOpenOrder",
  "stops",
]);
const jobWiring = wiring("WorkOrderScreens", ["layered", "onClose"]);
const assetWiring = found("openAssetOrder", (node) =>
  ts.isVariableDeclaration(node) && node.name.getText() === "openAssetOrder"
    ? node.initializer
    : undefined,
);
const React = {
  createElement: (type: unknown, props: Record<string, unknown> | null) =>
    h(type, props ?? {}),
};

interface Scene {
  from?: "records" | "asset";
  row?: "alone" | "among several";
  linked?: boolean;
  /** How many jobs `Link work order` offers. */
  orders?: number;
  /** More records than one page holds. */
  many?: boolean;
  /** How the phone tells that the last window has gone. */
  last?: LastDismiss;
  touches?: Touches;
  /** The machine is still stopped. */
  running?: boolean;
  reduceMotion?: boolean;
}
/** The shell's root with a report or a machine open in it, on one phone. */
async function phone(
  platform: (typeof platforms)[number],
  {
    from = "records",
    row = "alone",
    linked = false,
    orders = 1,
    many,
    last,
    touches,
    running,
    reduceMotion = false,
  }: Scene = {},
) {
  const windows = iosWindows(
    (path) =>
      /OptionSheet/.test(path)
        ? "Link"
        : /JobSheet/.test(path)
          ? "job’s sheet"
          : /StopForm/.test(path)
            ? "form"
            : /StopsSheet/.test(path)
              ? "stop"
              : /RecordsSheet/.test(path)
                ? "Records"
                : "job",
    last,
    touches,
  );
  let stop = {
    id: uuid(710),
    site_id: "site",
    asset_id: PUMP,
    work_order_id: linked ? order(ROW_ORDER).id : null,
    stopped_at: minutes(-20),
    restarted_at: running ? null : (minutes(-10) as string | null),
    planned: "unknown",
    start_uncertain: false,
    version: 1,
    recorded_by: "Ana Duarte",
    reached_at: minutes(-9),
    sync: "synced",
  };
  const changes: unknown[] = [];
  const workOrders = {
    timeZone: "America/Chicago",
    assets: [{ id: PUMP, name: "Case packer", state: "in_service" }],
    personName: "Ana Duarte",
    personId: "bo",
    roles: ["Supervisor"],
    schedule: { crews: [] },
    downtime: {
      change: (_: string, change: { work_order_id: string }) => {
        changes.push(change);
        stop = { ...stop, work_order_id: change.work_order_id };
        return { ok: true };
      },
    },
    may: () => true,
    orders: Array.from({ length: orders }, (_, i) => order(i + 1)),
    stopsOf: () => [stop],
  };
  const event = (n: number, stops: object[]): StopEvent =>
    ({
      asset: { id: PUMP, code: `CP-${n}`, name: `Case packer ${n}` },
      from: minutes(-20 - n),
      to: minutes(-10 - n),
      ongoing: false,
      counted: true,
      stops,
    }) as unknown as StopEvent;
  const ref = { id: order(ROW_ORDER).id, code: order(ROW_ORDER).code };
  const bare = { ...stop, work_order: null };
  const events = [
    event(0, [
      bare,
      ...(row === "alone" ? [] : [{ ...bare, id: uuid(711), work_order: ref }]),
    ]),
    // One whose only stop names its job: a work order row of Records' own.
    event(1, [{ ...bare, id: uuid(712), work_order: ref }]),
    ...Array.from({ length: many ? 220 : 3 }, (_, i) =>
      event(i + 2, [{ ...bare, id: uuid(2000 + i) }]),
    ),
  ];
  const report = customProps({
    published: oneChart,
    net: {
      page: ({ from: first, limit }: ReportEvidenceAsk) => ({
        source: "asset_stops",
        rows: events.slice(first, first + limit),
        next: first + limit < events.length ? first + limit : null,
      }),
    } as Partial<Net>,
  });
  void report.store.open(REPORT, null);
  await settle();

  type Page = Extract<WorkOrderOpen, { kind: "page" }>;
  const shell = {
    open: null as Page | null,
    /** Where a screen reader's focus was moved to, newest last. */
    focus: [] as { host: string }[],
    /** One of the job's own sheets is asked for. */
    sheet: false,
    /** Every time the shell was asked for a job. */
    asked: [] as string[],
  };
  const setWorkOrderOpen = (open: typeof shell.open) => {
    shell.open = open;
    if (!open) return;
    shell.asked.push(open.id);
  };
  const focusBack = { current: null as (() => void) | null };
  const openAssetOrder = assetWiring({
    focusBack,
    setWorkOrderOpen,
    assets: { asset: { code: "CP-04" } },
  });
  const windowsOver = new Map();
  const reveal = createContext(() => {});
  const draw = at(
    "../test/stop-handoff-probe.tsx",
    "HandoffProbe",
    {
      platform,
      more: [
        "reports/CustomReportScreen.tsx",
        "assets/Stops.tsx",
        "assets/DowntimePanel.tsx",
        "shell/window.tsx",
        "work-orders/job-layer.ts",
        "work-orders/WorkOrdersScreen.tsx",
      ],
    } as Look,
    {
      createContext,
      useContext: (which: unknown) =>
        which === "reveal"
          ? reveal.current
          : which === "scale"
            ? undefined
            : which && typeof which === "object" && "current" in which
              ? (which as { current: unknown }).current
              : {},
      Modal: asShipped,
      NativeModal:
        platform === "ios"
          ? windows.NativeModal
          : ({ visible = true, children }: Record<string, unknown>) =>
              visible ? h("View", { children }) : null,
      windowsOver,
      AccessibilityInfo: {
        setAccessibilityFocus: (host: { host: string }) =>
          shell.focus.push(host),
      },
      useShell: () => ({
        platform,
        scheme: "light",
        fontScale: 1,
        reduceMotion,
        motion: { pressScale: 0.97 },
        colors: humTheme.light,
        type: phoneType[platform],
      }),
      systemWindows: new Set(),
      initialWindowMetrics: null,
      SafeAreaProvider: ({ children }: Record<string, unknown>) => children,
      stateTag,
      OwnInsets: ({ children }: Record<string, unknown>) => children,
      ...(await import("../src/assets/stops.ts")),
    },
  );
  const show = (): Drawn => {
    const held = workOrders.orders.find(({ id }) => id === shell.open?.id);
    const drawn = draw({
      from,
      report,
      machine: {
        data: workOrders,
        asset: workOrders.assets[0],
        onOpenOrder: openAssetOrder,
      },
      wired: ({ StopsSheet, jobClosing }: Names) => {
        const names = {
          React,
          StopsSheet,
          jobClosing,
          ios: platform === "ios",
          onJobLayer,
          pmTrail: [],
          workOrderOpen: jobClosing ? null : shell.open,
          customName: "Downtime this week",
          reportOrders: new Set(workOrders.orders.map(({ id }) => id)),
          workOrders,
          setWorkOrderOpen,
          feedOpened: () => {},
        };
        return { report: reportWiring(names), job: jobWiring(names) };
      },
      job: shell.open && { id: shell.open.id, here: held !== undefined },
      // As the shell does for a job that left this phone.
      onLeft: () => {
        report.store.closeRecords();
        setWorkOrderOpen(null);
      },
      sheet: shell.sheet,
      onSheet: () => {
        shell.sheet = true;
      },
    });
    if (!shell.open) {
      focusBack.current?.();
      focusBack.current = null;
    }
    if (platform === "ios") windows.commit(drawn);
    return drawn;
  };
  const read = async () => {
    show();
    await settle();
    return show();
  };
  const all = async () => {
    await read();
    let steps = 0;
    while (windows.moving()) {
      windows.settle();
      show();
      steps += 1;
      assert.ok(steps < 20, "the windows never come to rest");
    }
    return read();
  };
  const page = {
    windows,
    windowsOver,
    shell,
    workOrders,
    report,
    changes,
    log: windows.log,
    show,
    read,
    /** Until the phone stands still. */
    all,
    /** The phone finishes one move. */
    async step() {
      windows.settle();
      return read();
    },
    async press(label: string) {
      assert.equal(await page.touch(label), true, `${label} is out of reach`);
      return read();
    },
    /** A finger on a button: false where something else takes the touch. */
    async touch(label: string) {
      const drawn = await read();
      if (platform === "ios") {
        const at = drawn.parts.find(
          ({ type, props }) =>
            type === "Press" && String(props.label).startsWith(label),
        );
        assert.ok(at, `no ${label}`);
        if (!windows.reaches(at.path, drawn)) return false;
      }
      press(drawn, label);
      return true;
    },
    /** What a screen reader was last sent to. */
    focused() {
      const host = shell.focus.at(-1)?.host;
      const part = show().parts.find(({ path }) => path === host);
      return part && String(part.props.label ?? part.props.children);
    },
    /**
     * What the person sees once the phone stands still: the job, in a window
     * or in the app's own, with nothing over it.
     */
    async jobShown() {
      const drawn = await this.all();
      const job = jobIn(drawn);
      if (!job) return false;
      const up = windows.up();
      return up.length === 0
        ? !drawn.parts.some(
            ({ path, props }) => props.native && job.path.startsWith(path),
          )
        : up.length === 1 && up[0] === "job";
    },
    /** To the stop's own sheet. */
    async toStop() {
      if (from === "records") {
        press(await read(), RECORDS);
        await all();
      }
      press(
        await read(),
        from === "asset"
          ? stopLabel(await read())
          : row === "alone"
            ? "CP-0 Case packer 0"
            : (say("mobile.stops.from", { start: "~" }).split("~")[0] ?? ""),
      );
      return all();
    },
    async link(settled = true) {
      await this.press(LINK);
      await all();
      await this.press(order(ROW_ORDER).code);
      return settled ? all() : show();
    },
  };
  return page;
}
const jobIn = (drawn: Drawn) =>
  drawn.parts.find(
    ({ type, props }) => type === "HumText" && props.children === "job",
  );
const stopLabel = (drawn: Drawn) => {
  const line = heard(drawn).find((each) => /^\[.*10 min/.test(each));
  assert.ok(
    line,
    `${heard(drawn).join("\n")} ${drawn.parts.map((p) => p.path.split("/").at(-1)).join(" ")}`,
  );
  return line.slice(1).split("]")[0] as string;
};

/** The phone stands still, and shows what React Native thinks it shows. */
const sound = ({ windows }: Awaited<ReturnType<typeof phone>>) => {
  assert.deepEqual(windows.refused, [], "the phone refused a window");
  assert.equal(windows.unseen(), 0, "a window React Native can’t show");
  assert.equal(windows.moving(), false);
};
const since = (log: string[], from: number) => log.slice(from);

const starts: [string, Scene][] = [];
for (const from of ["records", "asset"] as const)
  for (const row of from === "asset"
    ? (["alone"] as const)
    : (["alone", "among several"] as const))
    for (const [how, scene] of [
      ["already linked", { linked: true }],
      ["just linked from a short list", { orders: 5 }],
      ["just linked from a long list", { orders: 12 }],
    ] as const)
      starts.push([
        `${from === "asset" ? "a machine’s page" : `Records, a stop ${row}`}, ${how}`,
        { from, row, ...scene },
      ]);

const RESTART = say("mobile.assets.DowntimePanel.AssetDowntimePanel.label.2");
const CORRECT = say("mobile.assets.DowntimePanel.AssetDowntimePanel.label.4");
const UNLINK = say("mobile.stops.unlink");
type At = Awaited<ReturnType<typeof phone>>;

/** Every way to a job that leaves a sheet, and what it leaves up. */
const handoffs: {
  name: string;
  scene: Scene;
  /** What the job is opened from, once it is on screen. */
  to: (at: At) => Promise<unknown>;
  row: string;
  gone: string[];
  /** What a screen reader goes back to. */
  back: RegExp;
}[] = [
  ...starts.map(([name, scene]) => ({
    name,
    scene,
    to: async (at: At) => {
      await at.toStop();
      if (!scene.linked) await at.link();
    },
    row: ORDER,
    gone:
      scene.from === "asset" ? ["stop gone"] : ["stop gone", "Records gone"],
    back:
      scene.from === "asset"
        ? /10 min/
        : scene.row === "alone"
          ? /^CP-0 Case packer 0/
          : new RegExp(
              `^${say("mobile.stops.from", { start: "~" }).split("~")[0]}`,
            ),
  })),
  ...(
    [
      ["alone", "CP-1 Case packer 1,"],
      ["among several", "Open WO-0711"],
    ] as const
  ).map(([row, label]) => ({
    name: `Records’ own row, ${row}`,
    scene: { row } as Scene,
    to: async (at: At) => {
      press(await at.read(), RECORDS);
      await at.all();
    },
    row: label,
    gone: ["Records gone"],
    back: new RegExp(`^${label}`),
  })),
];

describe("iPhone: a job opened from a sheet is there as the sheet leaves", () => {
  for (const { name, scene, to, row, gone, back } of handoffs)
    for (const last of ["prompt", "held", "never"] as const)
      for (const reduceMotion of [false, true]) {
        const how = `${last}${reduceMotion ? ", Reduce Motion" : ""}: ${name}`;
        const under = scene.from === "asset" ? [] : ["Records"];
        const ready = async () => {
          const at = await phone("ios", { ...scene, last, reduceMotion });
          await to(at);
          sound(at);
          return at;
        };

        it(`${how}: under it at the tap, once, and nothing is presented`, async () => {
          const at = await ready();
          const from = at.log.length;
          const drawn = await at.read();
          press(drawn, row);
          press(drawn, row);
          const now = at.show();
          assert.ok(jobIn(now), "the job waits for something");
          assert.equal(at.windows.moving(), true, "the sheets are leaving");
          assert.equal(at.focused(), "job", "VoiceOver goes to its title");
          assert.equal(await at.jobShown(), true);
          assert.deepEqual(since(at.log, from), gone);
          assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
          sound(at);
          // An event that comes late does nothing.
          at.windows.wake();
          assert.equal(await at.jobShown(), true);
          assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
          assert.equal(at.log.length, from + gone.length);
        });

        it(`${how}: Back, then the same row again`, async () => {
          const at = await ready();
          await at.press(row);
          // While a sheet is leaving, a finger doesn’t reach Back.
          assert.equal(await at.touch("Back"), false);
          assert.ok(at.shell.open);
          await at.all();
          await at.press("Back");
          const drawn = await at.all();
          assert.equal(jobIn(drawn), undefined);
          assert.deepEqual(at.windows.up(), under);
          // Records has its rows in place again.
          if (under.length > 0) laidOut(drawn);
          assert.match(at.focused() ?? "", back);
          sound(at);
          if (row === ORDER) await at.toStop();
          await at.press(row);
          assert.equal(await at.jobShown(), true);
          sound(at);
        });

        it(`${how}: the job leaves this phone, at once or later`, async () => {
          for (const later of [false, true]) {
            const at = await ready();
            await at.press(row);
            if (later) await at.all();
            const from = at.log.length;
            at.workOrders.orders = [];
            await at.all();
            at.windows.wake();
            const drawn = await at.all();
            assert.equal(at.shell.open, null, "nothing covers the page");
            assert.equal(jobIn(drawn), undefined);
            assert.deepEqual(at.windows.up(), []);
            assert.ok(
              !since(at.log, from).some((line) => line.endsWith("presented")),
              "something opened by itself",
            );
            sound(at);
          }
        });
      }

  for (const last of ["prompt", "held", "never"] as const) {
    for (const { name, orders } of [
      { name: "a short list", orders: 5 },
      { name: "a long list", orders: 12 },
    ])
      for (const from of ["records", "asset"] as const)
        it(`${last}: ${from}, pressed while Link’s ${name} is still going`, async () => {
          const at = await phone("ios", { from, orders, last });
          await at.toStop();
          await at.link(false);
          assert.equal(at.windows.moving(), true);
          await at.press(ORDER);
          assert.equal(await at.jobShown(), true);
          assert.equal(at.changes.length, 1);
          sound(at);
        });

    for (const [form, scene] of [
      [RESTART, { running: true }],
      [CORRECT, {}],
      [UNLINK, {}],
    ] as [string, Scene][])
      it(`${last}: pressed just as ${form} closes`, async () => {
        const at = await phone("ios", { linked: true, last, ...scene });
        await at.toStop();
        await at.press(form);
        await at.all();
        assert.deepEqual(at.windows.up(), ["Records", "stop", "form"]);
        at.windows.swipe("form");
        at.show();
        assert.equal(at.windows.moving(), true);
        await at.press(ORDER);
        assert.equal(await at.jobShown(), true);
        sound(at);
      });

    for (const [how, meanwhile, up] of [
      ["Refresh", (at) => void at.report.store.refresh(), []],
      [
        "a check of the report",
        (at) => void at.report.store.recheck(),
        ["Records"],
      ],
      ["Records closed", (at) => at.report.store.closeRecords(), []],
    ] as [string, (at: At) => void, string[]][])
      for (const later of [false, true])
        it(`${last}: ${how} ${later ? "once the job is up" : "as the sheets leave"}`, async () => {
          const at = await phone("ios", { linked: true, last });
          await at.toStop();
          await at.press(ORDER);
          if (later) await at.all();
          meanwhile(at);
          assert.equal(await at.jobShown(), true);
          at.windows.wake();
          assert.equal(await at.jobShown(), true);
          await at.press("Back");
          await at.all();
          assert.deepEqual(at.windows.up(), up);
          sound(at);
        });

    for (const later of [false, true])
      it(`${last}: the site, the access or the person goes, ${later ? "later" : "at once"}`, async () => {
        const at = await phone("ios", { linked: true, last });
        await at.toStop();
        await at.press(ORDER);
        if (later) await at.all();
        // The shell drops the job and the report’s records with any of them.
        at.report.store.closeRecords();
        at.shell.open = null;
        const from = at.log.length;
        await at.all();
        at.windows.wake();
        await at.all();
        assert.deepEqual(at.windows.up(), []);
        assert.ok(!since(at.log, from).some((l) => l.endsWith("presented")));
        assert.equal(at.shell.open, null);
        sound(at);
      });

    it(`${last}: the job’s own sheet opens once a finger reaches it`, async () => {
      const at = await phone("ios", { linked: true, last });
      await at.toStop();
      await at.press(ORDER);
      assert.equal(await at.touch("Change status"), false);
      await at.all();
      await at.press("Change status");
      await at.all();
      assert.deepEqual(at.windows.up(), ["job’s sheet"]);
      // It stands over the job, so a pressed notification is dropped, as it
      // was over the job’s own window (`useTapInTheClear`).
      assert.equal(at.windowsOver.size, 1);
      sound(at);
    });
  }

  it("the sheets keep their own motion, and the job has none", async () => {
    for (const reduceMotion of [false, true]) {
      const at = await phone("ios", { linked: true, reduceMotion });
      const drawn = await at.toStop();
      const motions = drawn.parts
        .filter((p) => p.props.presentationStyle === "formSheet")
        .map((p) => p.props.animationType);
      assert.ok(motions.length > 0);
      for (const each of motions)
        assert.equal(each, reduceMotion ? "fade" : "slide");
      await at.press(ORDER);
      const job = jobIn(await at.all());
      assert.doesNotMatch(job?.path ?? "", /Modal|Animated/);
    }
  });

  // NOT a guarantee: `onJobLayer` relies on UIKit keeping a finger off the app
  // until a window has gone, and no device has shown that yet. If one gets
  // through, this is what breaks, and Hum needs a guard after all.
  it("ASSUMPTION: a finger let through while a sheet leaves would strand a window", async () => {
    const early = { linked: true, touches: "let through" } as const;
    const back = await phone("ios", early);
    await back.toStop();
    await back.press(ORDER);
    assert.equal(await back.touch("Back"), true);
    await back.all();
    assert.deepEqual(back.windows.up(), []);
    assert.equal(back.windows.unseen(), 1, "Records, which nobody sees");

    const sheet = await phone("ios", early);
    await sheet.toStop();
    await sheet.press(ORDER);
    assert.equal(await sheet.touch("Change status"), true);
    await sheet.all();
    assert.deepEqual(sheet.windows.up(), []);
    assert.equal(sheet.windows.unseen(), 1, "the job’s sheet");
  });
});

describe("which jobs are drawn in the app", () => {
  const page = { kind: "page", id: "1" } as const;
  it("only one from a sheet, and only on an iPhone", () => {
    assert.equal(onJobLayer({ ...page, layer: true }, true), true);
    assert.equal(onJobLayer({ ...page, layer: true }, false), false);
    assert.equal(onJobLayer(page, true), false);
    assert.equal(onJobLayer({ kind: "new", layer: true }, true), false);
    assert.equal(onJobLayer(null, true), false);
  });
  it("the next job, or its form, stays where the first was", () => {
    const from = { ...page, layer: true } as const;
    assert.deepEqual(sameLayer(from, { kind: "page", id: "2" }), {
      kind: "page",
      id: "2",
      layer: true,
    });
    assert.deepEqual(sameLayer(from, { kind: "new" }), {
      kind: "new",
      layer: true,
    });
    assert.equal(sameLayer(from, null), null);
    assert.deepEqual(sameLayer(page, page), page);
    assert.deepEqual(sameLayer(from, { kind: "week" }), { kind: "week" });
  });
  it("the other ways to a job keep its window", () => {
    // The shell asks for the layer in two places, and only when told a sheet
    // is leaving.
    const source = shellTree.getText();
    assert.equal(source.match(/layer: true/g)?.length, 2);
    let open: WorkOrderOpen | null = null;
    const names = {
      setWorkOrderOpen: (next: WorkOrderOpen) => {
        open = next;
      },
      customName: "Downtime this week",
      focusBack: { current: null },
      assets: { asset: { code: "CP-04" } },
      pmTrail: [],
      workOrderOpen: null,
      jobClosing: false,
      reportOrders: null,
      workOrders: null,
      React,
    };
    // Combined records, and a machine’s own link.
    const report = reportWiring(names).onOpenOrder as (id: string) => void;
    const machine = assetWiring(names) as (id: string) => void;
    for (const ask of [report, machine]) {
      ask("1");
      assert.equal(onJobLayer(open, true), false);
    }
  });
  it("the shell hides its messages, and closes a job that has left", () => {
    const source = shellTree.getText();
    assert.match(
      source,
      /styles\.messages,[\s\S]{0,200}?onJobLayer\(workOrderOpen, ios\) && styles\.hidden/,
    );
    assert.match(
      source,
      /if \(!orderRemoved\) return;\s*if \(jobId !== null\) reader\?\.closeRecords\(\);\s*setWorkOrderOpenIn\(null\)/,
    );
  });
});

// On the phone the last window's `onDismiss` came seconds late, or never, and
// the bare report stood there. Nobody touches it in these.
describe("iPhone: the job shows, whenever the last window’s event comes", () => {
  const ways: [
    string,
    Scene,
    (at: Awaited<ReturnType<typeof phone>>) => Promise<unknown>,
  ][] = [
    ...starts.map(
      ([name, scene]) =>
        [
          name,
          scene,
          async (at) => {
            await at.toStop();
            if (!scene.linked) await at.link();
            await at.press(ORDER);
          },
        ] as (typeof ways)[number],
    ),
    ...(
      [
        ["alone", "CP-1 Case packer 1,"],
        ["among several", "Open WO-0711"],
      ] as const
    ).map(
      ([row, label]) =>
        [
          `Records’ own row, ${row}`,
          { row },
          async (at) => {
            press(await at.read(), RECORDS);
            press(await at.all(), label);
          },
        ] as (typeof ways)[number],
    ),
  ];
  for (const last of ["held", "never"] as const)
    for (const [name, scene, open] of ways)
      it(`${last}: ${name}`, async () => {
        const at = await phone("ios", { ...scene, last });
        await open(at);
        assert.equal(await at.jobShown(), true, `up: ${at.windows.up()}`);
        assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
        sound(at);
        // Its event, when it comes, changes nothing.
        at.windows.wake();
        assert.equal(await at.jobShown(), true);
        assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
      });

  for (const last of ["held", "never"] as const)
    for (const [how, meanwhile] of [
      ["Refresh", (at) => void at.report.store.refresh()],
      ["a check of the report", (at) => void at.report.store.recheck()],
      ["Records closed", (at) => at.report.store.closeRecords()],
    ] as [string, (at: Awaited<ReturnType<typeof phone>>) => void][])
      it(`${last}: ${how} in between loses nothing`, async () => {
        const at = await phone("ios", { linked: true, last });
        await at.toStop();
        await at.press(ORDER);
        await at.all();
        meanwhile(at);
        await at.all();
        at.windows.wake();
        assert.equal(await at.jobShown(), true, `up: ${at.windows.up()}`);
      });

  // A finger on Refresh wakes the phone before the press lands, so an event
  // that was only waiting brings the job first (#1734’s v02 didn’t).
  it("held: a touch brings a waiting event before what it presses", async () => {
    const at = await phone("ios", { linked: true, last: "held" });
    await at.toStop();
    await at.press(ORDER);
    await at.all();
    at.windows.wake();
    await at.all();
    void at.report.store.refresh();
    assert.equal(await at.jobShown(), true);
  });
});

/** A report’s Records read on to a second page, and down it. */
const scrolledTo = (drawn: Drawn, y: number) => {
  const scrolling = drawn.parts.filter((p) => p.props.onScroll).at(-1);
  assert.ok(scrolling);
  (scrolling.props.onScroll as (event: object) => void)({
    nativeEvent: { contentOffset: { y } },
  });
};
const laidOut = (drawn: Drawn) => {
  for (const { props } of drawn.parts)
    if (props.onLayout)
      (props.onLayout as (event: object) => void)({
        nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 9000 } },
      });
};

for (const platform of platforms) {
  describe(`${platform}: Back from a job`, () => {
    for (const via of ["a stop", "a row of its own"])
      it(`from ${via} comes to the same Records, as far down`, async () => {
        const at = await phone(platform, { linked: true, many: true });
        press(await at.read(), RECORDS);
        await at.all();
        await at.press("Show more");
        const drawn = await at.all();
        const lines = heard(drawn);
        assert.ok(lines.filter((l) => l.includes("Case packer")).length > 100);
        scrolledTo(drawn, 4200);
        if (via === "a stop") {
          press(await at.read(), "CP-0 Case packer 0");
          await at.all();
          await at.press(ORDER);
        } else await at.press("CP-1 Case packer 1,");
        await at.all();
        assert.equal(at.shell.open?.returnLabel, "Downtime this week");
        const from = scrolls.length;
        at.shell.open = null;
        const back = await at.all();
        assert.deepEqual(heard(back), lines);
        laidOut(back);
        assert.deepEqual(scrolls.slice(from), [{ y: 4200, animated: false }]);
      });
  });
}

describe("Android opens the job at once", () => {
  for (const [name, scene] of starts)
    it(name, async () => {
      const at = await phone("android", scene);
      await at.toStop();
      if (!scene.linked) await at.link();
      const drawn = await at.read();
      press(drawn, ORDER);
      assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
      const now = heard(at.show());
      assert.ok(!now.some((line) => line.startsWith(`[${ORDER}`)));
      const job = jobIn(at.show());
      assert.match(job?.path ?? "", /RecordWindow.*Modal/, "in its own window");
    });
});
