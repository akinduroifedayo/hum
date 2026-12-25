import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import { h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws Settings › Notifications from its shipped source.

const settings: session.MyNotificationSettings = {
  version: 1,
  site_id: "site-1",
  mail: false,
  push_mode: "fetch",
  events: [],
  quiet: null,
  any_hour_urgent: true,
  crews: [],
  now: { quiet: null, until: null, held: 0 },
};

const boxOf = (props: { style?: unknown; children?: unknown }) =>
  h("View", { style: props.style, children: props.children });

function draw(platform: "ios" | "android", fontScale: number) {
  const width = 390;
  const nothing = () => null;
  const page = mount(
    { platform, fontScale, width, sync: { kind: "synced", ago: "just-now" } },
    "inbox/NotificationSettingsScreen.tsx",
    "NotificationSettingsScreen",
    {
      ...session,
      words: session.notificationSettingsCopy,
      spokenText: (said: unknown) => said,
      useShell: () => ({
        platform,
        fontScale,
        scheme: "light",
        colors: humTheme.light,
        type: phoneType[platform],
      }),
      // Answers at once, so the page is drawn with its settings.
      apiCaller: () => () => ({
        // biome-ignore lint/suspicious/noThenProperty: a promise already kept
        then: (done: (answer: unknown) => void) =>
          done({ kind: "ok", value: settings }),
      }),
      useBack: nothing,
      useBottomInset: () => 34,
      refreshMs: 30_000,
      // The page fills the screen.
      StyleSheet: { absoluteFill: { width }, hairlineWidth: 0.5 },
      KeyboardRoom: boxOf,
      ScreenBar: nothing,
      PinnedBarScope: (p: { children: (clearance: null) => unknown }) =>
        p.children(null),
      ScrollView: boxOf,
      Banner: nothing,
      NoConnectionBanner: nothing,
      SkeletonBars: nothing,
      Segments: nothing,
      SearchField: nothing,
      PrimaryButton: nothing,
    },
    ["asset-types/ui.tsx"],
  );
  const frames = page.show(() => ({
    server: "",
    token: "",
    siteId: settings.site_id,
    timeZone: "UTC",
    online: true,
    returnLabel: "Settings",
    onClose: nothing,
    onLost: nothing,
  }));
  page.unmount();
  return { width, drawn: frames.at(-1) };
}

describe("the notification settings page", () => {
  it("keeps its card inside the page's side margins on both phones", () => {
    for (const platform of ["ios", "android"] as const)
      for (const fontScale of [1, 3]) {
        const { width, drawn } = draw(platform, fontScale);
        const card = drawn?.parts.find(
          (p) =>
            p.type === "View" &&
            [p.props.style]
              .flat(9)
              .some((s) => (s as { borderRadius?: number })?.borderRadius),
        );
        assert.ok(card, "the page draws its card");
        const at = frame(card.node);
        assert.equal(at.x, 16, `${platform} at ${fontScale}`);
        assert.equal(at.width, width - 32, `${platform} at ${fontScale}`);
      }
  });
});
