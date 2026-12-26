import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { deserialize, serialize } from "node:v8";
import readExcelFile, { InvalidInputError } from "read-excel-file/node";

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
  try {
    const sheets = await readExcelFile(bytes, {
      detailed: true,
      trim: false,
      parseNumber: (value) => value,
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
export async function readXlsx(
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
      [`--max-old-space-size=${limits.heapMb}`, fileURLToPath(import.meta.url)],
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

if (import.meta.main) {
  const bytes = Buffer.concat(await process.stdin.toArray());
  process.stdout.write(serialize(await parse(bytes)));
}
