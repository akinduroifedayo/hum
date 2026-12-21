import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { Units } from "./auth.ts";
import { isObject, SessionViewError, str } from "./parse.ts";
import { can } from "./roles.ts";
import type { Session } from "./sample-session.ts";

export function containsRecordText(text: string, query: string): boolean {
  const value = text.toLocaleLowerCase();
  const needle = query.trim().toLocaleLowerCase();
  if (value.includes(needle)) return true;
  if (!/\d/.test(needle)) return false;
  const compact = (s: string) => s.replace(/[-\u2010\u2011\s]+(?=\d)/g, "");
  return compact(value).includes(compact(needle));
}

export const labelKinds = ["asset", "location", "part"] as const;
export type LabelKind = (typeof labelKinds)[number];

/** One record a label points at: its table and its permanent id. */
export interface LabelRef {
  kind: LabelKind;
  /** The record's UUID, lower case. */
  id: string;
}

/**
 * What a label prints. `code` is null only for a record a phone made with no
 * signal that hasn't uploaded yet: only the server gives codes.
 */
export interface LabelRecord extends LabelRef {
  name: string;
  code: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const PREFIX: Record<LabelKind, string> = {
  asset: "a",
  location: "l",
  part: "p",
};
const TOKEN = /^([alp])([A-Za-z0-9_-]{22})$/;

export function isLabelKind(value: unknown): value is LabelKind {
  return (labelKinds as readonly unknown[]).includes(value);
}

export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * The opaque part of a label's link: the kind's letter, then the record's
 * UUID as 22 base64url characters. It comes from the id alone, so a phone
 * can print a label before the record uploads, and renaming, recoding or
 * moving the record never changes it. The letter keeps the same UUID in two
 * tables from ever sharing a link.
 */
export function labelToken(ref: LabelRef): string {
  const hex = ref.id.replaceAll("-", "");
  let bits = "";
  for (const digit of hex)
    bits += parseInt(digit, 16).toString(2).padStart(4, "0");
  bits += "0000";
  let out = PREFIX[ref.kind];
  for (let i = 0; i < bits.length; i += 6)
    out += B64[parseInt(bits.slice(i, i + 6), 2)];
  return out;
}

/** The record a token names, or null for anything `labelToken` never makes. */
export function parseLabelToken(token: string): LabelRef | null {
  const match = TOKEN.exec(token);
  if (!match) return null;
  const [, letter = "", body = ""] = match;
  let bits = "";
  for (const char of body)
    bits += B64.indexOf(char).toString(2).padStart(6, "0");
  // 22 characters carry 132 bits; the last 4 are always zero.
  if (!bits.endsWith("0000")) return null;
  let hex = "";
  for (let i = 0; i < 128; i += 4)
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return {
    kind: letter === "a" ? "asset" : letter === "l" ? "location" : "part",
    id,
  };
}

export const LABEL_PATH_PREFIX = "/q/";

/** `<server>/q/<token>`: what the QR code holds. `server` has no trailing slash. */
export function labelLink(server: string, ref: LabelRef): string {
  return `${server}${LABEL_PATH_PREFIX}${labelToken(ref)}`;
}

/** The record named by a path like `/q/<token>`, or null. */
export function labelFromPath(path: string): LabelRef | null {
  if (!path.startsWith(LABEL_PATH_PREFIX)) return null;
  return parseLabelToken(path.slice(LABEL_PATH_PREFIX.length));
}

const ADDRESS = /^(https?):\/\/([^/?#\\@]+)(\/[^?#\\]*)?$/i;

function canonicalAddress(text: string): string | null {
  const match = ADDRESS.exec(text);
  if (!match) return null;
  const [, scheme = "", host = "", path = ""] = match;
  return `${scheme.toLowerCase()}://${host.toLowerCase()}${path}`;
}

/**
 * The record a scanned QR code names, only when it is exactly
 * `<server>/q/<token>` for this Hum server: same scheme, host and path, no
 * query or fragment. Anything else is not a Hum label, and is never fetched
 * or opened.
 */
export function readScannedLabel(
  scanned: string,
  server: string,
): LabelRef | null {
  const address = canonicalAddress(scanned.trim());
  const base = canonicalAddress(server.replace(/\/+$/, ""));
  if (!address || !base || !address.startsWith(base)) return null;
  return labelFromPath(address.slice(base.length));
}

// Codes ---------------------------------------------------------------------

/** Short enough that a code prints whole at its fixed size on the small sticker. */
export const MAX_CODE_LENGTH = 12;

/**
 * Why an edited code can't be saved. `reserved`: it looks like a code Hum
 * gives the other kind (`LOC-0012` on an asset, `AST-0304` on a location),
 * so the server's next code could collide with it.
 */
export type CodeProblem = "blank" | "too_long" | "characters" | "reserved";

const CODE_PROBLEMS: readonly CodeProblem[] = [
  "blank",
  "too_long",
  "characters",
  "reserved",
];

export function isCodeProblem(value: unknown): value is CodeProblem {
  return (CODE_PROBLEMS as readonly unknown[]).includes(value);
}

/** How codes are stored and matched: trimmed and upper case. */
export function normaliseCode(input: string): string {
  return input.trim().toUpperCase();
}

const CODE = /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/;
const AUTO: Record<LabelKind, RegExp> = {
  asset: /^(LOC|PRT)-[0-9]+$/,
  location: /^(AST|PRT)-[0-9]+$/,
  part: /^(AST|LOC)-[0-9]+$/,
};

/** The database's rule for an edited code, checked on a normalised code. */
export function codeProblem(kind: LabelKind, code: string): CodeProblem | null {
  if (code === "") return "blank";
  if (code.length > MAX_CODE_LENGTH) return "too_long";
  if (!CODE.test(code)) return "characters";
  if (AUTO[kind].test(code)) return "reserved";
  return null;
}

export const CODE_MESSAGES: Record<CodeProblem | "code_taken", string> =
  perLanguage(() => ({
    blank: t("session.labels.CODE_MESSAGES.blank"),
    too_long: t("session.labels.CODE_MESSAGES.too_long", { MAX_CODE_LENGTH }),
    characters: t("session.labels.CODE_MESSAGES.characters"),
    reserved: t("session.labels.CODE_MESSAGES.reserved"),
    code_taken: t("session.labels.CODE_MESSAGES.code_taken"),
  }));

// Print options ---------------------------------------------------------------

/** Small sticker 25×50 mm, standard label 50×75 mm, office sheet of 10. */
export const labelSizes = ["small", "standard", "sheet"] as const;
export type LabelSize = (typeof labelSizes)[number];

/** The office sheet's die-cut stock: Avery 5163 (US Letter) or L7173 (A4). */
export const labelStocks = ["avery_5163", "avery_l7173"] as const;
export type LabelStock = (typeof labelStocks)[number];

export interface LabelOptions {
  size: LabelSize;
  /** The office sheet's stock; ignored for the two thermal sizes. */
  stock: LabelStock;
  /** Dashed cut guides for plain paper; office sheet only, off by default. */
  cut_guides: boolean;
}

/** US units default to 5163 on Letter, metric to L7173 on A4. */
export function defaultStock(units: Units): LabelStock {
  return units === "metric" ? "avery_l7173" : "avery_5163";
}

export function defaultLabelOptions(units: Units): LabelOptions {
  return { size: "standard", stock: defaultStock(units), cut_guides: false };
}

/** How a PDF left Hum. Never a claim the printer printed it. */
export const labelHandoffs = ["print", "download", "share"] as const;
export type LabelHandoff = (typeof labelHandoffs)[number];

export interface LabelEntry extends LabelRef {
  copies: number;
}

export const MAX_LABEL_COPIES = 99;
export const MAX_LABEL_ENTRIES = 2000;
export const MAX_LABELS = 5000;

export function labelCount(entries: readonly { copies: number }[]): number {
  return entries.reduce((n, e) => n + e.copies, 0);
}

/** Labels per page: one for each thermal size, ten on an office sheet. */
export function labelsPerPage(size: LabelSize): number {
  return size === "sheet" ? 10 : 1;
}

export function pageCount(size: LabelSize, labels: number): number {
  return Math.ceil(labels / labelsPerPage(size));
}

/**
 * `POST /api/sites/:siteId/labels`: the web's print. The server checks the
 * person may print at the site, finds every record there, makes the PDF and
 * records the print in one step.
 */
export interface LabelPrintRequest {
  entries: LabelEntry[];
  options: LabelOptions;
  handoff: Exclude<LabelHandoff, "share">;
}

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown,
): value is T {
  return (list as readonly unknown[]).includes(value);
}

function readEntries(value: unknown): LabelEntry[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.length > MAX_LABEL_ENTRIES) return null;
  const seen = new Set<string>();
  const entries: LabelEntry[] = [];
  for (const raw of value) {
    if (!isObject(raw)) return null;
    const { kind, id, copies } = raw;
    if (!isLabelKind(kind) || typeof id !== "string") return null;
    const lower = id.toLowerCase();
    if (!UUID.test(lower)) return null;
    if (
      typeof copies !== "number" ||
      !Number.isInteger(copies) ||
      copies < 1 ||
      copies > MAX_LABEL_COPIES
    )
      return null;
    const key = `${kind}:${lower}`;
    if (seen.has(key)) return null;
    seen.add(key);
    entries.push({ kind, id: lower, copies });
  }
  return labelCount(entries) <= MAX_LABELS ? entries : null;
}

/** Reads a print request, or null when any part of it is out of bounds. */
export function parseLabelPrintRequest(
  body: unknown,
): LabelPrintRequest | null {
  if (!isObject(body) || !isObject(body.options)) return null;
  const { size, stock, cut_guides } = body.options;
  if (!oneOf(labelSizes, size) || !oneOf(labelStocks, stock)) return null;
  if (typeof cut_guides !== "boolean") return null;
  if (body.handoff !== "print" && body.handoff !== "download") return null;
  const entries = readEntries(body.entries);
  if (!entries) return null;
  return {
    entries,
    options: { size, stock, cut_guides },
    handoff: body.handoff,
  };
}

/** The `error` of a 4xx answer from the labels API. */
export type LabelError =
  | { error: "bad_request" }
  /** No role at the site may print labels: the whole batch is refused. */
  | { error: "role_refused" }
  | { error: "not_found" }
  /** Records no longer live at the site; nothing printed. Only the refs sent. */
  | { error: "labels_missing"; missing: LabelRef[] }
  | { error: "signed_out" }
  | { error: "session_ended" };

export function parseLabelError(body: unknown): LabelError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "bad_request":
    case "role_refused":
    case "not_found":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "labels_missing": {
      if (!Array.isArray(body.missing)) return null;
      const missing = body.missing.flatMap((m) =>
        isObject(m) && isLabelKind(m.kind) && isRecordId(m.id)
          ? [{ kind: m.kind, id: m.id }]
          : [],
      );
      return { error: "labels_missing", missing };
    }
    default:
      return null;
  }
}

// Lookups ----------------------------------------------------------------------

/**
 * `GET /api/labels/:token`. `found`: the person may read the record's site.
 * `no_access`: it is at a site of their organisation they can't read, and
 * nothing more is said. `unknown`: no live record Hum knows of, the same for
 * a label not uploaded yet, a refused one, a removed one or another
 * organisation's.
 */
export type LabelLookup =
  | {
      outcome: "found";
      site_id: string;
      record: LabelRecord & { code: string };
    }
  | { outcome: "no_access" }
  | { outcome: "unknown" };

export function parseLabelLookup(body: unknown): LabelLookup {
  if (!isObject(body)) throw new SessionViewError("lookup is not an object");
  switch (body.outcome) {
    case "no_access":
    case "unknown":
      return { outcome: body.outcome };
    case "found": {
      const record = body.record;
      if (!isObject(record) || !isLabelKind(record.kind))
        throw new SessionViewError("lookup.record is not a record");
      return {
        outcome: "found",
        site_id: str(body.site_id, "lookup.site_id"),
        record: {
          kind: record.kind,
          id: str(record.id, "lookup.record.id"),
          name: str(record.name, "lookup.record.name"),
          code: str(record.code, "lookup.record.code"),
        },
      };
    }
    default:
      throw new SessionViewError("lookup.outcome is not one we know");
  }
}

/**
 * What a scan or a typed code comes to on a signed-in screen.
 * - `open`: the record is at the open site; open it.
 * - `switch`: at another site the person may open; offer to switch.
 * - `no_access`: at a site they don't belong to; say nothing more.
 * - `unknown`: Hum doesn't know this label yet.
 * - `offline_miss`: no connection and nothing saved on this device.
 * - `not_hum`: not a label of this Hum server.
 */
export type LabelScanOutcome =
  | { outcome: "open"; record: LabelRecord }
  | { outcome: "switch"; site_id: string; record: LabelRecord }
  | { outcome: "no_access" }
  | { outcome: "unknown" }
  | { outcome: "offline_miss" }
  | { outcome: "not_hum"; text: string };

/**
 * Whether the session's roles let the person read records at the site now.
 * A phone checks this before it shows anything saved for that site.
 */
export function mayReadSite(session: Session, siteId: string): boolean {
  const site = session.sites.find((s) => s.id === siteId);
  return (
    site !== undefined &&
    (session.rolesAt[site.code] ?? []).some((r) => can(r, "readSiteRecords"))
  );
}

/** Where a found record sits relative to the open site. */
export function scanOutcomeFor(
  found: { site_id: string; record: LabelRecord },
  openSite: string | null,
  mayOpen: (siteId: string) => boolean,
): LabelScanOutcome {
  if (!mayOpen(found.site_id)) return { outcome: "no_access" };
  return found.site_id === openSite
    ? { outcome: "open", record: found.record }
    : { outcome: "switch", site_id: found.site_id, record: found.record };
}

// Choosing records ------------------------------------------------------------

/** What `labelRecordsUnder` needs of a site's asset tree (`buildAssetTree`). */
interface LabelTree {
  locations: {
    get(
      id: string,
    ): { id: string; name: string; code: string | null } | undefined;
    children(
      parentId: string | null,
    ): readonly { id: string; name: string; code: string | null }[];
  };
  roots(
    locationId: string,
  ): readonly { id: string; name: string; code: string | null }[];
  children(
    assetId: string,
  ): readonly { id: string; name: string; code: string | null }[];
}

/**
 * The location (none for the whole site) and everything inside it, in tree
 * order: each location, its assets with their child assets, then the
 * locations inside it. What `Include child assets & locations` adds.
 */
export function labelRecordsUnder(
  tree: LabelTree,
  locationId: string | null,
): LabelRecord[] {
  const out: LabelRecord[] = [];
  const asset = (a: { id: string; name: string; code: string | null }) => {
    out.push({ kind: "asset", id: a.id, name: a.name, code: a.code });
    for (const child of tree.children(a.id)) asset(child);
  };
  const location = (id: string) => {
    const row = tree.locations.get(id);
    if (!row) return;
    out.push({ kind: "location", id: row.id, name: row.name, code: row.code });
    for (const a of tree.roots(id)) asset(a);
    for (const child of tree.locations.children(id)) location(child.id);
  };
  if (locationId === null)
    for (const top of tree.locations.children(null)) location(top.id);
  else location(locationId);
  return out;
}

export function labelKey(ref: LabelRef): string {
  return `${ref.kind}:${ref.id}`;
}

/** What a server lookup comes to for this session at the open site. */
export function labelLookupOutcome(
  lookup: LabelLookup,
  session: Session,
  openSiteId: string,
): LabelScanOutcome {
  if (lookup.outcome !== "found") return { outcome: lookup.outcome };
  return scanOutcomeFor(lookup, openSiteId, (site) =>
    mayReadSite(session, site),
  );
}
