import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { draw, platforms, schemes, styleOf } from "./draw-part.ts";
import { looks, readable, said, texts, typeName } from "./phone-screen.ts";
import { h, mount } from "./render-bar.ts";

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
