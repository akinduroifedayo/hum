import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  humTheme,
  type NativePlatform,
  phoneType,
  type Scheme,
} from "@hum/tokens";
import { buttonLook, lockedButton } from "../src/primitives.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws the shared pieces from their shipped source.

const schemes = ["light", "dark"] as const;
const platforms = ["ios", "android"] as const;

const shellOf = (platform: NativePlatform, scheme: Scheme) => ({
  platform,
  scheme,
  fontScale: 1,
  motion: { pressScale: 0.97 },
  colors: humTheme[scheme],
});

function draw(
  file: string,
  name: string,
  props: Record<string, unknown>,
  {
    platform = "ios",
    scheme = "light",
    fontScale = 1,
    extra = {},
  }: {
    platform?: NativePlatform;
    scheme?: Scheme;
    fontScale?: number;
    extra?: Record<string, unknown>;
  } = {},
): Drawn {
  const shell = { ...shellOf(platform, scheme), fontScale };
  return mount(
    {
      platform,
      fontScale,
      width: 390,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      useShell: () => ({ ...shell, type: phoneType[platform] }),
      ...extra,
    },
  )
    .show(() => props)
    .at(-1) as Drawn;
}

const styleOf = (part: Drawn["parts"][number] | undefined) =>
  Object.assign({}, ...[part?.props.style].flat(9).filter(Boolean));

describe("the pinned bar", () => {
  it("is the solid sheet colour with a 1px line, and no blur or fade", () => {
    for (const platform of platforms)
      for (const scheme of schemes) {
        const drawn = draw(
          "shell/pinned-bar.tsx",
          "PinnedActionBar",
          {
            children: h("View", { style: { height: 56 } }),
          },
          {
            platform,
            scheme,
            extra: {
              useBottomInset: () => 34,
              BarScope: {},
              useContext: () => ({ keyboard: false }),
            },
          },
        );
        const style = styleOf(drawn.parts.at(-2));
        const { surface, hairline } = humTheme[scheme];
        assert.equal(style.backgroundColor, surface);
        assert.equal(style.borderTopWidth, 1);
        assert.equal(style.borderTopColor, hairline);
      }
  });

  it("stops its text at 200%, so the page stays in view", () => {
    let most: unknown;
    draw(
      "shell/pinned-bar.tsx",
      "PinnedActionBar",
      { children: h("View") },
      {
        fontScale: 3.1,
        extra: {
          useBottomInset: () => 34,
          BarScope: {},
          useContext: () => ({ keyboard: false }),
          TextScaleCap: {
            Provider: (p: { value: number; children: unknown }) => {
              most = p.value;
              return p.children;
            },
          },
        },
      },
    );
    assert.equal(most, 2);
  });
});

describe("a sheet's header", () => {
  it("stops its title at 200%, so the sheet's fields stay in view", () => {
    const title = "Move WO-0008 back to Scheduled?";
    const drawn = draw(
      "sites/ui.tsx",
      "SheetHeader",
      { title, cancel: "Cancel", onClose: () => {} },
      { fontScale: 3.1, extra: { TextButton: () => h("View") } },
    );
    const heading = drawn.parts.find((p) => p.props.children === title);
    assert.equal(heading?.props.maxScale, 2);
  });
});

describe("the action button", () => {
  const button = (
    props: Record<string, unknown>,
    options?: Parameters<typeof draw>[3],
  ) => {
    const drawn = draw(
      "shell/action-button.tsx",
      "ActionButton",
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
        lockedButton(humTheme[scheme]).backgroundColor,
      );
      assert.equal(held.style.opacity, undefined);
      assert.equal(typeof held.press.props.onPress, "function");
    }
  });

  it("shows a pinned action's words whole: wrapped on Android, held up on iPhone", () => {
    const label = "Complete checkpoint";
    const pinned = (platform: NativePlatform) => {
      const drawn = draw(
        "shell/bar-actions.tsx",
        "PinnedAction",
        { label, dimmed: true, onPress: () => {} },
        { platform, fontScale: 2, extra: { buttonLook, lockedButton } },
      );
      return {
        press: drawn.parts.find((p) => p.type === "Press")?.props,
        words: drawn.parts.find((p) => p.props.children === label)?.props,
      };
    };
    const android = pinned("android");
    assert.ok(android.words);
    assert.equal(android.words.lines, undefined);
    assert.equal(android.press?.largeContentTitle, undefined);
    const iphone = pinned("ios");
    assert.deepEqual(iphone.words?.lines, { normal: 1, large: 1 });
    assert.equal(iphone.press?.largeContentTitle, label);
  });

  it("does nothing, with no lock, when it is only disabled", () => {
    const off = button({ disabled: true });
    assert.equal(off.icon, undefined);
    assert.equal(off.press.props.onPress, undefined);
  });
});

describe("the work screens' blocks", () => {
  const kit = "work-orders/blocks.tsx";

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
      const colors = humTheme[scheme];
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
