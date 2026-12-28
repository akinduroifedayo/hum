import { perLanguage } from "@hum/i18n";
import { englishRecordText, t } from "@hum/i18n/session";
import { containsRecordText } from "./labels.ts";
import { fileSizeText } from "./media.ts";
import { can, type Role } from "./roles.ts";
import type { Session } from "./sample-session.ts";
import type { NameBy } from "./words-by.ts";
import type { InstructionRow } from "./work-order-documents.ts";

/**
 * Technical documents on an asset, an asset type or a location (#172, Doc
 * rules 2-5, 8 and 9), and work instructions on a work order (#173). A
 * document is a titled record; its files are numbered versions, uploaded in
 * parts like photos and recordings, and the newest verified one is what
 * people open.
 */

export const documentOwnerKinds = [
  "asset",
  "location",
  "asset_type",
  "work_order",
  "pm",
  "part",
] as const;
export type DocumentOwnerKind = (typeof documentOwnerKinds)[number];
/** A technical document's owner: everything but a work order or PM, which own only instructions. */
export type TechnicalOwnerKind = Exclude<
  DocumentOwnerKind,
  "work_order" | "pm"
>;

/**
 * Where an asset's documents come from, in source order (DESIGN.md): its
 * own, its parent assets' (nearest first), its asset type's, then its
 * location's.
 */
export const documentSources = [
  "asset",
  "parent",
  "asset_type",
  "location",
] as const;
export type DocumentSource = (typeof documentSources)[number];

/** A document's owner record: an asset type's documents belong to the organisation. */
export interface DocumentOwner<K extends DocumentOwnerKind = DocumentOwnerKind>
  extends NameBy {
  kind: K;
  id: string;
  name: string;
  code?: string;
  name_message_key?: string;
}

/** A nameplate capture chooses this preset; a document title entered by hand never does. */
export function nameplateUploadTarget(assetId: string) {
  return {
    kind: "new",
    owner: { kind: "asset", id: assetId },
    title: englishRecordText("session.records.nameplatePhoto"),
    title_preset: "nameplate_photo",
  } as const;
}

/** A verified version of a document. */
export interface DocumentFile {
  id: string;
  number: number;
  file_name: string;
  mime_type: string;
  byte_size: number;
  verified_at: string;
  created_by_name: string;
  /** Lower-case hex SHA-256 of the parts' SHA-256s, the upload contract's. */
  digest: string;
  /** The size of the parts the digest was taken over. */
  part_size: number;
  /** A PM's safety text as an import brought it in, by Hum's own record of the import (#1484). */
  imported_text?: true;
}

/** One row of a documents list. */
export interface DocumentSummary {
  id: string;
  title: string;
  title_message_key?: string;
  owner: DocumentOwner;
  newest: DocumentFile;
  /** Open "Needs update" notes; null for someone who may not change the document. */
  open_notes: number | null;
  archived_at: string | null;
  /** A planner marked it to keep on the phones of people assigned to its asset's work (Doc rule 7). */
  keep_on_phones: boolean;
}

export interface DocumentGroup {
  source: DocumentSource;
  documents: DocumentSummary[];
}

/** What a person may do with the documents of one owner (Doc rule 4). */
export interface DocumentPowers {
  open: boolean;
  /** Add, replace (a new version) and archive. */
  edit: boolean;
  /** Mark "Needs update" with a note. */
  note: boolean;
  /** Approve a safety procedure's version (Doc rule 6). */
  approve: boolean;
  /** Move a work order to another version of its instruction before work starts (Doc rule 5). */
  use_version: boolean;
  /** Mark a technical document "Keep on phones" (Doc rule 7). */
  keep_on_phones: boolean;
}

/** `GET /api/assets/:id/documents`: the asset's documents in source order. */
export interface AssetDocuments {
  groups: DocumentGroup[];
  count: number;
  /** For the asset's own documents. */
  powers: DocumentPowers;
  max_file_bytes: number;
}

/** PM state observed after reading its instructions or approving a replacement. */
export interface PmStatusReceipt {
  id: string;
  site_id: string;
  install_id: string;
  version: number;
  switched_off: boolean;
}

/** `GET /api/locations/:id/documents`, `/api/asset-types/:id/documents`, `/api/pms/:id/documents`, `/api/parts/:id/documents`. */
export interface OwnerDocuments<
  K extends "location" | "asset_type" | "pm" | "part" =
    | "location"
    | "asset_type",
> {
  owner: DocumentOwner<K>;
  documents: DocumentSummary[];
  /** A PM's work instructions, as its next work order issues them. */
  instructions?: InstructionRow[];
  pm_status?: PmStatusReceipt;
  powers: DocumentPowers;
  max_file_bytes: number;
}

export interface DocumentNote {
  id: string;
  note: string;
  /** The version its author looked at. */
  version_number: number;
  created_at: string;
  created_by_name: string;
}

/** `GET /api/documents/:id`. */
export interface DocumentDetail {
  pm_status?: PmStatusReceipt;
  id: string;
  title: string;
  title_message_key?: string;
  owner: DocumentOwner;
  archived_at: string | null;
  /** Verified versions, newest first. */
  versions: DocumentFile[];
  /** Open notes, for someone who may change the document; otherwise empty. */
  notes: DocumentNote[];
  powers: DocumentPowers;
  max_file_bytes: number;
  /** Whether a planner marked this technical document to keep on phones (Doc rule 7). */
  keep_on_phones?: boolean;
}

/** Documents rule 7: whether a technical document is kept on phones offline or opens online only. */
export type PhoneAvailability = "kept_on_phones" | "online_only";

export function phoneAvailabilityOf(doc: {
  keep_on_phones: boolean;
  archived_at?: string | null;
}): PhoneAvailability {
  return doc.keep_on_phones && !doc.archived_at
    ? "kept_on_phones"
    : "online_only";
}

/** What a create or new version sends about its file. */
export interface DocumentFileInput {
  /** Made by the client: the same request again answers the same version. */
  version_id: string;
  file_name: string;
  mime_type: string;
  byte_size: number;
  part_size: number;
  part_count: number;
  digest: string;
}

/** `POST /api/documents` and `POST /api/documents/:id/versions` answer the version to upload. */
export interface DocumentUpload {
  document_id: string;
  version_id: string;
  part_size: number;
  part_count: number;
}

/**
 * Doc rule 4. An asset or location document follows the person's roles at
 * its site (`held`: those roles and their company role). An asset type's
 * document serves the whole organisation (`held`: every role they hold at
 * any site, and their company role): anyone who reads any site opens it,
 * anyone who may mark a document anywhere notes it, and only a document
 * role held at company level changes it (product lead, 2026-12-05). The
 * same company rule holds for Keep on phones, the Planner's. Approving and
 * Use vN are for a work order's instructions, so only at a site.
 */
export function documentPowers(
  scope: "site" | "organisation",
  held: readonly Role[],
  company: Role | null,
): DocumentPowers {
  const any = (action: Parameters<typeof can>[1]) =>
    held.some((role) => can(role, action));
  const changes = (action: Parameters<typeof can>[1]) =>
    scope === "site" ? any(action) : company !== null && can(company, action);
  return {
    open: any("readSiteRecords"),
    edit: changes("editDocuments"),
    note: any("markDocumentNeedsUpdate"),
    approve: scope === "site" && any("approveSafetyProcedure"),
    use_version: scope === "site" && any("planWorkOrders"),
    keep_on_phones: changes("planWorkOrders"),
  };
}

export function documentScopeOf(
  kind: DocumentOwnerKind,
): "site" | "organisation" {
  return kind === "asset_type" ? "organisation" : "site";
}

/** The same powers on a client, from its session: the current site, or every site for an asset type. */
export function documentPowersIn(
  session: Session,
  kind: DocumentOwnerKind,
): DocumentPowers {
  const scope = documentScopeOf(kind);
  const held =
    scope === "site"
      ? (session.rolesAt[session.currentSiteCode] ?? [])
      : Object.values(session.rolesAt).flat();
  const all = session.companyRole ? [...held, session.companyRole] : held;
  return documentPowers(scope, all, session.companyRole);
}

export interface Named {
  id: string;
  name: string;
}

/** An asset's places documents come from. */
export interface AssetDocumentChain {
  asset: Named;
  /** Nearest first. */
  parents: readonly Named[];
  type: Named | null;
  location: Named;
}

/** A work order's places technical documents come from: its asset's, or its location's alone. */
export type DocumentChain =
  | AssetDocumentChain
  | { asset: null; parents: readonly []; type: null; location: Named };

/**
 * An asset's documents in source order (DESIGN.md "Work order and source
 * order"): one group per source that has any, one row per document even
 * when reached twice (nearest source first), archived ones left out. Rows
 * keep their given order within an owner.
 */
export function groupAssetDocuments(
  chain: DocumentChain,
  documents: readonly DocumentSummary[],
): { groups: DocumentGroup[]; count: number } {
  const owners: Record<DocumentSource, Array<[DocumentOwnerKind, string]>> = {
    asset: chain.asset ? [["asset", chain.asset.id]] : [],
    parent: chain.parents.map((p) => ["asset", p.id]),
    asset_type: chain.type ? [["asset_type", chain.type.id]] : [],
    location: [["location", chain.location.id]],
  };
  const seen = new Set<string>();
  const groups: DocumentGroup[] = [];
  for (const source of documentSources) {
    const rows: DocumentSummary[] = [];
    for (const [kind, id] of owners[source])
      for (const d of documents)
        if (
          d.owner.kind === kind &&
          d.owner.id === id &&
          d.archived_at === null &&
          !seen.has(d.id)
        ) {
          seen.add(d.id);
          rows.push(d);
        }
    if (rows.length > 0) groups.push({ source, documents: rows });
  }
  return { groups, count: seen.size };
}

/** File types Hum shows inside its own viewer (Doc rule 3); anything else downloads. */
export const VIEWABLE_DOCUMENT_TYPES = {
  "application/pdf": "pdf",
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/gif": "image",
} as const satisfies Record<string, "pdf" | "image">;

export type DocumentView = "pdf" | "image" | "download";

export function documentViewOf(mimeType: string): DocumentView {
  return (
    (VIEWABLE_DOCUMENT_TYPES as Record<string, "pdf" | "image">)[
      mimeType.toLowerCase()
    ] ?? "download"
  );
}

/**
 * How Hum's viewer shows a version: a PM's imported safety text opens word
 * for word, and any other text file still downloads.
 */
export function fileViewOf(file: {
  mime_type: string;
  imported_text?: boolean;
}): DocumentView | "text" {
  return file.imported_text && file.mime_type === "text/plain"
    ? "text"
    : documentViewOf(file.mime_type);
}

/** Imported safety text with every character kept, or an error when its bytes aren't UTF-8. */
export function importedTextOf(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

/** `PDF`, `PNG`, `XLSX`: the file's extension, else its type's subtype. */
export function fileTypeLabel(fileName: string, mimeType: string): string {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(fileName)?.[1];
  if (ext) return ext.toUpperCase();
  const sub = mimeType.split("/")[1] ?? "";
  return (
    sub.split(/[.+-]/).pop() || t("session.documents.fileTypeLabel")
  ).toUpperCase();
}

/** The word a provenance line starts with. */
export const DOCUMENT_SOURCE_LABELS: Record<DocumentSource, string> =
  perLanguage(() => ({
    asset: t("session.documents.DOCUMENT_SOURCE_LABELS.asset"),
    parent: t("session.documents.DOCUMENT_SOURCE_LABELS.parent"),
    asset_type: t("session.documents.DOCUMENT_SOURCE_LABELS.asset_type"),
    location: t("session.documents.DOCUMENT_SOURCE_LABELS.location"),
  }));

/** `Parent asset · Main Conveyor C-3 · PDF · v4 · 3.1 MB`. */
export function documentProvenance(
  document: DocumentSummary,
  source: DocumentSource,
): string {
  const file = document.newest;
  return [
    DOCUMENT_SOURCE_LABELS[source],
    document.owner.name,
    fileTypeLabel(file.file_name, file.mime_type),
    `v${file.number}`,
    fileSizeText(file.byte_size),
  ].join(" · ");
}

/** `PDF · v7 · 2.8 MB`. */
export function documentFileLine(file: DocumentFile): string {
  return [
    fileTypeLabel(file.file_name, file.mime_type),
    `v${file.number}`,
    fileSizeText(file.byte_size),
  ].join(" · ");
}

/** Use only the file this person can see. Instructions stay outside this search. */
export function technicalFileMatches(
  query: string,
  title: string,
  owner: Pick<DocumentOwner, "name" | "code"> | null,
  file: Pick<DocumentFile, "file_name">,
): boolean {
  return (
    !query.trim() ||
    [title, owner?.name, owner?.code, file.file_name].some(
      (value) => value && containsRecordText(value, query),
    )
  );
}

export const MAX_DOCUMENT_TITLE = 200;
export const MAX_DOCUMENT_NOTE = 1000;

export type DocumentTextProblem = "required" | "too_long";

/** A title or note's problem, judged on its trimmed text. */
export function documentTextProblem(
  text: string,
  max: number,
): DocumentTextProblem | null {
  const trimmed = text.trim();
  if (trimmed === "") return "required";
  return trimmed.length > max ? "too_long" : null;
}

/** `drive-end_bearing-v8.pdf` → `Drive end bearing v8`: a starting title. */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]{1,8}$/i, "");
  const words = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const title = words.charAt(0).toUpperCase() + words.slice(1);
  return title.slice(0, MAX_DOCUMENT_TITLE).trim();
}

/** The refusals a document write or part upload can answer. */
export const DOCUMENT_REFUSALS = [
  "file_too_large",
  "document_owner_missing",
  "document_unknown",
  "document_archived",
  "document_fixed",
  "document_kept",
  "document_version_unknown",
  "document_version_fixed",
  "document_parts_missing",
  "document_digest_mismatch",
  "document_note_fixed",
  "document_part_fixed",
  "part_out_of_range",
  "part_size_wrong",
  "part_hash_wrong",
  "part_mismatch",
  "work_order_locked",
  "work_order_started",
  "document_not_technical",
  "document_not_safety",
  "document_version_unverified",
  "document_version_unapproved",
  "document_approval_role_refused",
  "document_approval_needs_person",
  "document_version_not_waiting",
  "document_not_approvable",
] as const;
export type DocumentRefusal = (typeof DOCUMENT_REFUSALS)[number];

export function isDocumentRefusal(value: unknown): value is DocumentRefusal {
  return (DOCUMENT_REFUSALS as readonly unknown[]).includes(value);
}

export type DocumentError =
  | { error: "not_found" }
  | { error: "not_allowed" }
  | { error: "bad_request" }
  | { error: "version_taken" }
  | { error: "note_taken" }
  /** Use vN: the issued version isn't the one the Planner saw. */
  | { error: "work_order_changed" }
  /** Use vN after work started: the work order keeps `issued_number`. */
  | { error: "work_order_started"; issued_number: number }
  | {
      error: "invalid";
      field: "title" | "note";
      problem: DocumentTextProblem;
    }
  /** `file_too_large` before any write carries the live cap (Doc rule 9). */
  | { error: DocumentRefusal; max_file_bytes?: number };
