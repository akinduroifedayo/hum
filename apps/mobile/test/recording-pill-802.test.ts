import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { largeTextScale } from "../src/shell/layout.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { playbackText } from "../src/work-orders/media.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #802: a voice note's row in Photos and recordings, rendered as shipped
// and laid out by Yoga with Attachments' own stylesheet. DESIGN.md
// Recording waveform (#282) › 200% text and AX sizes: the button and time
// stay on the first line, the waveform takes the full width under them,
// and a state pill that no longer fits on the first line moves to its own
// line under the waveform, left-aligned with the track, never truncated.

const SYNCED: SyncState = { kind: "synced" } as SyncState;
// Every state word a recording shows. Queued and Uploading draw the bar
// pill's dot, whose size the harness can't read from LocationRow's
// stylesheet (it imports `pill as barPill`), so they are drawn with the
// clear tone's 14pt icon instead: wider than the dot, so a harder fit.
const PILLS = [
  { label: "Synced", tone: "clear" },
  { label: "Queued", tone: "clear" },
  { label: "Uploading", tone: "clear" },
  { label: "Needs review", tone: "redline" },
  { label: "Missing", tone: "slate" },
] as const;

/** The waveform's track: a full-width strip, as Waveform draws it. */
function Waveform() {
  return h("View", { style: { height: 32, alignSelf: "stretch" } });
}

function draw(width: number, fontScale: number, pill: (typeof PILLS)[number]) {
  const world = { platform: "ios" as const, fontScale, width, sync: SYNCED };
  const drawn = mount(
    world,
    "work-orders/Attachments.tsx",
    "RecordingRow",
    {
      Waveform,
      words: workOrderCopy,
      playbackText,
      durationText: (ms: number) => `0:${String(ms / 1000).padStart(2, "0")}`,
      waveformFailure: () => ({ text: "", retry: "Try again" }),
      TextButton: () => h("View"),
      MissingLines: () => h("View"),
      locations: { reasonHint: "" },
      rowPillIcons: { redline: "alert", clear: "check" },
    },
    ["locations/LocationRow.tsx"],
  ).show(() => ({
    row: {
      id: "a1",
      kind: "audio",
      label: "Voice note",
      mayPlay: true,
      verified: true,
      peaks: [1, 2, 3],
      durationMs: 40_000,
      length: "0:40",
      pill: { ...pill },
    },
    first: true,
    media: { peaks: async () => [] },
    player: {
      playing: false,
      currentTime: 39,
      duration: 40,
      didJustFinish: false,
    },
    loading: false,
    failed: false,
    onPlay: () => {},
    onSeek: () => {},
  }));
  return drawn.at(-1) as Drawn;
}

const named = (d: Drawn, name: string) => {
  const found = d.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
  assert.equal(found.length, 1, `one ${name}`);
  return frame((found[0] as Drawn["parts"][number]).node);
};

// An iPhone SE, an iPhone 17 and a Pro Max, less the card's 16pt margins.
const WIDTHS = [375 - 32, 402 - 32, 440 - 32];
// 200% text, the second accessibility size and the largest (body at
// 53pt over 17pt).
const LARGE = [largeTextScale, 2, 3.1];
// The row's own side padding (spacing.md).
const PAD = 12;

describe("recording row state pill at large text (#802)", () => {
  it("never cuts the pill off at 200% and AX sizes", () => {
    for (const scale of LARGE)
      for (const width of WIDTHS)
        for (const p of PILLS) {
          const d = draw(width, scale, p);
          const pill = named(d, "RowPill");
          assert.ok(
            pill.x >= PAD - 0.5 && pill.x + pill.width <= width - PAD + 0.5,
            `${p.label} at ${scale}x, ${width}pt: pill spans ${pill.x}..${pill.x + pill.width}`,
          );
        }
  });

  it("puts a pill that doesn't fit under the waveform, at the track's left edge", () => {
    let moved = 0;
    for (const scale of LARGE)
      for (const width of WIDTHS)
        for (const p of PILLS) {
          const d = draw(width, scale, p);
          const pill = named(d, "RowPill");
          const track = named(d, "Waveform");
          if (pill.y < track.y) continue;
          moved++;
          assert.ok(
            pill.y >= track.y + track.height - 0.5,
            `${p.label} at ${scale}x, ${width}pt: under the track`,
          );
          assert.ok(
            Math.abs(pill.x - track.x) < 0.5,
            `${p.label} at ${scale}x, ${width}pt: pill at ${pill.x}, track at ${track.x}`,
          );
        }
    assert.ok(moved > 0, "the AX sizes move some pills");
  });

  it("keeps the pill on the first line when it fits", () => {
    for (const width of WIDTHS) {
      // Standard text: nothing changes.
      for (const p of PILLS) {
        const d = draw(width, 1, p);
        const pill = named(d, "RowPill");
        const track = named(d, "Waveform");
        assert.ok(pill.x > track.x + track.width, `${p.label} at 1x beside`);
      }
      // 200%: Synced still fits beside the time.
      const d = draw(width, largeTextScale, PILLS[0]);
      const pill = named(d, "RowPill");
      const track = named(d, "Waveform");
      assert.ok(pill.y + pill.height <= track.y + 0.5, `Synced at 200%, ${width}pt`);
    }
  });
});
