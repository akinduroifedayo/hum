import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type DocumentSummary, documentPowers } from "../src/documents.ts";
import {
  type DocumentsViewer,
  FIELD_VIEWER,
  type InstructionFile,
  type InstructionRecord,
  type PhoneWorkOrder,
  phoneDocumentsToKeep,
  pmInstructionRows,
  type WorkOrderDocumentsInput,
  workOrderDocumentsView,
} from "../src/work-order-documents.ts";

// Invented sample data only.
const viewerOf = (role: Parameters<typeof documentPowers>[1][number]) =>
  documentPowers("site", [role], null) satisfies DocumentsViewer;
const PLANNER = viewerOf("Planner");
const SUPERVISOR = viewerOf("Supervisor");
const STOREKEEPER = viewerOf("Storekeeper");
const TECHNICIAN = viewerOf("Technician");

const file = (
  id: string,
  number: number,
  approved = false,
): InstructionFile => ({
  id,
  number,
  file_name: `${id}.pdf`,
  mime_type: "application/pdf",
  byte_size: 1000 + number,
  verified_at: "2026-12-03T09:42:00.000Z",
  created_by_name: "Priya Nair",
  digest: id.padEnd(64, "0").slice(0, 64),
  part_size: 1048576,
  approval: approved
    ? {
        at: "2026-12-04T08:00:00.000Z",
        by_name: "Sue Okafor",
        role: "Supervisor",
      }
    : null,
});

const instruction = (
  id: string,
  versions: InstructionFile[],
  issued: string | null,
  over: Partial<InstructionRecord> = {},
): InstructionRecord => ({
  id,
  title: `Steps ${id}`,
  safety: false,
  archived_at: null,
  issued_version_id: issued,
  versions,
  ...over,
});

const technical = (
  id: string,
  owner: DocumentSummary["owner"],
  over: Partial<DocumentSummary> = {},
): DocumentSummary => ({
  id,
  title: `Manual ${id}`,
  owner,
  newest: file(`${id}-v3`, 3),
  open_notes: null,
  archived_at: null,
  keep_on_phones: false,
  ...over,
});

const chain = {
  asset: { id: "motor", name: "Drive Motor M-304" },
  parents: [{ id: "conveyor", name: "Main Conveyor C-3" }],
  type: { id: "motor-type", name: "Motor" },
  location: { id: "line-3", name: "Line 3" },
};
const on = (kind: DocumentSummary["owner"]["kind"], id: string) => ({
  kind,
  id,
  name: id,
});

const input = (
  over: Partial<WorkOrderDocumentsInput> = {},
): WorkOrderDocumentsInput => ({
  issued_fixed: false,
  instructions: [],
  chain,
  technical: [],
  ...over,
});

/** v1 approved and issued, v2 approved, v3 waiting. */
const lockout = () =>
  instruction(
    "lockout",
    [file("lo-v1", 1, true), file("lo-v2", 2, true), file("lo-v3", 3)],
    "lo-v1",
    { safety: true, title: "Lockout procedure" },
  );

describe("a work order's instructions and documents in one list (Doc rule 3)", () => {
  it("shows instructions first, then the asset's, parents', type's and location's documents, once each", () => {
    const shared = technical("shared", on("asset", "motor"));
    const view = workOrderDocumentsView(
      input({
        instructions: [instruction("belt", [file("b-v1", 1)], "b-v1")],
        technical: [
          technical("wiring", on("location", "line-3")),
          technical("type", on("asset_type", "motor-type")),
          technical("layout", on("asset", "conveyor")),
          shared,
          { ...shared, owner: on("asset", "conveyor") },
          technical("old", on("asset", "motor"), {
            archived_at: "2026-12-01T00:00:00.000Z",
          }),
        ],
      }),
      TECHNICIAN,
    );
    assert.deepEqual(
      view.instructions.map((r) => r.id),
      ["belt"],
    );
    assert.deepEqual(
      view.groups.map((g) => [g.source, g.documents.map((d) => d.id)]),
      [
        ["asset", ["shared"]],
        ["parent", ["layout"]],
        ["asset_type", ["type"]],
        ["location", ["wiring"]],
      ],
    );
  });

  it("lists a location's documents alone for work on a location", () => {
    const view = workOrderDocumentsView(
      input({
        chain: {
          asset: null,
          parents: [],
          type: null,
          location: chain.location,
        },
        technical: [technical("wiring", on("location", "line-3"))],
      }),
      TECHNICIAN,
    );
    assert.deepEqual(
      view.groups.map((g) => g.source),
      ["location"],
    );
  });

  it("keeps an archived instruction, because the work order used it", () => {
    const view = workOrderDocumentsView(
      input({
        instructions: [
          instruction("belt", [file("b-v1", 1)], "b-v1", {
            archived_at: "2026-12-05T00:00:00.000Z",
          }),
        ],
      }),
      TECHNICIAN,
    );
    assert.equal(view.instructions[0]?.open.id, "b-v1");
    assert.deepEqual(view.instructions[0]?.status, [
      "Issued with work order",
      "Archived",
    ]);
  });

  it("leaves out an instruction whose first file hasn't arrived", () => {
    const view = workOrderDocumentsView(
      input({ instructions: [instruction("empty", [], null)] }),
      PLANNER,
    );
    assert.deepEqual(view.instructions, []);
  });
});

describe("the issued version and Use vN (Doc rule 5)", () => {
  const twoVersions = instruction(
    "belt",
    [file("b-v1", 1), file("b-v2", 2)],
    "b-v1",
  );

  it("opens the issued version for everyone, even with a newer one", () => {
    for (const viewer of [TECHNICIAN, PLANNER, SUPERVISOR]) {
      const row = workOrderDocumentsView(
        input({ instructions: [twoVersions] }),
        viewer,
      ).instructions[0];
      assert.equal(row?.open.id, "b-v1");
      assert.equal(row?.state.kind, "issued");
    }
  });

  it("offers the Planner the newest version only before work starts", () => {
    const before = workOrderDocumentsView(
      input({ instructions: [twoVersions] }),
      PLANNER,
    ).instructions[0];
    assert.deepEqual(before?.use_newest, { version_id: "b-v2", number: 2 });
    const after = workOrderDocumentsView(
      input({ instructions: [twoVersions], issued_fixed: true }),
      PLANNER,
    ).instructions[0];
    assert.equal(after?.use_newest, null);
    for (const viewer of [TECHNICIAN, SUPERVISOR, STOREKEEPER])
      assert.equal(
        workOrderDocumentsView(input({ instructions: [twoVersions] }), viewer)
          .instructions[0]?.use_newest,
        null,
      );
    const archived = workOrderDocumentsView(
      input({
        instructions: [
          { ...twoVersions, archived_at: "2026-12-05T00:00:00.000Z" },
        ],
      }),
      PLANNER,
    ).instructions[0];
    assert.equal(archived?.use_newest, null);
  });
});

describe("safety procedures on the work order (Doc rule 6)", () => {
  it("shows field roles only the issued, approved version, never what waits", () => {
    const row = workOrderDocumentsView(
      input({ instructions: [lockout()] }),
      TECHNICIAN,
    ).instructions[0];
    assert.equal(row?.open.id, "lo-v1");
    assert.deepEqual(row?.state, {
      kind: "issued",
      issued: file("lo-v1", 1, true),
      waiting: null,
    });
    assert.deepEqual(row?.status, [
      "Safety procedure",
      "Issued with work order",
    ]);
  });

  it("leaves a procedure with no approved version out of field work", () => {
    const draft = instruction("draft", [file("d-v1", 1)], null, {
      safety: true,
    });
    assert.deepEqual(
      workOrderDocumentsView(input({ instructions: [draft] }), TECHNICIAN)
        .instructions,
      [],
    );
    assert.deepEqual(
      workOrderDocumentsView(input({ instructions: [draft] }), FIELD_VIEWER)
        .instructions,
      [],
    );
  });

  it("shows approvers the newer version waiting, with Approve", () => {
    const row = workOrderDocumentsView(
      input({ instructions: [lockout()], issued_fixed: true }),
      SUPERVISOR,
    ).instructions[0];
    assert.equal(row?.open.id, "lo-v1", "approving later never switches it");
    assert.deepEqual(row?.state.kind === "issued" && row.state.waiting, {
      version_id: "lo-v3",
      number: 3,
      mime_type: "application/pdf",
      approve: true,
    });
    assert.deepEqual(row?.status, [
      "Safety procedure",
      "Issued with work order",
      "v3 waiting for approval",
    ]);
  });

  it("gives the waiting version's own file type, whatever the issued one's is", () => {
    const record = lockout();
    const docx = {
      ...file("lo-v3", 3),
      file_name: "lo-v3.docx",
      mime_type:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
    const row = workOrderDocumentsView(
      input({
        instructions: [
          { ...record, versions: [...record.versions.slice(0, 2), docx] },
        ],
      }),
      SUPERVISOR,
    ).instructions[0];
    assert.equal(row?.open.mime_type, "application/pdf");
    assert.equal(row?.state.waiting?.mime_type, docx.mime_type);
  });

  it("shows approvers a procedure with no approved version muted, with Approve", () => {
    const draft = instruction(
      "draft",
      [file("d-v1", 1), file("d-v2", 2)],
      null,
      {
        safety: true,
      },
    );
    const row = workOrderDocumentsView(
      input({ instructions: [draft] }),
      SUPERVISOR,
    ).instructions[0];
    assert.deepEqual(row?.state, {
      kind: "unapproved",
      waiting: {
        version_id: "d-v2",
        number: 2,
        mime_type: "application/pdf",
        approve: true,
      },
    });
    assert.equal(row?.open.id, "d-v2");
    assert.deepEqual(row?.status, [
      "Safety procedure",
      "Waiting for approval · not shown on field work",
    ]);
  });

  it("shows the Planner the waiting line without Approve, and Use vN only for an approved version", () => {
    const row = workOrderDocumentsView(
      input({ instructions: [lockout()] }),
      PLANNER,
    ).instructions[0];
    assert.deepEqual(row?.state.kind === "issued" && row.state.waiting, {
      version_id: "lo-v3",
      number: 3,
      mime_type: "application/pdf",
      approve: false,
    });
    assert.deepEqual(row?.use_newest, { version_id: "lo-v2", number: 2 });
    const storekeeper = workOrderDocumentsView(
      input({ instructions: [lockout()] }),
      STOREKEEPER,
    ).instructions[0];
    assert.equal(
      storekeeper?.state.kind === "issued" &&
        storekeeper.state.waiting?.approve,
      false,
    );
    assert.equal(storekeeper?.use_newest, null);
  });

  it("offers no Approve on an archived procedure", () => {
    const row = workOrderDocumentsView(
      input({
        instructions: [
          { ...lockout(), archived_at: "2026-12-05T00:00:00.000Z" },
        ],
      }),
      SUPERVISOR,
    ).instructions[0];
    assert.equal(
      row?.state.kind === "issued" && row.state.waiting?.approve,
      false,
    );
  });
});

describe("a PM's work instructions", () => {
  it("leaves out archived ones, issued or waiting, for everyone (Doc rule 8)", () => {
    const archived_at = "2026-12-05T00:00:00.000Z";
    const records = [
      instruction("guide", [file("g-v1", 1)], null),
      instruction("old", [file("o-v1", 1)], null, { archived_at }),
      instruction("draft", [file("d-v1", 1)], null, {
        safety: true,
        archived_at,
      }),
    ];
    for (const viewer of [PLANNER, SUPERVISOR, TECHNICIAN])
      assert.deepEqual(
        pmInstructionRows(records, viewer).map((r) => r.id),
        ["guide"],
      );
  });
});

describe("what a phone keeps (Doc rule 7)", () => {
  const ME = "tess";
  const plan = (over: Partial<PhoneWorkOrder["plan"]> = {}) => ({
    lead_id: null,
    assignee_ids: [],
    crew_id: null,
    ...over,
  });
  const manual = technical("manual", on("asset", "motor"), {
    keep_on_phones: true,
  });
  const order = (
    id: string,
    over: Partial<PhoneWorkOrder> = {},
  ): PhoneWorkOrder => ({
    id,
    site_id: "north",
    status: "scheduled",
    plan: plan({ lead_id: ME }),
    documents: input({
      instructions: [
        instruction(
          `${id}-steps`,
          [file(`${id}-v1`, 1), file(`${id}-v2`, 2)],
          `${id}-v1`,
        ),
        lockout(),
        instruction(`${id}-draft`, [file(`${id}-d1`, 1)], null, {
          safety: true,
        }),
      ],
      technical: [manual, technical("other", on("location", "line-3"))],
    }),
    ...over,
  });

  it("keeps the issued instructions and Keep on phones documents of open work assigned to the person, once each", () => {
    const kept = phoneDocumentsToKeep(
      ME,
      [
        order("wo1"),
        order("wo2", { plan: plan({ assignee_ids: [ME] }) }),
        order("wo3", { plan: plan({ crew_id: "crew-a" }) }),
        order("wo4", { plan: plan({ lead_id: "someone" }) }),
        order("wo5", { status: "closed" }),
        order("wo6", { status: "cancelled" }),
        order("wo7", { plan: plan() }),
      ],
      [{ id: "crew-a", member_ids: [ME] }],
    );
    assert.deepEqual(
      kept.work_orders.map((w) => w.work_order_id),
      ["wo1", "wo2", "wo3"],
    );
    assert.deepEqual(kept.keep.map((f) => f.version_id).sort(), [
      "lo-v1",
      "manual-v3",
      "wo1-v1",
      "wo2-v1",
      "wo3-v1",
    ]);
    assert.deepEqual(
      kept.keep.find((f) => f.version_id === "manual-v3"),
      {
        version_id: "manual-v3",
        document_id: "manual",
        file_name: "manual-v3.pdf",
        mime_type: "application/pdf",
        byte_size: 1003,
        digest: file("manual-v3", 3).digest,
        part_size: 1048576,
      },
    );
    assert.deepEqual(
      kept.work_orders[0]?.view.instructions.map((r) => r.id),
      ["wo1-steps", "lockout"],
      "the field view: no draft safety procedure",
    );
  });

  it("keeps marked spare-part drawings once and leaves archived or online-only drawings out", () => {
    const drawing = technical("drawing", on("part", "seal"), {
      keep_on_phones: true,
    });
    const archived = technical("archived", on("part", "bearing"), {
      keep_on_phones: true,
      archived_at: "2026-12-05T00:00:00.000Z",
    });
    const online = technical("online", on("part", "impeller"));
    const documents = input({ part_technical: [drawing, archived, online] });
    const { keep } = phoneDocumentsToKeep(
      ME,
      [order("wo1", { documents }), order("wo2", { documents })],
      [],
    );
    assert.deepEqual(
      keep.map((row) => row.document_id),
      ["drawing"],
    );
  });

  it("keeps an archived instruction the work order used", () => {
    const kept = phoneDocumentsToKeep(
      ME,
      [
        order("wo1", {
          documents: input({
            instructions: [
              instruction("old", [file("old-v1", 1)], "old-v1", {
                archived_at: "2026-12-05T00:00:00.000Z",
              }),
            ],
          }),
        }),
      ],
      [],
    );
    assert.deepEqual(
      kept.keep.map((f) => f.version_id),
      ["old-v1"],
    );
  });
});
