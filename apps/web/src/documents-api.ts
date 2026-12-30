import { recordText } from "@hum/i18n/session";
import {
  type AssetDocuments,
  type DocumentDetail,
  type DocumentError,
  type DocumentFile,
  type DocumentFileInput,
  type DocumentGroup,
  type DocumentOwner,
  type DocumentOwnerKind,
  type DocumentPowers,
  type DocumentSummary,
  type DocumentUpload,
  documentOwnerKinds,
  documentSources,
  type InstructionFile,
  type InstructionRow,
  type InstructionState,
  importedTextOf,
  isDocumentRefusal,
  isRole,
  type MediaParts,
  nameByOf,
  type OwnerDocuments,
  type VersionRef,
  type WaitingVersion,
  type WorkOrderDocuments,
} from "@hum/session";
import * as api from "./api-call.ts";
import { hashFile, type UploadPorts } from "./documents-model.ts";

export type DocumentsFailure = api.Failure<DocumentError>;
export type DocumentsResult<T> = api.Result<T, DocumentError>;

/** One retrieval supplies both the preview and the digest posted with Approve. */
export async function fetchApprovalFile(
  src: string,
  byteSize: number,
  partSize: number,
  signal: AbortSignal,
  fetchImpl: api.Fetch = api.humFetch,
) {
  const response = await fetchImpl(src, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("The file didn't arrive");
  const blob = await response.blob();
  if (blob.size !== byteSize) throw new Error("The file arrived incomplete");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { digest } = await hashFile(bytes, partSize);
  return { blob, bytes, digest };
}

/** A PM's imported safety text, only when the bytes that arrived are the ones Hum holds. */
export async function fetchImportedText(
  file: Pick<DocumentFile, "byte_size" | "part_size" | "digest">,
  src: string,
  signal: AbortSignal,
  fetchImpl?: api.Fetch,
) {
  const { bytes, digest } = await fetchApprovalFile(
    src,
    file.byte_size,
    file.part_size,
    signal,
    fetchImpl,
  );
  if (digest !== file.digest) throw new Error("The file isn't Hum's copy");
  return { text: importedTextOf(bytes), digest };
}

export interface DocumentsApi {
  forAsset(assetId: string): Promise<DocumentsResult<AssetDocuments>>;
  forOwner(
    kind: "location" | "asset_type" | "part",
    id: string,
  ): Promise<
    DocumentsResult<OwnerDocuments<"location" | "asset_type" | "part">>
  >;
  /** A PM's work instructions, as its next work order issues them. */
  forPm(id: string): Promise<DocumentsResult<OwnerDocuments<"pm">>>;
  forWorkOrder(id: string): Promise<DocumentsResult<WorkOrderDocuments>>;
  detail(id: string): Promise<DocumentsResult<DocumentDetail>>;
  /** Ports for a new document on `owner`, or a new version of `documentId`. */
  uploadTo(
    target:
      | {
          kind: "new";
          owner: { kind: DocumentOwnerKind; id: string };
          title: string;
          title_preset?: "nameplate_photo";
          /** A work instruction's Safety procedure mark. */
          safety?: boolean;
        }
      | { kind: "version"; documentId: string },
  ): UploadPorts<DocumentsFailure>;
  archive(id: string): Promise<DocumentsResult<DocumentDetail>>;
  note(
    id: string,
    input: { version_id: string; note: string },
  ): Promise<DocumentsResult<DocumentDetail>>;
  /** `digest`: the media digest of the file the approver's viewer fetched and drew. */
  approve(
    versionId: string,
    digest: string,
  ): Promise<DocumentsResult<WorkOrderDocuments>>;
  /** Approve on a PM's safety procedure, which answers the document. */
  approveOnPm(
    versionId: string,
    digest: string,
  ): Promise<DocumentsResult<DocumentDetail>>;
  /** Use vN: `seen` is the issued version the Planner saw. */
  useVersion(
    workOrderId: string,
    documentId: string,
    input: { version_id: string; seen: string },
  ): Promise<DocumentsResult<WorkOrderDocuments>>;
  keepOnPhones(id: string, keep: boolean): Promise<DocumentsResult<boolean>>;
}

class BadAnswer extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new BadAnswer();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new BadAnswer();
  return value;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new BadAnswer();
  return value;
}

function list<T>(value: unknown, item: (v: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new BadAnswer();
  return value.map(item);
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw new BadAnswer();
  return value;
}

function nullable<T>(value: unknown, item: (v: unknown) => T): T | null {
  return value === null ? null : item(value);
}

function powersOf(value: unknown): DocumentPowers {
  const v = object(value);
  if (
    typeof v.open !== "boolean" ||
    typeof v.edit !== "boolean" ||
    typeof v.note !== "boolean"
  )
    throw new BadAnswer();
  if (
    typeof v.approve !== "boolean" ||
    typeof v.use_version !== "boolean" ||
    typeof v.keep_on_phones !== "boolean"
  )
    throw new BadAnswer();
  return {
    open: v.open,
    edit: v.edit,
    note: v.note,
    approve: v.approve,
    use_version: v.use_version,
    keep_on_phones: v.keep_on_phones,
  };
}

function ownerOf(value: unknown): DocumentOwner {
  const v = object(value);
  if (!(documentOwnerKinds as readonly unknown[]).includes(v.kind))
    throw new BadAnswer();
  return {
    kind: v.kind as DocumentOwnerKind,
    id: text(v.id),
    name: recordText(v.name_message_key, text(v.name)),
    ...nameByOf(v),
    ...(typeof v.code === "string" ? { code: v.code } : {}),
    ...(typeof v.name_message_key === "string"
      ? { name_message_key: v.name_message_key }
      : {}),
  };
}

function fileOf(value: unknown): DocumentFile {
  const v = object(value);
  return {
    id: text(v.id),
    number: count(v.number),
    file_name: text(v.file_name),
    mime_type: text(v.mime_type),
    byte_size: count(v.byte_size),
    verified_at: text(v.verified_at),
    created_by_name: text(v.created_by_name),
    digest: text(v.digest),
    part_size: count(v.part_size),
    ...(v.imported_text === true && { imported_text: true }),
  };
}

function instructionFileOf(value: unknown): InstructionFile {
  const v = object(value);
  return {
    ...fileOf(v),
    approval: nullable(v.approval, (a) => {
      const approval = object(a);
      const role = text(approval.role);
      if (!isRole(role)) throw new BadAnswer();
      return { at: text(approval.at), by_name: text(approval.by_name), role };
    }),
  };
}

function refOf(value: unknown): VersionRef {
  const v = object(value);
  return { version_id: text(v.version_id), number: count(v.number) };
}

function waitingOf(value: unknown): WaitingVersion {
  const v = object(value);
  return {
    ...refOf(v),
    mime_type: text(v.mime_type),
    ...(v.imported_text === true && { imported_text: true }),
    approve: flag(v.approve),
  };
}

function stateOf(value: unknown): InstructionState {
  const v = object(value);
  if (v.kind === "issued")
    return {
      kind: "issued",
      issued: instructionFileOf(v.issued),
      waiting: nullable(v.waiting, waitingOf),
    };
  if (v.kind === "unapproved")
    return { kind: "unapproved", waiting: waitingOf(v.waiting) };
  throw new BadAnswer();
}

function instructionOf(value: unknown): InstructionRow {
  const v = object(value);
  return {
    id: text(v.id),
    title: text(v.title),
    safety: flag(v.safety),
    archived_at: nullable(v.archived_at, text),
    state: stateOf(v.state),
    open: instructionFileOf(v.open),
    use_newest: nullable(v.use_newest, refOf),
    status: list(v.status, text),
  };
}

function summaryOf(value: unknown): DocumentSummary {
  const v = object(value);
  return {
    id: text(v.id),
    title: recordText(v.title_message_key, text(v.title)),
    ...(typeof v.title_message_key === "string"
      ? { title_message_key: v.title_message_key }
      : {}),
    owner: ownerOf(v.owner),
    newest: fileOf(v.newest),
    open_notes: nullable(v.open_notes, count),
    archived_at: nullable(v.archived_at, text),
    keep_on_phones: flag(v.keep_on_phones),
  };
}

function groupOf(value: unknown): DocumentGroup {
  const v = object(value);
  if (!(documentSources as readonly unknown[]).includes(v.source))
    throw new BadAnswer();
  return {
    source: v.source as DocumentGroup["source"],
    documents: list(v.documents, summaryOf),
  };
}

export function parseAssetDocuments(body: unknown): AssetDocuments {
  const v = object(body);
  return {
    groups: list(v.groups, groupOf),
    count: count(v.count),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

export function parseOwnerDocuments(
  body: unknown,
): OwnerDocuments<"location" | "asset_type" | "part"> {
  const v = object(body);
  const owner = ownerOf(v.owner);
  if (
    owner.kind !== "location" &&
    owner.kind !== "asset_type" &&
    owner.kind !== "part"
  )
    throw new BadAnswer();
  return {
    owner: { ...owner, kind: owner.kind },
    documents: list(v.documents, summaryOf),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

export function parsePmDocuments(body: unknown): OwnerDocuments<"pm"> {
  const v = object(body);
  const owner = ownerOf(v.owner);
  if (owner.kind !== "pm") throw new BadAnswer();
  return {
    owner: { ...owner, kind: owner.kind },
    documents: list(v.documents, summaryOf),
    instructions: list(v.instructions, instructionOf),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

export function parseWorkOrderDocuments(body: unknown): WorkOrderDocuments {
  const v = object(body);
  return {
    instructions: list(v.instructions, instructionOf),
    groups: list(v.groups, groupOf),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

export function parseDocumentDetail(body: unknown): DocumentDetail {
  const v = object(body);
  return {
    id: text(v.id),
    title: recordText(v.title_message_key, text(v.title)),
    ...(typeof v.title_message_key === "string"
      ? { title_message_key: v.title_message_key }
      : {}),
    owner: ownerOf(v.owner),
    archived_at: nullable(v.archived_at, text),
    versions: list(v.versions, fileOf),
    notes: list(v.notes, (n) => {
      const note = object(n);
      return {
        id: text(note.id),
        note: text(note.note),
        version_number: count(note.version_number),
        created_at: text(note.created_at),
        created_by_name: text(note.created_by_name),
      };
    }),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
    ...(typeof v.keep_on_phones === "boolean"
      ? { keep_on_phones: v.keep_on_phones }
      : {}),
  };
}

function parseUpload(body: unknown): DocumentUpload {
  const v = object(body);
  return {
    document_id: text(v.document_id),
    version_id: text(v.version_id),
    part_size: count(v.part_size),
    part_count: count(v.part_count),
  };
}

function parseParts(body: unknown): MediaParts {
  const v = object(body);
  return {
    received: list(v.received, count),
    verified_at: nullable(v.verified_at, text),
  };
}

export function parseDocumentError(body: unknown): DocumentError | null {
  if (body === null || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const error = b.error;
  if (error === "invalid") {
    if (
      (b.field === "title" || b.field === "note") &&
      (b.problem === "required" || b.problem === "too_long")
    )
      return { error, field: b.field, problem: b.problem };
    return null;
  }
  if (
    error === "not_found" ||
    error === "not_allowed" ||
    error === "bad_request" ||
    error === "version_taken" ||
    error === "work_order_changed"
  )
    return { error };
  if (error === "work_order_started")
    return typeof b.issued_number === "number"
      ? { error, issued_number: b.issued_number }
      : null;
  if (!isDocumentRefusal(error)) return null;
  return typeof b.max_file_bytes === "number"
    ? { error, max_file_bytes: b.max_file_bytes }
    : { error };
}

const id = (value: string) => encodeURIComponent(value);

export function createDocumentsApi(
  fetchImpl: api.Fetch = api.humFetch,
): DocumentsApi {
  const call = api.createCaller(fetchImpl, parseDocumentError);

  const parts = (versionId: string) =>
    call(
      `/api/document-versions/${id(versionId)}/parts`,
      { method: "GET" },
      parseParts,
    );

  async function put(
    versionId: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<DocumentsResult<MediaParts>> {
    let res: Response;
    try {
      res = await fetchImpl(
        `/api/document-versions/${id(versionId)}/parts/${index}`,
        {
          method: "PUT",
          credentials: "same-origin",
          headers: {
            "content-type": "application/octet-stream",
            "x-hum-part-sha256": sha256,
          },
          body: bytes as Uint8Array<ArrayBuffer>,
        },
      );
    } catch {
      return { ok: false, error: { error: "no_connection" } };
    }
    const body: unknown = await res.json().catch(() => undefined);
    if (res.ok) {
      try {
        return { ok: true, value: parseParts(body) };
      } catch {}
    }
    return {
      ok: false,
      error: parseDocumentError(body) ?? {
        error: "server_error",
        status: res.status,
      },
    };
  }

  const start =
    (path: string, body: (meta: DocumentFileInput) => unknown) =>
    (meta: DocumentFileInput) =>
      call(path, { method: "POST", body: body(meta) }, parseUpload);

  return {
    forAsset: (assetId) =>
      call(
        `/api/assets/${id(assetId)}/documents`,
        { method: "GET" },
        parseAssetDocuments,
      ),
    forOwner: (kind, ownerId) =>
      call(
        `/api/${
          kind === "location"
            ? "locations"
            : kind === "asset_type"
              ? "asset-types"
              : "parts"
        }/${id(ownerId)}/documents`,
        { method: "GET" },
        parseOwnerDocuments,
      ),
    forPm: (pmId) =>
      call(
        `/api/pms/${id(pmId)}/documents`,
        { method: "GET" },
        parsePmDocuments,
      ),
    forWorkOrder: (workOrderId) =>
      call(
        `/api/work-orders/${id(workOrderId)}/documents`,
        { method: "GET" },
        parseWorkOrderDocuments,
      ),
    detail: (documentId) =>
      call(
        `/api/documents/${id(documentId)}`,
        { method: "GET" },
        parseDocumentDetail,
      ),
    uploadTo: (target) => ({
      start:
        target.kind === "new"
          ? start("/api/documents", (file) => ({
              owner: target.owner,
              title: target.title,
              ...(target.title_preset
                ? { title_preset: target.title_preset }
                : {}),
              ...(target.safety === undefined ? {} : { safety: target.safety }),
              file,
            }))
          : start(`/api/documents/${id(target.documentId)}/versions`, (m) => m),
      parts,
      put,
    }),
    archive: (documentId) =>
      call(
        `/api/documents/${id(documentId)}/archive`,
        { method: "POST" },
        parseDocumentDetail,
      ),
    note: (documentId, input) =>
      call(
        `/api/documents/${id(documentId)}/notes`,
        { method: "POST", body: input },
        parseDocumentDetail,
      ),
    approve: (versionId, digest) =>
      call(
        `/api/document-versions/${id(versionId)}/approve`,
        { method: "POST", body: { digest } },
        parseWorkOrderDocuments,
      ),
    approveOnPm: (versionId, digest) =>
      call(
        `/api/document-versions/${id(versionId)}/approve`,
        { method: "POST", body: { digest } },
        parseDocumentDetail,
      ),
    useVersion: (workOrderId, documentId, input) =>
      call(
        `/api/work-orders/${id(workOrderId)}/documents/${id(documentId)}/use`,
        { method: "POST", body: input },
        parseWorkOrderDocuments,
      ),
    keepOnPhones: (documentId, keep) =>
      call(
        `/api/documents/${id(documentId)}/keep-on-phones`,
        { method: "PUT", body: { keep } },
        (body) => flag(object(body).keep_on_phones),
      ),
  };
}
