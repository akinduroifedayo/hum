import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { durationText, humMarkTiles } from "@hum/session";
import {
  contrastRatio,
  contrastThreshold,
  type HumColors,
  humTheme,
  motionFor,
} from "@hum/tokens";
import { buttonLook } from "../src/primitives.ts";
import { header } from "../src/shell/copy.ts";
import { largeTextScale } from "../src/shell/layout.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { HIDDEN } from "../src/work-orders/live-transcript.ts";
import { voiceLabelOf, voiceModeOf } from "../src/work-orders/voice-capture.ts";
import { draw, platforms, schemes, styleOf } from "./draw-part.ts";
import { stylesOf } from "./yoga-style.ts";

/** The page, a card and its own fill, a raised strip, and the tinted rows. */
const grounds = [
  "canvas",
  "surface",
  "surfaceSubtle",
  "surfaceElevated",
  "focusBg",
  "clearBg",
  "amberBg",
  "redlineBg",
] as const satisfies (keyof HumColors)[];

const readsOnEveryGround = (line: string, colors: HumColors) => {
  for (const ground of grounds) {
    const ratio = contrastRatio(line, colors[ground]);
    assert.ok(
      ratio >= contrastThreshold["AA-UI"],
      `${line} on ${ground} is ${ratio.toFixed(2)}:1`,
    );
  }
};

/** Parts that draw their own outline round something a person presses. */
const ownOutline: Record<
  string,
  [
    file: string,
    name: string,
    props: Record<string, unknown>,
    extra?: Record<string, unknown>,
    fontScale?: number,
  ]
> = {
  "a vendor's button": [
    "parts/vendor-controls.tsx",
    "VendorButton",
    { children: "Save", onPress: () => {} },
    { vendorStyles: stylesOf("parts/vendor-controls.tsx", "vendorStyles") },
  ],
  "a chart's step": [
    "shell/ChartStep.tsx",
    "ChartStep",
    { delta: 1, label: "Next", onStep: () => {} },
  ],
  "Activity as a square": [
    "shell/bar-actions.tsx",
    "ActivityLink",
    { label: "Activity", iconOnly: true, onPress: () => {} },
  ],
  "More on Today's card": [
    "work-orders/TodayScreen.tsx",
    "MoreButton",
    { running: false, wide: false, onPress: () => {} },
    { t: (key: string) => key },
  ],
  "the voice note tile": [
    "work-orders/Attachments.tsx",
    "Attachments",
    { record: { onRecording: () => {} } },
    {
      words: workOrderCopy,
      voiceLabelOf,
      voiceModeOf,
      durationText,
      HIDDEN,
      RecordingPresets: {},
      useAudioRecorder: () => ({}),
      useAudioRecorderState: () => ({ durationMillis: 0 }),
      useAudioPlayer: () => ({}),
      useAudioPlayerStatus: () => ({}),
      AccessibilityInfo: {
        isScreenReaderEnabled: () => new Promise(() => {}),
        addEventListener: () => ({ remove: () => {} }),
      },
    },
  ],
  "the site and Scan": [
    "shell/PhoneShell.tsx",
    "HeaderBar",
    {
      session: { person: { initials: "MO" } },
      onOpenSheet: () => {},
      onScan: () => {},
    },
    {
      header,
      humMarkTiles,
      HumMarkTile: () => null,
      currentSite: () => ({ code: "D02", name: "Dallas Plant 02" }),
    },
  ],
  "which work orders a list shows": [
    "work-orders/WorkOrdersScreen.tsx",
    "AssetWorkSection",
    {
      data: { assets: [], schedule: {}, timeZone: "UTC" },
      assetId: "a-1",
      open: [],
      history: [],
      childAssets: 1,
    },
    {
      words: workOrderCopy,
      t: (key: string) => key,
      Section: () => null,
      assetWorkLook: () => ({ kind: "list" }),
      assetWorkScope: () => ({ open: [], history: [] }),
    },
    largeTextScale,
  ],
  "a source's tick box": [
    "audit/AuditTrailScreen.tsx",
    "Check",
    { on: false, label: "Person" },
  ],
};

describe("the line round something a person can press", () => {
  for (const scheme of schemes) {
    const colors = humTheme[scheme];

    for (const variant of ["secondary", "danger"] as const)
      it(`is 3 to 1 on every ground round a ${variant} button in ${scheme}`, () => {
        for (const state of ["default", "active", "focus-visible"] as const) {
          const look = buttonLook(
            colors,
            scheme,
            variant,
            state,
            motionFor(false),
          );
          assert.equal(look.borderWidth, 1);
          readsOnEveryGround(look.borderColor, colors);
        }
      });

    for (const [name, [file, part, props, extra, fontScale]] of Object.entries(
      ownOutline,
    ))
      it(`is 3 to 1 on every ground round ${name} in ${scheme}`, () => {
        for (const platform of platforms) {
          const drawn = draw(file, part, props, {
            platform,
            scheme,
            extra,
            fontScale,
          });
          const outlined = drawn.parts.filter((p) => styleOf(p).borderColor);
          assert.ok(outlined.length > 0);
          for (const part of outlined)
            readsOnEveryGround(styleOf(part).borderColor, colors);
        }
      });
  }
});
