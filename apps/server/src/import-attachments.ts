import { createHash } from "node:crypto";
import { MEDIA_MIME_TYPES, MEDIA_PART_BYTES, partCountOf } from "@hum/session";
import { commentPhotos } from "./comments.ts";
import { readDocumentFile } from "./documents.ts";
import {
  attachmentEntries,
  basename,
  type Entry,
  type Limits,
  type Source,
} from "./import-attachment-reader.ts";

type Reference = { row: string; name: string };
type Describe = (name: string, prefix: Buffer) => Description | null;
type Description = { kind: "photo" | "document"; id: string; mime: string };
type FileInfo = { path: string; size: number };
type Candidate = FileInfo & {
  description: Pick<Description, "kind" | "mime">;
  digest: string;
};
type Rejection = FileInfo & {
  reason: "invalid" | "empty" | "file_too_large" | "unsupported" | "unreadable";
};
type File = Candidate | Rejection;

// Hum's digest hashes the binary hashes of upload parts, independent of read boundaries.
async function digestOf(entry: Entry, budget: { remaining: number }) {
  const prefix = Buffer.alloc(16);
  const digest = createHash("sha256");
  let part = createHash("sha256"),
    used = 0,
    size = 0;
  await entry.read((bytes) => {
    if (size < prefix.length)
      prefix.set(bytes.subarray(0, prefix.length - size), size);
    size += bytes.length;
    budget.remaining -= bytes.length;
    if (size > entry.size || budget.remaining < 0)
      throw new Error("attachment size");
    for (let at = 0; at < bytes.length; ) {
      const n = Math.min(MEDIA_PART_BYTES - used, bytes.length - at);
      part.update(bytes.subarray(at, at + n));
      used += n;
      at += n;
      if (used === MEDIA_PART_BYTES) {
        digest.update(part.digest());
        part = createHash("sha256");
        used = 0;
      }
    }
  });
  if (size !== entry.size) throw new Error("attachment size");
  if (used) digest.update(part.digest());
  return { digest: digest.digest("hex"), prefix };
}

async function inspect(
  entry: Entry,
  name: string | null,
  limits: Limits,
  budget: { remaining: number },
  describe: Describe,
): Promise<File> {
  const { path, size } = entry;
  if (!name || entry.invalid || !Number.isSafeInteger(size) || size < 0)
    return { path, size, reason: "invalid" };
  if (!size) return { path, size, reason: "empty" };
  if (size > limits.maxFileBytes)
    return { path, size, reason: "file_too_large" };

  if (size > budget.remaining) throw new RangeError("attachment budget");
  let checked: Awaited<ReturnType<typeof digestOf>>;
  try {
    checked = await digestOf(entry, budget);
  } catch {
    if (budget.remaining < 0) throw new RangeError("attachment budget");
    return { path, size, reason: "unreadable" };
  }
  const { digest, prefix } = checked;
  const description = describe(name, prefix);
  if (!description) return { path, size, reason: "unsupported" };
  const { kind, id, mime } = description;
  const fields = {
    mime_type: mime,
    byte_size: size,
    part_size: MEDIA_PART_BYTES,
    part_count: partCountOf(size, MEDIA_PART_BYTES),
    digest,
  };
  const valid =
    kind === "photo"
      ? mime === MEDIA_MIME_TYPES.photo && commentPhotos([{ id, ...fields }])
      : readDocumentFile({ version_id: id, file_name: name, ...fields });
  return valid
    ? { path, size, digest, description: { kind, mime } }
    : { path, size, reason: "unsupported" };
}

function match(
  rows: readonly { row: string; names: readonly string[] }[],
  files: File[],
  maxFileBytes: number,
) {
  const matched: { row: string; name: string; file: Candidate }[] = [],
    missing: Reference[] = [],
    links: Reference[] = [],
    invalid: Reference[] = [],
    extra: Candidate[] = [],
    rejected: (Rejection & { references: Reference[] })[] = [],
    ambiguous: { name: string; files: File[]; references: Reference[] }[] = [];
  const groups = new Map<string, { files: File[]; references: Reference[] }>();
  function group(name: string) {
    let g = groups.get(name);
    if (!g) {
      g = { files: [], references: [] };
      groups.set(name, g);
    }
    return g;
  }
  for (const { row, names } of rows)
    for (const name of names) {
      const ref = { row, name };
      const key = basename(name);
      if (/^https?:/i.test(name.trim())) links.push(ref);
      else if (!key) invalid.push(ref);
      else group(key).references.push(ref);
    }
  for (const file of files) {
    const key = basename(file.path);
    if (key) group(key).files.push(file);
    else if ("reason" in file) rejected.push({ ...file, references: [] });
  }
  for (const [name, g] of groups) {
    const file = g.files[0];
    if (!file) {
      for (const ref of g.references) missing.push(ref);
    } else if (g.files.length > 1) ambiguous.push({ name, ...g });
    else if ("reason" in file)
      rejected.push({ ...file, references: g.references });
    else if (!g.references.length) extra.push(file);
    else for (const ref of g.references) matched.push({ ...ref, file });
  }
  return {
    maxFileBytes,
    matched,
    missing,
    links,
    invalid,
    extra,
    rejected,
    ambiguous,
  };
}

/** The caller supplies mapped names and provisional upload metadata. Recheck
 * type, site limit and digest against the staged bytes at final upload. */
export async function planAttachments(
  rows: readonly { row: string; names: readonly string[] }[],
  source: Source,
  limits: Limits,
  describe: Describe,
) {
  for (const n of [
    limits.entries,
    limits.metadataBytes,
    limits.expandedBytes,
    limits.maxFileBytes,
  ])
    if (!Number.isSafeInteger(n) || n <= 0)
      throw new RangeError("attachment budget");
  const budget = { remaining: limits.expandedBytes };
  const files: File[] = [];
  for await (const entry of attachmentEntries(source, limits))
    files.push(
      await inspect(entry, basename(entry.path), limits, budget, describe),
    );
  return match(rows, files, limits.maxFileBytes);
}
