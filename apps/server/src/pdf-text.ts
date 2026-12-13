// Reads the text of each page of one PDF (#525). It runs as its own process:
// the bytes arrive on stdin and the answer leaves as one message. An uploaded
// PDF is untrusted, so whatever it does to this process, the server lives on.
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from "node:worker_threads";

export interface PdfLimits {
  /** The whole read, from the first byte. */
  ms: number;
  /** What the reading thread may allocate, its unpacked streams included. */
  memory_bytes: number;
  pages: number;
  /** One page's text is cut here. */
  page_chars: number;
  /** All pages' text together. */
  text_chars: number;
}

export type PdfAnswer =
  | { pages: string[] }
  | { problem: "unreadable" | "locked" | "too_large" };

const MB = 1024 * 1024;

/** Holds the limits while a thread reads, however busy that thread is. */
async function guard(limits: PdfLimits) {
  let answered = false;
  const say = (answer: PdfAnswer) => {
    if (answered) return;
    answered = true;
    process.send?.(answer, () => process.exit());
  };
  setTimeout(() => say({ problem: "too_large" }), limits.ms);
  // The server is gone: nobody waits for this answer.
  process.once("disconnect", () => process.exit());

  const bytes = new Uint8Array(Buffer.concat(await process.stdin.toArray()));
  const thread = new Worker(new URL(import.meta.url), {
    workerData: { bytes, limits },
    transferList: [bytes.buffer],
    resourceLimits: {
      maxOldGenerationSizeMb: Math.floor(limits.memory_bytes / MB / 2),
    },
  });
  thread.once("message", say);
  thread.once("error", (err: NodeJS.ErrnoException) =>
    say({
      problem:
        err.code === "ERR_WORKER_OUT_OF_MEMORY" ? "too_large" : "unreadable",
    }),
  );
  thread.once("exit", () => say({ problem: "unreadable" }));
  // Asked of the thread itself: a system that compresses or swaps memory
  // makes the process look small. It can't be asked before or after it runs.
  while (!answered) {
    const held = await thread.getHeapStatistics().catch(() => null);
    if (
      held &&
      held.total_heap_size + held.external_memory > limits.memory_bytes
    )
      say({ problem: "too_large" });
    await pause(20);
  }
}

/** Text only: nothing is drawn, no script in the PDF runs, nothing is fetched. */
async function read(bytes: Uint8Array, limits: PdfLimits): Promise<PdfAnswer> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const root = dirname(
    createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
  );
  const folder = (name: string) => join(root, name) + sep;
  try {
    const pdf = await getDocument({
      data: bytes,
      // Character maps some Asian manuals need, from the package's own folder.
      cMapUrl: folder("cmaps"),
      standardFontDataUrl: folder("standard_fonts"),
      useWorkerFetch: false,
      useSystemFonts: false,
      useWasm: false,
      disableFontFace: true,
      enableXfa: false,
      verbosity: 0,
    }).promise;
    if (pdf.numPages > limits.pages) return { problem: "too_large" };
    const pages: string[] = [];
    let total = 0;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const text = items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("")
        // PostgreSQL can't keep one, and a PDF can hold them.
        .replaceAll("\0", "")
        .slice(0, limits.page_chars);
      total += text.length;
      if (total > limits.text_chars) return { problem: "too_large" };
      pages.push(text);
      page.cleanup();
    }
    return { pages };
  } catch (err) {
    return {
      problem:
        err instanceof Error && err.name === "PasswordException"
          ? "locked"
          : "unreadable",
    };
  }
}

if (isMainThread) await guard(JSON.parse(process.argv[2] ?? "{}"));
else {
  const { bytes, limits } = workerData;
  parentPort?.postMessage(await read(bytes, limits));
}
