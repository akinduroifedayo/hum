import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { refreshNotedOn } from "../src/home/role-today.ts";
import { largeTextScale } from "../src/shell/layout.ts";
import { draw, platforms, schemes, styleOf } from "./draw-part.ts";
import {
  button,
  device,
  isTarget,
  looks,
  readable,
  said,
  tap,
  texts,
  typeName,
} from "./phone-screen.ts";
import { h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// What the full iPhone check of the redesign found (#1363), drawn from the
// shipped source.

describe("the red count on a tab", () => {
  it("reads in light and dark", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const drawn = draw(
          "shell/PhoneShell.tsx",
          "TabBadgeView",
          { badge: { tone: "crimson", count: 6 }, maxScale: 1 },
          { platform, scheme },
        );
        const [count] = texts(drawn);
        const ground = drawn.parts.find((part) => typeName(part) === "View");
        assert.ok(count && ground);
        readable(count.props.color, [styleOf(ground).backgroundColor]);
      }
  });
});

describe("whether Home already says it couldn't refresh", () => {
  const noted = (over: Partial<Parameters<typeof refreshNotedOn>[0]>) =>
    refreshNotedOn({
      page: "today",
      offline: false,
      syncError: false,
      syncedAt: 1,
      ...over,
    });

  it("follows the note each kind of Home draws", () => {
    for (const lost of [{ offline: true }, { syncError: true }]) {
      assert.equal(noted(lost), true);
      assert.equal(noted({ ...lost, syncedAt: null }), true);
      assert.equal(noted({ ...lost, page: "role" }), true);
      assert.equal(noted({ ...lost, page: "role", syncedAt: null }), false);
      assert.equal(noted({ ...lost, page: null }), false);
    }
    assert.equal(noted({}), false);
    assert.equal(noted({ page: "role" }), false);
  });
});

describe("what still stops Complete, at large text", () => {
  const gap = {
    title: "5 fields needed to complete",
    body: "Corrective work needs a problem, a cause and a remedy.",
    action: "Go to Problem",
  };

  it("is its title alone in the bar, read out in full and still pressed", () => {
    for (const look of looks) {
      let opened = 0;
      const drawn = draw(
        "work-orders/BarGap.tsx",
        "BarGap",
        { ...gap, onPress: () => opened++ },
        { ...look, extra: { ...device, Lane: () => null } },
      );
      const large = look.fontScale >= largeTextScale;
      assert.deepEqual(
        texts(drawn).map(said),
        large ? [gap.title] : [gap.title, gap.body, gap.action],
      );
      const row = button(drawn, `${gap.title}. ${gap.body}. ${gap.action}`);
      isTarget(row, look.platform);
      tap(row);
      assert.equal(opened, 1);
    }
  });
});

describe("Home's widgets when their list can't be read", () => {
  const show = (refreshNoted: boolean) =>
    mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 360,
        sync: { kind: "synced" } as never,
      },
      "home/HomeWidgets.tsx",
      "HomeWidgets",
      {
        ...session,
        t,
        useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
        TextButton: ({ label }: { label: string }) => h("Press", { label }),
      },
    )
      .show(() => ({
        home: {
          monitor: {
            subscribe: () => () => {},
            current: () => ({
              lost: null,
              pins: [],
              widgets: {
                pins: { value: null, failure: "no_connection", expired: false },
              },
            }),
          },
          arrange: {
            subscribe: () => () => {},
            state: () => ({ status: "ready", saved: null, editing: null }),
          },
        },
        refreshNoted,
        timeZone: "UTC",
      }))
      .at(-1);

  it("says so only where Home doesn't say so already", () => {
    const drawn = show(false);
    assert.ok(drawn);
    assert.deepEqual(texts(drawn).map(said), [
      t("mobile.home.m5.widgets.listFailed"),
    ]);
    assert.throws(() => show(true), /the screen draws nothing/);
  });
});

describe("a place's path", () => {
  it("wraps whole at large text, and shows two lines at most below it", () => {
    for (const look of looks) {
      const drawn = draw(
        "locations/LocationRow.tsx",
        "PlacePath",
        {
          short: "Dallas Plant 02 › … › Line 3",
          full: "Dallas Plant 02 › Packaging Hall › Line 3",
          text: { fontSize: 15, lineHeight: 20 },
        },
        {
          ...look,
          extra: { locations: { showPath: "Show", hidePath: "Hide" } },
        },
      );
      assert.deepEqual(texts(drawn)[0]?.props.lines, {
        normal: 2,
        large: "wrap",
      });
    }
  });
});

describe("a row's mark at large text", () => {
  it("stands over the start of its words", () => {
    for (const look of looks) {
      if (look.fontScale < largeTextScale) continue;
      const drawn = draw(
        "work-orders/blocks.tsx",
        "ListRow",
        {
          leading: h("Icon", { size: 20, style: { width: 20, height: 20 } }),
          title: "Dallas Plant 02",
          under: "Technician",
          onPress: () => {},
        },
        { ...look, extra: device },
      );
      const mark = drawn.parts.find((part) => typeName(part) === "Icon");
      const [title] = texts(drawn);
      assert.ok(mark && title);
      const [above, words] = [frame(mark.node), frame(title.node)];
      assert.ok(above.y < words.y);
      assert.equal(above.x, words.x);
    }
  });
});
