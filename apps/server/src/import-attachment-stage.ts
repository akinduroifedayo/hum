import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ImportError,
  ImportFileSent,
  ImportSupply,
  ImportSupplyProblem,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actingRole, rolesAt, siteVisibleTo } from "./access.ts";
import {
  attachmentEntries,
  basename,
  type Entry,
  type StagedFile,
} from "./import-attachment-reader.ts";
import {
  attachmentReport,
  type CurrentFile,
  inspectAttachments,
  matchAttachments,
  type NamedFiles,
  type SuppliedFile,
  sameContent,
} from "./import-attachments.ts";

export class AttachmentFailure extends Error {
  problem: ImportSupplyProblem | "bad_request" | "not_found" | "role_refused";
  constructor(problem: AttachmentFailure["problem"]) {
    super(`attachments_${problem}`);
    this.problem = problem;
  }
}

/** What a failed supply answers, like every other refusal of an import. */
export const attachmentError = ({ problem }: AttachmentFailure): ImportError =>
  problem === "bad_request" ||
  problem === "not_found" ||
  problem === "role_refused"
    ? { error: problem }
    : { error: "attachments", problem };

/** The site's limit, if this person may import there. `lock` holds both until the transaction ends. */
async function limitAt(
  db: Pool | PoolClient,
  actor: string,
  site: string,
  lock = false,
): Promise<number> {
  const { rows } = await db.query<{ max_file_bytes: string }>(
    // i18n-ignore: SQL row lock held through the import transaction.
    `SELECT s.max_file_bytes FROM site s WHERE s.id=$2 AND ${siteVisibleTo("$1")} ${lock ? "FOR SHARE" : ""}`,
    [actor, site],
  );
  if (!rows[0]) throw new AttachmentFailure("not_found");
  if (lock) {
    await db.query("SELECT id FROM person WHERE id=$1 FOR SHARE", [actor]);
    await db.query(
      "SELECT id FROM site_member WHERE person_id=$1 AND site_id=$2 FOR SHARE",
      [actor, site],
    );
  }
  if (!actingRole(await rolesAt(db, actor, site), "importRecords"))
    throw new AttachmentFailure("role_refused");
  return Number(rows[0].max_file_bytes);
}

// Anonymous scratch file. Remove only the new empty directory entry before
// receiving bytes. No later read reopens a name, even on cancellation or crash.
async function scratchFile() {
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

/** What one supply may hold. */
const limits = {
  entries: 10000,
  metadataBytes: 8 * 1024 ** 2,
  expandedBytes: 1024 ** 3,
};
/** What a server holds for every import at once. A new supply is refused, never an old one dropped. */
const supplies = 64;
const heldBytes = 4 * limits.expandedBytes;
/** Since the supply was last used. */
const lifetime = 60 * 60 * 1000;

interface Member {
  path: string;
  zip: boolean;
  /** Where its bytes start in the supply's file. A file over the limit has a size and no bytes. */
  start: number;
  size: number;
  sha256: string | null;
  inspected?: { maxFileBytes: number; files: SuppliedFile[] };
}
/** One supply: a single file on disk that every member is appended to. */
interface Stage {
  actor: string;
  site: string;
  file: Promise<FileHandle>;
  members: Map<string, Member>;
  /** Packed retained bytes between turns, plus reserved writes during a turn. */
  end: number;
  uploads: number;
  /** Uploads, previews and the import itself use the file one after another. */
  turn: Promise<unknown>;
  ended: AbortController;
  timer: NodeJS.Timeout;
}
interface Store {
  stages: Map<string, Stage>;
  /** Physical scratch reservations across stages, including active uploads. */
  bytes: number;
}
const stores = new WeakMap<Pool, Store>();
function storeOf(pool: Pool): Store {
  let store = stores.get(pool);
  if (!store) {
    store = { stages: new Map(), bytes: 0 };
    stores.set(pool, store);
  }
  return store;
}

const memberKey = (path: string, zip: boolean) => JSON.stringify([zip, path]);

function discard(store: Store, id: string, stage: Stage) {
  if (store.stages.get(id) !== stage) return;
  store.stages.delete(id);
  clearTimeout(stage.timer);
  stage.ended.abort();
  void stage.file
    .then(async (f) => {
      await f.close();
      store.bytes -= stage.end;
    })
    .catch(() => {});
}

function owned(store: Store, actor: string, site: string, id: string): Stage {
  const stage = store.stages.get(id);
  if (!stage || stage.actor !== actor || stage.site !== site)
    throw new AttachmentFailure("gone");
  return stage;
}

function openStage(store: Store, actor: string, site: string, id: string) {
  if (store.stages.size >= supplies) throw new AttachmentFailure("full");
  const stage: Stage = {
    actor,
    site,
    file: scratchFile(),
    members: new Map(),
    end: 0,
    uploads: 0,
    turn: Promise.resolve(),
    ended: new AbortController(),
    timer: setTimeout(() => discard(store, id, stage), lifetime).unref(),
  };
  store.stages.set(id, stage);
  // Uploads waiting on it fail with it, and the next one starts afresh.
  stage.file.catch(() => discard(store, id, stage));
  return stage;
}

function inTurn<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
  const turn = stage.turn.then(async () => {
    await stage.file;
    live(stage);
    stage.timer.refresh();
    return work();
  });
  stage.turn = turn.catch(() => {});
  return turn;
}

function live(stage: Stage) {
  if (stage.ended.signal.aborted) throw new AttachmentFailure("gone");
}

async function readAt(file: FileHandle, data: Buffer, offset: number) {
  for (let at = 0; at < data.length; ) {
    const { bytesRead } = await file.read(
      data,
      at,
      data.length - at,
      offset + at,
    );
    if (!bytesRead) throw new AttachmentFailure("gone");
    at += bytesRead;
  }
}

async function writeAt(file: FileHandle, data: Uint8Array, offset: number) {
  for (let at = 0; at < data.length; ) {
    const { bytesWritten } = await file.write(
      data,
      at,
      data.length - at,
      offset + at,
    );
    if (!bytesWritten)
      throw new Error("attachment scratch write made no progress");
    at += bytesWritten;
  }
}

function bytesOf(stage: Stage, { start, size }: Member): StagedFile {
  return {
    size,
    async range(offset, length) {
      if (offset < 0 || length < 0 || offset + length > size)
        throw new RangeError("attachment range");
      live(stage);
      const data = Buffer.alloc(length);
      await readAt(await stage.file, data, start + offset);
      return data;
    },
  };
}

const sourceOf = (stage: Stage, member: Member) =>
  member.zip
    ? bytesOf(stage, member)
    : [{ path: member.path, blob: bytesOf(stage, member) }];

async function inspectMember(
  stage: Stage,
  member: Member,
  maxFileBytes: number,
): Promise<SuppliedFile[]> {
  if (member.inspected?.maxFileBytes === maxFileBytes)
    return member.inspected.files;
  // The limit went up, and Hum was never sent the bytes that fit it now.
  if (member.sha256 === null && member.size <= maxFileBytes)
    throw new AttachmentFailure("gone");
  try {
    const files = await inspectAttachments(
      sourceOf(stage, member),
      { ...limits, maxFileBytes },
      (_, bytes) => {
        const type = mime(bytes);
        return {
          kind: type === "image/jpeg" ? "photo" : "document",
          mime: type,
          id: randomUUID(),
        };
      },
    );
    live(stage);
    member.inspected = { maxFileBytes, files };
    return files;
  } catch (error) {
    live(stage);
    if (error instanceof AttachmentFailure) throw error;
    throw new AttachmentFailure(
      error instanceof RangeError ? "too_large" : "unreadable",
    );
  }
}

const blockBytes = 65536;

/** Compare a retry against its own member before reserving any scratch bytes. */
async function receive(
  store: Store,
  stage: Stage,
  before: Member | undefined,
  request: Pick<Request, "body" | "signal">,
  maxBytes: number,
  scratchBytes: number,
) {
  const file = await stage.file;
  const start = stage.end;
  const hash = createHash("sha256");
  const reader = request.body?.getReader();
  const stop = () => void reader?.cancel().catch(() => {});
  const ended = AbortSignal.any([request.signal, stage.ended.signal]);
  const check = () => {
    if (ended.aborted) throw new AttachmentFailure("gone");
  };
  let size = 0;
  const prior = before?.sha256 === null ? undefined : before;
  let comparing = prior !== undefined;
  const block = Buffer.alloc(blockBytes);

  function reserve(length: number) {
    check();
    if (store.bytes + length > scratchBytes)
      throw new AttachmentFailure("full");
    stage.end += length;
    store.bytes += length;
  }

  // Until the first difference, the old member is the only copy of the prefix.
  // Materialize it in the append area before storing any changed bytes.
  async function copyPrefix() {
    if (!prior) return;
    reserve(size);
    for (let at = 0; at < size; at += blockBytes) {
      const bytes = block.subarray(0, Math.min(blockBytes, size - at));
      await readAt(file, bytes, prior.start + at);
      check();
      await writeAt(file, bytes, start + at);
      stage.timer.refresh();
    }
    comparing = false;
  }

  if (ended.aborted) stop();
  ended.addEventListener("abort", stop, { once: true });
  try {
    while (reader) {
      const { value, done } = await reader.read();
      check();
      if (done) break;
      if (size + value.length > maxBytes)
        throw new AttachmentFailure("too_large");
      for (let at = 0; at < value.length; at += blockBytes) {
        const part = value.subarray(at, at + blockBytes);
        if (comparing && prior) {
          const equal = block.subarray(0, part.length);
          if (size + part.length <= prior.size) {
            await readAt(file, equal, prior.start + size);
            if (!equal.equals(part)) await copyPrefix();
          } else await copyPrefix();
        }
        if (!comparing) {
          reserve(part.length);
          await writeAt(file, part, start + size);
        }
        size += part.length;
        stage.timer.refresh();
      }
      hash.update(value);
    }
    check();
    if (comparing && size === prior?.size) return null;
    if (comparing) await copyPrefix();
    check();
    return { start, size, sha256: hash.digest("hex") };
  } finally {
    ended.removeEventListener("abort", stop);
    reader?.releaseLock();
  }
}

/** Release reserved bytes only once the file has actually shrunk. */
async function rewind(store: Store, stage: Stage, start: number) {
  if (stage.ended.signal.aborted || stage.end === start) return;
  await (await stage.file).truncate(start);
  if (stage.ended.signal.aborted) return;
  store.bytes -= stage.end - start;
  stage.end = start;
}

/** Pack retained ranges left in file order. The turn excludes all other
 * reads/writes, and each block is read before any overlapping destination write.
 * A failed move invalidates the supply. The file has no name to survive a crash.
 */
async function compact(store: Store, id: string, stage: Stage) {
  const file = await stage.file;
  const kept = [...stage.members.values()]
    .filter(({ sha256, size }) => sha256 !== null && size > 0)
    .sort((a, b) => a.start - b.start);
  let end = 0;
  try {
    const block = Buffer.alloc(blockBytes);
    for (const member of kept) {
      if (member.start !== end) {
        for (let at = 0; at < member.size; at += blockBytes) {
          const bytes = block.subarray(
            0,
            Math.min(blockBytes, member.size - at),
          );
          await readAt(file, bytes, member.start + at);
          live(stage);
          await writeAt(file, bytes, end + at);
          stage.timer.refresh();
        }
        member.start = end;
      }
      end += member.size;
    }
    live(stage);
    await rewind(store, stage, end);
  } catch (error) {
    discard(store, id, stage);
    throw error;
  }
}

/**
 * Adds one file, or one ZIP, to a supply. The same path again replaces the
 * one before it, so a retry never makes a second copy. With `declared`, only
 * the size is sent: enough for a file over the site's limit.
 */
export async function addAttachment(
  pool: Pool,
  actor: string,
  site: string,
  id: string,
  { path, zip, declared }: { path: string; zip: boolean; declared?: number },
  request: Pick<Request, "body" | "signal">,
  budget = { supplyBytes: limits.expandedBytes, scratchBytes: heldBytes },
): Promise<ImportFileSent> {
  const maxFileBytes = await limitAt(pool, actor, site);
  if (
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) ||
    path.length > 4096 ||
    (zip ? !path : !basename(path)) ||
    (declared !== undefined && (zip || !Number.isSafeInteger(declared)))
  )
    throw new AttachmentFailure("bad_request");
  if (declared !== undefined && declared <= maxFileBytes)
    return { max_file_bytes: maxFileBytes, send: true };
  const store = storeOf(pool);
  const stage = store.stages.has(id)
    ? owned(store, actor, site, id)
    : openStage(store, actor, site, id);
  stage.uploads++;
  try {
    return await inTurn(stage, async () => {
      const start = stage.end;
      const key = memberKey(path, zip);
      const before = stage.members.get(key);
      const otherBytes = start - (before?.sha256 != null ? before.size : 0);
      let max: number;
      try {
        const sent =
          declared === undefined
            ? await receive(
                store,
                stage,
                before,
                request,
                Math.min(
                  zip ? budget.supplyBytes : maxFileBytes,
                  budget.supplyBytes - otherBytes,
                ),
                budget.scratchBytes,
              )
            : { start, size: declared, sha256: null };
        max = await limitAt(pool, actor, site);
        live(stage);
        if (request.signal.aborted) throw new AttachmentFailure("gone");
        if (!sent) return { max_file_bytes: max, send: false };

        const member: Member = { path, zip, ...sent };
        await inspectMember(stage, member, max);
        let entries = 0,
          names = 0,
          bytes = 0;
        const kept = new Map(stage.members).set(key, member);
        for (const { inspected } of kept.values())
          for (const file of inspected?.files ?? []) {
            entries++;
            names += Buffer.byteLength(file.path);
            if ("digest" in file) bytes += file.size;
          }
        if (
          entries > limits.entries ||
          names > limits.metadataBytes ||
          bytes > limits.expandedBytes
        )
          throw new AttachmentFailure("too_large");
        live(stage);
        if (request.signal.aborted) throw new AttachmentFailure("gone");
        stage.members.set(key, member);
      } catch (error) {
        try {
          await rewind(store, stage, start);
        } catch (truncateError) {
          discard(store, id, stage);
          throw truncateError;
        }
        live(stage);
        throw error;
      }

      // Validation and cancellation checks precede this commit. Finish packing
      // even if the request disconnects now, just as after a successful PUT.
      if (before?.sha256 != null && before.size)
        await compact(store, id, stage);
      live(stage);
      return { max_file_bytes: max, send: false };
    });
  } finally {
    stage.uploads--;
    if (!stage.uploads && !stage.members.size) discard(store, id, stage);
  }
}

/** Takes the named files back out of a supply, or lets all of it go. */
export async function dropAttachments(
  pool: Pool,
  actor: string,
  site: string,
  id: string,
  files?: readonly { path: string; zip: boolean }[],
) {
  await limitAt(pool, actor, site);
  const store = storeOf(pool);
  const stage = owned(store, actor, site, id);
  if (files)
    await inTurn(stage, async () => {
      let freed = false;
      for (const { path, zip } of files) {
        const key = memberKey(path, zip);
        const member = stage.members.get(key);
        if (member?.sha256 != null && member.size) freed = true;
        stage.members.delete(key);
      }
      if (freed) await compact(store, id, stage);
    });
  if (!files || (!stage.uploads && !stage.members.size))
    discard(store, id, stage);
}

/** Once an import holds its files, the staged ones go. */
export function releaseAttachments(pool: Pool, actor: string, id: string) {
  const store = storeOf(pool);
  const stage = store.stages.get(id);
  if (stage?.actor === actor) discard(store, id, stage);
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
/** Rows can name more files than a supply holds. This stops a cell of separators, not a real export. */
const references = 50000;

export type MatchedFiles = Awaited<ReturnType<typeof settle>>;

/** The same current version as the document list. The owner locks taken by
 * lockImported exclude new documents (their insert takes FOR SHARE). Both
 * archive and verification lock the document. Read again after waiting so
 * a version that just finished participates in the comparison. */
async function currentFiles(
  db: Pool | PoolClient,
  site: string,
  rows: readonly NamedFiles[],
  lock: boolean,
) {
  const ids = rows.flatMap((r) => (r.owner ? [r.owner] : []));
  if (!ids.length) return [];
  const active = `d.site_id=$1 AND d.archived_at IS NULL AND d.deleted_at IS NULL
    AND (d.asset_id=ANY($2::uuid[]) OR d.location_id=ANY($2::uuid[]))`;
  if (lock)
    await db.query(
      `SELECT d.id FROM document d WHERE ${active} ORDER BY d.id FOR SHARE`,
      [site, ids],
    );
  const found = await db.query<CurrentFile>(
    `SELECT coalesce(d.asset_id,d.location_id) AS owner,v.digest,v.byte_size,v.part_size
     FROM document d JOIN LATERAL (
       SELECT digest,byte_size,part_size FROM document_version
       WHERE document_id=d.id AND verified_at IS NOT NULL ORDER BY number DESC LIMIT 1
     ) v ON true WHERE ${active}`,
    [site, ids],
  );
  return found.rows;
}

async function settle(
  current: readonly CurrentFile[],
  rows: readonly NamedFiles[],
  members: readonly Member[],
  maxFileBytes: number,
  entries: (paths: ReadonlySet<string>) => AsyncGenerator<Entry>,
) {
  let count = 0;
  for (const { names } of rows) count += names.length;
  if (count > references) throw new AttachmentFailure("too_large");
  const files = members.flatMap((m) => m.inspected?.files ?? []);
  let plan = matchAttachments(rows, files, maxFileBytes, current);
  const same = await sameContent(plan.matched, rows, current, entries);
  if (same.length)
    plan = matchAttachments(rows, files, maxFileBytes, [...current, ...same]);
  // One file on many records is written once for each.
  let bytes = 0;
  for (const { file } of plan.matched) bytes += file.size;
  if (bytes > limits.expandedBytes) throw new AttachmentFailure("too_large");
  return {
    matched: plan.matched,
    report: attachmentReport(plan),
    digest: createHash("sha256")
      .update(
        JSON.stringify([
          members.map(({ path, zip, sha256 }) => [path, zip, sha256]),
          plan,
        ]),
      )
      .digest("hex"),
    entries,
  };
}

/**
 * Matches a supply to the names the planned rows give, and holds its bytes
 * still while `work` uses them. `lock` holds the person's access and the
 * site's limit as well, so what `work` writes is what they allow.
 */
export async function withAttachments<T>(
  pool: Pool,
  { db, lock }: { db: Pool | PoolClient; lock: boolean },
  { actor, site }: { actor: string; site: string },
  rows: readonly NamedFiles[],
  supply: ImportSupply | undefined,
  work: (files: MatchedFiles) => Promise<T>,
): Promise<T> {
  const maxFileBytes = await limitAt(db, actor, site, lock);
  if (!supply)
    return work(
      await settle([], rows, [], maxFileBytes, async function* () {}),
    );
  const stage = owned(storeOf(pool), actor, site, supply.id);
  if (stage.uploads || stage.members.size !== supply.files)
    throw new AttachmentFailure("gone");
  return inTurn(stage, async () => {
    // Uploads finish in any order, so theirs would change the digest.
    const members = [...stage.members.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, member]) => member);
    if (members.length !== supply.files) throw new AttachmentFailure("gone");
    for (const member of members)
      await inspectMember(stage, member, maxFileBytes);
    const result = await work(
      await settle(
        await currentFiles(db, site, rows, lock),
        rows,
        members,
        maxFileBytes,
        async function* (paths) {
          for (const member of members)
            if (member.zip || paths.has(member.path))
              yield* attachmentEntries(sourceOf(stage, member), {
                ...limits,
                maxFileBytes,
              });
        },
      ),
    );
    live(stage);
    return result;
  });
}
