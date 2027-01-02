import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CloseOut,
  type CloseOutAiField,
  type CloseOutDraft,
  type CloseOutValues,
  closeOutMissing,
  closeOutRowsView,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  type DraftProposal,
  emptyCloseOut,
  type Media,
} from "@hum/session";
import { closeOutCopy } from "../src/close-out-copy.ts";
import {
  confirmBeforeComplete,
  confirmDraftCommand,
  confirmDraftForCommand,
  draftConfirmation,
  draftOpen,
  languageLine,
  offeredEdits,
  proposalView,
  provenanceLines,
  rowEditProblem,
  rowSeed,
  transcriptExcerpt,
  webDraftPending,
  withRowEdit,
} from "../src/close-out-draft-model.ts";
import {
  checkCloseOut,
  closeOutLayout,
  closeOutSummary,
  draftOfCloseOut,
} from "../src/close-out-model.ts";
import { useProposalEdits } from "../src/proposal-edits.ts";
import { refusalText } from "../src/work-orders-model.ts";
import { mount } from "./drive-component.ts";

const ORDER = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const DANA = "44444444-4444-4444-8444-444444444444";
const SAM = "55555555-5555-4555-8555-555555555555";
const RECORDING = "66666666-6666-4666-8666-666666666666";

const lists = DEFAULT_PICK_LISTS.corrective;
const rule = DEFAULT_CLOSE_OUT_RULES.corrective;
const HOUR = 3_600_000;

const proposal: DraftProposal = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "past_life", text: "Past service life" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "Seal kit", quantity: 2 }],
  follow_up: { title: "Replace the coupling guard" },
};

function draft(overrides: Partial<CloseOutDraft> = {}): CloseOutDraft {
  return {
    id: ORDER,
    site_id: SITE,
    state: "ready",
    source_media_id: RECORDING,
    source_digest: "abc",
    transcript: "The pump was leaking at the seal, it was past its life.",
    spoken_language: "en",
    language: "en",
    proposal,
    failed_reason: null,
    attempts: 1,
    decided_by: null,
    decided_by_name: null,
    decided_at: null,
    confirmed_at: null,
    updated_at: null,
    version: 2,
    ...overrides,
  };
}

function recording(overrides: Partial<Media> = {}): Media {
  return {
    id: RECORDING,
    site_id: SITE,
    work_order_id: ORDER,
    kind: "recording",
    mime_type: "audio/mp4",
    byte_size: 1000,
    part_size: 65536,
    part_count: 1,
    duration_ms: 42_000,
    digest: "abc",
    verified_at: "2026-12-10T09:00:00.000Z",
    purged_at: null,
    purge_reason: null,
    deleted_at: null,
    missing: null,
    arrived_after_missing: false,
    created_by: DANA,
    created_at: "2026-12-10T09:00:00.000Z",
    ...overrides,
  };
}

const typedCause: CloseOutValues = {
  problem: null,
  cause: { key: "other", text: "Bearing seized" },
  remedy: null,
  parts_used: null,
  note: null,
};

describe("the proposal block", () => {
  it("routes the speaker to own confirmation and a supervisor to stand-in confirmation", () => {
    const detail = { closeout_draft: draft(), media: [recording()] };
    assert.deepEqual(draftConfirmation(detail, DANA, "edit", true), {
      role: "edit",
      speakerId: DANA,
    });
    assert.deepEqual(draftConfirmation(detail, SAM, "edit", true), {
      role: "confirm_for",
      speakerId: DANA,
    });
    assert.equal(draftConfirmation(detail, SAM, "edit", false).role, "read");
    assert.equal(draftConfirmation(detail, SAM, "read", true).role, "read");
    assert.equal(
      draftConfirmation(
        { ...detail, closeout_draft: draft({ state: "dismissed" }) },
        SAM,
        "edit",
        true,
      ).role,
      "edit",
    );
  });
  it("offers only the fields still empty, and counts them in the chip", () => {
    const view = proposalView({
      draft: draft(),
      values: typedCause,
      edits: {},
      media: [recording()],
      viewerId: DANA,
    });
    assert.equal(view?.kind, "ready");
    if (view?.kind !== "ready") return;
    assert.deepEqual(
      view.rows.map((r) => r.label),
      ["Problem", "Remedy", "Parts used", "Follow-up"],
    );
    assert.equal(view.chip, "AI · 4");
    assert.equal(view.chipLabel, "Hum filled 4 fields");
    assert.ok(view.rows.every((r) => r.state === "ai"));
    assert.equal(
      view.rows.find((r) => r.field === "follow_up")?.value,
      "New work order: Replace the coupling guard · Goes to the planner’s queue",
    );
    assert.equal(
      view.rows.find((r) => r.field === "parts_used")?.value,
      "Seal kit × 2",
    );
  });

  it("keeps saved and unproposed fields visible beneath the ready proposal", () => {
    const view = proposalView({
      draft: draft({ proposal: { ...proposal, remedy: null } }),
      values: typedCause,
      edits: {},
      media: [recording()],
      viewerId: DANA,
    });
    if (view?.kind !== "ready") throw new Error("expected a ready proposal");
    const rows = closeOutSummary(
      typedCause,
      closeOutLayout(
        "corrective",
        closeOutRowsView({ rule, closeOut: typedCause, workedMs: 0 }),
      ),
      {},
      view.rows.map((row) => row.field),
    );
    assert.deepEqual(
      rows.map((row) => [row.label, row.value]),
      [
        ["Cause", "Bearing seized"],
        ["Remedy", "Not given"],
      ],
    );
  });

  it("counts every filled field on an empty close-out, and none Hum left blank", () => {
    const view = proposalView({
      draft: draft({ proposal: { ...proposal, cause: null } }),
      values: null,
      edits: {},
      media: [],
      viewerId: DANA,
    });
    assert.equal(view?.kind === "ready" && view.chip, "AI · 4");
  });

  it("marks an edited row and a row left out, which lose the AI mark", () => {
    const view = proposalView({
      draft: draft(),
      values: null,
      edits: {
        remedy: { key: "other", text: "Reseated the seal" },
        follow_up: null,
      },
      media: [],
      viewerId: DANA,
    });
    if (view?.kind !== "ready") throw new Error("not ready");
    const by = Object.fromEntries(view.rows.map((r) => [r.field, r]));
    assert.equal(by.remedy?.state, "edited");
    assert.equal(by.remedy?.value, "Reseated the seal");
    assert.equal(by.follow_up?.state, "left_out");
    assert.equal(by.follow_up?.value, "Left out");
    assert.equal(by.problem?.state, "ai");
  });

  it("maps drafting to the waveform line with the note's real length and matching skeleton rows", () => {
    const view = proposalView({
      draft: draft({ state: "drafting", proposal: null, transcript: null }),
      values: typedCause,
      edits: {},
      media: [recording()],
      viewerId: DANA,
    });
    assert.deepEqual(view, {
      kind: "drafting",
      line: "Drafting from your 0:42 note…",
      skeletons: ["problem", "remedy", "parts_used", "follow_up"],
    });
    const other = proposalView({
      draft: draft({ state: "drafting", proposal: null }),
      values: null,
      edits: {},
      media: [],
      viewerId: SAM,
    });
    assert.equal(
      other?.kind === "drafting" && other.line,
      "Drafting from the note…",
    );
  });

  it("maps failed to Try again words, and hides what AI being off stopped", () => {
    assert.deepEqual(
      proposalView({
        draft: draft({
          state: "failed",
          proposal: null,
          failed_reason: "unreachable",
        }),
        values: null,
        edits: {},
        media: [recording()],
        viewerId: DANA,
      }),
      {
        kind: "failed",
        line: "Hum couldn’t draft from your note. Type the fields, or try again.",
      },
    );
    for (const hidden of [
      draft({ state: "failed", proposal: null, failed_reason: "ai_off" }),
      draft({ state: "dismissed" }),
      draft({ state: "confirmed" }),
      null,
    ])
      assert.equal(
        proposalView({
          draft: hidden,
          values: null,
          edits: {},
          media: [],
          viewerId: DANA,
        }),
        null,
      );
  });

  it("names the spoken language only when it differs, with Show original", () => {
    assert.equal(languageLine("en-US", "en"), null);
    assert.equal(languageLine(null, "en"), null);
    assert.equal(
      languageLine("es", "en"),
      "Spoken in Spanish · fields in English",
    );
    assert.equal(
      languageLine("pt-BR", "de"),
      "Spoken in Portuguese · fields in German",
    );
    const view = proposalView({
      draft: draft({ spoken_language: "es", transcript: "La bomba goteaba." }),
      values: null,
      edits: {},
      media: [],
      viewerId: DANA,
    });
    if (view?.kind !== "ready") throw new Error("not ready");
    assert.equal(view.language, "Spoken in Spanish · fields in English");
    assert.equal(view.more, true);
    assert.equal(view.transcript, "La bomba goteaba.");
  });

  it("cuts a long transcript at a word", () => {
    const long = `${"word ".repeat(60)}end`;
    const cut = transcriptExcerpt(long);
    assert.equal(cut.cut, true);
    assert.ok(cut.text.endsWith("word…"));
    assert.ok([...cut.text].length <= 161);
    assert.deepEqual(transcriptExcerpt(" short  note "), {
      text: "short note",
      cut: false,
    });
  });
});

describe("editing a row", () => {
  it("checks the edited value in Hum's words", () => {
    assert.equal(
      rowEditProblem("follow_up", { title: "  " }, lists),
      closeOutCopy.draft.titleBlank,
    );
    assert.equal(
      rowEditProblem("follow_up", { title: "x".repeat(201) }, null),
      closeOutCopy.draft.titleLong,
    );
    assert.equal(
      rowEditProblem("cause", { key: "other", text: "" }, lists),
      closeOutCopy.otherBlank,
    );
    assert.equal(
      rowEditProblem("parts_used", [{ name: "Seal", quantity: 0 }], lists),
      closeOutCopy.quantity,
    );
    assert.equal(rowEditProblem("parts_used", [], lists), null);
    assert.equal(
      rowEditProblem(
        "remedy",
        { key: "replaced", text: "Replaced part" },
        lists,
      ),
      null,
    );
  });

  it("seeds the editor from the row and drops an edit that is Hum's value again", () => {
    const seed = draftOfCloseOut(
      rowSeed("parts_used", proposal.parts_used),
      () => "r",
    );
    assert.deepEqual(seed.parts, [
      { id: "r", name: "Seal kit", quantity: "2" },
    ]);
    const offer = proposal;
    const edited = withRowEdit({}, offer, "cause", {
      key: "other",
      text: "Seized",
    });
    assert.deepEqual(edited, { cause: { key: "other", text: "Seized" } });
    assert.deepEqual(withRowEdit(edited, offer, "cause", proposal.cause), {});
  });
});

describe("confirming", () => {
  it("sends edits only for rows Hum still offers against what was seen", () => {
    const seen = { ...typedCause };
    const edits = {
      cause: { key: "other", text: "Never offered" },
      remedy: { key: "other", text: "Reseated" },
      follow_up: null,
    };
    assert.deepEqual(offeredEdits(proposal, seen, edits), {
      remedy: { key: "other", text: "Reseated" },
      follow_up: null,
    });
    assert.deepEqual(confirmDraftCommand(proposal, seen, edits), {
      kind: "confirm_draft",
      seen,
      proposal,
      edits: {
        remedy: { key: "other", text: "Reseated" },
        follow_up: null,
      },
    });
  });

  it("confirms in someone's place with the reason (Q8)", () => {
    const seen = emptyValues();
    assert.deepEqual(
      confirmDraftForCommand(proposal, seen, DANA, "other", "  off sick  "),
      {
        kind: "confirm_draft_for",
        seen,
        proposal,
        edits: {},
        for: DANA,
        reason: "other",
        note: "off sick",
      },
    );
    assert.deepEqual(
      confirmDraftForCommand(proposal, seen, DANA, "other", "off sick", true)
        .edits,
      { follow_up: null },
    );
  });
});

function emptyValues(): CloseOutValues {
  return {
    problem: null,
    cause: null,
    remedy: null,
    parts_used: null,
    note: null,
  };
}

function ledger(
  field: CloseOutAiField["field"],
  decision: CloseOutAiField["decision"],
  saved: unknown,
  extra: Partial<CloseOutAiField> = {},
): CloseOutAiField {
  return {
    id: `${field}-${decision}`,
    work_order_id: ORDER,
    field,
    decision,
    ai_value: null,
    saved_value: saved,
    decided_by: DANA,
    decided_by_name: "Dana Reyes",
    decided_for: null,
    decided_for_name: null,
    follow_up_id: null,
    created_at: "2026-12-10T10:00:00.000Z",
    ...extra,
  };
}

describe("after confirming", () => {
  const saved: CloseOutValues = {
    problem: { key: "leaking", text: "Leaking" },
    cause: { key: "other", text: "Seized" },
    remedy: { key: "other", text: "Typed later" },
    parts_used: [{ name: "Seal kit", quantity: 2 }],
    note: null,
  };
  const entries = [
    ledger("problem", "confirmed", saved.problem),
    ledger("cause", "edited", saved.cause),
    ledger("remedy", "confirmed", { key: "replaced", text: "Replaced part" }),
    ledger("parts_used", "confirmed", saved.parts_used, {
      decided_by_name: "Sam Kim",
      decided_for_name: "Dana Reyes",
    }),
  ];

  it("keeps a line under each drafted field that still holds what was saved", () => {
    assert.deepEqual(provenanceLines(saved, entries), {
      problem: "Drafted by Hum · confirmed by Dana Reyes",
      cause: "Drafted by Hum · edited by Dana Reyes",
      parts: "Drafted by Hum · confirmed by Sam Kim for Dana Reyes",
    });
    assert.deepEqual(provenanceLines(saved, undefined), {});
  });

  it("puts the lines on the read-only rows, none on a typed field", () => {
    const rows = closeOutSummary(
      saved,
      closeOutLayout(
        "corrective",
        closeOutRowsView({ rule, closeOut: saved, workedMs: 0 }),
      ),
      provenanceLines(saved, entries),
    );
    assert.deepEqual(
      rows.map((r) => [r.label, r.provenance]),
      [
        ["Problem", "Drafted by Hum · confirmed by Dana Reyes"],
        ["Cause", "Drafted by Hum · edited by Dana Reyes"],
        ["Remedy", null],
        ["Parts used", "Drafted by Hum · confirmed by Sam Kim for Dana Reyes"],
      ],
    );
  });
});

describe("Complete and Close with a pending draft", () => {
  const detail = (d: CloseOutDraft | null, media: Media[] = [recording()]) => ({
    closeout_draft: d,
    media,
  });

  it("is pending while a recording has a live draft, not when dismissed, AI off or no draft", () => {
    assert.equal(webDraftPending(detail(draft({ state: "drafting" }))), true);
    assert.equal(webDraftPending(detail(draft({ state: "failed" }))), true);
    assert.equal(webDraftPending(detail(draft({ state: "dismissed" }))), false);
    assert.equal(
      webDraftPending(
        detail(draft({ state: "failed", failed_reason: "ai_off" })),
      ),
      false,
    );
    assert.equal(webDraftPending(detail(null)), false);
    assert.equal(
      webDraftPending(
        detail(draft(), [recording({ deleted_at: "2026-12-10T10:00:00Z" })]),
      ),
      false,
    );
    assert.equal(draftOpen(detail(draft({ state: "ready" }))), true);
    assert.equal(draftOpen(detail(draft({ state: "confirmed" }))), false);
  });

  it("lets Complete go without the typed fields while Close still waits", () => {
    const pending = closeOutMissing({
      closeOut: null,
      rule,
      workedMs: HOUR,
      draftPending: true,
    });
    assert.equal(pending.complete.ready, true);
    assert.equal(pending.ready, false);
    assert.equal(confirmBeforeComplete(pending), false);
    const check = checkCloseOut({
      draft: draftOfCloseOut(null, () => "r"),
      rule,
      lists,
      workedMs: HOUR,
      workType: "corrective",
      draftPending: true,
    });
    assert.equal(check.summary, null);
    assert.deepEqual(check.errors, {});
    const byHand = checkCloseOut({
      draft: draftOfCloseOut(null, () => "r"),
      rule,
      lists,
      workedMs: HOUR,
      workType: "corrective",
    });
    assert.deepEqual(byHand.fields, ["problem", "cause", "remedy", "parts"]);
  });

  it("still holds Complete for time worked with a draft pending", () => {
    const check = checkCloseOut({
      draft: draftOfCloseOut(null, () => "r"),
      rule,
      lists,
      workedMs: 0,
      workType: "corrective",
      draftPending: true,
    });
    assert.deepEqual(check.fields, ["time"]);
  });

  it("confirms first when everything typed is there, pending or not", () => {
    const full: CloseOut = {
      ...emptyCloseOut(ORDER, SITE),
      problem: { key: "leaking", text: "Leaking" },
      cause: { key: "past_life", text: "Past service life" },
      remedy: { key: "replaced", text: "Replaced part" },
      parts_used: [],
    };
    for (const draftPending of [true, false])
      assert.equal(
        confirmBeforeComplete(
          closeOutMissing({
            closeOut: full,
            rule,
            workedMs: HOUR,
            draftPending,
          }),
        ),
        true,
      );
  });
});

describe("draft refusals and words", () => {
  it("words every draft refusal plainly", () => {
    const codes = [
      "work_order_closeout_draft_missing",
      "work_order_closeout_draft_not_ready",
      "work_order_closeout_draft_changed",
      "work_order_closeout_draft_decided",
      "work_order_closeout_draft_ai_off",
      "work_order_closeout_draft_invalid",
      "work_order_closeout_draft_kept",
      "work_order_closeout_draft_needs_person",
    ] as const;
    const texts = codes.map((error) => refusalText({ error }, "WO-0001", null));
    for (const text of texts)
      assert.notEqual(
        text,
        refusalText({ error: "nope" } as never, "WO-0001", null),
      );
  });
});

describe("proposal edits belong to one visit", () => {
  const original = { viewer: DANA, site: SITE, order: ORDER, draft: draft() };
  for (const [change, next] of Object.entries({
    viewer: { viewer: SAM },
    site: { site: "another site" },
    order: { order: "another order" },
    draft: { draft: draft({ id: "another draft" }) },
    recording: { draft: draft({ source_media_id: "another recording" }) },
    digest: { draft: draft({ source_digest: "def" }) },
    retry: { draft: draft({ attempts: 2 }) },
    version: { draft: draft({ version: 3 }) },
    contents: {
      draft: draft({
        proposal: {
          ...proposal,
          parts_used: [{ name: "Another seal", quantity: 2 }],
        },
      }),
    },
    drafting: { draft: draft({ state: "drafting", proposal: null }) },
    missing: { draft: null },
  })) {
    it(`forgets both committed and open edits across a change of ${change} and back`, () => {
      const page = mount(
        ({ viewer, site, order, draft }) =>
          useProposalEdits(viewer, site, order, draft),
        original,
      );
      const read = () => page.tree() as ReturnType<typeof useProposalEdits>;
      const first = read();
      const edits = { parts_used: [{ name: "Seal kit", quantity: 5 }] };
      first.setEdits(edits);
      first.openRow.current = () => false;
      page.update(structuredClone(original));
      assert.deepEqual(read().edits, edits);
      assert.equal(read().openRow, first.openRow);
      page.update({ ...original, ...next });
      assert.deepEqual(read().edits, {});
      assert.notEqual(read().key, first.key);
      assert.equal(
        read().openRow.guard === first.openRow.guard,
        "draft" in next,
      );
      assert.equal(read().openRow.current, null);
      page.update(original);
      assert.deepEqual(read().edits, {});
      assert.equal(read().openRow.current, null);
      read().setEdits(edits);
      first.setEdits({});
      assert.deepEqual(read().edits, edits);
      page.unmount();
    });
  }
});
