import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  aiAcceptanceRows,
  aiKeptLines,
  aiProposalLines,
  newPmDraft,
  type PmDraftNoneReason,
  type PmDraftView,
  parseAiAcceptance,
  parseLinkedProcedures,
  parsePmAiMarks,
  parsePmDraftCreated,
  parsePmDraftError,
  parsePmDraftList,
  parsePmDraftReply,
  parsePmDraftView,
  pmDraftApproveBody,
  pmDraftApproving,
  pmDraftBanner,
  pmDraftCreateBody,
  pmDraftDocumentPlace,
  pmDraftErrorText,
  pmDraftFirstKey,
  pmDraftNextKey,
  pmDraftNoneReasons,
  pmDraftNoneText,
  pmDraftPartChoice,
  pmDraftQuoteSplit,
  pmDraftSafety,
  pmDraftSaveField,
  pmDraftSections,
  pmDraftSourcePlate,
  pmDraftSubtitle,
  pmDraftValueText,
  pmPartChoice,
  pmSavedProvenance,
  SessionViewError,
  unresolvedPmPartChoices,
} from "../src/index.ts";

const ME = { me: "Priya Nair", online: true };

const step = (title: string, more: object = {}) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
  ...more,
});
const page = (n: number, quote: string, heading = "Maintenance schedule") => ({
  kind: "page",
  page: n,
  heading,
  quote,
});

const PAGE_42 = `Maintenance schedule
Replace the inlet air filter every 3 months or 2,000 running hours, which-
ever comes first.`;

function field(
  key: string,
  state: string,
  ai_value: unknown,
  value: unknown,
  more: object = {},
) {
  return {
    key,
    state,
    ai_value,
    value,
    why: ai_value === null ? null : "the manual says so.",
    source: ai_value === null ? null : page(42, "every 3 months"),
    decided_by_name: null,
    decided_at: null,
    ...more,
  };
}
const by = (name: string) => ({
  decided_by_name: name,
  decided_at: "2026-12-12T10:00:00.000Z",
});

/** A draft from a manual with every field state. */
function draftJson(more: Record<string, unknown> = {}) {
  return {
    id: "d1",
    state: "ready",
    pm_id: null,
    asset: { id: "a1", name: "Air Compressor AC-2", code: "AC-2" },
    start_on: "2027-01-04",
    source: {
      kind: "document",
      document_id: "doc1",
      version_id: "v1",
      title: "Compressor service manual, rev C",
      number: 1,
      file_name: "ac2-manual.pdf",
      pages_read: 84,
      pages_total: 84,
    },
    language: "en",
    requested_by: "p1",
    requested_by_name: "Priya Nair",
    created_at: "2026-12-12T09:00:00.000Z",
    decided_by_name: null,
    decided_at: null,
    reject_reason: null,
    revision: 4,
    fields: [
      field("title", "ai", "Inlet filter service", "Inlet filter service"),
      field("mode", "ai", "fixed", "fixed", {
        source: page(42, "every 3 months", "Maintenance schedule"),
      }),
      field("interval_days", "confirmed", 90, 90, by("Priya Nair")),
      field("lead_days", "no_support", null, null),
      field("estimated_hours", "no_support", null, null),
      field("urgency", "edited", "normal", "high", by("Sam Okafor")),
      field(
        "checklist.1",
        "ai",
        step("Check drive belt tension"),
        step("Check drive belt tension"),
        {
          source: page(44, "belt tension"),
        },
      ),
      field("checklist.2", "cleared", step("Drain the receiver"), null, {
        ...by("Priya Nair"),
        source: page(47, "drain"),
      }),
      field("checklist.3", "no_support", null, null),
      field(
        "checklist.4",
        "added",
        null,
        step("Read the pressure drop", {
          kind: "reading",
          reading_max: 0.5,
          reading_unit: "bar",
        }),
        by("Priya Nair"),
      ),
      field(
        "parts.1",
        "ai",
        { name: "Filter element AF-220", quantity: 1 },
        {
          name: "Filter element AF-220",
          quantity: 1,
        },
      ),
    ],
    counts: { drafted: 7, ai: 4, confirmed: 1, edited: 1, cleared: 1 },
    cited_pages: [{ page: 42, text: PAGE_42 }],
    safety_left_out: [41],
    procedure_id: "proc1",
    procedures: [
      {
        document_id: "proc1",
        title: "Lockout: Air Compressor AC-2",
        asset_id: "a1",
        asset_name: "Air Compressor AC-2",
        pm_id: "pm9",
        pm_title: "Compressor lockout",
        version_id: "pv3",
        number: 3,
        file_name: "lockout-ac2.pdf",
        approved_at: "2026-11-04T15:00:00.000Z",
        approved_by_name: "Grace Mensah",
      },
    ],
    may_decide: true,
    ...more,
  };
}
const draft = (more: Record<string, unknown> = {}): PmDraftView =>
  parsePmDraftView(draftJson(more));

describe("reading what the server sends", () => {
  test("a draft, a reply and a list parse; anything else is refused", () => {
    const view = draft();
    assert.equal(view.fields.length, 11);
    assert.equal(parsePmDraftReply({ draft: draftJson() }).id, "d1");
    assert.throws(() => draft({ state: "waiting" }), SessionViewError);
    assert.throws(() => draft({ revision: -1 }), SessionViewError);
    const bad = draftJson();
    bad.fields[2] = field(
      "interval_days",
      "confirmed",
      90,
      0,
      by("Priya Nair"),
    );
    assert.throws(() => parsePmDraftView(bad), /not a value Hum saves/);
    const unknown = draftJson();
    unknown.fields[0] = field("titles", "ai", "x", "x");
    assert.throws(() => parsePmDraftView(unknown), SessionViewError);

    const list = parsePmDraftList({
      from_documents: true,
      available: false,
      drafts: [
        {
          id: "d1",
          asset: { id: "a1", name: "Air Compressor AC-2", code: "AC-2" },
          title: null,
          source: { kind: "description", text: "quarterly filter check" },
          requested_by_name: "Priya Nair",
          created_at: "2026-12-12T09:00:00.000Z",
          counts: { drafted: 0, ai: 0, confirmed: 0, edited: 0, cleared: 0 },
        },
      ],
    });
    assert.equal(list.available, false);
    assert.equal(list.drafts[0]?.source.kind, "description");
  });

  test("the create answer is a draft or one of its seven reasons", () => {
    assert.equal(parsePmDraftCreated({ draft: draftJson() }).kind, "draft");
    for (const reason of pmDraftNoneReasons)
      assert.deepEqual(parsePmDraftCreated({ draft: null, reason }), {
        kind: "none",
        reason,
      });
    assert.equal(pmDraftNoneReasons.length, 7);
    assert.throws(
      () => parsePmDraftCreated({ draft: null, reason: "document_busy" }),
      SessionViewError,
    );
  });

  test("a refusal keeps its field, problem and index", () => {
    assert.deepEqual(
      parsePmDraftError({
        error: "bad_request",
        field: "checklist",
        problem: "blank",
        index: 2,
      }),
      { error: "bad_request", field: "checklist", problem: "blank", index: 2 },
    );
    assert.equal(parsePmDraftError({ error: "teapot" }), null);
    assert.equal(parsePmDraftError("nope"), null);
  });

  test("the PM detail's marks and linked procedures", () => {
    assert.equal(parsePmAiMarks(null), null);
    assert.equal(parsePmAiMarks(undefined), null);
    assert.throws(
      () =>
        parsePmAiMarks({
          draft_id: "d1",
          approved_by_name: "Priya Nair",
          approved_at: "2026-12-12T10:00:00.000Z",
          fields: [{ key: "title", decision: "kept" }],
        }),
      SessionViewError,
    );
    assert.deepEqual(parseLinkedProcedures(["doc1"]), ["doc1"]);
    assert.deepEqual(parseLinkedProcedures(undefined), []);
  });
});

describe("the review", () => {
  test("each field has one state, with its words and buttons", () => {
    const [schedule, checklist, parts] = pmDraftSections(draft(), ME);
    assert.equal(
      schedule?.note,
      "Asset and start date are yours · Air Compressor AC-2 · starts Mon 4 Jan 2027",
    );
    const row = (key: string) =>
      [schedule, checklist, parts]
        .flatMap((s) => s?.rows ?? [])
        .find((r) => r.key === key);

    const title = row("title");
    assert.equal(title?.state, "ai");
    assert.deepEqual(title?.actions, ["confirm", "edit", "clear"]);
    assert.equal(title?.source?.text, "Page 42 · Maintenance schedule");
    assert.equal(
      title?.source?.textShown,
      "Page 42 · Maintenance schedule · shown on the right",
    );
    assert.equal(title?.why, "Why: the manual says so.");
    assert.ok(title?.state === "ai");
    assert.equal(title.accessibleName, "Title, drafted by Hum, not confirmed");

    const interval = row("interval_days");
    assert.equal(interval?.state, "confirmed");
    assert.equal(interval?.shown, "Every 90 days");
    assert.equal(
      interval?.note,
      "Confirmed by you. Drafted by Hum from page 42.",
    );
    assert.deepEqual(interval?.actions, ["undo"]);

    assert.equal(
      row("urgency")?.note,
      "Edited by Sam Okafor. Hum drafted “Normal” from page 42.",
    );
    assert.equal(
      row("lead_days")?.note,
      "The manual gives no lead time for this job. Hum doesn’t guess.",
    );
    assert.equal(row("lead_days")?.editable, true);
    assert.deepEqual(row("lead_days")?.actions, []);
    const lead = row("lead_days");
    assert.equal(lead?.state === "no_support" && lead.hint, "Type it yourself");
    const hours = row("estimated_hours");
    assert.equal(
      hours?.state === "no_support" && hours.hint,
      "Type it yourself, or leave it empty",
    );
  });

  test("an empty interval says what to do, and stays true when the source gives one", () => {
    const note = (view: PmDraftView) =>
      pmDraftSections(view, ME)
        .flatMap((s) => s.rows)
        .find((r) => r.key === "interval_days")?.note;
    const fields = [field("interval_days", "no_support", null, null)];
    assert.equal(
      note(draft({ fields })),
      "Hum couldn’t verify an interval for this job. Check the manual and enter the interval. Hum doesn’t guess.",
    );
    assert.equal(
      note(
        draft({
          fields,
          source: { kind: "description", text: "Check the drive belt." },
        }),
      ),
      "Hum couldn’t verify an interval for this job. Check your description and enter the interval. Hum doesn’t guess.",
    );
  });

  test("a step or part nobody drafted or kept is left out, and places follow what shows", () => {
    const [, checklist, parts] = pmDraftSections(draft(), ME);
    assert.deepEqual(
      checklist?.rows.map((r) => [r.label, r.state]),
      [
        ["Step 1", "ai"],
        ["Step 2", "cleared"],
        ["Step 3", "added"],
      ],
    );
    assert.equal(checklist?.note, "2 in the PM · 1 cleared");
    assert.equal(checklist?.count, 2);
    assert.equal(
      checklist?.rows[1]?.note,
      "Cleared by you. Not in the PM. Hum drafted it from page 47.",
    );
    assert.equal(
      checklist?.rows[2]?.shown,
      "Read the pressure drop · At most 0.5 bar",
    );
    assert.equal(parts?.rows[0]?.shown, "1 × Filter element AF-220");
  });

  test("offline, or without the build row, a draft is read only", () => {
    for (const view of [draft(), draft({ may_decide: false })]) {
      const online = view.may_decide;
      const rows = pmDraftSections(view, {
        me: "Priya Nair",
        online: !online,
      }).flatMap((s) => s.rows);
      for (const r of rows) {
        assert.deepEqual(r.actions, [], r.key);
        assert.equal(r.editable, false, r.key);
      }
    }
  });

  test("from typed words the notes cite the description", () => {
    const view = draft({
      source: {
        kind: "description",
        text: "Every month, check the drive belt.",
      },
      fields: [
        field("interval_days", "confirmed", 30, 30, {
          ...by("Priya Nair"),
          source: { kind: "description", quote: "Every month" },
        }),
        field("estimated_hours", "no_support", null, null),
      ],
      procedure_id: null,
    });
    const [schedule] = pmDraftSections(view, ME);
    assert.equal(schedule?.rows[0]?.source?.text, "From your description");
    assert.equal(schedule?.rows[0]?.source?.page, null);
    assert.equal(
      schedule?.rows[0]?.note,
      "Confirmed by you. Drafted by Hum from your description.",
    );
    assert.equal(
      schedule?.rows[1]?.note,
      "Your description gives no time for this job. Hum doesn’t guess.",
    );
    assert.equal(
      pmDraftSubtitle(view),
      "Air Compressor AC-2 · drafted from your description",
    );
    assert.equal(
      pmDraftBanner(view).body,
      "They’re a proposal, marked AI. Check each against your words and fix any that’s wrong. Nothing is a PM until you approve.",
    );
    const plate = pmDraftSourcePlate(view, "interval_days", "Priya Nair");
    assert.equal(plate?.title, "Your description");
    assert.equal(
      plate?.context,
      "Typed by you on New PM · showing the words for Interval",
    );
    assert.deepEqual(plate?.marked, {
      before: "",
      quote: "Every month",
      after: ", check the drive belt.",
    });
    assert.equal(
      pmDraftSafety(view, "UTC").note,
      "No procedure is linked. Your description names no lockout or isolation, and Hum never writes a safety step. Pick one of your approved procedures if this job needs one.",
    );
  });

  test("the banner counts, with parts at zero left out", () => {
    const banner = pmDraftBanner(draft());
    assert.equal(banner.chip, "AI · 7");
    assert.equal(banner.title, "Hum drafted 7 fields from the manual");
    assert.equal(banner.titleShort, "Hum drafted 7 fields");
    assert.equal(
      banner.counts,
      "4 still marked AI · 1 confirmed · 1 edited · 1 cleared",
    );
    assert.equal(
      pmDraftBanner(
        draft({
          counts: { drafted: 6, ai: 6, confirmed: 0, edited: 0, cleared: 0 },
        }),
      ).countsShort,
      "6 still marked AI. Nothing is a PM until you approve.",
    );
  });

  test("approving says what it confirms and what is still empty", () => {
    const approving = pmDraftApproving(draft());
    assert.equal(
      approving.line,
      "4 fields still marked AI. Approve and save PM confirms them as you see them, in your name.",
    );
    assert.deepEqual(approving.missing, ["lead_days"]);
    assert.equal(
      approving.missingLine,
      "Lead days is still empty. Fill it in before you approve.",
    );
    assert.equal(approving.filled, false);

    const one = pmDraftApproving(
      draft({
        counts: { drafted: 1, ai: 1, confirmed: 0, edited: 0, cleared: 0 },
      }),
    );
    assert.equal(
      one.line,
      "1 field still marked AI. Approve and save PM confirms it as you see it, in your name.",
    );

    const done = draft({
      fields: [
        field(
          "title",
          "confirmed",
          "Inlet filter service",
          "Inlet filter service",
          by("Priya Nair"),
        ),
        field("interval_days", "edited", 90, 60, by("Priya Nair")),
        field("lead_days", "added", null, 7, by("Priya Nair")),
      ],
      counts: { drafted: 2, ai: 0, confirmed: 1, edited: 1, cleared: 0 },
    });
    assert.deepEqual(pmDraftApproving(done), {
      line: "No field is marked AI. 1 confirmed · 1 edited.",
      missing: [],
      missingLine: null,
      filled: true,
    });

    const empty = pmDraftApproving(
      draft({
        fields: [],
        counts: { drafted: 0, ai: 0, confirmed: 0, edited: 0, cleared: 0 },
      }),
    );
    assert.equal(
      empty.missingLine,
      "Title, Interval and Lead days are still empty. Fill them in before you approve.",
    );
    assert.equal(empty.filled, false);
  });

  test("the source plate shows the page with the quote split out", () => {
    const view = draft();
    assert.equal(pmDraftFirstKey(view), "title");
    const plate = pmDraftSourcePlate(view, "title", "Priya Nair");
    assert.equal(plate?.pageOf, "42 / 84");
    assert.equal(
      plate?.context,
      "Technical document on Air Compressor AC-2 · showing the page for Title",
    );
    assert.equal(plate?.marked?.quote, "every 3 months");
    assert.equal(
      `${plate?.marked?.before}${plate?.marked?.quote}${plate?.marked?.after}`,
      PAGE_42,
    );
    assert.equal(plate?.announce, "Showing page 42 for Title");
    // Hum kept no text for page 44: the plate says where, without a passage.
    const p44 = pmDraftSourcePlate(view, "checklist.1", "Priya Nair");
    assert.equal(p44?.text, null);
    assert.equal(p44?.marked, null);
    assert.equal(pmDraftSourcePlate(view, "lead_days", "Priya Nair"), null);
  });

  test("a quote is found across line breaks, case and typographic marks", () => {
    assert.deepEqual(
      pmDraftQuoteSplit("Check the “belt”\nTension now.", 'the "belt" tension'),
      { before: "Check ", quote: "the “belt”\nTension", after: " now." },
    );
    assert.equal(pmDraftQuoteSplit("Nothing here", "belt"), null);
    assert.equal(pmDraftQuoteSplit("a (b) c", "(b)")?.quote, "(b)");
  });

  test("the safety block quotes the approved procedure's facts, never its text", () => {
    const safety = pmDraftSafety(draft(), "America/Chicago");
    assert.equal(safety.procedure?.title, "Lockout: Air Compressor AC-2");
    assert.equal(safety.version, "Version 3");
    assert.equal(
      safety.note,
      "Your approved procedure, word for word. Approved by Grace Mensah on 4 Nov 2026. Hum linked it because page 41 calls for isolation before service. Hum never writes, shortens or changes a safety step, so there is nothing here to confirm or edit. You can remove the link or pick another approved procedure.",
    );
    const named = pmDraftSafety(
      draft({
        source: {
          kind: "description",
          text: "Lock out the compressor, then swap the filter.",
        },
        procedure_id: null,
      }),
      "UTC",
    );
    assert.equal(
      named.note,
      "No procedure is linked. Pick one of your approved procedures if this job needs one.",
    );
  });

  test("subtitles and document rows show a page count only once it is known", () => {
    assert.equal(
      pmDraftSubtitle(draft()),
      "Air Compressor AC-2 · drafted from “Compressor service manual, rev C”, 84 pages",
    );
    assert.equal(
      pmDraftSubtitle(draft(), true),
      "Air Compressor AC-2 · from “Compressor service manual, rev C”",
    );
    assert.equal(
      pmDraftDocumentPlace({
        on: "asset_type",
        name: "Rotary screw compressor",
        pages: 36,
      }),
      "On the asset type Rotary screw compressor · 36 pages",
    );
    assert.equal(
      pmDraftDocumentPlace({
        on: "asset",
        name: "Air Compressor AC-2",
        pages: null,
      }),
      "On Air Compressor AC-2",
    );
  });

  test("every reason has plain words, and a document Hum can't read offers typed words", () => {
    const seen = new Set<string>();
    for (const reason of pmDraftNoneReasons) {
      const words = pmDraftNoneText(
        reason as PmDraftNoneReason,
        "Dallas Plant 02",
      );
      assert.ok(words.title && words.body, reason);
      seen.add(words.body);
      assert.equal(words.offerWords, reason.startsWith("document_"), reason);
    }
    assert.equal(seen.size, 7);
    assert.equal(
      pmDraftNoneText("ai_off", "Dallas Plant 02").body,
      "Drafting with Hum is off at Dallas Plant 02. Build the PM by hand; everything here works. An Admin can turn it on in Manage › AI settings.",
    );
    assert.deepEqual(pmDraftNoneText("document_no_text", "x"), {
      title: "Hum found nothing it could use in this document",
      body: "The pages are scans Hum couldn’t read. No field is filled. Type the PM yourself, or pick another document.",
      offerWords: true,
    });
    assert.equal(
      pmDraftErrorText({
        error: "bad_request",
        field: "checklist",
        problem: "blank",
        index: 0,
      }),
      null,
    );
    assert.ok(
      pmDraftErrorText({
        error: "pm_draft_changed",
        field: null,
        problem: null,
        index: null,
      }),
    );
  });

  test("value words", () => {
    assert.equal(pmDraftValueText("mode", "floating"), "Floating");
    assert.equal(pmDraftValueText("interval_days", 1), "Every day");
    assert.equal(pmDraftValueText("lead_days", 5), "5 days");
    assert.equal(pmDraftValueText("estimated_hours", 1.5), "1.5 hours");
    assert.equal(pmDraftValueText("urgency", "high"), "High");
    assert.equal(pmDraftValueText("title", null), null);
  });
});

test("requires a decision on a unique part match, preserves its wording and catches inaccessible choices", () => {
  const original = { name: "Filter AF-220", quantity: 2 };
  const item = {
    part_id: "11111111-1111-4111-8111-111111111111",
    part_code: "PRT-0200",
    name: "Intake filter cartridge",
    stock_unit: "each",
  };
  const suggested = {
    status: "matched",
    matched_by: "manufacturer_part_number",
    ...item,
  };
  const withPart = (
    state: string,
    value: unknown,
    match: object | null,
    aiValue: unknown = original,
  ) =>
    parsePmDraftView(
      draftJson({
        fields: [field("parts.1", state, aiValue, value)],
        part_matches: match ? { "parts.1": match } : {},
      }),
    );
  const draft = withPart("ai", original, suggested);
  assert.deepEqual(unresolvedPmPartChoices(draft), ["parts.1"]);
  assert.deepEqual(pmDraftPartChoice(draft, "parts.1"), {
    original: "2 × Filter AF-220",
    quantity: "2",
    linked: null,
    previous: null,
    suggestion: suggested,
    warning: null,
  });
  const chosen = pmPartChoice(item, "2,5");
  assert.deepEqual(chosen, { ...item, quantity: 2.5 });
  assert.equal(pmPartChoice(item, "2.0001"), null);
  const linked = { ...suggested, matched_by: "linked" };
  assert.deepEqual(
    unresolvedPmPartChoices(withPart("edited", chosen, linked)),
    [],
  );
  const changed = { ...linked, stock_unit: "box of 12" };
  const stale = withPart("edited", chosen, changed);
  assert.deepEqual(unresolvedPmPartChoices(stale), ["parts.1"]);
  assert.deepEqual(pmDraftPartChoice(stale, "parts.1"), {
    original: "2 × Filter AF-220",
    quantity: "2.5",
    linked: null,
    previous: chosen,
    suggestion: changed,
    warning:
      "This catalogue item changed. Confirm the current item and quantity.",
  });
  assert.deepEqual(
    unresolvedPmPartChoices(withPart("added", chosen, changed, null)),
    ["parts.1"],
  );
  assert.deepEqual(
    parsePmDraftError({ error: "pm_draft_part_changed", field: "parts.1" }),
    {
      error: "pm_draft_part_changed",
      field: "parts.1",
      index: null,
      problem: null,
    },
  );
  assert.deepEqual(unresolvedPmPartChoices(withPart("edited", chosen, null)), [
    "parts.1",
  ]);
  assert.deepEqual(
    unresolvedPmPartChoices(withPart("ai", chosen, linked, chosen)),
    ["parts.1"],
  );
  assert.deepEqual(
    unresolvedPmPartChoices(withPart("cleared", null, null)),
    [],
  );
});

describe("requests", () => {
  test("Create draft sends what the planner typed, and nothing from a fresh form", () => {
    const fresh = newPmDraft("2027-01-04", "a1");
    assert.deepEqual(pmDraftCreateBody(fresh, { document_id: "doc1" }, fresh), {
      asset_id: "a1",
      document_id: "doc1",
      start_on: "2027-01-04",
    });
    const typed = {
      ...fresh,
      title: " Change the inlet filter ",
      interval_days: "14",
      lead_days: "two",
      estimated_hours: "1,5",
      urgency: "high" as const,
      checklist: [
        step("Wipe the filter housing") as (typeof fresh.checklist)[number],
      ],
      parts: [
        { name: "Hose clamp", quantity: "2" },
        { name: "", quantity: "1" },
      ],
    };
    assert.deepEqual(
      pmDraftCreateBody(
        typed,
        { description: "quarterly filter check" },
        fresh,
      ),
      {
        asset_id: "a1",
        description: "quarterly filter check",
        start_on: "2027-01-04",
        typed: {
          title: "Change the inlet filter",
          interval_days: 14,
          estimated_hours: 1.5,
          urgency: "high",
          checklist: [step("Wipe the filter housing")],
          parts: [{ name: "Hose clamp", quantity: 2 }],
        },
      },
    );
    const item = {
      name: "Hose clamp",
      part_id: "11111111-1111-4111-8111-111111111111",
      part_code: "PRT-0001",
      stock_unit: "each",
    };
    assert.deepEqual(
      pmDraftCreateBody(
        { ...fresh, parts: [{ ...item, quantity: "2" }] },
        { document_id: "d" },
        fresh,
      ).typed,
      { parts: [{ ...item, quantity: 2 }] },
    );
    assert.equal(
      pmDraftCreateBody({ ...fresh, start_on: "" }, { document_id: "d" }, fresh)
        .start_on,
      "2027-01-04",
    );
  });

  test("saving an opened field confirms Hum's value, records an edit, or clears", () => {
    const view = draft();
    assert.deepEqual(pmDraftSaveField(view, "title", "Inlet filter service"), {
      kind: "send",
      body: { revision: 4, field: "title", decision: "confirm" },
    });
    assert.deepEqual(pmDraftSaveField(view, "title", "Inlet filter swap"), {
      kind: "send",
      body: {
        revision: 4,
        field: "title",
        decision: "edit",
        value: "Inlet filter swap",
      },
    });
    assert.deepEqual(pmDraftSaveField(view, "title", ""), {
      kind: "send",
      body: { revision: 4, field: "title", decision: "clear" },
    });
    assert.deepEqual(pmDraftSaveField(view, "lead_days", null), {
      kind: "unchanged",
    });
    assert.deepEqual(pmDraftSaveField(view, "lead_days", 0.5), {
      kind: "invalid",
    });
    // The planner's own step, saved as it was, records nothing.
    assert.deepEqual(
      pmDraftSaveField(
        view,
        "checklist.4",
        step("Read the pressure drop", {
          kind: "reading",
          reading_max: 0.5,
          reading_unit: "bar",
        }),
      ),
      { kind: "unchanged" },
    );
    assert.equal(pmDraftNextKey(view, "checklist"), "checklist.5");
    assert.equal(pmDraftNextKey(view, "parts"), "parts.2");
  });

  test("Approve carries the planner's own fields beside the draft", () => {
    assert.deepEqual(
      pmDraftApproveBody(draft(), {
        start_on: "",
        sub_type_id: "st1",
        default_crew_id: "",
        tolerance_share: 0.3,
      }),
      {
        revision: 4,
        procedure_id: "proc1",
        start_on: "2027-01-04",
        sub_type_id: "st1",
        default_crew_id: null,
        tolerance_share: 0.3,
      },
    );
  });
});

describe("the saved PM", () => {
  const filter = { name: "Filter element AF-220", quantity: 1 };
  const belt = step("Check drive belt tension");
  const own = step("Wipe the housing");
  const marks = parsePmAiMarks({
    draft_id: "d1",
    approved_by_name: "Priya Nair",
    approved_at: "2026-12-12T23:30:00.000Z",
    fields: [
      {
        key: "interval_days",
        decision: "confirmed",
        decided_by_name: "Priya Nair",
        source: page(42, "every 3 months"),
        ai_value: 90,
        saved_value: 90,
        current: true,
      },
      {
        key: "lead_days",
        decision: "edited",
        decided_by_name: "Priya Nair",
        source: page(42, "every 3 months"),
        ai_value: 7,
        saved_value: 5,
        current: false,
      },
      {
        key: "title",
        decision: "edited",
        decided_by_name: "Priya Nair",
        source: null,
        ai_value: null,
        saved_value: "Inlet filter",
        current: true,
      },
      {
        key: "checklist.1",
        decision: "confirmed",
        decided_by_name: "Priya Nair",
        source: page(44, "belt"),
        ai_value: belt,
        saved_value: belt,
        current: true,
      },
      {
        key: "checklist.2",
        decision: "cleared",
        decided_by_name: "Priya Nair",
        source: page(47, "drain"),
        ai_value: step("Drain the receiver"),
        saved_value: null,
        current: false,
      },
      {
        key: "parts.1",
        decision: "edited",
        decided_by_name: "Priya Nair",
        source: page(44, "filter"),
        ai_value: { name: "Filter element AF-220", quantity: 2 },
        saved_value: filter,
        current: true,
      },
    ],
  });
  assert.ok(marks);

  test("plate, row notes and the cleared foot; a field changed later loses its note", () => {
    const saved = pmSavedProvenance(
      marks,
      { checklist: [own, belt], parts: [filter] },
      "America/Chicago",
    );
    assert.equal(
      saved.plate,
      "4 fields drafted by Hum · 2 confirmed, 2 edited by Priya Nair on 12 Dec 2026",
    );
    assert.deepEqual(saved.plan, {
      interval_days: "Drafted by Hum · confirmed by Priya Nair · page 42",
      title: "Typed by Priya Nair",
    });
    assert.deepEqual(saved.checklist, [
      null,
      "Drafted by Hum · confirmed by Priya Nair · page 44",
    ]);
    assert.deepEqual(saved.parts, [
      "Drafted by Hum · edited by Priya Nair · page 44",
    ]);
    assert.equal(saved.procedure, "Your approved procedure · not drafted");
    assert.equal(
      saved.foot,
      "The step Hum drafted from page 47 was cleared and is not in this PM. The audit trail keeps what was confirmed, edited and cleared, and by whom.",
    );
  });
});

describe("how often drafts are kept", () => {
  test("the line rounds the percent and leaves zeros out", () => {
    assert.deepEqual(
      aiKeptLines({
        days: 90,
        drafted: 22,
        confirmed: 14,
        edited: 6,
        cleared: 2,
      }),
      {
        line: "14 of 22 drafted fields confirmed unchanged · 64%",
        detail: "Last 90 days · 6 edited · 2 cleared",
      },
    );
    assert.deepEqual(
      aiKeptLines({
        days: 90,
        drafted: 3,
        confirmed: 3,
        edited: 0,
        cleared: 0,
      }),
      {
        line: "3 of 3 drafted fields confirmed unchanged · 100%",
        detail: "Last 90 days",
      },
    );
    assert.deepEqual(
      aiKeptLines({
        days: 90,
        drafted: 0,
        confirmed: 0,
        edited: 0,
        cleared: 0,
      }),
      { line: "Nothing decided in the last 90 days", detail: null },
    );
  });

  test("proposals count as approved unchanged or dismissed (#526)", () => {
    assert.deepEqual(aiProposalLines({ days: 90, approved: 3, dismissed: 2 }), {
      line: "3 of 5 proposals approved unchanged · 60%",
      detail: "Last 90 days · 2 dismissed",
    });
    assert.deepEqual(aiProposalLines({ days: 90, approved: 1, dismissed: 0 }), {
      line: "1 of 1 proposal approved unchanged · 100%",
      detail: "Last 90 days",
    });
    assert.deepEqual(aiProposalLines({ days: 90, approved: 0, dismissed: 0 }), {
      line: "Nothing decided in the last 90 days",
      detail: null,
    });
  });

  test("the `PM interval proposals` row, and none from an older server", () => {
    const feature = { feature: "pm_interval_proposals", on: true, kept: null };
    const proposals = { days: 90, approved: 3, dismissed: 2 };
    const read = (more: object) =>
      aiAcceptanceRows(
        parseAiAcceptance({ features: [{ ...feature, ...more }] }),
      );
    assert.deepEqual(read({ proposals }), [
      {
        feature: "pm_interval_proposals",
        label: "PM interval proposals",
        where: "Proposal card on the PM page",
        state: "On",
        kept: {
          line: "3 of 5 proposals approved unchanged · 60%",
          detail: "Last 90 days · 2 dismissed",
        },
      },
    ]);
    assert.equal(read({})[0]?.kept, null);
    for (const bad of [
      null,
      { ...proposals, approved: 1.5 },
      { ...proposals, dismissed: -1 },
      { days: 90, approved: 3 },
    ])
      assert.throws(() => read({ proposals: bad }), SessionViewError);
  });

  test("a Manager's rows say On or Off as text", () => {
    const rows = aiAcceptanceRows(
      parseAiAcceptance({
        features: [
          {
            feature: "pm_drafts",
            on: true,
            kept: { days: 90, drafted: 0, confirmed: 0, edited: 0, cleared: 0 },
          },
          { feature: "structured_close_out", on: false, kept: null },
        ],
      }),
    );
    assert.deepEqual(
      rows.map((r) => [r.state, r.where, r.kept?.line ?? null]),
      [
        [
          "On",
          "Draft with Hum on New PM",
          "Nothing decided in the last 90 days",
        ],
        ["Off", null, null],
      ],
    );
    assert.throws(
      () =>
        parseAiAcceptance({
          features: [{ feature: "tea", on: true, kept: null }],
        }),
      SessionViewError,
    );
  });
});
