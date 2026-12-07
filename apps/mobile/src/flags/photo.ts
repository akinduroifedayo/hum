import { t } from "@hum/i18n/mobile";
import { MAX_FLAG_PHOTO_LENGTH } from "@hum/session";

/**
 * The camera size a flag photo is taken at: the largest one whose longer side
 * is at most 1600 px, so the JPEG stays under Hum's 1 MB without a resize
 * step. Sizes the camera names as presets fall back to `Medium`.
 */
export function pictureSizeFor(sizes: readonly string[]): string | undefined {
  const measured = sizes.flatMap((size) => {
    const match = /^(\d+)x(\d+)$/.exec(size);
    if (!match) return [];
    const longer = Math.max(Number(match[1]), Number(match[2]));
    return longer <= 1600 ? [{ size, longer }] : [];
  });
  const best = measured.sort((a, b) => b.longer - a.longer)[0];
  if (best) return best.size;
  return sizes.includes("Medium")
    ? t("mobile.flags.photo.pictureSizeFor")
    : undefined;
}

/** The camera's base64, when it fits a flag. */
export function usablePhoto(base64: string | undefined): string | null {
  if (!base64) return null;
  const data = base64.replace(/^data:image\/jpeg;base64,/, "");
  return data.length <= MAX_FLAG_PHOTO_LENGTH && data.startsWith("/9j/")
    ? data
    : null;
}
