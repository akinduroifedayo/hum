import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Drawn } from "./render-bar.ts";
import {
  fieldLabel,
  lastLineOf,
  type Platform,
  partsOf,
  reportScene,
  type Scene,
  type Scheme,
} from "./report-problem-scene.ts";

// #824 G1: Report a problem in its DetentSheet. On the iPhone 17 at 2.643×
// a person scrolled the body to What's wrong? and tapped it: the keyboard
// came up, the pinned Report a problem moved into flow and the body's
// clearance went, the content moved down under a kept offset, and the field
// and the line being typed sat behind the pinned action. Nothing scrolled it
// back: React Native's iOS ScrollView doesn't reveal a focused input;
// Android's does. With the keyboard settled, What's wrong? (and its label
// where both fit) shows whole between the sheet header and the pinned bar,
// and as typed lines grow it, its last line stays above the bar.

describe("Report a problem shows its actual entry point (#1136)", () => {
  for (const [origin, siteName, expected] of [
    ["qr", "Dallas Plant 02", "Opened from QR scan · Dallas Plant 02"],
    ["qr", null, "Opened from QR scan"],
    ["asset", "Dallas Plant 02", "Dallas Plant 02"],
    ["asset", null, null],
  ] as const) {
    it(`shows the right source for ${origin} with ${siteName ? "a site" : "no site"}`, () => {
      const scene = reportScene({
        platform: "android",
        fontScale: 1,
        props: {
          origin,
          siteName,
          place: null,
          photoLimit: 5,
          paused: false,
          onClose: () => {},
          onSend: async () => null,
        },
      });
      try {
        const visible = scene
          .show()
          .parts.filter((part) => part.type === "HumText")
          .map((part) => part.props.children)
          .filter(
            (words) =>
              typeof words === "string" &&
              (words.includes("Opened from QR scan") || words === siteName),
          );
        assert.deepEqual(visible, expected === null ? [] : [expected]);
      } finally {
        scene.unmount();
      }
    });
  }
});

for (const platform of ["ios", "android"] as const) {
  it(`places an enabled photo action next to Send in the opening sheet on ${platform}`, () => {
    const scene = reportScene({
      platform,
      fontScale: 1,
      props: {
        origin: "asset",
        siteName: "Dallas Plant 02",
        place: null,
        photoLimit: 5,
        paused: false,
        onClose: () => {},
        onSend: async () => null,
      },
    });
    try {
      const drawn = scene.show();
      const photo = drawn.parts.find(
        (p) => p.type === "Press" && p.props.label === "Add photo",
      );
      assert.ok(photo);
      assert.equal(typeof photo.props.onPress, "function");
      const a = scene.at(photo);
      const b = scene.at(partsOf(drawn).button);
      assert.ok(a.height >= 48 && a.width >= 48);
      assert.ok(a.x + a.width <= b.x && Math.abs(a.y - b.y) < 6);
    } finally {
      scene.unmount();
    }
  });
}

const iosScales = [1, 2.143, 2.643];
const cases: { platform: Platform; fontScale: number; scheme: Scheme }[] = [
  ...iosScales.flatMap((fontScale) =>
    (["light", "dark"] as const).map((scheme) => ({
      platform: "ios" as const,
      fontScale,
      scheme,
    })),
  ),
  ...[1, 2].map((fontScale) => ({
    platform: "android" as const,
    fontScale,
    scheme: "light" as const,
  })),
];
const name = (c: (typeof cases)[number]) =>
  `${c.platform} at ${c.fontScale}×, ${c.scheme}`;

/** Five typed lines: enough to grow the field at every size. */
const fiveLines = [
  "Belt slipping on the drive",
  "Squeal at start-up",
  "Guard is warm to the touch",
  "Started after the night shift",
  "Line still running",
].join("\n");

/** Lines typed before the field is dragged partly under the header. */
const typedFor: Record<number, number> = { 2.143: 4, 2.643: 5 };

/** Opens the sheet and takes it to full, as a person does to reach the field. */
function opened(c: (typeof cases)[number]) {
  const s = reportScene(c);
  s.show();
  if (s.detent() === "half") s.grabber();
  assert.equal(s.detent(), "full");
  return s;
}

/** The body a person sees: under the header and the body's top, above the bar. */
function visible(s: Scene, drawn: Drawn) {
  const p = partsOf(drawn);
  const header = s.at(p.header);
  const scroll = s.at(p.scroll);
  const bar = s.at(p.bar);
  const headerBottom = header.y + header.height;
  const upper = Math.max(scroll.y, headerBottom);
  const lower = Math.min(scroll.y + scroll.height, bar.y);
  return {
    headerBottom,
    upper,
    lower,
    bar,
    button: s.at(p.button),
    // Where words are typed: both the reveal and Android's own scroll bring
    // this on screen. The box's line is around it.
    field: s.at(p.input),
    label: s.at(p.label),
  };
}

/** What's wrong? whole in the body, its label too where both fit. */
function assertShown(s: Scene, drawn: Drawn) {
  const v = visible(s, drawn);
  const f = v.field;
  const fieldBottom = f.y + f.height;
  const at = `the field at ${f.y}–${fieldBottom}, the body shows ${v.upper}–${v.lower} (header ends ${v.headerBottom}, bar starts ${v.bar.y})`;
  assert.ok(f.y >= v.upper - 0.5, `field under the header: ${at}`);
  assert.ok(fieldBottom <= v.lower + 0.5, `field under the bar: ${at}`);
  const group = fieldBottom - v.label.y;
  if (group <= v.lower - v.upper + 0.5)
    assert.ok(
      v.label.y >= v.upper - 0.5,
      `label under the header: the label from ${v.label.y}, ${at}`,
    );
  const top = s.keyboardTop();
  assert.ok(top !== null, "the keyboard is up");
  assert.ok(
    v.button.y + v.button.height <= top + 0.5,
    `Report a problem ends at ${v.button.y + v.button.height}, the keyboard starts at ${top}`,
  );
  return v;
}

describe("Report a problem keeps What's wrong? above the pinned action (#824 G1)", () => {
  for (const c of cases)
    it(`shows What's wrong? whole as the keyboard settles, scrolled to the end: ${name(c)}`, () => {
      const s = opened(c);
      let drawn = s.show();
      const p = partsOf(drawn);
      // As on the iPhone: the body scrolled as far as it goes.
      drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
      const before = s.at(partsOf(drawn).field);
      const docked = s.at(partsOf(drawn).bar);
      assert.ok(
        before.y + before.height <= docked.y + 0.5,
        `tappable: the field ends at ${before.y + before.height}, the docked bar starts at ${docked.y}`,
      );
      s.focus(fieldLabel);
      drawn = s.keyboardUp();
      assertShown(s, drawn);
    });

  for (const c of cases)
    it(`keeps the typed line above the bar as What's wrong? grows: ${name(c)}`, () => {
      const s = opened(c);
      let drawn = s.show();
      const p = partsOf(drawn);
      drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
      s.focus(fieldLabel);
      drawn = s.keyboardUp();
      const was = s.at(partsOf(drawn).field).height;
      drawn = s.type(fiveLines);
      const v = visible(s, drawn);
      assert.ok(
        v.field.height > was + 0.5,
        `the field grew: ${was} to ${v.field.height}`,
      );
      // The line being typed: the field's last line, without the padding
      // under it.
      const line = lastLineOf(drawn);
      const end = line.y + line.height;
      assert.ok(
        end <= v.bar.y + 0.5,
        `the last typed line ends at ${end}, the bar starts at ${v.bar.y}`,
      );
      assert.ok(
        line.y >= v.upper - 0.5,
        `the last typed line starts at ${line.y}, the body shows from ${v.upper}`,
      );
    });

  // The design lead's device run of #962's reveal: a field tapped while
  // partly under the header was pushed fully under it. The body here ends
  // too soon after What's wrong? to scroll an empty one up to the header, so
  // a person reaches it as they can: they type a few lines (as many as
  // leave the field and its label room between the header and the bar),
  // drag the field partly under the header, the keyboard goes, iOS keeps the
  // offset, and they tap the field's visible part. The content shrinking pulls the offset in
  // while onScroll lags, and three more layout passes run with any animated
  // scroll still in flight.
  for (const c of cases.filter((c) => c.platform === "ios"))
    it(`keeps What's wrong? and its label out from under the header when tapped partly under it: ${name(c)}`, () => {
      const s = opened(c);
      let drawn = s.show();
      const p = partsOf(drawn);
      drawn = s.scrollTo(s.at(p.content).height - s.at(p.scroll).height);
      s.focus(fieldLabel);
      drawn = s.keyboardUp();
      const lines = typedFor[c.fontScale] ?? 0;
      if (lines)
        drawn = s.type(
          fiveLines
            .split("\n")
            .concat(fiveLines.split("\n"))
            .slice(0, lines)
            .join("\n"),
        );
      const body = s.at(partsOf(drawn).scroll);
      const shown = s.at(partsOf(drawn).field);
      const offset = body.y - s.at(partsOf(drawn).content).y;
      drawn = s.scrollTo(offset + shown.y - body.y + 35);
      s.blur();
      drawn = s.keyboardDown();
      const before = s.at(partsOf(drawn).field);
      const bodyTop = s.at(partsOf(drawn).scroll).y;
      // Where the body scrolls that far: at 1× it ends too soon.
      if (c.fontScale > 1)
        assert.ok(
          before.y < bodyTop - 0.5 && before.y + before.height > bodyTop,
          `the field at ${before.y}–${before.y + before.height}, partly above the body at ${bodyTop}`,
        );
      s.focus(fieldLabel);
      drawn = s.keyboardUp(3);
      assertShown(s, drawn);
    });
});
