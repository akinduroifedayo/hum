import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type AssetFieldValue,
  assetValueProblem,
  type FieldKind,
  fieldValueOf,
  MAX_NAMEPLATE_PHOTO_CHARS,
  MAX_NAMEPLATE_PROOF_CHARS,
  type NameplateBox,
  type NameplateError,
  type NameplateKey,
  type NameplateNotRead,
  type NameplateReadField,
  type NameplateReading,
  type NameplateResult,
  type NameplateTextKey,
  type NotReadReason,
  nameplateFieldId,
  nameplateProblem,
  nameplateTextKeys,
  nameplateValue,
  notReadReasons,
  type UnreadableReason,
  unreadableReasons,
} from "@hum/session";
import type { Pool } from "pg";
import { mayEditAssets, rolesAt, siteVisibleTo } from "./access.ts";
import { type AiGateway, stillUsable } from "./ai.ts";

/**
 * Reading a nameplate photo for a new asset (#178). Hum sends the photo and
 * the organisation's asset types to the site's AI destination, parses the
 * answer strictly, and returns a signed reading. Nothing is stored until
 * the person confirms the asset with that reading.
 */
export interface NameplateService {
  availability(
    personId: string,
    siteId: string,
  ): Promise<{ reading: boolean } | NameplateError>;
  read(
    personId: string,
    siteId: string,
    photo: unknown,
  ): Promise<{ reading: NameplateReading } | NameplateError>;
}

interface ReadingProof {
  id: string;
  personId: string;
  siteId: string;
  result: NameplateResult;
}

export function createNameplateProofs(key: Buffer = randomBytes(32)) {
  const sign = (body: string) =>
    createHmac("sha256", key).update("hum-nameplate:v1:").update(body).digest();
  return {
    seal(personId: string, siteId: string, result: NameplateResult): string {
      const proof: ReadingProof = {
        id: randomUUID(),
        personId,
        siteId,
        result,
      };
      const body = Buffer.from(JSON.stringify(proof)).toString("base64url");
      return `${body}.${sign(body).toString("base64url")}`;
    },
    open(token: string, personId: string, siteId: string): ReadingProof | null {
      if (token.length > MAX_NAMEPLATE_PROOF_CHARS) return null;
      const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(token);
      if (!match) return null;
      const [, body = "", mac = ""] = match;
      const signature = Buffer.from(mac, "base64url");
      if (!timingSafeEqual(sign(body), signature)) return null;
      const proof: ReadingProof = JSON.parse(
        Buffer.from(body, "base64url").toString("utf8"),
      );
      return proof.personId === personId && proof.siteId === siteId
        ? proof
        : null;
    },
  };
}

export const processNameplateProofs = createNameplateProofs();

interface TypeField {
  id: string;
  name: string;
  kind: FieldKind;
  unit: string | null;
  options: Array<{ id: string; label: string; removed: boolean }>;
}

interface LiveType {
  id: string;
  name: string;
  fields: TypeField[];
}

/** What the provider answered, before Hum holds it against the asset types. */
type Answer =
  | { outcome: "unreadable"; reason: UnreadableReason }
  | {
      outcome: "read";
      asset_type_id: string | null;
      fields: Array<{
        key: Exclude<NameplateKey, "asset_type">;
        value: string;
        box: NameplateBox;
      }>;
      not_read: Array<{
        key: Exclude<NameplateKey, "asset_type">;
        reason: NotReadReason;
        box: NameplateBox | null;
      }>;
      also_on_plate: string[];
    };

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** FF D8 FF, the start of every JPEG, in base64. */
const JPEG_START = "/9j/";
const PROVIDER_KEY = /^(?:make|model|serial_number|field:[0-9a-f-]{36})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The longest text Hum takes from a provider for one value. */
const MAX_ANSWER_TEXT = 1000;
const MAX_ANSWER_ITEMS = 200;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every((k) => keys.includes(k));
}

function photoProblem(photo: unknown): NameplateError | null {
  if (typeof photo !== "string") return { error: "photo_invalid" };
  if (photo.length > MAX_NAMEPLATE_PHOTO_CHARS)
    return { error: "photo_too_large" };
  if (
    photo.length % 4 !== 0 ||
    !BASE64.test(photo) ||
    !photo.startsWith(JPEG_START)
  )
    return { error: "photo_invalid" };
  return null;
}

/**
 * One line per live asset type, as JSON text: `{ id, name, fields: [{ id,
 * label, kind, unit?, options? }] }`, `options` being a Choice field's
 * offered labels. README's "Connect AI" documents it.
 */
function typeLine(type: LiveType): string {
  return JSON.stringify({
    id: type.id,
    name: type.name,
    fields: type.fields.map((f) => ({
      id: f.id,
      label: f.name,
      kind: f.kind,
      ...(f.unit ? { unit: f.unit } : {}),
      ...(f.kind === "choice"
        ? { options: f.options.filter((o) => !o.removed).map((o) => o.label) }
        : {}),
    })),
  });
}

function parseBox(value: unknown): NameplateBox | null {
  if (!isObject(value) || !hasOnly(value, ["x", "y", "w", "h"])) return null;
  const parts = [value.x, value.y, value.w, value.h];
  if (!parts.every((p) => typeof p === "number" && p >= 0 && p <= 1))
    return null;
  const [x, y, w, h] = parts as number[];
  return { x: x as number, y: y as number, w: w as number, h: h as number };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_ANSWER_TEXT;
}

function isProviderKey(
  value: unknown,
): value is Exclude<NameplateKey, "asset_type"> {
  return typeof value === "string" && PROVIDER_KEY.test(value);
}

/** The provider's answer exactly as README documents it, or null. */
function parseAnswer(body: unknown): Answer | null {
  if (!isObject(body)) return null;
  if (body.outcome === "unreadable") {
    if (!hasOnly(body, ["outcome", "reason"])) return null;
    const reason = unreadableReasons.find((r) => r === body.reason);
    return reason ? { outcome: "unreadable", reason } : null;
  }
  if (
    body.outcome !== "read" ||
    !hasOnly(body, [
      "outcome",
      "asset_type_id",
      "fields",
      "not_read",
      "also_on_plate",
    ])
  )
    return null;
  const { asset_type_id, fields, not_read, also_on_plate } = body;
  if (
    !(
      asset_type_id === undefined ||
      asset_type_id === null ||
      (typeof asset_type_id === "string" && UUID.test(asset_type_id))
    ) ||
    !Array.isArray(fields) ||
    !Array.isArray(not_read) ||
    !Array.isArray(also_on_plate) ||
    fields.length + not_read.length > MAX_ANSWER_ITEMS ||
    also_on_plate.length > MAX_ANSWER_ITEMS ||
    !also_on_plate.every(isText)
  )
    return null;
  const answer: Extract<Answer, { outcome: "read" }> = {
    outcome: "read",
    asset_type_id: asset_type_id ?? null,
    fields: [],
    not_read: [],
    also_on_plate,
  };
  for (const f of fields) {
    if (!isObject(f) || !hasOnly(f, ["key", "value", "box"])) return null;
    const box = parseBox(f.box);
    if (!isProviderKey(f.key) || !isText(f.value) || !box) return null;
    answer.fields.push({ key: f.key, value: f.value, box });
  }
  for (const f of not_read) {
    if (!isObject(f) || !hasOnly(f, ["key", "reason", "box"])) return null;
    const reason = notReadReasons.find((r) => r === f.reason);
    const box = f.box === undefined ? null : parseBox(f.box);
    if (!isProviderKey(f.key) || !reason || (f.box !== undefined && !box))
      return null;
    answer.not_read.push({ key: f.key, reason, box });
  }
  const keys = [...answer.fields, ...answer.not_read].map((f) => f.key);
  return new Set(keys).size === keys.length ? answer : null;
}

/** A plate value as the field stores it, or null when it doesn't fit the field's rules. */
function fieldValue(field: TypeField, text: string): AssetFieldValue | null {
  const t = text.trim();
  let value: AssetFieldValue | undefined;
  switch (field.kind) {
    case "number": {
      const unit = field.unit?.toLowerCase();
      const bare =
        unit && t.toLowerCase().endsWith(unit)
          ? t.slice(0, -unit.length).trim()
          : t;
      const parsed = fieldValueOf(field, bare);
      value = typeof parsed === "number" ? parsed : undefined;
      break;
    }
    case "boolean":
      value = /^(?:yes|true)$/i.test(t)
        ? true
        : /^(?:no|false)$/i.test(t)
          ? false
          : undefined;
      break;
    case "choice":
      value = field.options.find(
        (o) =>
          !o.removed &&
          (o.id === t || o.label.toLowerCase() === t.toLowerCase()),
      )?.id;
      break;
    default:
      value = t;
  }
  return value !== undefined &&
    assetValueProblem({ ...field, required: false }, value) === null
    ? value
    : null;
}

/**
 * The answer held against the asset types: a key whose field isn't on the
 * proposed type, or whose value breaks that field's rules, moves its text
 * to `also_on_plate`; nothing is guessed. Keys are numbered 1..N: asset
 * type, make, model, serial, then the type's fields in order.
 */
function resultOf(
  answer: Answer,
  types: ReadonlyMap<string, LiveType>,
): NameplateResult {
  if (answer.outcome === "unreadable") return answer;
  const type =
    answer.asset_type_id === null
      ? null
      : (types.get(answer.asset_type_id) ?? null);
  const fieldOf = (key: NameplateKey) =>
    type?.fields.find((f) => f.id === nameplateFieldId(key)) ?? null;
  const also = [...answer.also_on_plate];
  const read: Omit<NameplateReadField, "n">[] = type
    ? [{ key: "asset_type", value: type.id, box: null }]
    : [];
  for (const { key, value: text, box } of answer.fields) {
    if (text.trim() === "") continue;
    const field = fieldOf(key);
    const value =
      nameplateFieldId(key) === null
        ? nameplateProblem(key as NameplateTextKey, text)
          ? null
          : nameplateValue(text)
        : field && fieldValue(field, text);
    if (value === null) also.push(text.trim());
    else read.push({ key, value, box });
  }
  const notRead = answer.not_read.filter(
    (f) => nameplateFieldId(f.key) === null || fieldOf(f.key),
  );
  if (read.length === 0 && notRead.length === 0)
    return { outcome: "unreadable", reason: "no_plate" };
  const order = (key: NameplateKey) => {
    if (key === "asset_type") return 0;
    const text = nameplateTextKeys.indexOf(key as NameplateTextKey);
    if (text >= 0) return 1 + text;
    return (
      1 +
      nameplateTextKeys.length +
      (type?.fields ?? []).indexOf(fieldOf(key) as TypeField)
    );
  };
  const fields: NameplateReadField[] = [];
  const not_read: NameplateNotRead[] = [];
  [
    ...read.map((f) => ({ kind: "read" as const, f })),
    ...notRead.map((f) => ({ kind: "not_read" as const, f })),
  ]
    .sort((a, b) => order(a.f.key) - order(b.f.key))
    .forEach((e, i) => {
      if (e.kind === "read") fields.push({ n: i + 1, ...e.f });
      else not_read.push({ n: i + 1, ...e.f });
    });
  return { outcome: "read", fields, not_read, also_on_plate: also };
}

export function createNameplateService({
  pool,
  gateway,
  proofs = processNameplateProofs,
}: {
  pool: Pool;
  /** Without it, Hum reads nothing: every site answers as AI off. */
  gateway?: AiGateway;
  proofs?: ReturnType<typeof createNameplateProofs>;
}): NameplateService {
  /** The organisation, when the person may add assets at the site. */
  async function access(
    personId: string,
    siteId: string,
  ): Promise<{ organisationId: string } | NameplateError> {
    const site = await pool.query<{ organisation_id: string }>(
      `SELECT s.organisation_id FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
      [personId, siteId],
    );
    const organisationId = site.rows[0]?.organisation_id;
    if (!organisationId) return { error: "not_found" };
    if (!mayEditAssets(await rolesAt(pool, personId, siteId)))
      return { error: "role_refused" };
    return { organisationId };
  }

  const ready = (siteId: string) =>
    gateway ? gateway.ready(siteId, "nameplate_reading") : false;

  async function liveTypes(organisationId: string) {
    const res = await pool.query<{
      id: string;
      name: string;
      fields: Array<
        Omit<TypeField, "options"> & {
          removedAt: string | null;
          options?: Array<{
            id: string;
            label: string;
            removedAt: string | null;
          }>;
        }
      >;
    }>(
      `SELECT id::text, name, fields FROM asset_type
       WHERE organisation_id = $1 AND deleted_at IS NULL ORDER BY name, id`,
      [organisationId],
    );
    return new Map(
      res.rows.map((t): [string, LiveType] => [
        t.id,
        {
          id: t.id,
          name: t.name,
          fields: t.fields
            .filter((f) => f.removedAt === null)
            .map((f) => ({
              id: f.id,
              name: f.name,
              kind: f.kind,
              unit: f.unit ?? null,
              options: (f.options ?? []).map((o) => ({
                id: o.id,
                label: o.label,
                removed: o.removedAt !== null,
              })),
            })),
        },
      ]),
    );
  }

  return {
    async availability(personId, siteId) {
      const allowed = await access(personId, siteId);
      if ("error" in allowed) return allowed;
      return { reading: await ready(siteId) };
    },

    async read(personId, siteId, photo) {
      const allowed = await access(personId, siteId);
      if ("error" in allowed) return allowed;
      const problem = photoProblem(photo);
      if (problem) return problem;
      if (!gateway || !(await ready(siteId))) return { error: "ai_off" };
      const types = await liveTypes(allowed.organisationId);
      const answered = await gateway.send(siteId, "nameplate_reading", {
        photo,
        asset_types: [...types.values()].map(typeLine),
      });
      // The person may have lost the site or the role while the AI read it.
      const lost = await access(personId, siteId);
      if ("error" in lost) return lost;
      const sent = await stillUsable(answered);
      if (!sent.sent) {
        if (sent.reason === "refused_field")
          throw new Error(`nameplate reading refused ${sent.field}`);
        return sent.reason === "unreachable" || sent.reason === "withheld"
          ? { error: "read_failed" }
          : { error: "ai_off" };
      }
      if (sent.status < 200 || sent.status > 299)
        return { error: "read_failed" };
      const answer = parseAnswer(sent.body);
      if (!answer) return { error: "read_failed" };
      const result = resultOf(answer, types);
      const id = proofs.seal(personId, siteId, result);
      if (id.length > MAX_NAMEPLATE_PROOF_CHARS)
        return { error: "read_failed" };
      return {
        reading: {
          id,
          site_id: siteId,
          created_at: new Date().toISOString(),
          result,
        },
      };
    },
  };
}
