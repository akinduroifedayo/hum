import { Reader, WARNING_DUPLICATE_FILENAME, ZipReader } from "@zip.js/zip.js";

export interface Limits {
  entries: number;
  metadataBytes: number;
  expandedBytes: number;
  maxFileBytes: number;
}

// Use server-owned, file-backed Blobs for staged uploads. Paths are labels only.
export type Source = Blob | readonly { path: string; blob: Blob }[];
export interface Entry {
  path: string;
  size: number;
  invalid?: boolean;
  read(write: (bytes: Uint8Array) => void): Promise<void>;
}

function within(ok: boolean) {
  if (!ok) throw new RangeError("attachment budget");
}

// zip.js requests the central directory in a single read.
function boundedReader(blob: Blob, max: number) {
  return new (class extends Reader<Blob> {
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
      const bytes = await blob.slice(offset, offset + length).bytes();
      within(bytes.length === length);
      return bytes;
    }
  })(blob);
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
  if (!(source instanceof Blob)) {
    for (const { path, blob } of source) {
      account(path);
      yield {
        path,
        size: blob.size,
        async read(write) {
          await blob.stream().pipeTo(new WritableStream({ write }));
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
      const invalid =
        e.symlink ||
        e.encrypted ||
        !!e.warnings?.length ||
        !Buffer.from(e.rawFilename).equals(Buffer.from(path));
      if (
        e.directory &&
        !invalid &&
        e.uncompressedSize === 0 &&
        basename(path.replace(/\/$/, ""))
      )
        continue;
      yield {
        path,
        size: e.uncompressedSize,
        invalid: invalid || e.directory,
        async read(write) {
          if (e.directory) throw new Error("directory");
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
    /^[a-z]:/i.test(path) ||
    path.includes("\0") ||
    Buffer.from(path).toString() !== path ||
    parts.some((p) => !p.trim() || p.trim() === "." || p.trim() === "..")
  )
    return null;
  return parts.at(-1)?.trim().normalize("NFC") ?? null;
}
