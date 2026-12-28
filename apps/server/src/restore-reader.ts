import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { type FileEntry, Reader, ZipReader } from "@zip.js/zip.js";
import { csvCell } from "./csv.ts";
import type { PackageFile } from "./full-export-build.ts";
import { CSV_COPIES } from "./full-export-records.ts";
import { storedFiles } from "./restore-files.ts";
import {
  count,
  type DamagedFile,
  damage,
  type HumBuild,
  JOINED_TABLES,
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
  missingTables: string[];
  preview: Preview;
  /** Only commit on success. The last chunk can still fail verification. */
  replay(consumer: Consumer): Promise<Result<unknown>>;
}>;

function within(ok: boolean) {
  requireValid(ok, { kind: "limit" });
}

/** Exact positional reads. Identity must change on any replacement or mutation. */
export interface RestoreSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
  identity(): Promise<string>;
}

async function privateFile(
  path: string,
  run: (source: RestoreSource) => Promise<Pass>,
) {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    requireValid(stat.isFile());
    return await run({
      size: stat.size,
      async identity() {
        const s = await handle.stat({ bigint: true });
        return [s.dev, s.ino, s.size, s.ctimeNs].join("/");
      },
      async read(offset, length) {
        const bytes = new Uint8Array(length);
        for (let at = 0; at < length; ) {
          const { bytesRead } = await handle.read(
            bytes,
            at,
            length - at,
            offset + at,
          );
          if (!bytesRead) throw new Error("EOF");
          at += bytesRead;
        }
        return bytes;
      },
    });
  } finally {
    await handle.close();
  }
}

// Preserve external failures across the ZIP decoder's package-error boundary.
class External extends Error {}
async function external<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (cause) {
    throw new External("", { cause });
  }
}

// zip.js reads the central directory in one request. Bound it before allocation.
class Source extends Reader<RestoreSource> {
  source: RestoreSource;
  max: number;
  constructor(source: RestoreSource, max: number) {
    super(source);
    this.source = source;
    this.size = source.size;
    this.max = max;
  }
  override async readUint8Array(offset: number, length: number) {
    requireValid(
      count(offset) && count(length) && offset + length <= this.size,
    );
    within(length <= this.max);
    return external(async () => {
      const bytes = await this.source.read(offset, length);
      if (bytes.length !== length) throw new Error("EOF");
      return bytes;
    });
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
    if (
      error instanceof External ||
      (error instanceof Refusal && error.failure.kind !== "invalid")
    )
      throw error;
    throw new Refusal(damage(path, "changed"));
  }
}

function csv(path: string, expected: number, usePackageLayout: boolean) {
  const copy = CSV_COPIES.find((c) => path === `csv/${c.name}.csv`);
  const columns =
    copy && !usePackageLayout ? Object.keys(copy.columns) : undefined;
  const header = columns
    ? `\uFEFF${columns.map(csvCell).join(",")}\r\n`
    : "\uFEFF";
  let width = columns?.length;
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
          requireValid(c === "\n");
          if (width === undefined) width = cells;
          else {
            requireValid(cells === width);
            rows++;
          }
          cells = 0;
          state = "start";
        }
      }
    },
    finish() {
      requireValid(
        !decoder.decode() &&
          pos === header.length &&
          width !== undefined &&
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
  usePackageLayout: boolean,
  limits: RestoreLimits,
  bytes: number,
  progress: (done: number, total: number) => void,
  consumer?: Consumer,
) {
  const inventory = new Map(m.files.map((f) => [f.path, f]));
  for (const path of entries.keys())
    requireValid(path === "about.json" || inventory.has(path));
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
  await external(async () => progress(done, m.files.length));
  const damaged = new Map<string, DamagedFile["problem"]>();
  function collect(error: unknown) {
    if (!(error instanceof Refusal) || error.failure.kind !== "damaged")
      throw error;
    for (const file of error.failure.files)
      damaged.set(file.path, file.problem);
  }
  async function visit(
    path: string,
    sink: { write(bytes: Uint8Array): void | Promise<void>; finish?(): void },
  ) {
    const entry = entries.get(path),
      f = inventory.get(path);
    requireValid(f);
    if (!entry) damaged.set(path, "missing");
    else if (entry.uncompressedSize !== f.bytes) damaged.set(path, "changed");
    else {
      try {
        await read(entry, damaged.size ? () => {} : sink.write, f);
        if (!damaged.size) sink.finish?.();
      } catch (error) {
        collect(error);
      }
    }
    await external(async () => progress(++done, m.files.length));
  }
  // Parents before pieces, people before logins, independent of manifest order.
  const tables = Object.keys(m.records).sort((a, b) => rank(a) - rank(b));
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
    const index = JOINED_TABLES.has(table);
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
        if (consumer) await external(() => consumer.record(table, line));
      }),
    );
  }
  if (!damaged.size)
    try {
      stored.finish();
    } catch (error) {
      collect(error);
    }
  for (const copy of m.copies)
    await visit(copy.path, csv(copy.path, copy.rows, usePackageLayout));
  for (const file of m.files) {
    if (!file.record) continue;
    preview.files++;
    const check = stored.check(file.path);
    await visit(file.path, {
      async write(chunk) {
        check(chunk);
        if (consumer) await external(() => consumer.file(file, chunk));
      },
    });
  }
  if (damaged.size) {
    const files: DamagedFile[] = [];
    for (const { path } of m.files) {
      const problem = damaged.get(path);
      if (problem) {
        files.push({ path, problem });
        damaged.delete(path);
      }
    }
    for (const [path, problem] of damaged) files.push({ path, problem });
    throw new Refusal({ kind: "damaged", files });
  }
  return preview;
}

type Pass = ReturnType<typeof readManifest> & {
  preview: Preview;
  stamp: string;
};

/** A private regular file or a server-owned random-access source. */
export async function checkRestore(
  input: string | RestoreSource,
  build: HumBuild,
  budget: RestoreLimits,
  progress: (done: number, total: number) => void = () => {},
): Promise<RestoreCheck> {
  const limits = { ...budget },
    server = { ...build, migrations: [...build.migrations] };
  async function pass(previous?: string, consumer?: Consumer) {
    async function run(input: RestoreSource): Promise<Pass> {
      for (const n of Object.values(limits)) requireValid(count(n) && n > 0);
      requireValid(count(input.size));
      const identity = await input.identity();
      const source = new Source(input, limits.metadataBytes);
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
        requireValid(
          about,
          previous ? damage("about.json", "missing") : undefined,
        );
        within(about.uncompressedSize <= limits.metadataBytes);
        const decoder = new TextDecoder("utf8", { fatal: true });
        let text = "";
        const digest = await read(about, (b) => {
          text += decoder.decode(b, { stream: true });
        });
        const stamp = `${identity}/${digest}`;
        requireValid(
          !previous || previous === stamp,
          damage("about.json", "changed"),
        );
        const parsed = readManifest(text + decoder.decode(), server);
        const preview = await verify(
          entries,
          parsed.manifest,
          parsed.usePackageLayout,
          limits,
          source.size,
          consumer ? () => {} : progress,
          consumer,
        );
        requireValid((await external(() => input.identity())) === identity);
        return { ...parsed, preview, stamp };
      } catch (error) {
        if (error instanceof Refusal || error instanceof External) throw error;
        throw new Refusal({ kind: "invalid" });
      } finally {
        await zip.close();
      }
    }
    return typeof input === "string" ? privateFile(input, run) : run(input);
  }
  function refused(e: unknown): { ok: false; failure: RestoreFailure } {
    if (e instanceof External) throw e.cause;
    if (!(e instanceof Refusal)) throw e;
    return { ok: false, failure: e.failure };
  }
  try {
    const { stamp, manifest, older, missingTables, preview } = await pass();
    return {
      ok: true,
      manifest,
      older,
      missingTables,
      preview,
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
