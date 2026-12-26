import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { humTheme } from "@hum/tokens";
import * as notifications from "../src/inbox/notifications.ts";
import * as swipe from "../src/inbox/swipe-read.ts";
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
import { h } from "./render-bar.ts";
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
      copy: phone.notificationCopy,
    },
    more: [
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
    assert.deepEqual(calls, [["refresh"]]);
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
