import { createHash } from "node:crypto";
import {
  type ImportAttachments,
  type ImportFileRefusal,
  isFileLink,
  MEDIA_MIME_TYPES,
  MEDIA_PART_BYTES,
  partCountOf,
} from "@hum/session";
import { readDocumentFile } from "./documents.ts";
import {
  attachmentEntries,
  basename,
  type Entry,
  type Limits,
  type Source,
} from "./import-attachment-reader.ts";

/** The files one record names, by its place in the plan. */
export interface NamedFiles {
  row: number;
  names: readonly string[];
  held?: boolean;
  /** An existing owner only for a real refresh. */
  owner?: string | null;
}
type Reference = { row: number; name: string };
type Describe = (name: string, prefix: Buffer) => Description | null;
type Description = { kind: "photo" | "document"; id: string; mime: string };
type FileInfo = { path: string; size: number };
type Candidate = FileInfo & {
  description: Pick<Description, "kind" | "mime">;
  digest: string;
};
type Rejection = FileInfo & { reason: ImportFileRefusal };
export type SuppliedFile = Candidate | Rejection;

/** Hum's digest: a hash of the parts' hashes, so it depends on the part size, not on read boundaries. */
function partsDigest(partSize: number) {
  const digest = createHash("sha256");
  let part = createHash("sha256"),
    used = 0;
  return {
    update(bytes: Uint8Array) {
      for (let at = 0; at < bytes.length; ) {
        const n = Math.min(partSize - used, bytes.length - at);
        part.update(bytes.subarray(at, at + n));
        used += n;
        at += n;
        if (used === partSize) {
          digest.update(part.digest());
          part = createHash("sha256");
          used = 0;
        }
      }
    },
    end() {
      if (used) digest.update(part.digest());
      return digest.digest("hex");
    },
  };
}

async function digestOf(entry: Entry, budget: { remaining: number }) {
  const prefix = Buffer.alloc(16);
  const digest = partsDigest(MEDIA_PART_BYTES);
  let size = 0;
  await entry.read((bytes) => {
    if (size < prefix.length)
      prefix.set(bytes.subarray(0, prefix.length - size), size);
    size += bytes.length;
    budget.remaining -= bytes.length;
    if (size > entry.size || budget.remaining < 0)
      throw new Error("attachment size");
    digest.update(bytes);
  });
  if (size !== entry.size) throw new Error("attachment size");
  return { digest: digest.end(), prefix };
}

async function inspect(
  entry: Entry,
  name: string | null,
  limits: Limits,
  budget: { remaining: number },
  describe: Describe,
): Promise<SuppliedFile> {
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
  // Even a JPEG is bound as a technical document.
  const valid =
    (kind !== "photo" || mime === MEDIA_MIME_TYPES.photo) &&
    readDocumentFile({ version_id: id, file_name: name, ...fields });
  return valid
    ? { path, size, digest, description: { kind, mime } }
    : { path, size, reason: "unsupported" };
}

export interface CurrentFile {
  owner: string;
  digest: string;
  byte_size: string;
  part_size: number;
}

/** A supplied file's digests in other part sizes, kept from its preview to its import. */
const otherLayouts = new WeakMap<Candidate, Map<number, string>>();

/**
 * The current files with the same bytes as a file about to join their record,
 * though uploaded in another part size, each with that file's digest. Hashes
 * the supplied file again in the part size the current one declares, so no
 * stored bytes are read. Reads only files whose size also matches, each once.
 */
export async function sameContent(
  matched: readonly { row: number; file: Candidate }[],
  rows: readonly NamedFiles[],
  current: readonly CurrentFile[],
  entries: (paths: ReadonlySet<string>) => AsyncIterable<Entry>,
): Promise<CurrentFile[]> {
  const owners = new Map(rows.map(({ row, owner }) => [row, owner]));
  const held = new Map<string, CurrentFile[]>();
  for (const c of current) {
    const key = `${c.owner}:${c.byte_size}`;
    const same = held.get(key);
    if (same) same.push(c);
    else held.set(key, [c]);
  }
  const pairs = matched.flatMap(({ row, file }) =>
    (held.get(`${owners.get(row)}:${file.size}`) ?? [])
      // One part in both sizes, or the same size: the digests already compare.
      .filter(
        ({ part_size }) =>
          part_size !== MEDIA_PART_BYTES &&
          file.size > Math.min(part_size, MEDIA_PART_BYTES),
      )
      .map((c) => ({ file, held: c })),
  );
  const unread = new Map<string, { file: Candidate; sizes: Set<number> }>();
  for (const { file, held } of pairs) {
    if (otherLayouts.get(file)?.has(held.part_size)) continue;
    const { sizes } = unread.get(file.path) ?? { sizes: new Set<number>() };
    unread.set(file.path, { file, sizes: sizes.add(held.part_size) });
  }
  if (unread.size)
    for await (const entry of entries(new Set(unread.keys()))) {
      const wanted = unread.get(entry.path);
      if (!wanted) continue;
      const { file, sizes } = wanted;
      const digests = [...sizes].map((n) => [n, partsDigest(n)] as const);
      await entry.read((bytes) => {
        for (const [, digest] of digests) digest.update(bytes);
      });
      const known = otherLayouts.get(file) ?? new Map<number, string>();
      for (const [n, digest] of digests) known.set(n, digest.end());
      otherLayouts.set(file, known);
    }
  return pairs
    .filter(
      ({ file, held }) =>
        otherLayouts.get(file)?.get(held.part_size) === held.digest,
    )
    .map(({ file, held }) => ({ ...held, digest: file.digest }));
}

/** Match by name, then count each file's content once per destination. */
export function matchAttachments(
  rows: readonly NamedFiles[],
  files: readonly SuppliedFile[],
  maxFileBytes: number,
  current: readonly CurrentFile[] = [],
) {
  const owners = new Map(rows.map(({ row, owner }) => [row, owner]));
  const content = new Set(
    current.map(
      ({ owner, digest, byte_size }) => `${owner}:${digest}:${byte_size}`,
    ),
  );
  const matched: (Reference & { file: Candidate })[] = [],
    missing: Reference[] = [],
    leftOut: Reference[] = [],
    links: Reference[] = [],
    invalid: Reference[] = [],
    extra: Candidate[] = [],
    rejected: (Rejection & { references: Reference[] })[] = [],
    ambiguous: {
      name: string;
      files: SuppliedFile[];
      references: Reference[];
    }[] = [];
  const groups = new Map<
    string,
    { files: SuppliedFile[]; references: (Reference & { held: boolean })[] }
  >();
  function group(name: string) {
    let g = groups.get(name);
    if (!g) {
      g = { files: [], references: [] };
      groups.set(name, g);
    }
    return g;
  }
  for (const { row, names, held = false } of rows) {
    const seen = new Set<string>();
    for (const name of names) {
      const ref = { row, name };
      const key = basename(name);
      if (isFileLink(name)) links.push(ref);
      else if (!key) invalid.push(ref);
      else if (!seen.has(key)) {
        seen.add(key);
        group(key).references.push({ ...ref, held });
      }
    }
  }
  for (const file of files) {
    const key = basename(file.path);
    if (key) group(key).files.push(file);
    else if ("reason" in file) rejected.push({ ...file, references: [] });
  }
  for (const [name, g] of groups) {
    const file = g.files[0];
    const references = g.references.map(({ held, ...ref }) => ref);
    if (!file) missing.push(...references);
    else if (g.files.length > 1)
      ambiguous.push({ name, files: g.files, references });
    else if ("reason" in file) rejected.push({ ...file, references });
    else if (!references.length) extra.push(file);
    else
      for (const { held, ...ref } of g.references) {
        // A new record has no UUID yet. Its outcome identifies it in this plan.
        const key = `${owners.get(ref.row) ?? ref.row}:${file.digest}:${file.size}`;
        if (held || content.has(key)) leftOut.push(ref);
        else {
          content.add(key);
          matched.push({ ...ref, file });
        }
      }
  }
  return {
    maxFileBytes,
    matched,
    missing,
    leftOut,
    links,
    invalid,
    extra,
    rejected,
    ambiguous,
  };
}

/** What the preview shows and the batch keeps: names and counts, no digests. */
export function attachmentReport(
  plan: ReturnType<typeof matchAttachments>,
): ImportAttachments {
  const ref = ({ row, name }: Reference) => ({ outcome: row, name });
  const outcomes = (refs: Reference[]) => [...new Set(refs.map((r) => r.row))];
  return {
    max_file_bytes: plan.maxFileBytes,
    matched: plan.matched.map(ref),
    missing: [
      ...plan.missing.map(ref),
      ...plan.invalid.map((r) => ({ ...ref(r), invalid: true as const })),
    ],
    not_new: plan.leftOut.map(ref),
    links: plan.links.map(ref),
    extra: plan.extra.map(({ path, size }) => ({ path, size })),
    ambiguous: plan.ambiguous.map(({ name, files, references }) => ({
      name,
      files: files.map((f) => f.path),
      outcomes: outcomes(references),
    })),
    rejected: plan.rejected.map(({ path, size, reason, references }) => ({
      path,
      size,
      reason,
      outcomes: outcomes(references),
    })),
  };
}

/** Reads every file of one source once, within the limits. */
export async function inspectAttachments(
  source: Source,
  limits: Limits,
  describe: Describe,
): Promise<SuppliedFile[]> {
  for (const n of [
    limits.entries,
    limits.metadataBytes,
    limits.expandedBytes,
    limits.maxFileBytes,
  ])
    if (!Number.isSafeInteger(n) || n <= 0)
      throw new RangeError("attachment budget");
  const budget = { remaining: limits.expandedBytes };
  const files: SuppliedFile[] = [];
  for await (const entry of attachmentEntries(source, limits))
    files.push(
      await inspect(entry, basename(entry.path), limits, budget, describe),
    );
  return files;
}
