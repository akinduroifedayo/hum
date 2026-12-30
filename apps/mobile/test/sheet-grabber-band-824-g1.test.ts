import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { largeTextScale, touchTarget } from "../src/shell/layout.ts";
import * as closeOutDraftModel from "../src/work-orders/close-out-draft-model.ts";
import * as closeOutModel from "../src/work-orders/close-out-model.ts";
import { checklistCopy, closeOutCopy } from "../src/work-orders/copy.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { h } from "./render-bar.ts";
import { type Platform, reportScene } from "./report-problem-scene.ts";
import type { Frame } from "./yoga-style.ts";

// #824 G1, the design lead's ruling on #977 (7655449227): the grabber's real
// touch area is 60 × 33, the button and the strip under it. Rule: that band
// may not cut another control's target below 44pt / 48dp in either
// direction, in any of the three G1 sheets. Comments' Cancel sat 8pt under
// the band (its frame from y 25, the band to y 33), so Comments' sheet gets
// a 24pt top. Report a problem and Close-out keep their layout.

type Drawn = ReturnType<ReturnType<typeof reportScene>["show"]>;
type Part = Drawn["parts"][number];

const bottom = (f: Frame) => f.y + f.height;
const right = (f: Frame) => f.x + f.width;

/**
 * Whether what's left of `target` outside `band` still holds a `min` square
 * target: the part below, above, left or right of the band, whole across the
 * other direction.
 */
export function bandLeaves(target: Frame, band: Frame, min: number): boolean {
  const overlaps =
    target.x < right(band) &&
    band.x < right(target) &&
    target.y < bottom(band) &&
    band.y < bottom(target);
  if (!overlaps) return true;
  return [
    { width: target.width, height: bottom(target) - bottom(band) },
    { width: target.width, height: band.y - target.y },
    { width: band.x - target.x, height: target.height },
    { width: right(target) - right(band), height: target.height },
  ].some((left) => left.width >= min && left.height >= min);
}

describe("what's left of a target under the band", () => {
  const band = { x: 171, y: 0, width: 60, height: 33 };
  it("is the whole target when the band misses it", () => {
    assert.equal(
      bandLeaves({ x: 0, y: 0, width: 44, height: 44 }, band, 44),
      true,
    );
    assert.equal(
      bandLeaves({ x: 171, y: 33, width: 60, height: 44 }, band, 44),
      true,
    );
  });
  it("is the part below, when the band takes its top", () => {
    // Comments' Cancel before: frame from y 25, 44 tall, under the band.
    assert.equal(
      bandLeaves({ x: 170, y: 25, width: 62, height: 44 }, band, 44),
      false,
    );
    assert.equal(
      bandLeaves({ x: 170, y: 25, width: 62, height: 52 }, band, 44),
      true,
    );
  });
  it("is the part beside, when the band takes a side", () => {
    assert.equal(
      bandLeaves({ x: 100, y: 10, width: 120, height: 44 }, band, 44),
      true,
    );
    assert.equal(
      bandLeaves({ x: 140, y: 10, width: 80, height: 44 }, band, 44),
      false,
    );
  });
});

/** The grabber's own touch area in the sheet: the button with its slop, and the strip. */
function bandOf(s: ReturnType<typeof reportScene>, drawn: Drawn): Frame {
  const button = drawn.parts.find(
    (p) => p.type === "Pressable" && p.props.hitSlop !== undefined,
  );
  assert.ok(button, "the grabber button");
  const slop = button.props.hitSlop as number;
  const box = s.at(button);
  const strip = drawn.parts.find((p) => p.props.testID === "grabber-strip");
  assert.ok(strip, "the strip under the grabber");
  const under = s.at(strip);
  const band = {
    x: box.x - slop,
    y: box.y,
    width: box.width + 2 * slop,
    height: bottom(under) - box.y,
  };
  assert.deepEqual(
    { width: band.width, height: band.height },
    { width: 60, height: 33 },
    "the grabber's area, 60 × 33",
  );
  return band;
}

/**
 * Every control a finger can press, with its hit slop: the shell's Press,
 * which every button and text button draws. The grabber is a Pressable of
 * its own and the band itself.
 */
function targetsOf(s: ReturnType<typeof reportScene>, drawn: Drawn) {
  return drawn.parts
    .filter(
      (p: Part) =>
        (typeof p.type === "function" ? p.type.name : p.type) === "Press" &&
        typeof p.props.onPress === "function",
    )
    .map((p) => {
      const f = s.at(p);
      const slop = typeof p.props.hitSlop === "number" ? p.props.hitSlop : 0;
      return {
        label: String(p.props.label),
        frame: {
          x: f.x - slop,
          y: f.y - slop,
          width: f.width + 2 * slop,
          height: f.height + 2 * slop,
        },
      };
    });
}

const ref = {
  table: "work_orders",
  id: "00000000-0000-4000-8000-000000000824",
};
const comments = (platform: Platform, fontScale: number) =>
  reportScene({
    platform,
    fontScale,
    file: "comments/Thread.tsx",
    name: "ComposerSheet",
    props: {
      thread: { ref, people: [], mayWrite: true, mayMessage: false },
      active: { comment: null },
      close: () => {},
      label: "Comments",
    },
    more: {
      commentDrafts: sheetDrafts(),
      commentMentionQuery: session.commentMentionQuery,
      commentProblem: session.commentProblem,
      moveCommentMentions: session.moveCommentMentions,
      trimCommentDraft: session.trimCommentDraft,
    },
  });

// Close-out on an in-progress Corrective WO-1039, nothing typed yet. Its
// file's own module helpers are stood in as written there; the capture row,
// the slide to complete and the AI mark are boxes, none near the grabber.
const ORDER = "00000000-0000-4000-8000-000000001039";
const MARCO = "00000000-0000-4000-8000-000000000002";
const closeOut = (platform: Platform, fontScale: number) =>
  reportScene({
    platform,
    fontScale,
    file: "work-orders/CloseOutSheet.tsx",
    name: "CloseOutSheet",
    props: {
      closeOut: {
        listsKnown: true,
        aiEnabled: false,
        setting: session.defaultCloseOutSetting,
        components: () => ({
          workType: "corrective",
          assetId: null,
          assets: [],
          entries: [],
        }),
        voice: "off",
        draft: () => null,
        shown: () => null,
        offlineRecording: () => false,
        recordingOf: () => null,
        ledger: () => [],
        draftRefusalOf: () => null,
      },
      order: {
        id: ORDER,
        site_id: "00000000-0000-4000-8000-000000000001",
        code: "WO-1039",
        work_type: "corrective",
        priority: "high",
        status: "in_progress",
      },
      rule: session.DEFAULT_CLOSE_OUT_RULES.corrective,
      view: session.closeOutView({
        status: "in_progress",
        workType: "corrective",
        plan: { lead_id: MARCO, assignee_ids: [MARCO], crew_id: null },
        crews: [],
        viewer: { id: MARCO, roles: ["Technician"] },
        people: [{ id: MARCO, name: "Marco Vélez" }],
        timePersonIds: [],
        setting: session.defaultCloseOutSetting,
        closeOut: null,
        workedMs: 0,
      }),
      shown: null,
      read: {
        reviewed: () => null,
        stands: () => true,
        opened: () => {},
        write: (run: () => unknown) => run(),
        edits: () => ({}),
        edit: () => {},
      },
      sheet: session.timeSheet([], [], "2026-12-12T15:00:00Z"),
      personId: MARCO,
      source: "typed",
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      online: true,
      asset: { name: "AC-02 Air compressor", downtime: null },
      mayDecideDraft: false,
      mayKeepFollowUp: false,
      onCompleted: () => {},
      onClose: () => {},
    },
    more: {
      ...session,
      ...closeOutModel,
      ...closeOutDraftModel,
      words: closeOutCopy,
      checklistCopy,
      largeTextScale,
      codeOf,
      typeLabel: (workType: string) =>
        session.isWorkType(workType)
          ? session.workTypeLabels[workType]
          : workType,
      isValueField: (field: unknown) =>
        (session.closeOutValueFields as readonly unknown[]).includes(field),
      // shell/ui.tsx's RecordTag chip; the scene reads only `styles`.
      recordTag: {
        chip: {
          alignSelf: "flex-start",
          flexDirection: "row",
          minHeight: 22,
          paddingHorizontal: 6,
        },
        dot: { width: 5, height: 5 },
      },
      CompleteBar: function CompleteBar() {
        return h("View", { style: { height: 56 } });
      },
      Attachments: function Attachments() {
        return h("View", { style: { height: 120 } });
      },
      AiMark: function AiMark() {
        return h("View", { style: { width: 16, height: 16 } });
      },
    },
  });

const sheets = {
  "Report a problem": (platform: Platform, fontScale: number) =>
    reportScene({ platform, fontScale }),
  Comments: comments,
  "Close-out": closeOut,
};

describe("the grabber's band leaves every control its target (#824 G1, design ruling 7655449227)", () => {
  for (const [sheet, open] of Object.entries(sheets))
    for (const platform of ["ios", "android"] as const)
      for (const fontScale of [1, 2.643, 3.571])
        it(`${sheet}: ${platform === "ios" ? "iPhone 17" : "Pixel 7"} at ${fontScale}×, at half and at full`, () => {
          const s = open(platform, fontScale);
          const min = touchTarget[platform].size;
          for (const drawn of [s.show(), s.grabber()]) {
            const band = bandOf(s, drawn);
            const targets = targetsOf(s, drawn);
            assert.ok(targets.length > 0, "the sheet's controls");
            for (const { label, frame } of targets)
              assert.ok(
                bandLeaves(frame, band, min),
                `${label} at ${JSON.stringify(frame)} keeps ${min} beside the band ${JSON.stringify(band)}`,
              );
          }
        });

  it("Comments' Cancel starts at the band's bottom", () => {
    for (const platform of ["ios", "android"] as const) {
      const s = comments(platform, 1);
      const drawn = s.show();
      const band = bandOf(s, drawn);
      const cancel = targetsOf(s, drawn).find((t) => t.label === "Cancel");
      assert.ok(cancel, "Comments' Cancel");
      assert.equal(cancel.frame.y, bottom(band));
    }
  });
});
