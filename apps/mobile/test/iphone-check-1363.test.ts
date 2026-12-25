import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { refreshNotedOn } from "../src/home/role-today.ts";
import { checklistCopy } from "../src/work-orders/copy.ts";
import { draw, platforms, schemes, styleOf } from "./draw-part.ts";
import { closeOutSheetWith } from "./phone-fields-1360-draw.ts";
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
  const missing = { checklist: { known: false, state: null } };
  const gapAt = (over: object, fontScale: number) => {
    const lines = closeOutSheetWith({ ...missing, ...over }, { fontScale });
    return {
      underHead: lines[lines.indexOf("# Close out") + 3],
      overBar: lines.at(-2),
    };
  };
  const gap = checklistCopy.unavailableTitle;

  it("names a checklist the phone hasn't got under the page's head, not in the bar", () => {
    const large = gapAt({}, 3.1);
    assert.equal(large.underHead, gap);
    assert.notEqual(large.overBar, gap);
    const small = gapAt({}, 1);
    assert.notEqual(small.underHead, gap);
    assert.equal(small.overBar, gap);
  });

  it("isn't there on a finished job", () => {
    assert.notEqual(gapAt({ status: "complete" }, 3.1).underHead, gap);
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
