import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type DocumentSummary,
  documentPowers,
  type InstructionFile,
  type InstructionRecord,
  type Role,
  workOrderDocumentsView,
} from "@hum/session";
import {
  parseDocumentError,
  parseWorkOrderDocuments,
} from "../src/documents-api.ts";
import { words } from "../src/documents-copy.ts";
import {
  approveOffer,
  instructionRowView,
  sectionActions,
  shownAfter,
  showsKeepOnPhones,
  technicalChips,
  useVersionRefusal,
  type ViewerReport,
} from "../src/work-order-documents-model.ts";

// Invented sample data only.
const powersOf = (role: Role) => documentPowers("site", [role], null);

const file = (id: string, number: number, approved = false) =>
  ({
    id,
    number,
    file_name: `${id}.pdf`,
    mime_type: "application/pdf",
    byte_size: 120_000,
    verified_at: "2026-12-03T09:42:00.000Z",
    created_by_name: "Priya Nair",
    digest: "a".repeat(64),
    part_size: 1_048_576,
    approval: approved
      ? {
          at: "2026-12-04T08:00:00.000Z",
          by_name: "Sue Okafor",
          role: "Supervisor",
        }
      : null,
  }) satisfies InstructionFile;

const lockout = (
  versions: InstructionFile[],
  issued: string | null,
): InstructionRecord => ({
  id: "lockout",
  title: "Lock out the drive motor",
  safety: true,
  archived_at: null,
  issued_version_id: issued,
  versions,
});

const chain = {
  asset: { id: "motor", name: "Drive Motor M-304" },
  parents: [],
  type: null,
  location: { id: "line-3", name: "Line 3" },
};

function rowFor(role: Role, record: InstructionRecord, started = false) {
  const [row] = workOrderDocumentsView(
    { issued_fixed: started, instructions: [record], chain, technical: [] },
    powersOf(role),
  ).instructions;
  return row;
}

const labels = (view: ReturnType<typeof instructionRowView>) =>
  view.chips.map((c) => [c.label, c.icon]);

describe("instruction rows (DESIGN.md Work order states #173)", () => {
  const v2 = file("v2", 2, true);
  const v3 = file("v3", 3);
  const issuedV2 = lockout([v2, v3], "v2");

  it("a Supervisor sees the issued safety row with a quiet waiting line and Approve", () => {
    const row = rowFor("Supervisor", issuedV2);
    assert.ok(row);
    const view = instructionRowView(row, true);
    assert.equal(view.muted, false);
    assert.deepEqual(labels(view), [
      ["Safety procedure", null],
      ["Issued with work order", "work-order"],
    ]);
    assert.deepEqual(view.waiting, {
      text: "v3 waiting for approval",
      approve: { version_id: "v3", number: 3 },
    });
  });

  it("the Planner sees the waiting line without Approve, and Use vN only for an approved newer version", () => {
    const row = rowFor("Planner", issuedV2);
    assert.ok(row);
    const view = instructionRowView(row, true);
    assert.deepEqual(view.waiting, {
      text: "v3 waiting for approval",
      approve: null,
    });
    assert.equal(view.summary, null);

    const approved = rowFor(
      "Planner",
      lockout([v2, file("v3", 3, true)], "v2"),
    );
    assert.ok(approved);
    assert.deepEqual(instructionRowView(approved, true).summary, {
      issued: 2,
      use: { version_id: "v3", number: 3 },
    });
  });

  it("no approved version: managers see the row muted, field roles never see it", () => {
    const draft = lockout([file("v1", 1)], null);
    const row = rowFor("Supervisor", draft);
    assert.ok(row);
    const view = instructionRowView(row, true);
    assert.equal(view.muted, true);
    assert.deepEqual(labels(view), [["Safety procedure", null]]);
    assert.deepEqual(view.waiting, {
      text: "Waiting for approval · not shown on field work",
      approve: { version_id: "v1", number: 1 },
    });
    assert.equal(rowFor("Technician", draft), undefined);
  });

  it("a Technician sees the issued, approved version and no actions", () => {
    const row = rowFor("Technician", issuedV2);
    assert.ok(row);
    assert.equal(row.open.number, 2);
    const view = instructionRowView(row, true);
    assert.equal(view.waiting, null);
    assert.equal(view.summary, null);
  });

  it("offline hides Approve and Use vN but keeps the waiting line", () => {
    const supervisor = rowFor("Supervisor", issuedV2);
    assert.ok(supervisor);
    assert.deepEqual(instructionRowView(supervisor, false).waiting, {
      text: "v3 waiting for approval",
      approve: null,
    });
    const planner = rowFor("Planner", lockout([v2, file("v3", 3, true)], "v2"));
    assert.ok(planner);
    assert.equal(instructionRowView(planner, false).summary, null);
  });

  it("work that started keeps its version: no Use vN", () => {
    const row = rowFor(
      "Planner",
      lockout([v2, file("v3", 3, true)], "v2"),
      true,
    );
    assert.ok(row);
    assert.equal(instructionRowView(row, true).summary, null);
  });

  it("an archived instruction says so with the history glyph", () => {
    const row = rowFor("Technician", {
      ...lockout([v2], "v2"),
      safety: false,
      archived_at: "2026-12-05T10:00:00.000Z",
    });
    assert.ok(row);
    assert.deepEqual(labels(instructionRowView(row, true)), [
      ["Issued with work order", "work-order"],
      ["Archived", "history"],
    ]);
  });
});

describe("technical rows", () => {
  const summary = (over: Partial<DocumentSummary>): DocumentSummary => ({
    id: "manual",
    title: "Gearbox manual",
    owner: { kind: "asset", id: "motor", name: "Drive Motor M-304" },
    newest: file("m1", 1),
    open_notes: null,
    archived_at: null,
    keep_on_phones: false,
    ...over,
  });

  it("shows Needs update with the note glyph as attention, and Keep on phones when marked", () => {
    assert.deepEqual(technicalChips(summary({})), []);
    assert.deepEqual(
      technicalChips(summary({ open_notes: 2, keep_on_phones: true })),
      [
        { label: "Needs update", icon: "note", attention: true },
        { label: "Keep on phones", icon: "phone" },
      ],
    );
  });
});

describe("section actions by role and connection", () => {
  it("editors add instructions online on open work only", () => {
    assert.deepEqual(sectionActions(powersOf("Planner"), true, false), {
      add: true,
      offlineNote: false,
    });
    assert.equal(sectionActions(powersOf("Planner"), true, true).add, false);
    assert.equal(
      sectionActions(powersOf("Technician"), true, false).add,
      false,
    );
  });

  it("offline hides add and shows the Offline note to anyone who lost an action", () => {
    assert.deepEqual(sectionActions(powersOf("Supervisor"), false, false), {
      add: false,
      offlineNote: true,
    });
    assert.deepEqual(sectionActions(powersOf("Technician"), false, false), {
      add: false,
      offlineNote: false,
    });
  });

  it("Keep on phones shows to the Planner on a live technical document, online", () => {
    const detail = {
      owner: { kind: "asset" as const, id: "motor", name: "Drive Motor M-304" },
      powers: powersOf("Planner"),
      archived_at: null,
    };
    assert.equal(showsKeepOnPhones(detail, true), true);
    assert.equal(showsKeepOnPhones(detail, false), false);
    assert.equal(
      showsKeepOnPhones(
        { ...detail, archived_at: "2026-12-05T10:00:00Z" },
        true,
      ),
      false,
    );
    assert.equal(
      showsKeepOnPhones(
        { ...detail, owner: { kind: "work_order", id: "wo", name: "WO-0002" } },
        true,
      ),
      false,
    );
    assert.equal(
      showsKeepOnPhones({ ...detail, powers: powersOf("Supervisor") }, true),
      false,
    );
  });
});

describe("Use vN refusals", () => {
  it("work that started shows on the version summary with the real code and number", () => {
    const failure = parseDocumentError({
      error: "work_order_started",
      issued_number: 2,
    });
    assert.ok(failure);
    assert.deepEqual(useVersionRefusal(failure, "WO-0002"), {
      where: "summary",
      text: "Work started on WO-0002, so it keeps v2.",
    });
  });

  it("a version clash stays in the confirmation with the existing words", () => {
    const failure = parseDocumentError({ error: "work_order_changed" });
    assert.ok(failure);
    assert.deepEqual(useVersionRefusal(failure, "WO-0002"), {
      where: "confirm",
      text: "Someone changed this work order since you opened it. Close and try again.",
    });
  });

  it("anything else asks to try again in the confirmation", () => {
    assert.equal(
      useVersionRefusal({ error: "server_error", status: 500 }, "WO-0002")
        .where,
      "confirm",
    );
  });
});

describe("parsing the work order's documents", () => {
  it("reads instructions with their state and refuses a bad shape", () => {
    const view = workOrderDocumentsView(
      {
        issued_fixed: false,
        instructions: [lockout([file("v2", 2, true), file("v3", 3)], "v2")],
        chain,
        technical: [],
      },
      powersOf("Supervisor"),
    );
    const body = {
      ...view,
      powers: powersOf("Supervisor"),
      max_file_bytes: 1000,
    };
    assert.deepEqual(
      parseWorkOrderDocuments(JSON.parse(JSON.stringify(body))),
      body,
    );
    assert.throws(() =>
      parseWorkOrderDocuments({
        ...body,
        instructions: [{ ...view.instructions[0], state: { kind: "draft" } }],
      }),
    );
  });

  it("keeps the issued number on a work_order_started refusal", () => {
    assert.equal(parseDocumentError({ error: "work_order_started" }), null);
  });
});

describe("when Approve vN may appear (the matrix, web)", () => {
  const pdf = (id: string) => ({ id, mime_type: "application/pdf" });
  const png = (id: string) => ({ id, mime_type: "image/png" });
  const docx = (id: string) => ({
    id,
    mime_type:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const v2 = { versionId: "v2", number: 2 };
  const shown = (...reports: ViewerReport[]) =>
    reports.reduce<string | null>(shownAfter, null);
  const offer = (over: Partial<Parameters<typeof approveOffer>[0]>) =>
    approveOffer({
      approve: v2,
      onScreen: pdf("v2"),
      shown: "v2",
      online: true,
      newest: 2,
      ...over,
    }).kind;

  it("1. loading or a slow network: hidden until the file renders", () => {
    assert.equal(
      offer({ shown: shown({ kind: "opening", versionId: "v2" }) }),
      "none",
    );
  });

  it("2. failed to load: hidden; Try again that renders shows it", () => {
    const failed = shown(
      { kind: "opening", versionId: "v2" },
      { kind: "failed", versionId: "v2" },
    );
    assert.equal(offer({ shown: failed }), "none");
    const retried = shown(
      { kind: "failed", versionId: "v2" },
      { kind: "opening", versionId: "v2" },
      { kind: "rendered", versionId: "v2" },
    );
    assert.equal(offer({ shown: retried }), "approve");
  });

  it("3. a damaged or truncated PDF: never reported rendered, so hidden", () => {
    assert.equal(
      offer({ shown: shown({ kind: "failed", versionId: "v2" }) }),
      "none",
    );
  });

  it("4. a PDF or image that rendered: shown", () => {
    assert.equal(offer({}), "approve");
    assert.equal(offer({ onScreen: png("v2") }), "approve");
  });

  it("5. a type Hum can't preview: no Approve, asks for a PDF, download or not", () => {
    assert.equal(offer({ onScreen: docx("v2"), shown: null }), "needs_pdf");
    assert.equal(offer({ onScreen: docx("v2"), shown: "v2" }), "needs_pdf");
  });

  it("6. another version opened from history: hidden; back on vN, hidden until it renders again", () => {
    assert.equal(offer({ onScreen: pdf("v1"), shown: "v1" }), "none");
    const back = shown(
      { kind: "rendered", versionId: "v2" },
      { kind: "rendered", versionId: "v1" },
      { kind: "opening", versionId: "v2" },
    );
    assert.equal(offer({ shown: back }), "none");
  });

  it("7. a late report from a version no longer on screen doesn't count", () => {
    assert.equal(offer({ onScreen: pdf("v2"), shown: "v1" }), "none");
  });

  it("8. offline, before or after the file rendered: hidden", () => {
    assert.equal(offer({ online: false }), "none");
  });

  it("9. a newer version arrived: Approve vN stays, with the note naming it", () => {
    assert.deepEqual(
      approveOffer({
        approve: v2,
        onScreen: pdf("v2"),
        shown: "v2",
        online: true,
        newest: 3,
      }),
      { kind: "approve", newer: 3 },
    );
    assert.equal(
      words.approveNewer(3, 2),
      "v3 is newer. This approves v2 only.",
    );
  });

  it("10. no approve offered by Hum (role, or nothing waiting): hidden", () => {
    assert.equal(offer({ approve: null }), "none");
  });
});
