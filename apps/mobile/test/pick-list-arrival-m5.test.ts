import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import * as panel from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  kitFixture,
  kitScope,
} from "../../../packages/session/test/part-kit-fixture.ts";
import { reservationFixture } from "../../../packages/session/test/reservation-fixture.ts";
import type { usePickListArrival } from "../src/work-orders/pick-list-arrival.ts";
import type { WorkOrderOpen } from "../src/work-orders/WorkOrdersScreen";
import { h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const phone = (platform: World["platform"]): World => ({
  platform,
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
});

function job(platform: World["platform"], asked = true) {
  const host = reservationFixture();
  host.source.viewerId = kitScope.viewerId;
  const content: { current: unknown } = { current: null };
  const scrolls: number[] = [];
  const focused: unknown[] = [];
  const arrivals: ReturnType<typeof usePickListArrival>[] = [];
  const now = { above: 600, onPage: true };
  const scroll = {
    current: {
      getInnerViewRef: () => content.current,
      scrollTo: ({ y }: { y: number }) => scrolls.push(y),
    },
  };
  const page = mount(
    phone(platform),
    "../test/pick-list-probe.tsx",
    "PickListProbe",
    {
      ...panel,
      t,
      TextButton: "Press",
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: unknown) => focused.push(node),
      },
    },
    [
      "work-orders/PartsRequired.tsx",
      "work-orders/PartKit.tsx",
      "work-orders/pick-list-arrival.ts",
    ],
  );
  const show = (change: Partial<typeof now> = {}) => {
    Object.assign(now, change);
    const frames = page.show(() => ({
      ...now,
      host,
      asked,
      content,
      scroll,
      seen: (arrival: ReturnType<typeof usePickListArrival>) =>
        arrivals.push(arrival),
    }));
    const heading = frames
      .at(-1)
      ?.parts.find(
        ({ type, props }) =>
          type === "HumText" && props.children === panel.kitWords.title,
      );
    const top = heading ? frame(heading.node).y : null;
    for (const { root } of frames) root.freeRecursive();
    return top;
  };
  return {
    show,
    scrolls,
    focused,
    load: () => {
      host.source.kit = {
        api: panel.partKitClient(async () => ({ error: "unreachable" })),
        result: { kit: kitFixture() },
      };
    },
    fail: () => {
      host.source.kit = {
        api: panel.partKitClient(async () => ({ error: "unreachable" })),
        result: { error: "failed" },
      };
    },
    touch: () => arrivals.at(-1)?.stop(),
    unmount: page.unmount,
  };
}

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: a job opened from a kit on Home`, () => {
    it("waits for its Pick list, then shows it with one focus", () => {
      const { show, load, scrolls, focused, unmount } = job(platform);
      assert.equal(show(), null);
      assert.deepEqual(scrolls, []);
      load();
      const top = show();
      assert.ok(top !== null && top > 600);
      assert.equal(scrolls.at(-1), top - spacing.lg);
      assert.equal(focused.length, 1);
      unmount();
    });

    it("keeps the list in place while sections above it load, then leaves the page alone", (test) => {
      test.mock.timers.enable({ apis: ["Date"] });
      const { show, load, scrolls, focused, unmount } = job(platform);
      load();
      const first = show();
      test.mock.timers.tick(500);
      const moved = show({ above: 900 });
      assert.ok(first !== null && moved !== null);
      assert.ok(Math.abs(moved - first - 300) < 0.01);
      assert.equal(scrolls.at(-1), moved - spacing.lg);
      assert.equal(focused.length, 1);
      const settled = scrolls.length;
      test.mock.timers.tick(2000);
      show({ above: 1200 });
      assert.equal(scrolls.length, settled);
      unmount();
    });

    it("never moves a page the person touched, before or after the list loads", () => {
      const early = job(platform);
      early.show();
      early.touch();
      early.load();
      early.show();
      assert.deepEqual(early.scrolls, []);
      assert.deepEqual(early.focused, []);
      early.unmount();

      const late = job(platform);
      late.load();
      late.show();
      const settled = late.scrolls.length;
      late.touch();
      late.show({ above: 900 });
      assert.equal(late.scrolls.length, settled);
      late.unmount();
    });

    it("doesn't scroll on coming back from a sheet or Activity", () => {
      const { show, load, scrolls, unmount } = job(platform);
      show();
      show({ onPage: false });
      load();
      show({ onPage: true });
      assert.deepEqual(scrolls, []);
      unmount();
    });

    it("stays put when the list can't be read", () => {
      const { show, fail, scrolls, focused, unmount } = job(platform);
      fail();
      show();
      assert.deepEqual(scrolls, []);
      assert.deepEqual(focused, []);
      unmount();
    });

    it("leaves a job opened any other way at its top", () => {
      const { show, load, scrolls, focused, unmount } = job(platform, false);
      load();
      assert.ok(show() !== null);
      show({ above: 900 });
      assert.deepEqual(scrolls, []);
      assert.deepEqual(focused, []);
      unmount();
    });
  });

describe("the job page's way in", () => {
  const WorkOrderPage = () => h("View");
  const pageProps = (open: WorkOrderOpen) =>
    mount(
      phone("ios"),
      "work-orders/WorkOrdersScreen.tsx",
      "WorkOrderScreens",
      { WorkOrderPage, useCloseOutRead: () => null },
    )
      .show(() => ({ data: { orders: [{ id: "wo-1" }] }, open }))
      .at(-1)
      ?.parts.find(({ type }) => type === WorkOrderPage)?.props;

  it("asks for the Pick list only when the kit did, with Home as its return either way", () => {
    const plain = { kind: "page", id: "wo-1", fromToday: true } as const;
    const kit = pageProps({ ...plain, toPickList: true });
    assert.equal(kit?.toPickList, true);
    assert.equal(kit?.fromToday, true);
    const normal = pageProps(plain);
    assert.equal(normal?.toPickList, false);
    assert.equal(normal?.fromToday, true);
  });
});
