import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CloseOutValues,
  closeOutMissing,
  DEFAULT_CLOSE_OUT_RULES,
  type DraftProposal,
  defaultCloseOutSetting,
  parseCloseOutCommand,
} from "../src/close-out.ts";
import {
  type CloseOutAiField,
  closeOutAiFieldOf,
  closeOutDraftOf,
  draftConfirmation,
  draftOffer,
  draftOfferCount,
  draftPendingFor,
  draftProvenance,
  parseDraftAnswer,
} from "../src/close-out-draft.ts";
import { siteMediaChangesOf, siteMediaOf } from "../src/media.ts";

// Close-out from a photo and a spoken note (#165). Sample: WO-1048
// Pneumatic gripper air leak at manifold, Case Packer CP-04, Dana Reyes;
// a 0:42 note drafted after sync at 11:30.

const SITE = "00000000-0000-4000-8000-000000000001";
const WO = "00000000-0000-4000-8000-000000000002";
const NOTE = "00000000-0000-4000-8000-000000000003";
const DANA = "00000000-0000-4000-8000-0000000000da";
const lists = defaultCloseOutSetting.lists.breakdown;
const rule = DEFAULT_CLOSE_OUT_RULES.breakdown;
const hour = 60 * 60 * 1000;

const empty: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

const answer = {
  transcript: "La pinza perdía aire en el colector. Cambié la junta tórica.",
  spoken_language: "es",
  problem: { key: "leaking" },
  cause: { key: "wear" },
  remedy: { key: "replaced" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

const proposal: DraftProposal = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "wear", text: "Wear" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

describe("what Complete and Close wait for with an AI draft", () => {
  it("lets Complete go without the typed fields while a draft is pending, and Close still waits", () => {
    const state = closeOutMissing({
      closeOut: null,
      rule,
      workedMs: hour,
      draftPending: true,
    });
    assert.equal(state.ready, false);
    assert.deepEqual(state.missing, ["problem", "cause", "remedy", "parts"]);
    assert.equal(state.unconfirmed, true);
    assert.deepEqual(state.complete, {
      missing: [],
      unconfirmed: false,
      ready: true,
      humDecides: false,
    });
  });

  it("still holds Complete for time worked and the checklist", () => {
    const state = closeOutMissing({
      closeOut: null,
      rule,
      workedMs: 0,
      checklist: {
        attached: true,
        required_left: 1,
        first_missing_step_id: null,
      },
      draftPending: true,
    });
    assert.deepEqual(state.complete.missing, ["time", "checklist"]);
    assert.equal(state.complete.ready, false);
  });

  it("holds Complete as before with no draft pending", () => {
    const state = closeOutMissing({
      closeOut: null,
      rule,
      workedMs: hour,
    });
    assert.equal(state.draftPending, false);
    assert.deepEqual(state.complete.missing, state.missing);
    assert.equal(state.complete.ready, false);
  });

  it("lets Complete go when the phone can't tell, and says Hum decides", () => {
    const state = closeOutMissing({
      closeOut: null,
      rule,
      workedMs: hour,
      draftPending: null,
    });
    assert.equal(state.complete.ready, true);
    assert.equal(state.complete.humDecides, true);
  });

  it("holds Close while the draft is drafting or ready, even when only time worked is required, and Complete as before", () => {
    const timeOnly = { required: ["time" as const], close_automatically: true };
    for (const draftState of ["drafting", "ready"] as const) {
      const state = closeOutMissing({
        closeOut: null,
        rule: timeOnly,
        workedMs: hour,
        draftPending: true,
        draftState,
      });
      assert.deepEqual(state.missing, [], draftState);
      assert.equal(state.draftOpen, true, draftState);
      assert.equal(state.unconfirmed, true, draftState);
      assert.equal(state.ready, false, draftState);
      assert.deepEqual(
        state.complete,
        { missing: [], unconfirmed: false, ready: true, humDecides: false },
        draftState,
      );
    }
    for (const draftState of [
      "failed",
      "dismissed",
      "confirmed",
      null,
    ] as const) {
      const state = closeOutMissing({
        closeOut: null,
        rule: timeOnly,
        workedMs: hour,
        draftState,
      });
      assert.equal(state.draftOpen, false, String(draftState));
      assert.equal(state.ready, true, String(draftState));
    }
  });

  it("holds Close for a ready draft even with the typed fields filled and confirmed, and Complete as before when none is pending", () => {
    const state = closeOutMissing({
      closeOut: {
        ...proposal,
        note: null,
        confirmed_at: "2026-12-07T11:30:00.000Z",
      } as unknown as CloseOutValues,
      rule,
      workedMs: hour,
      draftState: "ready",
    });
    assert.deepEqual(state.missing, []);
    assert.equal(state.unconfirmed, true);
    assert.equal(state.ready, false);
    assert.deepEqual(state.complete, {
      missing: [],
      unconfirmed: false,
      ready: true,
      humDecides: false,
    });
  });

  it("is pending only with a live recording, drafting on and no dismissed draft", () => {
    assert.equal(
      draftPendingFor({ drafting: true, recording: true, draft: null }),
      true,
    );
    assert.equal(
      draftPendingFor({ drafting: true, recording: false, draft: null }),
      false,
    );
    assert.equal(
      draftPendingFor({ drafting: false, recording: true, draft: null }),
      false,
    );
    assert.equal(
      draftPendingFor({
        drafting: true,
        recording: true,
        draft: { state: "dismissed" },
      }),
      false,
    );
    assert.equal(
      draftPendingFor({
        drafting: true,
        recording: true,
        draft: { state: "failed" },
      }),
      true,
    );
    assert.equal(
      draftPendingFor({ drafting: null, recording: true, draft: null }),
      null,
    );
  });
});

describe("the provider's answer", () => {
  it("reads a good answer against the site's lists, never with time worked", () => {
    const read = parseDraftAnswer(answer, lists);
    assert.deepEqual(read, {
      transcript: answer.transcript,
      spoken_language: "es",
      proposal,
    });
  });

  it("takes Other with words and nothing drafted", () => {
    const read = parseDraftAnswer(
      {
        ...answer,
        cause: { key: "other", text: "  Cracked fitting  " },
        remedy: null,
        parts_used: [],
        follow_up: null,
      },
      lists,
    );
    assert.deepEqual(read?.proposal.cause, {
      key: "other",
      text: "Cracked fitting",
    });
    assert.equal(read?.proposal.remedy, null);
    assert.deepEqual(read?.proposal.parts_used, []);
    assert.equal(read?.proposal.follow_up, null);
  });

  it("counts any bad shape as a failure", () => {
    const bad: unknown[] = [
      null,
      { ...answer, time_worked: 3.5 },
      { ...answer, cause: { key: "gremlins" } },
      { ...answer, cause: { key: "wear", text: "Wear" } },
      { ...answer, cause: { key: "other", text: " " } },
      { ...answer, parts_used: [{ name: "O-ring", quantity: 0 }] },
      { ...answer, parts_used: [{ name: " ", quantity: 1 }] },
      { ...answer, follow_up: { title: "" } },
      { ...answer, transcript: "" },
      { ...answer, spoken_language: "Spanish" },
      Object.fromEntries(
        Object.entries(answer).filter(([k]) => k !== "follow_up"),
      ),
    ];
    for (const body of bad)
      assert.equal(parseDraftAnswer(body, lists), null, JSON.stringify(body));
  });

  it("refuses a retired entry: it isn't offered for new close-outs", () => {
    const retired = {
      ...lists,
      cause: lists.cause.map((e) =>
        e.key === "wear"
          ? { ...e, retired_at: "2026-12-01", retired_by: DANA }
          : e,
      ),
    };
    assert.equal(parseDraftAnswer(answer, retired), null);
  });
});

describe("offering and confirming a draft", () => {
  const typedCause: CloseOutValues = {
    ...empty,
    cause: { key: "other", text: "Hose rubbed on guard" },
  };

  it("offers only fields still empty: a typed cause wins", () => {
    const offer = draftOffer(proposal, typedCause);
    assert.equal(offer.cause, null);
    assert.deepEqual(offer.problem, proposal.problem);
    assert.equal(draftOfferCount(offer), 4);
    assert.equal(draftOfferCount(draftOffer(proposal, empty)), 5);
  });

  it("confirms the offered fields unchanged, leaving the typed one alone", () => {
    const done = draftConfirmation(proposal, typedCause, {}, lists);
    assert.ok(!("problem" in done && typeof done.problem === "string"));
    if ("field" in done) throw new Error("refused");
    assert.deepEqual(done.values, {
      problem: proposal.problem,
      remedy: proposal.remedy,
      parts_used: proposal.parts_used,
    });
    assert.deepEqual(done.followUp, proposal.follow_up);
    assert.deepEqual(
      done.ledger.map((e) => [e.field, e.decision]),
      [
        ["problem", "confirmed"],
        ["remedy", "confirmed"],
        ["parts_used", "confirmed"],
        ["follow_up", "confirmed"],
      ],
    );
  });

  it("records an edit with Hum's value and the saved one, and a field left out", () => {
    const done = draftConfirmation(
      proposal,
      empty,
      {
        cause: { key: "misalignment", text: "" },
        follow_up: null,
        parts_used: [{ name: " O-ring 12 mm ", quantity: 2 }],
      },
      lists,
    );
    if ("field" in done) throw new Error("refused");
    const cause = done.ledger.find((e) => e.field === "cause");
    assert.deepEqual(cause, {
      field: "cause",
      decision: "edited",
      ai_value: { key: "wear", text: "Wear" },
      saved_value: { key: "misalignment", text: "Misalignment" },
    });
    assert.equal(
      done.ledger.find((e) => e.field === "parts_used")?.decision,
      "confirmed",
      "the same part after trimming is Hum's value",
    );
    assert.deepEqual(done.ledger.at(-1), {
      field: "follow_up",
      decision: "dismissed",
      ai_value: proposal.follow_up,
      saved_value: null,
    });
    assert.equal(done.followUp, null);
  });

  it("saves Parts used left out as No parts used, so a required Parts used is answered (#837)", () => {
    const done = draftConfirmation(
      proposal,
      empty,
      { parts_used: null },
      lists,
    );
    if ("field" in done) throw new Error("refused");
    assert.deepEqual(done.values.parts_used, []);
    assert.deepEqual(
      done.ledger.find((e) => e.field === "parts_used"),
      {
        field: "parts_used",
        decision: "dismissed",
        ai_value: proposal.parts_used,
        saved_value: null,
      },
      "the ledger still says Hum's parts were left out",
    );
    // A pick left out stays empty: Leave out answers only Parts used.
    const pick = draftConfirmation(proposal, empty, { cause: null }, lists);
    if ("field" in pick) throw new Error("refused");
    assert.equal("cause" in pick.values, false);
  });

  it("refuses an edit on a field Hum didn't offer, and a bad value", () => {
    assert.deepEqual(
      draftConfirmation(
        proposal,
        typedCause,
        { cause: { key: "wear", text: "Wear" } },
        lists,
      ),
      { field: "cause", problem: "not_offered" },
    );
    assert.deepEqual(
      draftConfirmation(
        proposal,
        empty,
        { cause: { key: "nope", text: "x" } },
        lists,
      ),
      { field: "cause", problem: "entry_unknown" },
    );
    assert.deepEqual(
      draftConfirmation(proposal, empty, { follow_up: { title: "  " } }, lists),
      { field: "follow_up", problem: "blank" },
    );
  });
});

describe("draft commands", () => {
  const confirm = {
    kind: "confirm_draft",
    seen: empty,
    proposal,
    edits: { cause: null },
  };

  it("reads confirm, confirm in someone's place and dismiss", () => {
    assert.deepEqual(parseCloseOutCommand(confirm), confirm);
    const forDana = {
      ...confirm,
      kind: "confirm_draft_for",
      for: DANA,
      reason: "has_left",
      note: null,
    };
    assert.deepEqual(parseCloseOutCommand(forDana), forDana);
    assert.deepEqual(parseCloseOutCommand({ kind: "dismiss_draft" }), {
      kind: "dismiss_draft",
    });
  });

  it("refuses an extra key or a malformed proposal", () => {
    assert.equal(parseCloseOutCommand({ ...confirm, for: DANA }), null);
    assert.equal(
      parseCloseOutCommand({ ...confirm, proposal: { problem: null } }),
      null,
    );
    assert.equal(
      parseCloseOutCommand({ ...confirm, edits: { time: 1 } }),
      null,
    );
    assert.equal(
      parseCloseOutCommand({ kind: "dismiss_draft", seen: empty }),
      null,
    );
  });
});

describe("the draft record and provenance", () => {
  it("reads a pulled draft", () => {
    const draft = closeOutDraftOf({
      id: WO,
      site_id: SITE,
      state: "ready",
      source_media_id: NOTE,
      source_digest: "ab".repeat(32),
      transcript: answer.transcript,
      spoken_language: "es",
      language: "en",
      proposal,
      failed_reason: null,
      attempts: 1,
      decided_by: null,
      decided_by_name: null,
      decided_at: null,
      confirmed_at: null,
      updated_at: "2026-12-03T11:30:00.000Z",
      version: 2,
    });
    assert.equal(draft?.state, "ready");
    assert.deepEqual(draft?.proposal, proposal);
    assert.equal(
      closeOutDraftOf({ id: WO, site_id: SITE, state: "odd" }),
      null,
    );
  });

  it("reads a ledger row from the database and again from Hum's answer", () => {
    const stored = closeOutAiFieldOf({
      id: NOTE,
      work_order_id: WO,
      field: "cause",
      decision: "edited",
      ai_value: proposal.cause,
      saved_value: { key: "misalignment", text: "Misalignment" },
      created_by: DANA,
      decided_by_name: "Dana Reyes",
      decided_for: null,
      decided_for_name: null,
      follow_up_id: null,
      created_at: "2026-12-03T11:31:00.000Z",
    });
    assert.equal(stored?.decided_by, DANA);
    assert.deepEqual(
      closeOutAiFieldOf(JSON.parse(JSON.stringify(stored))),
      stored,
    );
  });

  it("names who confirmed or edited each drafted field while it holds that value", () => {
    const row = (extra: Partial<CloseOutAiField>): CloseOutAiField => ({
      id: NOTE,
      work_order_id: WO,
      field: "problem",
      decision: "confirmed",
      ai_value: proposal.problem,
      saved_value: proposal.problem,
      decided_by: DANA,
      decided_by_name: "Dana Reyes",
      decided_for: null,
      decided_for_name: null,
      follow_up_id: null,
      created_at: "2026-12-03T11:31:00.000Z",
      ...extra,
    });
    const ledger = [
      row({}),
      row({
        field: "cause",
        decision: "edited",
        saved_value: { key: "misalignment", text: "Misalignment" },
      }),
    ];
    const now: CloseOutValues = {
      ...empty,
      problem: proposal.problem,
      cause: { key: "misalignment", text: "Misalignment" },
    };
    assert.deepEqual(draftProvenance(now, ledger), {
      problem: "Drafted by Hum · confirmed by Dana Reyes",
      cause: "Drafted by Hum · edited by Dana Reyes",
    });
    const retyped = {
      ...now,
      problem: { key: "noise", text: "Noise or vibration" },
    };
    assert.equal(draftProvenance(retyped, ledger).problem, undefined);
  });
});

describe("the site's language", () => {
  it("defaults to English and takes only a supported language", () => {
    assert.equal(siteMediaOf({}).language, "en");
    assert.deepEqual(siteMediaChangesOf({ language: "es" }), {
      language: "es",
    });
    assert.deepEqual(siteMediaChangesOf({ language: "klingon" }), {
      field: "language",
      problem: "bad_language",
    });
  });
});
