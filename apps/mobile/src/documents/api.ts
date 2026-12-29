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
  isDocumentRefusal,
  isRole,
  type KeptDocumentFile,
  type MediaParts,
  nameByOf,
  type OwnerDocuments,
  type PhoneDocuments,
  type VersionRef,
  type WaitingVersion,
  type WorkOrderDocuments,
  type WorkOrderDocumentsView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  credentialFetch,
  devBuild,
  mayCarryCredentials,
} from "../auth/server.ts";
import type { UploadTarget } from "./model.ts";
import type { DocumentNoteStamp } from "./offline-notes.ts";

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

function pmStatus(value: unknown) {
  if (value === undefined) return {};
  const row = object(value);
  return {
    pm_status: {
      id: text(row.id),
      site_id: text(row.site_id),
      install_id: text(row.install_id),
      version: count(row.version),
      switched_off: flag(row.switched_off),
    },
  };
}

/** `GET /api/pms/:id/documents`: a PM's work instructions. */
export function parsePmDocuments(body: unknown): OwnerDocuments<"pm"> {
  const v = object(body);
  const owner = ownerOf(v.owner);
  if (owner.kind !== "pm") throw new BadAnswer();
  return {
    ...pmStatus(v.pm_status),
    owner: { ...owner, kind: owner.kind },
    documents: list(v.documents, summaryOf),
    instructions: list(v.instructions, instructionRowOf),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

export function parseDocumentDetail(body: unknown): DocumentDetail {
  const v = object(body);
  return {
    ...pmStatus(v.pm_status),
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
    ...(v.keep_on_phones === undefined
      ? {}
      : { keep_on_phones: flag(v.keep_on_phones) }),
  };
}

function instructionFileOf(value: unknown): InstructionFile {
  const approval = object(value).approval;
  return {
    ...fileOf(value),
    approval: nullable(approval, (a) => {
      const v = object(a);
      const role = text(v.role);
      if (!isRole(role)) throw new BadAnswer();
      return { at: text(v.at), by_name: text(v.by_name), role };
    }),
  };
}

function versionRefOf(value: unknown): VersionRef {
  const v = object(value);
  return { version_id: text(v.version_id), number: count(v.number) };
}

function waitingOf(value: unknown): WaitingVersion {
  const v = object(value);
  return {
    ...versionRefOf(v),
    ...(v.mime_type === undefined ? {} : { mime_type: text(v.mime_type) }),
    ...(v.imported_text === true && { imported_text: true }),
    approve: flag(v.approve),
  };
}

function instructionStateOf(value: unknown): InstructionState {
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

function instructionRowOf(value: unknown): InstructionRow {
  const v = object(value);
  return {
    id: text(v.id),
    title: text(v.title),
    safety: flag(v.safety),
    archived_at: nullable(v.archived_at, text),
    state: instructionStateOf(v.state),
    open: instructionFileOf(v.open),
    use_newest: nullable(v.use_newest, versionRefOf),
    status: list(v.status, text),
  };
}

function keptFileOf(value: unknown): KeptDocumentFile {
  const v = object(value);
  const digest = text(v.digest);
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new BadAnswer();
  return {
    version_id: text(v.version_id),
    document_id: text(v.document_id),
    file_name: text(v.file_name),
    mime_type: text(v.mime_type),
    byte_size: count(v.byte_size),
    digest,
    part_size: count(v.part_size),
  };
}

function viewOf(value: unknown): WorkOrderDocumentsView {
  const v = object(value);
  return {
    instructions: list(v.instructions, instructionRowOf),
    groups: list(v.groups, groupOf),
  };
}

/** `GET /api/work-orders/:id/documents`, and the answer of approve and Use vN. */
export function parseWorkOrderDocuments(body: unknown): WorkOrderDocuments {
  const v = object(body);
  return {
    ...viewOf(v),
    powers: powersOf(v.powers),
    max_file_bytes: count(v.max_file_bytes),
  };
}

/** `GET /api/phone-documents`; throws on anything else. */
export function parsePhoneDocuments(body: unknown): PhoneDocuments {
  const v = object(body);
  return {
    work_orders: list(v.work_orders, (w) => {
      const order = object(w);
      return {
        work_order_id: text(order.work_order_id),
        site_id: text(order.site_id),
        view: viewOf(order.view),
      };
    }),
    keep: list(v.keep, keptFileOf),
  };
}

function parseKeepOnPhones(body: unknown) {
  const v = object(body);
  return {
    document_id: text(v.document_id),
    keep_on_phones: flag(v.keep_on_phones),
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
    error === "note_taken" ||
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

const id = encodeURIComponent;

export function documentsApi(
  server: string,
  token: string,
  options: ApiOptions & { syncIdentity?: string | undefined } = {},
) {
  const call = apiCaller(server, parseDocumentError, options);
  const send = credentialFetch(server, devBuild, options.fetch);
  const headers = {
    // i18n-ignore: HTTP authorization scheme
    authorization: `Bearer ${token}`,
  };
  const auth = { secret: true, token } as const;
  const partsPath = (version: string) =>
    `/api/document-versions/${id(version)}/parts`;

  return {
    asset: (asset: string) =>
      call(
        `/api/assets/${id(asset)}/documents`,
        { ...auth, method: "GET" },
        parseAssetDocuments,
      ),
    owner: (kind: "location" | "asset_type" | "part", owner: string) =>
      call(
        `/api/${kind === "location" ? "locations" : kind === "asset_type" ? "asset-types" : "parts"}/${id(owner)}/documents`,
        { ...auth, method: "GET" },
        parseOwnerDocuments,
      ),
    pm: (pm: string) =>
      call(
        `/api/pms/${id(pm)}/documents`,
        { ...auth, method: "GET" },
        parsePmDocuments,
      ),
    detail: (document: string) =>
      call(
        `/api/documents/${id(document)}`,
        { ...auth, method: "GET" },
        parseDocumentDetail,
      ),
    archive: (document: string) =>
      call(
        `/api/documents/${id(document)}/archive`,
        { ...auth, method: "POST", body: {} },
        parseDocumentDetail,
      ),
    note: (
      document: string,
      version: string,
      note: string,
      noteId?: string,
      origin?: DocumentNoteStamp & { siteCode?: string },
    ) =>
      call(
        `/api/documents/${id(document)}/notes`,
        {
          ...auth,
          method: "POST",
          syncIdentity: options.syncIdentity,
          body: {
            version_id: version,
            note,
            ...(noteId
              ? {
                  note_id: noteId,
                  access: origin?.access,
                  site_code: origin?.siteCode,
                  made_at: origin?.madeAt,
                }
              : {}),
          },
        },
        parseDocumentDetail,
      ),
    start: (target: UploadTarget, file: DocumentFileInput) =>
      call(
        target.kind === "new"
          ? "/api/documents"
          : `/api/documents/${id(target.documentId)}/versions`,
        {
          ...auth,
          method: "POST",
          body:
            target.kind === "new"
              ? {
                  owner: target.owner,
                  title: target.title,
                  ...(target.title_preset
                    ? { title_preset: target.title_preset }
                    : {}),
                  file,
                  ...(target.safety ? { safety: true } : {}),
                }
              : file,
        },
        parseUpload,
      ),
    workOrder: (workOrder: string) =>
      call(
        `/api/work-orders/${id(workOrder)}/documents`,
        { ...auth, method: "GET" },
        parseWorkOrderDocuments,
      ),
    /** `digest`: of the file as this phone rendered it, so Hum approves only its own bytes. */
    approve: (version: string, digest: string) =>
      call(
        `/api/document-versions/${id(version)}/approve`,
        { ...auth, method: "POST", body: { digest } },
        parseWorkOrderDocuments,
      ),
    /** `approve` for a PM's instruction, which answers with the document. */
    approvePm: (version: string, digest: string) =>
      call(
        `/api/document-versions/${id(version)}/approve`,
        { ...auth, method: "POST", body: { digest } },
        parseDocumentDetail,
      ),
    useVersion: (
      workOrder: string,
      document: string,
      input: { version_id: string; seen: string },
    ) =>
      call(
        `/api/work-orders/${id(workOrder)}/documents/${id(document)}/use`,
        { ...auth, method: "POST", body: input },
        parseWorkOrderDocuments,
      ),
    keepOnPhones: (document: string, keep: boolean) =>
      call(
        `/api/documents/${id(document)}/keep-on-phones`,
        { ...auth, method: "PUT", body: { keep } },
        parseKeepOnPhones,
      ),
    parts: (version: string) =>
      call(partsPath(version), { ...auth, method: "GET" }, parseParts),
    async put(
      version: string,
      index: number,
      bytes: Uint8Array,
      sha256: string,
    ): Promise<Answer<MediaParts, DocumentError>> {
      const abort = new AbortController();
      const timer = setTimeout(
        () => abort.abort(),
        options.timeoutMs ?? 30_000,
      );
      try {
        const response = await send(`${server}${partsPath(version)}/${index}`, {
          method: "PUT",
          signal: abort.signal,
          headers: {
            ...headers,
            "content-type": "application/octet-stream",
            "x-hum-part-sha256": sha256,
          },
          body: bytes as Uint8Array<ArrayBuffer>,
        });
        const body: unknown = await response.json();
        if (response.ok) return { kind: "ok", value: parseParts(body) };
        const error = parseDocumentError(body);
        if (error) return { kind: "refused", error };
      } catch {
        return { kind: "unreachable" };
      } finally {
        clearTimeout(timer);
      }
      return { kind: "unreachable" };
    },
    content: (version: string) =>
      mayCarryCredentials(server, devBuild)
        ? {
            uri: `${server}/api/document-versions/${id(version)}/content`,
            headers,
          }
        : null,
  };
}

export type DocumentsApi = ReturnType<typeof documentsApi>;
