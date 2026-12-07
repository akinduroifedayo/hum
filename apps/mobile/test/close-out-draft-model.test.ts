import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type CloseOut,
  type CloseOutDraft,
  type CloseOutValues,
  closeOutMissing,
  DEFAULT_CLOSE_OUT_RULES,
} from "@hum/session";
import {
  afterSyncLine,
  completeFieldGaps,
  draftDecisionOf,
  draftRefusal,
  draftWaitingLine,
  formSheetKeyboardOffset,
  offeredEdits,
  offlineCaptureLine,
  proposalOf,
  provenanceOf,
  standInNeedsFollowUpOmission,
} from "../src/work-orders/close-out-draft-model.ts";
import { draftOf, draftOnLatest } from "../src/work-orders/close-out-model.ts";
import {
  MIN_HOLD_MS,
  voiceActionOf,
  voiceLabelOf,
  voiceModeOf,
  voicePreference,
} from "../src/work-orders/voice-capture.ts";

const values: CloseOutValues = {
  problem: null,
  cause: { key: "wear", text: "Wear" },
  remedy: null,
  parts_used: [],
  note: "Oil checked",
};
const draft: CloseOutDraft = {
  id: "order",
  site_id: "site",
  state: "ready",
  source_media_id: "note",
  source_digest: "digest",
  language: "en",
  transcript: "La pinza perdía aire.",
  spoken_language: "es-MX",
  proposal: {
    problem: { key: "leaking", text: "Leaking" },
    cause: { key: "loose", text: "Loose" },
    remedy: null,
    parts_used: [{ name: "Seal", quantity: 2 }],
    follow_up: { title: "Check the seals on CP-03" },
  },
  failed_reason: null,
  attempts: 1,
  decided_by: null,
  decided_by_name: null,
  decided_at: null,
  confirmed_at: null,
  updated_at: "2026-12-07T11:30:00.000Z",
  version: 1,
};
const source = {
  speaker: "dana",
  durationMs: 42_000,
  by: "Dana Reyes",
  verifiedAt: "2026-12-07T11:30:00.000Z",
  offline: true,
};

describe("phone proposal from a close-out voice note", () => {
  it("counts only offered rows and keeps fields entered by the technician", () => {
    const proposal = proposalOf(draft, values, source);
    assert.equal(proposal?.kind, "ready");
    if (proposal?.kind !== "ready") return;
    assert.equal(proposal.count, 2);
    assert.deepEqual(
      proposal.rows.map(({ field }) => field),
      ["problem", "follow_up"],
    );
    assert.equal(proposal.excerpt, "La pinza perdía aire.");
    assert.equal(proposal.languages, "Spoken in Spanish · fields in English");
    assert.equal(proposal.showOriginal, true);
    assert.deepEqual(
      offeredEdits(proposal.offer, {
        cause: { key: "loose", text: "Loose" },
        follow_up: { title: "Check CP-03 next shift" },
      }),
      { follow_up: { title: "Check CP-03 next shift" } },
    );
  });

  it("asks the supervisor to confirm in the recording author’s place", () => {
    const input = {
      speaker: "dana",
      viewer: { id: "sam", roles: ["Supervisor"] as const },
      canEdit: true,
      plan: { lead_id: "alex", assignee_ids: [], crew_id: "repair" },
      people: [{ id: "dana", name: "Dana Reyes" }],
      crews: [{ id: "repair", member_ids: ["dana"] }],
      timePersonIds: [],
    };
    assert.deepEqual(draftDecisionOf(input), {
      kind: "standIn",
      who: { id: "dana", name: "Dana Reyes", first: "Dana" },
    });
    assert.deepEqual(
      draftDecisionOf({
        ...input,
        viewer: { id: "dana", roles: ["Technician"] },
      }),
      { kind: "own" },
    );
    assert.deepEqual(draftDecisionOf({ ...input, crews: [] }), {
      kind: "read",
    });
  });

  it("shows the drafting and failure states, and drops the proposal when decided or AI is off", () => {
    assert.deepEqual(
      proposalOf({ ...draft, state: "drafting" }, values, source),
      {
        kind: "drafting",
        line: "Drafting from your 0:42 note…",
        skeletons: ["problem", "remedy", "follow_up"],
      },
    );
    assert.deepEqual(
      proposalOf({ ...draft, state: "failed" }, values, source),
      { kind: "failed" },
    );
    assert.equal(
      proposalOf(
        { ...draft, state: "failed", failed_reason: "ai_off" },
        values,
        source,
      ),
      null,
    );
    assert.equal(
      proposalOf({ ...draft, state: "confirmed" }, values, source),
      null,
    );
    assert.equal(
      proposalOf({ ...draft, state: "dismissed" }, values, source),
      null,
    );
  });

  it("names the recording’s verification date after a retry the following day", () => {
    const retried = {
      ...draft,
      attempts: 2,
      updated_at: "2026-12-08T14:20:00.000Z",
    };
    assert.equal(
      afterSyncLine(retried, source, "America/Chicago"),
      "Hum drafted these from your 0:42 note which Hum received and verified on 7 Dec 05:30. Your supervisor sees “waiting for Dana to confirm”.",
    );
    assert.equal(
      afterSyncLine(draft, { ...source, offline: false }, "UTC"),
      null,
    );
    assert.equal(
      afterSyncLine(draft, { ...source, verifiedAt: null }, "UTC"),
      null,
    );
    assert.equal(
      afterSyncLine({ ...draft, state: "drafting" }, source, "UTC"),
      null,
    );
  });

  it("describes only the media saved and available for sync on this phone", () => {
    const item = {
      data: { kind: "photo" },
      path: "file:///photo",
      verified: false,
      refusal: null,
      missing: null,
      failure: null,
    };
    const note = { ...item, data: { kind: "recording" }, path: "file:///note" };
    const copy = offlineCaptureLine([]);
    assert.match(copy, /You can take photos and record a note offline/);
    assert.equal(
      offlineCaptureLine([
        { ...item, path: null },
        { ...note, verified: true },
      ]),
      copy,
    );
    assert.equal(
      offlineCaptureLine([{ ...note, failure: "unreadable" }]),
      copy,
    );
    assert.match(
      offlineCaptureLine([item]),
      /^Your photo is saved .* Record a note/,
    );
    assert.match(offlineCaptureLine([item, item]), /^Your photos are saved/);
    assert.match(offlineCaptureLine([note]), /^Your note is saved/);
    assert.match(
      offlineCaptureLine([note, item]),
      /^Your note and photo are saved/,
    );
  });

  it("names the speaker for a reader without granting a confirm action", () => {
    assert.equal(
      draftWaitingLine(false, source),
      "Waiting for Dana Reyes to confirm",
    );
    assert.equal(draftWaitingLine(true, source), null);
    assert.equal(draftWaitingLine(false, { ...source, by: null }), null);
  });

  it("requires an explicit follow-up omission from a stand-in without planning permission", () => {
    assert.equal(standInNeedsFollowUpOmission(draft.proposal, {}, false), true);
    assert.equal(
      standInNeedsFollowUpOmission(draft.proposal, { follow_up: null }, false),
      false,
    );
    assert.equal(standInNeedsFollowUpOmission(draft.proposal, {}, true), false);
    assert.equal(standInNeedsFollowUpOmission(null, {}, false), false);
  });

  it("lets Complete ignore fields covered by a pending draft while Close keeps waiting", () => {
    const input = {
      closeOut: values,
      rule: DEFAULT_CLOSE_OUT_RULES.breakdown,
      workedMs: 0,
    };
    const typed = closeOutMissing(input);
    const pending = closeOutMissing({
      ...input,
      draftPending: true,
      draftState: "ready",
    });
    assert.deepEqual(
      completeFieldGaps(pending, typed.missing),
      pending.complete.missing,
    );
    assert.ok(pending.missing.includes("problem"));
    assert.equal(pending.ready, false);
    assert.deepEqual(completeFieldGaps(typed, typed.missing), typed.missing);
  });

  it("keeps the technician’s unsaved edit when other fields arrive through sync", () => {
    const base = { ...values, cause: null } as CloseOut;
    const latest = { ...base, remedy: { key: "other", text: "Seal replaced" } };
    const cause = { key: "other", text: "Worn seal" };
    const merged = draftOnLatest({ ...draftOf(base), cause }, base, latest);
    assert.deepEqual(merged.cause, cause);
    assert.deepEqual(merged.remedy, latest.remedy);
  });

  it("shows provenance only while the field holds the confirmed or edited value", () => {
    const saved = {
      ...values,
      problem: { key: "leaking", text: "Leaking" },
    } as CloseOut;
    const row = {
      id: "ledger",
      work_order_id: draft.id,
      field: "problem" as const,
      decision: "edited" as const,
      ai_value: { key: "other", text: "Air leak" },
      saved_value: saved.problem,
      decided_by: "dana",
      decided_by_name: "Dana Reyes",
      decided_for: null,
      decided_for_name: null,
      follow_up_id: null,
      created_at: "2026-12-07T12:00:00.000Z",
    };
    assert.deepEqual(provenanceOf(saved, [row]), {
      problem: "Drafted by Hum · edited by Dana Reyes",
    });
    assert.deepEqual(provenanceOf({ ...saved, problem: null }, [row]), {});
    assert.match(
      draftRefusal("work_order_closeout_draft_changed") ?? "",
      /Review the current proposal/,
    );
  });
});

describe("phone voice capture", () => {
  it("stops after a hold, discards a tap, and cancels a pending start on release", () => {
    assert.equal(voiceActionOf("hold", "idle", "press_in", 0), "start");
    assert.equal(
      voiceActionOf("hold", "starting", "press_out", MIN_HOLD_MS),
      "discard",
    );
    assert.equal(
      voiceActionOf("hold", "recording", "press_out", MIN_HOLD_MS - 1),
      "discard",
    );
    assert.equal(
      voiceActionOf("hold", "recording", "press_out", MIN_HOLD_MS),
      "stop",
    );
    assert.equal(voiceActionOf("hold", "stopping", "press_in", 0), "none");
    assert.deepEqual(voiceLabelOf("hold", "recording", 23_000), {
      title: "Release to stop",
      detail: "● 0:23",
      a11y: "Recording, 0:23. Release to stop",
    });
  });

  it("uses a toggle for the saved setting and for a screen reader, including fast stops", () => {
    assert.equal(voiceModeOf(false, false), "hold");
    assert.equal(voiceModeOf(false, true), "toggle");
    assert.equal(voiceModeOf(true, false), "toggle");
    assert.equal(voiceActionOf("toggle", "idle", "press_in", 0), "none");
    assert.equal(voiceActionOf("toggle", "idle", "press", 0), "start");
    assert.equal(voiceActionOf("toggle", "starting", "press", 0), "none");
    assert.equal(voiceActionOf("toggle", "recording", "press", 1), "stop");
  });

  it("persists the preference per server and person on the phone", () => {
    const entries = new Map<string, string>();
    const kv = {
      get: (key: string) => entries.get(key) ?? null,
      set: (key: string, value: string) => {
        entries.set(key, value);
      },
    };
    const dana = voicePreference(kv, {
      server: "https://hum.test",
      personId: "dana",
    });
    assert.equal(dana.tapToToggle(), false);
    dana.setTapToToggle(true);
    assert.equal(
      voicePreference(kv, {
        server: "https://hum.test",
        personId: "marco",
      }).tapToToggle(),
      false,
    );
    assert.equal(
      voicePreference(kv, {
        server: "https://other.test",
        personId: "dana",
      }).tapToToggle(),
      false,
    );
    assert.equal(
      voicePreference(kv, {
        server: "https://hum.test",
        personId: "dana",
      }).tapToToggle(),
      true,
    );
  });
});

/**
 * React Native 0.88's KeyboardAvoidingView `padding` rule
 * (`_relativeKeyboardHeight`): the frame's bottom, measured in its parent,
 * less the keyboard's screen top raised by the offset.
 */
const kavPadding = (frameBottom: number, keyboardTop: number, offset: number) =>
  Math.max(frameBottom - (keyboardTop - offset), 0);

describe("proposal editor keyboard (#390)", () => {
  // iPhone 17 at accessibility-large, batch 4's 390-06 capture: the form
  // sheet's top at 72pt on an 874pt window, the KeyboardAvoidingView 12pt
  // into it and 790pt tall, the keyboard's top at 546pt.
  const sheetTop = 72;
  const window = 874;
  const frameBottom = 12 + 790;
  const keyboardTop = 546;
  const barBottom = (offset: number) =>
    sheetTop + frameBottom - kavPadding(frameBottom, keyboardTop, offset);

  it("left the pinned actions 72pt under the keyboard with no offset", () => {
    assert.equal(barBottom(0), 618);
  });

  it("ends the pinned actions at the keyboard's top in the iOS form sheet", () => {
    const offset = formSheetKeyboardOffset({
      platform: "ios",
      windowHeight: window,
      frameBottom,
    });
    assert.equal(offset, sheetTop);
    assert.equal(barBottom(offset), keyboardTop);
    assert.equal(kavPadding(frameBottom, window, offset), 0, "no keyboard");
  });

  it("keeps Android and an unmeasured frame as they were", () => {
    assert.equal(
      formSheetKeyboardOffset({
        platform: "android",
        windowHeight: window,
        frameBottom,
      }),
      0,
    );
    assert.equal(
      formSheetKeyboardOffset({
        platform: "ios",
        windowHeight: window,
        frameBottom: null,
      }),
      0,
    );
  });

  it("passes the offset to the proposal editor's KeyboardAvoidingView", () => {
    const code = readFileSync(
      new URL("../src/work-orders/CloseOutSheet.tsx", import.meta.url),
      "utf8",
    );
    const editor = code.slice(code.indexOf("function ProposalTextEditor("));
    const view = editor.slice(
      editor.indexOf("<KeyboardAvoidingView"),
      editor.indexOf("<PinnedBarScope"),
    );
    assert.match(view, /keyboardVerticalOffset=\{formSheetKeyboardOffset\(/);
    assert.match(view, /onLayout=/);
  });
});
