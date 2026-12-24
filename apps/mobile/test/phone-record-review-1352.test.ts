import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { humTheme } from "@hum/tokens";
import { type Look, platforms, schemes, stage, styleOf } from "./draw-part.ts";
import { NOW, phone, ZONE } from "./inbox-1352.ts";
import {
  all,
  button,
  inside,
  isTarget,
  looks,
  paint,
  pressable,
  readable,
  said,
  screen,
  tap,
  texts,
} from "./inbox-screen.ts";

// What an open clash or a late entry says on the record itself (#1352),
// drawn from its shipped source: words with a sign, on the page's own ground.

mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });

const card = {
  id: "l1",
  why: "closed",
  rows: [
    { field: "Title", now: "Replace the belt and pulley" },
    { field: "Note", now: null },
  ],
  name: "Marta Reyes",
  made: { at: "2026-12-02T17:30:00.000Z", clockAhead: true },
  received: "2026-12-02T18:20:00.000Z",
};

const all3 = {
  table: "work_order",
  review: { fields: ["title"], itemId: "c1" },
  late: {
    open: 2,
    held: 1,
    itemId: "l1",
    rejected: "Wrong pump",
    cards: [card],
  },
  timeZone: ZONE,
};

const banner = (props: object, look: Look = {}) =>
  stage("inbox/ReviewBanner.tsx", "ReviewBanner", {
    ...look,
    extra: phone,
    more: ["auth/ui.tsx"],
  })(props as Record<string, unknown>);

const clash = (over: object = {}) => ({
  conflictId: "c1",
  field: "name",
  inboxItemId: "c1",
  createdAt: "2026-12-02T19:40:00.000Z",
  ...over,
});
const fieldReview = (name: string, props: object, look: Look = {}) =>
  stage("inbox/FieldReview.tsx", name, {
    ...look,
    extra: {
      ...phone,
      copy: phone.clashCopy,
      spokenText: (text: unknown) => text,
      Animated: {
        View: () => null,
        Value: function Value() {
          return { setValue: () => {}, stopAnimation: () => {} };
        },
        timing: () => ({ start: () => {} }),
      },
    },
  })(props as Record<string, unknown>);

const lines = [
  "Title needs review",
  "[Settle in Conflict Inbox]",
  "A late entry is waiting in the review queue",
  "Awaiting approval",
  "After it was Closed",
  "Title: Replace the belt and pulley",
  "Note: None",
  "Marta Reyes made this at 11:30 · device clock was ahead and it reached Hum at 12:20.",
  "[Open in review queue]",
  "Needs review",
  "Your late entry was rejected: Wrong pump",
];

describe("a clash and a late entry on their record", () => {
  it("says the clash, what waits and what was refused, in that order", () => {
    for (const platform of platforms) {
      const opened: string[] = [];
      const drawn = banner(
        { ...all3, onSettle: (id: string) => opened.push(id) },
        { platform },
      );
      assert.deepEqual(screen(drawn), lines);
      tap(button(drawn, "Settle in Conflict Inbox"));
      tap(button(drawn, "Open in review queue"));
      assert.deepEqual(opened, ["c1", "l1"]);
    }
  });

  it("offers no way to settle to a person who can't", () => {
    assert.ok(!screen(banner(all3)).some((line) => line.startsWith("[")));
  });

  it("puts every notice on the page's own ground, its tone in the sign and the words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = banner({ ...all3, onSettle: () => {} }, look);
      for (const part of drawn.parts) {
        const ground = styleOf(part).backgroundColor;
        assert.ok(
          ground === undefined ||
            ground === colors.surface ||
            ground === colors.hairline,
          `${ground}`,
        );
      }
      assert.deepEqual(
        all(drawn, "Icon").map((p) => [p.props.name, p.props.color]),
        [
          ["alert", colors.redlineText],
          ["timer", colors.amberText],
          ["timer", colors.amberText],
          ["alert", colors.redlineText],
        ],
      );
      for (const part of texts(drawn))
        readable(part.props.color, [colors.surface]);
      for (const part of pressable(drawn)) isTarget(part, look.platform);
      inside(drawn);
    }
  });
});

describe("a field with two values", () => {
  it("is marked by a sign and words beside it, and opens its clash", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const colors = humTheme[scheme];
        const opened: string[] = [];
        const drawn = fieldReview(
          "FieldMark",
          {
            table: "asset",
            review: clash(),
            onOpen: (id: string) => opened.push(id),
          },
          { platform, scheme },
        );
        const [mark] = pressable(drawn);
        assert.ok(mark);
        isTarget(mark, platform);
        tap(mark);
        assert.deepEqual(opened, ["c1"]);
        const [icon] = all(drawn, "Icon");
        assert.deepEqual(
          [icon?.props.name, icon?.props.color],
          ["alert", colors.redlineText],
        );
        assert.equal(said(texts(drawn)[0] as never), "Needs review · 2 values");
        readable(colors.redlineText, [colors.surface, colors.canvas]);
      }
  });

  it("lists each open clash in one card, with its way to the Inbox", () => {
    for (const look of looks) {
      const settled: string[] = [];
      const props = {
        table: "asset",
        reviews: [clash(), clash({ conflictId: "c2", inboxItemId: null })],
        timeZone: ZONE,
        target: null,
        onLand: () => {},
        onSettle: (id: string) => settled.push(id),
      };
      const drawn = fieldReview("OpenClashes", props, look);
      const one = ["Two values clashed", "Name · 13:40"];
      assert.deepEqual(screen(drawn), [
        ...one,
        "[Review in Conflict Inbox]",
        ...one,
      ]);
      assert.equal(
        paint(drawn, "Review in Conflict Inbox", look.scheme),
        "outlined",
      );
      isTarget(button(drawn, "Review in Conflict Inbox"), look.platform);
      tap(button(drawn, "Review in Conflict Inbox"));
      assert.deepEqual(settled, ["c1"]);
      assert.ok(
        drawn.parts.some(
          (p) =>
            p.props.accessibilityLabel === "Two values clashed, Name, 13:40",
        ),
      );
      inside(drawn);
    }
  });
});
