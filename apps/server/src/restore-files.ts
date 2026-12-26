import { createHash } from "node:crypto";
import type { PackageFile } from "./full-export-build.ts";
import { count, damage, requireValid, uuid } from "./restore-manifest.ts";

interface Piece {
  bytes: number;
  sha256: string;
}

interface Owner {
  document?: {
    source: string | null;
    site: string | null;
    organisation: string;
    name: string;
    mime: string;
  };
  path: string;
  size: number;
  partSize: number;
  count: number;
  digest: string;
  whole: boolean;
  purged: boolean;
}

/** Join file metadata in record order, regardless of ZIP entry order. */
export function storedFiles(files: PackageFile[]) {
  const remaining = new Map(
    files.filter((f) => f.record).map((f) => [f.path, f]),
  );
  const owners = new Map<string, Owner>();
  const byOwner = new Map<string, Map<number, Piece>>();
  const pieces = new Map<string, Piece[]>();

  function claim(path: string, parts: Piece[]) {
    const file = remaining.get(path);
    requireValid(file, damage(path, "missing"));
    if (parts.length)
      requireValid(
        file.bytes === parts.reduce((n, p) => n + p.bytes, 0),
        damage(path, "changed"),
      );
    remaining.delete(path);
    pieces.set(path, parts);
  }

  function row(table: string, r: Record<string, unknown>) {
    if (table === "equipment_flag_photo") {
      requireValid(uuid(r.id));
      claim(`files/flag-photos/${r.id}.jpg`, []);
    }
    if (table === "media" || table === "document_version") {
      const key = `${table}/${r.id}`;
      requireValid(uuid(r.id) && !owners.has(key));
      const size = Number(r.byte_size);
      requireValid(
        typeof r.byte_size === "string" &&
          String(size) === r.byte_size &&
          count(size) &&
          size > 0 &&
          count(r.part_size) &&
          r.part_size > 0 &&
          count(r.part_count),
      );
      requireValid(
        typeof r.digest === "string" && /^[a-f0-9]{64}$/.test(r.digest),
      );
      let path: string;
      let document: Owner["document"];
      if (table === "media") {
        requireValid(
          (r.kind === "photo" && r.mime_type === "image/jpeg") ||
            (r.kind === "recording" && r.mime_type === "audio/mp4"),
        );
        path =
          r.kind === "photo"
            ? `files/photos/${r.id}.jpg`
            : `files/recordings/${r.id}.m4a`;
        requireValid(
          r.purged_at === null ||
            (typeof r.purged_at === "string" &&
              (r.purge_reason === "deleted" || r.purge_reason === "retention")),
        );
      } else {
        // Versions before 0064 have no copied_from_id.
        const source = r.copied_from_id ?? null;
        requireValid(
          (source === null || uuid(source)) &&
            uuid(r.organisation_id) &&
            (r.site_id === null || uuid(r.site_id)) &&
            typeof r.file_name === "string" &&
            r.file_name.length <= 510 &&
            typeof r.mime_type === "string" &&
            r.mime_type.length <= 255,
        );
        document = {
          source,
          site: r.site_id,
          organisation: r.organisation_id,
          name: r.file_name,
          mime: r.mime_type,
        };
        const ext =
          /\.([A-Za-z0-9]{1,8})$/.exec(r.file_name)?.[1]?.toLowerCase() ??
          "bin";
        path = `files/documents/${r.id}.${ext}`;
      }
      requireValid(r.verified_at === null || typeof r.verified_at === "string");
      owners.set(key, {
        document,
        path,
        size,
        partSize: r.part_size,
        count: r.part_count,
        digest: r.digest,
        whole: r.verified_at !== null,
        purged: table === "media" && r.purged_at !== null,
      });
    }
    if (table === "media_part" || table === "document_part") {
      const media = table === "media_part";
      const id = media ? r.media_id : r.version_id;
      requireValid(uuid(id));
      const key = media ? `media/${id}` : `document_version/${id}`;
      const parts = byOwner.get(key) ?? new Map<number, Piece>();
      const index = r.part_index;
      requireValid(
        count(index) &&
          !parts.has(index) &&
          count(r.byte_size) &&
          typeof r.sha256 === "string" &&
          /^[a-f0-9]{64}$/.test(r.sha256),
      );
      parts.set(index, { bytes: r.byte_size, sha256: r.sha256 });
      byOwner.set(key, parts);
    }
  }

  function finish() {
    // A carried instruction references one original, never another copy.
    // Check all references before claiming even a partial upload.
    for (const key of byOwner.keys()) requireValid(owners.has(key));
    for (const [key, owner] of owners) {
      requireValid(owner.count === Math.ceil(owner.size / owner.partSize));
      const copy = owner.document;
      if (!copy?.source) continue;
      const original = owners.get(`document_version/${copy.source}`);
      requireValid(
        owner.whole &&
          !byOwner.has(key) &&
          original?.whole &&
          original.document?.source === null &&
          copy.site === original.document.site &&
          copy.organisation === original.document.organisation &&
          copy.name === original.document.name &&
          copy.mime === original.document.mime &&
          owner.size === original.size &&
          owner.partSize === original.partSize &&
          owner.count === original.count &&
          owner.digest === original.digest,
      );
    }
    for (const [key, owner] of owners) {
      if (owner.document?.source) continue;
      const indexed = byOwner.get(key) ?? new Map<number, Piece>();
      for (const [index, piece] of indexed)
        requireValid(
          index < owner.count &&
            piece.bytes ===
              Math.min(owner.partSize, owner.size - index * owner.partSize),
        );
      if (owner.purged) continue;
      if (!owner.whole) {
        for (const [index, piece] of indexed)
          claim(`${owner.path}.part-${index}`, [piece]);
        continue;
      }
      const { path } = owner;
      requireValid(indexed.size === owner.count, damage(path, "missing"));
      const parts = Array.from(
        { length: owner.count },
        (_, i) => indexed.get(i) as Piece,
      );
      const digest = createHash("sha256");
      for (const part of parts) digest.update(part.sha256, "hex");
      requireValid(
        digest.digest("hex") === owner.digest,
        damage(path, "changed"),
      );
      claim(path, parts);
    }
    requireValid(remaining.size === 0);
  }

  function check(path: string) {
    const parts = pieces.get(path);
    let index = 0,
      used = 0;
    let hash = createHash("sha256");
    return (chunk: Uint8Array) => {
      if (!parts?.length) return;
      for (let at = 0; at < chunk.length; ) {
        const part = parts[index];
        requireValid(part);
        const n = Math.min(part.bytes - used, chunk.length - at);
        hash.update(chunk.subarray(at, at + n));
        at += n;
        used += n;
        if (used === part.bytes) {
          requireValid(
            hash.digest("hex") === part.sha256,
            damage(path, "changed"),
          );
          index++;
          used = 0;
          hash = createHash("sha256");
        }
      }
    };
  }
  return { row, finish, check };
}
