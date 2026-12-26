import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import { actingRole, rolesAt, siteVisibleTo } from "./access.ts";
import {
  basename,
  type Source,
  type StagedFile,
} from "./import-attachment-reader.ts";
import { planAttachments } from "./import-attachments.ts";

export class StageFailure extends Error {
  status: 400 | 403 | 404 | 409 | 413 | 422;
  constructor(status: StageFailure["status"]) {
    super("attachment_stage");
    this.status = status;
  }
}
export async function scope(
  db: Pool | PoolClient,
  actor: string,
  site: string,
  lock = false,
) {
  const { rows } = await db.query<{
    organisation_id: string;
    max_file_bytes: string;
  }>(
    // i18n-ignore: SQL row lock held through the import transaction.
    `SELECT s.organisation_id,s.max_file_bytes FROM site s WHERE s.id=$2 AND ${siteVisibleTo("$1")} ${lock ? "FOR SHARE" : ""}`,
    [actor, site],
  );
  if (!rows[0]) throw new StageFailure(404);
  if (lock) {
    await db.query("SELECT id FROM person WHERE id=$1 FOR SHARE", [actor]);
    await db.query(
      "SELECT id FROM site_member WHERE person_id=$1 AND site_id=$2 FOR SHARE",
      [actor, site],
    );
  }
  const role = actingRole(await rolesAt(db, actor, site), "importRecords");
  if (!role) throw new StageFailure(403);
  return {
    role,
    organisation_id: rows[0].organisation_id,
    maxFileBytes: Number(rows[0].max_file_bytes),
  };
}

// Anonymous scratch file. Remove only the new empty directory entry before
// receiving bytes. No later read reopens a name, even on cancellation or crash.
export async function attachmentScratch() {
  const path = join(tmpdir(), randomUUID());
  const f = await open(
    path,
    constants.O_CREAT |
      constants.O_EXCL |
      constants.O_RDWR |
      constants.O_NOFOLLOW |
      constants.O_NONBLOCK,
    0o600,
  );
  try {
    await unlink(path);
    return f;
  } catch (err) {
    await f.close();
    throw err;
  }
}
async function stamp(f: FileHandle) {
  const s = await f.stat({ bigint: true });
  if (!s.isFile() || s.nlink !== 0n) throw new StageFailure(409);
  return [s.dev, s.ino, s.size, s.ctimeNs].join("/");
}
export async function sealedFile(f: FileHandle, size: number) {
  const identity = await stamp(f);
  if ((await f.stat()).size !== size) throw new StageFailure(409);
  async function check() {
    if ((await stamp(f)) !== identity) throw new StageFailure(409);
  }
  return {
    size,
    check,
    async range(offset: number, length: number) {
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        !Number.isSafeInteger(length) ||
        length < 0 ||
        length > limits.metadataBytes ||
        offset + length > size
      )
        throw new StageFailure(409);
      await check();
      const data = Buffer.alloc(length);
      for (let at = 0; at < length; ) {
        const { bytesRead } = await f.read(data, at, length - at, offset + at);
        if (!bytesRead) throw new StageFailure(409);
        at += bytesRead;
      }
      await check();
      return data;
    },
  };
}

const limits = {
  entries: 10000,
  metadataBytes: 8 * 1024 ** 2,
  expandedBytes: 1024 ** 3,
};
const slots = 256;
const lifetime = 60 * 60 * 1000;
type Stage = {
  actor: string;
  site: string;
  path: string | null;
  file?: FileHandle;
  blob?: StagedFile & { check(): Promise<void> };
  digest?: string;
  expires: number;
  timer?: NodeJS.Timeout;
  batch?: string;
  cancel?: () => void;
};
const stores = new WeakMap<Pool, Map<string, Stage>>();
function store(pool: Pool) {
  let map = stores.get(pool);
  if (!map) {
    map = new Map();
    stores.set(pool, map);
  }
  return map;
}
function discard(map: Map<string, Stage>, id: string, s: Stage) {
  if (map.get(id) === s) {
    map.delete(id);
    clearTimeout(s.timer);
    s.cancel?.();
    return s.file?.close();
  }
}
function owned(pool: Pool, actor: string, site: string, id: string) {
  const s = store(pool).get(id);
  if (!s || s.actor !== actor || s.site !== site || s.expires <= Date.now())
    throw new StageFailure(404);
  return s;
}
export async function cancelStage(
  pool: Pool,
  actor: string,
  site: string,
  id: string,
) {
  await scope(pool, actor, site);
  const s = owned(pool, actor, site, id);
  return discard(store(pool), id, s);
}

export async function uploadAttachment(
  pool: Pool,
  actor: string,
  site: string,
  id: string,
  path: string | null,
  request: Pick<Request, "body" | "signal">,
) {
  const { maxFileBytes } = await scope(pool, actor, site);
  if (
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) ||
    (path !== null && (!basename(path) || path.length > 4096))
  )
    throw new StageFailure(400);
  const map = store(pool);
  const previous = map.has(id) ? owned(pool, actor, site, id) : undefined;
  if (previous && (!previous.digest || previous.path !== path))
    throw new StageFailure(409);
  if (!previous && map.size >= slots) throw new StageFailure(413);
  const s: Stage = previous ?? {
    actor,
    site,
    path,
    expires: Date.now() + lifetime,
  };
  if (!previous) {
    map.set(id, s);
    s.timer = setTimeout(() => {
      void discard(map, id, s)?.catch(() => {});
    }, lifetime).unref();
  }
  const hash = createHash("sha256");
  let size = 0;
  try {
    if (!previous) s.file = await attachmentScratch();
    if (map.get(id) !== s) throw new StageFailure(409);
    const reader = request.body?.getReader();
    const stop = () => {
      void reader?.cancel().catch(() => {});
    };
    if (!previous) s.cancel = stop;
    if (request.signal.aborted) stop();
    request.signal.addEventListener("abort", stop, { once: true });
    try {
      while (reader) {
        const { value, done } = await reader.read();
        if (map.get(id) !== s) throw new StageFailure(409);
        if (done) break;
        size += value.length;
        if (size > limits.expandedBytes) throw new StageFailure(413);
        hash.update(value);
        if (!previous && (path === null || size <= maxFileBytes)) {
          for (let at = 0; at < value.length; ) {
            const n = await s.file?.write(value, at, value.length - at);
            if (!n?.bytesWritten) throw new StageFailure(409);
            at += n.bytesWritten;
          }
        }
      }
    } finally {
      request.signal.removeEventListener("abort", stop);
      if (!previous) delete s.cancel;
      reader?.releaseLock();
    }
    if (request.signal.aborted) throw new StageFailure(409);
    await scope(pool, actor, site);
    if (map.get(id) !== s) throw new StageFailure(409);
    const digest = hash.digest("hex");
    if (previous) {
      if (previous.digest !== digest) throw new StageFailure(409);
    } else if (s.file) {
      // Oversized folder entries are report-only. Never expose partial bytes
      // if the site raises its limit before a later preview.
      if (path !== null && size > maxFileBytes) {
        await s.file.close();
        delete s.file;
        s.blob = {
          size,
          async check() {},
          async range() {
            throw new StageFailure(409);
          },
        };
      } else s.blob = await sealedFile(s.file, size);
      if (map.get(id) !== s) throw new StageFailure(409);
      s.digest = digest;
    }
    return { id, size, maxFileBytes };
  } catch (error) {
    if (!previous) {
      clearTimeout(s.timer);
      if (map.get(id) === s) map.delete(id);
      await s.file?.close();
    }
    throw error;
  }
}

// Only identify inline types from bytes. Other documents use Hum's download fallback.
function mime(b: Buffer) {
  if (b.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (b.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return "image/png";
  if (["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString()))
    return "image/gif";
  if (
    b.subarray(0, 4).toString() === "RIFF" &&
    b.subarray(8, 12).toString() === "WEBP"
  )
    return "image/webp";
  return "application/octet-stream";
}
export type Selection = {
  ids: readonly string[];
  rows: readonly { row: string; names: readonly string[] }[];
};
/** Safe response for the future import preview. Never serialize staging resources. */
export async function previewAttachments(
  pool: Pool,
  actor: string,
  site: string,
  input: Selection,
) {
  const { plan, digest } = await inspectSelection(pool, actor, site, input);
  return { plan, digest };
}
export async function inspectSelection(
  pool: Pool,
  actor: string,
  site: string,
  input: Selection,
  tx?: { client: PoolClient; batch: string },
) {
  const db = tx?.client ?? pool;
  const access = await scope(db, actor, site, !!tx);
  const { ids, rows } = input;
  if (ids.length > slots || new Set(ids).size !== ids.length)
    throw new StageFailure(400);
  let refs = 0,
    text = 0;
  if (rows.length > limits.entries) throw new StageFailure(413);
  for (const { row, names } of rows) {
    for (const name of names) {
      text += Buffer.byteLength(row) + Buffer.byteLength(name);
      if (++refs > limits.entries || text > limits.metadataBytes)
        throw new StageFailure(413);
    }
  }
  const entries = ids.map((id) => {
    const s = owned(pool, actor, site, id);
    // An outer rollback can leave the reservation in memory. The owner can
    // still preview the same bytes, but only the reserved batch may write.
    if (!s.blob || (tx && s.batch && s.batch !== tx.batch))
      throw new StageFailure(409);
    if (!s.file && s.blob.size <= access.maxFileBytes)
      throw new StageFailure(409);
    return { id, s, blob: s.blob };
  });
  const first = entries[0];
  const source: Source =
    entries.length === 1 && first?.s.path === null
      ? first.blob
      : entries.map(({ s, blob }) => {
          if (s.path === null) throw new StageFailure(400);
          return { path: s.path, blob };
        });
  const budget = { ...limits, maxFileBytes: access.maxFileBytes };
  function check() {
    for (const { id, s } of entries)
      if (owned(pool, actor, site, id) !== s) throw new StageFailure(409);
  }
  const plan = await planAttachments(rows, source, budget, (_, bytes) => {
    const type = mime(bytes);
    return {
      kind: type === "image/jpeg" ? "photo" : "document",
      mime: type,
      id: randomUUID(),
    };
  }).catch((error) => {
    throw error instanceof StageFailure
      ? error
      : new StageFailure(error instanceof RangeError ? 413 : 422);
  });
  for (const { blob } of entries) await blob.check();
  if (
    !tx &&
    (await scope(pool, actor, site)).maxFileBytes !== access.maxFileBytes
  )
    throw new StageFailure(409);
  check();
  // Reused names can amplify a long ZIP path many times in a persisted report.
  for (const m of plan.matched) {
    text += Buffer.byteLength(m.file.path);
    if (text > limits.metadataBytes) throw new StageFailure(413);
  }
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        site,
        actor,
        entries.map(({ id, s }) => [id, s.digest]),
        plan,
      ]),
    )
    .digest("hex");
  return {
    plan,
    digest,
    source,
    budget,
    access,
    check,
    async claim() {
      if (!tx) throw new StageFailure(409);
      for (const { blob } of entries) await blob.check();
      check();
      for (const { s } of entries)
        if (s.batch && s.batch !== tx.batch) throw new StageFailure(409);
      for (const { s } of entries) s.batch = tx.batch;
    },
  };
}
