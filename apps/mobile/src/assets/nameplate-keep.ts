import { t } from "@hum/i18n/mobile";
import { File, Paths } from "expo-file-system";
import { newDeviceId } from "../auth/device-id.ts";
import type { DocumentsApi } from "../documents/api.ts";
import { prepareDocument, uploadDocument } from "../documents/model.ts";
import { readPart } from "../work-orders/media-files.ts";

const extensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
} as const;

export async function keepNameplatePhoto(
  api: DocumentsApi,
  assetId: string,
  uri: string,
): Promise<boolean> {
  const image = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/.exec(uri);
  if (!image?.[1] || !image[2]) return false;
  const mime = image[1] as keyof typeof extensions;
  const name = `nameplate.${extensions[mime]}`;
  const versionId = newDeviceId();
  const temporary = new File(Paths.cache, `${versionId}-${name}`);
  try {
    await temporary.write(image[2], { encoding: "base64" });
    const file = {
      uri: temporary.uri,
      name,
      mime,
      size: temporary.size,
      versionId,
    };
    const prepared = await prepareDocument(file, readPart);
    const result = await uploadDocument(
      file,
      prepared,
      {
        kind: "new",
        owner: { kind: "asset", id: assetId },
        title: t(
          "mobile.assets.nameplate-keep.keepNameplatePhoto.result.title",
        ),
      },
      api,
      readPart,
      () => {},
    );
    return result.kind === "ok";
  } catch {
    return false;
  } finally {
    if (temporary.exists) temporary.delete();
  }
}
