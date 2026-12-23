import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  humTheme,
  type NativePlatform,
  nextPhoneColors,
  nextPhoneType,
  type Scheme,
  themeForScheme,
} from "@hum/tokens";
import { buttonLook, lockedButton } from "../src/primitives.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws the new look's shared pieces from their shipped source.

const schemes = ["light", "dark"] as const;
const platforms = ["ios", "android"] as const;

const nextShell = (platform: NativePlatform, scheme: Scheme) => ({
  look: "next",
  platform,
  scheme,
  fontScale: 1,
  motion: { pressScale: 0.97 },
  colors: nextPhoneColors(scheme),
});

function draw(
  file: string,
  name: string,
  props: Record<string, unknown>,
  {
    platform = "ios",
    scheme = "light",
    extra = {},
  }: {
    platform?: NativePlatform;
    scheme?: Scheme;
    extra?: Record<string, unknown>;
  } = {},
): Drawn {
  const shell = nextShell(platform, scheme);
  return mount(
    {
      platform,
      fontScale: 1,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      useShell: () => shell,
      useNextShell: () => ({ ...shell, type: nextPhoneType[platform] }),
      ...extra,
    },
  )
    .show(() => props)
    .at(-1) as Drawn;
}

const styleOf = (part: Drawn["parts"][number] | undefined) =>
  Object.assign({}, ...[part?.props.style].flat(9).filter(Boolean));

describe("the look providers", () => {
  function provided(
    name: "NextLook" | "TodayLook",
    around: "today" | "next",
    { built, on }: { built: boolean; on?: boolean },
  ) {
    const values: { look: string; colors: unknown }[] = [];
    const drawn = draw(
      "shell/ui.tsx",
      name,
      { on, children: h("View", { testID: "inside" }) },
      {
        extra: {
          nextLookOn: built,
          useShell: () =>
            around === "next"
              ? nextShell("ios", "light")
              : {
                  ...nextShell("ios", "light"),
                  look: "today",
                  colors: humTheme.light,
                },
          ShellContext: {
            Provider: (props: {
              value: { look: string; colors: unknown };
              children: unknown;
            }) => {
              values.push(props.value);
              return h("View", { children: props.children });
            },
          },
        },
      },
    );
    assert.ok(drawn.parts.some((p) => p.props.testID === "inside"));
    return values.at(-1);
  }

  it("changes nothing in a build that leaves the look off", () => {
    assert.equal(provided("NextLook", "today", { built: false }), undefined);
    assert.equal(provided("TodayLook", "today", { built: false }), undefined);
  });

  it("gives the new look, today's while it is not on, and today's again inside", () => {
    const next = provided("NextLook", "today", { built: true });
    assert.equal(next?.look, "next");
    assert.deepEqual(next?.colors, nextPhoneColors("light"));
    // Home shares the Work tab's provider, with `on` false.
    const home = provided("NextLook", "today", { built: true, on: false });
    assert.equal(home?.look, "today");
    assert.deepEqual(home?.colors, humTheme.light);
    const inside = provided("TodayLook", "next", { built: true });
    assert.equal(inside?.look, "today");
    assert.deepEqual(inside?.colors, themeForScheme("light"));
  });
});

describe("the new look's pinned bar", () => {
  it("is the solid sheet colour with a 1px line, and no blur or fade", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const drawn = draw(
          "shell/pinned-bar.tsx",
          "PinnedActionBar",
          {
            background: "#123456",
            children: h("View", { style: { height: 56 } }),
          },
          {
            platform,
            scheme,
            extra: {
              useBottomInset: () => 34,
              BarScope: {},
              useContext: () => ({ keyboard: false }),
              AccessibilityInfo: {
                isReduceTransparencyEnabled: () => new Promise(() => {}),
                addEventListener: () => ({ remove() {} }),
              },
              BlurView: () => assert.fail("no blur"),
              Svg: () => assert.fail("no fade"),
            },
          },
        );
        const style = styleOf(drawn.parts.at(-2));
        const { surface, hairline } = nextPhoneColors(scheme);
        assert.equal(style.backgroundColor, surface);
        assert.equal(style.borderTopWidth, 1);
        assert.equal(style.borderTopColor, hairline);
      }
  });
});

describe("the new look's button", () => {
  const button = (
    props: Record<string, unknown>,
    options?: Parameters<typeof draw>[3],
  ) => {
    const drawn = draw(
      "shell/next-button.tsx",
      "NextButton",
      { label: "Start work", onPress: () => {}, ...props },
      {
        ...options,
        extra: {
          buttonLook,
          lockedButton,
          ActivityIndicator: () => h("View"),
        },
      },
    );
    const press = drawn.parts.find((p) => p.type === "Press");
    assert.ok(press);
    return {
      press,
      style: styleOf(press),
      height: frame(press.node).height,
      icon: drawn.parts.find((p) => p.type === "Icon")?.props.name,
    };
  };

  it("is 56 high in the bar and 48 in a list", () => {
    assert.equal(button({}).height, 56);
    assert.equal(button({ size: "list" }).height, 48);
  });

  it("greys and locks a held action, which still opens why", () => {
    for (const scheme of schemes) {
      const held = button({ locked: true, icon: "play" }, { scheme });
      assert.equal(held.icon, "lock");
      assert.equal(
        held.style.backgroundColor,
        lockedButton(nextPhoneColors(scheme)).backgroundColor,
      );
      assert.equal(held.style.opacity, undefined);
      assert.equal(typeof held.press.props.onPress, "function");
    }
  });

  it("does nothing, with no lock, when it is only disabled", () => {
    const off = button({ disabled: true });
    assert.equal(off.icon, undefined);
    assert.equal(off.press.props.onPress, undefined);
  });
});

describe("the new look's kit", () => {
  const kit = "work-orders/next/kit.tsx";

  it("writes a status as an icon and a word, with no fill", () => {
    const drawn = draw(kit, "StatusLine", {
      icon: "pause",
      label: "On hold",
      color: "#8a4b00",
      note: "since 9:40",
    });
    const icon = drawn.parts.find((p) => p.type === "Icon");
    assert.equal(icon?.props.size, 17);
    assert.equal(icon?.props.color, "#8a4b00");
    for (const part of drawn.parts)
      assert.equal(styleOf(part).backgroundColor, undefined);
  });

  it("rounds a card at 18 with a 1px line, and lines between its rows", () => {
    const drawn = draw(
      kit,
      "Panel",
      {
        children: [
          h("View", { style: { height: 40 } }),
          h("View", { style: { height: 40 } }),
        ],
      },
      {
        extra: {
          Children: { toArray: (rows: unknown[]) => rows },
          isValidElement: () => true,
          Fragment: "Fragment",
        },
      },
    );
    const card = styleOf(
      drawn.parts.filter((p) => styleOf(p).borderRadius).at(-1),
    );
    assert.equal(card.borderRadius, 18);
    assert.equal(card.borderWidth, 1);
    assert.equal(card.boxShadow, undefined);
    assert.equal(
      drawn.parts.filter((p) => p.type === "View" && styleOf(p).height === 1)
        .length,
      1,
    );
  });

  it("gives a row that can be pressed the platform's touch target", () => {
    const row = (platform: NativePlatform, onPress?: () => void) => {
      const drawn = draw(
        kit,
        "PanelRow",
        { label: "Machine", onPress, children: null },
        { platform },
      );
      const part = drawn.parts.find((p) =>
        onPress ? p.type === "Press" : p.type === "View",
      );
      assert.ok(part);
      return frame(part.node).height;
    };
    assert.equal(
      row("ios", () => {}),
      44,
    );
    assert.equal(
      row("android", () => {}),
      48,
    );
    assert.equal(row("ios"), 40);
  });

  it("outlines the navy running card only in dark", () => {
    for (const scheme of schemes) {
      const colors = nextPhoneColors(scheme);
      const drawn = draw(kit, "RailCard", { children: null }, { scheme });
      const style = styleOf(drawn.parts.find((p) => p.type === "View"));
      assert.equal(style.backgroundColor, colors.railBg);
      assert.equal(
        style.borderColor,
        scheme === "dark" ? colors.railOutline : colors.railBg,
      );
    }
  });
});
