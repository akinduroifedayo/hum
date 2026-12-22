import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeLift, radius, shadows } from "@hum/tokens";
import { look } from "../src/auth/look.ts";
import {
  plateActionsOf,
  platePillOf,
  plateReadoutOf,
} from "../src/home/home.ts";
import { buttonLook } from "../src/primitives.ts";
import { formatPhoneDuration } from "../src/work-orders/hold-model.ts";
import type { StartOffer } from "../src/work-orders/today.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame, stylesOf } from "./yoga-style.ts";

// The Now plate (#820, DESIGN.md *Now plate and Later today*), rendered as
// shipped and laid out by Yoga with TodayScreen's own stylesheet: the lift
// only while the job is in progress, the buttons' sizes by platform, and at
// the largest text sizes the buttons stacked, one readout cell per line and
// the pill on its own line.

const WORDS: Record<string, string> = {
  "mobile.work-orders.TodayScreen.TodayCard.label": "Start work",
  "mobile.work-orders.TodayScreen.TodayCard.label.2": "Start my timer",
  "mobile.work-orders.TodayScreen.TodayCard.label.3": "Put on hold",
  "mobile.work-orders.TodayScreen.TodayCard.label.4": "More",
  "mobile.work-orders.TodayScreen.TodayCard.2": "Put on hold…",
};

const order = {
  id: "wo-1",
  code: "WO-2048",
  title: "Replace the infeed belt on Filler 3",
  status: "scheduled",
  unplanned: false,
  priority: 2,
  estimated_hours: 1.5,
  scheduled_start_time: "09:30",
  asset_id: null,
  media: [],
};

function draw(
  platform: World["platform"],
  fontScale: number,
  inProgress: boolean,
  {
    contractIdle = false,
    start = inProgress ? "start_timer" : "start_work",
    unmet = [],
    opened = [],
    started = [],
  }: {
    contractIdle?: boolean;
    start?: StartOffer;
    unmet?: string[];
    opened?: string[];
    started?: string[];
  } = {},
) {
  const world: World = {
    platform,
    fontScale,
    width: 390 - 32,
    sync: { kind: "synced", ago: "just-now" },
  };
  return mount(world, "work-orders/TodayScreen.tsx", "NowPlate", {
    useShell: () => ({
      colors: new Proxy({}, { get: (_, k) => String(k) }),
      platform,
      fontScale,
      scheme: "light",
      motion: { pressScale: 0.97 },
    }),
    t: (key: string) => WORDS[key] ?? key,
    openHold: () => null,
    checkList: (checks: string[]) => checks.join(", "),
    siteDayTime: () => "",
    dayLabel: () => "",
    workOrderStatusLabels: { in_progress: "In progress", scheduled: "Ready" },
    unbroken: (s: string) => s,
    codeOf: (o: { code: string }) => o.code,
    placeParts: () => ["Line 2", "Filler 3"],
    metaLine: (parts: string[]) => parts.join(" · "),
    workOrderPill: () => null,
    mayPhoneHold: () => true,
    plateActionsOf,
    platePillOf,
    plateReadoutOf,
    formatPhoneDuration,
    buttonLook,
    look,
    readoutWords: {
      myTime: "my time",
      steps: "steps",
      priority: "priority",
      estimate: "estimate",
    },
    recordTag: stylesOf("shell/ui.tsx", "recordTag"),
    StatusChip,
    NotReadyChip: StatusChip,
    HumText,
  })
    .show(() => ({
      row: {
        order: { ...order, status: inProgress ? "in_progress" : "scheduled" },
        section: inProgress ? "active" : "up_next",
        readiness: unmet.length ? { kind: "warn", unmet } : { kind: "ready" },
        timer: { state: inProgress ? "stopped" : "none" },
        my_time_ms: 95 * 60_000,
        start,
        carried_from: null,
        completed_at: null,
        sync: null,
      },
      data: {
        holds: [],
        assets: [],
        places: [],
        timeZone: "America/Chicago",
        personId: "p-1",
        roles: ["Technician"],
        may: {},
        schedule: { crews: [] },
      },
      inProgress,
      contractIdle,
      onOpen: (id: string) => opened.push(id),
      onStart: (id: string) => started.push(id),
    }))
    .at(-1) as Drawn;
}

/** A style prop as React Native reads it: nested arrays, falsy entries. */
const deep = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(deep))
    : ((style || {}) as Record<string, unknown>);

/** A status pill: its 22pt box, about as wide as `In progress`. */
function StatusChip() {
  return h("View", { style: { width: 96, height: 22 } });
}
/** The harness lays text out at its role's size; the title's and the
 * readout label's own sizes are paint here. */
function HumText({ style, ...props }: { style?: unknown }): unknown {
  const { fontSize: _, ...rest } = deep(style);
  return h("HumText", { ...props, style: rest });
}

const parts = (d: Drawn) => d.parts;
/** A button by its accessible name. */
const button = (d: Drawn, label: string) => {
  const found = parts(d).filter(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.equal(found.length, 1, `one ${label}`);
  return frame((found[0] as Drawn["parts"][number]).node);
};
const textAt = (d: Drawn, said: string) => {
  const found = parts(d).find(
    (p) => p.type === "HumText" && p.props.children === said,
  );
  assert.ok(found, `draws ${said}`);
  return frame(found.node);
};
const plateStyle = (
  d: Drawn, // Parts are listed inside out: the plate's own box comes last.
) => deep(parts(d).findLast((p) => p.type === "View")?.props.style);

describe("the Now plate's lift (#820)", () => {
  it("lifts the plate only while its job is in progress", () => {
    const lifted = plateStyle(draw("ios", 1, true));
    const lift = nativeLift("ios", "light");
    assert.equal(lifted.boxShadow, lift.boxShadow);
    assert.equal(lifted.borderWidth, 0);
    const flatPlate = plateStyle(draw("ios", 1, false));
    assert.equal(flatPlate.boxShadow, shadows.light.sheet, "the sheet shadow");
    assert.notEqual(flatPlate.boxShadow, lift.boxShadow);
    assert.equal(flatPlate.backgroundColor, "surface");
  });
});

describe("the Now plate's buttons (#820)", () => {
  it("iOS: Start work beside More, 50pt high at the action radius, Start work the wider", () => {
    const d = draw("ios", 1, false);
    const start = button(d, "Start work");
    const more = button(d, "More");
    assert.equal(start.y, more.y, "one row");
    assert.ok(start.height >= 50 && more.height >= 50);
    assert.ok(start.width > more.width, "the primary takes the free width");
    const press = parts(d).find(
      (p) => p.type === "Press" && p.props.label === "Start work",
    );
    assert.equal(deep(press?.props.style).borderRadius, radius.action);
  });

  it("Android: Material's 48dp full-round buttons", () => {
    const d = draw("android", 1, true);
    assert.ok(button(d, "Start my timer").height >= 48);
    assert.ok(button(d, "Put on hold").height >= 48);
    const press = parts(d).find(
      (p) => p.type === "Press" && p.props.label === "Put on hold",
    );
    assert.equal(deep(press?.props.style).borderRadius, radius.pill);
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform} at the largest sizes: the buttons stack, the primary on top, each full width`, () => {
      const d = draw(platform, 2, true);
      const start = button(d, "Start my timer");
      const hold = button(d, "Put on hold");
      assert.ok(hold.y >= start.y + start.height, "hold under the primary");
      assert.equal(start.width, hold.width);
    });
});

describe("a working Supervisor's plate (specs/reports.md, starting layout 4)", () => {
  const height = (d: Drawn) => {
    const plate = parts(d).at(-1);
    assert.ok(plate);
    return frame(plate.node).height;
  };
  const said = (d: Drawn) =>
    parts(d)
      .filter((p) => p.type === "HumText")
      .map((p) => String(p.props.children));
  const press = (d: Drawn, label: RegExp) => {
    const found = parts(d).find(
      (p) => p.type === "Press" && label.test(String(p.props.label)),
    );
    assert.ok(typeof found?.props.onPress === "function", String(label));
    found.props.onPress();
  };

  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [1, 2])
      it(`${platform} at ${fontScale}x: a next job is a shorter summary that still starts and opens`, () => {
        const opened: string[] = [];
        const started: string[] = [];
        const summary = draw(platform, fontScale, false, {
          contractIdle: true,
          opened,
          started,
        });
        assert.ok(height(summary) < height(draw(platform, fontScale, false)));
        assert.ok(said(summary).includes(order.title));
        assert.ok(!said(summary).includes("estimate"), "no readout");
        press(summary, /^Start work$/);
        press(summary, /^More$/);
        press(summary, /^WO-2048, /);
        assert.deepEqual([started, opened], [["wo-1"], ["wo-1", "wo-1"]]);
        const least = platform === "ios" ? 50 : 48;
        assert.ok(button(summary, "Start work").height >= least);
      });

  it("keeps the not-ready warning on the summary, and offers no start the person lacks", () => {
    const d = draw("ios", 1, false, {
      contractIdle: true,
      start: null,
      unmet: ["parts_kitted"],
    });
    assert.ok(
      said(d).includes("mobile.work-orders.TodayScreen.TodayCard.unmet"),
    );
    assert.ok(
      !parts(d).some(
        (p) => p.type === "Press" && p.props.label === "Start work",
      ),
    );
  });

  it("draws a job in progress as the full, lifted plate", () => {
    const active = draw("ios", 1, true, { contractIdle: true });
    assert.equal(height(active), height(draw("ios", 1, true)));
    assert.ok(said(active).includes("my time"));
    assert.equal(
      plateStyle(active).boxShadow,
      nativeLift("ios", "light").boxShadow,
    );
  });
});

describe("the Now plate at the largest sizes (#820)", () => {
  it("puts one readout cell per line, label then value", () => {
    const d = draw("ios", 2, true);
    const time = textAt(d, "my time");
    const priority = textAt(d, "priority");
    const estimate = textAt(d, "estimate");
    assert.ok(priority.y > time.y && estimate.y > priority.y);
    assert.equal(time.x, priority.x);
  });

  it("puts the readout cells side by side at normal sizes", () => {
    const d = draw("ios", 1, true);
    assert.equal(textAt(d, "my time").y, textAt(d, "priority").y);
    assert.ok(textAt(d, "priority").x > textAt(d, "my time").x);
  });

  it("drops the In progress pill to its own line under the code", () => {
    const pill = (d: Drawn) => {
      const found = parts(d).find((p) => p.type === StatusChip);
      assert.ok(found, "the In progress pill");
      return frame(found.node);
    };
    const code = (d: Drawn) => textAt(d, "WO-2048");
    const large = draw("ios", 2, true);
    assert.ok(pill(large).y >= code(large).y + code(large).height);
    assert.ok(
      pill(large).y >= textAt(large, "09:30").y + textAt(large, "09:30").height,
    );
    const normal = draw("ios", 1, true);
    assert.ok(pill(normal).y < code(normal).y + code(normal).height);
  });
});
