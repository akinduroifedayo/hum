import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inboxCopy, notificationCopy } from "../src/inbox/copy.ts";
import * as swipeRead from "../src/inbox/swipe-read.ts";
import { landingOf } from "../src/shell/gestures.ts";
import { type Drawn, mount } from "./render-bar.ts";

// After-M2 design review, P5: a sideways drag on an already-read Inbox row
// opened it. The row fills the screen, so the drag ended inside the press it
// began, and the press opened the record. An unread row leaked the same way
// to the right, and from the back edge, where its swipe fails by hand.

const width = 402;
const open = "Pump P-101 tripped";

type Handler = (event: object, gesture: { dx: number; dy: number }) => boolean;
type Config = Record<string, Handler | undefined>;

/** React Native's PanResponder, down to what the row asks of it: the drag
 * since the touch began, measured from zero at each touch. */
const PanResponder = {
  create(config: Config) {
    const gesture = { dx: 0, dy: 0 };
    return {
      panHandlers: {
        onStartShouldSetResponderCapture: () => {
          Object.assign(gesture, { dx: 0, dy: 0 });
          return config.onStartShouldSetPanResponderCapture?.({}, gesture);
        },
        onMoveShouldSetResponderCapture: (to: { dx: number; dy: number }) => {
          Object.assign(gesture, to);
          return config.onMoveShouldSetPanResponderCapture?.({}, gesture);
        },
        onResponderGrant: () =>
          config.onShouldBlockNativeResponder?.({}, gesture) ?? true,
      },
    };
  },
};

function feedRow(platform: "ios" | "android", unread: boolean) {
  const did: string[] = [];
  const passing = { get: (_: unknown, _key: string) => () => {} };
  const shared = (value: unknown) => ({ get: () => value, set: () => {} });
  const row = mount(
    { platform, fontScale: 1, width, sync: {} as never },
    "inbox/NotificationFeed.tsx",
    "FeedRow",
    {
      ...swipeRead,
      landingOf,
      copy: notificationCopy,
      inboxCopy,
      PanResponder,
      Reanimated: { View: "View" },
      GestureDetector: "Fragment",
      GestureStateManager: new Proxy({}, passing),
      usePanGesture: (config: object) => config,
      useSharedValue: shared,
      useAnimatedStyle: () => ({}),
      RecordTag: "View",
      showMenu: () => {
        did.push("menu");
        return true;
      },
      rowText: () => ({
        icon: "bell",
        code: null,
        title: open,
        what: "Bearing hot",
        who: "Sample Person",
        when: "09:12",
      }),
    },
  )
    .show(() => ({
      row: { unread, update_count: 1, items: [] },
      now: new Date(0),
      timeZone: "UTC",
      onOpen: () => did.push("open"),
      onRead: () => did.push("read"),
    }))
    .at(-1) as Drawn;
  /**
   * One finger on the button named `label`, as React Native's responder
   * system runs it: the button holds the touch, but each view around it is
   * asked first about every move, and one that takes it ends the press.
   */
  const touch = (label: string, moves: [dx: number, dy: number][]) => {
    const press = row.parts.find(
      (p) => p.type === "Press" && String(p.props.label).startsWith(label),
    );
    assert.ok(press, `no ${label}`);
    const around = row.parts
      .filter((p) => p !== press && press.path.startsWith(p.path))
      .sort((a, b) => a.path.length - b.path.length)
      .map((p) => p.props as Record<string, ((e: object) => boolean) | null>);
    for (const view of around)
      assert.ok(!view.onStartShouldSetResponderCapture?.({}), "took a tap");
    for (const [dx, dy] of moves) {
      const taker = around.find((v) =>
        v.onMoveShouldSetResponderCapture?.({ dx, dy }),
      );
      if (!taker) continue;
      // False keeps the native list free to scroll under the same finger.
      assert.equal(taker.onResponderGrant?.({}), false);
      return;
    }
    (press.props.onPress as () => void)();
  };
  return { did, touch, parts: row.parts };
}

describe("a sideways drag on an Inbox row opens nothing (after M2, P5)", () => {
  for (const platform of ["ios", "android"] as const)
    describe(platform, () => {
      for (const unread of [false, true]) {
        const kind = unread ? "an unread" : "a read";
        for (const [way, dx] of [
          ["left", -160],
          ["right", 160],
        ] as const)
          it(`${kind} row dragged ${way}`, () => {
            const { did, touch } = feedRow(platform, unread);
            touch(open, [
              [dx / 20, 0],
              [dx / 4, 3],
              [dx, 6],
            ]);
            assert.deepEqual(did, []);
          });

        it(`${kind} row dragged out and back`, () => {
          const { did, touch } = feedRow(platform, unread);
          touch(open, [
            [40, 0],
            [0, 0],
          ]);
          assert.deepEqual(did, []);
        });

        it(`${kind} row still opens on a tap, the one after a drag too`, () => {
          const { did, touch } = feedRow(platform, unread);
          touch(open, []);
          assert.deepEqual(did, ["open"]);
          touch(open, [[-160, 0]]);
          touch(open, [[2, 1]]);
          assert.deepEqual(did, ["open", "open"]);
        });
      }

      it("an unread row's ⋯ doesn't open its menu from a drag", () => {
        const { did, touch } = feedRow(platform, true);
        const menu = notificationCopy.rowMenu(open);
        touch(menu, [[-160, 0]]);
        assert.deepEqual(did, []);
        touch(menu, []);
        assert.deepEqual(did, ["menu"]);
      });
    });

  it("leaves a scroll, a slant and a short slip to the press as before", () => {
    assert.equal(swipeRead.movedSideways(0, 60), false);
    assert.equal(swipeRead.movedSideways(30, 15), false);
    assert.equal(swipeRead.movedSideways(12, 0), false);
    assert.equal(swipeRead.movedSideways(-12, 0), false);
    assert.equal(swipeRead.movedSideways(13, 0), true);
    assert.equal(swipeRead.movedSideways(-30, 14), true);
  });
});
