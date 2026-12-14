import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetDocuments,
  type DocumentSummary,
  type Pm,
  type PmDraftView,
  parsePmDraftCreated,
  parsePmDraftList,
  parsePmDraftView,
  pmDraftErrorText,
} from "@hum/session";
import { aiAcceptanceApi } from "../src/ai/api.ts";
import { parsePmDetail } from "../src/pms/api.ts";
import { parsePmDraftsError, pmDraftsApi } from "../src/pms/drafts/api.ts";
import { draftsCopy } from "../src/pms/drafts/copy.ts";
import {
  actionName,
  approveOutcome,
  createOutcome,
  editedValue,
  fieldEdit,
  popPage,
  pushPage,
  refusedKey,
  reviewRefusal,
  sourceBody,
  technicalDocuments,
  toleranceOf,
} from "../src/pms/drafts/model.ts";

// Hum's PM drafts on the phone (#525): the calls, and what each answer does.

const SERVER = "https://hum.example.test";
const SITE = "00000000-0000-4000-8000-000000000525";
const ASSET = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e525";
const DRAFT = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f525";
const MANUAL = "3d4e5f60-7182-4930-a4b5-c6d7e8f90525";
const PROCEDURE = "4e5f6071-8293-4a41-b5c6-d7e8f9010525";
const PM_ID = "5f607182-93a4-4b52-86d7-e8f901120525";

const step = (title: string) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
});
const cited = { kind: "page", page: 42, heading: "Service", quote: "monthly" };

function field(key: string, state: string, ai_value: unknown, value: unknown) {
  const decided = state === "confirmed" || state === "cleared";
  return {
    key,
    state,
    ai_value,
    value,
    why: ai_value === null ? null : "the manual says so.",
    source: ai_value === null ? null : cited,
    decided_by_name: decided ? "Sample Planner" : null,
    decided_at: decided ? "2026-12-12T10:00:00.000Z" : null,
  };
}

const documentSource = {
  kind: "document",
  document_id: MANUAL,
  version_id: "v1",
  title: "Sample pump manual",
  number: 1,
  file_name: "pump-manual.pdf",
  pages_read: 84,
  pages_total: 84,
};

function draftJson() {
  return {
    id: DRAFT,
    state: "ready",
    pm_id: null,
    asset: { id: ASSET, name: "Sample Pump P-1", code: "P-1" },
    start_on: "2027-01-04",
    source: documentSource,
    language: "en",
    requested_by: "p1",
    requested_by_name: "Sample Planner",
    created_at: "2026-12-12T09:00:00.000Z",
    decided_by_name: null,
    decided_at: null,
    reject_reason: null,
    revision: 3,
    fields: [
      field("title", "ai", "Seal check", "Seal check"),
      field("mode", "ai", "fixed", "fixed"),
      field("interval_days", "confirmed", 30, 30),
      field("lead_days", "no_support", null, null),
      field("estimated_hours", "no_support", null, null),
      field("urgency", "ai", "normal", "normal"),
      field(
        "checklist.1",
        "ai",
        step("Check the seal"),
        step("Check the seal"),
      ),
      field("checklist.2", "cleared", step("Drain the casing"), null),
      field(
        "checklist.3",
        "ai",
        step("Wipe the guard"),
        step("Wipe the guard"),
      ),
      field(
        "parts.1",
        "ai",
        { name: "Seal kit SK-4", quantity: 1 },
        { name: "Seal kit SK-4", quantity: 1 },
      ),
    ],
    counts: { drafted: 6, ai: 5, confirmed: 1, edited: 0, cleared: 1 },
    cited_pages: [{ page: 42, text: "Service\nCheck the seal monthly." }],
    safety_left_out: [],
    procedure_id: null,
    procedures: [],
    may_decide: true,
  };
}
const view: PmDraftView = parsePmDraftView(draftJson());
// A draft refusal that names no field.
const unplaced = { field: null, problem: null, index: null };

const pm: Pm = {
  id: PM_ID,
  site_id: SITE,
  code: "PM-0525",
  asset_id: ASSET,
  title: "Seal check",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 30,
  start_on: "2027-01-04",
  lead_days: 5,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2027-01-04",
  cycle_index: 0,
  version: 1,
  group_key: null,
};
const marks = {
  draft_id: DRAFT,
  approved_by_name: "Sample Planner",
  approved_at: "2026-12-12T11:00:00.000Z",
  fields: [
    {
      key: "interval_days",
      decision: "confirmed",
      decided_by_name: "Sample Planner",
      source: cited,
      ai_value: 30,
      saved_value: 30,
      current: true,
    },
  ],
};

type Sent = { url: string; method: string; auth: string | null; body: unknown };

function recording(answer: (url: string) => Response) {
  const sent: Sent[] = [];
  const options = {
    fetch: async (url: string, init: RequestInit) => {
      sent.push({
        url: url.replace(SERVER, ""),
        method: init.method ?? "GET",
        auth: new Headers(init.headers).get("authorization"),
        body: typeof init.body === "string" ? JSON.parse(init.body) : null,
      });
      return answer(url);
    },
  };
  return { api: pmDraftsApi(SERVER, "fixture-token", SITE, options), sent };
}

describe("the drafts calls", () => {
  const base = `/api/sites/${SITE}/pm-drafts`;

  it("each call goes to its path with the phone's bearer token", async () => {
    const { api, sent } = recording((url) => {
      if (url.endsWith("/approve"))
        return Response.json({ pm, outcomes: [], ai_drafted: marks });
      if (url.endsWith("/pm-drafts"))
        return Response.json(
          sent.at(-1)?.method === "POST"
            ? { draft: draftJson() }
            : { from_documents: true, available: true, drafts: [] },
        );
      return Response.json({ draft: draftJson() });
    });
    const list = await api.list();
    assert.deepEqual(list, {
      kind: "ok",
      value: { from_documents: true, available: true, drafts: [] },
    });
    const created = await api.create({ asset_id: ASSET, document_id: MANUAL });
    assert.equal(created.kind === "ok" && created.value.kind, "draft");
    await api.detail(DRAFT);
    await api.decide(DRAFT, {
      revision: 3,
      field: "title",
      decision: "confirm",
    });
    const approved = await api.approve(DRAFT, { revision: 4 });
    assert.equal(
      approved.kind === "ok" && approved.value.ai_drafted?.draft_id,
      DRAFT,
    );
    await api.reject(DRAFT, { revision: 4, reason: "Wrong pump" });
    assert.deepEqual(
      sent.map((s) => [s.method, s.url, s.body]),
      [
        ["GET", base, null],
        ["POST", base, { asset_id: ASSET, document_id: MANUAL }],
        ["GET", `${base}/${DRAFT}`, null],
        [
          "POST",
          `${base}/${DRAFT}/fields`,
          { revision: 3, field: "title", decision: "confirm" },
        ],
        ["POST", `${base}/${DRAFT}/approve`, { revision: 4 }],
        [
          "POST",
          `${base}/${DRAFT}/reject`,
          { revision: 4, reason: "Wrong pump" },
        ],
      ],
    );
    assert.ok(sent.every((s) => s.auth === "Bearer fixture-token"));
  });

  it("Stop aborts the create call, which answers unreachable", async () => {
    const api = pmDraftsApi(SERVER, "fixture-token", SITE, {
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    });
    const stop = new AbortController();
    const answer = api.create({ asset_id: ASSET }, stop.signal);
    stop.abort();
    assert.deepEqual(await answer, { kind: "unreachable" });
  });

  it("a refusal keeps its error; a server fault is unreachable", async () => {
    const refused = recording(() =>
      Response.json({ error: "role_refused" }, { status: 403 }),
    );
    assert.deepEqual(await refused.api.detail(DRAFT), {
      kind: "refused",
      error: { error: "role_refused", ...unplaced },
    });
    const broken = recording(() =>
      Response.json({ error: "role_refused" }, { status: 500 }),
    );
    assert.deepEqual(await broken.api.list(), { kind: "unreachable" });
  });

  it("reads sign-outs and draft errors, and nothing else", () => {
    assert.deepEqual(parsePmDraftsError({ error: "signed_out" }), {
      error: "signed_out",
    });
    assert.deepEqual(parsePmDraftsError({ error: "session_ended" }), {
      error: "session_ended",
    });
    assert.deepEqual(parsePmDraftsError({ error: "pm_draft_changed" }), {
      error: "pm_draft_changed",
      ...unplaced,
    });
    assert.equal(parsePmDraftsError({ error: "teapot" }), null);
    assert.equal(parsePmDraftsError("nope"), null);
  });

  it("a Manager's acceptance lines come from /ai-acceptance", async () => {
    const sent: string[] = [];
    const read = aiAcceptanceApi(SERVER, "fixture-token", {
      fetch: async (url) => {
        sent.push(url.replace(SERVER, ""));
        return Response.json({
          features: [
            { feature: "structured_close_out", on: false, kept: null },
          ],
        });
      },
    });
    const answer = await read(SITE);
    assert.equal(answer.kind, "ok");
    assert.deepEqual(sent, [`/api/sites/${SITE}/ai-acceptance`]);
  });
});

describe("the PM detail's AI marks", () => {
  it("parses the marks and the linked procedures", () => {
    const detail = parsePmDetail({
      pm,
      outcomes: [],
      ai_drafted: marks,
      linked_procedures: [PROCEDURE],
    });
    assert.equal(detail.ai_drafted?.fields[0]?.key, "interval_days");
    assert.deepEqual(detail.linked_procedures, [PROCEDURE]);
  });

  it("a hand-built PM, or marks it can't read, shows no provenance", () => {
    const plain = parsePmDetail({ pm, outcomes: [] });
    assert.equal(plain.ai_drafted, null);
    assert.deepEqual(plain.linked_procedures, []);
    const odd = parsePmDetail({
      pm,
      outcomes: [],
      ai_drafted: { draft_id: DRAFT, fields: [{ key: "title" }] },
      linked_procedures: "nope",
    });
    assert.equal(odd.ai_drafted, null);
    assert.deepEqual(odd.linked_procedures, []);
  });
});

function summary(id: string, title: string, owner: string, archived = false) {
  return {
    id,
    title,
    owner: { kind: "asset", id: ASSET, name: owner },
    newest: {
      id: `${id}-v1`,
      number: 1,
      file_name: "file.pdf",
      mime_type: "application/pdf",
      byte_size: 1000,
      verified_at: "2026-11-01T00:00:00.000Z",
      created_by_name: "Sample Planner",
      digest: "00",
      part_size: 1000,
    },
    open_notes: null,
    archived_at: archived ? "2026-11-02T00:00:00.000Z" : null,
    keep_on_phones: false,
  } satisfies DocumentSummary;
}

describe("the source page", () => {
  it("lists the asset's and its type's live documents, pages once read", () => {
    const documents: AssetDocuments = {
      groups: [
        {
          source: "asset",
          documents: [
            summary(MANUAL, "Sample pump manual", "Sample Pump P-1"),
            summary("old", "Old manual", "Sample Pump P-1", true),
          ],
        },
        {
          source: "parent",
          documents: [summary("skid", "Skid manual", "Sample Skid")],
        },
        {
          source: "asset_type",
          documents: [summary("type", "Pump guide", "Centrifugal pump")],
        },
        {
          source: "location",
          documents: [summary("room", "Room map", "Pump room")],
        },
      ],
      count: 5,
      powers: { open: true, edit: false } as AssetDocuments["powers"],
      max_file_bytes: 1000,
    };
    const list = parsePmDraftList({
      from_documents: true,
      available: true,
      drafts: [
        {
          id: DRAFT,
          asset: { id: ASSET, name: "Sample Pump P-1", code: "P-1" },
          title: "Seal check",
          source: documentSource,
          requested_by_name: "Sample Planner",
          created_at: "2026-12-12T09:00:00.000Z",
          counts: { drafted: 6, ai: 5, confirmed: 1, edited: 0, cleared: 1 },
        },
      ],
    });
    assert.deepEqual(technicalDocuments(documents, list), [
      {
        id: MANUAL,
        title: "Sample pump manual",
        pages: 84,
        place: "On Sample Pump P-1 · 84 pages",
      },
      {
        id: "type",
        title: "Pump guide",
        pages: null,
        place: "On the asset type Centrifugal pump",
      },
    ]);
    assert.equal(technicalDocuments(documents, null)[0]?.pages, null);
  });

  it("sends one document or the trimmed words, never blank words", () => {
    assert.deepEqual(sourceBody({ kind: "document", id: MANUAL }), {
      document_id: MANUAL,
    });
    assert.deepEqual(sourceBody({ kind: "words", text: "  monthly seal " }), {
      description: "monthly seal",
    });
    assert.equal(sourceBody({ kind: "words", text: "   " }), null);
    assert.equal(sourceBody(null), null);
  });
});

describe("what a Create draft answer does", () => {
  const refused = (error: string) =>
    ({ kind: "refused", error: parsePmDraftsError({ error }) }) as never;

  it("a draft opens the review; a reason says why there is none", () => {
    const draft = parsePmDraftCreated({ draft: draftJson() });
    assert.equal(
      createOutcome({ kind: "ok", value: draft }, false).kind,
      "review",
    );
    const none = parsePmDraftCreated({ draft: null, reason: "ai_off" });
    assert.deepEqual(createOutcome({ kind: "ok", value: none }, false), {
      kind: "none",
      reason: "ai_off",
    });
  });

  it("Stop leaves the form as it was, whatever came back", () => {
    const draft = parsePmDraftCreated({ draft: draftJson() });
    assert.deepEqual(createOutcome({ kind: "ok", value: draft }, true), {
      kind: "idle",
    });
    assert.deepEqual(createOutcome({ kind: "unreachable" }, true), {
      kind: "idle",
    });
  });

  it("failures offer Try again; a lost role or asset closes the offer", () => {
    assert.deepEqual(createOutcome({ kind: "unreachable" }, false), {
      kind: "failed",
      message: null,
    });
    assert.deepEqual(createOutcome(refused("signed_out"), false), {
      kind: "lost",
      error: "signed_out",
    });
    assert.deepEqual(createOutcome(refused("role_refused"), false), {
      kind: "gone",
      message: draftsCopy.notAllowed,
    });
    assert.deepEqual(createOutcome(refused("pm_asset_retired"), false), {
      kind: "gone",
      message: pmDraftErrorText({ error: "pm_asset_retired", ...unplaced }),
    });
    assert.equal(
      createOutcome(refused("pm_draft_changed"), false).kind,
      "failed",
    );
  });
});

describe("what a refusal on the review does", () => {
  const refused = (body: object) => {
    const error = parsePmDraftsError(body);
    assert.ok(error);
    return { kind: "refused" as const, error };
  };

  it("names the row a PM save refused, skipping cleared steps", () => {
    assert.equal(refusedKey(view, "checklist", 1), "checklist.3");
    assert.equal(refusedKey(view, "checklist", null), null);
    assert.equal(refusedKey(view, "parts", 0), "parts.1");
    assert.equal(refusedKey(view, "interval_days", null), "interval_days");
    assert.equal(refusedKey(view, "sub_type_id", null), null);
  });

  it("each refusal reloads, closes, or marks a row", () => {
    assert.deepEqual(reviewRefusal({ kind: "unreachable" }, view), {
      kind: "note",
      message: draftsCopy.unreachable,
      reload: false,
    });
    assert.deepEqual(reviewRefusal(refused({ error: "session_ended" }), view), {
      kind: "lost",
      error: "session_ended",
    });
    assert.equal(
      reviewRefusal(refused({ error: "role_refused" }), view).kind,
      "gone",
    );
    assert.deepEqual(
      reviewRefusal(refused({ error: "pm_draft_changed" }), view),
      {
        kind: "note",
        message: pmDraftErrorText({ error: "pm_draft_changed", ...unplaced }),
        reload: true,
      },
    );
    assert.equal(
      reviewRefusal(refused({ error: "pm_procedure_unapproved" }), view).kind,
      "note",
    );
    assert.deepEqual(
      reviewRefusal(
        refused({
          error: "bad_request",
          field: "checklist",
          problem: "blank",
          index: 1,
        }),
        view,
      ),
      { kind: "field", key: "checklist.3", message: draftsCopy.invalid },
    );
  });

  it("approving saves the PM or reads the refusal the same way", () => {
    const detail = parsePmDetail({ pm, outcomes: [], ai_drafted: marks });
    assert.deepEqual(approveOutcome({ kind: "ok", value: detail }, view), {
      kind: "saved",
      detail,
    });
    assert.deepEqual(approveOutcome({ kind: "unreachable" }, view), {
      kind: "refused",
      refusal: reviewRefusal({ kind: "unreachable" }, view),
    });
  });
});

describe("editing a field", () => {
  it("the editor opens on what approving would save", () => {
    assert.deepEqual(fieldEdit("mode", "floating"), {
      kind: "mode",
      value: "floating",
    });
    assert.deepEqual(fieldEdit("mode", null), { kind: "mode", value: "fixed" });
    assert.deepEqual(fieldEdit("urgency", null), {
      kind: "urgency",
      value: "normal",
    });
    assert.deepEqual(fieldEdit("parts.1", { name: "Seal kit", quantity: 2 }), {
      kind: "part",
      name: "Seal kit",
      quantity: "2",
    });
    assert.deepEqual(fieldEdit("parts.1", null), {
      kind: "part",
      name: "",
      quantity: "",
    });
    assert.deepEqual(fieldEdit("checklist.1", step("Check the seal")), {
      kind: "text",
      text: "Check the seal",
    });
    assert.deepEqual(fieldEdit("interval_days", 30), {
      kind: "text",
      text: "30",
    });
    assert.deepEqual(fieldEdit("title", null), { kind: "text", text: "" });
  });

  it("an emptied editor clears; a value Hum can't keep goes as typed", () => {
    const part = (name: string, quantity: string) =>
      ({ kind: "part", name, quantity }) as const;
    const text = (typed: string) => ({ kind: "text", text: typed }) as const;
    assert.equal(editedValue("parts.1", part(" ", ""), null), null);
    assert.deepEqual(editedValue("parts.1", part(" Seal kit ", "1,5"), null), {
      name: "Seal kit",
      quantity: 1.5,
    });
    assert.equal(editedValue("title", text("  "), "Seal check"), null);
    assert.equal(editedValue("title", text(" Seal test "), null), "Seal test");
    assert.equal(editedValue("interval_days", text("45"), 30), 45);
    assert.equal(editedValue("interval_days", text("4x"), 30), "4x");
    assert.equal(editedValue("estimated_hours", text("1,5"), null), 1.5);
    assert.equal(
      editedValue("urgency", { kind: "urgency", value: "high" }, "normal"),
      "high",
    );
  });

  it("a step keeps its other fields; only its title changes", () => {
    const current = { ...step("Check the seal"), required: false };
    assert.deepEqual(
      editedValue(
        "checklist.1",
        { kind: "text", text: "Check both seals" },
        current,
      ),
      { ...current, title: "Check both seals" },
    );
    assert.deepEqual(
      editedValue("checklist.1", { kind: "text", text: "New step" }, null),
      step("New step"),
    );
  });
});

describe("the review's pages and buttons", () => {
  it("Back closes the top page first", () => {
    const pages = pushPage(pushPage([], { kind: "source", key: "title" }), {
      kind: "document",
      key: "title",
    });
    assert.deepEqual(popPage(pages), [{ kind: "source", key: "title" }]);
    assert.deepEqual(popPage(popPage(pages)), []);
    assert.deepEqual(popPage([]), []);
  });

  it("a row's button names its field", () => {
    assert.equal(actionName("confirm", "Interval"), "Confirm Interval");
    assert.equal(actionName("undo", "Title"), "Undo Title");
  });

  it("approving carries the form's tolerance only when the form sends one", () => {
    assert.deepEqual(toleranceOf({ tolerance_share: 0.2 }), {
      tolerance_share: 0.2,
    });
    assert.deepEqual(toleranceOf({ tolerance_share: null }), {
      tolerance_share: null,
    });
    assert.deepEqual(toleranceOf({ title: "Seal check" }), {});
  });
});
