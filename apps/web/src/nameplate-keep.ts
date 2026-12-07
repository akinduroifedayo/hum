import { t } from "@hum/i18n/web";
import type { DocumentsApi } from "./documents-api.ts";
import { prepareFile, uploadFile } from "./documents-model.ts";

/** Nameplate photo kept as an asset image (Doc rule 3, #172 + #178). */
export const NAMEPLATE_DOCUMENT_TITLE = t(
  "web.nameplate-keep.NAMEPLATE_DOCUMENT_TITLE",
);
export const NAMEPLATE_FILE_NAME = "nameplate.jpg";
export const NAMEPLATE_MIME_TYPE = "image/jpeg";

/** Decodes raw or data-URL base64 into bytes; null when empty or invalid. */
export function decodeBase64Bytes(base64: string): Uint8Array | null {
  const cleaned = base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (cleaned.length === 0) return null;
  try {
    const binary = atob(cleaned);
    if (binary.length === 0) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export type KeepPhotoOutcome = "saved" | "failed";

/**
 * Saves the nameplate photo as a JPEG technical document on the newly created
 * asset. Never throws: a failed upload leaves the asset intact and reports
 * `"failed"` so the caller can tell the person to add it from Documents.
 */
export async function attachNameplatePhoto(
  assetId: string,
  base64: string,
  documentsApi: Pick<DocumentsApi, "uploadTo">,
): Promise<KeepPhotoOutcome> {
  const bytes = decodeBase64Bytes(base64);
  if (!bytes) return "failed";
  try {
    const prepared = await prepareFile(
      {
        name: NAMEPLATE_FILE_NAME,
        type: NAMEPLATE_MIME_TYPE,
        size: bytes.byteLength,
        bytes,
      },
      crypto.randomUUID(),
    );
    const result = await uploadFile(
      prepared,
      documentsApi.uploadTo({
        kind: "new",
        owner: { kind: "asset", id: assetId },
        title: NAMEPLATE_DOCUMENT_TITLE,
      }),
    );
    return result.ok ? "saved" : "failed";
  } catch {
    return "failed";
  }
}
