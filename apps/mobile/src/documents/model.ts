import { t } from "@hum/i18n/mobile";
import {
  type AssetDocuments,
  type DocumentError,
  type DocumentFileInput,
  type DocumentGroup,
  type DocumentOwner,
  type DocumentSource,
  type DocumentUpload,
  documentSources,
  documentViewOf,
  fileSizeText,
  MEDIA_PART_BYTES,
  type MediaParts,
  type OwnerDocuments,
  partCountOf,
} from "@hum/session";
import { mediaDigest, sha256, toHex } from "@hum/sync";
import type { Answer } from "../auth/api.ts";

export const documentCopy = {
  documents: t("mobile.documents.model.documentCopy.documents"),
  ok: t("mobile.documents.model.documentCopy.ok"),
  technical: t("mobile.documents.model.documentCopy.technical"),
  add: t("mobile.documents.model.documentCopy.add"),
  empty: t("mobile.documents.model.documentCopy.empty"),
  connection: t("mobile.documents.model.documentCopy.connection"),
  onlineOnly: t("mobile.documents.model.documentCopy.onlineOnly"),
  retry: t("mobile.documents.model.documentCopy.retry"),
  needsUpdate: t("mobile.documents.model.documentCopy.needsUpdate"),
  download: t("mobile.documents.model.documentCopy.download"),
  history: t("mobile.documents.model.documentCopy.history"),
  replace: t("mobile.documents.model.documentCopy.replace"),
  archive: t("mobile.documents.model.documentCopy.archive"),
  upload: t("mobile.documents.model.documentCopy.upload"),
  uploadError: t("mobile.documents.model.documentCopy.uploadError"),
  tooLarge: (bytes: number) =>
    t("mobile.documents.model.documentCopy.tooLarge", {
      fileSizeText: fileSizeText(bytes),
    }),
  limit: (bytes: number) =>
    t("mobile.documents.model.documentCopy.limit", {
      fileSizeText: fileSizeText(bytes),
    }),
};

export const groupTitles: Record<DocumentSource, string> = {
  asset: t("mobile.documents.model.groupTitles.asset"),
  parent: t("mobile.documents.model.groupTitles.parent"),
  asset_type: t("mobile.documents.model.groupTitles.asset_type"),
  location: t("mobile.documents.model.groupTitles.location"),
};

export function documentList(answer: AssetDocuments | OwnerDocuments) {
  if ("groups" in answer) {
    const seen = new Set<string>();
    const groups: DocumentGroup[] = [];
    for (const source of documentSources) {
      const documents = answer.groups
        .filter((group) => group.source === source)
        .flatMap((group) => group.documents)
        .filter((document) => {
          if (document.archived_at !== null || seen.has(document.id))
            return false;
          seen.add(document.id);
          return true;
        });
      if (documents.length) groups.push({ source, documents });
    }
    return { ...answer, groups, count: seen.size };
  }
  return {
    ...answer,
    groups: answer.documents.length
      ? [{ source: answer.owner.kind, documents: answer.documents }]
      : [],
    count: answer.documents.length,
  };
}

export function documentEditActions(
  online: boolean,
  mayAdd: boolean,
  mayEdit: boolean,
) {
  return { add: online && mayAdd, edit: online && mayEdit };
}

export function fileIcon(file: { mime_type: string; file_name: string }) {
  if (documentViewOf(file.mime_type) === "image") return "image";
  return /\.(xlsx?|csv|ods)$/i.test(file.file_name) ? "table" : "file";
}

export type UploadTarget =
  | {
      kind: "new";
      owner: Pick<DocumentOwner, "kind" | "id">;
      title: string;
      title_preset?: "nameplate_photo";
      safety?: boolean;
    }
  | { kind: "version"; documentId: string };

export interface PickedDocument {
  uri: string;
  name: string;
  mime: string;
  size: number;
  versionId: string;
}

type ReadPart = (
  uri: string,
  offset: number,
  length: number,
) => Promise<Uint8Array>;
type UploadAnswer<T> = Answer<T, DocumentError>;

interface UploadPorts {
  start(
    target: UploadTarget,
    file: DocumentFileInput,
  ): Promise<UploadAnswer<DocumentUpload>>;
  parts(id: string): Promise<UploadAnswer<MediaParts>>;
  put(
    id: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<UploadAnswer<MediaParts>>;
}

export function planParts(size: number, partSize: number, held: MediaParts) {
  const count = partCountOf(size, partSize);
  const have = new Set(held.received);
  const missing: number[] = [];
  let sent = 0;
  for (let index = 0; index < count; index++) {
    if (have.has(index)) sent += Math.min(partSize, size - index * partSize);
    else missing.push(index);
  }
  if (!held.verified_at && !missing.length && count) missing.push(count - 1);
  return { sent, missing };
}

export async function prepareDocument(file: PickedDocument, read: ReadPart) {
  const partSize = MEDIA_PART_BYTES;
  const count = partCountOf(file.size, partSize);
  const hashes: Uint8Array[] = [];
  for (let index = 0; index < count; index++) {
    const offset = index * partSize;
    const length = Math.min(partSize, file.size - offset);
    const bytes = await read(file.uri, offset, length);
    if (bytes.length !== length)
      throw new Error("Document changed while reading");
    hashes.push(sha256(bytes));
  }
  return {
    meta: {
      version_id: file.versionId,
      file_name: file.name,
      mime_type: file.mime,
      byte_size: file.size,
      part_size: partSize,
      part_count: count,
      digest: mediaDigest(hashes),
    },
    hashes,
  };
}

export async function uploadDocument(
  file: PickedDocument,
  prepared: Awaited<ReturnType<typeof prepareDocument>>,
  target: UploadTarget,
  ports: UploadPorts,
  read: ReadPart,
  progress: (sent: number) => void,
): Promise<UploadAnswer<DocumentUpload>> {
  const started = await ports.start(target, prepared.meta);
  if (started.kind !== "ok") return started;
  const version = started.value.version_id;
  const held = await ports.parts(version);
  if (held.kind !== "ok") return held;
  if (held.value.verified_at) {
    progress(file.size);
    return started;
  }
  const size = prepared.meta.part_size;
  const plan = planParts(file.size, size, held.value);
  progress(plan.sent);
  let last = held.value;
  for (const index of plan.missing) {
    const offset = index * size;
    const bytes = await read(
      file.uri,
      offset,
      Math.min(size, file.size - offset),
    );
    const hash = prepared.hashes[index];
    if (!hash) throw new Error("Missing document hash");
    const put = await ports.put(version, index, bytes, toHex(hash));
    if (put.kind !== "ok") return put;
    last = put.value;
    progress(planParts(file.size, size, last).sent);
  }
  return last.verified_at ? started : { kind: "unreachable" };
}

type AlertButton = { text?: string; onPress?: () => void };
type AlertOptions = { cancelable?: boolean; onDismiss?: () => void };

/**
 * Shows an alert with `hold(true)` until it closes (OK, or Android's back or
 * outside tap), so a page title that changes under it doesn't pull TalkBack's
 * focus out of the alert (#717). `alert` is React Native's Alert.alert.
 */
export function alertHeld(
  alert: (
    title: string,
    message?: string,
    buttons?: AlertButton[],
    options?: AlertOptions,
  ) => void,
  title: string,
  hold: (held: boolean) => void,
) {
  const done = () => hold(false);
  hold(true);
  alert(title, undefined, [{ text: documentCopy.ok, onPress: done }], {
    cancelable: true,
    onDismiss: done,
  });
}
