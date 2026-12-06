import { MAX_NAMEPLATE_PHOTO_CHARS } from "@hum/session";
import type { PlatePhoto } from "./nameplate-model.ts";

/** The JPEG bytes whose base64 fits what Hum sends to read. */
export const MAX_PLATE_BYTES = Math.floor((MAX_NAMEPLATE_PHOTO_CHARS / 4) * 3);
/** Plenty to read a plate's small print, and small enough to send. */
export const PLATE_SIDE = 2048;

/** The size to draw a photo at: its own, or scaled so its longer side is `side`. */
export function plateSize(
  width: number,
  height: number,
  side = PLATE_SIDE,
): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Decodes with the browser's own decoders; HEIC opens only where the browser can (Safari). */
async function decode(file: Blob): Promise<
  CanvasImageSource & {
    width: number;
    height: number;
  }
> {
  try {
    return await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return Object.assign(img, {
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function jpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no JPEG"))),
      "image/jpeg",
      quality,
    ),
  );
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * A JPG, PNG or HEIC as a JPEG of about 1 MB or less, drawn on a canvas.
 * Null when the browser can't open the file.
 */
export async function platePhotoOf(file: Blob): Promise<PlatePhoto | null> {
  let image: Awaited<ReturnType<typeof decode>>;
  try {
    image = await decode(file);
  } catch {
    return null;
  }
  if (!image.width || !image.height) return null;
  try {
    let side = PLATE_SIDE;
    while (side >= 64) {
      const size = plateSize(image.width, image.height, side);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(image, 0, 0, size.width, size.height);
      for (const quality of [0.85, 0.75, 0.65]) {
        const blob = await jpeg(canvas, quality);
        if (blob.size <= MAX_PLATE_BYTES)
          return {
            url: URL.createObjectURL(blob),
            base64: await base64Of(blob),
            ...size,
          };
      }
      side = Math.round(side * 0.75);
    }
    return null;
  } finally {
    if ("close" in image && typeof image.close === "function") image.close();
  }
}
