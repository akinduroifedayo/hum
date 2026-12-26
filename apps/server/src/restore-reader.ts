import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { type FileEntry, Reader, ZipReader } from "@zip.js/zip.js";
import { csvCell } from "./csv.ts";
import type { PackageFile } from "./full-export-build.ts";
import { CSV_COPIES, EXPORT_RECORDS } from "./full-export-records.ts";
import { storedFiles } from "./restore-files.ts";
import {
  count,
  type HumBuild,
  parseObject,
  Refusal,
  type RestoreFailure,
  type RestoreManifest,
  readManifest,
  requireValid,
  uuid,
} from "./restore-manifest.ts";

/** Supplied by the server from its memory and storage budgets, never by the ZIP. */
export interface RestoreLimits {
  expandedBytes: number;
  metadataBytes: number;
  entries: number;
  indexedRows: number;
  lineBytes: number;
}

interface Consumer {
  record(table: string, line: string): Promise<void>;
  file(file: PackageFile, chunk: Uint8Array): Promise<void>;
}

interface Preview {
  sites: string[];
  admins: { id: string; name: string; email: string }[];
  records: number;
  files: number;
  bytes: number;
}

type Result<T> = ({ ok: true } & T) | { ok: false; failure: RestoreFailure };
export type RestoreCheck = Result<{
  manifest: RestoreManifest;
  older: boolean;
  preview: Preview;
  /** Only commit on success. The last chunk can still fail verification. */
  replay(consumer: Consumer): Promise<Result<unknown>>;
}>;

function within(ok: boolean) {
  requireValid(ok, { kind: "limit" });
}

// zip.js reads the central directory in one request. Bound it before allocation.
class Source extends Reader<FileHandle> {
  handle: FileHandle;
  max: number;
  constructor(handle: FileHandle, size: number, max: number) {
    super(handle);
    this.handle = handle;
    this.size = size;
    this.max = max;
  }
  override async readUint8Array(offset: number, length: number) {
    requireValid(
      count(offset) && count(length) && offset + length <= this.size,
    );
    within(length <= this.max);
    const bytes = new Uint8Array(length);
    for (let at = 0; at < length; ) {
      const { bytesRead } = await this.handle.read(
        bytes,
        at,
        length - at,
        offset + at,
      );
      requireValid(bytesRead > 0);
      at += bytesRead;
    }
    return bytes;
  }
}

async function read(
  entry: FileEntry,
  write: (bytes: Uint8Array) => void | Promise<void>,
  file?: PackageFile,
) {
  const path = entry.filename;
  const hash = createHash("sha256");
  let size = 0;
  try {
    await entry.getData(
      new WritableStream<Uint8Array>({
        async write(bytes) {
          size += bytes.length;
          requireValid(size <= entry.uncompressedSize);
          hash.update(bytes);
          await write(bytes);
        },
      }),
    );
    const digest = hash.digest("hex");
    requireValid(
      size === entry.uncompressedSize && (!file || file.sha256 === digest),
    );
    return digest;
  } catch (error) {
    if (error instanceof Refusal && error.failure.kind !== "invalid")
      throw error;
    throw new Refusal({ kind: "changed", path });
  }
}

function csv(path: string, expected: number) {
  const copy = CSV_COPIES.find((c) => path === `csv/${c.name}.csv`);
  requireValid(copy);
  const columns = Object.keys(copy.columns);
  const header = `\uFEFF${columns.map(csvCell).join(",")}\r\n`;
  const decoder = new TextDecoder("utf8", { fatal: true, ignoreBOM: true });
  let pos = 0,
    rows = 0,
    cells = 0;
  let state: "start" | "quoted" | "quote" | "cr" = "start";
  return {
    write(bytes: Uint8Array) {
      for (const c of decoder.decode(bytes, { stream: true })) {
        if (pos < header.length) requireValid(c === header[pos++]);
        else if (state === "start") {
          requireValid(c === '"');
          state = "quoted";
        } else if (state === "quoted") {
          if (c === '"') state = "quote";
        } else if (state === "quote") {
          if (c === '"') state = "quoted";
          else {
            cells++;
            requireValid(c === "," || c === "\r");
            state = c === "," ? "start" : "cr";
          }
        } else {
          requireValid(c === "\n" && cells === columns.length);
          cells = 0;
          rows++;
          state = "start";
        }
      }
    },
    finish() {
      requireValid(
        !decoder.decode() &&
          pos === header.length &&
          rows === expected &&
          cells === 0 &&
          state === "start",
      );
    },
  };
}

function lines(
  max: number,
  expected: number,
  accept: (line: string) => Promise<void>,
) {
  const decoder = new TextDecoder("utf8", { fatal: true, ignoreBOM: true });
  let text = "",
    size = 0,
    rows = 0;
  return {
    async write(bytes: Uint8Array) {
      for (let start = 0; start < bytes.length; ) {
        const end = bytes.indexOf(10, start);
        const part = bytes.subarray(start, end === -1 ? bytes.length : end);
        size += part.length;
        within(size <= max);
        text += decoder.decode(part, { stream: end === -1 });
        if (end === -1) break;
        requireValid(rows < expected);
        await accept(text);
        rows++;
        start = end + 1;
        text = "";
        size = 0;
      }
    },
    finish() {
      requireValid(!size && rows === expected);
    },
  };
}

async function verify(
  entries: Map<string, FileEntry>,
  m: RestoreManifest,
  limits: RestoreLimits,
  bytes: number,
  progress: (done: number, total: number) => void,
  consumer?: Consumer,
) {
  async function deliver(send: () => Promise<void>) {
    try {
      await send();
    } catch {
      throw new Refusal({ kind: "consumer" });
    }
  }
  const inventory = new Map(m.files.map((f) => [f.path, f]));
  for (const f of m.files) {
    const entry = entries.get(f.path);
    requireValid(entry, { kind: "missing", path: f.path });
    requireValid(entry.uncompressedSize === f.bytes, {
      kind: "changed",
      path: f.path,
    });
  }
  requireValid(entries.size === inventory.size + 1);
  const preview: Preview = {
    sites: [],
    admins: [],
    files: 0,
    records: 0,
    bytes,
  };
  const admins = new Map<string, string>();
  let previewBytes = 0;
  function retain(value: string) {
    previewBytes += Buffer.byteLength(value);
    within(previewBytes <= limits.metadataBytes);
    return value;
  }
  const stored = storedFiles(m.files);
  let done = 0,
    indexed = 0;
  progress(done, m.files.length);
  async function visit(
    path: string,
    sink: {
      write(bytes: Uint8Array): void | Promise<void>;
      finish?(): void;
    },
  ) {
    const entry = entries.get(path);
    const f = inventory.get(path);
    requireValid(entry && f);
    await read(entry, sink.write, f);
    sink.finish?.();
    progress(++done, m.files.length);
  }
  // Parents before pieces, people before logins, independent of manifest order.
  const tables = Object.keys(EXPORT_RECORDS).sort((a, b) => rank(a) - rank(b));
  function rank(table: string) {
    return ["media_part", "document_part", "login"].includes(table) ? 1 : 0;
  }
  for (const table of tables) {
    const info = m.records[table];
    requireValid(info);
    preview.records += info.count;
    const excluded = [
      ...Object.keys(info.withheld ?? {}),
      ...Object.keys(info.in_files ?? {}),
    ];
    const index = [
      "media",
      "media_part",
      "document_version",
      "document_part",
      "equipment_flag_photo",
      "site",
      "person",
      "login",
    ].includes(table);
    if (index) indexed += info.count;
    within(indexed <= limits.indexedRows);
    await visit(
      info.path,
      lines(limits.lineBytes, info.count, async (line) => {
        const r = parseObject(line);
        requireValid(
          Object.keys(r).length > 0 &&
            excluded.every((k) => !Object.hasOwn(r, k)),
        );
        if (index) stored.row(table, r);
        if (r.deleted_at === null && r.organisation_id === m.organisation.id) {
          if (table === "site" && typeof r.name === "string")
            preview.sites.push(retain(r.name));
          if (
            table === "person" &&
            r.company_role === "Admin" &&
            r.access_ended_at === null &&
            uuid(r.id) &&
            typeof r.name === "string"
          )
            admins.set(r.id, retain(r.name));
          if (
            table === "login" &&
            r.kind === "staff" &&
            (r.link_kind === null || r.link_kind === "reset") &&
            uuid(r.person_id) &&
            typeof r.email === "string"
          ) {
            const name = admins.get(r.person_id);
            if (name)
              preview.admins.push({
                id: r.person_id,
                name,
                email: retain(r.email),
              });
          }
        }
        if (consumer) await deliver(() => consumer.record(table, line));
      }),
    );
  }
  stored.finish();
  for (const copy of m.copies)
    await visit(copy.path, csv(copy.path, copy.rows));
  for (const file of m.files) {
    if (!file.record) continue;
    preview.files++;
    const check = stored.check(file.path);
    await visit(file.path, {
      async write(chunk) {
        check(chunk);
        if (consumer) await deliver(() => consumer.file(file, chunk));
      },
    });
  }
  return preview;
}

/** A server-owned private regular file. A checksum detects damage, never authorship. */
export async function checkRestore(
  path: string,
  build: HumBuild,
  budget: RestoreLimits,
  progress: (done: number, total: number) => void = () => {},
): Promise<RestoreCheck> {
  const limits = { ...budget },
    server = { ...build };
  async function pass(previous?: string, consumer?: Consumer) {
    for (const n of Object.values(limits)) requireValid(count(n) && n > 0);
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat({ bigint: true });
      requireValid(stat.isFile() && count(Number(stat.size)));
      const identity = [stat.dev, stat.ino, stat.size, stat.ctimeNs].join("/");
      const source = new Source(
        handle,
        Number(stat.size),
        limits.metadataBytes,
      );
      const zip = new ZipReader(source, {
        useWebWorkers: false,
        strictness: "strict",
        filenameValidation: "strict",
        checkSignature: true,
        checkOverlappingEntry: true,
      });
      try {
        const entries = new Map<string, FileEntry>();
        let total = 0;
        for await (const e of zip.getEntriesGenerator()) {
          within(entries.size < limits.entries);
          requireValid(
            !e.directory &&
              !e.symlink &&
              !e.encrypted &&
              !entries.has(e.filename) &&
              count(e.uncompressedSize) &&
              /^[a-z0-9._/-]+$/.test(e.filename) &&
              Buffer.from(e.rawFilename).equals(Buffer.from(e.filename)),
          );
          total += e.uncompressedSize;
          within(total <= limits.expandedBytes);
          entries.set(e.filename, e);
        }
        const about = entries.get("about.json");
        requireValid(about, { kind: "missing", path: "about.json" });
        within(about.uncompressedSize <= limits.metadataBytes);
        const decoder = new TextDecoder("utf8", { fatal: true });
        let text = "";
        const digest = await read(about, (b) => {
          text += decoder.decode(b, { stream: true });
        });
        const stamp = `${identity}/${digest}`;
        requireValid(!previous || previous === stamp, {
          kind: "changed",
          path: "about.json",
        });
        const parsed = readManifest(text + decoder.decode(), server);
        const preview = await verify(
          entries,
          parsed.manifest,
          limits,
          source.size,
          consumer ? () => {} : progress,
          consumer,
        );
        requireValid(
          (await handle.stat({ bigint: true })).ctimeNs === stat.ctimeNs,
        );
        return { ...parsed, preview, stamp };
      } finally {
        await zip.close();
      }
    } finally {
      await handle.close();
    }
  }
  function refused(e: unknown): { ok: false; failure: RestoreFailure } {
    return {
      ok: false,
      failure: e instanceof Refusal ? e.failure : { kind: "invalid" },
    };
  }
  try {
    const { stamp, ...result } = await pass();
    return {
      ok: true,
      ...result,
      async replay(consumer) {
        try {
          await pass(stamp, consumer);
          return { ok: true };
        } catch (e) {
          return refused(e);
        }
      },
    };
  } catch (e) {
    return refused(e);
  }
}
