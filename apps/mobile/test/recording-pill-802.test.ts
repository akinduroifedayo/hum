import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nativeType, phoneType, spacing } from "@hum/tokens";
import { largeTextScale } from "../src/shell/layout.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { playbackText } from "../src/work-orders/media.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// #802: a voice note's row in Photos and recordings, rendered as shipped
// and laid out by Yoga with Attachments' own stylesheet. DESIGN.md
// Recording waveform (#282) › 200% text and AX sizes: the button and time
// stay alone on the first line, and the waveform takes the full width
// under them. Under the waveform, left-aligned with the track, the label
// wraps only between words, and the state pill sits beside it when both
// fit, otherwise on its own line under it. The pill is never truncated.

const SYNCED: SyncState = { kind: "synced" } as SyncState;
// Every state word a recording shows.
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

function draw(
  width: number,
  fontScale: number,
  pill: (typeof PILLS)[number],
  more: Record<string, unknown> = {},
) {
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
      // WO rule 20's lines, as a 40pt block when the row is marked Missing.
      MissingLines: ({ row }: { row: { missing?: string } }) =>
        h("View", { style: { height: row.missing ? 40 : 0 } }),
      locations: { reasonHint: "" },
      toneIcons: {
        amber: "clock",
        focus: "clock",
        clear: "check",
        redline: "alert",
        slate: "image-off",
      },
    },
    ["work-orders/Timeline.tsx", "work-orders/blocks.tsx"],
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
      ...more,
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

/** The words in a text, nested runs included. */
const said = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(said).join("")
    : typeof children === "string"
      ? children
      : children && typeof children === "object" && "props" in children
        ? said((children.props as { children?: unknown }).children)
        : "";

const LABEL = "Voice note";
const CLOCK = playbackText("0:40", {
  currentTime: 39,
  duration: 40,
  didJustFinish: false,
});
const label = (d: Drawn) => {
  const found = d.parts.filter(
    (p) => p.type === "HumText" && p.props.children === LABEL,
  );
  assert.equal(found.length, 1, "one label");
  return frame((found[0] as Drawn["parts"][number]).node);
};

/** A run of glyphs' width on one line in the label's type at `scale`. */
const wide = (
  said: string,
  scale: number,
  type: "body-large" | "meta" | "state" = "body-large",
) =>
  [...said].reduce((sum, g) => sum + advance(g), 0) *
  (type === "state"
    ? phoneType.ios.rowMeta.fontSize
    : nativeType.ios[type].size) *
  scale;

// An iPhone SE, an iPhone 17 and a Pro Max, less the card's 16pt margins.
const WIDTHS = [375 - 32, 402 - 32, 440 - 32];
// 200% text, the second accessibility size and the largest (body at
// 53pt over 17pt).
const LARGE = [largeTextScale, 2, 3.1];
// The row's own side padding (spacing.md).
const PAD = 12;

describe("recording row at large text (#802)", () => {
  const each = (
    check: (d: Drawn, at: string, scale: number, width: number) => void,
  ) => {
    for (const scale of LARGE)
      for (const width of WIDTHS)
        for (const p of PILLS)
          check(
            draw(width, scale, p),
            `${p.label} at ${scale}x, ${width}pt`,
            scale,
            width,
          );
  };

  it("keeps the first line to the button and time", () => {
    each((d, at) => {
      const track = named(d, "Waveform");
      const bottom = track.y + track.height - 0.5;
      assert.ok(
        named(d, "SyncState").y >= bottom,
        `${at}: pill under the track`,
      );
      assert.ok(label(d).y >= bottom, `${at}: label under the track`);
    });
  });

  it("puts the label under the track, at its left edge, broken only between words", () => {
    each((d, at, scale, width) => {
      const track = named(d, "Waveform");
      const words = label(d);
      assert.ok(
        Math.abs(words.x - track.x) < 0.5,
        `${at}: label at ${words.x}, track at ${track.x}`,
      );
      const longest = Math.max(...LABEL.split(" ").map((w) => wide(w, scale)));
      assert.ok(
        words.width >= longest - 0.5,
        `${at}: label ${words.width}pt, a word needs ${longest}`,
      );
      assert.ok(
        words.x + words.width <= width - PAD + 0.5,
        `${at}: label inside the row`,
      );
    });
  });

  it("never cuts the pill off, beside the label when both fit, else under it", () => {
    const seen = { beside: 0, under: 0 };
    each((d, at, scale, width) => {
      const pill = named(d, "SyncState");
      const track = named(d, "Waveform");
      const words = label(d);
      assert.ok(
        pill.x >= PAD - 0.5 && pill.x + pill.width <= width - PAD + 0.5,
        `${at}: pill spans ${pill.x}..${pill.x + pill.width}`,
      );
      const fits =
        wide(LABEL, scale) + spacing.sm + pill.width <= track.width + 0.5;
      seen[fits ? "beside" : "under"]++;
      if (fits) {
        assert.ok(
          pill.x >= words.x + words.width - 0.5,
          `${at}: pill beside the label`,
        );
        assert.ok(
          pill.y < words.y + words.height,
          `${at}: pill on the label's line`,
        );
      } else {
        assert.ok(
          pill.y >= words.y + words.height - 0.5,
          `${at}: pill under the label`,
        );
        assert.ok(
          Math.abs(pill.x - track.x) < 0.5,
          `${at}: pill at the track's edge`,
        );
      }
    });
    assert.ok(
      seen.beside > 0 && seen.under > 0,
      `both happen: ${JSON.stringify(seen)}`,
    );
  });

  // #811 verdict: on an iPhone SE at AX5 the real "Needs review" runs wider
  // than this harness measures it. Past that, the pill keeps to the row and
  // its words wrap inside it, between words, rather than get cut off.
  it("keeps the widest pill inside the row, its words whole", () => {
    for (const scale of [3.5, 4.5])
      for (const p of PILLS) {
        const width = WIDTHS[0] as number;
        const d = draw(width, scale, p);
        const at = `${p.label} at ${scale}x, ${width}pt`;
        const pill = named(d, "SyncState");
        assert.ok(
          pill.x >= PAD - 0.5 && pill.x + pill.width <= width - PAD + 0.5,
          `${at}: pill spans ${pill.x}..${pill.x + pill.width}`,
        );
        const text = d.parts.find(
          (q) => q.type === "HumText" && said(q.props.children) === p.label,
        ) as Drawn["parts"][number];
        const t = frame(text.node);
        assert.ok(
          t.x + t.width <= width - PAD + 0.5,
          `${at}: words end at ${t.x + t.width}`,
        );
        for (const word of p.label.split(" "))
          assert.ok(
            t.width + 0.5 >= wide(word, scale, "state"),
            `${at}: "${word}" whole`,
          );
      }
  });

  // The clock mid-play (`0:39 / 0:40`, mono) is the widest thing on the
  // button's line; it wraps between words rather than run past the card.
  it("keeps the playing clock inside the row", () => {
    // 3.5x stands in for the AX5 SE capture, where the clock's real glyphs
    // ran about 24pt wider than this harness's 0.6em mono advance at 3.1x.
    for (const scale of [...LARGE, 3.5])
      for (const width of WIDTHS) {
        const d = draw(width, scale, PILLS[0]);
        const at = `${scale}x, ${width}pt`;
        const found = d.parts.filter(
          (p) =>
            p.type === "HumText" &&
            [p.props.children].flat().join("") === CLOCK,
        );
        assert.equal(found.length, 1, `${at}: one clock`);
        const clock = frame((found[0] as Drawn["parts"][number]).node);
        assert.ok(
          clock.x + clock.width <= width - PAD + 0.5,
          `${at}: clock ends at ${clock.x + clock.width}, row at ${width - PAD}`,
        );
      }
  });

  // WO rule 20: a recording marked Missing whose local copy still plays
  // keeps who marked it and why, under the label and pill, in the row.
  it("keeps a Missing mark's lines under the label", () => {
    for (const scale of LARGE)
      for (const width of WIDTHS) {
        const d = draw(width, scale, PILLS[4], {
          missing: "Marked Missing by Sam Kim, Technician, today",
          missingReason: "“Recorder lost”",
        });
        const at = `${scale}x, ${width}pt`;
        const lines = named(d, "MissingLines");
        const pill = named(d, "SyncState");
        const words = label(d);
        assert.ok(
          lines.y >=
            Math.max(pill.y + pill.height, words.y + words.height) - 0.5,
          `${at}: lines under the label and pill`,
        );
        assert.ok(
          Math.abs(lines.x - words.x) < 0.5,
          `${at}: lines at the label's edge`,
        );
      }
  });

  // #811 verdict: a recording this person can't play yet (unverified, still
  // uploading from another device) has no waveform. At large text its label
  // and length keep their words whole, and the pill goes under them when
  // they don't fit beside it, never squeezing them to a sliver.
  it("keeps the label whole on a row with no waveform", () => {
    for (const scale of [...LARGE, 3.5])
      for (const width of WIDTHS)
        for (const p of PILLS) {
          const d = draw(width, scale, p, {
            mayPlay: false,
            verified: false,
            peaks: null,
          });
          const at = `no waveform, ${p.label} at ${scale}x, ${width}pt`;
          const words = label(d);
          const longest = Math.max(
            ...LABEL.split(" ").map((w) => wide(w, scale)),
          );
          assert.ok(
            words.width >= longest - 0.5,
            `${at}: label ${words.width}pt, a word needs ${longest}`,
          );
          assert.ok(
            words.x + words.width <= width - PAD + 0.5,
            `${at}: label inside the row`,
          );
          const pill = named(d, "SyncState");
          assert.ok(
            pill.x + pill.width <= width - PAD + 0.5,
            `${at}: pill spans ${pill.x}..${pill.x + pill.width}`,
          );
          const length = d.parts.find(
            (q) =>
              q.type === "HumText" &&
              [q.props.children].flat().join("") === CLOCK,
          ) as Drawn["parts"][number];
          // Mono: every glyph 0.6em.
          const word = Math.max(...CLOCK.split(" ").map((w) => w.length));
          assert.ok(
            frame(length.node).width >=
              word * 0.6 * nativeType.ios.meta.size * scale - 0.5,
            `${at}: length ${frame(length.node).width}pt, broken only between words`,
          );
        }
  });

  it("leaves a row with no waveform as it was at standard text", () => {
    for (const width of WIDTHS)
      for (const p of PILLS) {
        const d = draw(width, 1, p, {
          mayPlay: false,
          verified: false,
          peaks: null,
        });
        const words = label(d);
        const pill = named(d, "SyncState");
        assert.ok(
          pill.x >= words.x + words.width - 0.5,
          `${p.label} at 1x: pill beside the label`,
        );
      }
  });

  it("leaves standard text as it was", () => {
    for (const width of WIDTHS)
      for (const p of PILLS) {
        const d = draw(width, 1, p);
        const pill = named(d, "SyncState");
        const track = named(d, "Waveform");
        assert.ok(
          pill.x > track.x + track.width,
          `${p.label} at 1x: pill beside`,
        );
        assert.ok(
          label(d).y + label(d).height <= track.y + 0.5,
          `${p.label} at 1x: label over the track`,
        );
      }
  });
});
