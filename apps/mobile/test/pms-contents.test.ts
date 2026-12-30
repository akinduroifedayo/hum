import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DocumentSummary,
  InstructionFile,
  InstructionRow,
  PmIssuedInstruction,
  PmOpenOrder,
} from "@hum/session";
import {
  afterSaveWords,
  applyRefusalText,
  cachedNote,
  contentsProblem,
  linkedPmInstructions,
  listProblem,
  partRefusalAt,
  partRowProblem,
  pmInstructionItems,
  pmReadCache,
  readStatus,
  remoteView,
  stepDraftOf,
  stepLine,
  stepOfDraft,
  stepProblemAt,
  stepProblemText,
  versionByLine,
} from "../src/pms/contents.ts";
import { pmSaveFailure } from "../src/pms/model.ts";

const order: PmOpenOrder = {
  id: "wo-1",
  code: "WO-1130",
  status: "scheduled",
  cycle_index: 3,
  due_on: "2026-12-18",
  version: 2,
  on_time_from: null,
  on_time_through: null,
  group_key: null,
};

describe("linked PM instructions in setup", () => {
  it("shows the approved linked snapshot separately from direct uploads", () => {
    const linked: PmIssuedInstruction = {
      document_id: "link",
      title: "Compressor intake isolation",
      safety: true,
      version_id: "link-v1",
      number: 1,
      file_name: "isolation.pdf",
      mime_type: "application/pdf",
      byte_size: 100,
      approved_at: "2026-12-01T12:00:00.000Z",
      approved_by_name: "Ada Admin",
    };
    const own: PmIssuedInstruction = {
      ...linked,
      document_id: "own",
      version_id: "own-v2",
      number: 2,
    };
    assert.deepEqual(
      linkedPmInstructions({
        instructions: [own, linked],
        linked_procedures: ["link", "unissued"],
      }),
      [linked],
    );
  });
});

describe("checklist step drafts", () => {
  it("turns a reading draft into a step with its limits", () => {
    const result = stepOfDraft({
      ...stepDraftOf(null, "Intake"),
      kind: "reading",
      title: "Intake pressure",
      required: true,
      min: "0",
      max: "5,5",
      unit: "kPa",
    });
    assert.deepEqual(result, {
      ok: true,
      step: {
        section: "Intake",
        kind: "reading",
        title: "Intake pressure",
        required: true,
        reading_min: 0,
        reading_max: 5.5,
        reading_unit: "kPa",
      },
    });
  });

  it("drops limits when the step is no longer a reading", () => {
    const result = stepOfDraft({
      ...stepDraftOf(null),
      kind: "pass_fail",
      title: "Belt guard fitted",
      min: "1",
      unit: "mm",
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.step.reading_min, null);
  });

  it("puts each problem beside its own field", () => {
    const blank = stepOfDraft(stepDraftOf(null));
    assert.deepEqual(blank, { ok: false, field: "title", problem: "blank" });
    const typed = stepOfDraft({
      ...stepDraftOf(null),
      kind: "reading",
      title: "Vibration",
      max: "lots",
    });
    assert.deepEqual(typed, {
      ok: false,
      field: "reading_max",
      problem: "not_number",
    });
    const reversed = stepOfDraft({
      ...stepDraftOf(null),
      kind: "reading",
      title: "Vibration",
      min: "11",
      max: "2",
    });
    assert.equal(reversed.ok, false);
    if (!reversed.ok) {
      assert.equal(reversed.field, "reading_max");
      assert.equal(
        stepProblemText(reversed.field, reversed.problem),
        "Make the maximum at least the minimum.",
      );
    }
    assert.equal(
      stepProblemText("section", "too_long"),
      "Use 120 characters or fewer.",
    );
  });

  it("round-trips a saved step through the form", () => {
    const step = {
      section: "",
      kind: "reading" as const,
      title: "Oil level",
      required: false,
      reading_min: 2,
      reading_max: null,
      reading_unit: null,
    };
    assert.deepEqual(stepOfDraft(stepDraftOf(step)), { ok: true, step });
  });

  it("describes a step under its title", () => {
    assert.equal(
      stepLine({
        section: "",
        kind: "pass_fail",
        title: "Guard",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      }),
      "Pass / Fail · Required",
    );
    const reading = stepLine({
      section: "",
      kind: "reading",
      title: "Pressure",
      required: false,
      reading_min: 0,
      reading_max: 5,
      reading_unit: "kPa",
    });
    assert.match(reading, /^Reading · .*kPa$/);
  });
});

describe("contents problems", () => {
  it("shows the draft's own problem only after a save was tried", () => {
    const check = { field: "parts" as const, problem: "quantity", index: 1 };
    assert.equal(contentsProblem(check, null, false), null);
    assert.equal(contentsProblem(check, null, true), check);
  });

  it("places Hum's refusal at the step or part it names", () => {
    const failure = pmSaveFailure({
      kind: "refused",
      error: {
        error: "bad_request",
        field: "checklist",
        problem: "blank",
        index: 2,
      },
    });
    const refusal = contentsProblem(null, failure, false);
    assert.equal(stepProblemAt(refusal, 2), "Name this step.");
    assert.equal(stepProblemAt(refusal, 1), null);
    assert.equal(listProblem(refusal, "checklist"), null);
    assert.equal(
      listProblem(
        { field: "checklist", problem: "too_many_steps" },
        "checklist",
      ),
      "A checklist holds up to 200 steps.",
    );
    assert.deepEqual(
      partRefusalAt({ field: "parts", problem: "quantity", index: 0 }, 0),
      { field: "quantity", text: "Use a quantity above 0." },
    );
  });

  it("judges one part row on its own", () => {
    assert.equal(
      partRowProblem({ name: "Intake filter", quantity: "2" }),
      null,
    );
    assert.deepEqual(partRowProblem({ name: " ", quantity: "2" }), {
      field: "name",
      text: "Name the part.",
    });
    assert.deepEqual(partRowProblem({ name: "Belt", quantity: "0" }), {
      field: "quantity",
      text: "Use a quantity above 0.",
    });
  });
});

describe("work instruction rows", () => {
  const file = (number: number): InstructionFile => ({
    id: `f-${number}`,
    number,
    file_name: "isolation.pdf",
    mime_type: "application/pdf",
    byte_size: 1000,
    verified_at: "2026-12-08T10:00:00Z",
    created_by_name: "Priya Nair",
    digest: "d",
    part_size: 1000,
    approval: null,
  });
  const row = (
    id: string,
    title: string,
    safety: boolean,
    state: InstructionRow["state"],
  ): InstructionRow => ({
    id,
    title,
    safety,
    archived_at: null,
    state,
    open: state.kind === "issued" ? state.issued : file(state.waiting.number),
    use_newest: null,
    status: [],
  });
  const waiting = (number: number) => ({
    version_id: `f-${number}`,
    number,
    approve: true,
  });

  it("says which version Hum issues and what waits for approval", () => {
    const rows = pmInstructionItems(
      {
        documents: [
          {
            id: "b",
            title: "Compressor intake isolation",
            newest: file(3),
            open_notes: 0,
            archived_at: null,
            keep_on_phones: false,
          } as unknown as DocumentSummary,
        ],
        instructions: [
          row("a", "Lubrication guide", false, {
            kind: "issued",
            issued: file(3),
            waiting: null,
          }),
          row("b", "Compressor intake isolation", true, {
            kind: "issued",
            issued: file(2),
            waiting: waiting(3),
          }),
          row("c", "Lockout steps", true, {
            kind: "unapproved",
            waiting: waiting(1),
          }),
        ],
      },
      "America/Chicago",
    );
    assert.deepEqual(
      rows.map((r) => [r.issued, r.waiting, r.newest.number]),
      [
        [3, false, 3],
        [2, true, 3],
        [null, true, 1],
      ],
    );
    assert.match(rows[1]?.line ?? "", /Version 3 waiting for approval$/);
    assert.equal(
      rows[1]?.file,
      "isolation.pdf · Priya Nair · 8 Dec 2026, 04:00",
    );
  });
});

describe("REST reads kept in memory", () => {
  it("labels an older copy, and says when nothing is kept", () => {
    const cache = pmReadCache();
    assert.equal(cache.get("versions:p1"), null);
    cache.put("versions:p1", [1], new Date("2026-12-08T15:41:00Z"));
    const kept = cache.get<number[]>("versions:p1");
    assert.deepEqual(remoteView(kept, "ok", true), {
      kind: "ready",
      value: [1],
    });
    const offline = remoteView(kept, "loading", false);
    assert.equal(offline.kind, "cached");
    if (offline.kind === "cached") {
      const note = cachedNote(offline, "history", "America/Chicago");
      assert.equal(note.title, "No connection");
      assert.match(note.body, /^Showing saved versions from .*8 Dec/);
    }
    const failed = remoteView(kept, "failed", true);
    assert.equal(failed.kind, "cached");
    if (failed.kind === "cached")
      assert.equal(
        cachedNote(failed, "history", "UTC").title,
        "History didn’t refresh",
      );
    assert.equal(remoteView(null, "loading", false).kind, "needs_connection");
    assert.equal(remoteView(null, "failed", true).kind, "failed");
    assert.equal(remoteView(null, "loading", true).kind, "loading");
    assert.equal(remoteView(kept, "gone", true).kind, "gone");
  });

  it("tells lost access apart from a failed load", () => {
    assert.equal(readStatus({ kind: "ok" }), "ok");
    assert.equal(readStatus({ kind: "unreachable" }), "failed");
    assert.equal(
      readStatus({ kind: "refused", error: { error: "role_refused" } }),
      "gone",
    );
    assert.equal(
      readStatus({ kind: "refused", error: { error: "session_ended" } }),
      "signed_out",
    );
  });

  it("names a version's author with the site's time", () => {
    assert.match(
      versionByLine(
        { created_at: "2026-12-08T16:41:00Z", created_by_name: "Priya Nair" },
        "America/Chicago",
      ),
      /^Priya Nair · 8 Dec 2026, 10:41$/,
    );
  });
});

describe("after Save PM", () => {
  it("asks with the order, its status, due point and both versions", () => {
    const words = afterSaveWords({ kind: "ask", order, from: 2, to: 3 });
    assert.equal(words?.kind, "ask");
    if (words?.kind === "ask") {
      assert.equal(words.title, "Update this work order?");
      const [body, line, change] = words.body.split("\n");
      assert.equal(
        body,
        "PM saved as version 3. Keep this order on version 2 or update it to version 3.",
      );
      assert.equal(line, "WO-1130 · Scheduled");
      assert.match(change ?? "", /^Version 2 → 3 · Due /);
    }
  });

  it("explains a started order keeps its version", () => {
    const words = afterSaveWords({
      kind: "started",
      order: { ...order, started: true },
      keeps: 2,
    });
    assert.equal(words?.kind, "started");
    if (words?.kind === "started") {
      assert.equal(words.title, "Work order keeps its version");
      assert.match(words.body, /Keeps version 2 · Due /);
    }
  });

  it("tells someone who may not update orders what the order keeps", () => {
    assert.deepEqual(afterSaveWords({ kind: "not_allowed", order, keeps: 2 }), {
      kind: "message",
      text: "PM saved. WO-1130 keeps version 2, the version it was issued.",
    });
    assert.equal(afterSaveWords({ kind: "none" }), null);
  });

  it("gives the refusal reason and the version the order really has", () => {
    assert.equal(
      applyRefusalText("started", order, { ...order, version: 2 }),
      "WO-1130 started while you were deciding, so it keeps its issued version.\nWO-1130 has version 2.",
    );
    assert.equal(
      applyRefusalText("order_changed", order, { ...order, id: "wo-2" }),
      "This PM’s open work order changed while you were deciding.",
    );
  });
});
