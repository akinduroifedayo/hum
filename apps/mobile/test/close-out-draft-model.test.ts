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
import type { KeyboardEvent } from "react-native";
import {
  afterSyncLine,
  completeFieldGaps,
  draftDecisionOf,
  draftRefusal,
  draftWaitingLine,
  followKeyboardTop,
  followSheetKeyboardTop,
  formSheetKeyboardInset,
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

// Batch 4’s accessibility-large capture and the verifier’s resized viewport.
const capture = { window: 874, keyboardTop: 546 };
const resized = { window: 844, keyboardTop: 516 };

const keyboardEvent = (top: number): KeyboardEvent => {
  const at = { screenX: 0, screenY: top, width: 402, height: 874 - top };
  return {
    duration: 250,
    easing: "keyboard",
    endCoordinates: at,
    startCoordinates: at,
    isEventFromThisApp: true,
  };
};

/** RN's Keyboard: metrics() follows did-show and did-hide, as in Keyboard.js. */
function fakeKeyboard() {
  const listeners = new Map<string, Set<(event: KeyboardEvent) => void>>();
  let shown: number | null = null;
  return {
    metrics: () =>
      shown === null ? null : keyboardEvent(shown).endCoordinates,
    addListener(name: string, listener: (event: KeyboardEvent) => void) {
      const set = listeners.get(name) ?? new Set();
      listeners.set(name, set);
      set.add(listener);
      return { remove: () => set.delete(listener) };
    },
    emit(name: string, top: number | null) {
      if (name === "keyboardDidShow") shown = top;
      if (name === "keyboardDidHide") shown = null;
      for (const listener of listeners.get(name) ?? [])
        listener(keyboardEvent(top ?? 874));
    },
    show(top: number) {
      this.emit("keyboardWillChangeFrame", top);
      this.emit("keyboardWillShow", top);
      this.emit("keyboardDidShow", top);
    },
    hide() {
      this.emit("keyboardWillChangeFrame", 874);
      this.emit("keyboardWillHide", null);
      this.emit("keyboardDidHide", null);
    },
    listening: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
}

/**
 * The iOS editor as CloseOutSheet.tsx draws it: padding from the keyboard's
 * top it follows and the window it renders with; the sheet ends at the
 * window's bottom. It takes no layout at all.
 */
function editorNow(keyboard: ReturnType<typeof fakeKeyboard>) {
  let window = capture.window;
  let top: number | null = null;
  const animated: boolean[] = [];
  const stop = followKeyboardTop(keyboard, (next, event) => {
    top = next;
    animated.push(event !== null);
  });
  return {
    resize(height: number) {
      window = height;
    },
    padding: () => formSheetKeyboardInset(window, top),
    barBottom: () => window - formSheetKeyboardInset(window, top),
    animated,
    stop,
  };
}

describe("proposal editor keyboard (#390)", () => {
  it("docks at the keyboard's top when it shows before any layout", () => {
    const keyboard = fakeKeyboard();
    const editor = editorNow(keyboard);
    keyboard.show(capture.keyboardTop);
    assert.equal(editor.padding(), 328);
    assert.equal(editor.barBottom(), capture.keyboardTop);
  });

  it("follows a resize while typing in either order", () => {
    for (const windowFirst of [true, false]) {
      const keyboard = fakeKeyboard();
      const editor = editorNow(keyboard);
      keyboard.show(capture.keyboardTop);
      if (windowFirst) {
        editor.resize(resized.window);
        assert.equal(editor.barBottom(), capture.keyboardTop);
        keyboard.emit("keyboardWillChangeFrame", resized.keyboardTop);
      } else {
        keyboard.emit("keyboardWillShow", resized.keyboardTop);
        assert.equal(editor.barBottom(), resized.keyboardTop);
        editor.resize(resized.window);
      }
      assert.equal(editor.barBottom(), resized.keyboardTop);
      assert.equal(editor.padding(), 328);
    }
  });

  it("clears the padding on hide and through quick show, hide and reopen", () => {
    const keyboard = fakeKeyboard();
    const editor = editorNow(keyboard);
    keyboard.show(capture.keyboardTop);
    keyboard.hide();
    assert.equal(editor.padding(), 0);
    keyboard.show(capture.keyboardTop);
    keyboard.emit("keyboardWillChangeFrame", 500);
    assert.equal(editor.barBottom(), 500, "prediction row");
    editor.stop();
    assert.equal(keyboard.listening(), 0);

    const reopened = editorNow(keyboard);
    assert.equal(reopened.barBottom(), capture.keyboardTop, "already up");
    assert.deepEqual(reopened.animated, [false]);
    keyboard.emit("keyboardWillHide", null);
    keyboard.emit("keyboardWillChangeFrame", 400);
    assert.equal(reopened.padding(), 0, "a hidden keyboard's frame is ignored");
    reopened.stop();

    const midHide = editorNow(keyboard);
    assert.equal(midHide.padding(), 328, "metrics still say shown");
    keyboard.emit("keyboardDidHide", null);
    assert.equal(midHide.padding(), 0);
    midHide.stop();
  });

  it("keeps a reopened keyboard's dock when the earlier hide ends late", () => {
    const keyboard = fakeKeyboard();
    const editor = editorNow(keyboard);
    keyboard.show(capture.keyboardTop);
    keyboard.emit("keyboardWillChangeFrame", capture.window);
    keyboard.emit("keyboardWillHide", null);
    assert.equal(editor.padding(), 0);
    keyboard.emit("keyboardWillChangeFrame", capture.keyboardTop);
    keyboard.emit("keyboardWillShow", capture.keyboardTop);
    assert.equal(editor.barBottom(), capture.keyboardTop);
    const moves = editor.animated.length;
    keyboard.emit("keyboardDidHide", null);
    assert.equal(editor.barBottom(), capture.keyboardTop, "the old hide ended");
    keyboard.emit("keyboardDidShow", capture.keyboardTop);
    assert.equal(editor.barBottom(), capture.keyboardTop);
    assert.equal(editor.animated.length, moves, "and moved nothing");
    keyboard.hide();
    assert.equal(editor.padding(), 0);
    editor.stop();

    // Opened mid-dismissal, then focused before that dismissal ended.
    keyboard.show(capture.keyboardTop);
    keyboard.emit("keyboardWillHide", null);
    const midHide = editorNow(keyboard);
    assert.equal(midHide.padding(), 328, "metrics still say shown");
    keyboard.emit("keyboardWillShow", resized.keyboardTop);
    keyboard.emit("keyboardDidHide", null);
    keyboard.emit("keyboardDidShow", resized.keyboardTop);
    assert.equal(midHide.barBottom(), resized.keyboardTop);
    midHide.stop();
    assert.equal(keyboard.listening(), 0);
  });

  it("leaves a cross-fade keyboard and no keyboard unpadded", () => {
    assert.equal(formSheetKeyboardInset(capture.window, 0), 0);
    assert.equal(formSheetKeyboardInset(capture.window, null), 0);
    assert.equal(formSheetKeyboardInset(capture.window, capture.window), 0);
  });

  it("pads the iOS editor from the follower and keeps Android's view", () => {
    const code = readFileSync(
      new URL("../src/work-orders/CloseOutSheet.tsx", import.meta.url),
      "utf8",
    );
    const editor = code.slice(code.indexOf("function ProposalTextEditor("));
    const frame = editor.slice(
      editor.indexOf("<Layer"),
      editor.indexOf("<PinnedBarScope"),
    );
    assert.match(frame, /<KeyboardClear inset=\{keyboardInset\}>/);
    assert.match(
      editor,
      /const keyboardInset = useFormSheetKeyboardInset\(platform === "ios"\);/,
    );
    const clear = code.slice(
      code.indexOf("function KeyboardClear("),
      code.indexOf("function ProposalTextEditor("),
    );
    assert.match(
      clear,
      /<KeyboardAvoidingView behavior="padding" style=\{styles\.fill\}>/,
    );
    assert.match(clear, /paddingBottom: inset/);
    assert.doesNotMatch(clear, /keyboardVerticalOffset|onLayout/);
  });
});

// A Pixel 7 (Android 15) with the Close out sheet open: keyboardDidShow and
// keyboardDidHide only, in window coordinates (#824 Android probe).
const pixel = { window: 914.2857, keyboardTop: 571.0476 };

describe("detent sheet keyboard (#824 G1)", () => {
  const sheetNow = (
    keyboard: ReturnType<typeof fakeKeyboard>,
    ios: boolean,
  ) => {
    let top: number | null = null;
    const stop = followSheetKeyboardTop(keyboard, ios, (next) => {
      top = next;
    });
    return {
      padding: (window: number) => formSheetKeyboardInset(window, top),
      stop,
    };
  };

  it("pads the Android sheet from the did-events its edge-to-edge Modal gets", () => {
    // The Modal window keeps its full height under the keyboard, so the
    // sheet clears the keyboard only by its own padding.
    const keyboard = fakeKeyboard();
    const sheet = sheetNow(keyboard, false);
    keyboard.emit("keyboardDidShow", pixel.keyboardTop);
    assert.equal(sheet.padding(pixel.window).toFixed(2), "343.24");
    keyboard.emit("keyboardDidShow", 520);
    assert.equal(sheet.padding(pixel.window).toFixed(2), "394.29", "taller");
    keyboard.emit("keyboardDidHide", pixel.window);
    assert.equal(sheet.padding(pixel.window), 0);
    sheet.stop();
    assert.equal(keyboard.listening(), 0);
  });

  it("starts from a keyboard already up", () => {
    const keyboard = fakeKeyboard();
    keyboard.emit("keyboardDidShow", pixel.keyboardTop);
    const sheet = sheetNow(keyboard, false);
    assert.equal(sheet.padding(pixel.window).toFixed(2), "343.24");
    sheet.stop();
  });

  it("keeps iOS on the will-events", () => {
    const keyboard = fakeKeyboard();
    const sheet = sheetNow(keyboard, true);
    keyboard.emit("keyboardWillShow", capture.keyboardTop);
    assert.equal(sheet.padding(capture.window), 328);
    keyboard.emit("keyboardWillHide", null);
    assert.equal(sheet.padding(capture.window), 0);
    sheet.stop();
    assert.equal(keyboard.listening(), 0);
  });
});
