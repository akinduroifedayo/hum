import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { approvalStopsStart, type WorkOrderApproval } from "@hum/session";
import { phoneSizes, phoneType } from "@hum/tokens";
import {
  plateActionsOf,
  plateFactsOf,
  plateStateOf,
} from "../src/home/home.ts";
import * as approvalWords from "../src/work-orders/approval.ts";
import { formatPhoneDuration } from "../src/work-orders/hold-model.ts";
import { metaLine } from "../src/work-orders/model.ts";
import type { StartOffer } from "../src/work-orders/today.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The Now plate (#820, #1351, DESIGN.md *Now plate and Later today* and
// *Home › Phones*), rendered as shipped and laid out by Yoga with
// TodayScreen's own stylesheet: navy only while the person's timer runs, no
// shadow ever, the buttons' sizes, the facts in words, and at the largest text
// sizes the buttons stacked, one fact per line and the state on its own line.

const WORDS: Record<string, string> = {
  "mobile.work-orders.TodayScreen.TodayCard.label": "Start work",
  "mobile.work-orders.TodayScreen.TodayCard.label.2": "Start my timer",
  "mobile.work-orders.TodayScreen.TodayCard.label.3": "Put on hold",
  "mobile.work-orders.TodayScreen.TodayCard.label.4": "More",
  "mobile.work-orders.TodayScreen.TodayCard.2": "Put on hold…",
  "mobile.work-orders.TodayScreen.fact.myTime": "My time",
  "mobile.work-orders.TodayScreen.fact.myTimeIs": "My time 1 h 35 min",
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
    running = false,
    scheme = "light",
    start = running ? null : inProgress ? "start_timer" : "start_work",
    unmet = [],
    blocked = false,
    opened = [],
    started = [],
    approval = null,
  }: {
    contractIdle?: boolean;
    running?: boolean;
    scheme?: "light" | "dark";
    start?: StartOffer;
    unmet?: string[];
    blocked?: boolean;
    opened?: string[];
    started?: string[];
    approval?: Partial<WorkOrderApproval> | null;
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
      type: phoneType[platform],
      platform,
      fontScale,
      scheme,
      motion: { pressScale: 0.97 },
    }),
    t: (key: string) => WORDS[key] ?? key,
    ...approvalWords,
    approvalStopsStart,
    openHold: () => null,
    checkList: (checks: string[]) => checks.join(", "),
    siteDayTime: () => "",
    dayLabel: () => "",
    workOrderStatusLabels: { in_progress: "In progress", scheduled: "Ready" },
    unbroken: (s: string) => s,
    codeOf: (o: { code: string }) => o.code,
    placeParts: () => ["Line 2", "Filler 3"],
    metaLine,
    syncItemOf: () => null,
    mayPhoneHold: () => true,
    plateActionsOf,
    plateStateOf,
    plateFactsOf,
    formatPhoneDuration,
    plateTitle: { fontSize: 20, lineHeight: 26, fontWeight: "600" },
    plateTime: { fontSize: 28, lineHeight: 34, fontWeight: "600" },
    StatusLine: StatusChip,
    StatusChip,
    NotReadyChip: StatusChip,
    HumText,
  })
    .show(() => ({
      row: {
        order: {
          ...order,
          status: inProgress ? "in_progress" : "scheduled",
          approval,
        },
        section: inProgress ? "active" : "up_next",
        readiness: unmet.length
          ? { kind: blocked ? "blocked" : "warn", unmet }
          : { kind: "ready" },
        timer: {
          state: running ? "running" : inProgress ? "stopped" : "none",
        },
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
/** Text at the size its style gives it. */
function HumText({
  style,
  text,
  ...props
}: {
  style?: unknown;
  text?: unknown;
}): unknown {
  return h("HumText", { ...props, style: deep([text, style]) });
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
const pressOf = (d: Drawn, label: string) => {
  const found = parts(d).find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(found, label);
  return found;
};
const said = (d: Drawn) => parts(d).filter((p) => p.type === "HumText");
const words = (d: Drawn) => said(d).map((p) => String(p.props.children));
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

describe("the Now plate's card (#1351)", () => {
  it("is navy only while the person's timer runs, and white with a line otherwise", () => {
    const running = plateStyle(draw("ios", 1, true, { running: true }));
    assert.equal(running.backgroundColor, "railBg");
    assert.equal(running.borderColor, "railBg");
    for (const d of [draw("ios", 1, true), draw("ios", 1, false)]) {
      const plate = plateStyle(d);
      assert.equal(plate.backgroundColor, "surface");
      assert.equal(plate.borderColor, "hairline");
    }
    const dark = draw("ios", 1, true, { running: true, scheme: "dark" });
    assert.equal(plateStyle(dark).borderColor, "railOutline");
  });

  it("has one shape in every state, and never a shadow", () => {
    for (const platform of ["ios", "android"] as const)
      for (const d of [
        draw(platform, 1, true, { running: true }),
        draw(platform, 1, true),
        draw(platform, 1, false),
        draw(platform, 1, false, { contractIdle: true }),
      ]) {
        const plate = plateStyle(d);
        assert.equal(plate.borderRadius, phoneSizes.panel.radius);
        assert.equal(plate.borderWidth, 1);
        assert.equal(plate.boxShadow ?? plate.elevation, undefined);
      }
  });

  it("draws every word on the navy card in the rail's own colours", () => {
    const d = draw("ios", 1, true, { running: true });
    const inks = parts(d)
      .filter((p) => p.type === "HumText" || p.type === "Icon")
      .map((p) => p.props.color);
    assert.deepEqual(
      [...new Set(inks)].sort(),
      ["railText", "railTextQuiet"],
      "white and the rail's quiet text",
    );
  });
});

describe("the Now plate's words (#1351)", () => {
  it("shows my time large beside its name while the timer runs", () => {
    const d = draw("ios", 1, true, { running: true });
    const time = said(d).find((p) => p.props.children === "1 h 35 min");
    assert.equal(deep(time?.props.style).fontSize, 28);
    assert.ok(textAt(d, "My time").x > textAt(d, "1 h 35 min").x);
    textAt(d, "Priority 2 · Estimate 1.5 h");
  });

  it("puts my time first in the words when the timer isn't running", () => {
    const d = draw("ios", 1, true);
    assert.ok(!words(d).includes("1 h 35 min"), "no large time");
    textAt(d, "My time 1 h 35 min · Priority 2 · Estimate 1.5 h");
  });

  it("says no time for a job that hasn't started", () => {
    const d = draw("ios", 1, false);
    assert.ok(!words(d).some((text) => /My time/.test(text)));
    textAt(d, "Priority 2 · Estimate 1.5 h");
  });

  it("sets only the ID in the code face", () => {
    const d = draw("ios", 1, true, { running: true });
    assert.deepEqual(
      said(d)
        .filter((p) => p.props.mono)
        .map((p) => p.props.children),
      ["WO-2048"],
    );
  });
});

describe("the Now plate's buttons (#820)", () => {
  for (const platform of ["ios", "android"] as const)
    it(`${platform}: Start work beside More, 48 high, Start work the wider`, () => {
      const d = draw(platform, 1, false);
      const start = button(d, "Start work");
      const more = button(d, "More");
      assert.equal(start.y, more.y, "one row");
      assert.equal(start.height, phoneSizes.check.buttonHeight);
      assert.equal(more.height, start.height);
      assert.equal(more.width, more.height, "More is square");
      assert.ok(start.width > more.width, "the primary takes the free width");
      assert.equal(
        deep(pressOf(d, "Start work").props.style).borderRadius,
        phoneSizes.check.buttonRadius,
      );
    });

  it("gives Put on hold… the whole width while the timer runs, outlined on the navy card", () => {
    const d = draw("ios", 1, true, { running: true });
    const hold = button(d, "Put on hold");
    assert.equal(hold.width, 390 - 32 - 2 - 2 * phoneSizes.panel.padding);
    const look = deep(pressOf(d, "Put on hold").props.style);
    assert.equal(look.backgroundColor, "transparent");
    assert.equal(look.borderColor, "railTextQuiet");
  });

  it("locks Start work while a permit or lockout holds it, and still opens why", () => {
    const started: string[] = [];
    const d = draw("ios", 1, false, {
      unmet: ["permit_or_lockout"],
      blocked: true,
      started,
    });
    const press = pressOf(d, "Start work");
    assert.deepEqual(press.props.state, { disabled: true, busy: false });
    (press.props.onPress as () => void)();
    assert.deepEqual(started, ["wo-1"]);
    const warned = pressOf(
      draw("ios", 1, false, { unmet: ["parts_kitted"] }),
      "Start work",
    );
    assert.deepEqual(
      warned.props.state,
      { disabled: false, busy: false },
      "a warning doesn't lock it",
    );
  });

  it("locks Start work while an approval waits, and says who for (#1521)", () => {
    const wait: Partial<WorkOrderApproval> = {
      state: "waiting",
      started_before: false,
      emergency: false,
      asked_at: "2026-12-22T15:00:00.000Z",
      waits_for: { kind: "person", id: "p-2", name: "Grace Mensah" },
      backup: null,
    };
    const started: string[] = [];
    const d = draw("ios", 1, false, { approval: wait, started });
    const press = pressOf(d, "Start work");
    assert.deepEqual(press.props.state, { disabled: true, busy: false });
    (press.props.onPress as () => void)();
    assert.deepEqual(started, ["wo-1"], "it still opens why");
    const why = "Waiting for Grace Mensah since Tue 22 Dec.";
    assert.ok(words(d).includes(why));
    assert.ok(
      parts(d).some((p) =>
        String(p.props.label).includes(`Waiting for approval. ${why}`),
      ),
    );

    const emergency = draw("ios", 1, false, {
      approval: { ...wait, emergency: true },
    });
    assert.deepEqual(pressOf(emergency, "Start work").props.state, {
      disabled: false,
      busy: false,
    });
    assert.ok(words(emergency).includes("Waiting for approval"));
  });

  for (const platform of ["ios", "android"] as const)
    it(`${platform} at the largest sizes: the buttons stack, the primary on top, each full width`, () => {
      const d = draw(platform, 2, true);
      const start = button(d, "Start my timer");
      const hold = button(d, "Put on hold");
      assert.ok(hold.y >= start.y + start.height, "hold under the primary");
      assert.equal(start.width, hold.width);
      const next = draw(platform, 2, false);
      assert.equal(
        button(next, "More").width,
        button(next, "Start work").width,
      );
    });
});

describe("a working Supervisor's plate (specs/reports.md, starting layout 4)", () => {
  const height = (d: Drawn) => {
    const plate = parts(d).at(-1);
    assert.ok(plate);
    return frame(plate.node).height;
  };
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
        assert.ok(words(summary).includes(order.title));
        assert.ok(
          !words(summary).some((text) => /Estimate/.test(text)),
          "no facts line",
        );
        press(summary, /^Start work$/);
        press(summary, /^More$/);
        press(summary, /^WO-2048, /);
        assert.deepEqual([started, opened], [["wo-1"], ["wo-1", "wo-1"]]);
        assert.ok(Math.round(button(summary, "Start work").height) >= 48);
      });

  it("keeps the not-ready warning on the summary, and offers no start the person lacks", () => {
    const d = draw("ios", 1, false, {
      contractIdle: true,
      start: null,
      unmet: ["parts_kitted"],
    });
    assert.ok(
      parts(d).some(
        (p) =>
          p.type === StatusChip &&
          p.props.label === "mobile.work-orders.TodayScreen.TodayCard.unmet",
      ),
    );
    assert.ok(
      !parts(d).some(
        (p) => p.type === "Press" && p.props.label === "Start work",
      ),
    );
  });

  it("draws a job in progress as the full plate", () => {
    const active = draw("ios", 1, true, { contractIdle: true });
    assert.equal(height(active), height(draw("ios", 1, true)));
    textAt(active, "My time 1 h 35 min · Priority 2 · Estimate 1.5 h");
  });
});

describe("the Now plate at the largest sizes (#820)", () => {
  it("puts one fact per line, with nothing between them", () => {
    textAt(
      draw("ios", 2, true),
      "My time 1 h 35 min\nPriority 2\nEstimate 1.5 h",
    );
  });

  it("stacks my time over its name while the timer runs", () => {
    const d = draw("ios", 2, true, { running: true });
    const time = textAt(d, "1 h 35 min");
    const name = textAt(d, "My time");
    // Yoga puts each line on the pixel grid, so they may meet within one.
    assert.ok(name.y + 1 > time.y + time.height);
    assert.equal(name.x, time.x);
  });

  it("drops the In progress state to its own line under the code", () => {
    const state = (d: Drawn) => {
      const found = parts(d).find((p) => p.type === StatusChip);
      assert.ok(found, "the In progress state");
      return frame(found.node);
    };
    const code = (d: Drawn) => textAt(d, "WO-2048");
    const large = draw("ios", 2, true);
    assert.ok(state(large).y >= code(large).y + code(large).height);
    assert.ok(
      state(large).y >=
        textAt(large, "09:30").y + textAt(large, "09:30").height,
    );
    const normal = draw("ios", 1, true);
    assert.ok(state(normal).y < code(normal).y + code(normal).height);
  });
});
