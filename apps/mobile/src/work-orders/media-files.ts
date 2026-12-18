import type { CommentMention, MediaKind } from "@hum/session";
import type { DeleteFile, DeviceStore, ReadPart } from "@hum/sync/device";
import { Directory, File, FileMode, Paths } from "expo-file-system";
import { newDeviceId } from "../auth/device-id.ts";
import { mediaFolderName } from "../sync/person-store.ts";
import {
  type AttachResult,
  attachTaken,
  type FileLimit,
  fileDigest,
  planFile,
} from "./media.ts";

export async function keepPurchaseCommentPhoto(
  store: DeviceStore,
  server: string,
  person: string,
  siteId: string,
  orderId: string,
  body: string,
  uri: string,
  site: FileLimit,
  allowed: () => boolean,
  mentions?: readonly CommentMention[],
  durationMs?: number,
) {
  const source = new File(uri);
  const plan = planFile(
    durationMs === undefined ? "photo" : "recording",
    source.size,
    site,
  );
  if (!plan.ok) return plan.problem;
  const folder = new Directory(Paths.document, mediaFolderName(server, person));
  folder.create({ idempotent: true, intermediates: true });
  const id = newDeviceId();
  const kept = new File(
    folder,
    `${id}.${durationMs === undefined ? "jpg" : "m4a"}`,
  );
  let saved = false;
  try {
    source.copySync(kept);
    const size = kept.size;
    if (size !== source.size) throw new Error("attachment_size");
    const digest = await fileDigest(kept.uri, size, plan.part_size, readPart);
    if (!allowed()) throw new Error("not_found");
    store.savePurchaseCommentPhoto(
      siteId,
      orderId,
      body,
      {
        id,
        path: kept.uri,
        fields: {
          byte_size: size,
          part_size: plan.part_size,
          part_count: plan.part_count,
          digest,
          ...(durationMs === undefined ? {} : { duration_ms: durationMs }),
        },
      },
      mentions,
    );
    saved = true;
    return "";
  } finally {
    if (!saved && kept.exists) kept.delete();
  }
}

/** Reads one part of a file on this phone, for the digest and the upload. */
export const readPart: ReadPart = async (path, offset, length) => {
  const handle = new File(path).open(FileMode.ReadOnly);
  try {
    handle.offset = offset;
    return await handle.readBytes(length);
  } finally {
    handle.close();
  }
};

/** Deletes a file on this phone once Hum verified it (#282); one already gone is fine. */
export const deleteFile: DeleteFile = async (path) => {
  const file = new File(path);
  if (file.exists) file.delete();
};

/**
 * Keeps a photo or recording in the person's own media folder (Foundation
 * rule 8) until Hum verifies it, then attaches it. A file the site won't take is removed again.
 */
export async function attachFile(
  store: DeviceStore,
  server: string,
  personId: string,
  taken: (
    | { workOrderId: string; commentId?: string }
    | { requestId: string }
  ) & {
    siteId: string;
    kind: MediaKind;
    uri: string;
    durationMs: number | null;
    peaks?: number[] | null;
  },
  site: FileLimit,
  draftToPreserve?: { mayQueue: () => boolean },
): Promise<AttachResult> {
  const folder = new Directory(
    Paths.document,
    mediaFolderName(server, personId),
  );
  folder.create({ idempotent: true, intermediates: true });
  // The camera and recorder name each file uniquely; it keeps that name.
  const source = new File(taken.uri);
  const kept = new File(folder, source.name);
  if (draftToPreserve) source.copySync(kept);
  else source.moveSync(kept);
  let result: AttachResult | undefined;
  try {
    result = await attachTaken(
      store,
      {
        ...taken,
        kind: taken.kind,
        path: kept.uri,
        byteSize: kept.size,
        durationMs: taken.durationMs,
      },
      site,
      readPart,
      draftToPreserve?.mayQueue,
    );
    return result;
  } finally {
    if (!result?.ok) kept.delete();
  }
}
