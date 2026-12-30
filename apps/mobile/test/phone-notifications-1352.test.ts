import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { NotificationView } from "@hum/session";
import { humTheme } from "@hum/tokens";
import * as notifications from "../src/inbox/notifications.ts";
import * as swipe from "../src/inbox/swipe-read.ts";
import { upgradeList } from "../src/inbox/upgrade-orders.ts";
import * as gestures from "../src/shell/gestures.ts";
import * as states from "../src/shell/states-model.ts";
import {
  type Look,
  type Part,
  platforms,
  stage,
  styleOf,
} from "./draw-part.ts";
import { emptyInbox, NOW, phone, ZONE } from "./inbox-1352.ts";
import {
  button,
  isTarget,
  looks,
  paint,
  pressable,
  readable,
  said,
  screen,
  set,
  slot,
  tap,
  texts,
  words,
} from "./inbox-screen.ts";
import {
  credited,
  LINE,
  markFile,
  markStands,
  uncredited,
} from "./program-mark.ts";
import { h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The Inbox tab's first screen of #1352, drawn from its shipped source:
// DESIGN.md "Notifications (#409)", Phones.

mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });

const row = (over: object = {}) => ({
  id: "n1",
  site_id: "s1",
  kind: "work_assigned",
  record_table: "work_order",
  record_id: "wo1",
  code: "WO-1042",
  title: "Boiler low water trip",
  what: { kind: "work_assigned", key: "assignedToYou", params: {} },
  actor: { name: "Ola Berg", role: "Planner" },
  at: "2026-12-02T20:10:00Z",
  first_at: "2026-12-02T20:10:00Z",
  unread: true,
  update_count: 1,
  items: [],
  comment_id: null,
  ...over,
});
const read = row({
  id: "n2",
  code: "WO-1043",
  title: "Fan belt",
  unread: false,
});

// The row at rest: no finger is on it, so what moves it does nothing.
const still = {
  noneHeld: new Set(),
  GestureDetector: (p: { children: unknown }) => p.children,
  usePanGesture: () => ({}),
  useSharedValue: (value: unknown) => ({ get: () => value, set: () => {} }),
  useAnimatedStyle: (style: () => object) => style(),
  Reanimated: { View: slot() },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  // A day's rows show, or are folded away.
  Animated: {
    View: (p: { style: { display: string }; children: unknown }) =>
      p.style.display === "none" ? null : p.children,
  },
  // The phone's own menu, with its first choice taken.
  showMenu: (_: string, __: unknown, ___: string, pick: () => void) => {
    pick();
    return true;
  },
  SvgXml: () => h("View", {}),
};

function open(over: object = {}, props: object = {}, look: Look = {}) {
  const calls: unknown[][] = [];
  const note =
    (what: string) =>
    (...given: unknown[]) =>
      void calls.push([what, ...given]);
  const staged = stage("inbox/NotificationFeed.tsx", "InboxHome", {
    ...look,
    extra: {
      ...phone,
      ...notifications,
      ...swipe,
      ...gestures,
      ...states,
      ...still,
      ...look.extra,
      copy: phone.notificationCopy,
    },
    more: [
      ...(look.more ?? []),
      "auth/ui.tsx",
      "asset-types/ui.tsx",
      "shell/states.tsx",
      "sites/ui.tsx",
    ],
  });
  const given = {
    held: ["Planner"],
    inbox: emptyInbox,
    requests: null,
    timeZone: ZONE,
    onList: note("list"),
    onTarget: note("target"),
    swipeRead: { held: new Set(), mark: note("mark") },
    feed: {
      state: {
        saved: { rows: [row(), read], savedAt: NOW },
        loading: false,
        failed: false,
      },
      waitedPastDelay: true,
      online: true,
      open: note("open"),
      refresh: note("refresh"),
      markRead: note("read"),
      recordOnPhone: () => true,
      fetchRecord: note("fetch"),
      openSettings: note("settings"),
      ...over,
    },
    ...props,
  };
  return { calls, show: () => staged(given) };
}

const review = { ...emptyInbox, needsReview: 2 };
const head = [
  "Waiting for you",
  "[Conflicts and review, 2 need review]",
  "[Agent proposals, 2 waiting · oldest 1 min]",
];
const filters = (chosen: string) =>
  ["All", "Unread", "Mentions"].map((name) =>
    name === chosen ? `[${name}, on]` : `[${name}]`,
  );
const unreadRow =
  "WO-1042, Boiler low water trip, Assigned to you, Ola Berg, Planner · 14:10, Unread";
const readRow = "WO-1043, Fan belt, Assigned to you, Ola Berg, Planner · 14:10";
const day = [
  `[${unreadRow}]`,
  "[Actions for Boiler low water trip]",
  `[${readRow}]`,
];
const rows = (list: string[]) => [...list].sort();
const none = {
  state: { saved: { rows: [], savedAt: NOW }, loading: false, failed: false },
};

const nothing = [
  "You’re up to date",
  "Work assigned to you, mentions and changes to your work orders show here.",
  "[Choose what reaches you]",
];

describe("the notifications at the largest text", () => {
  for (const platform of platforms)
    it(`${platform}: gives the heading its own line and cuts no title`, () => {
      for (const fontScale of [1, 3.1]) {
        const drawn = open({}, {}, { platform, fontScale }).show();
        const box = (part: Part) => frame(part.node);
        const heading = box(words(drawn, "Notifications"));
        const mark = box(button(drawn, "Mark all read"));
        const large = fontScale > 1;
        assert.equal(
          Math.round(mark.y) >= Math.round(heading.y + heading.height),
          large,
        );
        assert.deepEqual(words(drawn, "Boiler low water trip").props.lines, {
          normal: 1,
          large: "wrap",
        });
      }
    });
});

describe("the Inbox tab on a phone", () => {
  it("opens approvals from the waiting row", () => {
    for (const platform of platforms) {
      const { calls, show } = open(
        {
          approvals: {
            count: 1,
            oldest_at: new Date(NOW - 60000).toISOString(),
            oldest_age_seconds: 60,
          },
        },
        {},
        { platform },
      );
      tap(button(show(), "Approvals, 1 waiting · oldest 1 min"));
      assert.deepEqual(calls, [["list", "approvals"]]);
    }
  });
  it("lists what waits, then the notifications, in today's order", () => {
    for (const platform of platforms) {
      const { calls, show } = open(
        {},
        { inbox: review, agentProposals: { count: 2, oldestAt: null } },
        { platform },
      );
      const lines = screen(show());
      assert.deepEqual(lines.slice(0, 9), [
        ...head,
        "Notifications",
        "[Mark all read]",
        ...filters("All"),
        "[Today, 2]",
      ]);
      assert.deepEqual(rows(lines.slice(9)), rows(day));
      tap(button(show(), "Conflicts and review, 2 need review"));
      tap(button(show(), "Mark all read"));
      tap(button(show(), unreadRow));
      assert.deepEqual(calls.slice(0, 3), [
        ["list", "conflicts"],
        ["read", ["n1"]],
        ["read", ["n1"]],
      ]);
      assert.equal(calls[3]?.[0], "target");
    }
  });

  it("lists a rule's notice (#1494) beside an agent's mention (#1473), and opens each one's record", () => {
    const byRule = row({
      kind: "automation_rule_notice",
      record_table: "location",
      record_id: "l1",
      code: "LOC-0001",
      title: "Line 3",
      what: {
        kind: "automation_rule_notice",
        key: "session.notifications.what.byAutomationRule",
        params: { rule: "Line 3 changes", started_by: "location_changed" },
      },
      actor: null,
      unread: false,
    });
    const byAgent = row({
      id: "n2",
      kind: "mentioned",
      what: { kind: "mentioned", key: "mentioned", params: {} },
      actor: {
        name: "Agent Plant Copilot",
        role: null,
        program: { name: "Plant Copilot", kind: "agent" },
      },
      unread: false,
    });
    const said = [
      "LOC-0001, Line 3, Location changed · rule “Line 3 changes”, Hum · 14:10",
      "WO-1042, Boiler low water trip, Mentioned you, Agent Plant Copilot · 14:10",
    ];
    for (const platform of platforms) {
      const { calls, show } = open(
        {
          state: {
            saved: { rows: [byRule, byAgent], savedAt: NOW },
            loading: false,
            failed: false,
          },
        },
        {},
        { platform },
      );
      const lines = screen(show());
      for (const words of said) {
        assert.ok(lines.includes(`[${words}]`), lines.join("\n"));
        tap(button(show(), words));
      }
      const targets = calls.filter(([what]) => what === "target");
      assert.deepEqual(
        targets.map(([, target]) => (target as { kind: string }).kind),
        ["open", "open"],
      );
    }
  });

  it("shows why Hum paused a rule, whole under a long name, and opens that rule (#1760)", () => {
    const rule =
      "Tell the technician and the planner about every breakdown on the filler, the capper and the labeller";
    const reasons = {
      too_many_runs: "It ran more than 100 times in an hour.",
      author_gone: "Mei Tanaka can’t build rules here any more.",
    };
    const pauseOf = (reason: keyof typeof reasons) => {
      const what = {
        kind: "automation_rule_paused",
        key: "session.notifications.what.automationRulePaused",
        params: { rule, reason, author: "Mei Tanaka" },
      };
      return {
        kind: "automation_rule_paused",
        record_table: "automation_rule",
        record_id: `rule-${reason}`,
        code: null,
        title: rule,
        what,
        actor: null,
      };
    };
    for (const platform of platforms)
      for (const fontScale of [1, 1.3, 3.1])
        for (const reason of ["too_many_runs", "author_gone"] as const) {
          const pause = pauseOf(reason);
          const entry = { ...row(pause) };
          for (const [over, start] of [
            [{}, ""],
            [
              { update_count: 2, items: [entry, entry] },
              "2 updates · latest: ",
            ],
          ] as const) {
            const { calls, show } = open(
              {
                state: {
                  saved: { rows: [row({ ...pause, ...over })], savedAt: NOW },
                  loading: false,
                  failed: false,
                },
                // The phone keeps no rules: Hum has them.
                recordOnPhone: () => false,
              },
              {},
              { platform, fontScale },
            );
            const drawn = show();
            const what = words(
              drawn,
              `${start}Hum paused “${rule}”. ${reasons[reason]}`,
            );
            assert.equal(what.props.lines, undefined, "nothing is cut");
            const box = frame(what.node);
            assert.ok(box.x >= -0.5 && box.x + box.width <= 390.5);
            const line = pressable(drawn).find((p) =>
              String(p.props.label).includes(reasons[reason]),
            );
            assert.ok(line);
            tap(line);
            assert.deepEqual(calls, [
              ["read", ["n1"]],
              [
                "target",
                {
                  kind: "open",
                  table: "automation_rule",
                  id: `rule-${reason}`,
                  code: null,
                  name: rule,
                },
              ],
            ]);
          }
        }
    // Every other row keeps its two lines.
    assert.deepEqual(words(open().show(), "Assigned to you").props.lines, {
      normal: 2,
      large: "wrap",
    });
  });

  it("counts what waits in the row's own words, with no filled badge", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = open({}, { inbox: review }, look).show();
      const count = words(drawn, "2");
      const line = words(drawn, "2 need review");
      assert.equal(count.props.color, colors.redlineText);
      assert.equal(line.props.color, colors.redlineText);
      readable(colors.redlineText, [colors.surface]);
      assert.ok(
        !drawn.parts.some((p) => styleOf(p).backgroundColor === colors.redline),
      );
      const calm = open({}, {}, look).show();
      assert.equal(words(calm, "0").props.color, colors.textSecondary);
    }
    // An empty queue of proposals says so and counts nothing.
    const empty = open(
      {},
      { agentProposals: { count: 0, oldestAt: null }, inbox: review },
    );
    const shown = texts(empty.show()).map(said);
    assert.ok(shown.includes("Nothing to review") && !shown.includes("0"));
  });

  it("offers Mark all read as a blue text button, only while something is unread", () => {
    for (const look of looks)
      assert.equal(
        paint(open({}, {}, look).show(), "Mark all read", look.scheme),
        "text",
      );
    const all = open({
      state: {
        saved: { rows: [read], savedAt: NOW },
        loading: false,
        failed: false,
      },
    });
    assert.ok(!screen(all.show()).includes("[Mark all read]"));
  });

  it("tells an unread row by its weight and a word, in the same colours as a read one", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = open({}, {}, look).show();
      set(words(drawn, "Boiler low water trip"), "16/22", "600");
      set(words(drawn, "Fan belt"), "16/22", "400");
      const byline = words(drawn, "Unread · Ola Berg, Planner · 14:10");
      const [word] = byline.props.children as Part[];
      assert.ok(word);
      assert.equal(said(word), "Unread");
      assert.equal(styleOf(word).fontWeight, "600");
      for (const label of [unreadRow, readRow]) {
        const icons = drawn.parts.filter(
          (p) =>
            p.type === "Icon" && p.path.startsWith(button(drawn, label).path),
        );
        assert.deepEqual(
          icons.map((p) => p.props.color),
          [colors.textSecondary],
          label,
        );
      }
    }
  });

  it("marks a row read from its menu where it can't be swiped", () => {
    const { calls, show } = open();
    tap(button(show(), "Actions for Boiler low water trip"));
    assert.deepEqual(calls, [["mark", "n1"]]);
    const swiped = open(
      {},
      { swipeRead: { held: new Set(["n1"]), mark: () => {} } },
    );
    assert.ok(
      !screen(swiped.show()).some((line) =>
        /Unread$|^\[Actions/.test(line.replace("[Unread]", "")),
      ),
    );
  });

  it("opens the updates of a row that stands for several", () => {
    const several = row({
      update_count: 2,
      items: [
        {
          kind: "work_assigned",
          what: { kind: "work_assigned", key: "assignedToYou", params: {} },
          at: "2026-12-02T20:10:00Z",
          actor: { name: "Ola Berg", role: "Planner" },
        },
        {
          kind: "work_assigned",
          what: { kind: "work_assigned", key: "assignedToYou", params: {} },
          at: "2026-12-02T20:00:00Z",
          actor: { name: "Ola Berg", role: "Planner" },
        },
      ],
    });
    const { show } = open({
      state: {
        saved: { rows: [several], savedAt: NOW },
        loading: false,
        failed: false,
      },
    });
    assert.ok(!screen(show()).includes("14:00"));
    tap(button(show(), "Show the updates"));
    const lines = screen(show());
    assert.ok(lines.includes("[Hide the updates]"));
    assert.ok(lines.includes("14:10") && lines.includes("14:00"));
  });

  it("keeps every state in today's words", () => {
    const cases: [object, string[]][] = [
      [
        {
          online: false,
          state: {
            saved: { rows: [], savedAt: NOW },
            loading: false,
            failed: false,
          },
        },
        [
          ...filters("All"),
          "Showing what this phone had at 14:30. New notifications come when it reconnects.",
          ...nothing,
        ],
      ],
      [
        { state: { saved: null, loading: true, failed: false } },
        filters("All"),
      ],
      [{ ...none }, [...filters("All"), ...nothing]],
    ];
    for (const platform of platforms)
      for (const [over, after] of cases) {
        const lines = screen(open(over, {}, { platform }).show());
        assert.deepEqual(lines.slice(3), after, platform);
      }
    // While the first ones load, the shared grey rows stand in for them.
    const waiting = open({
      state: { saved: null, loading: true, failed: false },
    }).show();
    const busy = waiting.parts.filter(
      (p) =>
        (p.props.accessibilityState as { busy?: boolean } | undefined)?.busy,
    );
    assert.deepEqual(
      busy.map((p) => p.props.accessibilityLabel),
      [phone.notificationCopy.loading],
    );
    const { show } = open({ ...none });
    tap(button(show(), "Mentions"));
    assert.deepEqual(screen(show()).slice(3), [
      ...filters("Mentions"),
      "No mentions yet",
      "You’ll see messages that mention you here.",
      "[Show all notifications]",
    ]);
    tap(button(show(), "Unread"));
    assert.deepEqual(screen(show()).slice(6), [
      "No unread notifications",
      "You’ve read the notifications in this list.",
      "[Show all notifications]",
    ]);
  });

  it("says a failed load on an iPhone and tries again", () => {
    const failed = {
      state: {
        saved: { rows: [read], savedAt: NOW },
        loading: false,
        failed: true,
      },
    };
    const { calls, show } = open(failed);
    const lines = screen(show());
    assert.ok(
      lines.join("\n").includes("Couldn’t load notifications"),
      lines.join("\n"),
    );
    assert.ok(lines.includes(`[${readRow}]`));
    tap(button(show(), "Try again"));
    // The feed is in view, so this opens it.
    assert.deepEqual(calls, [["open"]]);
    // Android says it in the bar at the bottom of the screen.
    const android = screen(open(failed, {}, { platform: "android" }).show());
    assert.ok(!android.includes("[Try again]"));
  });

  it("gives every control its full target and every word enough contrast", () => {
    for (const look of looks) {
      const drawn = open({}, { inbox: review }, look).show();
      // One of the filters is its part of the tray they share.
      const filter = ["All", "Unread", "Mentions"];
      for (const part of pressable(drawn))
        if (!filter.includes(String(part.props.label)))
          isTarget(part, look.platform);
      const colors = humTheme[look.scheme];
      for (const part of texts(drawn))
        readable(part.props.color, [colors.surface, colors.canvas]);
    }
  });
});

// Native keyboard activation reaches the focused Press through onPress.
function activate(part: Part, platform: "android" | "ios") {
  const control = mount(
    {
      platform,
      fontScale: 3.1,
      width: 320,
      sync: { kind: "synced", ago: "just-now" },
    },
    "shell/ui.tsx",
    "Press",
    {
      InertContext: { current: false },
      AnimatedPressable: ({ style, ...props }: Record<string, unknown>) =>
        h("Pressable", { ...props, paint: style }),
      Animated: {
        Value: class {
          stopAnimation() {}
          setValue() {}
        },
      },
      useShell: () => ({ reduceMotion: true, colors: humTheme.dark }),
    },
  );
  const draw = () =>
    control
      .show(() => ({ ...part.props, children: null }))
      .at(-1)
      ?.parts.find((p) => p.type === "Pressable") ?? assert.fail();
  const native = draw();
  assert.equal(native.props.accessibilityRole, "button");
  assert.notEqual(native.props.focusable, false);
  assert.equal(native.props.accessibilityLabel, part.props.label);
  assert.deepEqual(native.props.accessibilityState, part.props.state);
  (native.props.onFocus as () => void)();
  const focused = draw();
  assert.equal(
    Object.assign({}, ...(focused.props.paint as object[])).outlineWidth,
    2,
  );
  return tap(focused);
}

for (const platform of platforms)
  for (const scheme of ["light", "dark"] as const)
    it(`${platform} ${scheme}: a short narrow Inbox opens and folds the upgrade list with one read target`, async () => {
      const title = "Replace the cover on the long transfer conveyor";
      const order = { id: crypto.randomUUID(), code: "WO-99", title };
      const summary = row({
        kind: "approval_upgrade_summary",
        record_table: "site",
        record_id: "s1",
        title: "Approvals",
        code: null,
        actor: null,
        what: {
          kind: "approval_upgrade_summary",
          key: "approvalUpgradeSummary",
          params: { count: 2 },
        },
      });
      const store = upgradeList(
        async () => ({ orders: [order], next: null, count: 1 }),
        assert.fail,
        assert.fail,
      );
      store.connect(true);
      const upgrades = {
        store,
        get list() {
          return store.snapshot();
        },
      };
      const { show, calls } = open(
        {
          upgrades,
          state: {
            saved: { rows: [summary], savedAt: NOW },
            loading: false,
            failed: false,
          },
        },
        {},
        { platform, scheme, fontScale: 3.1, width: 320, height: 480 },
      );
      const folded = show();
      const control = button(folded, "2 work orders");
      assert.deepEqual(control.props.state, { expanded: false });
      words(
        folded,
        "2 work orders from before the upgrade wait for your approval.",
      );
      assert.ok(!screen(folded).join("").includes("Show updates"));
      isTarget(control, platform);
      await activate(control, platform);
      const list = show();
      const count = button(list, "1 work order");
      assert.equal(count.path, control.path);
      assert.deepEqual(count.props.state, { expanded: true });
      words(
        list,
        "1 work order from before the upgrade waits for your approval.",
      );
      const name = `WO-99, ${title}`;
      const link = button(list, name);
      isTarget(link, platform);
      const text = words(list, name);
      const box = frame(text.node);
      assert.ok(box.width <= 320 && box.height > 40);
      assert.equal(text.props.lines, undefined);
      assert.deepEqual(calls, []);
      tap(link);
      assert.deepEqual(calls, [
        ["read", ["n1"]],
        [
          "target",
          {
            kind: "open",
            table: "work_order",
            id: order.id,
            name: title,
            code: "WO-99",
            siteId: "s1",
          },
        ],
      ]);
      await tap(count);
      const closed = show();
      assert.equal(button(closed, "1 work order").path, control.path);
      assert.ok(!screen(closed).join("").includes(title));
      tap(link);
      assert.equal(calls.length, 2);
      const main =
        pressable(closed).find((p) =>
          String(p.props.label).startsWith("Approvals,"),
        ) ?? assert.fail();
      await activate(main, platform);
      assert.deepEqual(calls.slice(2), [
        ["read", ["n1"]],
        ["list", "approvals"],
      ]);
    });
it("keeps links through Show more, failure and Try again; a missing route leaves Approvals", async () => {
  const first = { id: crypto.randomUUID(), code: null, title: "Inspect hose" };
  const second = {
    id: crypto.randomUUID(),
    code: "WO-54",
    title: "Check seal",
  };
  const summary = row({
    kind: "approval_upgrade_summary",
    record_table: "site",
    record_id: "s1",
    title: "Approvals",
    code: null,
    actor: null,
    what: {
      kind: "approval_upgrade_summary",
      key: "approvalUpgradeSummary",
      params: { count: 2 },
    },
  });
  let request = 0;
  const store = upgradeList(
    async () => {
      switch (++request) {
        case 1:
          return { count: 2, orders: [first], next: "next page" };
        case 2:
          return "failed";
        case 3:
          return { count: 2, orders: [second], next: null };
        default:
          return "unsupported";
      }
    },
    () => {},
    () => {},
  );
  const destinations: string[] = [];
  const { show, calls } = open({
    place: (node: { host: string }) => destinations.push(node.host),
    upgrades: {
      store,
      get list() {
        return store.snapshot();
      },
    },
    state: {
      saved: { rows: [summary], savedAt: NOW },
      loading: false,
      failed: false,
    },
  });
  await tap(button(show(), "2 work orders"));
  const offline = show();
  words(offline, phone.notificationCopy.errorTitle);
  store.connect(true);
  await tap(button(offline, "Try again"));
  const ready = show();
  assert.deepEqual(destinations, [
    button(ready, "No code yet, Inspect hose").path,
  ]);
  await tap(button(ready, "Show more"));
  const failed = show();
  assert.equal(destinations.at(-1), button(failed, "Try again").path);
  button(failed, "No code yet, Inspect hose");
  await tap(button(failed, "Try again"));
  const added = show();
  assert.equal(destinations.at(-1), button(added, "WO-54, Check seal").path);
  await tap(button(show(), "2 work orders"));
  await tap(button(show(), "2 work orders"));
  const old = show();
  assert.ok(!screen(old).join("").includes("Inspect hose"));
  assert.deepEqual(calls, []);
  tap(
    pressable(old).find((p) =>
      String(p.props.label).startsWith("Approvals,"),
    ) ?? assert.fail(),
  );
  assert.deepEqual(calls, [
    ["read", ["n1"]],
    ["list", "approvals"],
  ]);
});
it("keeps button identity on count changes and places focus after a removal or fresh return", async () => {
  const a = { id: "one", title: "Pump", code: "WO-1" };
  const b = { id: "two", title: "Belt", code: "WO-2" };
  let jobs = [a, b];
  const summary = row({
    kind: "approval_upgrade_summary",
    title: "Approvals",
    record_table: "site",
    record_id: "s1",
    code: null,
    actor: null,
    what: {
      kind: "approval_upgrade_summary",
      key: "approvalUpgradeSummary",
      params: { count: 2 },
    },
  });
  const store = upgradeList(
    async () => ({ count: jobs.length, orders: jobs, next: null }),
    assert.fail,
    assert.fail,
  );
  const placed: string[] = [];
  const { show, calls } = open({
    upgrades: {
      store,
      get list() {
        return store.snapshot();
      },
    },
    place: (node: { host: string }) => placed.push(node.host),
    state: {
      saved: { rows: [summary], savedAt: NOW },
      loading: false,
      failed: false,
    },
  });
  store.connect(true);
  const control = button(show(), "2 work orders");
  await tap(control);
  const keep = button(show(), "WO-2, Belt");
  (keep.props.onFocusChange as (value: boolean) => void)(true);
  const summaryAt = (count: number) =>
    ({
      ...summary,
      what: { ...summary.what, params: { count } },
    }) as NotificationView;
  jobs = [b];
  await store.reconcile([summaryAt(1)]);
  const one = show();
  assert.equal(button(one, "1 work order").path, control.path);
  assert.equal(button(one, "WO-2, Belt").path, keep.path);
  assert.deepEqual(placed, []);
  jobs = [a, { id: "three", title: "Seal", code: "WO-3" }];
  await store.reconcile([summaryAt(2)]);
  const two = show();
  assert.deepEqual(placed, [control.path]);
  assert.equal(button(two, "2 work orders").path, control.path);
  assert.ok(!screen(two).join("").includes("Belt"));
  store.close();
  show();
  const back = store.reopen(summaryAt(2), a.id);
  const loading = show();
  assert.deepEqual(button(loading, "2 work orders").props.state, {
    expanded: true,
  });
  words(loading, phone.notificationCopy.loading);
  assert.ok(!screen(loading).join("").includes("Pump"));
  await back;
  const restored = show();
  assert.equal(placed.at(-1), button(restored, "WO-1, Pump").path);
  assert.deepEqual(calls, []);
});

it("Android Back waits for fresh order layout and discards superseded or dragged returns", async () => {
  const orders = Array.from({ length: 50 }, (_, i) => ({
    id: String(i + 1),
    code: `WO-${i + 1}`,
    title: "Pump",
  }));
  const summary = row({
    kind: "approval_upgrade_summary",
    record_table: "site",
    record_id: "s1",
    code: null,
    actor: null,
    title: "Approvals",
    what: {
      kind: "approval_upgrade_summary",
      key: "approvalUpgradeSummary",
      params: { count: 50 },
    },
  }) as NotificationView;
  const slow = Promise.withResolvers<void>();
  const store = upgradeList(
    async (_, __, after) => {
      if (after) await slow.promise;
      return {
        count: 50,
        orders: after ? orders.slice(25) : orders.slice(0, 25),
        next: after ? null : "second",
      };
    },
    assert.fail,
    assert.fail,
  );
  store.connect(true);
  const frames: (() => void)[] = [];
  const measurements: (() => boolean)[] = [];
  const placed: string[] = [];
  const { show } = open(
    {
      upgrades: {
        store,
        get list() {
          return store.snapshot();
        },
      },
      place: (node: { host: string }, stillWanted: () => boolean) => {
        placed.push(node.host);
        measurements.push(stillWanted);
      },
      state: {
        saved: { rows: [summary], savedAt: NOW },
        loading: false,
        failed: false,
      },
    },
    {},
    {
      platform: "android",
      extra: { requestAnimationFrame: (run: () => void) => frames.push(run) },
    },
  );
  await store.reopen(summary, "20");
  const first = show();
  assert.deepEqual(placed, []);
  frames.shift()?.();
  assert.deepEqual(placed, [button(first, "WO-20, Pump").path]);
  placed.length = 0;
  const back = store.reopen(summary, "48");
  await Promise.resolve();
  show();
  assert.equal(frames.length, 0);
  slow.resolve();
  await back;
  const second = show();
  assert.equal(measurements[0]?.(), false);
  assert.deepEqual(placed, []);
  frames.shift()?.();
  assert.deepEqual(placed, [button(second, "WO-48, Pump").path]);
  assert.equal(measurements[1]?.(), true);
  store.focusMoved();
  assert.equal(measurements[1]?.(), false);
  placed.length = 0;
  await store.reopen(summary, "49");
  show();
  await store.reopen(summary, "gone");
  const gone = show();
  assert.equal(frames.length, 2);
  for (const run of frames.reverse()) run();
  assert.deepEqual(placed, [button(gone, "50 work orders").path]);
  const interrupted = store.reopen(summary, "48");
  store.focusMoved();
  await interrupted;
  assert.equal(store.snapshot()?.focus, undefined);
});

describe("a program's words in a notification (#1475)", () => {
  it("draws the name after the title, and none after a person's", () => {
    const feed = (over: object, look: Look) =>
      open(
        {
          state: {
            saved: {
              rows: [row({ title: "Outfeed bearing is hot", ...over })],
              savedAt: NOW,
            },
            loading: false,
            failed: false,
          },
        },
        {},
        { ...look, extra: markStands, more: [markFile] },
      ).show();
    for (const look of looks) {
      credited(feed({ title_by: LINE }, look), "Outfeed bearing is hot");
      uncredited(feed({}, look));
    }
  });

  it("names it on an order listed from before the upgrade, drawn and spoken", async () => {
    const summary = row({
      kind: "approval_upgrade_summary",
      record_table: "site",
      record_id: "s1",
      title: "Approvals",
      code: null,
      actor: null,
      what: {
        kind: "approval_upgrade_summary",
        key: "approvalUpgradeSummary",
        params: { count: 2 },
      },
    });
    const order = (title_by?: typeof LINE) => ({
      id: crypto.randomUUID(),
      code: "WO-54",
      title: "Check seal",
      ...(title_by && { title_by }),
    });
    for (const look of looks)
      for (const by of [LINE, undefined]) {
        const store = upgradeList(
          async () => ({ count: 1, orders: [order(by)], next: null }),
          () => {},
          () => {},
        );
        store.connect(true);
        const { show } = open(
          {
            upgrades: {
              store,
              get list() {
                return store.snapshot();
              },
            },
            state: {
              saved: { rows: [summary], savedAt: NOW },
              loading: false,
              failed: false,
            },
          },
          {},
          { ...look, extra: markStands, more: [markFile] },
        );
        await tap(button(show(), "2 work orders"));
        const drawn = show();
        if (by) {
          credited(drawn, "WO-54, Check seal");
          button(drawn, "WO-54, Check seal · by Integration Line Watch");
        } else {
          uncredited(drawn);
          button(drawn, "WO-54, Check seal");
        }
      }
  });
});
