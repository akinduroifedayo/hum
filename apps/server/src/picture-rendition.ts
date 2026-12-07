import { pictureEdges } from "@hum/session";
import sharp from "sharp";

/** A picture route's answer for one photo: the original, or a square of an edge. */
export type PictureSize =
  | { kind: "original" }
  | { kind: "square"; edge: number };

/** `?size=`: absent is the original; anything but a listed edge is null. */
export function pictureSizeOf(size: string | undefined): PictureSize | null {
  if (size === undefined) return { kind: "original" };
  const edge = Number(size);
  return /^\d+$/.test(size) && pictureEdges.includes(edge)
    ? { kind: "square", edge }
    : null;
}

export interface Rendition {
  mime_type: "image/jpeg" | "image/png";
  bytes: Uint8Array;
}

const DECODED = new Set(["jpeg", "png", "webp", "gif"]);

/**
 * The photo as a slot shows it (#349): turned upright by its EXIF tag, the
 * largest centred square, scaled down to `edge` and never up. Only the first
 * frame of an animation is kept. A source with transparency stays PNG;
 * everything else is JPEG. Null when the bytes aren't an image Hum takes.
 */
export async function squareRendition(
  bytes: Uint8Array,
  edge: number,
): Promise<Rendition | null> {
  try {
    const image = sharp(bytes);
    const meta = await image.metadata();
    if (!DECODED.has(meta.format)) return null;
    const { width, height } = meta.autoOrient;
    const side = Math.min(width, height, edge);
    const square = image
      .autoOrient()
      .resize(side, side, { fit: "cover", position: "centre" });
    return meta.hasAlpha
      ? {
          mime_type: "image/png",
          bytes: new Uint8Array(await square.png().toBuffer()),
        }
      : {
          mime_type: "image/jpeg",
          bytes: new Uint8Array(await square.jpeg({ quality: 82 }).toBuffer()),
        };
  } catch {
    return null;
  }
}

const KEPT = 256;
const kept = new Map<string, Rendition | null>();

/**
 * `squareRendition`, remembered for the last few hundred photos and edges.
 * A file's digest names its bytes, so a stale answer can't come back.
 */
export async function cachedRendition(
  digest: string,
  bytes: Uint8Array,
  edge: number,
): Promise<Rendition | null> {
  const key = `${digest}:${edge}`;
  if (kept.has(key)) {
    const hit = kept.get(key) ?? null;
    kept.delete(key);
    kept.set(key, hit);
    return hit;
  }
  const made = await squareRendition(bytes, edge);
  kept.set(key, made);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value as string);
  return made;
}
