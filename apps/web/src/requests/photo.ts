import { t } from "@hum/i18n/web";
import {
  type DraftPhoto,
  PHOTO_PART_BYTES,
  photoDigest,
} from "../requests-model.ts";

/** The longest edge Hum sends: plenty for a planner, quick on a phone signal. */
const MAX_EDGE = 2048;
const QUALITY = 0.85;

async function reencode(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext("2d")
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", QUALITY),
    );
  } catch {
    return null;
  }
}

/**
 * A picked file as a photo Hum takes: JPEG, scaled down, with its digest.
 * A JPEG the browser can't redraw is sent as it is; anything else unreadable
 * is null.
 */
export async function preparePhoto(
  file: File,
  id: string,
): Promise<DraftPhoto | null> {
  const jpeg =
    (await reencode(file)) ?? (file.type === "image/jpeg" ? file : null);
  if (!jpeg || jpeg.size === 0) return null;
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  return {
    id,
    name: file.name || t("web.requests.photo.preparePhoto.name"),
    file: new Blob([bytes], { type: "image/jpeg" }),
    byte_size: bytes.length,
    part_size: PHOTO_PART_BYTES,
    digest: await photoDigest(bytes, PHOTO_PART_BYTES),
  };
}
