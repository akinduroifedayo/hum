import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import {
  type DocumentSummary,
  type WorkOrderDocuments as Documents,
  documentPowers,
  type InstructionFile,
  type InstructionRecord,
  type Role,
  workOrderDocumentsView,
} from "@hum/session";
import { openForApproval } from "../src/approval-pdf.ts";
import {
  approvalAssetsProblem,
  decodersFolder,
} from "../src/approval-pdf-assets.ts";
import {
  createDocumentsApi,
  fetchApprovalFile,
  fetchImportedText,
  parseDocumentError,
  parseWorkOrderDocuments,
} from "../src/documents-api.ts";
import { words } from "../src/documents-copy.ts";
import { type ListState, nextListState } from "../src/documents-model.ts";
import {
  approvalOf,
  approvalRefusal,
  approveOffer,
  instructionRowView,
  postApprovalOnce,
  replacementNote,
  sectionActions,
  showsKeepOnPhones,
  technicalChips,
  useVersionRefusal,
  type ViewerReport,
  type Viewing,
  viewingAfter,
} from "../src/work-order-documents-model.ts";
import { pdfs } from "./pdfs.ts";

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

describe("a PM's imported safety text (#1484)", () => {
  const cell = "\ufeff 1. <b>Lock</b>\r\n\t锁定 \r";
  const bytes = new TextEncoder().encode(cell);
  const text = {
    ...file("steps", 1),
    file_name: "steps.txt",
    mime_type: "text/plain",
    byte_size: bytes.length,
    digest: createHash("sha256")
      .update(createHash("sha256").update(bytes).digest())
      .digest("hex"),
    imported_text: true as const,
  };
  const arrive = (body: Uint8Array, status = 200) =>
    fetchImportedText(
      text,
      "/api/document-versions/steps/content",
      new AbortController().signal,
      async () => new Response(new Uint8Array(body), { status }),
    );

  it("opens and offers approval as the import's text, and never as another text file", () => {
    const { imported_text, ...plain } = text;
    const views = [text, plain].map((version) => {
      const row = rowFor("Supervisor", lockout([version], null));
      assert.ok(row);
      const offer = approveOffer({
        approve: { versionId: "steps", number: 1, current: true },
        onScreen: row.open,
        viewing: { kind: "rendered", versionId: "steps", digest: text.digest },
        online: true,
        newest: 1,
      });
      return [instructionRowView(row, true).waiting?.needsPdf, offer.kind];
    });
    assert.deepEqual(views, [
      [false, "approve"],
      [true, "needs_pdf"],
    ]);
  });

  it("keeps Hum's word on it through the answer, and takes no other value for it", () => {
    const row = rowFor("Supervisor", lockout([text], null));
    const parsed = (sent: unknown) => {
      const [read] = parseWorkOrderDocuments({
        instructions: [sent],
        groups: [],
        powers: powersOf("Supervisor"),
        max_file_bytes: 1,
      }).instructions;
      return [read?.open.imported_text, read?.state.waiting?.imported_text];
    };
    assert.deepEqual(parsed(row), [true, true]);
    assert.deepEqual(
      parsed(
        JSON.parse(
          JSON.stringify(row).replaceAll(
            '"imported_text":true',
            '"imported_text":"yes"',
          ),
        ),
      ),
      [undefined, undefined],
    );
  });

  it("is read whole and exact, or not at all", async () => {
    assert.deepEqual(await arrive(bytes), { text: cell, digest: text.digest });
    const other = bytes.slice();
    other[4] = 0x32;
    await assert.rejects(arrive(other), /isn't Hum's copy/);
    await assert.rejects(arrive(bytes.subarray(0, 9)), /incomplete/);
    await assert.rejects(arrive(bytes, 404), /didn't arrive/);
  });
});

describe("instruction rows (DESIGN.md Work order states #173)", () => {
  const v2 = file("v2", 2, true);
  const v3 = file("v3", 3);
  const issuedV2 = lockout([v2, v3], "v2");

  it("a Supervisor sees the issued safety row with a quiet waiting line that opens the waiting version", () => {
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
      open: { version_id: "v3", number: 3 },
      needsPdf: false,
    });
    assert.ok(view.waiting?.open);
    assert.equal(words.reviewVersion(view.waiting.open.number), "Review v3");
  });

  it("the Planner sees the waiting line with nothing to open, and Use vN only for an approved newer version", () => {
    const row = rowFor("Planner", issuedV2);
    assert.ok(row);
    const view = instructionRowView(row, true);
    assert.deepEqual(view.waiting, {
      text: "v3 waiting for approval",
      open: null,
      needsPdf: false,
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
      open: null,
      needsPdf: false,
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

  it("offline hides the approver's way in and Use vN but keeps the waiting line", () => {
    const supervisor = rowFor("Supervisor", issuedV2);
    assert.ok(supervisor);
    assert.deepEqual(instructionRowView(supervisor, false).waiting, {
      text: "v3 waiting for approval",
      open: null,
      needsPdf: false,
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

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const wasmUrl =
  dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")) +
  "/wasm/";
const { createCanvas } = createRequire(
  import.meta.resolve("pdfjs-dist/package.json"),
)("@napi-rs/canvas");

async function drawFirstPage(bytes: Uint8Array) {
  const worker = pdfjs.PDFWorker.create({});
  try {
    const doc = await openForApproval(pdfjs, bytes, { wasmUrl, worker });
    try {
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = createCanvas(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      const pixels: Uint8ClampedArray = canvas
        .getContext("2d")
        .getImageData(0, 0, viewport.width, viewport.height).data;
      return pixels.some(
        (red, index) =>
          index % 4 === 0 && red < 100 && pixels[index + 3] === 255,
      );
    } finally {
      await doc.loadingTask.destroy();
    }
  } finally {
    worker.destroy();
  }
}

describe("when Approve vN may appear (the matrix, web)", () => {
  const pdf = (id: string) => ({ id, mime_type: "application/pdf" });
  const png = (id: string) => ({ id, mime_type: "image/png" });
  const DOCX =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const docx = (id: string) => ({ id, mime_type: DOCX });
  const v2 = { versionId: "v2", number: 2, current: true };
  const viewing = (...reports: ViewerReport[]) =>
    reports.reduce<Viewing>(viewingAfter, null);
  const opening = (versionId: string): ViewerReport => ({
    kind: "opening",
    versionId,
  });
  const rendered = (
    versionId: string,
    digest = "b".repeat(64),
  ): ViewerReport => ({
    kind: "rendered",
    versionId,
    digest,
  });
  const failed = (versionId: string): ViewerReport => ({
    kind: "failed",
    versionId,
  });
  const offer = (over: Partial<Parameters<typeof approveOffer>[0]>) =>
    approveOffer({
      approve: v2,
      onScreen: pdf("v2"),
      viewing: viewing(opening("v2"), rendered("v2")),
      online: true,
      newest: 2,
      ...over,
    }).kind;
  const reads = async (bytes: Uint8Array) => {
    const opened = await openForApproval(pdfjs, bytes, { wasmUrl });
    const pages = opened.numPages;
    await opened.loadingTask.destroy();
    return pages;
  };

  it("1. loading or a slow network: hidden until the file renders", () => {
    assert.equal(offer({ viewing: null }), "none");
    assert.equal(offer({ viewing: viewing(opening("v2")) }), "none");
  });

  it("2. failed to load: hidden; Try again that renders shows it", () => {
    const stopped = viewing(opening("v2"), failed("v2"));
    assert.equal(offer({ viewing: stopped }), "none");
    assert.equal(
      offer({ viewing: viewingAfter(stopped, rendered("v2")) }),
      "none",
      "a late canvas report after failure must wait for Try again",
    );
    const retrying = viewingAfter(stopped, opening("v2"));
    assert.equal(offer({ viewing: retrying }), "none");
    assert.equal(
      offer({ viewing: viewingAfter(retrying, rendered("v2")) }),
      "approve",
    );
  });

  it("3a. a PDF cut short inside its body doesn't open, so hidden", async () => {
    await assert.rejects(reads(pdfs.cutInBody));
    await assert.rejects(reads(pdfs.cutEarlyInLaterSave));
    await assert.rejects(
      reads(pdfs.cutInLaterSave),
      "pdf.js alone would open the whole file that came before the cut",
    );
    assert.equal(
      offer({ viewing: viewing(opening("v2"), failed("v2")) }),
      "none",
    );
  });

  it("3a'. a PDF missing only its last %%EOF line reads whole: shown", async () => {
    assert.equal(await reads(pdfs.withoutEofLine), 1);
  });

  it("3b. a PDF with %PDF- and %%EOF but a broken body doesn't open, so hidden", async () => {
    await assert.rejects(reads(pdfs.brokenBody));
    await assert.rejects(
      reads(pdfs.pageWithError),
      "pdf.js would skip the error and draw the rest of the page",
    );
    await assert.rejects(
      reads(pdfs.pictureThatFails),
      "pdf.js would draw the page without its picture",
    );
  });

  it("4. a PDF or image that rendered: shown", async () => {
    assert.equal(await reads(pdfs.whole), 1);
    assert.equal(offer({}), "approve");
    assert.equal(offer({ onScreen: png("v2") }), "approve");
  });

  it("3c. damage on a later page prevents approval before scrolling", async () => {
    for (const damaged of [
      pdfs.cutInLaterPage,
      pdfs.laterPageWithError,
      pdfs.laterPageWithPictureThatFails,
    ])
      await assert.rejects(reads(damaged));
    assert.equal(await reads(pdfs.twoPages), 2);
  });

  it("3d. the JBIG2 and JPEG 2000 pictures decode for approval", async () => {
    for (const scanned of [pdfs.jbig2Picture, pdfs.jpxPicture])
      assert.ok(
        await drawFirstPage(scanned),
        "the scanner's dark quadrant was drawn",
      );
  });

  it("4b. an image that fails to decode: hidden", () => {
    const stopped = viewing(opening("v2"), failed("v2"));
    assert.equal(offer({ onScreen: png("v2"), viewing: stopped }), "none");
  });

  it("5. a type Hum can't preview: no Approve and nothing to open, asks for a PDF or image, download or not", () => {
    assert.equal(offer({ onScreen: docx("v2"), viewing: null }), "needs_pdf");
    assert.equal(offer({ onScreen: docx("v2") }), "needs_pdf");
    assert.equal(
      words.approveNeedsPdf,
      "Upload this procedure as a PDF or image to approve it.",
    );
    const draft = rowFor(
      "Supervisor",
      lockout([{ ...file("v1", 1), mime_type: DOCX }], null),
    );
    assert.ok(draft);
    assert.deepEqual(instructionRowView(draft, true).waiting, {
      text: "Waiting for approval · not shown on field work",
      open: null,
      needsPdf: true,
    });
    const issued = rowFor(
      "Supervisor",
      lockout(
        [file("v1", 1, true), { ...file("v2", 2), mime_type: DOCX }],
        "v1",
      ),
    );
    assert.ok(issued);
    assert.deepEqual(instructionRowView(issued, true).waiting, {
      text: "v2 waiting for approval",
      open: null,
      needsPdf: true,
    });
  });

  it("6. another version opened from history: hidden; back on vN, hidden until it renders again", () => {
    const onV1 = viewing(
      opening("v2"),
      rendered("v2"),
      opening("v1"),
      rendered("v1"),
    );
    assert.equal(offer({ onScreen: pdf("v1"), viewing: onV1 }), "none");
    const back = viewingAfter(onV1, opening("v2"));
    assert.equal(offer({ viewing: back }), "none");
    assert.equal(
      offer({ viewing: viewingAfter(back, rendered("v2")) }),
      "approve",
    );
  });

  it("7. a late report from a version no longer on screen is ignored", () => {
    const onV2 = viewing(opening("v1"), opening("v2"), rendered("v2"));
    assert.equal(
      offer({ viewing: viewingAfter(onV2, rendered("v1")) }),
      "approve",
    );
    assert.equal(
      offer({ viewing: viewingAfter(onV2, failed("v1")) }),
      "approve",
    );
    const loading = viewing(opening("v1"), opening("v2"));
    assert.equal(
      offer({ viewing: viewingAfter(loading, rendered("v1")) }),
      "none",
    );
  });

  it("8. offline, before or after the file rendered: hidden", () => {
    assert.equal(
      offer({ online: false, viewing: viewing(opening("v2")) }),
      "none",
    );
    assert.equal(offer({ online: false }), "none");
    assert.equal(offer({ online: false, onScreen: docx("v2") }), "none");
  });

  it("9. a newer version arrived: Approve vN stays, bound to vN, with the note naming the newer one", () => {
    assert.deepEqual(
      approveOffer({
        approve: v2,
        onScreen: pdf("v2"),
        viewing: viewing(opening("v2"), rendered("v2")),
        online: true,
        newest: 3,
      }),
      { kind: "approve", newer: 3, digest: "b".repeat(64) },
    );
    assert.equal(
      words.approveNewer(3, 2),
      "v3 is newer. This approves v2 only.",
    );
  });

  describe("10. what Hum's answer offers", () => {
    it("distinguishes a withdrawn offer, an unapprovable file and a retryable failure", () => {
      for (const error of [
        "not_allowed",
        "document_version_not_waiting",
      ] as const)
        assert.deepEqual(approvalRefusal({ error }), {
          text: "You can’t approve this version now. Hum’s answer changed; ask an admin if that’s wrong.",
          invalidate: true,
        });
      assert.deepEqual(approvalRefusal({ error: "document_not_approvable" }), {
        text: words.approveNeedsPdf,
        invalidate: true,
      });
      for (const failure of [
        { error: "no_connection" },
        { error: "server_error", status: 503 },
      ] as const)
        assert.deepEqual(approvalRefusal(failure), {
          text: "Couldn’t approve this version. Try again.",
          invalidate: false,
        });
    });
    const answer = (role: Role, record: InstructionRecord): Documents => ({
      ...workOrderDocumentsView(
        { issued_fixed: false, instructions: [record], chain, technical: [] },
        powersOf(role),
      ),
      powers: powersOf(role),
      max_file_bytes: 1000,
    });
    const waitingV2 = lockout([file("v1", 1, true), file("v2", 2)], "v1");
    const loaded = (value: Documents): ListState<Documents> => ({
      kind: "ready",
      value,
      refreshing: false,
    });
    const supervisor = loaded(answer("Supervisor", waitingV2));

    it("offers the waiting version to a role that approves", () => {
      assert.deepEqual(approvalOf(supervisor, "lockout"), v2);
    });

    it("a role not offered approval, or nothing waiting: hidden", () => {
      assert.equal(offer({ approve: null }), "none");
      assert.equal(
        approvalOf(loaded(answer("Planner", waitingV2)), "lockout"),
        null,
      );
      const approved = lockout(
        [file("v1", 1, true), file("v2", 2, true)],
        "v1",
      );
      assert.equal(
        approvalOf(loaded(answer("Supervisor", approved)), "lockout"),
        null,
      );
    });

    it("a refused approval hides Approve until Hum answers again, and for good when the role is gone", () => {
      const asking = nextListState(supervisor, { kind: "refresh" });
      assert.equal(offer({ approve: approvalOf(asking, "lockout") }), "none");
      const roleLost = nextListState(asking, {
        kind: "loaded",
        value: answer("Planner", waitingV2),
      });
      assert.equal(offer({ approve: approvalOf(roleLost, "lockout") }), "none");
      const unanswered = nextListState(asking, { kind: "failed" });
      assert.equal(
        offer({ approve: approvalOf(unanswered, "lockout") }),
        "none",
      );
      const stillOffered = nextListState(asking, {
        kind: "loaded",
        value: answer("Supervisor", waitingV2),
      });
      assert.equal(
        offer({ approve: approvalOf(stillOffered, "lockout") }),
        "approve",
      );
      assert.equal(
        words.approveFailed,
        "Couldn’t approve this version. Try again.",
      );
    });
  });
});

describe("approval submission", () => {
  it("posts the digest of the exact rendered parts and withdraws Approve on mismatch until a fresh viewing renders", async () => {
    const bytes = pdfs.jpxPicture;
    const partSize = 256;
    const parts = [];
    for (let at = 0; at < bytes.length; at += partSize)
      parts.push(
        createHash("sha256")
          .update(bytes.subarray(at, at + partSize))
          .digest(),
      );
    const expected = createHash("sha256")
      .update(Buffer.concat(parts))
      .digest("hex");
    const fetched = await fetchApprovalFile(
      "/api/document-versions/v2/content",
      bytes.length,
      partSize,
      new AbortController().signal,
      async () => new Response(bytes),
    );
    assert.ok(await drawFirstPage(fetched.bytes));
    const digest = fetched.digest;
    const onScreen = {
      id: "v2",
      mime_type: "application/pdf",
      digest: "a".repeat(64),
    };
    const approve = { versionId: "v2", number: 2, current: true };
    const offer = (viewing: Viewing) =>
      approveOffer({ approve, onScreen, viewing, online: true, newest: 3 });
    const opening = { kind: "opening", versionId: "v2" } as const;
    const drawn = { kind: "rendered", versionId: "v2", digest } as const;
    const viewing = viewingAfter(opening, drawn);
    const action = offer(viewing);
    assert.ok(action.kind === "approve");
    const api = createDocumentsApi(async (url, init) => {
      assert.equal(url, "/api/document-versions/v2/approve");
      assert.deepEqual(JSON.parse(String(init?.body)), { digest: expected });
      assert.notEqual(
        expected,
        onScreen.digest,
        "the metadata describes Hum's other copy",
      );
      return Response.json(
        { error: "document_digest_mismatch" },
        { status: 409 },
      );
    });
    const result = await api.approve(approve.versionId, action.digest);
    assert.ok(!result.ok);
    assert.deepEqual(approvalRefusal(result.error), {
      text: "What’s on screen doesn’t match Hum’s file. Open it again, then approve.",
      invalidate: true,
    });
    const refused = viewingAfter(viewing, { kind: "refused", versionId: "v2" });
    assert.equal(
      offer(viewingAfter(refused, drawn)).kind,
      "none",
      "a repaint of the rejected copy",
    );
    const reopened = viewingAfter(refused, opening);
    assert.equal(offer(reopened).kind, "none");
    assert.equal(offer(viewingAfter(reopened, drawn)).kind, "approve");
  });

  it("11. a second click while the POST is pending sends nothing and the control stays busy", async () => {
    const posting = { current: false };
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const busy: boolean[] = [];
    let calls = 0;
    const click = () =>
      postApprovalOnce(
        posting,
        (value) => busy.push(value),
        async () => {
          calls++;
          await pending;
        },
      );
    const first = click();
    await click();
    assert.deepEqual(busy, [true]);
    assert.equal(calls, 1);
    release();
    await first;
    assert.deepEqual(busy, [true, false]);
  });

  it("12. the build requires a JavaScript worker and all its same-origin decoders", () => {
    const worker = "assets/pdf.worker.min-invented.js";
    const decoders = [
      "jbig2.wasm",
      "openjpeg.wasm",
      "jbig2_nowasm_fallback.js",
      "openjpeg_nowasm_fallback.js",
      "qcms_bg.wasm",
    ].map((name) => decodersFolder(pdfjs.version) + name);
    const assets = [worker, ...decoders];
    assert.equal(approvalAssetsProblem(assets, pdfjs.version), null);
    for (const file of assets)
      assert.ok(
        approvalAssetsProblem(
          assets.filter((f) => f !== file),
          pdfjs.version,
        ),
        file,
      );
    assert.ok(
      approvalAssetsProblem(
        [...assets, "assets/pdf.worker-old.mjs"],
        pdfjs.version,
      ),
    );
  });
});

it("approving a file that replaces a PM's imported safety text says what happens to the PM", () => {
  const text = {
    id: "text",
    number: 1,
    mime_type: "text/plain",
    imported_text: true as const,
  };
  const pdf = { id: "pdf", number: 2, mime_type: "application/pdf" };
  const photo = { id: "photo", number: 3, mime_type: "image/png" };
  const all = [photo, pdf, text];
  assert.equal(replacementNote(all, "text"), null);
  assert.equal(replacementNote([photo, pdf], "pdf"), null);
  assert.match(replacementNote(all, "pdf") ?? "", /^v2 .*switches the PM off/);
  assert.match(replacementNote(all, "photo") ?? "", /^Only a PDF .*v3/);
});
