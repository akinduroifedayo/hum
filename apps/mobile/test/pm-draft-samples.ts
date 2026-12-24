import { type PmDraftView, parsePmDraftView } from "@hum/session";

// A PM draft as the server sends it, for the tests that read or draw one.

export const SERVER = "https://hum.example.test";
export const SITE = "00000000-0000-4000-8000-000000000525";
export const ASSET = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e525";
export const DRAFT = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f525";
export const MANUAL = "3d4e5f60-7182-4930-a4b5-c6d7e8f90525";
export const PROCEDURE = "4e5f6071-8293-4a41-b5c6-d7e8f9010525";
export const PM_ID = "5f607182-93a4-4b52-86d7-e8f901120525";

export const step = (title: string) => ({
  section: "",
  kind: "pass_fail",
  title,
  required: true,
  reading_min: null,
  reading_max: null,
  reading_unit: null,
});
export const cited = {
  kind: "page",
  page: 42,
  heading: "Service",
  quote: "monthly",
};

export function field(
  key: string,
  state: string,
  ai_value: unknown,
  value: unknown,
) {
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

export const documentSource = {
  kind: "document",
  document_id: MANUAL,
  version_id: "v1",
  title: "Sample pump manual",
  number: 1,
  file_name: "pump-manual.pdf",
  pages_read: 84,
  pages_total: 84,
};

export function draftJson() {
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
export const view: PmDraftView = parsePmDraftView(draftJson());
