import { spawn } from "node:child_process";
import { once } from "node:events";
import { extname } from "node:path";
import { Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import type { PmDraftPage } from "@hum/session";
import type { Pool } from "pg";
import type { PdfAnswer, PdfLimits } from "./pdf-text.ts";
import { MAX_PAGE_CHARS } from "./pm-ai-context.ts";

/**
 * Why a document gives no pages: it isn't a PDF, it's broken, it needs a
 * password, it's over a limit, or it's a scan with no text. `busy` passes.
 */
export type PagesProblem =
  | "not_pdf"
  | "unreadable"
  | "locked"
  | "too_large"
  | "no_text"
  | "busy";

/** Every page of a document version, blank ones too, numbered as in the PDF. */
export type PagesOf = (
  versionId: string,
) => Promise<{ pages: PmDraftPage[] } | { problem: PagesProblem }>;

const MB = 1024 * 1024;

export const PDF_LIMITS = {
  /** Hum's standard largest upload. */
  bytes: 100 * MB,
  ms: 30_000,
  memory_bytes: 768 * MB,
  pages: 2_000,
  page_chars: MAX_PAGE_CHARS,
  text_chars: 10_000_000,
  /** Reads at the same time, on one server. Others wait up to `ms`. */
  at_once: 2,
} satisfies PdfLimits & { bytes: number; at_once: number };

const READER = fileURLToPath(
  new URL(`./pdf-text${extname(import.meta.url)}`, import.meta.url),
);

/** The server stopped sending because the reader had already answered. */
const readerLeft = (err: unknown) =>
  ["EPIPE", "ECONNRESET", "ERR_STREAM_PREMATURE_CLOSE"].includes(
    (err as NodeJS.ErrnoException).code ?? "",
  );

/**
 * Reads one PDF in a process of its own, with none of the server's settings
 * or secrets in its environment.
 */
export async function readPdf(
  bytes: AsyncIterable<Uint8Array>,
  limits: PdfLimits = PDF_LIMITS,
): Promise<PdfAnswer> {
  const child = spawn(process.execPath, [READER, JSON.stringify(limits)], {
    env: {},
    stdio: ["pipe", "ignore", "ignore", "ipc"],
    // It ends itself at `ms`. This is for one that can't.
    timeout: limits.ms + 5_000,
    killSignal: "SIGKILL",
  });
  let answer: PdfAnswer | undefined;
  child.once("message", (said) => {
    answer = said as PdfAnswer;
  });
  let failed: unknown;
  pipeline(Readable.from(bytes), child.stdin as Writable).catch((err) => {
    if (!readerLeft(err)) failed = err;
  });
  const [, signal] = await once(child, "close");
  if (failed) throw failed;
  // Killed from outside: by the timeout above, or by a host short of memory.
  return answer ?? { problem: signal ? "too_large" : "unreadable" };
}

export function createDocumentPages({
  pool,
  limits = PDF_LIMITS,
}: {
  pool: Pool;
  limits?: typeof PDF_LIMITS;
}): PagesOf {
  let reading = 0;
  const waiting: (() => void)[] = [];
  const turn = () => {
    if (reading < limits.at_once) {
      reading += 1;
      return true;
    }
    return new Promise<boolean>((go) => {
      const next = () => {
        clearTimeout(late);
        go(true);
      };
      const late = setTimeout(() => {
        waiting.splice(waiting.indexOf(next), 1);
        go(false);
      }, limits.ms);
      waiting.push(next);
    });
  };
  const leave = () => {
    const next = waiting.shift();
    if (next) next();
    else reading -= 1;
  };

  async function* parts(held: string, count: number) {
    for (let index = 0; index < count; index += 1) {
      const part = await pool.query<{ data: Buffer }>(
        "SELECT data FROM document_part WHERE version_id = $1 AND part_index = $2",
        [held, index],
      );
      if (!part.rows[0]) throw new Error("document_part_missing");
      yield part.rows[0].data;
    }
  }

  return async (versionId) => {
    const found = await pool.query<{
      held: string;
      mime_type: string;
      byte_size: string;
      part_count: number;
    }>(
      `SELECT coalesce(copied_from_id, id) AS held, mime_type, byte_size, part_count
        FROM document_version WHERE id = $1 AND verified_at IS NOT NULL`,
      [versionId],
    );
    const file = found.rows[0];
    if (!file) return { problem: "unreadable" };
    if (file.mime_type !== "application/pdf") return { problem: "not_pdf" };
    if (Number(file.byte_size) > limits.bytes) return { problem: "too_large" };
    if (!(await turn())) return { problem: "busy" };
    try {
      const read = await readPdf(parts(file.held, file.part_count), limits);
      if ("problem" in read) return read;
      if (read.pages.every((text) => text.trim() === ""))
        return { problem: "no_text" };
      return { pages: read.pages.map((text, at) => ({ page: at + 1, text })) };
    } finally {
      leave();
    }
  };
}
