import { execFile } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { deserialize, serialize } from "node:v8";
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from "node:worker_threads";

export interface XlsxLimits {
  inputBytes: number;
  outputBytes: number;
  heapMb: number;
  ms: number;
}

// A1 is rows[0][0]. Only trailing empty rows and columns are omitted.
// Numbers retain their stored digits, without Excel display formatting.
export interface XlsxSheet {
  name: string;
  rows: (string | boolean | Date | null)[][];
}

type XlsxResult =
  | { sheets: XlsxSheet[] }
  | { problem: "xls" | "invalid" | "limit" };

async function parse(bytes: Buffer): Promise<XlsxResult> {
  const { default: readExcelFile, InvalidInputError } = await import(
    "read-excel-file/node"
  );
  try {
    const sheets = await readExcelFile(bytes, {
      detailed: true,
      trim: false,
      parseNumber: (value) => {
        if (
          !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
          !Number.isFinite(Number(value))
        )
          throw new TypeError();
        return value;
      },
    });
    if (!sheets.length) return { problem: "invalid" };
    return {
      sheets: sheets.map(({ sheet, cells }) => ({
        name: sheet,
        // Only the stored result of a formula, null if uncached.
        rows: cells.map((row) => row.map((cell) => cell.value)),
      })),
    };
  } catch (error) {
    if (
      error instanceof InvalidInputError &&
      error.code === "XLS_FILE_NOT_SUPPORTED"
    )
      return { problem: "xls" };
    return { problem: "invalid" };
  }
}

// Unpacking and padding sparse sheets can dwarf the upload. Keep that work
// outside the server heap. V8 serialization preserves dates across the pipe.
let reading = false;
const waiting: (() => void)[] = [];
export async function readXlsx(
  bytes: Uint8Array,
  limits: XlsxLimits,
): Promise<XlsxResult> {
  if (reading) {
    const turn = await new Promise<boolean>((resolve) => {
      const next = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(next), 1);
        resolve(false);
      }, limits.ms);
      waiting.push(next);
    });
    if (!turn) return { problem: "limit" };
  }
  reading = true;
  try {
    return await isolated(bytes, limits);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else reading = false;
  }
}

async function isolated(
  bytes: Uint8Array,
  limits: XlsxLimits,
): Promise<XlsxResult> {
  if (
    bytes.byteLength > limits.inputBytes ||
    Object.values(limits).some(
      (value) => !Number.isSafeInteger(value) || value <= 0,
    )
  )
    return { problem: "limit" };
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      // i18n-ignore: Node heap flag for the isolated reader.
      [
        `--max-old-space-size=${limits.heapMb}`,
        fileURLToPath(import.meta.url),
        String(limits.heapMb),
      ],
      {
        env: {},
        encoding: "buffer",
        maxBuffer: limits.outputBytes,
        timeout: limits.ms,
        killSignal: "SIGKILL",
      },
      (error, output) => {
        if (error) {
          resolve({
            problem:
              error.signal || error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
                ? "limit"
                : "invalid",
          });
          return;
        }
        try {
          resolve(deserialize(output));
        } catch {
          resolve({ problem: "invalid" });
        }
      },
    );
    // The child can exit before consuming the input.
    child.stdin?.on("error", () => child.kill()).end(bytes);
  });
}

// The V8 heap limit excludes decompressed buffers. Monitor both while the
// parser is busy, as for PDF text, and discard the whole process on excess.
async function guard(memoryMb: number) {
  const bytes = new Uint8Array(Buffer.concat(await process.stdin.toArray()));
  const thread = new Worker(new URL(import.meta.url), {
    workerData: bytes,
    transferList: [bytes.buffer],
    resourceLimits: { maxOldGenerationSizeMb: Math.floor(memoryMb / 2) },
  });
  const answer = await monitorReader(thread, memoryMb);
  process.stdout.write(serialize(answer), () => process.exit());
}

export async function monitorReader(
  thread: Worker,
  memoryMb: number,
): Promise<XlsxResult> {
  let result: XlsxResult | undefined;
  function finish(answer: XlsxResult) {
    result ??= answer;
  }
  thread.once("message", finish);
  thread.once("error", (e: NodeJS.ErrnoException) =>
    finish({
      problem: e.code === "ERR_WORKER_OUT_OF_MEMORY" ? "limit" : "invalid",
    }),
  );
  thread.once("exit", () => finish({ problem: "invalid" }));
  while (!result) {
    const stats = await thread.getHeapStatistics().catch(() => null);
    if (
      stats &&
      stats.total_heap_size + stats.external_memory > memoryMb * 1024 * 1024
    )
      return { problem: "limit" };
    await pause(10);
  }
  return result;
}

if (import.meta.main) {
  if (isMainThread) await guard(Number(process.argv[2]));
  else parentPort?.postMessage(await parse(Buffer.from(workerData.buffer)));
}
