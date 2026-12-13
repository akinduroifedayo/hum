import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Pool } from "pg";
import {
  createDocumentPages,
  PDF_LIMITS,
  readPdf,
} from "../src/document-pages.ts";
import { pagesToRead } from "../src/pm-ai-context.ts";
import { bombPdf, lockedPdf, pdfOf, scanOf } from "./pdfs.ts";

const MB = 1024 * 1024;

async function* inParts(bytes: Uint8Array) {
  for (let at = 0; at < bytes.length; at += 256 * 1024)
    yield bytes.subarray(at, at + 256 * 1024);
}
const read = (bytes: Uint8Array, limits: Partial<typeof PDF_LIMITS> = {}) =>
  readPdf(inParts(bytes), { ...PDF_LIMITS, ...limits });

describe("reading the pages of an uploaded PDF (#525)", () => {
  it("gives each page's text in the PDF's own order, blank pages too", async () => {
    const answer = await read(
      await pdfOf(["Cover", "", "Maintenance schedule\nEvery 3 months"]),
    );
    assert.deepEqual(answer, {
      pages: ["Cover", "", "Maintenance schedule\nEvery 3 months"],
    });
  });

  it("reads a large, ordinary manual while the server keeps answering", async () => {
    const texts = Array.from({ length: 84 }, (_, at) =>
      Array.from(
        { length: 50 },
        (_, line) => `Page ${at + 1}, line ${line + 1}: check the belt guard.`,
      ).join("\n"),
    );
    const bytes = await pdfOf(texts, 60 * MB);
    assert.ok(bytes.length > 60 * MB);
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 10);
    const answer = await read(bytes);
    clearInterval(beat);
    assert.ok("pages" in answer, JSON.stringify(answer));
    assert.equal(answer.pages.length, 84);
    assert.equal(answer.pages[41], texts[41]);
    assert.ok(longest < 1_000, `the server stood still for ${longest} ms`);
  });

  it("gives a scan's pages without text", async () => {
    assert.deepEqual(await read(await scanOf(3)), { pages: ["", "", ""] });
  });

  it("says when a file is broken or needs a password", async () => {
    const whole = await pdfOf(["Every 3 months"]);
    for (const broken of [
      new Uint8Array(0),
      Buffer.from("%PDF-1.7\nnothing that follows is a PDF"),
      whole.subarray(0, 200),
    ])
      assert.deepEqual(await read(broken), { problem: "unreadable" });
    assert.deepEqual(await read(lockedPdf()), { problem: "locked" });
  });

  it("stops at each limit", async () => {
    const three = await pdfOf(["One", "Two", "Three"]);
    const large = { problem: "too_large" };
    assert.deepEqual(await read(three, { pages: 2 }), large);
    assert.deepEqual(await read(three, { text_chars: 8 }), large);
    assert.deepEqual(await read(three, { ms: 1 }), large);
    assert.deepEqual(await read(three, { page_chars: 2 }), {
      pages: ["On", "Tw", "Th"],
    });
    // A small file that unpacks to 400 MB. Only the memory limit can stop it.
    const bomb = await bombPdf(400);
    assert.ok(bomb.length < MB);
    assert.deepEqual(
      await read(bomb, { memory_bytes: 128 * MB, ms: 600_000 }),
      large,
    );
  });

  it("cuts a long page without leaving half a character", () => {
    const [page] = pagesToRead([{ page: 1, text: "🔧".repeat(20_000) }]);
    assert.ok(page && page.text.length <= 20_000);
    assert.equal(Buffer.from(page.text).toString(), page.text);
    const odd = pagesToRead([{ page: 1, text: `a${"🔧".repeat(20_000)}` }])[0];
    assert.equal(Buffer.from(odd?.text ?? "").toString(), odd?.text);
  });

  it("passes on a failure to fetch the file, and reads the next one", async () => {
    await assert.rejects(
      readPdf(
        // biome-ignore lint/correctness/useYield: it fails before its first part
        (async function* (): AsyncGenerator<Uint8Array> {
          throw new Error("no database");
        })(),
      ),
      /no database/,
    );
    assert.deepEqual(await read(await pdfOf(["Next"])), { pages: ["Next"] });
  });

  it("reads a set number at a time, and says when it stays busy", async () => {
    const bytes = Buffer.from(await pdfOf(["One"]));
    let give: (() => void) | null = null;
    let stuck = true;
    const pool = {
      query: async (sql: string) => {
        if (sql.includes("document_part") && stuck)
          await new Promise<void>((go) => {
            give = go;
          });
        return {
          rows: [
            {
              held: "v",
              mime_type: "application/pdf",
              byte_size: String(bytes.length),
              part_count: 1,
              data: bytes,
            },
          ],
        };
      },
    } as unknown as Pool;
    const pagesOf = createDocumentPages({
      pool,
      limits: { ...PDF_LIMITS, at_once: 1, ms: 5_000 },
    });
    const first = pagesOf("a");
    assert.deepEqual(await pagesOf("b"), { problem: "busy" });
    assert.deepEqual(await first, { problem: "too_large" });
    stuck = false;
    (give as (() => void) | null)?.();
    const one = { pages: [{ page: 1, text: "One" }] };
    assert.deepEqual(await Promise.all([pagesOf("c"), pagesOf("d")]), [
      one,
      one,
    ]);
  });
});
