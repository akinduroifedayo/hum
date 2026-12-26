import { Reader, WARNING_DUPLICATE_FILENAME, ZipReader } from "@zip.js/zip.js";

export interface Limits {
  entries: number;
  metadataBytes: number;
  expandedBytes: number;
  maxFileBytes: number;
}

/** The caller must stage regular files privately, refusing links and special
 * files before opening them. Blobs cannot attest to their filesystem origin.
 * Supplied paths are labels only, never locations to open. */
export interface StagedFile {
  size: number;
  range(offset: number, length: number): Promise<Uint8Array>;
}
type Input = Blob | StagedFile;
export type Source = Input | readonly { path: string; blob: Input }[];
export interface Entry {
  path: string;
  size: number;
  invalid?: boolean;
  read(write: (bytes: Uint8Array) => void | Promise<void>): Promise<void>;
}

function within(ok: boolean) {
  if (!ok) throw new RangeError("attachment budget");
}

// zip.js requests the central directory in a single read.
function boundedReader(blob: Input, max: number) {
  return new (class extends Reader<Input> {
    override size = blob.size;
    override async readUint8Array(offset: number, length: number) {
      within(
        Number.isSafeInteger(offset) &&
          offset >= 0 &&
          Number.isSafeInteger(length) &&
          length >= 0 &&
          length <= max &&
          offset + length <= blob.size,
      );
      const bytes =
        "range" in blob
          ? await blob.range(offset, length)
          : await blob.slice(offset, offset + length).bytes();
      within(bytes.length === length);
      return bytes;
    }
  })(blob);
}

// The creator OS can disagree with the attributes. Check both encodings.
// A missing Unix type is common for DOS archives and permission-only modes.
function safeAttributes(
  attributes: number,
  mode: number | undefined,
  folder: boolean,
) {
  const expected = folder ? 0o040000 : 0o100000;
  const forbidden = 0x08 | 0x40 | 0x400 | (folder ? 0 : 0x10); // volume, device, reparse point, directory
  if (attributes & forbidden) return false;
  return [attributes >>> 16, mode ?? 0].every((value) => {
    const type = value & 0o170000;
    return type === 0 || type === expected;
  });
}

export async function* attachmentEntries(
  source: Source,
  limits: Limits,
): AsyncGenerator<Entry> {
  let count = 0,
    metadata = 0;
  function account(path: string) {
    metadata += Buffer.byteLength(path);
    within(++count <= limits.entries && metadata <= limits.metadataBytes);
  }
  if (!("size" in source)) {
    for (const { path, blob } of source) {
      account(path);
      yield {
        path,
        size: blob.size,
        async read(write) {
          if (blob instanceof Blob)
            return blob.stream().pipeTo(new WritableStream({ write }));
          for (let at = 0; at < blob.size; at += 65536)
            await write(await blob.range(at, Math.min(65536, blob.size - at)));
        },
      };
    }
    return;
  }
  // Keep duplicate and unsafe names visible for individual reporting. Enforce
  // path checks for both sources before reading any entry's contents.
  const zip = new ZipReader(boundedReader(source, limits.metadataBytes), {
    useWebWorkers: false,
    strictness: "balanced",
    filenameValidation: "tolerant",
    checkLocalDirectory: true,
    checkLocalFilename: true,
    checkSignature: true,
    checkOverlappingEntry: true,
  });
  try {
    for await (const e of zip.getEntriesGenerator()) {
      const path = e.filename;
      account(path);
      const folder =
        e.directory && path.endsWith("/") && e.uncompressedSize === 0;
      const invalid =
        !safeAttributes(e.externalFileAttributes, e.unixMode, folder) ||
        !basename(folder ? path.slice(0, -1) : path) ||
        e.symlink ||
        e.encrypted ||
        !!e.warnings?.length ||
        !Buffer.from(e.rawFilename).equals(Buffer.from(path));
      if (folder && !invalid) continue;
      yield {
        path,
        size: e.uncompressedSize,
        invalid: invalid || e.directory,
        async read(write) {
          if (invalid || e.directory) throw new Error("invalid attachment");
          await e.getData(new WritableStream<Uint8Array>({ write }));
        },
      };
    }
    if (zip.warnings?.some((w) => w.reason !== WARNING_DUPLICATE_FILENAME))
      throw new Error("invalid attachment archive");
  } finally {
    await zip.close();
  }
}

export function basename(path: string) {
  const parts = path.replaceAll("\\", "/").split("/");
  if (
    /[:\p{Cc}]/u.test(path) ||
    Buffer.from(path).toString() !== path ||
    parts.some((p) => !p.trim() || p.trim() === "." || p.trim() === "..")
  )
    return null;
  return parts.at(-1)?.trim().normalize("NFC") ?? null;
}
