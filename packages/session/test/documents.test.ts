import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetDocumentChain,
  type DocumentSummary,
  documentFileLine,
  documentPowers,
  documentPowersIn,
  documentProvenance,
  documentTextProblem,
  documentViewOf,
  fileTypeLabel,
  fileViewOf,
  groupAssetDocuments,
  importedTextOf,
  technicalFileMatches,
  titleFromFileName,
} from "../src/documents.ts";
import { type Role, roles } from "../src/roles.ts";
import { sampleSession } from "../src/sample-session.ts";

// Invented sample data only.
const conveyor = { id: "conveyor", name: "Main Conveyor C-3" };
const chain: AssetDocumentChain = {
  asset: { id: "motor", name: "Drive Motor M-304" },
  parents: [conveyor, { id: "station", name: "Packaging Drive Station" }],
  type: { id: "motor-type", name: "Motor" },
  location: { id: "line-3", name: "Line 3" },
};

let made = 0;
const doc = (
  kind: DocumentSummary["owner"]["kind"],
  ownerId: string,
  title: string,
  over: Partial<DocumentSummary> = {},
): DocumentSummary => ({
  id: over.id ?? `doc-${++made}`,
  title,
  owner: { kind, id: ownerId, name: ownerId },
  newest: {
    id: `v-${made}`,
    number: 2,
    file_name: `${title}.pdf`,
    mime_type: "application/pdf",
    byte_size: 2_936_013,
    verified_at: "2026-12-03T09:42:00.000Z",
    created_by_name: "Priya Nair",
    digest: "a".repeat(64),
    part_size: 1048576,
  },
  open_notes: null,
  archived_at: null,
  keep_on_phones: false,
  ...over,
});

describe("an asset's documents in source order (Doc rules 2 and 3)", () => {
  it("lists its own, then parents nearest first, then its type's, then its location's", () => {
    const rows = [
      doc("location", "line-3", "Line 3 wiring diagram"),
      doc("asset", "station", "Guarding assembly drawing"),
      doc("asset_type", "motor-type", "Motor installation manual"),
      doc("asset", "conveyor", "Conveyor drive layout"),
      doc("asset", "motor", "Drive-end bearing assembly"),
      doc("asset", "conveyor", "Conveyor drive assembly"),
    ];
    const { groups, count } = groupAssetDocuments(chain, rows);
    assert.deepEqual(
      groups.map((g) => [g.source, g.documents.map((d) => d.title)]),
      [
        ["asset", ["Drive-end bearing assembly"]],
        [
          "parent",
          [
            "Conveyor drive layout",
            "Conveyor drive assembly",
            "Guarding assembly drawing",
          ],
        ],
        ["asset_type", ["Motor installation manual"]],
        ["location", ["Line 3 wiring diagram"]],
      ],
    );
    assert.equal(count, 6);
  });

  it("shows a document reached twice once, at its nearest source, and counts it once", () => {
    const shared = doc("asset", "conveyor", "Conveyor drive layout", {
      id: "same",
    });
    const { groups, count } = groupAssetDocuments(
      { ...chain, parents: [conveyor, conveyor] },
      [shared, shared],
    );
    assert.equal(count, 1);
    assert.deepEqual(
      groups.map((g) => g.documents.length),
      [1],
    );
  });

  it("keeps documents with the same file name as separate rows", () => {
    const { count } = groupAssetDocuments(chain, [
      doc("asset", "motor", "Datasheet"),
      doc("location", "line-3", "Datasheet"),
    ]);
    assert.equal(count, 2);
  });

  it("leaves out archived documents, other assets' documents and empty sources", () => {
    const { groups, count } = groupAssetDocuments({ ...chain, type: null }, [
      doc("asset", "motor", "Old manual", {
        archived_at: "2026-12-01T00:00:00.000Z",
      }),
      doc("asset", "pump", "Pump manual"),
      doc("asset_type", "motor-type", "Motor datasheet"),
      doc("location", "line-3", "Cable schedule"),
    ]);
    assert.deepEqual(
      groups.map((g) => g.source),
      ["location"],
    );
    assert.equal(count, 1);
  });
});

describe("who does what with documents (Doc rule 4)", () => {
  const editors: Role[] = [
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ];
  const noters: Role[] = ["Technician", "Team lead", ...editors];

  it("at a site: the five master-data roles change, readers open, and Technicians and Team leads note", () => {
    for (const role of roles) {
      const powers = documentPowers("site", [role], null);
      assert.equal(powers.edit, editors.includes(role), `${role} edit`);
      assert.equal(powers.note, noters.includes(role), `${role} note`);
      assert.equal(powers.open, role !== "Requester", `${role} open`);
      assert.equal(
        powers.approve,
        ["Supervisor", "Manager", "Admin"].includes(role),
        `${role} approve`,
      );
      assert.equal(powers.use_version, role === "Planner", `${role} use`);
      assert.equal(powers.keep_on_phones, role === "Planner", `${role} keep`);
    }
  });

  it("an asset type's documents change only through a company-level role", () => {
    assert.deepEqual(documentPowers("organisation", ["Planner"], null), {
      open: true,
      edit: false,
      note: true,
      approve: false,
      use_version: false,
      keep_on_phones: false,
    });
    assert.deepEqual(
      documentPowers("organisation", ["Viewer", "Manager"], "Manager"),
      {
        open: true,
        edit: true,
        note: true,
        approve: false,
        use_version: false,
        keep_on_phones: false,
      },
    );
    assert.equal(
      documentPowers("organisation", ["Viewer"], "Planner").keep_on_phones,
      true,
    );
    assert.equal(
      documentPowers("organisation", ["Viewer"], "Viewer").edit,
      false,
    );
  });

  it("a client reads the current site's roles, or every site's for an asset type", () => {
    const session = {
      ...sampleSession,
      rolesAt: { D02: ["Viewer"], T01: ["Technician"] },
    } as typeof sampleSession;
    assert.deepEqual(documentPowersIn(session, "asset"), {
      open: true,
      edit: false,
      note: false,
      approve: false,
      use_version: false,
      keep_on_phones: false,
    });
    assert.equal(documentPowersIn(session, "asset_type").note, true);
    assert.equal(
      documentPowersIn(
        { ...session, rolesAt: { D02: ["Admin"] }, companyRole: null },
        "asset_type",
      ).edit,
      false,
    );
  });
});

describe("files and their lines", () => {
  it("finds the visible file by title, source, tag and filename", () => {
    const file = { file_name: "C14-register-02.pdf" };
    const hit = (query: string) =>
      technicalFileMatches(
        query,
        "Drive assembly",
        { name: "Conveyor C-14", code: "AST-0015" },
        file,
      );
    for (const query of [
      "  ASSEMBLY ",
      "conveyor",
      "C14",
      "AST0015",
      "REGISTER-02",
      "",
    ])
      assert.equal(hit(query), true);
    assert.equal(hit("register-01"), false);
    assert.equal(technicalFileMatches("C14", "Register", null, file), true);
  });
  it("opens PDFs and the common image types inside Hum, and downloads anything else", () => {
    assert.equal(documentViewOf("application/pdf"), "pdf");
    assert.equal(documentViewOf("IMAGE/PNG"), "image");
    assert.equal(documentViewOf("image/webp"), "image");
    assert.equal(documentViewOf("image/svg+xml"), "download");
    assert.equal(documentViewOf("text/html"), "download");
    assert.equal(
      documentViewOf(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
      "download",
    );
  });

  it("shows a text file only when it is a PM's imported safety text", () => {
    const text = { mime_type: "text/plain", imported_text: true };
    assert.equal(fileViewOf(text), "text");
    assert.equal(fileViewOf({ mime_type: "text/plain" }), "download");
    assert.equal(fileViewOf({ ...text, mime_type: "text/html" }), "download");
    assert.equal(fileViewOf({ mime_type: "application/pdf" }), "pdf");
  });

  it("reads imported text with every character kept, and refuses bytes that aren't text", () => {
    const cell = "\ufeff  1. <b>Lock</b>\r\n\t锁定\r\0 \n";
    const bytes = new TextEncoder().encode(cell);
    assert.equal(importedTextOf(bytes), cell);
    assert.throws(() => importedTextOf(bytes.subarray(0, 23)));
    assert.throws(() => importedTextOf(Uint8Array.of(0x4c, 0xff)));
  });

  it("names a file's type by its extension, else its media type", () => {
    assert.equal(fileTypeLabel("Cable schedule.xlsx", "x/y"), "XLSX");
    assert.equal(fileTypeLabel("scan", "image/png"), "PNG");
    assert.equal(fileTypeLabel("notes", "application/octet-stream"), "STREAM");
  });

  it("writes the provenance and file lines from DESIGN.md", () => {
    const row = doc("asset", "conveyor", "Conveyor drive layout", {
      owner: { kind: "asset", id: "conveyor", name: "Main Conveyor C-3" },
    });
    assert.equal(
      documentProvenance(row, "parent"),
      "Parent asset · Main Conveyor C-3 · PDF · v2 · 2.8 MB",
    );
    assert.equal(documentFileLine(row.newest), "PDF · v2 · 2.8 MB");
  });

  it("starts a title from the file name", () => {
    assert.equal(
      titleFromFileName("drive-end_bearing-v8.pdf"),
      "Drive end bearing v8",
    );
    assert.equal(titleFromFileName("README"), "README");
    assert.equal(titleFromFileName(`${"x".repeat(300)}.pdf`).length, 200);
  });

  it("judges a title or note on its trimmed text", () => {
    assert.equal(documentTextProblem("   ", 200), "required");
    assert.equal(documentTextProblem(` ${"a".repeat(200)} `, 200), null);
    assert.equal(documentTextProblem("a".repeat(201), 200), "too_long");
  });
});
