import { t } from "@hum/i18n/session";
import type { AssetFieldValue, AssetValues } from "./asset-types.ts";
import { isObject, SessionViewError, str } from "./parse.ts";

/**
 * A new asset from a nameplate photo (#178, AI rules 1, 4 and 6). Hum returns
 * what it read as a `NameplateReading`; the asset create supplies it,
 * and Hum works out each field's decision itself from the reading and the
 * values the person confirmed (`nameplateLedger`).
 */

/** The plate text fields Hum reads, in the order it numbers them. */
export const nameplateTextKeys = ["make", "model", "serial_number"] as const;
export type NameplateTextKey = (typeof nameplateTextKeys)[number];

/**
 * A field Hum may read: the proposed asset type, a plate text field, or one
 * of the type's extra fields by id.
 */
export type NameplateKey = "asset_type" | NameplateTextKey | `field:${string}`;

export const unreadableReasons = [
  "out_of_focus",
  "glare",
  "no_plate",
  "cut_off",
] as const;
export type UnreadableReason = (typeof unreadableReasons)[number];

export const notReadReasons = [
  "glare",
  "out_of_focus",
  "cut_off",
  "worn",
  "covered",
] as const;
export type NotReadReason = (typeof notReadReasons)[number];

/** Where on the photo, each a fraction of its width or height. */
export interface NameplateBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A value Hum read, in the form the asset stores it: text, a number, yes or
 * no, a Choice option id, or the asset type's id. `n` is the number the
 * `AI · N` chip and the photo box share; the asset type has no box.
 */
export interface NameplateReadField {
  n: number;
  key: NameplateKey;
  value: AssetFieldValue;
  box: NameplateBox | null;
}

export interface NameplateNotRead {
  n: number;
  key: NameplateKey;
  reason: NotReadReason;
  box: NameplateBox | null;
}

export type NameplateResult =
  | { outcome: "unreadable"; reason: UnreadableReason }
  | {
      outcome: "read";
      fields: NameplateReadField[];
      not_read: NameplateNotRead[];
      /** Plate text with no field to hold it; never added to the asset. */
      also_on_plate: string[];
    };

/** `POST /api/sites/:siteId/nameplate-reads` answers `201 { reading }`. */
export interface NameplateReading {
  /** Opaque signed draft returned to Hum only on asset creation. */
  id: string;
  site_id: string;
  /** ISO 8601. */
  created_at: string;
  result: NameplateResult;
}

/** `GET /api/sites/:siteId/nameplate-reads/availability`. Off, unavailable and feature off all answer false. */
export interface NameplateAvailability {
  reading: boolean;
}

export type NameplateError =
  | { error: "bad_request" }
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "signed_out" }
  | { error: "session_ended" }
  /** AI is off, unavailable or the feature is off at the site. */
  | { error: "ai_off" }
  /** The provider was unreachable or its answer wasn't one Hum takes. Nothing is stored. */
  | { error: "read_failed" }
  /** Not a base64 JPEG. The client converts PNG and HEIC first. */
  | { error: "photo_invalid" }
  | { error: "photo_too_large" };

/** The base64 length of the largest photo Hum sends to read: about 1 MB of JPEG. */
export const MAX_NAMEPLATE_PHOTO_CHARS = 1_500_000;

/** `nameplate` on an asset create: the signed reading and whether the person cleared it. */
export interface NameplateInput {
  reading_id: string;
  cleared: boolean;
}

export const MAX_NAMEPLATE_PROOF_CHARS = 1_500_000;

export function parseNameplateInput(value: unknown): NameplateInput | null {
  if (
    !isObject(value) ||
    Object.keys(value).sort().join() !== "cleared,reading_id" ||
    typeof value.reading_id !== "string" ||
    value.reading_id.length > MAX_NAMEPLATE_PROOF_CHARS ||
    !value.reading_id.includes(".") ||
    typeof value.cleared !== "boolean"
  )
    return null;
  return { reading_id: value.reading_id, cleared: value.cleared };
}

/**
 * What became of one field Hum read or tried to: `confirmed` as read,
 * `edited`, `cleared` with Clear what Hum read, or, for a field Hum couldn't
 * read, `typed` by the person or `left_empty`.
 */
export type NameplateDecision =
  | "confirmed"
  | "edited"
  | "cleared"
  | "typed"
  | "left_empty";

export interface NameplateLedgerField {
  key: NameplateKey;
  /** What Hum read, in the asset's stored form; null when it couldn't read it. */
  read: AssetFieldValue | null;
  decision: NameplateDecision;
}

/** `asset.nameplate_ai`: which fields Hum drafted (AI rule 6). It never changes. */
export interface NameplateLedger {
  reading_id: string;
  fields: NameplateLedgerField[];
}

/** The values an asset was added with, as stored. */
export interface NameplateFinal {
  asset_type_id: string | null;
  make: string | null;
  model: string | null;
  serial_number: string | null;
  field_values: AssetValues;
}

export function nameplateFieldId(key: NameplateKey): string | null {
  return key.startsWith("field:") ? key.slice("field:".length) : null;
}

function finalValue(
  final: NameplateFinal,
  key: NameplateKey,
): AssetFieldValue | null {
  const fieldId = nameplateFieldId(key);
  if (fieldId !== null) return final.field_values[fieldId] ?? null;
  if (key === "asset_type") return final.asset_type_id;
  return final[key as NameplateTextKey];
}

/** Each field's decision, in the reading's order; derived only from what Hum stored and what was saved. */
export function nameplateLedger(
  result: NameplateResult,
  final: NameplateFinal,
  cleared: boolean,
): NameplateLedgerField[] {
  if (result.outcome === "unreadable") return [];
  const read = result.fields.map((f) => ({
    n: f.n,
    key: f.key,
    read: f.value,
    decision: cleared
      ? ("cleared" as const)
      : finalValue(final, f.key) === f.value
        ? ("confirmed" as const)
        : ("edited" as const),
  }));
  const notRead = result.not_read.map((f) => ({
    n: f.n,
    key: f.key,
    read: null,
    decision:
      finalValue(final, f.key) === null
        ? ("left_empty" as const)
        : ("typed" as const),
  }));
  return [...read, ...notRead]
    .sort((a, b) => a.n - b.n)
    .map(({ key, read, decision }) => ({ key, read, decision }));
}

function counts(fields: readonly NameplateLedgerField[]) {
  const of = (d: NameplateDecision) =>
    fields.filter((f) => f.decision === d).length;
  const confirmed = of("confirmed");
  const edited = of("edited");
  const cleared = of("cleared");
  const typed = of("typed");
  return {
    read: confirmed + edited + cleared,
    notRead: typed + of("left_empty"),
    confirmed,
    edited,
    cleared,
    typed,
  };
}

/** Hum read at least one field: the add's change name is `Added from a nameplate photo`. */
export function nameplateWasRead(
  fields: readonly NameplateLedgerField[],
): boolean {
  return counts(fields).read > 0;
}

function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return t("session.nameplate.listed", {
    join: parts.slice(0, -1).join(", "),
    at: String(parts.at(-1)),
  });
}

/**
 * The audit entry's AI line (DESIGN.md, New Asset from Nameplate Photo,
 * Audit): counts in a fixed order, zero parts left out. Null when Hum read
 * nothing. `firstName` is the person who confirmed; Hum is never the actor.
 */
export function nameplateAiLine(
  fields: readonly NameplateLedgerField[],
  firstName: string,
): string | null {
  const c = counts(fields);
  if (c.read === 0) return null;
  const hum = t("session.nameplate.nameplateAiLine.hum.2", {
    read: c.read,
    value: c.read === 1 ? "field" : "fields",
    value2:
      c.notRead > 0
        ? t("session.nameplate.nameplateAiLine.hum", { notRead: c.notRead })
        : "",
  });
  if (c.cleared > 0)
    return `${hum} ${firstName} cleared them and typed the values.`;
  if (c.confirmed === c.read && c.typed === 0)
    return `${hum} ${firstName} confirmed ${c.read === 1 ? "it" : t("session.nameplate.nameplateAiLine", { read: c.read })} as read.`;
  const parts = [
    c.confirmed > 0
      ? t("session.nameplate.nameplateAiLine.parts", { confirmed: c.confirmed })
      : null,
    c.edited > 0
      ? t("session.nameplate.nameplateAiLine.parts.2", { edited: c.edited })
      : null,
    c.typed > 0
      ? t("session.nameplate.nameplateAiLine.parts.3", { typed: c.typed })
      : null,
  ].filter((p) => p !== null);
  return `${hum} ${firstName} ${listed(parts)}.`;
}

/** The ledger row's `Before → After` text: `Hum read 8 · confirmed 7 · edited 1`. Null when Hum read nothing. */
export function nameplateAiSummary(
  fields: readonly NameplateLedgerField[],
): string | null {
  const c = counts(fields);
  if (c.read === 0) return null;
  return [
    t("session.nameplate.nameplateAiSummary", { read: c.read }),
    c.notRead > 0
      ? t("session.nameplate.nameplateAiSummary.2", { notRead: c.notRead })
      : null,
    c.confirmed > 0
      ? t("session.nameplate.nameplateAiSummary.3", { confirmed: c.confirmed })
      : null,
    c.edited > 0
      ? t("session.nameplate.nameplateAiSummary.4", { edited: c.edited })
      : null,
    c.cleared > 0
      ? t("session.nameplate.nameplateAiSummary.5", { cleared: c.cleared })
      : null,
    c.typed > 0
      ? t("session.nameplate.nameplateAiSummary.6", { typed: c.typed })
      : null,
  ]
    .filter((p) => p !== null)
    .join(" · ");
}

/** The name the AI line uses: the first word of the person's name. */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

const KEY = /^(?:asset_type|make|model|serial_number|field:[0-9a-f-]{36})$/;

export function isNameplateKey(value: unknown): value is NameplateKey {
  return typeof value === "string" && KEY.test(value);
}

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown,
  path: string,
): T {
  if (!(list as readonly unknown[]).includes(value))
    throw new SessionViewError(`${path} is unknown`);
  return value as T;
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1)
    throw new SessionViewError(`${path} is not a field number`);
  return value;
}

function key(value: unknown, path: string): NameplateKey {
  if (!isNameplateKey(value))
    throw new SessionViewError(`${path} is not a field`);
  return value;
}

function box(value: unknown, path: string): NameplateBox | null {
  if (value === null) return null;
  if (!isObject(value)) throw new SessionViewError(`${path} is not a box`);
  const part = (v: unknown, p: string) => {
    if (typeof v !== "number" || !(v >= 0 && v <= 1))
      throw new SessionViewError(`${path}.${p} is not between 0 and 1`);
    return v;
  };
  return {
    x: part(value.x, "x"),
    y: part(value.y, "y"),
    w: part(value.w, "w"),
    h: part(value.h, "h"),
  };
}

function fieldValue(value: unknown, path: string): AssetFieldValue {
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  throw new SessionViewError(`${path} is not a field value`);
}

function list<T>(
  value: unknown,
  path: string,
  item: (v: unknown, p: string) => T,
): T[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((v, i) => item(v, `${path}[${i}]`));
}

function parseResult(value: unknown): NameplateResult {
  if (!isObject(value)) throw new SessionViewError("result is not an object");
  if (value.outcome === "unreadable")
    return {
      outcome: "unreadable",
      reason: oneOf(unreadableReasons, value.reason, "result.reason"),
    };
  if (value.outcome !== "read")
    throw new SessionViewError("result.outcome is unknown");
  return {
    outcome: "read",
    fields: list(value.fields, "fields", (f, p) => {
      if (!isObject(f)) throw new SessionViewError(`${p} is not an object`);
      return {
        n: count(f.n, `${p}.n`),
        key: key(f.key, `${p}.key`),
        value: fieldValue(f.value, `${p}.value`),
        box: box(f.box, `${p}.box`),
      };
    }),
    not_read: list(value.not_read, "not_read", (f, p) => {
      if (!isObject(f)) throw new SessionViewError(`${p} is not an object`);
      return {
        n: count(f.n, `${p}.n`),
        key: key(f.key, `${p}.key`),
        reason: oneOf(notReadReasons, f.reason, `${p}.reason`),
        box: box(f.box, `${p}.box`),
      };
    }),
    also_on_plate: list(value.also_on_plate, "also_on_plate", str),
  };
}

/** Reads `{ reading }`'s reading from JSON, or throws SessionViewError. */
export function parseNameplateReading(body: unknown): NameplateReading {
  if (!isObject(body)) throw new SessionViewError("reading is not an object");
  return {
    id: str(body.id, "id"),
    site_id: str(body.site_id, "site_id"),
    created_at: str(body.created_at, "created_at"),
    result: parseResult(body.result),
  };
}

const DECISIONS: readonly NameplateDecision[] = [
  "confirmed",
  "edited",
  "cleared",
  "typed",
  "left_empty",
];

/** Reads an asset's `nameplate_ai` from JSON; undefined (an older server) is null. */
export function parseNameplateLedger(value: unknown): NameplateLedger | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value))
    throw new SessionViewError("nameplate_ai is not an object");
  return {
    reading_id: str(value.reading_id, "nameplate_ai.reading_id"),
    fields: list(value.fields, "nameplate_ai.fields", (f, p) => {
      if (!isObject(f)) throw new SessionViewError(`${p} is not an object`);
      return {
        key: key(f.key, `${p}.key`),
        read: f.read === null ? null : fieldValue(f.read, `${p}.read`),
        decision: oneOf(DECISIONS, f.decision, `${p}.decision`),
      };
    }),
  };
}
