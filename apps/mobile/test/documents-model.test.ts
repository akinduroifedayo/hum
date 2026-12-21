import assert from "node:assert/strict";
import { test } from "node:test";
import type { DocumentSummary } from "@hum/session";
import {
  documentCopy,
  documentEditActions,
  documentList,
  documentPreviewHeight,
  fileIcon,
  planParts,
  prepareDocument,
  uploadDocument,
} from "../src/documents/model.ts";

test("fits portrait and landscape pages while leaving room to page at large text", () => {
  assert.equal(documentPreviewHeight(374, 914, 1, 1.29), 482);
  assert.equal(documentPreviewHeight(374, 914, 1, 0.75), 281);
  assert.equal(documentPreviewHeight(374, 914, 1.8, 1.5), 420);
  assert.equal(documentPreviewHeight(820, 390, 1, 1.3), 222);
  assert.equal(documentPreviewHeight(320, 568, 1, null), 324);
  assert.equal(documentPreviewHeight(320, 568, 1, 0.05), 120);
});

const owner = { kind: "asset", id: "asset", name: "Drive motor" } as const;
const row: DocumentSummary = {
  id: "manual",
  title: "Manual",
  owner,
  newest: {
    id: "version",
    number: 1,
    file_name: "manual.pdf",
    mime_type: "application/pdf",
    byte_size: 11,
    verified_at: "2026-12-05",
    created_by_name: "Planner",
    digest: "a".repeat(64),
    part_size: 1048576,
  },
  open_notes: null,
  archived_at: null,
  keep_on_phones: false,
};
const powers = {
  open: true,
  edit: false,
  note: false,
  approve: false,
  use_version: false,
  keep_on_phones: false,
};

test("asset documents follow source order, count each document once and omit archived rows", () => {
  const list = documentList({
    powers,
    count: 4,
    max_file_bytes: 100,
    groups: [
      { source: "location", documents: [{ ...row, id: "location-doc" }] },
      {
        source: "parent",
        documents: [row, { ...row, id: "archived", archived_at: "then" }],
      },
      { source: "asset", documents: [row] },
    ],
  });
  assert.equal(list.count, 2);
  assert.deepEqual(
    list.groups.map((group) => group.source),
    ["asset", "location"],
  );
});

test("owner lists show their own documents", () => {
  assert.equal(
    documentList({
      owner: { kind: "location", id: "line", name: "Line 3" },
      documents: [row],
      powers,
      max_file_bytes: 100,
    }).count,
    1,
  );
});

test("record documents show Add and the Replace/Archive group only online with the matching power", () => {
  assert.deepEqual(documentEditActions(false, true, true), {
    add: false,
    edit: false,
  });
  assert.deepEqual(documentEditActions(true, true, true), {
    add: true,
    edit: true,
  });
  assert.deepEqual(documentEditActions(true, false, true), {
    add: false,
    edit: true,
  });
  assert.deepEqual(documentEditActions(true, true, false), {
    add: true,
    edit: false,
  });
  assert.deepEqual(documentEditActions(true, false, false), {
    add: false,
    edit: false,
  });
});

test("XLSX downloads use the table icon", () => {
  assert.equal(
    fileIcon({
      mime_type: "application/octet-stream",
      file_name: "parts.xlsx",
    }),
    "table",
  );
});

test("file limit copy includes the current cap", () => {
  assert.equal(
    documentCopy.tooLarge(1024),
    "File is too large. File size limit: 1 KB.",
  );
  assert.equal(documentCopy.connection, "Connection needed");
});

test("a resume sends only missing parts or retries verification on the last part", () => {
  assert.deepEqual(planParts(10, 4, { received: [0, 2], verified_at: null }), {
    sent: 6,
    missing: [1],
  });
  assert.deepEqual(
    planParts(10, 4, { received: [0, 1, 2], verified_at: null }),
    {
      sent: 10,
      missing: [2],
    },
  );
});

test("upload reads only missing parts after hashing and reports verified progress", async () => {
  const file = {
    uri: "fixture",
    name: "manual.pdf",
    mime: "application/pdf",
    size: 1_048_577,
    versionId: "v1",
  };
  const read = async (_uri: string, _offset: number, length: number) =>
    new Uint8Array(length);
  const prepared = await prepareDocument(file, read);
  assert.equal(prepared.meta.digest.length, 64);
  const last = prepared.meta.part_count - 1;
  const have = Array.from({ length: last }, (_, i) => i);
  const progress: number[] = [];
  const result = await uploadDocument(
    file,
    prepared,
    { kind: "new", owner, title: "Manual" },
    {
      start: async (_, meta) => ({
        kind: "ok",
        value: { ...meta, document_id: "manual" },
      }),
      parts: async () => ({
        kind: "ok",
        value: { received: have, verified_at: null },
      }),
      put: async (id, index, bytes, hash) => {
        assert.equal(id, "v1");
        assert.equal(index, last);
        assert.equal(bytes.length, 1);
        assert.equal(
          hash,
          "6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d",
        );
        return {
          kind: "ok",
          value: { received: [...have, last], verified_at: "now" },
        };
      },
    },
    read,
    (value) => progress.push(value),
  );
  assert.equal(result.kind, "ok");
  assert.deepEqual(progress, [file.size - 1, file.size]);
});
