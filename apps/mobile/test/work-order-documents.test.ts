import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type {
  DocumentPowers,
  InstructionFile,
  InstructionRow,
  WorkOrderDocumentsView,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { documentsApi } from "../src/documents/api.ts";
import {
  approveProblem,
  approvesOnScreen,
  availabilityOf,
  workOrderDocumentsCopy as copy,
  findRow,
  listToRead,
  mayAddInstruction,
  type ReadingRow,
  readingList,
  rowActions,
  runDocumentAction,
  shownCopy,
  statusIcon,
  technicalGroupTitle,
  useVersionProblem,
  viewerVersion,
  waitingEntry,
} from "../src/documents/work-order-documents.ts";
import { fileDigest } from "../src/work-orders/media.ts";
import { pdfs } from "./pdfs.ts";

// The phone's Instructions and documents on a work order (#173). Sample:
// Dallas Plant 02, WO-0002 on Pump P-101.

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const { createCanvas } = createRequire(
  import.meta.resolve("pdfjs-dist/package.json"),
)("@napi-rs/canvas");
// The viewer the phone ships: its own script is the last one in the file,
// after pdf.js, and its decoders sit in a data block.
const bundledViewer = fileURLToPath(
  new URL("../src/documents/pdf-viewer.html", import.meta.url),
);
const viewer = readFileSync(bundledViewer, "utf8");
const viewerScript = viewer.slice(
  viewer.lastIndexOf('<script type="module">') +
    '<script type="module">'.length,
  viewer.lastIndexOf("</script>"),
);
const viewerDecoders =
  /<script type="application\/json" id="decoders">(.*)<\/script>/.exec(
    viewer,
  )?.[1];

type ViewerMessage = { page?: number; pages?: number; error?: boolean };

/**
 * Runs the phone viewer's own script on a PDF with real pdf.js and a real
 * canvas, the way the WebView does, and answers the first thing it tells the
 * app.
 */
function viewerSays(
  bytes: Uint8Array,
  name: "approve.html" | "preview.html",
): Promise<ViewerMessage> {
  return new Promise((resolve) => {
    const canvas = Object.assign(createCanvas(1, 1), { style: {} });
    class Request {
      response: ArrayBufferLike | null = null;
      onload = () => {};
      open() {}
      send() {
        this.response = bytes.slice().buffer;
        queueMicrotask(() => this.onload());
      }
    }
    new Function(
      "window",
      "document",
      "location",
      "devicePixelRatio",
      "XMLHttpRequest",
      "globalThis",
      viewerScript,
    )(
      {
        ReactNativeWebView: {
          postMessage: (data: string) => resolve(JSON.parse(data)),
        },
      },
      {
        querySelector: () => canvas,
        getElementById: () => ({ textContent: viewerDecoders }),
        documentElement: { clientWidth: 390 },
      },
      { pathname: `/cache/hum-document/${name}` },
      2,
      Request,
      { pdfjsLib: pdfjs },
    );
  });
}

describe("the bundled PDF viewer", () => {
  it("is what the bundler makes from scripts/document-viewer.html and the installed pdf.js", () => {
    const folder = mkdtempSync(join(tmpdir(), "hum-viewer-"));
    try {
      const fresh = join(folder, "pdf-viewer.html");
      execFileSync(process.execPath, [
        fileURLToPath(
          new URL("../scripts/bundle-document-viewer.mjs", import.meta.url),
        ),
        fresh,
      ]);
      assert.ok(
        readFileSync(fresh, "utf8") === viewer,
        "run node apps/mobile/scripts/bundle-document-viewer.mjs",
      );
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** The digest of the file the approver's viewer rendered. */
const DIGEST = "d".repeat(64);
const COPY = { versionId: "loto-v3", uri: "first/source.pdf", digest: DIGEST };

const file = (id: string, number: number): InstructionFile => ({
  id,
  number,
  file_name: `lockout-v${number}.pdf`,
  mime_type: "application/pdf",
  byte_size: 1_258_291,
  verified_at: "2026-12-05T10:00:00Z",
  created_by_name: "Avery Planner",
  digest: "a".repeat(64),
  part_size: 1_048_576,
  approval: null,
});

const issuedRow = (
  overrides: Partial<InstructionRow> = {},
): InstructionRow => ({
  id: "loto",
  title: "Lockout P-101",
  safety: true,
  archived_at: null,
  state: {
    kind: "issued",
    issued: file("loto-v2", 2),
    waiting: {
      version_id: "loto-v3",
      number: 3,
      mime_type: "application/pdf",
      approve: true,
    },
  },
  open: file("loto-v2", 2),
  use_newest: null,
  status: [
    "Safety procedure",
    "Issued with work order",
    "v3 waiting for approval",
  ],
  ...overrides,
});

const view: WorkOrderDocumentsView = {
  instructions: [issuedRow()],
  groups: [
    {
      source: "asset_type",
      documents: [
        {
          id: "manual",
          title: "Pump manual",
          owner: { kind: "asset_type", id: "pump", name: "Centrifugal pump" },
          newest: file("manual-v4", 4),
          open_notes: null,
          archived_at: null,
          keep_on_phones: true,
        },
      ],
    },
  ],
};

const powers = (more: Partial<DocumentPowers> = {}): DocumentPowers => ({
  open: true,
  edit: false,
  note: false,
  approve: false,
  use_version: false,
  keep_on_phones: false,
  ...more,
});

const served = (more: Partial<DocumentPowers> = {}) =>
  readingList(view, { powers: powers(more), max_file_bytes: 100 });

describe("reading list", () => {
  it("puts instructions first, then technical documents by source, each with what it opens", () => {
    const list = served();
    assert.equal(list.count, 2);
    assert.deepEqual(
      list.instructions.map((row) => [row.title, row.detail, row.open.id]),
      [["Lockout P-101", "PDF · v2 · 1.2\u00a0MB", "loto-v2"]],
    );
    assert.deepEqual(
      list.groups.map((group) => [
        group.source,
        group.rows.map((row) => row.detail),
      ]),
      [
        [
          "asset_type",
          ["Asset type · Centrifugal pump · PDF · v4 · 1.2\u00a0MB"],
        ],
      ],
    );
    assert.equal(findRow(list, "manual")?.open.id, "manual-v4");
  });

  it("shows Safety procedure as a chip and keeps the other status words in order", () => {
    const row = served().instructions[0];
    assert.equal(row?.safety, true);
    assert.deepEqual(row?.status, [
      "Issued with work order",
      "v3 waiting for approval",
    ]);
  });

  it("shows the issued v1 label once when the Planner can use v2 on WO-0055", () => {
    const v1 = file("guide-v1", 1);
    const v2 = { version_id: "guide-v2", number: 2 };
    const list = readingList(
      {
        ...view,
        instructions: [
          issuedRow({
            title: "Training intake guard guide",
            open: v1,
            state: { kind: "issued", issued: v1, waiting: null },
            status: ["Issued with work order"],
            use_newest: v2,
          }),
        ],
      },
      { powers: powers({ use_version: true }), max_file_bytes: 100 },
    );
    const row = list.instructions[0];
    assert.ok(row);
    const { use } = rowActions(row, list, {
      online: true,
      viewing: v1.id,
      previewable: true,
      shown: null,
      keepAllowed: false,
    });
    const { change, status } = viewerVersion(row, use);
    assert.deepEqual(status, []);
    assert.ok(change);
    assert.equal(change.issued, "Issued with work order · v1");
    assert.deepEqual(change.target, v2);
    assert.equal(copy.use(change.target.number), "Use v2");
    assert.equal(
      copy.useTitle(change.target.number, "WO-0055"),
      "Use v2 on WO-0055?",
    );
    assert.equal(
      copy.useBody("WO-0055", 1, change.target.number),
      "People on WO-0055 will open v2 instead of v1. If work starts first, it keeps v1.",
    );
    assert.equal(copy.keepVersion(1), "Keep v1");
    assert.deepEqual(viewerVersion(row, null), {
      status: ["Issued with work order"],
      change: null,
    });
  });

  it("gives each status word its glyph", () => {
    assert.deepEqual(
      [
        "Issued with work order",
        "v3 waiting for approval",
        "Waiting for approval · not shown on field work",
        "Archived",
      ].map(statusIcon),
      ["work-order", "approval", "approval", "history"],
    );
  });

  it("mutes a safety procedure with no approved version", () => {
    const list = readingList(
      {
        instructions: [
          issuedRow({
            state: {
              kind: "unapproved",
              waiting: { version_id: "loto-v1", number: 1, approve: false },
            },
            open: file("loto-v1", 1),
            status: [
              "Safety procedure",
              "Waiting for approval · not shown on field work",
            ],
          }),
        ],
        groups: [],
      },
      null,
    );
    const row = list.instructions[0];
    assert.equal(row?.muted, true);
    assert.equal(row?.issued, null);
    assert.deepEqual(row?.status, [
      "Waiting for approval · not shown on field work",
    ]);
    assert.equal(list.from, "phone");
  });
});

describe("availability", () => {
  it("says each copy state in words", () => {
    assert.equal(
      availabilityOf({ kind: "on_phone" }, false)?.text,
      "On this phone",
    );
    assert.equal(
      availabilityOf({ kind: "saving", percent: 40 }, true)?.text,
      "Saving · 40%",
    );
    assert.equal(
      availabilityOf({ kind: "failed" }, true)?.text,
      "Couldn’t save to this phone. Try again.",
    );
    assert.equal(
      availabilityOf({ kind: "device_full" }, true)?.text,
      "Not enough space on this phone to keep this file.",
    );
  });

  it("says Connection needed only offline; online the row opens from Hum", () => {
    assert.equal(
      availabilityOf({ kind: "connection_needed" }, false)?.text,
      "Connection needed",
    );
    assert.equal(availabilityOf({ kind: "connection_needed" }, true), null);
  });
});

describe("actions by role and connection", () => {
  const online = {
    online: true,
    viewing: "loto-v2",
    previewable: true,
    shown: COPY,
    keepAllowed: true,
  };

  it("gives a field role nothing to change", () => {
    const list = served();
    const field = readingList(
      {
        ...view,
        instructions: [
          issuedRow({
            state: {
              kind: "issued",
              issued: file("loto-v2", 2),
              waiting: null,
            },
            status: ["Safety procedure", "Issued with work order"],
          }),
        ],
      },
      { powers: powers(), max_file_bytes: 100 },
    );
    const row = field.instructions[0];
    assert.ok(row);
    assert.deepEqual(rowActions(row, field, online), {
      approve: null,
      needsPdf: false,
      use: null,
      keep: null,
      replace: false,
      archive: false,
    });
    assert.equal(mayAddInstruction(list, true, "scheduled"), false);
  });

  it("shows Approve vN to an approver only on the waiting version itself", () => {
    const list = served({ approve: true });
    const row = list.instructions[0];
    assert.ok(row);
    assert.equal(rowActions(row, list, online).approve, null);
    assert.deepEqual(
      rowActions(row, list, { ...online, viewing: "loto-v3" }).approve,
      { version_id: "loto-v3", number: 3, digest: DIGEST },
    );
  });

  describe("when Approve vN may appear (the matrix, phone)", () => {
    const list = served({ approve: true });
    const row = list.instructions[0];
    const on = (over: Partial<Parameters<typeof rowActions>[2]>) => {
      assert.ok(row);
      return rowActions(row, list, { ...online, viewing: "loto-v3", ...over });
    };
    const hashed = { reachable: true, error: false, copy: COPY };
    const loading = { ...hashed, loaded: false };
    const drawn = { ...hashed, loaded: true };
    const stopped = { ...hashed, loaded: false, error: true };

    it("1. loading or a slow network: hidden until the file renders", () => {
      assert.equal(on({ shown: shownCopy(loading) }).approve, null);
      assert.equal(
        on({ shown: shownCopy({ ...drawn, copy: null }) }).approve,
        null,
        "a copy nobody hashed can't be approved",
      );
    });

    it("2. failed to open: hidden; Try again that renders shows it", () => {
      assert.equal(on({ shown: shownCopy(stopped) }).approve, null);
      assert.equal(on({ shown: shownCopy(loading) }).approve, null);
      assert.equal(
        on({ shown: shownCopy(drawn) }).approve?.version_id,
        "loto-v3",
      );
    });

    it("3a. a PDF cut short inside its body: the approver's viewer reports no pages, so hidden", async () => {
      assert.deepEqual(await viewerSays(pdfs.cutInBody, "approve.html"), {
        error: true,
      });
      assert.deepEqual(await viewerSays(pdfs.cutInLaterSave, "approve.html"), {
        error: true,
      });
      assert.deepEqual(
        await viewerSays(pdfs.cutEarlyInLaterSave, "approve.html"),
        { error: true },
        "pdf.js alone would draw the save before the cut",
      );
      assert.deepEqual(
        await viewerSays(pdfs.cutEarlyInLaterSave, "preview.html"),
        { page: 1, pages: 1 },
        "someone only reading still gets what pdf.js can show",
      );
    });

    it("3a'. a PDF missing only its last %%EOF line reads whole: shown", async () => {
      assert.deepEqual(await viewerSays(pdfs.withoutEofLine, "approve.html"), {
        page: 1,
        pages: 1,
      });
    });

    it("3b. a PDF with %PDF- and %%EOF but a broken body: the approver's viewer reports no pages, so hidden", async () => {
      for (const damaged of [
        pdfs.brokenBody,
        pdfs.pageWithError,
        pdfs.pictureThatFails,
      ])
        assert.deepEqual(await viewerSays(damaged, "approve.html"), {
          error: true,
        });
      assert.deepEqual(
        await viewerSays(pdfs.pageWithError, "preview.html"),
        { page: 1, pages: 1 },
        "someone only reading still gets what pdf.js can show",
      );
    });

    it("3c. a later page damaged: hidden until every page has passed, whatever page is on screen", async () => {
      for (const damaged of [
        pdfs.cutInLaterPage,
        pdfs.laterPageWithError,
        pdfs.laterPageWithPictureThatFails,
      ])
        assert.deepEqual(await viewerSays(damaged, "approve.html"), {
          error: true,
        });
      assert.deepEqual(await viewerSays(pdfs.twoPages, "approve.html"), {
        page: 1,
        pages: 2,
      });
      assert.deepEqual(
        await viewerSays(pdfs.laterPageWithError, "preview.html"),
        { page: 1, pages: 2 },
        "someone only reading still gets the pages pdf.js can show",
      );
    });

    it("3d. a PDF whose pictures are JBIG2 or JPEG 2000 decodes with the viewer's own decoders: shown", async () => {
      for (const scanned of [pdfs.jbig2Picture, pdfs.jpxPicture])
        assert.deepEqual(await viewerSays(scanned, "approve.html"), {
          page: 1,
          pages: 1,
        });
    });

    it("4. a PDF or image that rendered: shown", async () => {
      assert.deepEqual(await viewerSays(pdfs.whole, "approve.html"), {
        page: 1,
        pages: 1,
      });
      assert.equal(on({ shown: shownCopy(drawn) }).approve?.number, 3);
      assert.equal(on({}).needsPdf, false);
    });

    it("4b. an image that fails to decode: hidden", () => {
      assert.equal(on({ shown: shownCopy(stopped) }).approve, null);
    });

    it("5. a type Hum can't preview: no Approve, asks for a PDF or image on the row and in the document; the share sheet never counts", () => {
      const actions = on({ previewable: false, shown: null });
      assert.equal(actions.approve, null);
      assert.equal(actions.needsPdf, true);
      assert.equal(on({ previewable: false, shown: COPY }).approve, null);
      assert.equal(
        copy.approveNeedsPdf,
        "Upload this procedure as a PDF or image to approve it.",
      );
      assert.ok(row?.waiting);
      const waitingDocx = {
        ...row,
        waiting: { ...row.waiting, mime_type: DOCX },
      };
      assert.deepEqual(
        waitingEntry(waitingDocx, true),
        { kind: "needs_pdf" },
        "an issued PDF with a waiting DOCX: nothing to review",
      );
      const draftDocx = {
        ...row,
        open: { ...file("loto-v3", 3), mime_type: DOCX },
        waiting: { version_id: "loto-v3", number: 3, approve: true },
      };
      assert.deepEqual(
        waitingEntry(draftDocx, true),
        { kind: "needs_pdf" },
        "the row's own file says its type when Hum's answer doesn't",
      );
    });

    it("6. another version opened from history: hidden; back on vN, hidden until it renders again", () => {
      const other = on({ viewing: "loto-v2" });
      assert.equal(other.approve, null);
      assert.equal(other.needsPdf, false);
      assert.equal(on({ shown: shownCopy(loading) }).approve, null);
      assert.equal(on({ shown: shownCopy(drawn) }).approve?.number, 3);
    });

    it("7. a version no longer on screen can't unlock Approve: only the version on screen, shown, counts", () => {
      assert.ok(row);
      assert.equal(approvesOnScreen(row, "loto-v2"), false);
      assert.equal(on({ viewing: "loto-v2", shown: COPY }).approve, null);
      assert.equal(
        on({ shown: { ...COPY, versionId: "loto-v2" } }).approve,
        null,
      );
      assert.equal(on({ shown: null }).approve, null);
    });

    it("8. offline, before or after render, or a saved copy read with no signal: hidden", () => {
      assert.equal(on({ online: false, shown: null }).approve, null);
      assert.equal(on({ online: false }).approve, null);
      assert.equal(shownCopy({ ...drawn, reachable: false }), null);
      const saved = readingList(view, null);
      assert.ok(saved.instructions[0]);
      assert.equal(
        rowActions(saved.instructions[0], saved, {
          ...online,
          viewing: "loto-v3",
        }).approve,
        null,
      );
    });

    it("9. a newer version waiting: Approve is for the newest waiting version Hum's answer names, and the next one waits on its own line", () => {
      assert.deepEqual(on({}).approve, {
        version_id: "loto-v3",
        number: 3,
        digest: DIGEST,
      });
      const newer = readingList(
        {
          ...view,
          instructions: [
            issuedRow({
              state: {
                kind: "issued",
                issued: file("loto-v3", 3),
                waiting: {
                  version_id: "loto-v4",
                  number: 4,
                  mime_type: "application/pdf",
                  approve: true,
                },
              },
              open: file("loto-v3", 3),
            }),
          ],
        },
        { powers: powers({ approve: true }), max_file_bytes: 100 },
      );
      const after = newer.instructions[0];
      assert.ok(after);
      const viewingV3 = { ...online, viewing: "loto-v3" };
      assert.equal(rowActions(after, newer, viewingV3).approve, null);
      assert.deepEqual(waitingEntry(after, true, "loto-v3"), {
        kind: "review",
        version: { version_id: "loto-v4", number: 4 },
        icon: "file",
      });
    });

    describe("10. what Hum's answer offers", () => {
      const supervisor = { ...view, powers: powers({ approve: true }) };
      const answer = { ...supervisor, max_file_bytes: 100 };
      const viewingV3 = { ...online, viewing: "loto-v3" };
      const approveIn = (read: ReturnType<typeof listToRead>) => {
        const shown = read?.instructions[0];
        assert.ok(read && shown);
        return rowActions(shown, read, viewingV3).approve;
      };

      it("a role not offered approval, or nothing waiting: hidden", () => {
        assert.ok(row?.waiting);
        const notOffered = {
          ...row,
          waiting: { ...row.waiting, approve: false },
        };
        assert.equal(rowActions(notOffered, list, viewingV3).approve, null);
        assert.equal(
          rowActions({ ...row, waiting: null }, list, viewingV3).approve,
          null,
        );
      });

      it("a refused approval loads the list again: Approve stays only if Hum still offers it", () => {
        const current = { online: true, failed: false, saved: null };
        assert.equal(approveIn(listToRead({ ...current, answer }))?.number, 3);
        const roleLost = {
          ...answer,
          instructions: [
            issuedRow({
              state: {
                kind: "issued",
                issued: file("loto-v2", 2),
                waiting: {
                  version_id: "loto-v3",
                  number: 3,
                  mime_type: "application/pdf",
                  approve: false,
                },
              },
            }),
          ],
          powers: powers(),
        };
        assert.equal(
          approveIn(listToRead({ ...current, answer: roleLost })),
          null,
        );
        assert.equal(
          approveIn(listToRead({ ...current, failed: true, answer })),
          null,
          "a refresh that failed leaves the last answer to read, not to act on",
        );
      });

      it("a refusal says why: Hum no longer offers it, or the request never got an answer", () => {
        for (const error of [
          "not_allowed",
          "document_approval_role_refused",
          "document_version_not_waiting",
          "document_archived",
        ] as const)
          assert.deepEqual(
            approveProblem({ kind: "refused", error: { error } }),
            {
              text: "You can’t approve this version now. Hum’s answer changed; ask an admin if that’s wrong.",
              invalidate: true,
            },
            error,
          );
        assert.deepEqual(
          approveProblem({
            kind: "refused",
            error: { error: "document_not_approvable" },
          }),
          { text: copy.approveNeedsPdf, invalidate: true },
        );
        assert.deepEqual(approveProblem({ kind: "unreachable" }), {
          text: "Couldn’t approve this version. Try again.",
          invalidate: false,
        });
        assert.deepEqual(
          approveProblem({
            kind: "refused",
            error: { error: "document_version_unverified" },
          }),
          {
            text: "Couldn’t approve this version. Try again.",
            invalidate: false,
          },
        );
      });
    });
  });

  describe("the way in to a waiting version", () => {
    const row = served({ approve: true }).instructions[0];

    it("reads Review vN, and only when the waiting version isn't the one already open", () => {
      assert.ok(row);
      assert.deepEqual(waitingEntry(row, true), {
        kind: "review",
        version: { version_id: "loto-v3", number: 3 },
        icon: "file",
      });
      assert.equal(waitingEntry(row, true, "loto-v3"), null);
      assert.equal(copy.review(3), "Review v3");
    });

    it("shows the waiting version's own file icon, not the open version's", () => {
      const waiting = row?.waiting;
      assert.ok(row && waiting);
      const waitingAs = (mime_type: string | undefined) =>
        waitingEntry({ ...row, waiting: { ...waiting, mime_type } }, true);
      assert.equal(row.open.mime_type, "application/pdf");
      assert.equal(waitingAs("image/png")?.kind, "review");
      assert.deepEqual(waitingAs("image/png"), {
        kind: "review",
        version: { version_id: "loto-v3", number: 3 },
        icon: "image",
      });
      assert.equal(
        (waitingAs("application/pdf") as { icon?: string } | null)?.icon,
        "file",
      );
      // An older answer that omits the type: the plain file icon.
      assert.equal(
        (waitingAs(undefined) as { icon?: string } | null)?.icon,
        "file",
      );
    });

    it("is hidden offline and when nothing waits", () => {
      assert.ok(row);
      assert.equal(waitingEntry(row, false), null);
      assert.equal(waitingEntry({ ...row, waiting: null }, true), null);
    });

    it("shows no Review action for a role without an approval offer", () => {
      assert.ok(row?.waiting);
      const planner = {
        ...row,
        waiting: { ...row.waiting, mime_type: DOCX, approve: false },
      };
      assert.equal(waitingEntry(planner, true)?.kind, "needs_pdf");
      assert.equal(
        waitingEntry(
          {
            ...planner,
            waiting: { ...planner.waiting, mime_type: "application/pdf" },
          },
          true,
        ),
        null,
      );
    });
  });

  describe("the digest Approve vN sends", () => {
    const list = served({ approve: true });
    const row = list.instructions[0];
    const bytes = pdfs.twoPages;
    const PART = 256;
    const read =
      (from: Uint8Array) => async (_: string, at: number, n: number) =>
        from.subarray(at, at + n);

    it("is the digest of the rendered file's own bytes, taken over the version's parts", async () => {
      const parts: Uint8Array[] = [];
      for (let at = 0; at < bytes.length; at += PART)
        parts.push(sha256(bytes.subarray(at, at + PART)));
      const digest = await fileDigest(
        "source.pdf",
        bytes.length,
        PART,
        read(bytes),
      );
      assert.equal(digest, mediaDigest(parts));

      const report = await viewerSays(bytes, "approve.html");
      assert.deepEqual(report, { page: 1, pages: 2 });
      assert.ok(row);
      const offered = rowActions(row, list, {
        ...online,
        viewing: "loto-v3",
        shown: shownCopy({
          reachable: true,
          loaded: report.page === 1,
          error: false,
          copy: { ...COPY, digest },
        }),
      }).approve;
      assert.deepEqual(offered, { version_id: "loto-v3", number: 3, digest });

      const sent: unknown[] = [];
      const api = documentsApi("https://hum.example.test", "fixture-token", {
        fetch: async (url, init) => {
          sent.push([new URL(url).pathname, JSON.parse(String(init.body))]);
          return Response.json(
            { error: "document_digest_mismatch" },
            { status: 409 },
          );
        },
      });
      assert.ok(offered);
      const answer = await api.approve(offered.version_id, offered.digest);
      assert.deepEqual(sent, [
        ["/api/document-versions/loto-v3/approve", { digest }],
      ]);
      const refusal = approveProblem(answer);
      assert.deepEqual(refusal, {
        text: "What’s on screen doesn’t match Hum’s file. Open it again, then approve.",
        invalidate: true,
      });
      const rejected = {
        ...online,
        viewing: "loto-v3",
        shown: { ...COPY, digest },
        refusedUri: refusal.invalidate ? COPY.uri : null,
      };
      assert.equal(
        rowActions(row, list, rejected).approve,
        null,
        "the rejected viewing still has its bytes",
      );
      assert.equal(
        rowActions(row, list, {
          ...rejected,
          shown: null,
        }).approve,
        null,
        "reopened and loading",
      );
      assert.equal(
        rowActions(row, list, {
          ...rejected,
          shown: { ...COPY, digest, uri: "reopened/source.pdf" },
        }).approve?.digest,
        digest,
        "fresh render",
      );
    });

    it("differs for a copy that isn't Hum's file, and a copy cut short has none", async () => {
      const whole = await fileDigest(
        "source.pdf",
        bytes.length,
        PART,
        read(bytes),
      );
      const changed = bytes.slice();
      changed[0] = (bytes.at(0) ?? 0) ^ 1;
      assert.notEqual(
        await fileDigest("source.pdf", bytes.length, PART, read(changed)),
        whole,
      );
      await assert.rejects(
        fileDigest(
          "source.pdf",
          bytes.length,
          PART,
          read(bytes.subarray(0, 300)),
        ),
      );
    });
  });

  it("11. a second tap while the approval POST is pending keeps the action disabled and sends one request", async () => {
    const working = { current: false };
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const busy: boolean[] = [];
    let calls = 0;
    const tap = () =>
      runDocumentAction(
        working,
        (value) => busy.push(value),
        async () => {
          calls++;
          await pending;
        },
      );
    const first = tap();
    await tap();
    assert.equal(calls, 1);
    assert.deepEqual(busy, [true]);
    release();
    await first;
    assert.deepEqual(busy, [true, false]);
  });

  it("gives the Planner Use vN when Hum offers it, and Keep on phones on a technical document", () => {
    const list = readingList(
      {
        ...view,
        instructions: [
          issuedRow({ use_newest: { version_id: "loto-v3", number: 3 } }),
        ],
      },
      {
        powers: powers({ use_version: true, keep_on_phones: true }),
        max_file_bytes: 100,
      },
    );
    const instruction = list.instructions[0];
    const manual = findRow(list, "manual");
    assert.ok(instruction && manual);
    assert.deepEqual(rowActions(instruction, list, online).use, {
      version_id: "loto-v3",
      number: 3,
    });
    assert.equal(rowActions(manual, list, online).keep, true);
    assert.equal(
      rowActions(manual, list, { ...online, keepAllowed: false }).keep,
      null,
      "an asset type's document needs the company-level Planner",
    );
  });

  it("lets editors replace and archive a live instruction and add one to open work", () => {
    const list = served({ edit: true });
    const row = list.instructions[0];
    assert.ok(row);
    const actions = rowActions(row, list, online);
    assert.equal(actions.replace, true);
    assert.equal(actions.archive, true);
    assert.equal(mayAddInstruction(list, true, "scheduled"), true);
    assert.equal(mayAddInstruction(list, true, "closed"), false);
    assert.equal(mayAddInstruction(list, true, "cancelled"), false);
  });

  it("hides every change offline and on the saved copy", () => {
    const list = served({
      edit: true,
      approve: true,
      use_version: true,
      keep_on_phones: true,
    });
    const row = list.instructions[0];
    const manual = findRow(list, "manual");
    assert.ok(row && manual);
    const offline = {
      online: false,
      viewing: "loto-v3",
      previewable: true,
      shown: COPY,
      keepAllowed: true,
    };
    assert.deepEqual(rowActions(row, list, offline), {
      approve: null,
      needsPdf: false,
      use: null,
      keep: null,
      replace: false,
      archive: false,
    });
    assert.equal(rowActions(manual, list, offline).keep, null);
    assert.equal(mayAddInstruction(list, false, "scheduled"), false);

    const saved = readingList(view, null);
    const savedRow = saved.instructions[0];
    assert.ok(savedRow);
    assert.equal(
      rowActions(savedRow, saved, { ...offline, online: true }).approve,
      null,
    );
    assert.equal(mayAddInstruction(saved, true, "scheduled"), false);
  });
});

describe("Use vN refused", () => {
  it("keeps the issued version once work started", () => {
    assert.equal(
      useVersionProblem(
        {
          kind: "refused",
          error: { error: "work_order_started", issued_number: 2 },
        },
        "WO-0002",
      ),
      "Work started on WO-0002, so it keeps v2.",
    );
  });

  it("uses the work-order-changed line for a version clash", () => {
    assert.equal(
      useVersionProblem(
        { kind: "refused", error: { error: "work_order_changed" } },
        "WO-0002",
      ),
      copy.changed,
    );
    assert.equal(
      copy.changed,
      "Someone changed this work order since you opened it. Close and try again.",
    );
  });

  it("asks to try again when Hum can't be reached", () => {
    assert.match(
      useVersionProblem({ kind: "unreachable" }, "WO-0002"),
      /Try again/i,
    );
  });
});

describe("technical section titles", () => {
  const owned = (name: string) =>
    ({ owner: { kind: "asset", id: name, name } }) as ReadingRow;

  it("names the one record a section comes from", () => {
    assert.equal(
      technicalGroupTitle({ source: "parent", rows: [owned("Line 3 drive")] }),
      "From Line 3 drive",
    );
    assert.equal(
      technicalGroupTitle({ source: "asset_type", rows: [owned("Motor")] }),
      "From asset type Motor",
    );
    assert.equal(
      technicalGroupTitle({
        source: "location",
        rows: [owned("Hall B"), owned("Hall B")],
      }),
      "From location Hall B",
    );
  });

  it("keeps the general name for the asset's own and for several parents", () => {
    assert.equal(
      technicalGroupTitle({ source: "asset", rows: [owned("Pump")] }),
      "On this asset",
    );
    assert.equal(
      technicalGroupTitle({
        source: "parent",
        rows: [owned("Line 3 drive"), owned("Line 3")],
      }),
      "Parent assets",
    );
  });
});

describe("Use vN confirmation", () => {
  it("says who opens which version and what happens if work starts first", () => {
    assert.equal(
      copy.useBody("WO-0002", 2, 3),
      "People on WO-0002 will open v3 instead of v2. If work starts first, it keeps v2.",
    );
    assert.equal(copy.keepVersion(2), "Keep v2");
    assert.equal(copy.use(3), "Use v3");
  });
});

describe("technical rows", () => {
  it("marks a document with open notes Needs update, with the note glyph", () => {
    const list = readingList(
      {
        instructions: [],
        groups: [
          {
            source: "asset",
            documents: [
              {
                id: "manual",
                title: "Packer manual",
                owner: { kind: "asset", id: "packer", name: "Packer" },
                newest: file("manual-v1", 1),
                open_notes: 1,
                archived_at: null,
                keep_on_phones: false,
              },
            ],
          },
        ],
      },
      null,
    );
    const row = list.groups[0]?.rows[0];
    assert.deepEqual(row?.status, ["Needs update"]);
    assert.equal(statusIcon("Needs update"), "note");
  });
});
