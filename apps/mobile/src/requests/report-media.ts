import { MEDIA_MIME_TYPES } from "@hum/session";
import type { NewMedia } from "@hum/sync/device";
import { Directory, File, Paths } from "expo-file-system";
import { newDeviceId } from "../auth/device-id.ts";
import { mediaFolderName } from "../sync/person-store.ts";
import { workOrderCopy } from "../work-orders/copy.ts";
import { type FileLimit, fileDigest, planFile } from "../work-orders/media.ts";
import { readPart } from "../work-orders/media-files.ts";

type PreparedPhoto = Pick<NewMedia, "path" | "fields"> & { id: string };

/** Stages each image before submitting. Until the queue commits, the form owns the original files. */
export async function prepareReportPhotos(
  server: string,
  personId: string,
  uris: readonly string[],
  site: FileLimit,
): Promise<
  { photos: PreparedPhoto[]; discard: () => void } | { problem: string }
> {
  const staged: File[] = [];
  const photos: PreparedPhoto[] = [];
  const discard = () => {
    for (const file of staged) if (file.exists) file.delete();
  };
  if (!uris.length) return { photos, discard };
  try {
    const folder = new Directory(
      Paths.document,
      mediaFolderName(server, personId),
    );
    folder.create({ idempotent: true, intermediates: true });
    for (const uri of uris) {
      const source = new File(uri);
      const byteSize = source.size;
      const plan = planFile("photo", byteSize, site);
      if (!plan.ok) {
        discard();
        return { problem: plan.problem };
      }
      const id = newDeviceId();
      const file = new File(folder, `${id}-${source.name}`);
      staged.push(file);
      await source.copy(file);
      const digest = await fileDigest(
        file.uri,
        byteSize,
        plan.part_size,
        readPart,
      );
      photos.push({
        id,
        path: file.uri,
        fields: {
          kind: "photo",
          mime_type: MEDIA_MIME_TYPES.photo,
          byte_size: byteSize,
          part_size: plan.part_size,
          part_count: plan.part_count,
          duration_ms: null,
          digest,
        },
      });
    }
    return { photos, discard };
  } catch {
    discard();
    return { problem: workOrderCopy.notSaved(workOrderCopy.aPhoto) };
  }
}
