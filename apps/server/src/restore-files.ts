import { createHash } from "node:crypto";
import type { PackageFile } from "./full-export-build.ts";
import { count, damage, requireValid, uuid } from "./restore-manifest.ts";

interface Piece {
  bytes: number;
  sha256: string;
}

interface Owner {
  path: string;
  size: number;
  partSize: number;
  count: number;
  digest: string;
  whole: boolean;
  purged: boolean;
  parts: Map<number, Piece>;
}

/** Join file metadata in record order, regardless of ZIP entry order. */
export function storedFiles(files: PackageFile[]) {
  const remaining = new Map(
    files.filter((f) => f.record).map((f) => [f.path, f]),
  );
  const owners = new Map<string, Owner>();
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
          count(r.part_count) &&
          r.part_count === Math.ceil(size / r.part_size),
      );
      requireValid(
        typeof r.digest === "string" && /^[a-f0-9]{64}$/.test(r.digest),
      );
      let path: string;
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
        requireValid(typeof r.file_name === "string");
        const ext =
          /\.([A-Za-z0-9]{1,8})$/.exec(r.file_name)?.[1]?.toLowerCase() ??
          "bin";
        path = `files/documents/${r.id}.${ext}`;
      }
      requireValid(r.verified_at === null || typeof r.verified_at === "string");
      owners.set(key, {
        path,
        size,
        partSize: r.part_size,
        count: r.part_count,
        digest: r.digest,
        whole: r.verified_at !== null,
        purged: table === "media" && r.purged_at !== null,
        parts: new Map(),
      });
    }
    if (table === "media_part" || table === "document_part") {
      const owner = owners.get(
        table === "media_part"
          ? `media/${r.media_id}`
          : `document_version/${r.version_id}`,
      );
      const index = r.part_index;
      requireValid(
        owner && count(index) && index < owner.count && !owner.parts.has(index),
      );
      requireValid(
        count(r.byte_size) &&
          r.byte_size ===
            Math.min(owner.partSize, owner.size - index * owner.partSize) &&
          typeof r.sha256 === "string" &&
          /^[a-f0-9]{64}$/.test(r.sha256),
      );
      const piece = { bytes: r.byte_size, sha256: r.sha256 };
      owner.parts.set(index, piece);
      if (!owner.whole && !owner.purged)
        claim(`${owner.path}.part-${index}`, [piece]);
    }
  }

  function finish() {
    for (const owner of owners.values()) {
      if (owner.purged || !owner.whole) continue;
      const { path } = owner;
      requireValid(owner.parts.size === owner.count, damage(path, "missing"));
      const parts = Array.from(
        { length: owner.count },
        (_, i) => owner.parts.get(i) as Piece,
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
