import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_PM_DESCRIPTION,
  newPmDraft,
  type PmDraftError,
  parsePmDraftView,
} from "@hum/session";
import {
  noPick,
  pagesRead,
  pickDocument,
  pickSource,
  pickWords,
  pmDraftApproveForm,
  pmDraftControlText,
  pmDraftControlValue,
  pmDraftDocumentRows,
  pmDraftFailure,
  pmDraftRefusal,
  pmDraftRefusedKey,
  wordsTooLong,
} from "../src/pms/pm-drafts/pm-drafts-model.ts";

const step = (title: string) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
});
const page = { kind: "page", page: 42, heading: "Schedule", quote: "3 months" };
const field = (key: string, state: string, ai: unknown, value: unknown) => ({
  key,
  state,
  ai_value: ai,
  value,
  why: ai === null ? null : "the manual says so.",
  source: ai === null ? null : page,
  decided_by_name: state === "ai" || state === "no_support" ? null : "Ana Ruiz",
  decided_at:
    state === "ai" || state === "no_support"
      ? null
      : "2026-12-12T10:00:00.000Z",
});

const view = parsePmDraftView({
  id: "d1",
  state: "ready",
  pm_id: null,
  asset: { id: "a1", name: "Air Compressor AC-2", code: "AC-2" },
  start_on: "2027-01-04",
  source: { kind: "description", text: "quarterly filter check" },
  language: "en",
  requested_by: "p1",
  requested_by_name: "Ana Ruiz",
  created_at: "2026-12-12T09:00:00.000Z",
  decided_by_name: null,
  decided_at: null,
  reject_reason: null,
  revision: 2,
  fields: [
    field("title", "ai", "Inlet filter service", "Inlet filter service"),
    field("mode", "ai", "fixed", "fixed"),
    field("interval_days", "ai", 90, 90),
    field("lead_days", "no_support", null, null),
    field("estimated_hours", "no_support", null, null),
    field("urgency", "ai", "normal", "normal"),
    field("checklist.1", "ai", step("Check the belt"), step("Check the belt")),
    field("checklist.2", "cleared", step("Drain the receiver"), null),
    field(
      "checklist.3",
      "ai",
      step("Clean the cooler"),
      step("Clean the cooler"),
    ),
    field(
      "parts.1",
      "ai",
      { name: "Filter", quantity: 1 },
      { name: "Filter", quantity: 1 },
    ),
  ],
  counts: { drafted: 8, ai: 7, confirmed: 0, edited: 0, cleared: 1 },
  cited_pages: [],
  safety_left_out: [],
  procedure_id: null,
  procedures: [],
  may_decide: true,
});

const refusal = (more: Partial<PmDraftError>): PmDraftError => ({
  error: "bad_request",
  field: null,
  problem: null,
  index: null,
  ...more,
});

describe("choosing what Hum drafts from", () => {
  it("keeps one source: a document clears the words, words clear the document", () => {
    const picked = pickDocument("doc1");
    assert.deepEqual(picked, { document: "doc1", words: "" });
    assert.deepEqual(pickWords(picked, "belt check"), {
      document: null,
      words: "belt check",
    });
    // Blank words leave the document chosen.
    assert.deepEqual(pickWords(picked, "  "), {
      document: "doc1",
      words: "  ",
    });
  });

  it("sends a document, or trimmed words within the limit, or nothing", () => {
    assert.equal(pickSource(noPick), null);
    assert.deepEqual(pickSource(pickDocument("doc1")), { document_id: "doc1" });
    assert.deepEqual(pickSource(pickWords(noPick, "  belt check ")), {
      description: "belt check",
    });
    const long = pickWords(noPick, "x".repeat(MAX_PM_DESCRIPTION + 1));
    assert.equal(wordsTooLong(long), true);
    assert.equal(pickSource(long), null);
    const most = pickWords(noPick, "x".repeat(MAX_PM_DESCRIPTION));
    assert.equal(wordsTooLong(most), false);
  });
});

describe("the documents Hum can draft from", () => {
  const doc = (id: string, title: string, owner: string, archived = false) => ({
    id,
    title,
    owner: { kind: "asset", id: "o1", name: owner },
    archived_at: archived ? "2026-12-01T00:00:00.000Z" : null,
  });
  const documents = {
    groups: [
      {
        source: "asset",
        documents: [
          doc("doc1", "Service manual, rev C", "Air Compressor AC-2"),
          doc("old", "Old manual", "Air Compressor AC-2", true),
        ],
      },
      { source: "parent", documents: [doc("doc2", "Line manual", "Line 1")] },
      {
        source: "asset_type",
        documents: [
          doc("doc3", "Maintenance guide", "Rotary screw compressor"),
        ],
      },
      { source: "location", documents: [doc("doc4", "Floor plan", "Hall B")] },
    ],
  } as unknown as Parameters<typeof pmDraftDocumentRows>[0];

  it("lists the asset's and its type's, not archived, with pages only once read", () => {
    const read = pagesRead([
      {
        source: {
          kind: "document",
          document_id: "doc1",
          version_id: "v1",
          title: "Service manual, rev C",
          number: 1,
          file_name: "manual.pdf",
          pages_read: 84,
          pages_total: 84,
        },
      },
      { source: { kind: "description", text: "belt check" } },
    ]);
    assert.deepEqual([...read], [["doc1", 84]]);
    assert.deepEqual(pmDraftDocumentRows(documents, read), [
      {
        id: "doc1",
        title: "Service manual, rev C",
        place: "On Air Compressor AC-2 · 84 pages",
        pages: 84,
      },
      {
        id: "doc3",
        title: "Maintenance guide",
        place: "On the asset type Rotary screw compressor",
        pages: null,
      },
    ]);
  });
});

describe("a field's control", () => {
  it("shows a step's title and a part's name and quantity", () => {
    assert.deepEqual(
      pmDraftControlText("checklist.1", step("Check the belt")),
      {
        text: "Check the belt",
        quantity: "",
      },
    );
    assert.deepEqual(
      pmDraftControlText("parts.1", { name: "Filter", quantity: 2 }),
      { text: "Filter", quantity: "2" },
    );
    assert.deepEqual(pmDraftControlText("interval_days", 90), {
      text: "90",
      quantity: "",
    });
    assert.deepEqual(pmDraftControlText("lead_days", null), {
      text: "",
      quantity: "",
    });
  });

  it("saves typed text as the field's value; empty clears", () => {
    const none = { text: "", quantity: "" };
    assert.equal(pmDraftControlValue("title", none, "x"), "");
    assert.equal(
      pmDraftControlValue("interval_days", { text: " 60 ", quantity: "" }, 90),
      60,
    );
    // Not a whole number: passed through so the save reads it as invalid.
    assert.equal(
      pmDraftControlValue("interval_days", { text: "6o", quantity: "" }, 90),
      "6o",
    );
    assert.deepEqual(
      pmDraftControlValue("parts.1", { text: "Belt", quantity: "1,5" }, null),
      { name: "Belt", quantity: 1.5 },
    );
    assert.ok(
      Number.isNaN(
        (
          pmDraftControlValue(
            "parts.1",
            { text: "Belt", quantity: "" },
            null,
          ) as {
            quantity: number;
          }
        ).quantity,
      ),
    );
    // A step keeps its kind and limits; only the title changes.
    const reading = {
      ...step("Read the drop"),
      kind: "reading",
      reading_max: 50,
    };
    assert.deepEqual(
      pmDraftControlValue(
        "checklist.1",
        { text: "Read the pressure drop", quantity: "" },
        reading,
      ),
      { ...reading, title: "Read the pressure drop" },
    );
  });
});

describe("approving with the form's own fields", () => {
  it("carries start date, sub type and crew, and a PM tolerance only when allowed", () => {
    const form = {
      ...newPmDraft("2027-01-04", "a1"),
      sub_type_id: "st1",
      default_crew_id: "c1",
      tolerance: "pm" as const,
      tolerance_percent: "10",
    };
    assert.deepEqual(pmDraftApproveForm(form, true), {
      sub_type_id: "st1",
      default_crew_id: "c1",
      start_on: "2027-01-04",
      tolerance_share: 0.1,
    });
    assert.deepEqual(pmDraftApproveForm(form, false), {
      sub_type_id: "st1",
      default_crew_id: "c1",
      start_on: "2027-01-04",
    });
  });
});

describe("answering a failed request", () => {
  it("tells offline, signed out, a server failure and a refusal apart", () => {
    assert.deepEqual(pmDraftFailure({ error: "no_connection" }), {
      kind: "offline",
    });
    assert.deepEqual(pmDraftFailure({ error: "server_error", status: 401 }), {
      kind: "signed_out",
    });
    assert.deepEqual(pmDraftFailure({ error: "server_error", status: 502 }), {
      kind: "failed",
    });
    const refused = refusal({ error: "role_refused" });
    assert.deepEqual(pmDraftFailure(refused), {
      kind: "refused",
      error: refused,
    });
  });

  it("reloads a changed draft, leaves a gone one and shows a field at its row", () => {
    assert.equal(
      pmDraftRefusal(refusal({ error: "pm_draft_changed" })),
      "reload",
    );
    assert.equal(
      pmDraftRefusal(refusal({ error: "pm_draft_decided" })),
      "decided",
    );
    assert.equal(pmDraftRefusal(refusal({ error: "role_refused" })), "gone");
    assert.equal(pmDraftRefusal(refusal({ error: "not_found" })), "gone");
    assert.equal(pmDraftRefusal(refusal({ field: "title" })), "field");
    assert.equal(pmDraftRefusal(refusal({})), "other");
    assert.equal(
      pmDraftRefusal(refusal({ error: "pm_procedure_unapproved" })),
      "other",
    );
  });

  it("finds the row of a refused field, counting only what approving keeps", () => {
    assert.equal(
      pmDraftRefusedKey(view, refusal({ field: "interval_days" })),
      "interval_days",
    );
    // Step 2 was cleared, so the second step the PM keeps is checklist.3.
    assert.equal(
      pmDraftRefusedKey(view, refusal({ field: "checklist", index: 1 })),
      "checklist.3",
    );
    assert.equal(
      pmDraftRefusedKey(view, refusal({ field: "parts", index: 0 })),
      "parts.1",
    );
    assert.equal(
      pmDraftRefusedKey(view, refusal({ field: "checklist", index: 5 })),
      null,
    );
    // The form's own fields have no row in the draft.
    assert.equal(pmDraftRefusedKey(view, refusal({ field: "start_on" })), null);
    assert.equal(pmDraftRefusedKey(view, refusal({})), null);
  });
});
