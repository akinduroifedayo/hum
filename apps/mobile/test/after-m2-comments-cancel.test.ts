import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  commentMentionQuery,
  commentProblem,
  moveCommentMentions,
  trimCommentDraft,
} from "@hum/session";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { touchTarget } from "../src/shell/layout.ts";
import { reportScene, type Scene } from "./report-problem-scene.ts";

// After-M2 design review, P8 and I4: the Comments sheet's Cancel sat in the
// middle of its head. It belongs at the leading edge, as in the other sheets,
// in line with the field under it.

const composer = (platform: "ios" | "android") => {
  const controls = { editing: { comment: null }, start() {}, close() {} };
  const s = reportScene({
    platform,
    fontScale: 1,
    file: "comments/Thread.tsx",
    name: "PhoneCommentComposer",
    props: {
      controls,
      thread: {
        ref: {
          table: "work_order",
          id: "00000000-0000-4000-8000-000000000977",
        },
        people: [],
        mayWrite: true,
        mayMessage: false,
      },
      label: "WO-0007",
    },
    more: {
      commentDrafts: sheetDrafts(),
      commentMentionQuery,
      commentProblem,
      moveCommentMentions,
      trimCommentDraft,
    },
  });
  return s;
};

/** A button's words and its frame, on the screen. */
const button = (s: Scene, label: string) => {
  const drawn = s.show();
  const words = drawn.parts.find(
    (p) => p.type === "HumText" && p.props.children === label,
  );
  const press = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(words && press, `no ${label}`);
  return { words: s.at(words), press: s.at(press) };
};

describe("Comments' Cancel (P8, I4)", () => {
  for (const platform of ["ios", "android"] as const)
    it(`sits at the leading edge over the field, at its full target: ${platform}`, () => {
      const s = composer(platform);
      const cancel = button(s, t("mobile.comments.cancel"));
      const drawn = s.show();
      // The shared field: its label, and its box round the input.
      const field = drawn.parts.find(
        (p) => typeof p.type === "function" && p.type.name === "Field",
      );
      assert.ok(field, "no field");
      assert.equal(cancel.words.x, s.at(field).x);
      assert.ok(cancel.press.height >= touchTarget[platform].size);
    });
});
