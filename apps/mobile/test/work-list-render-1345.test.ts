import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import {
  humTheme,
  type NativePlatform,
  phoneType,
  type Scheme,
  spacing,
} from "@hum/tokens";
import { programIcon } from "../src/agents/model.ts";
import { laterTimeOf, plateFilledOf } from "../src/home/home.ts";
import { buttonLook } from "../src/primitives.ts";
import {
  recordTextMaxScale,
  rootTitleMaxScale,
  screenMargin,
  wholeWordScale,
} from "../src/shell/layout.ts";
import * as approval from "../src/work-orders/approval.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { formatPhoneDuration } from "../src/work-orders/hold-model.ts";
import * as list from "../src/work-orders/list.ts";
import * as model from "../src/work-orders/model.ts";
import { device } from "./phone-screen.ts";
import { markFile, markStands } from "./program-mark.ts";
import { asShipped, type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws the work list, its row and its filter sheet from their
// shipped source, at a small phone's width.

const schemes = ["light", "dark"] as const;
const platforms = ["ios", "android"] as const;
const width = 375;

interface Look {
  platform?: NativePlatform;
  scheme?: Scheme;
  fontScale?: number;
}

/** Stands in for a piece with its own tests: a box that keeps its props. */
const box = (height: number) =>
  function Box() {
    return h("View", { style: { height } });
  };

function mounted(
  file: string,
  name: string,
  { platform = "ios", scheme = "light", fontScale = 1 }: Look,
  extra: Record<string, unknown> = {},
  files: string[] = [],
) {
  const shell = {
    platform,
    scheme,
    fontScale,
    motion: { pressScale: 0.97 },
    colors: humTheme[scheme],
  };
  return mount(
    { platform, fontScale, width, sync: { kind: "synced", ago: "just-now" } },
    file,
    name,
    {
      ...list,
      workOrderStatusLabels: session.workOrderStatusLabels,
      t,
      workOrderCopy,
      formatPhoneDuration,
      unbroken: (text: string) => text,
      useShell: () => ({ ...shell, type: phoneType[platform] }),
      Animated: { View: "View" },
      // Measured at the size it asks for, not the role's.
      HumText: (p: Record<string, unknown>) =>
        h("HumText", { ...p, style: [p.text, p.style] }),
      recordTextMaxScale,
      rootTitleMaxScale,
      screenMargin,
      wholeWordScale,
      ReadinessPreview: box(18),
      // The files' own sizes: the harness reads functions and styles only.
      stateWidth: 100,
      toolIcon: 22,
      ...extra,
    },
    [
      "work-orders/blocks.tsx",
      "asset-types/ui.tsx",
      "auth/ui.tsx",
      markFile,
      ...files,
    ],
  );
}

type Part = Drawn["parts"][number];
const styleOf = (part: Part | undefined) =>
  Object.assign({}, ...[part?.props.style].flat(9).filter(Boolean));
const said = (part: Part): string => {
  const words = (c: unknown): string =>
    Array.isArray(c)
      ? c.map(words).join("")
      : c && typeof c === "object" && "props" in c
        ? words((c as { props: { children?: unknown } }).props.children)
        : typeof c === "string" || typeof c === "number"
          ? String(c)
          : "";
  return words(part.props.children);
};
const textOf = (drawn: Drawn, words: string) => {
  const part = drawn.parts.find(
    (p) => p.type === "HumText" && said(p) === words,
  );
  assert.ok(part, `no text "${words}"`);
  return part;
};
const noticeLine = (drawn: Drawn) =>
  styleOf(drawn.parts.find((p) => p.props.accessibilityLiveRegion === "polite"))
    .borderWidth;
const pressOf = (drawn: Drawn, label: string) => {
  const part = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(part, `no button "${label}"`);
  return part;
};
const has = (drawn: Drawn, label: string) =>
  drawn.parts.some((p) => p.props.label === label);
const press = (part: Part) => (part.props.onPress as () => void)();

const plain: list.WorkRow = {
  id: "w1",
  title: "Replace the drive belt",
  cancelled: false,
  priority: 2,
  day: { text: "Sun 20 Dec", late: false },
  where: "Conveyor C-14",
  state: { icon: "lock", label: "Permit +1", tone: "amber" },
  lead: "DR",
  third: [],
  plan: null,
  spoken: "WO-1, Replace the drive belt",
};
const row = (over: Partial<list.WorkRow> = {}, look: Look = {}) =>
  mounted("work-orders/WorkOrderRow.tsx", "WorkOrderRow", look)
    .show(() => ({ row: { ...plain, ...over }, onPress: () => {} }))
    .at(-1) as Drawn;

describe("a row whose title is a program's words (#1475)", () => {
  it("draws the program beside the title, where a clamp can't cut it", () => {
    const by = { agent_name: "Line Watch", kind: "integration" } as const;
    const shown = (title_by?: typeof by) =>
      mounted(
        "work-orders/WorkOrderRow.tsx",
        "WorkOrderRow",
        {},
        {
          ...session,
          WordsBy: asShipped,
          programIcon,
        },
        ["agents/WordsBy.tsx"],
      )
        .show(() => ({ row: { ...plain, title_by }, onPress: () => {} }))
        .at(-1) as Drawn;
    const drawn = shown(by);
    assert.equal(textOf(drawn, "Line Watch").props.lines, undefined);
    assert.ok(
      drawn.parts.some(
        (p) => p.props.accessibilityLabel === "by Integration Line Watch",
      ),
    );
    const plainRow = shown();
    assert.ok(!plainRow.parts.some((p) => p.props.accessibilityLabel));
  });
});

describe("a History row of imported work with no due day (#1489)", () => {
  const drawnRow = (due: string | null, look: Look) => {
    const order = {
      id: "w6",
      code: "WO-0006",
      title: "Inspect coupling",
      status: "closed",
      priority: 3,
      asset_id: null,
      location_id: null,
      lead_id: null,
      readiness: [],
      finish_by: "2027-01-04T15:00:00Z",
      imported: session.importedWorkOf({ closed_there: true, due }),
      sync: "synced",
      media: null,
    } as unknown as Parameters<typeof list.workRowOf>[0];
    const site = {
      orders: [order],
      assets: [],
      places: [],
      holds: [],
      schedule: { shifts: [], crews: [], people: [] },
      timeZone: "UTC",
      personId: "p1",
    };
    const made = list.workRowOf(order, site, {
      now: Date.parse("2026-12-29T12:00:00Z"),
      plan: false,
      large: (look.fontScale ?? 1) > 1,
    });
    const drawn = row(made, look);
    return {
      words: drawn.parts.filter((p) => p.type === "HumText").map(said),
      label: String(drawn.parts.find((p) => p.type === "Press")?.props.label),
    };
  };

  for (const platform of platforms)
    for (const fontScale of [1, 3.1])
      it(`${platform} at ${fontScale}: draws and announces only a day the file gave`, () => {
        const none = drawnRow(null, { platform, fontScale });
        assert.ok(none.words.includes("Inspect coupling"));
        assert.ok(!none.words.some((w) => /\b(Jan|Dec)\b/.test(w)));
        assert.match(none.label, /^WO.0006, Inspect coupling, Closed, /);
        assert.doesNotMatch(none.label, /inish by/);
        const due = drawnRow("2026-10-02", { platform, fontScale });
        assert.ok(due.words.includes("Fri 2 Oct"));
        assert.match(due.label, /, Finish by Fri 2 Oct, Closed, /);
      });
});

describe("a Later today row on Home (#1351)", () => {
  const spoken = (
    over: Record<string, unknown>,
    site: Record<string, unknown> = {},
  ) => {
    const drawn = mounted(
      "work-orders/TodayScreen.tsx",
      "LaterRow",
      {},
      {
        ...session,
        ...model,
        ...approval,
        laterTimeOf,
      },
    )
      .show(() => ({
        row: {
          order: {
            id: "w1",
            code: "WO-1",
            title: "Replace the drive belt",
            status: "scheduled",
            priority: 2,
            asset_id: null,
            location_id: null,
            lead_id: null,
            scheduled_start_time: "09:30",
            estimated_hours: null,
            readiness: [],
            finish_by: "2026-12-24T15:00:00Z",
            unplanned: false,
            sync: "synced",
            media: null,
            ...over,
          },
          section: "up_next",
          readiness: { kind: "ready" },
          timer: { state: "none" },
          my_time_ms: 0,
          start: "start_work",
          carried_from: null,
          completed_at: null,
          sync: "synced",
        },
        data: {
          orders: [],
          assets: [],
          places: [],
          holds: [],
          holdReasons: [],
          timeZone: "UTC",
          schedule: {
            shifts: [],
            crews: [],
            people: [{ id: "p1", name: "Dana Reyes" }],
          },
          ...site,
        },
        onOpen: () => {},
      }))
      .at(-1) as Drawn;
    return {
      drawn,
      label: String(drawn.parts.find((p) => p.type === "Press")?.props.label),
    };
  };

  it("says the lead and Unplanned, as it shows them", () => {
    const { drawn, label } = spoken({ lead_id: "p1", unplanned: true });
    textOf(drawn, "DR");
    textOf(drawn, "Unplanned");
    assert.match(label, /, Lead Dana Reyes, Unplanned$/);
  });

  it("says what its plan still needs and that it broke into the week, as it shows them", () => {
    const needs = spoken({ status: "scheduled", scheduled_day: null });
    textOf(needs.drawn, session.NEEDS_DAY_AND_SHIFT);
    assert.ok(needs.label.includes(`, ${session.NEEDS_DAY_AND_SHIFT}`));
    const broke = spoken({}, { week: { breakIn: new Set(["w1"]) } });
    textOf(broke.drawn, t("mobile.work-orders.list.breakIn"));
    assert.ok(
      broke.label.includes(
        `, ${t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.3")}`,
      ),
    );
  });

  it("says who its approval waits for, and shows that in place of its status (#1521)", () => {
    const { drawn, label } = spoken({
      approval: {
        state: "waiting",
        started_before: false,
        emergency: false,
        asked_at: "2026-12-22T15:00:00.000Z",
        waits_for: { kind: "person", id: "p2", name: "Grace Mensah" },
      },
    });
    textOf(drawn, "Waiting for approval");
    assert.ok(label.includes(", Waiting for approval from Grace Mensah"));
  });

  it("says none of them where it shows none", () => {
    const { label } = spoken({}, { week: { breakIn: new Set(["w2"]) } });
    assert.match(label, /^WO.1, 09:30, Replace the drive belt, /);
    assert.doesNotMatch(label, /Lead|Unplanned|Needs|Break-in/);
  });
});

describe("the filled button on a technician's Home (#1351)", () => {
  // What the page's own cards are told of the plate above them.
  const told = (over: Record<string, unknown> | null) => {
    const row = over && {
      order: { id: "w1", code: "WO-1", title: "Replace the drive belt" },
      start: "start_work",
      readiness: { kind: "ready" },
      ...over,
    };
    const calls: [boolean, boolean][] = [];
    mounted(
      "work-orders/TodayScreen.tsx",
      "TodayScreen",
      {},
      {
        approvalStopsStart: session.approvalStopsStart,
        plateFilledOf,
        siteClock: () => ({ day: "2026-12-24", minutes: 600 }),
        useShellStatus: () => ({ connection: "online", syncError: null }),
        useHome: () => ({
          list: {
            sections: { up_next: row ? [row] : [] },
            today: "2026-12-24",
            shift: null,
          },
          home: {
            state: "ready",
            featured: row && { id: "w1", inProgress: false },
            groups: { done: [] },
            count: 1,
            hours: 1,
          },
          refresh: () => {},
        }),
        useHandOff: () => ({ leaving: null, at: 0 }),
        laterTodayOf: () => [],
        quietLineOf: () => null,
        onSpotRowShows: () => false,
        todaySummaryParts: () => [],
        Fade: ({ children }: { children: unknown }) => h("View", { children }),
        NowPlate: box(176),
        MetaLine: box(18),
        LargeTitle: box(41),
      },
    ).show(() => ({
      data: { timeZone: "UTC" },
      source: { lastSyncedAt: 1 },
      contractIdle: false,
      onOpen: () => {},
      underPlate: (inProgress: boolean, filled: boolean) => {
        calls.push([inProgress, filled]);
        return null;
      },
    }));
    return calls.at(-1);
  };

  it("is the next job's Start work, unless a check or its approval blocks it", () => {
    assert.deepEqual(told({}), [false, true]);
    assert.deepEqual(told({ readiness: { kind: "blocked", unmet: ["x"] } }), [
      false,
      false,
    ]);
    const order = {
      id: "w1",
      approval: { state: "waiting", started_before: false, emergency: false },
    };
    assert.deepEqual(told({ order }), [false, false]);
    assert.deepEqual(told(null), [false, false]);
  });
});

describe("a row", () => {
  it("is 12, 22, 2, 24, 12 high and a 1px line, whatever it lacks", () => {
    for (const platform of platforms) {
      const height = (over: Partial<list.WorkRow>) =>
        Math.round(frame(row(over, { platform }).root).height);
      assert.equal(height({}), 73);
      assert.equal(height({ lead: null, priority: null }), 73);
    }
  });

  it("tints edge to edge while its line keeps the margin", () => {
    const drawn = row();
    const button = pressOf(drawn, plain.spoken);
    assert.equal(frame(button.node).width, width + 32);
    assert.ok(button.props.pressedStyle);
    const line = drawn.parts.find((p) => styleOf(p).borderBottomWidth === 1);
    assert.equal(line && frame(line.node).width, width);
  });

  it("starts the title and the machine on one edge, with bars or without", () => {
    for (const priority of [1, 3, null] as const) {
      const drawn = row({ priority });
      const x = (words: string) => frame(textOf(drawn, words).node).x;
      assert.equal(x(plain.title), x(plain.where));
      assert.equal(x(plain.title) - frame(drawn.root).x, 24);
    }
  });

  it("keeps the state icons of different rows on one edge", () => {
    const iconX = (over: Partial<list.WorkRow>) => {
      const drawn = row(over);
      const icon = drawn.parts.find(
        (p) => p.type === "Icon" && p.props.size === 14,
      );
      assert.ok(icon);
      return frame(icon.node).x;
    };
    const first = iconX({});
    assert.equal(
      iconX({
        state: { icon: "calendar", label: "Scheduled", tone: "quiet" },
        lead: null,
      }),
      first,
    );
    assert.equal(
      iconX({ state: { icon: "pause", label: "On hold", tone: "amber" } }),
      first,
    );
  });

  it("cuts a long title on one line and never the day", () => {
    const title = "Replace the drive belt and realign both pulleys on line 4";
    const drawn = row({ title });
    assert.deepEqual(textOf(drawn, title).props.lines, {
      normal: 1,
      large: "wrap",
    });
    const day = textOf(drawn, plain.day.text);
    assert.equal(day.props.lines, undefined);
    assert.equal(styleOf(day).flexShrink, 0);
    const end = frame(day.node);
    assert.equal(end.x + end.width, frame(drawn.root).x + width);
  });

  it("writes a late day in red, and a cancelled title quietly", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      const late = row({ day: { text: "Sun 20 Dec", late: true } }, { scheme });
      const day = textOf(late, "Sun 20 Dec");
      assert.equal(day.props.color, colors.redlineText);
      assert.equal(styleOf(day).fontWeight, "600");
      assert.equal(
        textOf(row({}, { scheme }), "Sun 20 Dec").props.color,
        colors.textSecondary,
      );
      assert.equal(
        textOf(row({ cancelled: true }, { scheme }), plain.title).props.color,
        colors.textSecondary,
      );
    }
  });

  it("has no pill: the state is an icon and a word with no fill", () => {
    const drawn = row({
      third: [
        { key: "sync", icon: "alert", label: "Needs review", tone: "redline" },
        { key: "breakIn", label: "Break-in", tone: "quiet" },
      ],
    });
    for (const words of ["Permit +1", "Needs review", "Break-in"])
      assert.equal(
        styleOf(textOf(drawn, words)).backgroundColor,
        undefined,
        words,
      );
    assert.equal(drawn.parts.filter((p) => styleOf(p).borderWidth).length, 0);
  });

  it("stacks at the largest text, with nothing past the edge", () => {
    for (const platform of platforms) {
      const drawn = row(
        { title: "Replace the drive belt and realign both pulleys" },
        { platform, fontScale: 3 },
      );
      const y = (words: string) => frame(textOf(drawn, words).node).y;
      const title = y("Replace the drive belt and realign both pulleys");
      assert.ok(title < y(plain.day.text));
      assert.ok(y(plain.day.text) < y(plain.where));
      assert.ok(y(plain.where) < y("Permit +1"));
      for (const part of drawn.parts.filter((p) => p.type === "HumText")) {
        const at = frame(part.node);
        assert.ok(at.x + at.width <= frame(drawn.root).x + width + 1);
      }
    }
  });

  it("adds the plan's lines only when asked", () => {
    const text = "Mon 21 Dec, day shift";
    assert.throws(() => textOf(row(), text));
    textOf(row({ plan: { text, start: null } }), text);
  });
});

const order = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  created_at: "2026-12-01T08:00:00Z",
  status: "scheduled",
  priority: 2,
  finish_by: "2026-12-28T17:00:00Z",
  asset_id: "a1",
  location_id: "l1",
  readiness: [],
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  scheduled_day: null,
  shift_id: null,
  sync: "synced",
  media: null,
  ...over,
});

const site = (orders: ReturnType<typeof order>[], over = {}) => ({
  orders,
  assets: [{ id: "a1", name: "Conveyor C-14", code: "C-14" }],
  places: [{ id: "l1", name: "Packing hall" }],
  holds: [],
  schedule: { people: [], crews: [], shifts: [] },
  timeZone: "America/New_York",
  personId: "p1",
  timeSheetOf: () => ({ people: [] }),
  ...over,
});

function page(
  props: Record<string, unknown> = {},
  look: Look = {},
  focused: string[] = [],
) {
  const m = mounted("work-orders/WorkOrderList.tsx", "WorkOrderList", look, {
    ...markStands,
    LargeTitle: ({ text, maxScale }: { text: string; maxScale: number }) =>
      h("HumText", {
        type: "body-large",
        style: phoneType[look.platform ?? "ios"].listTitle,
        maxScale,
        children: text,
      }),
    // The shared search, with a box the test can type in and focus.
    ...device,
    TextInput: (p: Record<string, unknown>) => {
      (p.ref as { current: unknown }).current = {
        focus: () => focused.push("focus"),
      };
      return h("View", { ...p, ref: undefined, testID: "field" });
    },
    Tabs: box(44),
    ActionButton: ({ label, onPress }: Record<string, unknown>) =>
      h("Press", { label, onPress, style: { height: 48 } }),
    WorkOrderRow: box(73),
    WorkFilterSheet: box(0),
    firstUnrecordedStep: () => ({ number: 4 }),
    workRowOf: (o: { id: string }) => ({ id: o.id }),
  });
  const all = {
    data: site([order("1"), order("2")]),
    loaded: true,
    offline: false,
    failure: null,
    add: null,
    onOpen: () => {},
    onOpenWeek: () => {},
    ...props,
  };
  return {
    show: (over = {}) => m.show(() => ({ ...all, ...over })).at(-1) as Drawn,
    unmount: m.unmount,
  };
}
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
const part = (drawn: Drawn, prop: string) => {
  const found = drawn.parts.find((p) => p.props[prop] !== undefined);
  assert.ok(found, `nothing with ${prop}`);
  return found;
};
const tabs = (drawn: Drawn) => part(drawn, "choices");
const sheet = (drawn: Drawn) => part(drawn, "choice");
const type = (drawn: Drawn, text: string) =>
  (part(drawn, "onChangeText").props.onChangeText as (s: string) => void)(text);
const rowIds = (drawn: Drawn) =>
  drawn.parts
    .filter((p) => p.props.row)
    .map((p) => (p.props.row as { id: string }).id);

describe("the work list", () => {
  // The list's clock ticks: a real one would keep this file running.
  beforeEach(() =>
    mock.timers.enable({
      apis: ["setInterval", "Date"],
      now: Date.parse("2026-12-20T15:00:00Z"),
    }),
  );
  afterEach(() => mock.timers.reset());

  it("fits its title, Week, search and filter on one line, at full targets", () => {
    for (const platform of platforms) {
      const drawn = page({}, { platform }).show();
      const target = platform === "ios" ? 44 : 48;
      const title = frame(textOf(drawn, "Work").node);
      for (const label of ["Search work", "Filter work"]) {
        const at = frame(pressOf(drawn, label).node);
        assert.equal(at.width, target);
        assert.equal(at.height, target);
        assert.ok(at.y <= title.y && title.y + title.height <= at.y + target);
      }
    }
  });

  it("never draws Week larger than the title", () => {
    const drawn = page({}, { fontScale: 3.1 }).show();
    const [title, week] = ["Work", "Week"].map((words) => {
      const { fontSize } = styleOf(textOf(drawn, words));
      const { maxScale } = textOf(drawn, words).props;
      return fontSize * Math.min(3.1, maxScale as number);
    }) as [number, number];
    assert.ok(week < title, `${week} is not under ${title}`);
    assert.equal(
      pressOf(drawn, "Planner’s week").props.largeContentTitle,
      "Week",
    );
  });

  it("leaves Week out without its permission", () => {
    const drawn = page().show({ onOpenWeek: undefined });
    assert.equal(has(drawn, "Planner’s week"), false);
    assert.equal(has(page().show(), "Planner’s week"), true);
  });

  it("gives each tab its real count", () => {
    const drawn = page({
      data: site([
        order("1"),
        order("2", { readiness: [{ check: "parts_kitted", met: false }] }),
        order("3", { status: "closed" }),
      ]),
    }).show();
    const counts = tabs(drawn).props.choices as { count: number }[];
    assert.equal(counts[0]?.count, 2);
    assert.equal(counts[2]?.count, 1);
  });

  it("opens search from its icon, and × clears before it closes", () => {
    const focused: string[] = [];
    const list = page({}, {}, focused);
    press(pressOf(list.show(), "Search work"));
    let drawn = list.show();
    const field = () => drawn.parts.find((p) => p.props.testID === "field");
    assert.equal(field()?.props.autoFocus, true);
    type(drawn, "Job 2");
    drawn = list.show();
    assert.deepEqual(rowIds(drawn), ["2"]);
    textOf(drawn, "1 of 2");
    press(pressOf(drawn, "Clear search"));
    assert.deepEqual(focused, ["focus"]);
    drawn = list.show();
    assert.equal(field()?.props.value, "");
    press(pressOf(drawn, "Close search"));
    drawn = list.show();
    assert.equal(field(), undefined);
  });

  it("keeps the search text when nothing matches, and one tap brings all back", () => {
    const list = page();
    let drawn = list.show();
    const before = rowIds(drawn);
    press(pressOf(drawn, "Search work"));
    drawn = list.show();
    const field = () => drawn.parts.find((p) => p.props.testID === "field");
    type(drawn, "gearbox");
    drawn = list.show();
    assert.equal(field()?.props.value, "gearbox");
    textOf(drawn, workOrderCopy.noMatches("gearbox"));
    const clear = drawn.parts.filter(
      (p) => p.type === "Press" && p.props.label === "Clear search",
    );
    press(clear.at(-1) as Part);
    drawn = list.show();
    assert.deepEqual(rowIds(drawn), before);
  });

  it("marks the filter icon, says how many are on, and drops each by its chip", () => {
    const list = page();
    press(pressOf(list.show(), "Filter work"));
    let drawn = list.show();
    const { onChange, choice } = sheet(drawn).props as {
      onChange: (c: unknown) => void;
      choice: object;
    };
    onChange({ ...choice, sort: "title", plan: true });
    drawn = list.show();
    pressOf(drawn, "Filter work, 2 on");
    press(pressOf(drawn, "Remove Sorted by Title"));
    drawn = list.show();
    pressOf(drawn, "Filter work, 1 on");
    press(pressOf(drawn, "Remove Plan and readiness"));
    pressOf(list.show(), "Filter work");
  });

  for (const platform of platforms)
    it(`${platform}: a visit for complete work is its own, and leaves the person's choice alone`, () => {
      const orders = [
        order("1"),
        order("2", { status: "complete" }),
        order("3", { status: "complete" }),
      ];
      const list = page({ data: site(orders) }, { platform });
      const choose = (over: object) => {
        const { onChange, choice } = sheet(list.show()).props as {
          onChange: (c: unknown) => void;
          choice: object;
        };
        onChange({ ...choice, ...over });
      };
      press(pressOf(list.show(), "Filter work"));
      choose({ sort: "title", plan: true });
      const mine = sheet(list.show()).props.choice;

      const visit = {};
      let drawn = list.show({ visit });
      assert.deepEqual(rowIds(drawn).toSorted(), ["2", "3"]);
      textOf(drawn, "2 of 3");
      pressOf(drawn, "Filter work, 1 on");
      assert.equal(
        (sheet(drawn).props.choice as { complete: boolean }).complete,
        true,
      );
      const chip = pressOf(drawn, "Remove Complete");
      assert.ok(frame(chip.node).height + 16 >= 44);
      press(chip);
      drawn = list.show({ visit });
      assert.equal(rowIds(drawn).length, 3);
      pressOf(drawn, "Filter work");

      assert.deepEqual(
        rowIds(list.show({ visit: {} })).toSorted(),
        ["2", "3"],
        "a second visit starts narrowed again",
      );
      assert.deepEqual(sheet(list.show()).props.choice, mine);
    });

  it("says so when the last complete one is closed, with a way to clear", () => {
    const visit = {};
    const list = page({ visit, data: site([order("1")]) });
    let drawn = list.show();
    assert.deepEqual(rowIds(drawn), []);
    textOf(drawn, "No work orders match these filters");
    textOf(drawn, "0 of 1");
    press(pressOf(drawn, "Clear filters"));
    drawn = list.show();
    assert.deepEqual(rowIds(drawn), ["1"]);
    assert.equal(has(drawn, "Remove Complete"), false);
  });

  it("cuts nothing on a narrowed list at the largest text", () => {
    for (const platform of platforms) {
      const drawn = page(
        { visit: {}, data: site([order("1", { status: "complete" })]) },
        { platform, fontScale: 3.1 },
      ).show();
      const label = frame(textOf(drawn, "Complete").node);
      assert.ok(label.x >= 0 && label.x + label.width <= width);
    }
  });

  it("shows the job my own timer runs on, and no gap without one", () => {
    const running = {
      data: site([order("1", { status: "in_progress" }), order("2")], {
        checklist: { read: () => ({ known: true, state: { total: 5 } }) },
        timeSheetOf: (id: string) => ({
          people:
            id === "1"
              ? [
                  {
                    person_id: "p1",
                    running: new Date(Date.now() - 2_538_000).toISOString(),
                  },
                ]
              : [],
        }),
      }),
    };
    const opened: string[] = [];
    const drawn = page({
      ...running,
      onOpen: (id: string) => opened.push(id),
    }).show();
    textOf(drawn, "Step 4 of 5");
    textOf(drawn, "0:42:18");
    const card = drawn.parts.find(
      (p) =>
        p.type === "Press" &&
        String(p.props.label).startsWith("Your running job, Job 1, Step 4"),
    );
    assert.ok(card);
    press(card);
    assert.deepEqual(opened, ["1"]);
    assert.equal(named(page().show(), "RunningJob").length, 0);
  });

  it("never lets a long running title push its timer off the card", () => {
    for (const fontScale of [1, 3]) {
      const drawn = page(
        {
          data: site(
            [
              order("1", {
                status: "in_progress",
                title: "Replace the drive belt and realign both pulleys",
              }),
            ],
            {
              timeSheetOf: () => ({
                people: [
                  {
                    person_id: "p1",
                    running: new Date(Date.now() - 90_000).toISOString(),
                  },
                ],
              }),
            },
          ),
        },
        { fontScale },
      ).show();
      const clock = frame(textOf(drawn, "0:01:30").node);
      const card = frame(named(drawn, "RailCard")[0]?.node as Part["node"]);
      assert.ok(clock.x + clock.width <= card.x + card.width - 16);
    }
  });

  it("keeps a program's long running title clear of the chevron at large text", () => {
    // Drawn wider than it was measured, the title leaves blank lines under it.
    const title =
      "Layer clamp closes late and pushes the top layer out of line";
    const by = {
      agent_name: "Northfield Palletizer Vibration and Temperature Gateway",
      kind: "agent",
    };
    for (const platform of platforms) {
      const drawn = page(
        {
          data: site(
            [order("1", { status: "in_progress", title, title_by: by })],
            {
              timeSheetOf: () => ({
                people: [
                  {
                    person_id: "p1",
                    running: new Date(Date.now() - 90_000).toISOString(),
                  },
                ],
              }),
            },
          ),
        },
        { platform, fontScale: 2 },
      ).show();
      const chevron = drawn.parts.find((p) => p.props.name === "chevron-right");
      assert.ok(chevron);
      for (const words of [title, by.agent_name]) {
        const box = frame(textOf(drawn, words).node);
        assert.ok(box.x + box.width <= frame(chevron.node).x - spacing.md);
      }
    }
  });

  it("says what each empty tab means, with one way on", () => {
    const list = page({ data: site([]) });
    let drawn = list.show();
    textOf(drawn, workOrderCopy.noOpenTitle);
    for (const [tab, title] of [
      ["waiting", "Every open job is ready to start"],
      ["closed", workOrderCopy.noClosedTitle],
    ] as const) {
      (tabs(drawn).props.onChange as (tab: string) => void)(tab);
      drawn = list.show();
      textOf(drawn, title);
    }
    press(pressOf(drawn, "Show open work"));
    drawn = list.show();
    assert.equal(tabs(drawn).props.value, "open");
    drawn = list.show({ add: { label: "New work order", onPress() {} } });
    pressOf(drawn, "New work order");
  });

  it("tells loading, a failed load and offline apart, before the first load", () => {
    const list = page({ data: site([]), loaded: false });
    const busy = list
      .show()
      .parts.find((p) => p.props.accessibilityRole === "progressbar");
    assert.equal(busy?.props.accessibilityLabel, "Loading work orders");
    let tried = 0;
    let drawn = list.show({
      failure: { body: "Safe.", label: "Try again", retry: () => tried++ },
    });
    textOf(drawn, "Work orders didn’t load");
    textOf(drawn, "Safe.");
    assert.equal(noticeLine(drawn), 1); // A card, so it reads as a problem.
    press(pressOf(drawn, "Try again"));
    assert.equal(tried, 1);
    drawn = list.show({ offline: true });
    textOf(drawn, "No work orders on this phone yet");
    assert.equal(noticeLine(drawn), undefined);
  });
});

describe("the filter sheet", () => {
  function filter(over: Partial<list.ListChoice> = {}, look: Look = {}) {
    const changes: list.ListChoice[] = [];
    const choice = { ...list.startingChoice, ...over };
    const through = ({ children }: { children: unknown }) =>
      h("View", { children });
    const drawn = mounted(
      "work-orders/WorkFilterSheet.tsx",
      "WorkFilterSheet",
      look,
      {
        DetentSheet: through,
        SheetInsets: through,
        SheetFirstField: through,
        SheetScrollView: through,
        PinnedActionBar: through,
        PinnedBarScope: ({
          bar,
          children,
        }: {
          bar: unknown;
          children: (bottom: number) => unknown;
        }) => h("View", { children: [children(0), bar] }),
        ActionButton: ({ label, onPress }: Record<string, unknown>) =>
          h("Press", { label, onPress, style: { height: 56 } }),
      },
    )
      .show(() => ({
        choice,
        list: {
          rows: [{}, {}, {}],
          counts: { open: 3, waiting: 0, closed: 0 },
          sort: choice.sort ?? list.defaultSort(choice.tab),
          mine: 2,
          unplanned: 1,
          complete: 3,
          offers: { mine: true, unplanned: false, complete: choice.complete },
        },
        onChange: (next: list.ListChoice) => changes.push(next),
        onClose: () => {},
      }))
      .at(-1) as Drawn;
    return { drawn, changes };
  }

  it("agrees with the Complete chip, and clears it", () => {
    for (const platform of platforms) {
      const { drawn, changes } = filter({ complete: true }, { platform });
      const box = pressOf(drawn, "Complete, 3");
      assert.equal(box.props.role, "checkbox");
      assert.deepEqual(box.props.state, { checked: true });
      assert.ok(frame(box.node).height >= (platform === "ios" ? 44 : 48));
      press(box);
      press(pressOf(drawn, "Clear filters and sort"));
      assert.deepEqual(changes, [list.startingChoice, list.startingChoice]);
      assert.equal(has(filter({}, { platform }).drawn, "Complete, 3"), false);
    }
  });

  it("holds the four sorts, and only the filters worth offering", () => {
    const { drawn, changes } = filter();
    const radios = drawn.parts.filter(
      (p) => p.props.role === "radio" && p.type === "Press",
    );
    assert.equal(radios.length, 4);
    assert.deepEqual(
      radios.map((p) => (p.props.state as { checked: boolean }).checked),
      [true, false, false, false],
    );
    assert.equal(has(drawn, "Mine, 2"), true);
    assert.equal(has(drawn, "Unplanned, 1"), false);
    press(pressOf(drawn, "Mine, 2"));
    assert.equal(changes[0]?.mine, true);
    pressOf(drawn, "Show 3 jobs");
  });

  it("keeps Clear in reach, and greys it with nothing on", () => {
    assert.equal(
      pressOf(filter().drawn, "Clear filters and sort").props.onPress,
      undefined,
    );
    const { drawn, changes } = filter({ mine: true, query: "belt" });
    press(pressOf(drawn, "Clear filters and sort"));
    assert.equal(changes[0]?.mine, false);
    assert.equal(changes[0]?.query, "belt");
  });

  it("gives every choice a full target, inside the sheet at the largest text", () => {
    for (const platform of platforms)
      for (const fontScale of [1, 3]) {
        const { drawn } = filter({ mine: true }, { platform, fontScale });
        for (const part of drawn.parts.filter(
          (p) => p.type === "Press" && p.props.role !== undefined,
        )) {
          const at = frame(part.node);
          assert.ok(Math.round(at.height) >= (platform === "ios" ? 44 : 48));
          assert.ok(at.x + at.width <= width);
        }
      }
  });

  it("marks a choice that is on by more than colour on Android", () => {
    const icons = (platform: NativePlatform) =>
      filter({}, { platform }).drawn.parts.filter((p) => p.type === "Icon")
        .length;
    assert.equal(icons("android"), 1);
    assert.equal(icons("ios"), 0);
  });
});

describe("the shared parts an empty list and an asset row draw", () => {
  const part = (file: string, name: string, props: Record<string, unknown>) => {
    return mount(
      {
        platform: "ios",
        fontScale: 1,
        width,
        sync: { kind: "synced", ago: "just-now" },
      },
      file,
      name,
      {
        typesScreen: {
          crit: (l: string) => `Crit ${l}`,
          notScored: "Not scored",
        },
        chipColors: () => ({}),
        critColors: () => ({}),
        buttonLook,
        secondaryFill: () => ({}),
        ActionButton: ({ label, tone, onPress }: Record<string, unknown>) =>
          h("Press", { label, tone, onPress, style: { height: 48 } }),
      },
    )
      .show(() => props)
      .at(-1) as Drawn;
  };
  const filled = (drawn: Drawn) =>
    drawn.parts.filter(
      (p) => styleOf(p).backgroundColor || styleOf(p).borderWidth,
    ).length;

  it("draws an asset's marks as plain words, with no fill or border", () => {
    for (const [name, props, words] of [
      ["CritChip", { level: "B" }, "Crit B"],
      ["CritChip", { level: null }, "Not scored"],
      ["Tag", { label: "Line 2" }, "Line 2"],
    ] as const) {
      const drawn = part("asset-types/ui.tsx", name, props);
      textOf(drawn, words);
      assert.equal(filled(drawn), 0, `${name} ${words}`);
    }
  });

  it("gives an empty state one quiet button", () => {
    let added = 0;
    const drawn = part("shell/parts.tsx", "EmptyState", {
      title: "No work orders",
      body: "None yet.",
      action: { label: "New work order", onPress: () => added++ },
    });
    const button = pressOf(drawn, "New work order");
    assert.equal(button.props.tone, "secondary");
    press(button);
    assert.equal(added, 1);
  });
});
