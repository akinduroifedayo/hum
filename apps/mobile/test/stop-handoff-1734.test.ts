import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { ReportEvidenceAsk, ReportEvidencePage } from "@hum/session";
import ts from "typescript";
import { stateTag } from "../src/locations/view.ts";
import { type Look, platforms } from "./draw-part.ts";
import { iosWindows, type LastDismiss } from "./ios-windows.ts";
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
// it came up behind windows still on their way out: UIKit refused it, React
// Native never asked again, and the shell stayed covered by nothing. Drawn
// from the shipped source with `PhoneShell`'s own wiring, over an iPhone that
// refuses to present while it is presenting or dismissing. Invented data.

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

/** What `PhoneShell` hands a report, read out of its own source. */
const wiring = (() => {
  const tree = ts.createSourceFile(
    "PhoneShell.tsx",
    readFileSync(
      new URL("../src/shell/PhoneShell.tsx", import.meta.url),
      "utf8",
    ),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  return ["covered", "openable", "onOpenOrder", "stops"].map((name) => {
    const find = (node: ts.Node): ts.Expression | undefined =>
      ts.isJsxAttribute(node) &&
      node.name.getText() === name &&
      node.parent.parent.tagName.getText() === "CustomReportScreen" &&
      node.initializer &&
      ts.isJsxExpression(node.initializer)
        ? node.initializer.expression
        : ts.forEachChild(node, find);
    const found = find(tree);
    assert.ok(found, `PhoneShell gives a report no ${name}`);
    const { outputText } = ts.transpileModule(`(${found.getText()})`, {
      fileName: "attribute.tsx",
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
      },
    });
    const js = outputText.replace(/^"use strict";/, "").trim();
    return [
      name,
      new Function("names", `with (names) { return ${js} }`),
    ] as const;
  });
})();
const reportWiring = (names: Record<string, unknown>) =>
  Object.fromEntries(wiring.map(([name, read]) => [name, read(names)]));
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
  }: Scene = {},
) {
  const windows = iosWindows(
    (path) =>
      /OptionSheet/.test(path)
        ? "Link"
        : /StopsSheet/.test(path)
          ? "stop"
          : /RecordsSheet/.test(path)
            ? "Records"
            : "job",
    last,
  );
  let stop = {
    id: uuid(710),
    site_id: "site",
    asset_id: PUMP,
    work_order_id: linked ? order(ROW_ORDER).id : null,
    stopped_at: minutes(-20),
    restarted_at: minutes(-10) as string | null,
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

  const shell = {
    open: null as { kind: "page"; id: string; returnLabel: string } | null,
    /** Every time the shell was asked for a job. */
    asked: [] as string[],
  };
  const setWorkOrderOpen = (open: typeof shell.open) => {
    shell.open = open;
    if (!open) return;
    shell.asked.push(open.id);
  };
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
        onOpenOrder: (id: string) =>
          setWorkOrderOpen({ kind: "page", id, returnLabel: "CP-04" }),
      },
      wired: ({ StopsSheet }: Record<string, unknown>) =>
        reportWiring({
          React,
          StopsSheet,
          pmTrail: [],
          workOrderOpen: shell.open,
          customName: "Downtime this week",
          reportOrders: new Set(workOrders.orders.map(({ id }) => id)),
          workOrders,
          setWorkOrderOpen,
        }),
      job: held ? h("View", { accessible: true, label: "job" }) : null,
    });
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
      press(await read(), label);
      return read();
    },
    /**
     * What the person sees once the phone stands still: the job, in a window
     * or in the app's own, with nothing over it.
     */
    async jobShown() {
      const drawn = await this.all();
      const job = drawn.parts.find(({ props }) => props.label === "job");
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

describe("iPhone: a job opened from a stop", () => {
  for (const [name, scene] of starts) {
    const under = scene.from === "asset" ? [] : ["Records gone"];
    const ready = async () => {
      const at = await phone("ios", scene);
      await at.toStop();
      if (!scene.linked) await at.link();
      sound(at);
      return at;
    };

    it(`${name}: each window goes, then the job comes, once`, async () => {
      const at = await ready();
      const from = at.log.length;
      if (!scene.linked) assert.equal(at.log.at(-1), "Link gone");
      await at.press(ORDER);
      await at.all();
      sound(at);
      assert.deepEqual(since(at.log, from), [
        "stop gone",
        ...under,
        "job presented",
      ]);
      assert.deepEqual(at.windows.up(), ["job"]);
      assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
    });

    it(`${name}: pressed twice, one job`, async () => {
      const at = await ready();
      const drawn = await at.read();
      press(drawn, ORDER);
      press(drawn, ORDER);
      await at.all();
      sound(at);
      assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
      assert.deepEqual(at.windows.up(), ["job"]);
    });

    it(`${name}: swiped away on its way, no job and nothing left over`, async () => {
      for (const which of scene.from === "asset"
        ? ["stop"]
        : ["stop", "Records"]) {
        const at = await ready();
        await at.press(ORDER);
        if (which === "Records") await at.step();
        at.windows.swipe(which);
        await at.all();
        assert.deepEqual(at.shell.asked, [], which);
        assert.deepEqual(
          at.windows.up(),
          which === "stop" && scene.from === "records" ? ["Records"] : [],
          which,
        );
        sound(at);
        // And the way to the job still works.
        await at.toStop();
        await at.press(ORDER);
        await at.all();
        assert.deepEqual(at.windows.up(), ["job"], which);
        sound(at);
      }
    });

    it(`${name}: the job taken away on the way, the page is there again`, async () => {
      const at = await ready();
      await at.press(ORDER);
      at.workOrders.orders = [];
      await at.all();
      assert.deepEqual(at.shell.asked, []);
      assert.equal(at.shell.open, null, "the page isn’t covered by nothing");
      assert.deepEqual(
        at.windows.up(),
        scene.from === "records" ? ["Records"] : [],
      );
      sound(at);
    });
  }

  it("Link leaves the app nothing the linked stop didn’t have", async () => {
    const [linked, short, long] = await Promise.all(
      ([{ linked: true }, { orders: 5 }, { orders: 12 }] as Scene[]).map(
        async (scene) => {
          const at = await phone("ios", scene);
          await at.toStop();
          if (!scene.linked) await at.link();
          sound(at);
          return { up: at.windows.up(), over: at.windowsOver.size };
        },
      ),
    );
    assert.deepEqual(linked, { up: ["Records", "stop"], over: 1 });
    assert.deepEqual([short, long], [linked, linked]);
  });

  for (const orders of [5, 12])
    it(`pressed while Link’s list of ${orders} is still going, waits for it too`, async () => {
      const at = await phone("ios", { orders });
      await at.toStop();
      const from = at.log.length;
      await at.link(false);
      await at.press(ORDER);
      await at.all();
      assert.deepEqual(since(at.log, from), [
        "Link presented",
        "Link gone",
        "stop gone",
        "Records gone",
        "job presented",
      ]);
      assert.equal(at.changes.length, 1);
      sound(at);
    });

  it("a site left on the way opens no job and leaves no window", async () => {
    const at = await phone("ios", { linked: true });
    await at.toStop();
    await at.press(ORDER);
    // The shell closes the report with the site.
    at.report.store.closeRecords();
    await at.all();
    assert.deepEqual(at.shell.asked, []);
    assert.deepEqual(at.windows.up(), []);
    sound(at);
  });
});

describe("iPhone: a job opened from Records’ own rows", () => {
  for (const [row, label] of [
    ["alone", "CP-1 Case packer 1,"],
    ["among several", "Open WO-0711"],
  ] as const)
    it(`${row}: Records goes, then the job comes`, async () => {
      const at = await phone("ios", { row });
      press(await at.read(), RECORDS);
      const drawn = await at.all();
      const from = at.log.length;
      press(drawn, label);
      press(drawn, label);
      await at.all();
      assert.deepEqual(since(at.log, from), ["Records gone", "job presented"]);
      assert.deepEqual(at.shell.asked, [order(ROW_ORDER).id]);
      sound(at);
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
      assert.ok(at.show().parts.some((p) => p.props.label === "job"));
    });
});
