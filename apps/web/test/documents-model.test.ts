import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { DocumentSummary, OwnerDocuments } from "@hum/session";
import { endsWhole } from "../src/approval-pdf.ts";
import {
  parseAssetDocuments,
  parseDocumentDetail,
  parseDocumentError,
  parseOwnerDocuments,
} from "../src/documents-api.ts";
import { words } from "../src/documents-copy.ts";
import {
  contentPath,
  documentIconOf,
  groupTitle,
  hexOf,
  isTooLarge,
  nextListState,
  ownerDocumentsList,
  partRanges,
  percentOf,
  prepareFile,
  rowActionOf,
  shownList,
  showsNewestTag,
  showsSend,
  type UploadPorts,
  uploadFile,
} from "../src/documents-model.ts";
import { pdfs } from "./pdfs.ts";

function sha256Raw(bytes: Uint8Array): Buffer {
  return createHash("sha256").update(bytes).digest();
}

describe("a PDF ready to approve", () => {
  it("ends at its last complete save, including a missing EOF line, and rejects an unfinished later save", () => {
    assert.ok(endsWhole(pdfs.whole));
    assert.ok(endsWhole(pdfs.withoutEofLine));
    for (const cut of [
      pdfs.cutInBody,
      pdfs.cutInLaterSave,
      pdfs.cutEarlyInLaterSave,
    ])
      assert.equal(endsWhole(cut), false);
  });
});

function expectedDigest(parts: Uint8Array[]): string {
  const joined = Buffer.concat(parts.map(sha256Raw));
  return createHash("sha256").update(joined).digest("hex");
}

function sampleRow(overrides: Partial<DocumentSummary> = {}): DocumentSummary {
  return {
    id: "doc-1",
    title: "Drive-end bearing assembly",
    owner: { kind: "asset", id: "a-1", name: "Drive Motor M-304" },
    newest: {
      id: "ver-1",
      number: 1,
      file_name: "bearing.pdf",
      mime_type: "application/pdf",
      byte_size: 4096,
      verified_at: "2026-12-05T12:00:00Z",
      created_by_name: "Dana Reyes",
      digest: "a".repeat(64),
      part_size: 1048576,
    },
    open_notes: null,
    archived_at: null,
    keep_on_phones: false,
    ...overrides,
  };
}

describe("prepareFile & digest contract", () => {
  it("matches the media digest scheme across single and multi-part files", async () => {
    const partSize = 65_536;
    const onePart = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    const preparedOne = await prepareFile(
      {
        name: "manual.pdf",
        type: "application/pdf",
        size: onePart.length,
        bytes: onePart,
      },
      "ver-1",
      partSize,
    );
    assert.equal(preparedOne.parts.length, 1);
    assert.equal(preparedOne.meta.part_count, 1);
    assert.equal(preparedOne.meta.part_size, partSize);
    assert.equal(
      preparedOne.parts[0]?.sha256,
      sha256Raw(onePart).toString("hex"),
    );
    assert.equal(preparedOne.meta.digest, expectedDigest([onePart]));

    const twoParts = new Uint8Array(partSize + 1024);
    for (let i = 0; i < twoParts.length; i++) twoParts[i] = i & 0xff;
    const preparedTwo = await prepareFile(
      {
        name: "drawing.png",
        type: "",
        size: twoParts.length,
        bytes: twoParts,
      },
      "ver-2",
      partSize,
    );
    assert.equal(preparedTwo.parts.length, 2);
    assert.equal(preparedTwo.meta.mime_type, "application/octet-stream");
    assert.equal(
      preparedTwo.meta.digest,
      expectedDigest([
        twoParts.subarray(0, partSize),
        twoParts.subarray(partSize),
      ]),
    );
  });

  it("formats hex and part ranges accurately", () => {
    assert.equal(hexOf(new Uint8Array([0, 15, 16, 255])), "000f10ff");
    assert.deepEqual(partRanges(150_000, 65_536), [
      { index: 0, start: 0, end: 65_536 },
      { index: 1, start: 65_536, end: 131_072 },
      { index: 2, start: 131_072, end: 150_000 },
    ]);
  });
});

describe("uploadFile", () => {
  it("resumes by sending only missing parts and reporting progress", async () => {
    const partSize = 65_536;
    const bytes = new Uint8Array(partSize * 2 + 100);
    const prepared = await prepareFile(
      { name: "spec.pdf", type: "application/pdf", size: bytes.length, bytes },
      "ver-resume",
      partSize,
    );
    const sentIndices: number[] = [];
    const progress: number[] = [];
    const ports: UploadPorts<string> = {
      start: async () => ({
        ok: true,
        value: {
          document_id: "doc-1",
          version_id: "ver-resume",
          part_size: partSize,
          part_count: 3,
        },
      }),
      parts: async () => ({
        ok: true,
        value: { received: [0], verified_at: null },
      }),
      put: async (_id, index) => {
        sentIndices.push(index);
        return {
          ok: true,
          value: {
            received: [0, ...sentIndices],
            verified_at: index === 2 ? "2026-12-05T12:00:00Z" : null,
          },
        };
      },
    };
    const result = await uploadFile(prepared, ports, (n) => progress.push(n));
    assert.equal(result.ok, true);
    assert.deepEqual(sentIndices, [1, 2]);
    assert.deepEqual(progress, [partSize, partSize * 2, bytes.length]);
  });

  it("short-circuits when Hum already verified the version", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const prepared = await prepareFile(
      { name: "a.pdf", type: "application/pdf", size: 4, bytes },
      "ver-done",
      65_536,
    );
    let puts = 0;
    const progress: number[] = [];
    const result = await uploadFile(
      prepared,
      {
        start: async () => ({
          ok: true,
          value: {
            document_id: "doc-1",
            version_id: "ver-done",
            part_size: 65_536,
            part_count: 1,
          },
        }),
        parts: async () => ({
          ok: true,
          value: { received: [0], verified_at: "2026-12-05T12:00:00Z" },
        }),
        put: async () => {
          puts++;
          return { ok: false, error: "unexpected" };
        },
      },
      (n) => progress.push(n),
    );
    assert.equal(result.ok, true);
    assert.equal(puts, 0);
    assert.deepEqual(progress, [4]);
  });

  it("stops and returns the error when a part fails", async () => {
    const bytes = new Uint8Array(65_536 + 10);
    const prepared = await prepareFile(
      { name: "a.pdf", type: "application/pdf", size: bytes.length, bytes },
      "ver-err",
      65_536,
    );
    let puts = 0;
    const result = await uploadFile(prepared, {
      start: async () => ({
        ok: true,
        value: {
          document_id: "doc-1",
          version_id: "ver-err",
          part_size: 65_536,
          part_count: 2,
        },
      }),
      parts: async () => ({
        ok: true,
        value: { received: [], verified_at: null },
      }),
      put: async () => {
        puts++;
        return { ok: false, error: "no_connection" };
      },
    });
    assert.deepEqual(result, { ok: false, error: "no_connection" });
    assert.equal(puts, 1);
  });
});

describe("file helpers and row actions", () => {
  it("judges size limits, progress percentages and content URLs", () => {
    assert.equal(isTooLarge(100, 100), false);
    assert.equal(isTooLarge(101, 100), true);
    assert.equal(percentOf(0, 0), 0);
    assert.equal(percentOf(50, 200), 25);
    assert.equal(percentOf(250, 200), 100);
    assert.equal(
      contentPath("ver/1"),
      "/api/document-versions/ver%2F1/content",
    );
    assert.equal(
      contentPath("ver-1", true),
      "/api/document-versions/ver-1/content?download=1",
    );
  });

  it("picks row icons, open vs download actions and Needs update badge", () => {
    assert.equal(documentIconOf("wiring.png", "image/png"), "image");
    assert.equal(
      documentIconOf(
        "cable-schedule.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
      "table",
    );
    assert.equal(documentIconOf("manual.pdf", "application/pdf"), "doc");

    const pdfRow = sampleRow();
    assert.equal(rowActionOf(pdfRow), "open");

    const xlsxRow = sampleRow({
      newest: {
        ...pdfRow.newest,
        file_name: "cable.xlsx",
        mime_type:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      open_notes: 2,
    });
    assert.equal(rowActionOf(xlsxRow), "download");
  });
});

describe("list state and owner shaping", () => {
  it("keeps the last shown list across a failed refresh and recovers on retry", () => {
    const first = { items: ["a"] };
    let state = nextListState<typeof first>(
      { kind: "loading" },
      {
        kind: "loaded",
        value: first,
      },
    );
    assert.deepEqual(shownList(state), first);

    state = nextListState(state, { kind: "refresh" });
    assert.equal(state.kind, "ready");
    assert.equal(state.refreshing, true);

    state = nextListState(state, { kind: "failed" });
    assert.deepEqual(state, { kind: "failed", last: first });
    assert.deepEqual(shownList(state), first);

    state = nextListState(state, { kind: "refresh" });
    assert.deepEqual(state, { kind: "ready", value: first, refreshing: true });
  });

  it("does not restore restricted documents during retry after denial", () => {
    const denied = nextListState(
      { kind: "ready", value: ["drawing"], refreshing: true },
      { kind: "denied" },
    );
    assert.equal(shownList(denied), null);
    assert.equal(shownList(nextListState(denied, { kind: "refresh" })), null);
  });

  it("shapes OwnerDocuments into a single ungrouped list or empty groups", () => {
    const base: OwnerDocuments = {
      owner: { kind: "location", id: "loc-1", name: "Line 3" },
      documents: [],
      powers: {
        open: true,
        edit: false,
        note: false,
        approve: false,
        use_version: false,
        keep_on_phones: false,
      },
      max_file_bytes: 100 * 1024 * 1024,
    };
    assert.deepEqual(ownerDocumentsList(base).groups, []);
    assert.equal(ownerDocumentsList(base).count, 0);

    const row = sampleRow();
    const populated = ownerDocumentsList({ ...base, documents: [row] });
    assert.equal(populated.count, 1);
    assert.deepEqual(populated.groups, [{ source: null, documents: [row] }]);
  });
});

describe("document API parsers", () => {
  it("parses document errors including file_too_large with live cap", () => {
    assert.deepEqual(
      parseDocumentError({
        error: "file_too_large",
        max_file_bytes: 52_428_800,
      }),
      { error: "file_too_large", max_file_bytes: 52_428_800 },
    );
    assert.deepEqual(
      parseDocumentError({
        error: "invalid",
        field: "title",
        problem: "too_long",
      }),
      { error: "invalid", field: "title", problem: "too_long" },
    );
    assert.equal(parseDocumentError({ error: "unknown_thing" }), null);
  });

  it("parses asset, owner and detail payloads", () => {
    const row = sampleRow();
    const asset = parseAssetDocuments({
      groups: [{ source: "asset", documents: [row] }],
      count: 1,
      powers: {
        open: true,
        edit: true,
        note: true,
        approve: false,
        use_version: false,
        keep_on_phones: false,
      },
      max_file_bytes: 104_857_600,
    });
    assert.equal(asset.count, 1);
    assert.equal(asset.groups[0]?.source, "asset");

    const owner = parseOwnerDocuments({
      owner: { kind: "location", id: "l-1", name: "Line 3" },
      documents: [row],
      powers: {
        open: true,
        edit: false,
        note: true,
        approve: false,
        use_version: false,
        keep_on_phones: false,
      },
      max_file_bytes: 104_857_600,
    });
    assert.equal(owner.documents.length, 1);

    const detail = parseDocumentDetail({
      id: row.id,
      title: row.title,
      owner: row.owner,
      archived_at: null,
      versions: [row.newest],
      notes: [
        {
          id: "n-1",
          note: "Update torque spec",
          version_number: 1,
          created_at: "2026-12-05T13:00:00Z",
          created_by_name: "Sam Chen",
        },
      ],
      powers: {
        open: true,
        edit: true,
        note: true,
        approve: false,
        use_version: false,
        keep_on_phones: false,
      },
      max_file_bytes: 104_857_600,
    });
    assert.equal(detail.notes[0]?.note, "Update torque spec");
  });
});

describe("source subheads", () => {
  const fromOwner = (kind: "asset" | "location" | "asset_type", name: string) =>
    sampleRow({ owner: { kind, id: `${kind}-${name}`, name } });

  it("names the one owner the rows come from, in sentence case", () => {
    assert.equal(
      groupTitle({
        source: "location",
        documents: [fromOwner("location", "Line 3")],
      }),
      "From location Line 3",
    );
    assert.equal(
      groupTitle({
        source: "asset_type",
        documents: [fromOwner("asset_type", "Drive motor")],
      }),
      "From asset type Drive motor",
    );
    assert.equal(
      groupTitle({
        source: "parent",
        documents: [fromOwner("asset", "Line 3 conveyor")],
      }),
      "From Line 3 conveyor",
    );
    assert.equal(
      groupTitle({
        source: "asset",
        documents: [fromOwner("asset", "Drive Motor M-304")],
      }),
      "On this asset",
    );
  });

  it("falls back to the source's name when its rows come from more than one owner", () => {
    assert.equal(
      groupTitle({
        source: "parent",
        documents: [
          fromOwner("asset", "Line 3 conveyor"),
          fromOwner("asset", "Line 3"),
        ],
      }),
      "Parent assets",
    );
  });
});

describe("the Newest tag", () => {
  const v = (id: string, number: number) => ({
    ...sampleRow().newest,
    id,
    number,
  });

  it("hides when the person sees only the issued version", () => {
    assert.equal(showsNewestTag([v("v1", 1)], "v1"), false);
  });

  it("shows when there are versions to tell apart, or none is issued", () => {
    assert.equal(showsNewestTag([v("v2", 2), v("v1", 1)], "v1"), true);
    assert.equal(showsNewestTag([v("v1", 1)], null), true);
  });
});

describe("Use vN words", () => {
  it("say who opens what, and what happens if work starts first", () => {
    assert.equal(
      words.useBody("WO-0002", 2, 3),
      "People on WO-0002 will open v3 instead of v2. If work starts first, it keeps v2.",
    );
    assert.equal(words.keepVersion(2), "Keep v2");
    assert.equal(words.use(3), "Use v3");
  });
});

describe("a document form's send action (#438)", () => {
  it("is hidden offline, so a typed note or picked file waits with no dead button", () => {
    assert.equal(showsSend(false, false), false);
  });

  it("says offline what stays on the page and when to send it, never that it is kept (#465)", () => {
    assert.equal(
      words.noteNoConnection,
      "No connection. Your note stays here. Send it when you’re back online.",
    );
    assert.equal(
      words.noConnection,
      "No connection. Your file and title stay here. Upload them when you’re back online.",
    );
  });

  it("shows online, and stays on a send already under way when the connection drops", () => {
    assert.equal(showsSend(true, false), true);
    assert.equal(showsSend(false, true), true);
  });
});

describe("document length words", () => {
  it("writes the limits with a thousands comma (DESIGN.md)", () => {
    assert.equal(
      words.problems.too_long("note"),
      "Use 1,000 characters or fewer.",
    );
    assert.equal(
      words.problems.too_long("title"),
      "Use 200 characters or fewer.",
    );
  });
});
