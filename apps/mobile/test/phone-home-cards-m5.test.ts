import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { isCompact } from "../src/home/arrange.ts";
import * as ages from "../src/home/backlog-ages.ts";
import {
  breakdownRows,
  definitionText,
  GROUPS_SHOWN,
  type WidgetFace,
} from "../src/home/figures.ts";
import type { CrewMember, ReviewRow } from "../src/home/role-today.ts";
import { formatPhoneDuration } from "../src/work-orders/hold-model.ts";
import { unbroken } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const world = (platform: World["platform"], fontScale = 1): World => ({
  platform,
  fontScale,
  width: 360,
  sync: { kind: "synced" } as never,
});
const shared = {
  ...session,
  ...ages,
  t,
  unbroken,
  isCompact,
  BAR_AREA: 112,
  TILES_ACROSS: 10,
  Segments: stub("Segments"),
  StateLine: stub("StateLine"),
  ScrollView: stub("ScrollView"),
  TextButton: stub("TextButton"),
};
const last = (frames: Drawn[]): Drawn => {
  const drawn = frames.at(-1);
  assert.ok(drawn);
  return drawn;
};
const presses = (drawn: Drawn) =>
  drawn.parts.filter(({ type }) => type === "Press");
const press = (drawn: Drawn, label: RegExp) => {
  const found = presses(drawn).find(({ props }) =>
    label.test(String(props.label)),
  );
  assert.ok(found, `no button ${label}`);
  return found;
};
const said = (drawn: Drawn) =>
  drawn.parts
    .filter(({ type }) => type === "HumText")
    .map(({ props }) => String(props.children));
const run = (value: unknown) => {
  assert.ok(typeof value === "function");
  value();
};
const targets = { ios: 44, android: 48 } as const;

const row: ReviewRow = {
  id: "wo-1",
  code: "WO-1",
  title: "Replace guide rail",
  reason: "Complete",
  label: "WO-1, Replace guide rail, Complete",
  place: "Filler F-1",
  owner: "Rowan Pike",
  priority: 2,
  estimatedHours: 1.5,
};
const order = (id: string): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: id === "1" ? 1 : 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
});
const orders = ["1", "2", "3", "4", "5", "6"].map(order);
const answer: session.Backlog = {
  state: "available",
  site_id: "s1",
  as_of: "2026-12-03T18:00:00.000Z",
  definition: "Definition words.",
  orders,
  limits: { count: 2, hours: 100 },
};
const dated: ages.BacklogAges = {
  jobs: orders.map(({ id, code, title, priority }, index) => ({
    id,
    code: String(code),
    title,
    priority,
    asset: null,
    days: 30 - index,
  })),
  unknown: 0,
};

for (const platform of ["ios", "android"] as const) {
  describe(`${platform} Home cards`, () => {
    it("opens the work order from its review row", () => {
      const opened: string[] = [];
      const drawn = last(
        mount(world(platform), "home/HomeCards.tsx", "ReviewCard", shared).show(
          () => ({
            rows: [row],
            lifted: false,
            onOpen: (id: string) => opened.push(id),
          }),
        ),
      );
      const button = press(drawn, /^Review WO-1/);
      assert.match(String(button.props.label), /Rowan Pike.*1\.5 h/);
      assert.ok(frame(button.node).height >= targets[platform]);
      run(button.props.onPress);
      assert.deepEqual(opened, ["wo-1"]);
    });

    it("picks an age bar, then opens that job, at full target size", () => {
      const opened: string[] = [];
      const mounted = mount(
        world(platform),
        "home/HomeCards.tsx",
        "BacklogCard",
        shared,
      );
      const show = () =>
        last(
          mounted.show(() => ({
            answer,
            ages: dated,
            before: 4,
            onOpenWorkOrder: (id: string) => opened.push(id),
            onOpenBacklog: () => opened.push("backlog"),
            notes: null,
          })),
        );
      const first = show();
      assert.ok(said(first).some((text) => /up from 4/.test(text)));
      assert.ok(said(first).some((text) => /Over target/.test(text)));
      const bar = press(first, /^WO-2, Job 2.*29 days open$/);
      const box = frame(bar.node);
      assert.ok(box.width >= targets[platform]);
      assert.ok(box.height >= targets[platform]);
      run(bar.props.onPress);
      assert.deepEqual(opened, []);
      const readout = press(show(), /^Open WO-2/);
      assert.ok(frame(readout.node).height >= targets[platform]);
      run(readout.props.onPress);
      run(press(show(), /^Open Backlog$/).props.onPress);
      assert.deepEqual(opened, ["2", "backlog"]);
    });

    it("unfolds how Backlog is counted", () => {
      const mounted = mount(
        world(platform),
        "home/HomeCards.tsx",
        "BacklogCard",
        shared,
      );
      const show = () =>
        last(
          mounted.show(() => ({
            answer,
            ages: dated,
            onOpenWorkOrder: () => {},
            onOpenBacklog: () => {},
            notes: null,
          })),
        );
      const folded = show();
      assert.ok(!said(folded).includes("Definition words."));
      run(press(folded, /How this is counted$/).props.onPress);
      assert.ok(said(show()).includes("Definition words."));
    });

    it("shows every group behind a measure, not only the first six", () => {
      const groups = Array.from({ length: 8 }, (_, at) => ({
        key: `g${at}`,
        label: `Asset ${at}`,
        values: `${at} h`,
      }));
      const mounted = mount(
        world(platform),
        "home/HomePanels.tsx",
        "GroupRows",
        { ...shared, GROUPS_SHOWN },
        ["home/HomeCards.tsx"],
      );
      const show = () => last(mounted.show(() => ({ groups })));
      const first = show();
      assert.ok(!said(first).includes("Asset 7"));
      run(press(first, /^Show all 8$/).props.onPress);
      assert.ok(said(show()).includes("Asset 7"));
    });

    it("says when a breakdown was read, and offers only a retry while it is withheld", () => {
      let retries = 0;
      const as_of = "2026-12-22T12:00:00.000Z";
      const value = {
        site_id: "s1",
        as_of,
        range: { from: "2026-11-23", to: "2026-12-22" },
        comparison: { from: "2026-10-24", to: "2026-11-22" },
        measure: "downtime",
        figures: [],
        groups: [],
        jobs: [],
      };
      const show = (status: "ready" | "failed", read: typeof value | null) =>
        last(
          mount(
            world(platform),
            "home/HomePanels.tsx",
            "BreakdownBody",
            { ...shared, breakdownRows, definitionText },
            ["home/HomeCards.tsx"],
          ).show(() => ({
            open: { measure: "downtime", status, value: read },
            timeZone: "UTC",
            onRetry: () => {
              retries += 1;
            },
            onOpenWorkOrder: () => {},
          })),
        );
      const time = session.siteClock(as_of, "UTC");
      const saved = t("mobile.home.m5.saved", { time });
      const old = t("mobile.home.m5.couldNotRefresh", { time });
      assert.ok(said(show("ready", value)).includes(saved));
      assert.ok(said(show("failed", value)).includes(old));
      const withheld = show("failed", null);
      assert.deepEqual(said(withheld), [
        t("mobile.home.m5.site.breakdownFailed"),
      ]);
      const retry = withheld.parts.find(
        ({ props }) => props.label === t("mobile.home.m5.retry"),
      );
      assert.ok(retry);
      run(retry.props.onPress);
      assert.equal(retries, 1);
    });

    it("opens a crew member's job, then the ones stuck and next", () => {
      const opened: string[] = [];
      const jobRow = (id: string) => ({
        id,
        code: `WO-${id}`,
        title: `Job ${id}`,
        meta: [],
        label: `WO-${id}, Job ${id}`,
      });
      const member: CrewMember = {
        id: "p1",
        name: "Ash Moreno",
        initial: "A",
        status: { kind: "working", orderId: "1", code: "WO-1" },
        statusText: "WO-1",
        label: "Ash Moreno, WO-1",
        place: "Filler F-1",
        startedAt: 0,
        blocked: [jobRow("2")],
        upcoming: [jobRow("3")],
      };
      const mounted = mount(
        world(platform),
        "home/RoleTodayScreen.tsx",
        "MemberRow",
        {
          ...shared,
          formatPhoneDuration,
          MetaLine: stub("MetaLine"),
          RecordTag: stub("RecordTag"),
        },
        ["home/HomeCards.tsx"],
      );
      const show = () =>
        last(
          mounted.show(() => ({
            member,
            now: 45 * 60_000,
            onOpen: (id: string) => opened.push(id),
          })),
        );
      const drawn = show();
      const job = press(drawn, /^Ash Moreno, WO-1, 45 min, Filler F-1$/);
      assert.ok(frame(job.node).height >= targets[platform]);
      run(job.props.onPress);
      const more = press(drawn, /^Ash Moreno, 1 blocked · 1 next$/);
      assert.ok(frame(more.node).height >= targets[platform]);
      run(more.props.onPress);
      run(press(show(), /^WO-2, Job 2$/).props.onPress);
      run(press(show(), /^WO-3, Job 3$/).props.onPress);
      assert.deepEqual(opened, ["1", "2", "3"]);
    });

    it("asks about the backlog only where Ask Hum is offered", () => {
      let asked = 0;
      const show = (onAsk?: () => void) =>
        last(
          mount(
            world(platform),
            "home/HomeCards.tsx",
            "BacklogCard",
            shared,
          ).show(() => ({
            answer,
            ages: dated,
            onOpenWorkOrder: () => assert.fail("opened a job"),
            onOpenBacklog: () => assert.fail("opened Backlog"),
            onAsk,
            notes: null,
          })),
        );
      const drawn = show(() => asked++);
      const ask = press(drawn, /^Ask about this backlog$/);
      assert.ok(frame(ask.node).height >= targets[platform]);
      run(ask.props.onPress);
      assert.equal(asked, 1);
      assert.equal(
        presses(show()).some(({ props }) =>
          /^Ask about/.test(String(props.label)),
        ),
        false,
      );
    });

    it("lists every job at large text, where the chart would not fit", () => {
      const mounted = mount(
        world(platform, 2),
        "home/HomeCards.tsx",
        "BacklogCard",
        shared,
      );
      const show = () =>
        last(
          mounted.show(() => ({
            answer,
            ages: dated,
            onOpenWorkOrder: () => {},
            onOpenBacklog: () => {},
            notes: null,
          })),
        );
      const before = show();
      assert.equal(
        presses(before).some(({ props }) =>
          /days open$/.test(String(props.label)),
        ),
        false,
      );
      run(press(before, /^Show all 6$/).props.onPress);
      const after = show();
      for (const { id } of orders) press(after, new RegExp(`^WO-${id},`));
      press(after, /^Show fewer$/);
    });

    it("moves by labelled buttons and turns off the one with nowhere to go", () => {
      const moved: string[] = [];
      const drawn = last(
        mount(
          world(platform),
          "home/HomeWidgets.tsx",
          "WidgetTools",
          shared,
        ).show(() => ({
          face: { name: "Line backlog" },
          size: "medium",
          place: { position: 1, count: 2, earlier: false, later: true },
          busy: false,
          onMove: (to: string) => moved.push(to),
          onResize: () => {},
        })),
      );
      const up = press(drawn, /^Move Line backlog up$/);
      const down = press(drawn, /^Move Line backlog down$/);
      assert.equal(up.props.onPress, undefined);
      run(down.props.onPress);
      assert.deepEqual(moved, ["later"]);
      for (const { node } of [up, down]) {
        assert.ok(frame(node).width >= targets[platform]);
        assert.ok(frame(node).height >= targets[platform]);
      }
    });
  });
}

it("draws a neutral miss with the warning icon and no amber", () => {
  const look = (tone: string | null) => {
    const drawn = last(
      mount(world("ios"), "home/HomeWidgets.tsx", "Line", {
        ...shared,
        useShell: () => ({
          colors: {
            amberText: "amber",
            clearText: "clear",
            textSecondary: "secondary",
          },
        }),
      }).show(() => ({ tone, text: "Off target" })),
    );
    return drawn.parts.flatMap(({ type, props }) =>
      type === "Icon"
        ? [[props.name, props.color]]
        : type === "HumText"
          ? [[props.children, props.color]]
          : [],
    );
  };
  assert.deepEqual(look("neutral"), [
    ["warning", "secondary"],
    ["Off target", "secondary"],
  ]);
  assert.deepEqual(look("amber"), [
    ["warning", "amber"],
    ["Off target", "amber"],
  ]);
  assert.deepEqual(look("clear"), [
    ["check", "clear"],
    ["Off target", "clear"],
  ]);
  assert.deepEqual(look(null), [["Off target", "secondary"]]);
});

describe("a compact widget", () => {
  const face: WidgetFace = {
    id: "pin-1",
    name: "Line backlog",
    state: "shown",
    opens: { kind: "backlog", view: session.openingBacklogView },
    value: "6 work orders",
    detail: "Labour hours: 6.0 h",
    lines: [{ key: "count", text: "Over target", tone: "amber" }],
    bars: [{ key: "a", label: "Line 1", value: "6", share: 1 }],
    more: null,
    notes: [],
    warning: "Over target",
    as_of: "2026-12-03T18:00:00.000Z",
    stale: false,
  };
  const show = (compact: boolean) =>
    said(
      last(
        mount(world("ios"), "home/HomeWidgets.tsx", "WidgetCard", shared, [
          "home/HomeCards.tsx",
        ]).show(() => ({
          face,
          compact,
          timeZone: "America/Chicago",
          link: null,
          onRetry: null,
          tools: null,
        })),
      ),
    );

  it("drops the detail and chart but never the warning", () => {
    assert.ok(show(false).includes("Line 1"));
    const small = show(true);
    assert.ok(!small.includes("Line 1"));
    assert.ok(!small.includes("Labour hours: 6.0 h"));
    assert.ok(small.includes("6 work orders"));
    assert.ok(small.includes("Over target"));
  });
});
