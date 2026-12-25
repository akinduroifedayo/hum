import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  commentMentionQuery,
  commentProblem,
  moveCommentMentions,
  spokenText,
  trimCommentDraft,
} from "@hum/session";
import { detentTopsOf, sheetDrafts } from "../src/shell/detent-sheet.ts";
import { phones, reportScene } from "./report-problem-scene.ts";

it("Comments reopens a canceled draft at full before focus (#977)", () => {
  const write = t("mobile.comments.write");
  const cancel = t("mobile.comments.cancel");
  const draft = "K7M977";
  const controls = {
    editing: null as { comment: null } | null,
    start: () => {
      controls.editing = { comment: null };
    },
    close: () => {
      controls.editing = null;
    },
  };
  const renderedDraft = mock.fn(trimCommentDraft);
  const phone = phones.ios;
  const tops = detentTopsOf(phone.height, phone.topInset);
  const s = reportScene({
    platform: "ios",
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
      trimCommentDraft: renderedDraft,
    },
  });

  try {
    s.press(write);
    const fresh = s.show();
    assert.equal(s.detent(), "half", "a fresh comment fits at half");
    assert.equal(renderedDraft.mock.calls[0]?.arguments[0], "");
    const input = fresh.parts.find((p) => p.props.testID === "input");
    const attach = fresh.parts.find(
      (p) =>
        p.type === "HumText" &&
        p.props.children === t("mobile.comments.attachPhoto"),
    );
    assert.ok(input && attach, "the fresh input and its actions are drawn");
    const field = s.at(input);
    const action = s.at(attach);
    assert.ok(field.y >= tops.half, "the first field starts inside the sheet");
    assert.ok(
      field.y + field.height <= action.y &&
        action.y + action.height <= phone.height - phone.bottomInset,
      `the fresh field ends at ${field.y + field.height} above actions at ${action.y}–${action.y + action.height}`,
    );

    s.focus(spokenText(write));
    s.keyboardUp();
    s.type(draft);
    s.press(cancel);
    assert.equal(controls.editing, null, "Cancel closes the composer");
    assert.equal(
      s.show().parts.some((p) => p.props.testID === "input"),
      false,
      "the canceled input unmounts",
    );
    s.blur();
    s.keyboardDown();

    const opening = s.placed().length;
    renderedDraft.mock.resetCalls();
    s.press(write);
    s.show();
    assert.equal(s.keyboardTop(), null, "the keyboard has yet to appear");
    assert.equal(
      renderedDraft.mock.calls[0]?.arguments[0],
      draft,
      "the first render receives the retained text",
    );
    assert.deepEqual(
      s.placed()[opening],
      { top: tops.full, opacity: 1 },
      "a kept draft starts visible at full before the spring or focus",
    );
    assert.equal(s.detent(), "full");
  } finally {
    s.unmount();
  }
});

it("Comments keeps what was typed when a pressed notification closes it (#1363)", () => {
  const drafts = sheetDrafts<{ body: string }>();
  const id = "00000000-0000-4000-8000-000000000978";
  const controls = {
    editing: { comment: null } as { comment: null } | null,
    start: () => {},
    close: () => {},
  };
  const s = reportScene({
    platform: "ios",
    fontScale: 1,
    file: "comments/Thread.tsx",
    name: "PhoneCommentComposer",
    props: {
      controls,
      thread: {
        ref: { table: "work_order", id },
        people: [],
        mayWrite: true,
        mayMessage: false,
      },
      label: "WO-0008",
    },
    more: {
      commentDrafts: drafts,
      commentMentionQuery,
      commentProblem,
      moveCommentMentions,
      trimCommentDraft,
    },
  });
  try {
    s.show();
    s.focus(spokenText(t("mobile.comments.write")));
    s.type("Belt slipping");
    controls.editing = null;
    s.show();
    assert.equal(drafts.get(`work_order ${id} new`)?.body, "Belt slipping");
  } finally {
    s.unmount();
  }
});
