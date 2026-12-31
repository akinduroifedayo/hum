import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  englishRecordText,
  recordText,
  t as sessionText,
} from "@hum/i18n/session";
import {
  type Action,
  type AssetDocumentChain,
  type AssetDocuments,
  type DocumentChain,
  type DocumentDetail,
  type DocumentError,
  type DocumentFile,
  type DocumentFileInput,
  type DocumentGroup,
  type DocumentNote,
  type DocumentOwner,
  type DocumentOwnerKind,
  type DocumentPowers,
  type DocumentRefusal,
  type DocumentSummary,
  type DocumentUpload,
  documentOwnerKinds,
  documentPowers,
  documentScopeOf,
  documentTextProblem,
  fileViewOf,
  groupAssetDocuments,
  type InstructionFile,
  type InstructionRecord,
  isDocumentRefusal,
  isRole,
  keepsDocumentsOf,
  MAX_DOCUMENT_NOTE,
  MAX_DOCUMENT_TITLE,
  MAX_MEDIA_PART_BYTES,
  type MediaParts,
  MIN_MEDIA_PART_BYTES,
  mainPhotoMimeTypes,
  managesDocuments,
  type OwnerDocuments,
  type PhoneDocuments,
  type PhoneWorkOrder,
  type PmStatusReceipt,
  partCountOf,
  partLengthOf,
  phoneDocumentsToKeep,
  pmDocumentSummaries,
  pmInstructionRows,
  type WorkOrderDocuments,
  type WorkOrderDocumentsInput,
  workOrderDocumentsView,
} from "@hum/session";
import { type Change, mediaDigest, type Receipt } from "@hum/sync";
import pg, { type Pool, type PoolClient } from "pg";
import {
  accessEndedAt,
  actAs,
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  personRoles,
  queuedBeforeAccessEnded,
  siteVisibleTo,
} from "./access.ts";
import { wordsOfOrders } from "./agent-fields.ts";
import type { Identity } from "./auth.ts";
import { emitEvent } from "./events.ts";
import { lockPmForReplacement } from "./pms.ts";

type Db = Pool | PoolClient;

/** A verified version someone may open. */
export interface DocumentContent {
  id: string;
  file_name: string;
  mime_type: string;
  byte_size: number;
  digest: string;
}

export interface NewDocument {
  title_preset?: "nameplate_photo";
  owner: { kind: DocumentOwnerKind; id: string };
  title: string;
  /** A safety procedure: only a work order's instruction (Doc rule 1). */
  safety: boolean;
  file: DocumentFileInput;
}

interface DocumentNoteInput {
  version_id: string;
  note: string;
  note_id?: string;
  access?: number;
  site_code?: string;
  made_at?: string;
}

export interface DocumentsService {
  /** An asset's own, parent assets', asset type's and location's documents, in source order. */
  forAsset(
    personId: string,
    assetId: string,
  ): Promise<AssetDocuments | DocumentError>;
  /** A work order's instructions, then its asset's and location's technical documents (#173). */
  forWorkOrder(
    personId: string,
    workOrderId: string,
  ): Promise<WorkOrderDocuments | DocumentError>;
  /** The technical documents of `forWorkOrder` alone, without the rest of its reads. */
  technicalFor(
    personId: string,
    workOrderId: string,
  ): Promise<{ groups: DocumentGroup[] } | DocumentError>;
  /** A location's, asset type's, PM's or part's own documents. */
  forOwner(
    personId: string,
    kind: "location" | "asset_type" | "pm" | "part",
    id: string,
  ): Promise<
    OwnerDocuments<"location" | "asset_type" | "pm" | "part"> | DocumentError
  >;
  detail(personId: string, id: string): Promise<DocumentDetail | DocumentError>;
  /** A new document and its first version, to upload. The same `version_id` again answers the same. */
  create(
    personId: string,
    input: NewDocument,
  ): Promise<{ upload: DocumentUpload; created: boolean } | DocumentError>;
  /** A new version of a document (Doc rule 5): the old ones stay. */
  addVersion(
    personId: string,
    documentId: string,
    file: DocumentFileInput,
  ): Promise<{ upload: DocumentUpload; created: boolean } | DocumentError>;
  parts(
    personId: string,
    versionId: string,
  ): Promise<MediaParts | DocumentError>;
  /** One part from the version's author; the last missing one verifies it. */
  putPart(
    personId: string,
    versionId: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<MediaParts | DocumentError>;
  content(
    personId: string,
    versionId: string,
  ): Promise<DocumentContent | DocumentError>;
  /** Bytes `start` to `end` inclusive of a version `content` answered. */
  read(versionId: string, start: number, end: number): Promise<Uint8Array>;
  /** Takes a document out of everyday views; nothing is deleted (Doc rule 8). */
  archive(
    personId: string,
    id: string,
  ): Promise<DocumentDetail | DocumentError>;
  /** "Needs update" with a note on the version the person looked at (Doc rule 4). */
  note(
    who: Identity,
    id: string,
    input: DocumentNoteInput,
  ): Promise<
    | { detail: DocumentDetail; created: boolean }
    | DocumentError
    | { error: "signed_out" }
  >;
  /**
   * Approves a safety procedure's version (Doc rule 6). `digest` is the
   * media digest of the file the approver's client fetched and rendered:
   * Hum approves only when it is the stored file's, so an approval is of
   * these exact bytes. A repeat answers the current state.
   */
  approve(
    personId: string,
    versionId: string,
    digest: string | null,
  ): Promise<WorkOrderDocuments | DocumentDetail | DocumentError>;
  /** The Planner's Use vN before work starts (Doc rule 5). */
  useVersion(
    personId: string,
    workOrderId: string,
    documentId: string,
    input: { version_id: string; seen: string },
  ): Promise<WorkOrderDocuments | DocumentError>;
  /** Doc rule 7: a technical document kept on phones for assigned work. */
  keepOnPhones(
    personId: string,
    id: string,
    keep: boolean,
  ): Promise<{ document_id: string; keep_on_phones: boolean } | DocumentError>;
  /** What the person's phone keeps for their open assigned work, at every site they read. */
  phoneDocuments(personId: string): Promise<PhoneDocuments>;
}

const HEX64 = /^[0-9a-f]{64}$/;
const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A file description from a request body, or null when it is malformed. */
export function readDocumentFile(body: unknown): DocumentFileInput | null {
  if (!isObject(body)) return null;
  const {
    version_id,
    file_name,
    mime_type,
    byte_size,
    part_size,
    part_count,
    digest,
  } = body;
  const mime =
    typeof mime_type === "string" && mime_type.trim() !== ""
      ? mime_type.trim().toLowerCase()
      : "application/octet-stream";
  if (
    typeof version_id !== "string" ||
    !UUID.test(version_id) ||
    typeof file_name !== "string" ||
    file_name.trim().length === 0 ||
    file_name.length > 255 ||
    file_name.includes("\0") ||
    !MIME.test(mime) ||
    mime.length > 255 ||
    typeof byte_size !== "number" ||
    !Number.isSafeInteger(byte_size) ||
    byte_size <= 0 ||
    typeof part_size !== "number" ||
    !Number.isSafeInteger(part_size) ||
    part_size < MIN_MEDIA_PART_BYTES ||
    part_size > MAX_MEDIA_PART_BYTES ||
    part_count !== partCountOf(byte_size, part_size) ||
    typeof digest !== "string" ||
    !HEX64.test(digest)
  )
    return null;
  return {
    version_id: version_id.toLowerCase(),
    file_name: file_name.trim(),
    mime_type: mime,
    byte_size,
    part_size,
    part_count,
    digest,
  };
}

const isNameplateImage = (mime: string) =>
  mainPhotoMimeTypes.some((type) => type === mime);

/**
 * A new document from a request body. The owner decides its kind: a work
 * order's is an instruction and anything else's technical, so a `kind` that
 * says otherwise, or `safety` on a technical document, is malformed.
 */
export function readNewDocument(body: unknown): NewDocument | DocumentError {
  if (!isObject(body) || !isObject(body.owner)) return { error: "bad_request" };
  const { kind, id } = body.owner;
  const file = readDocumentFile(body.file);
  const instruction = kind === "work_order" || kind === "pm";
  const preset = body.title_preset;
  const safety = body.safety ?? false;
  if (
    !(documentOwnerKinds as readonly unknown[]).includes(kind) ||
    typeof id !== "string" ||
    !UUID.test(id) ||
    typeof body.title !== "string" ||
    !file ||
    (preset !== undefined && preset !== "nameplate_photo") ||
    (body.kind !== undefined &&
      body.kind !== (instruction ? "instruction" : "technical")) ||
    typeof safety !== "boolean" ||
    (safety && !instruction)
  )
    return { error: "bad_request" };
  return {
    owner: { kind: kind as DocumentOwnerKind, id: id.toLowerCase() },
    title: body.title,
    ...(preset === "nameplate_photo" ? { title_preset: preset } : {}),
    safety,
    file,
  };
}

export function readUseVersion(
  body: unknown,
): { version_id: string; seen: string } | DocumentError {
  if (
    !isObject(body) ||
    typeof body.version_id !== "string" ||
    !UUID.test(body.version_id) ||
    typeof body.seen !== "string" ||
    !UUID.test(body.seen)
  )
    return { error: "bad_request" };
  return {
    version_id: body.version_id.toLowerCase(),
    seen: body.seen.toLowerCase(),
  };
}

/** The digest an Approve vN carries, or null when the body holds none. */
export function readApprovalDigest(body: unknown): string | null {
  return isObject(body) &&
    typeof body.digest === "string" &&
    HEX64.test(body.digest)
    ? body.digest
    : null;
}

export function readKeepOnPhones(body: unknown): boolean | DocumentError {
  return isObject(body) && typeof body.keep === "boolean"
    ? body.keep
    : { error: "bad_request" };
}

export function readDocumentNote(
  body: unknown,
): DocumentNoteInput | DocumentError {
  if (
    !isObject(body) ||
    typeof body.version_id !== "string" ||
    !UUID.test(body.version_id) ||
    typeof body.note !== "string"
  )
    return { error: "bad_request" };
  const { note_id, access, site_code, made_at } = body;
  const input = { version_id: body.version_id.toLowerCase(), note: body.note };
  if (note_id === undefined) return input;
  if (
    typeof note_id !== "string" ||
    !UUID.test(note_id) ||
    (access !== undefined &&
      (typeof access !== "number" ||
        !Number.isSafeInteger(access) ||
        access < 0)) ||
    (site_code !== undefined &&
      (typeof site_code !== "string" ||
        !/^[A-Z0-9-]{1,10}$/.test(site_code))) ||
    (made_at !== undefined &&
      (typeof made_at !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
          made_at,
        ) ||
        !Number.isFinite(Date.parse(made_at))))
  )
    return { error: "bad_request" };
  return {
    ...input,
    note_id: note_id.toLowerCase(),
    ...(access === undefined ? {} : { access }),
    ...(site_code === undefined ? {} : { site_code }),
    ...(made_at === undefined ? {} : { made_at }),
  };
}

function refusal(err: unknown): DocumentError | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return isDocumentRefusal(err.message) ? { error: err.message } : null;
}

async function refusing<T>(work: () => Promise<T>): Promise<T | DocumentError> {
  try {
    return await work();
  } catch (err) {
    const refused = refusal(err);
    if (refused) return refused;
    throw err;
  }
}

/** Where a document belongs: its organisation and, unless an asset type's, its site. */
interface Scope {
  organisation_id: string;
  site_id: string | null;
  owner_kind?: DocumentOwnerKind;
}

/** What a person may do in a scope, and the roles behind it for the audit trail. */
interface Access {
  powers: DocumentPowers;
  held: HeldRoles;
}

const NO_POWERS: DocumentPowers = {
  open: false,
  edit: false,
  note: false,
  approve: false,
  use_version: false,
  keep_on_phones: false,
};

async function accessIn(
  db: Db,
  personId: string,
  scope: Scope,
): Promise<Access> {
  const found = await db.query<{ ok: boolean }>(
    `SELECT p.organisation_id = $2::uuid
            AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM site s WHERE s.id = $3::uuid
                                             AND s.organisation_id = $2::uuid AND s.deleted_at IS NULL)) AS ok
     FROM person p WHERE p.id = $1::uuid`,
    [personId, scope.organisation_id, scope.site_id],
  );
  const person = await personRoles(db, personId);
  if (!found.rows[0]?.ok || person.ended)
    return { powers: NO_POWERS, held: { company: null, site: [] } };
  const held =
    scope.site_id === null
      ? { company: person.company, site: [...person.sites.values()].flat() }
      : heldAt(person, scope.site_id);
  const powers = documentPowers(
    scope.site_id === null ? "organisation" : "site",
    heldList(held),
    person.company,
  );
  if (scope.owner_kind === "pm")
    return {
      powers: {
        ...powers,
        edit: powers.edit && mayDo(held, "buildPms"),
        use_version: false,
        keep_on_phones: false,
      },
      held,
    };
  return { powers, held };
}

/** Stamps the role a document write acted in: an asset type's changes are the company role's. */
async function actIn(
  tx: ActorTx,
  scope: Scope,
  access: Access,
  action: Action,
): Promise<void> {
  if (
    scope.site_id === null &&
    (action === "editDocuments" || action === "planWorkOrders") &&
    access.held.company
  ) {
    await setAuditContext(tx, {
      role: { role: access.held.company, company: true },
    });
    return;
  }
  await actAs(tx, access.held, action);
}

interface DocumentRow extends Scope {
  title_message_key: string | null;
  id: string;
  title: string;
  owner_kind: DocumentOwnerKind;
  owner_id: string;
  owner_name: string;
  owner_pm_code: string | null;
  owner_part_code: string | null;
  owner_name_key: string | null;
  archived_at: Date | null;
  safety: boolean;
  issued_version_id: string | null;
  keep_on_phones: boolean;
}

const OWNER_SQL = `CASE WHEN d.asset_id IS NOT NULL THEN 'asset'
                       WHEN d.location_id IS NOT NULL THEN 'location'
                       WHEN d.work_order_id IS NOT NULL THEN 'work_order'
                       WHEN d.pm_id IS NOT NULL THEN 'pm'
                       WHEN d.part_id IS NOT NULL THEN 'part'
                       ELSE 'asset_type' END AS owner_kind,
  coalesce(d.asset_id, d.location_id, d.work_order_id, d.pm_id, d.part_id, d.asset_type_id)::text AS owner_id,
  coalesce(a.name, l.name, w.title, pm.title, prt.name, t.name) AS owner_name, l.name_message_key AS owner_name_key,
  pm.code AS owner_pm_code, prt.code AS owner_part_code`;

const OWNER_JOINS = `LEFT JOIN asset a ON a.id = d.asset_id
  LEFT JOIN location l ON l.id = d.location_id
  LEFT JOIN work_order w ON w.id = d.work_order_id
  LEFT JOIN pm ON pm.id = d.pm_id
  LEFT JOIN part prt ON prt.id = d.part_id
  LEFT JOIN asset_type t ON t.id = d.asset_type_id`;

/**
 * The version a reader gets. A work order keeps the one it was issued with; a
 * PM's safety procedure issues its newest approved one (`pmInstructionRows`),
 * and its stored `issued_version_id` stays on the first.
 */
const ISSUED_SQL = `CASE WHEN d.pm_id IS NOT NULL AND d.safety
       THEN (SELECT v.id FROM document_version v
             WHERE v.document_id = d.id AND v.verified_at IS NOT NULL AND v.approved_at IS NOT NULL
             ORDER BY v.number DESC LIMIT 1)
       ELSE d.issued_version_id END AS issued_version_id`;

// i18n-ignore: PostgreSQL row lock for document reads during note publication.
const SHARE_DOCUMENT = "FOR SHARE OF d";

async function documentRow(
  db: Db,
  id: string,
  lock = "",
): Promise<DocumentRow | null> {
  const res = await db.query<DocumentRow>(
    `SELECT d.id, d.organisation_id, d.site_id, d.title,d.title_message_key, d.archived_at, d.safety,
            ${ISSUED_SQL}, d.keep_on_phones, ${OWNER_SQL}
     FROM document d ${OWNER_JOINS}
     WHERE d.id = $1 ${lock}`,
    [id],
  );
  return res.rows[0] ?? null;
}

/** Needs update is visible to the same people as the note on the document. */
export async function canSeeDocumentUpdate(
  db: Db,
  personId: string,
  documentId: string,
): Promise<boolean> {
  const row = await documentRow(db, documentId);
  if (!row) return false;
  const { powers } = await accessIn(db, personId, row);
  return powers.open && powers.edit;
}

/** Whether the person may open the document, as an agent's cited source is read (#572). */
export async function canOpenDocument(
  db: Db,
  personId: string,
  documentId: string,
): Promise<boolean> {
  const row = await documentRow(db, documentId, "AND d.deleted_at IS NULL");
  if (!row) return false;
  return (await accessIn(db, personId, row)).powers.open;
}

const ownerOf = (row: DocumentRow): DocumentOwner => ({
  kind: row.owner_kind,
  id: row.owner_id,
  name: recordText(row.owner_name_key, row.owner_name),
  ...(row.owner_pm_code
    ? { code: row.owner_pm_code }
    : row.owner_part_code
      ? { code: row.owner_part_code }
      : {}),
  ...(row.owner_name_key ? { name_message_key: row.owner_name_key } : {}),
});

interface FileRow {
  id: string;
  number: number;
  file_name: string;
  mime_type: string;
  byte_size: string;
  verified_at: Date;
  created_by_name: string | null;
  digest: string;
  part_size: number;
  imported_text: boolean;
}

const fileOf = (row: FileRow): DocumentFile => ({
  id: row.id,
  number: row.number,
  file_name: row.file_name,
  mime_type: row.mime_type,
  byte_size: Number(row.byte_size),
  verified_at: row.verified_at.toISOString(),
  created_by_name: row.created_by_name ?? "",
  digest: row.digest,
  part_size: row.part_size,
  ...(row.imported_text && { imported_text: true }),
});

/**
 * Follow the same frozen version as the stored bytes, even after the PM
 * replaces or archives its instruction. Only the import's creation audit
 * entry can identify a PM safety text.
 */
const IMPORTED_TEXT = `(v.mime_type = 'text/plain' AND EXISTS (
  SELECT 1 FROM document_version original
  JOIN document made_for ON made_for.id = original.document_id
  JOIN audit_entry made ON made.table_name = 'document_version' AND made.record_id = original.id
    AND made.action = 'create' AND made.source = 'import'
  JOIN import_batch batch ON batch.id = made.source_id AND batch.site_id = v.site_id
  WHERE original.id = coalesce(v.copied_from_id, v.id)
    AND made_for.pm_id IS NOT NULL AND made_for.safety
    AND (v.copied_from_id IS NULL OR (
      original.approved_at IS NOT NULL AND v.approved_at IS NOT NULL
      AND original.site_id = v.site_id AND original.digest = v.digest
      AND EXISTS (SELECT 1 FROM document copy WHERE copy.id = v.document_id
        AND copy.work_order_id IS NOT NULL AND copy.kind = 'instruction' AND copy.safety))))) AS imported_text`;

const FILE_COLUMNS = `v.id, v.number, v.file_name, v.mime_type, v.byte_size, v.verified_at, v.digest, v.part_size,
  ${IMPORTED_TEXT},
  (SELECT p.name FROM person p WHERE p.id::text = v.created_by) AS created_by_name`;

async function maxBytes(db: Db, scope: Scope): Promise<number> {
  const res = await db.query<{ max: string }>(
    "SELECT hum_document_max_bytes($1, $2) AS max",
    [scope.site_id, scope.organisation_id],
  );
  return Number(res.rows[0]?.max);
}

/**
 * Every live document of the given owners that has a verified version,
 * with its newest; `notesFor` says whose open notes to count.
 */
async function summaries(
  db: Db,
  owners: {
    asset: string[];
    location: string[];
    asset_type: string[];
    pm?: string[];
    part?: string[];
  },
  notesFor: (row: {
    owner_kind: DocumentOwnerKind;
    site_id: string | null;
  }) => boolean,
): Promise<DocumentSummary[]> {
  const res = await db.query<
    DocumentRow & {
      open_notes: number;
      v_id: string;
      v_number: number;
      v_file_name: string;
      v_mime_type: string;
      v_byte_size: string;
      v_verified_at: Date;
      v_created_by_name: string | null;
      v_digest: string;
      v_part_size: number;
      v_imported_text: boolean;
    }
  >(
    `SELECT d.id, d.organisation_id, d.site_id, d.title,d.title_message_key, d.archived_at, d.safety,
            d.issued_version_id, d.keep_on_phones, ${OWNER_SQL},
            (SELECT count(*)::int FROM document_note n
             WHERE n.document_id = d.id AND n.settled_at IS NULL) AS open_notes,
            v.id AS v_id, v.number AS v_number, v.file_name AS v_file_name,
            v.mime_type AS v_mime_type, v.byte_size AS v_byte_size,
            v.verified_at AS v_verified_at, v.created_by_name AS v_created_by_name,
            v.digest AS v_digest, v.part_size AS v_part_size,
            v.imported_text AS v_imported_text
     FROM document d ${OWNER_JOINS}
     JOIN LATERAL (SELECT ${FILE_COLUMNS} FROM document_version v
                   WHERE v.document_id = d.id AND v.verified_at IS NOT NULL
                   ORDER BY v.number DESC LIMIT 1) v ON true
     WHERE d.archived_at IS NULL AND d.deleted_at IS NULL
       AND (d.asset_id = ANY ($1::uuid[]) OR d.location_id = ANY ($2::uuid[])
            OR d.asset_type_id = ANY ($3::uuid[]) OR d.pm_id = ANY ($4::uuid[])
            OR d.part_id = ANY ($5::uuid[]))
     ORDER BY lower(d.title), d.created_at, d.id`,
    [
      owners.asset,
      owners.location,
      owners.asset_type,
      owners.pm ?? [],
      owners.part ?? [],
    ],
  );
  return res.rows.map((r) => ({
    id: r.id,
    title: recordText(r.title_message_key, r.title),
    ...(r.title_message_key ? { title_message_key: r.title_message_key } : {}),
    owner: ownerOf(r),
    newest: fileOf({
      id: r.v_id,
      number: r.v_number,
      file_name: r.v_file_name,
      mime_type: r.v_mime_type,
      byte_size: r.v_byte_size,
      verified_at: r.v_verified_at,
      created_by_name: r.v_created_by_name,
      digest: r.v_digest,
      part_size: r.v_part_size,
      imported_text: r.v_imported_text,
    }),
    open_notes: notesFor(r) ? r.open_notes : null,
    archived_at: r.archived_at?.toISOString() ?? null,
    keep_on_phones: r.keep_on_phones,
  }));
}

async function readDetail(
  db: Db,
  row: DocumentRow,
  access: Access,
): Promise<DocumentDetail> {
  const versions = await db.query<FileRow>(
    `SELECT ${FILE_COLUMNS} FROM document_version v
     WHERE v.document_id = $1 AND v.verified_at IS NOT NULL
       AND ($2 OR (v.approved_at IS NOT NULL AND v.id = $3))
     ORDER BY v.number DESC`,
    [
      row.id,
      !row.safety || managesDocuments(access.powers),
      row.issued_version_id,
    ],
  );
  const notes = access.powers.edit
    ? await db.query<{
        id: string;
        note: string;
        version_number: number;
        created_at: Date;
        created_by_name: string | null;
      }>(
        `SELECT n.id, n.note, v.number AS version_number, n.created_at,
                (SELECT p.name FROM person p WHERE p.id::text = n.created_by) AS created_by_name
         FROM document_note n JOIN document_version v ON v.id = n.version_id
         WHERE n.document_id = $1 AND n.settled_at IS NULL
         ORDER BY n.created_at, n.id`,
        [row.id],
      )
    : { rows: [] };
  const title_by =
    row.owner_kind === "work_order"
      ? (await wordsOfOrders(db, [row.owner_id])).title(
          row.owner_id,
          row.owner_name,
        )
      : undefined;
  return {
    id: row.id,
    title: recordText(row.title_message_key, row.title),
    ...(row.title_message_key
      ? { title_message_key: row.title_message_key }
      : {}),
    owner: { ...ownerOf(row), ...(title_by && { name_by: title_by }) },
    archived_at: row.archived_at?.toISOString() ?? null,
    versions: versions.rows.map(fileOf),
    notes: notes.rows.map(
      (n): DocumentNote => ({
        id: n.id,
        note: n.note,
        version_number: n.version_number,
        created_at: n.created_at.toISOString(),
        created_by_name: n.created_by_name ?? "",
      }),
    ),
    powers: access.powers,
    max_file_bytes: await maxBytes(db, row),
    keep_on_phones: row.keep_on_phones,
  };
}

interface VersionRow extends Scope {
  id: string;
  document_id: string;
  /** Given when the upload is verified. */
  number: number | null;
  file_name: string;
  mime_type: string;
  byte_size: string;
  part_size: number;
  part_count: number;
  digest: string;
  verified_at: Date | null;
  approved_at: Date | null;
  created_by: string;
  imported_text: boolean;
}

async function versionRow(
  db: Db,
  id: string,
  lock = "",
): Promise<VersionRow | null> {
  const res = await db.query<VersionRow>(
    `SELECT v.id, v.organisation_id, v.site_id, v.document_id, v.number, v.file_name, v.mime_type,
            v.byte_size, v.part_size, v.part_count, v.digest, v.verified_at, v.approved_at,
            v.created_by, ${IMPORTED_TEXT}
     FROM document_version v WHERE v.id = $1 ${lock}`,
    [id],
  );
  return res.rows[0] ?? null;
}

/**
 * Why Hum won't approve this unapproved version, or null. A version waits
 * until it or a newer one is approved: the one a row offers always does,
 * and so does an older one an approver still has open (#173, 2A). Only a
 * PDF, an image or a PM's imported safety text can be approved, and only as
 * the file Hum holds.
 */
async function approvalRefusal(
  db: Db,
  version: VersionRow,
  digest: string | null,
): Promise<DocumentRefusal | null> {
  const newer = await db.query(
    `SELECT 1 FROM document_version
     WHERE document_id = $1 AND approved_at IS NOT NULL AND number > $2 LIMIT 1`,
    [version.document_id, version.number],
  );
  if (newer.rows.length > 0) return "document_version_not_waiting";
  if (fileViewOf(version) === "download") return "document_not_approvable";
  if (!version.verified_at) return "document_version_unverified";
  if (digest !== version.digest) return "document_digest_mismatch";
  if (version.imported_text && !(await storedAsRecorded(db, version)))
    return "document_digest_mismatch";
  return null;
}

// Read after the approval (or after observing the issued file on a lost
// reply). An idempotent retry may already see a manual switch-on.
async function pmStatus(db: Db, id: string) {
  const { rows } = await db.query<PmStatusReceipt>(
    `SELECT p.id, p.site_id, e.id AS install_id, p.version, p.switched_off
     FROM pm p CROSS JOIN sync_epoch e WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [id],
  );
  return rows[0] ? { pm_status: rows[0] } : {};
}

/** Whether a version is a later one of a safety text the PM's import wrote. */
async function replacesImported(
  db: Db,
  pmId: string,
  version: VersionRow,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM hum_pm_import_originals($1)
     WHERE document_id = $2 AND version_id IS DISTINCT FROM $3`,
    [pmId, version.document_id, version.id],
  );
  return rows.length > 0;
}

/**
 * Whether the bytes Hum holds now still match the digest and size it
 * recorded. A work order's copy shares the bytes of the version it was
 * issued from.
 */
async function storedAsRecorded(db: Db, version: VersionRow): Promise<boolean> {
  const { rows } = await db.query<{ hash: Buffer; size: number }>(
    `SELECT sha256(data) AS hash, length(data) AS size FROM document_part
     WHERE version_id = (SELECT coalesce(copied_from_id, id) FROM document_version WHERE id = $1)
     ORDER BY part_index`,
    [version.id],
  );
  return (
    mediaDigest(rows.map((part) => part.hash)) === version.digest &&
    rows.reduce((total, part) => total + part.size, 0) ===
      Number(version.byte_size)
  );
}

async function partsOf(db: Db, row: VersionRow): Promise<MediaParts> {
  const res = await db.query<{ part_index: number }>(
    `SELECT part_index FROM document_part
     WHERE version_id = (SELECT coalesce(copied_from_id, id) FROM document_version WHERE id = $1)
     ORDER BY part_index`,
    [row.id],
  );
  return {
    received: res.rows.map((r) => r.part_index),
    verified_at: row.verified_at?.toISOString() ?? null,
  };
}

const uploadOf = (row: {
  id: string;
  document_id: string;
  part_size: number;
  part_count: number;
}): DocumentUpload => ({
  document_id: row.document_id,
  version_id: row.id,
  part_size: row.part_size,
  part_count: row.part_count,
});

/** The version already made with this id: the same request again, or someone else's id. */
async function lockedUploadReceipt(
  db: Db,
  personId: string,
  file: DocumentFileInput,
  target: string | NewDocument,
): Promise<{ upload: DocumentUpload; created: false } | DocumentError | null> {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('document-upload:' || $1::text, 0))",
    [file.version_id],
  );
  const row = await versionRow(db, file.version_id);
  if (!row) return null;
  if (
    row.created_by !== personId ||
    row.file_name !== file.file_name ||
    row.mime_type !== file.mime_type ||
    row.digest !== file.digest ||
    Number(row.byte_size) !== file.byte_size ||
    row.part_size !== file.part_size
  )
    return { error: "version_taken" };
  if (typeof target === "string") {
    if (row.document_id !== target) return { error: "version_taken" };
  } else {
    const document = await documentRow(db, row.document_id);
    if (
      !document ||
      document.owner_kind !== target.owner.kind ||
      document.owner_id !== target.owner.id ||
      document.title !== target.title.trim() ||
      (document.title_message_key !== null &&
        target.title_preset === undefined) ||
      document.safety !== target.safety
    )
      return { error: "version_taken" };
  }
  return { upload: uploadOf(row), created: false };
}

async function insertVersion(
  tx: ActorTx,
  scope: Scope,
  documentId: string,
  file: DocumentFileInput,
): Promise<DocumentUpload> {
  const made = await createRecord<RecordFields & VersionRow>(
    tx,
    "document_version",
    {
      id: file.version_id,
      organisation_id: scope.organisation_id,
      site_id: scope.site_id,
      document_id: documentId,
      file_name: file.file_name,
      mime_type: file.mime_type,
      byte_size: file.byte_size,
      part_size: file.part_size,
      part_count: file.part_count,
      digest: file.digest,
    },
  );
  return uploadOf(made);
}

/** An owner's scope and name, if it is live. */
async function ownerScope(
  db: Db,
  kind: DocumentOwnerKind,
  id: string,
): Promise<(Scope & { name: string }) | null> {
  const sql = {
    asset: `SELECT s.organisation_id, a.site_id, a.name FROM asset a JOIN site s ON s.id = a.site_id
            WHERE a.id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL AND s.deleted_at IS NULL`,
    location: `SELECT s.organisation_id, l.site_id, hum_location_name(l,$2) AS name FROM location l JOIN site s ON s.id = l.site_id
               WHERE l.id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL AND s.deleted_at IS NULL`,
    asset_type: `SELECT t.organisation_id, NULL::uuid AS site_id, t.name FROM asset_type t
                 WHERE t.id = $1 AND t.deleted_at IS NULL`,
    work_order: `SELECT s.organisation_id, w.site_id, w.title AS name FROM work_order w
                 JOIN site s ON s.id = w.site_id
                 WHERE w.id = $1 AND w.undone_at IS NULL AND s.deleted_at IS NULL`,
    pm: `SELECT s.organisation_id, p.site_id, p.title AS name FROM pm p
         JOIN site s ON s.id = p.site_id
         WHERE p.id = $1 AND p.deleted_at IS NULL AND s.deleted_at IS NULL`,
    part: `SELECT prt.organisation_id, prt.site_id, prt.name FROM part prt
           LEFT JOIN site s ON s.id = prt.site_id
           WHERE prt.id = $1 AND prt.deleted_at IS NULL
             AND (prt.site_id IS NULL OR s.deleted_at IS NULL)`,
  }[kind];
  const res = await db.query<Scope & { name: string }>(
    sql,
    kind === "location"
      ? [id, sessionText("session.records.unplacedAssets")]
      : [id],
  );
  const row = res.rows[0];
  return row ? { ...row, owner_kind: kind } : null;
}

/** An asset's places its documents come from, with its scope. */
async function assetChain(
  db: Db,
  assetId: string,
): Promise<(AssetDocumentChain & Scope & { site_id: string }) | null> {
  const res = await db.query<AssetDocumentChain & Scope & { site_id: string }>(
    `WITH RECURSIVE up AS (
       SELECT p.id, p.name, p.parent_id, 1 AS depth FROM asset a JOIN asset p ON p.id = a.parent_id
       WHERE a.id = $1
       UNION ALL
       SELECT p.id, p.name, p.parent_id, up.depth + 1 FROM up JOIN asset p ON p.id = up.parent_id)
     SELECT json_build_object('id', a.id, 'name', a.name) AS asset,
            coalesce((SELECT json_agg(json_build_object('id', up.id, 'name', up.name) ORDER BY up.depth)
                      FROM up), '[]') AS parents,
            CASE WHEN t.id IS NOT NULL THEN json_build_object('id', t.id, 'name', t.name) END AS type,
            json_build_object('id', l.id, 'name', hum_location_name(l,$2)) AS location,
            s.organisation_id, a.site_id
     FROM asset a JOIN site s ON s.id = a.site_id
     JOIN location l ON l.id = a.location_id
     LEFT JOIN asset_type t ON t.id = a.asset_type_id
     WHERE a.id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL AND s.deleted_at IS NULL`,
    [assetId, sessionText("session.records.unplacedAssets")],
  );
  return res.rows[0] ?? null;
}

/** Whose open notes a list counts: a site document's for site editors, a company document's for company ones. */
async function notesFor(
  db: Db,
  personId: string,
  scope: Scope,
  site: Access,
): Promise<
  (row: { owner_kind: DocumentOwnerKind; site_id: string | null }) => boolean
> {
  const organisation = await accessIn(db, personId, {
    organisation_id: scope.organisation_id,
    site_id: null,
  });
  return (row) =>
    row.site_id !== null && documentScopeOf(row.owner_kind) === "site"
      ? site.powers.edit
      : organisation.powers.edit;
}

function chainSummaries(
  db: Db,
  chain: DocumentChain,
  notesFor: (row: {
    owner_kind: DocumentOwnerKind;
    site_id: string | null;
  }) => boolean,
): Promise<DocumentSummary[]> {
  return summaries(
    db,
    {
      asset: chain.asset
        ? [chain.asset.id, ...chain.parents.map((p) => p.id)]
        : [],
      location: [chain.location.id],
      asset_type: chain.type ? [chain.type.id] : [],
    },
    notesFor,
  );
}

interface WorkOrderRow extends Scope {
  id: string;
  site_id: string;
  asset_id: string | null;
  location_id: string;
  status: string;
  lead_id: string | null;
  assignee_ids: string[];
  crew_id: string | null;
  started: boolean;
}

const WORK_ORDER_SQL = `SELECT w.id, w.site_id, s.organisation_id, w.asset_id, w.location_id, w.status,
  w.lead_id, w.assignee_ids, w.crew_id, hum_work_order_started(w.id) AS started
  FROM work_order w JOIN site s ON s.id = w.site_id
  WHERE w.undone_at IS NULL AND s.deleted_at IS NULL`;

async function workOrderRow(db: Db, id: string): Promise<WorkOrderRow | null> {
  const res = await db.query<WorkOrderRow>(`${WORK_ORDER_SQL} AND w.id = $1`, [
    id,
  ]);
  return res.rows[0] ?? null;
}

/** A work order's instructions, each with every verified version. */
async function instructionsOf(
  db: Db,
  workOrderId: string,
  owner: "work_order_id" | "pm_id" = "work_order_id",
): Promise<InstructionRecord[]> {
  const documents = await db.query<{
    id: string;
    title: string;
    safety: boolean;
    archived_at: Date | null;
    issued_version_id: string | null;
  }>(
    `SELECT d.id, d.title, d.safety, d.archived_at, d.issued_version_id FROM document d
     WHERE d.${owner} = $1 AND d.deleted_at IS NULL
     ORDER BY lower(d.title), d.created_at, d.id`,
    [workOrderId],
  );
  const versions = await db.query<
    FileRow & {
      document_id: string;
      approved_at: Date | null;
      approved_by_name: string | null;
      approved_role: string | null;
    }
  >(
    `SELECT v.document_id, v.approved_at, v.approved_by_name, v.approved_role, ${FILE_COLUMNS}
     FROM document_version v
     WHERE v.document_id = ANY ($1::uuid[]) AND v.verified_at IS NOT NULL`,
    [documents.rows.map((d) => d.id)],
  );
  return documents.rows.map((d) => ({
    id: d.id,
    title: d.title,
    safety: d.safety,
    archived_at: d.archived_at?.toISOString() ?? null,
    issued_version_id: d.issued_version_id,
    versions: versions.rows
      .filter((v) => v.document_id === d.id)
      .map(
        (v): InstructionFile => ({
          ...fileOf(v),
          approval:
            v.approved_at && v.approved_role && isRole(v.approved_role)
              ? {
                  at: v.approved_at.toISOString(),
                  by_name: v.approved_by_name ?? "",
                  role: v.approved_role,
                }
              : null,
        }),
      ),
  }));
}

/** Everything `workOrderDocumentsView` reads about one work order. */
async function partDocumentsForPhone(
  db: Db,
  order: WorkOrderRow,
  chain: DocumentChain,
): Promise<DocumentSummary[]> {
  if (!chain.asset) return [];
  const partIds = await db.query<{ part_id: string }>(
    `SELECT DISTINCT p.id::text AS part_id
     FROM part p
     WHERE p.deleted_at IS NULL
       AND p.organisation_id = $1::uuid
       AND (p.site_id IS NULL OR p.site_id = $2::uuid)
       AND (
         EXISTS (
           SELECT 1 FROM asset_part ap
           WHERE ap.asset_id = $3::uuid AND ap.part_id = p.id AND ap.deleted_at IS NULL
         )
         OR ($4::uuid IS NOT NULL AND EXISTS (
           SELECT 1 FROM asset_type_part atp
           WHERE atp.asset_type_id = $4::uuid AND atp.part_id = p.id AND atp.deleted_at IS NULL
         ))
       )`,
    [
      order.organisation_id,
      order.site_id,
      order.asset_id,
      chain.type?.id ?? null,
    ],
  );

  if (partIds.rows.length === 0) return [];
  return summaries(
    db,
    {
      asset: [],
      location: [],
      asset_type: [],
      part: partIds.rows.map((r) => r.part_id),
    },
    () => false,
  );
}

/** Where a work order's technical documents come from. */
async function workOrderChain(
  db: Db,
  order: WorkOrderRow,
): Promise<DocumentChain> {
  const chain = order.asset_id ? await assetChain(db, order.asset_id) : null;
  if (chain) return chain;
  const place = await db.query<{ id: string; name: string }>(
    "SELECT id, hum_location_name(location,$2) AS name FROM location WHERE id = $1",
    [order.location_id, sessionText("session.records.unplacedAssets")],
  );
  return {
    asset: null,
    parents: [],
    type: null,
    location: place.rows[0] ?? { id: order.location_id, name: "" },
  };
}

async function workOrderInput(
  db: Db,
  order: WorkOrderRow,
  notesFor: (row: {
    owner_kind: DocumentOwnerKind;
    site_id: string | null;
  }) => boolean,
): Promise<WorkOrderDocumentsInput> {
  const chain = await workOrderChain(db, order);
  return {
    issued_fixed: order.started || order.status === "cancelled",
    instructions: await instructionsOf(db, order.id),
    chain,
    technical: await chainSummaries(db, chain, notesFor),
  };
}

/** The note has the document's scope, while its review belongs to the queue's site. */
async function noteOrigin(
  tx: ActorTx,
  row: DocumentRow,
  wanted: { code?: string; id?: string },
): Promise<{ id: string; held: HeldRoles } | undefined> {
  const person = await personRoles(tx.client, tx.actor);
  const sites = await tx.client.query<{ id: string }>(
    `SELECT s.id FROM site s
     WHERE ${siteVisibleTo("$1")}
       AND s.organisation_id = $2
       AND ($3::uuid IS NULL OR s.id = $3)
       AND ($4::text IS NULL OR s.code = $4)
       AND ($5::uuid IS NULL OR s.id = $5)
     ORDER BY s.code`,
    [tx.actor, row.organisation_id, row.site_id, wanted.code, wanted.id],
  );
  for (const { id } of sites.rows) {
    const held = heldAt(person, id);
    if (mayDo(held, "markDocumentNeedsUpdate")) return { id, held };
  }
}

async function noteVersionExists(
  tx: ActorTx,
  documentId: string,
  versionId: string,
): Promise<boolean> {
  const result = await tx.client.query(
    `SELECT 1 FROM document_version
     WHERE id = $1 AND document_id = $2 AND verified_at IS NOT NULL`,
    [versionId, documentId],
  );
  return result.rows.length > 0;
}

async function publishNote(
  tx: ActorTx,
  row: DocumentRow,
  input: DocumentNoteInput,
): Promise<void> {
  const { id, site_id, organisation_id } = row;
  const made = await createRecord(tx, "document_note", {
    ...(input.note_id ? { id: input.note_id } : {}),
    organisation_id,
    site_id,
    document_id: id,
    version_id: input.version_id,
    note: input.note,
  });
  await emitEvent(tx, {
    kind: "document_needs_update",
    recordId: id,
    changed: [{ table: "document_note", id: made.id }],
    ...(site_id === null
      ? { siteId: null, organisationId: organisation_id }
      : { siteId: site_id }),
  });
}

async function holdNote(
  tx: ActorTx,
  who: Identity,
  row: DocumentRow,
  siteId: string,
  input: DocumentNoteInput & { note_id: string },
): Promise<void> {
  const { note_id, note, version_id, made_at, access } = input;
  const change: Change = {
    change_id: note_id,
    site_id: siteId,
    table: "document_note",
    record_id: note_id,
    op: "create",
    fields: { note, document_id: row.id, version_id, title: row.title },
    base: {},
    made_at: made_at ?? "",
    made_offline: true,
    ...(access === undefined ? {} : { access }),
  };
  const review = await createRecord(tx, "sync_conflict", {
    site_id: siteId,
    table_name: change.table,
    record_id: note_id,
    client_person_id: who.person_id,
    client_device_id: who.device_id,
    change_id: note_id,
    route: "review_queue",
    late_reason: "access_ended",
    late_at: await accessEndedAt(tx, who),
  });
  const receipt: Receipt = {
    change_id: note_id,
    outcome: "late",
    review_id: review.id,
    record_version: 0,
    field_versions: {},
    conflicts: [],
  };
  await tx.client.query(
    `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                             table_name, record_id, outcome, response, payload)
     VALUES ($1::text, $2, $3, $4, 'document_note', $1::uuid, 'late', $5, $6)`,
    [
      note_id,
      siteId,
      who.device_id,
      who.person_id,
      JSON.stringify(receipt),
      JSON.stringify(change),
    ],
  );
  await emitEvent(tx, {
    kind: "review_entry_waiting",
    siteId,
    recordId: review.id,
  });
}

/** Check the exact document and version as the author at decision and finalization. */
export async function reviewDocumentNote(
  tx: ActorTx,
  sent: Change,
  publish: boolean,
): Promise<DocumentError | null> {
  const { document_id, version_id, note } = sent.fields;
  if (
    sent.table !== "document_note" ||
    sent.op !== "create" ||
    typeof document_id !== "string" ||
    !UUID.test(document_id) ||
    typeof version_id !== "string" ||
    !UUID.test(version_id) ||
    typeof note !== "string" ||
    documentTextProblem(note, MAX_DOCUMENT_NOTE)
  )
    return { error: "bad_request" };
  await tx.client.query("SELECT id FROM person WHERE id = $1 FOR SHARE", [
    tx.actor,
  ]);
  const row = await documentRow(tx.client, document_id, SHARE_DOCUMENT);
  if (!row) return { error: "not_found" };
  const origin = await noteOrigin(tx, row, { id: sent.site_id });
  if (!origin) return { error: "not_allowed" };
  if (row.archived_at) return { error: "document_archived" };
  if (!(await noteVersionExists(tx, row.id, version_id)))
    return { error: "document_version_unknown" };
  if (publish) {
    await actAs(tx, origin.held, "markDocumentNeedsUpdate");
    await publishNote(tx, row, { note_id: sent.record_id, version_id, note });
  }
  return null;
}

export function createDocumentsService({
  pool,
}: {
  pool: Pool;
}): DocumentsService {
  /** The document and the person's access to it, when they may open it. */
  async function opened(db: Db, personId: string, id: string, lock = "") {
    const row = await documentRow(db, id, lock);
    if (!row) return null;
    const access = await accessIn(db, personId, row);
    return access.powers.open ? { row, access } : null;
  }

  /** The work order's documents as `access` sees them. */
  async function workOrderAnswer(
    db: Db,
    personId: string,
    order: WorkOrderRow,
    access: Access,
  ): Promise<WorkOrderDocuments> {
    const input = await workOrderInput(
      db,
      order,
      await notesFor(db, personId, order, access),
    );
    return {
      ...workOrderDocumentsView(input, access.powers),
      powers: access.powers,
      max_file_bytes: await maxBytes(db, order),
    };
  }

  return {
    async forAsset(personId, assetId) {
      const found = await assetChain(pool, assetId);
      if (!found) return { error: "not_found" };
      const site = await accessIn(pool, personId, found);
      if (!site.powers.open) return { error: "not_found" };
      const rows = await chainSummaries(
        pool,
        found,
        await notesFor(pool, personId, found, site),
      );
      return {
        ...groupAssetDocuments(found, rows),
        powers: site.powers,
        max_file_bytes: await maxBytes(pool, found),
      };
    },

    async forWorkOrder(personId, workOrderId) {
      const order = await workOrderRow(pool, workOrderId);
      if (!order) return { error: "not_found" };
      const access = await accessIn(pool, personId, order);
      if (!access.powers.open) return { error: "not_found" };
      return workOrderAnswer(pool, personId, order, access);
    },

    async technicalFor(personId, workOrderId) {
      const order = await workOrderRow(pool, workOrderId);
      if (!order) return { error: "not_found" };
      if (!(await accessIn(pool, personId, order)).powers.open)
        return { error: "not_found" };
      const chain = await workOrderChain(pool, order);
      const technical = await chainSummaries(pool, chain, () => false);
      return { groups: groupAssetDocuments(chain, technical).groups };
    },

    async forOwner(personId, kind, id) {
      const scope = await ownerScope(pool, kind, id);
      if (!scope) return { error: "not_found" };
      const access = await accessIn(pool, personId, scope);
      if (!access.powers.open) return { error: "not_found" };
      const documents = await summaries(
        pool,
        {
          asset: [],
          location: kind === "location" ? [id] : [],
          asset_type: kind === "asset_type" ? [id] : [],
          pm: kind === "pm" ? [id] : [],
          part: kind === "part" ? [id] : [],
        },
        () => access.powers.edit,
      );
      const instructions =
        kind === "pm"
          ? pmInstructionRows(
              await instructionsOf(pool, id, "pm_id"),
              access.powers,
            )
          : null;
      return {
        owner: { kind, id, name: scope.name },
        documents: instructions
          ? pmDocumentSummaries(documents, instructions, access.powers)
          : documents,
        ...(instructions && { instructions, ...(await pmStatus(pool, id)) }),
        powers: access.powers,
        max_file_bytes: await maxBytes(pool, scope),
      };
    },

    async detail(personId, id) {
      const found = await opened(pool, personId, id);
      if (!found) return { error: "not_found" };
      return readDetail(pool, found.row, found.access);
    },

    async create(personId, input) {
      if (
        input.title_preset &&
        (input.owner.kind !== "asset" ||
          !isNameplateImage(input.file.mime_type) ||
          input.title !== englishRecordText("session.records.nameplatePhoto"))
      ) {
        return { error: "bad_request" };
      }
      const scope = await ownerScope(pool, input.owner.kind, input.owner.id);
      if (!scope) return { error: "not_found" };
      const access = await accessIn(pool, personId, scope);
      if (!access.powers.open) return { error: "not_found" };
      if (!access.powers.edit) return { error: "not_allowed" };
      const problem = documentTextProblem(input.title, MAX_DOCUMENT_TITLE);
      if (problem) return { error: "invalid", field: "title", problem };
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const again = await lockedUploadReceipt(
            tx.client,
            personId,
            input.file,
            input,
          );
          if (again) return again;
          const max = await maxBytes(tx.client, scope);
          if (input.file.byte_size > max)
            return { error: "file_too_large", max_file_bytes: max } as const;
          await actIn(tx, scope, access, "editDocuments");
          const document = await createRecord(tx, "document", {
            id: randomUUID(),
            organisation_id: scope.organisation_id,
            site_id: scope.site_id,
            [`${input.owner.kind}_id`]: input.owner.id,
            kind:
              input.owner.kind === "work_order" || input.owner.kind === "pm"
                ? "instruction"
                : "technical",
            safety: input.safety,
            title: input.title.trim(),
            title_message_key: input.title_preset
              ? "session.records.nameplatePhoto"
              : null,
          });
          return {
            upload: await insertVersion(tx, scope, document.id, input.file),
            created: true,
          };
        }),
      );
    },

    async addVersion(personId, documentId, file) {
      const found = await opened(pool, personId, documentId);
      if (!found) return { error: "not_found" };
      if (!found.access.powers.edit) return { error: "not_allowed" };
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const again = await lockedUploadReceipt(
            tx.client,
            personId,
            file,
            documentId,
          );
          if (again) return again;
          if (found.row.archived_at)
            return { error: "document_archived" } as const;
          const max = await maxBytes(tx.client, found.row);
          if (file.byte_size > max)
            return { error: "file_too_large", max_file_bytes: max } as const;
          await actIn(tx, found.row, found.access, "editDocuments");
          return {
            upload: await insertVersion(tx, found.row, documentId, file),
            created: true,
          };
        }),
      );
    },

    async parts(personId, versionId) {
      const row = await versionRow(pool, versionId);
      if (!row) return { error: "not_found" };
      const access = await accessIn(pool, personId, row);
      if (!access.powers.open) return { error: "not_found" };
      return partsOf(pool, row);
    },

    async putPart(personId, versionId, index, bytes, sha256) {
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          // One part at a time per version, so the last one sees the rest.
          const row = await versionRow(tx.client, versionId, "FOR UPDATE");
          if (!row || row.created_by !== personId)
            return { error: "document_version_unknown" } as const;
          const access = await accessIn(tx.client, personId, row);
          if (!access.powers.edit) return { error: "not_allowed" } as const;
          if (
            !Number.isSafeInteger(index) ||
            index < 0 ||
            index >= row.part_count
          )
            return { error: "part_out_of_range" } as const;
          if (
            bytes.length !==
            partLengthOf(index, Number(row.byte_size), row.part_size)
          )
            return { error: "part_size_wrong" } as const;
          if (createHash("sha256").update(bytes).digest("hex") !== sha256)
            return { error: "part_hash_wrong" } as const;
          const stored = await tx.client.query<{ sha256: string }>(
            "SELECT sha256 FROM document_part WHERE version_id = $1 AND part_index = $2",
            [versionId, index],
          );
          const held = stored.rows[0];
          if (held && held.sha256 !== sha256)
            return { error: "part_mismatch" } as const;
          await actIn(tx, row, access, "editDocuments");
          if (!held && !row.verified_at)
            await createRecord(tx, "document_part", {
              organisation_id: row.organisation_id,
              site_id: row.site_id,
              version_id: versionId,
              part_index: index,
              byte_size: bytes.length,
              sha256,
              data: bytes,
            });
          const parts = await partsOf(tx.client, row);
          if (row.verified_at || parts.received.length < row.part_count)
            return parts;
          const verified = await updateRecord<
            RecordFields & { verified_at: Date }
          >(tx, "document_version", versionId, { verified_at: new Date() });
          // A safety procedure's new version waits for approval (Notifications rule 3).
          const owner = await tx.client.query<{
            site_id: string;
            work_order_id: string;
          }>(
            `SELECT w.site_id, w.id AS work_order_id FROM document d
             JOIN work_order w ON w.id = d.work_order_id
             WHERE d.id = $1 AND d.safety`,
            [row.document_id],
          );
          const procedure = owner.rows[0];
          if (procedure)
            await emitEvent(tx, {
              kind: "safety_procedure_waiting",
              siteId: procedure.site_id,
              recordId: procedure.work_order_id,
              payload: { document_id: row.document_id, version_id: versionId },
              changed: [{ table: "document_version", id: versionId }],
            });
          return { ...parts, verified_at: verified.verified_at.toISOString() };
        }),
      );
    },

    async content(personId, versionId) {
      const row = await versionRow(pool, versionId);
      if (!row?.verified_at) return { error: "not_found" };
      // Through the document, as its list and detail are read: a version
      // doesn't say its owner, and a PM's files need the right to build PMs.
      const found = await opened(pool, personId, row.document_id);
      if (!found) return { error: "not_found" };
      const { row: document, access } = found;
      if (
        document.safety &&
        !managesDocuments(access.powers) &&
        (!row.approved_at || document.issued_version_id !== row.id)
      )
        return { error: "not_found" };
      // A reader can't tell altered safety text from the real one, so Hum
      // gives out the exact file or none.
      if (
        document.safety &&
        row.mime_type === "text/plain" &&
        !(await storedAsRecorded(pool, row))
      )
        return { error: "document_digest_mismatch" };
      return {
        id: row.id,
        file_name: row.file_name,
        mime_type: row.mime_type,
        byte_size: Number(row.byte_size),
        digest: row.digest,
      };
    },

    async read(versionId, start, end) {
      const res = await pool.query<{ chunk: Buffer }>(
        `SELECT substring(p.data
                  FROM (greatest($2::bigint - p.part_index::bigint * v.part_size, 0) + 1)::int
                  FOR ($3::bigint - greatest($2::bigint, p.part_index::bigint * v.part_size) + 1)::int) AS chunk
         FROM document_version v JOIN document_part p ON p.version_id = coalesce(v.copied_from_id, v.id)
         WHERE v.id = $1
           AND p.part_index BETWEEN $2::bigint / v.part_size AND $3::bigint / v.part_size
         ORDER BY p.part_index`,
        [versionId, start, end],
      );
      return Buffer.concat(res.rows.map((r) => r.chunk));
    },

    async archive(personId, id) {
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const found = await opened(
            tx.client,
            personId,
            id,
            "FOR UPDATE OF d",
          );
          if (!found) return { error: "not_found" } as const;
          if (!found.access.powers.edit)
            return { error: "not_allowed" } as const;
          let { row } = found;
          if (!row.archived_at) {
            await actIn(tx, row, found.access, "editDocuments");
            await updateRecord(tx, "document", id, {
              archived_at: new Date(),
              archived_by: personId,
            });
            row = (await documentRow(tx.client, id)) ?? row;
          }
          return readDetail(tx.client, row, found.access);
        }),
      );
    },

    async note(who, id, input) {
      const personId = who.person_id;
      const { note_id, version_id, site_code, made_at } = input;
      const problem = documentTextProblem(input.note, MAX_DOCUMENT_NOTE);
      const note = input.note.trim();
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          if (note_id) {
            await tx.client.query(
              "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
              [note_id],
            );
          }
          // Order the write against ending access, including a session revoked
          // after it passed HTTP authentication and before it acquired the lock.
          const author = await tx.client.query<{
            access_generation: number;
            active: boolean;
          }>(
            `SELECT access_generation, access_ended_at IS NULL AND
                 ($2::uuid IS NULL OR EXISTS (
                    SELECT 1 FROM auth_session WHERE id = $2 AND deleted_at IS NULL
                 )) AS active
             FROM person WHERE id = $1 AND deleted_at IS NULL FOR SHARE`,
            [personId, who.session_id],
          );
          const person = author.rows[0];
          if (!person?.active) return { error: "signed_out" } as const;
          const found = await opened(tx.client, personId, id, SHARE_DOCUMENT);
          if (!found) return { error: "not_found" } as const;
          if (!found.access.powers.note)
            return { error: "not_allowed" } as const;
          const receipt = async (created: boolean) => ({
            detail: await readDetail(tx.client, found.row, found.access),
            created,
          });
          if (note_id) {
            const existing = await tx.client.query<{
              document_id: string;
              version_id: string;
              note: string;
              created_by: string;
            }>(
              `SELECT document_id::text, version_id::text, note, created_by
               FROM document_note WHERE id = $1::uuid
               UNION ALL
               SELECT CASE WHEN table_name = 'document_note' AND outcome = 'late'
                           THEN payload -> 'fields' ->> 'document_id' END,
                      payload -> 'fields' ->> 'version_id',
                      payload -> 'fields' ->> 'note', person_id
               FROM sync_change WHERE change_id = $1::text`,
              [note_id],
            );
            if (existing.rows.length) {
              if (
                existing.rows.some(
                  (prior) =>
                    prior.created_by !== personId ||
                    prior.document_id !== id ||
                    prior.version_id !== version_id ||
                    prior.note !== note,
                )
              )
                return { error: "note_taken" } as const;
              return receipt(false);
            }
          }
          if (found.row.archived_at)
            return { error: "document_archived" } as const;
          if (problem)
            return { error: "invalid", field: "note", problem } as const;
          if (note_id) {
            // An unstamped legacy note can outlive the device ID on restore.
            // Only a current generation proves it was made after the last end.
            const late = await queuedBeforeAccessEnded(
              tx,
              who,
              { access: input.access ?? 0 },
              person,
            );
            if (late || site_code !== undefined) {
              const origin = await noteOrigin(
                tx,
                found.row,
                site_code === undefined ? {} : { code: site_code },
              );
              if (!origin) return { error: "not_allowed" } as const;
              if (late) {
                if (!(await noteVersionExists(tx, id, version_id)))
                  return { error: "document_version_unknown" } as const;
                await actAs(tx, origin.held, "markDocumentNeedsUpdate");
                await setAuditContext(tx, {
                  device: {
                    id: who.device_id,
                    changeId: note_id,
                    madeAt: made_at ? new Date(made_at) : null,
                    madeOffline: true,
                  },
                });
                await holdNote(tx, who, found.row, origin.id, {
                  ...input,
                  note_id,
                  note,
                });
                return receipt(false);
              }
            }
          }
          await actIn(tx, found.row, found.access, "markDocumentNeedsUpdate");
          await publishNote(tx, found.row, { ...input, note });
          return receipt(true);
        }),
      );
    },

    async approve(personId, versionId, digest) {
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const unlocked = await versionRow(tx.client, versionId);
          const seen =
            unlocked &&
            (await opened(tx.client, personId, unlocked.document_id));
          const switchOff =
            unlocked &&
            seen?.access.powers.approve &&
            seen.row.owner_kind === "pm" &&
            seen.row.site_id &&
            (await replacesImported(tx.client, seen.row.owner_id, unlocked))
              ? await lockPmForReplacement(
                  tx,
                  seen.row.site_id,
                  seen.row.owner_id,
                )
              : null;
          const version = await versionRow(tx.client, versionId, "FOR UPDATE");
          if (!version) return { error: "not_found" } as const;
          // Approvals of different versions and upload verification share this document lock.
          const found = await opened(
            tx.client,
            personId,
            version.document_id,
            "FOR UPDATE OF d",
          );
          if (!found) return { error: "not_found" } as const;
          if (!found.access.powers.approve)
            return { error: "not_allowed" } as const;
          if (!version.approved_at) {
            if (found.row.archived_at)
              return { error: "document_version_not_waiting" } as const;
            const refused = await approvalRefusal(tx.client, version, digest);
            if (refused) return { error: refused } as const;
          }
          const pm = found.row.safety && found.row.owner_kind === "pm";
          const order =
            found.row.safety && found.row.owner_kind === "work_order"
              ? await workOrderRow(tx.client, found.row.owner_id)
              : null;
          if (!order && !pm) return { error: "document_not_safety" } as const;
          if (!version.approved_at) {
            await switchOff?.();
            await actAs(tx, found.access.held, "approveSafetyProcedure");
            await updateRecord(tx, "document_version", versionId, {
              approved_at: new Date(),
            });
          }
          if (order)
            return workOrderAnswer(tx.client, personId, order, found.access);
          const detail = await readDetail(tx.client, found.row, found.access);
          return switchOff
            ? { ...detail, ...(await pmStatus(tx.client, found.row.owner_id)) }
            : detail;
        }),
      );
    },

    async useVersion(personId, workOrderId, documentId, input) {
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const found = await opened(tx.client, personId, documentId);
          if (
            found?.row.owner_kind !== "work_order" ||
            found.row.owner_id !== workOrderId
          )
            return { error: "not_found" } as const;
          if (!found.access.powers.use_version)
            return { error: "not_allowed" } as const;
          // PM apply also locks the work order before its instructions.
          await tx.client.query(
            "SELECT 1 FROM work_order WHERE id = $1 FOR SHARE",
            [workOrderId],
          );
          const order = await workOrderRow(tx.client, workOrderId);
          if (!order) return { error: "not_found" } as const;
          const document = await documentRow(
            tx.client,
            documentId,
            "FOR UPDATE OF d",
          );
          if (!document) return { error: "not_found" } as const;
          const answer = () =>
            workOrderAnswer(tx.client, personId, order, found.access);
          const issued = document.issued_version_id;
          if (issued === input.version_id) return answer();
          if (issued !== input.seen)
            return { error: "work_order_changed" } as const;
          if (order.status === "cancelled")
            return { error: "work_order_locked" } as const;
          if (order.started) {
            const number = await tx.client.query<{ number: number }>(
              "SELECT number FROM document_version WHERE id = $1",
              [issued],
            );
            return {
              error: "work_order_started",
              issued_number: number.rows[0]?.number ?? 0,
            } as const;
          }
          await actAs(tx, found.access.held, "planWorkOrders");
          await updateRecord(tx, "document", documentId, {
            issued_version_id: input.version_id,
          });
          return answer();
        }),
      );
    },

    async keepOnPhones(personId, id, keep) {
      return refusing(() =>
        withActor(pool, personId, async (tx) => {
          const found = await opened(
            tx.client,
            personId,
            id,
            "FOR UPDATE OF d",
          );
          if (!found) return { error: "not_found" } as const;
          if (!found.access.powers.keep_on_phones)
            return { error: "not_allowed" } as const;
          if (found.row.keep_on_phones !== keep) {
            await actIn(tx, found.row, found.access, "planWorkOrders");
            await updateRecord(tx, "document", id, { keep_on_phones: keep });
          }
          return { document_id: id, keep_on_phones: keep };
        }),
      );
    },

    async phoneDocuments(personId) {
      const person = await personRoles(pool, personId);
      if (person.ended) return { work_orders: [], keep: [] };
      const visible = await pool.query<{ id: string }>(
        `SELECT s.id FROM site s WHERE ${siteVisibleTo("$1")}`,
        [personId],
      );
      const sites = visible.rows
        .map((s) => s.id)
        .filter(
          (site) =>
            documentPowers("site", heldList(heldAt(person, site)), null).open,
        );
      const crews = await pool.query<{ id: string; member_ids: string[] }>(
        `SELECT id, member_ids FROM site_crew
         WHERE site_id = ANY ($1::uuid[]) AND deleted_at IS NULL`,
        [sites],
      );
      const open = await pool.query<WorkOrderRow>(
        `${WORK_ORDER_SQL} AND w.site_id = ANY ($1::uuid[])
         AND w.status NOT IN ('closed', 'cancelled')
         ORDER BY w.site_id, w.code`,
        [sites],
      );
      const orders: PhoneWorkOrder[] = [];
      for (const order of open.rows) {
        const plan = {
          lead_id: order.lead_id,
          assignee_ids: order.assignee_ids,
          crew_id: order.crew_id,
        };
        if (
          !keepsDocumentsOf(
            { status: order.status, plan },
            personId,
            crews.rows,
          )
        )
          continue;
        const documents = await workOrderInput(pool, order, () => false);
        orders.push({
          id: order.id,
          site_id: order.site_id,
          status: order.status,
          plan,
          documents: {
            ...documents,
            part_technical: await partDocumentsForPhone(
              pool,
              order,
              documents.chain,
            ),
          },
        });
      }
      return phoneDocumentsToKeep(personId, orders, crews.rows);
    },
  };
}
