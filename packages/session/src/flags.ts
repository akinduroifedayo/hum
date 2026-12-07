import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { type Action, isRole, type Role } from "./roles.ts";

/**
 * Equipment flags (#98, Foundation rule 9). A person who cannot add assets
 * flags equipment that has no record; someone who may add assets adds it, or
 * attaches the flag to an asset already added, or dismisses it with a reason.
 * A flag is not an asset: no code, no label, no work.
 *
 * Raising a flag is a create (the web through `POST /api/sites/:siteId/flags`,
 * a phone as one sync create). Everything after is one `FlagCommand`, judged
 * whole by `applyFlagCommand` on the server for the API and sync alike.
 */

export const flagStatuses = ["waiting", "added", "dismissed"] as const;
export type FlagStatus = (typeof flagStatuses)[number];

export const flagStatusLabels: Record<FlagStatus, string> = perLanguage(() => ({
  waiting: t("session.flags.flagStatusLabels.waiting"),
  added: t("session.flags.flagStatusLabels.added"),
  dismissed: t("session.flags.flagStatusLabels.dismissed"),
}));

export const MAX_FLAG_NAME_LENGTH = 200;
export const MAX_FLAG_NOTE_LENGTH = 2000;
export const MAX_FLAG_REASON_LENGTH = 500;
/** Base64 characters of one JPEG, about 1 MB. */
export const MAX_FLAG_PHOTO_LENGTH = 1_400_000;

/** A flag as Hum keeps it: a sync row and the API's shape alike. */
export interface Flag {
  id: string;
  site_id: string;
  /** In the person's own words. */
  name: string;
  location_id: string;
  /** The asset it was found on or near, when raised from that asset's page. */
  near_asset_id: string | null;
  note: string | null;
  photo_id: string | null;
  status: FlagStatus;
  /** Added: the asset it was added as, or attached to. */
  asset_id: string | null;
  /** Added: true when the handler added that asset from this flag. */
  added_new: boolean;
  /** Added from this flag with "Keep the flag's photo on the asset". */
  photo_on_asset: boolean;
  /** Dismissed by a handler: their reason. */
  reason: string | null;
  /** Dismissed because the person who raised it withdrew it. */
  withdrawn: boolean;
  raised_by: string;
  raised_by_name: string;
  raised_at: string;
  handled_by: string | null;
  handled_by_name: string | null;
  handled_role: Role | null;
  handled_at: string | null;
  version: number;
}

/** The fields a person raises a flag with. */
export interface NewFlag {
  name: string;
  location_id: string;
  near_asset_id: string | null;
  note: string | null;
  photo_id: string | null;
}

/** What `Edit flag` may change while the flag is waiting. */
export type FlagEdit = Partial<NewFlag> & { name?: string };

/**
 * Each command names what the person saw where it matters: `attach` says
 * whether they attach a waiting flag, or one dismissed before their own add
 * reached Hum (rule 9, two handlers). Add and dismiss act only on a waiting
 * flag, so the first action to reach Hum stands.
 */
export type FlagCommand =
  | { kind: "edit"; changes: FlagEdit }
  | { kind: "withdraw" }
  | { kind: "add"; asset_id: string; keep_photo: boolean }
  | { kind: "attach"; asset_id: string; from: "waiting" | "dismissed" }
  | { kind: "dismiss"; reason: string };

export type FlagCommandKind = FlagCommand["kind"];

/** The role table row behind each command. Edit and withdraw are the raiser's own. */
export const flagCommandAction = {
  edit: "flagEquipment",
  withdraw: "flagEquipment",
  add: "handleEquipmentFlag",
  attach: "handleEquipmentFlag",
  dismiss: "handleEquipmentFlag",
} as const satisfies Record<FlagCommandKind, Action>;

export const flagCommandKinds = Object.keys(
  flagCommandAction,
) as FlagCommandKind[];

/**
 * What the database refuses, by name. `flag_handled`: the flag is no longer
 * waiting (someone acted first). `flag_not_dismissed`: an attach after a
 * dismissal found it no longer dismissed. `flag_withdrawn`: its raiser
 * withdrew it, so nobody handles it.
 */
export const FLAG_REFUSALS = [
  "flag_handled",
  "flag_not_dismissed",
  "flag_withdrawn",
  "flag_not_raiser",
  "flag_location_missing",
  "flag_asset_missing",
  "flag_photo_invalid",
  "flag_kept",
] as const;
export type FlagRefusal = (typeof FLAG_REFUSALS)[number];

export type FlagTextField = "name" | "note" | "reason" | "photo";
export type FlagTextProblem = "blank" | "too_long" | "not_jpeg";

export type FlagError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  /** A create's id is another flag, or this person's with other fields. */
  | { error: "id_taken" }
  | { error: "invalid"; field: FlagTextField; problem: FlagTextProblem }
  | { error: FlagRefusal };

export function isFlagRefusal(value: unknown): value is FlagRefusal {
  return (FLAG_REFUSALS as readonly unknown[]).includes(value);
}

function chars(text: string): number {
  return [...text].length;
}

/** Required, at most 200 characters once trimmed. */
export function flagNameProblem(name: string): FlagTextProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_FLAG_NAME_LENGTH ? "too_long" : null;
}

/** Optional; blank is no note. */
export function flagNoteProblem(note: string | null): FlagTextProblem | null {
  return chars((note ?? "").trim()) > MAX_FLAG_NOTE_LENGTH ? "too_long" : null;
}

/** A note as stored: trimmed, null when blank. */
export function flagNoteValue(note: string | null): string | null {
  const trimmed = (note ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

/** Dismissing needs a reason the raiser will read. */
export function flagReasonProblem(reason: string): FlagTextProblem | null {
  const trimmed = reason.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_FLAG_REASON_LENGTH ? "too_long" : null;
}

const BASE64_JPEG = /^\/9j\/[A-Za-z0-9+/]*={0,2}$/;

/** A photo as sent: one JPEG in base64, no `data:` prefix, at most about 1 MB. */
export function flagPhotoProblem(data: string): FlagTextProblem | null {
  if (data.length > MAX_FLAG_PHOTO_LENGTH) return "too_long";
  return BASE64_JPEG.test(data) ? null : "not_jpeg";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const MAX_TEXT = 4 * MAX_FLAG_NOTE_LENGTH;
const isText = (v: unknown): v is string =>
  typeof v === "string" && v.length <= MAX_TEXT && !v.includes("\0");

const EDIT_KEYS = [
  "name",
  "location_id",
  "near_asset_id",
  "note",
  "photo_id",
] as const;

const COMMAND_KEYS: Record<FlagCommandKind, readonly string[]> = {
  edit: ["kind", "changes"],
  withdraw: ["kind"],
  add: ["kind", "asset_id", "keep_photo"],
  attach: ["kind", "asset_id", "from"],
  dismiss: ["kind", "reason"],
};

function readEdit(value: unknown): FlagEdit | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (
    keys.length === 0 ||
    keys.some((k) => !(EDIT_KEYS as readonly string[]).includes(k))
  )
    return null;
  const out: FlagEdit = {};
  if ("name" in value) {
    if (!isText(value.name)) return null;
    out.name = value.name;
  }
  if ("location_id" in value) {
    if (!isId(value.location_id)) return null;
    out.location_id = value.location_id.toLowerCase();
  }
  for (const key of ["near_asset_id", "photo_id"] as const)
    if (key in value) {
      const id = value[key];
      if (id !== null && !isId(id)) return null;
      out[key] = id === null ? null : id.toLowerCase();
    }
  if ("note" in value) {
    if (value.note !== null && !isText(value.note)) return null;
    out.note = value.note;
  }
  return out;
}

/**
 * Reads a command from the wire (an API body with its route's kind, or a
 * sync change's fields), or null when it isn't exactly one. Text rules are
 * checked separately, so a person is told which problem it has.
 */
export function parseFlagCommand(value: unknown): FlagCommand | null {
  if (!isObject(value)) return null;
  const kind = value.kind;
  if (!(flagCommandKinds as unknown[]).includes(kind)) return null;
  const allowed = COMMAND_KEYS[kind as FlagCommandKind];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return null;
  switch (kind as FlagCommandKind) {
    case "edit": {
      const changes = readEdit(value.changes);
      return changes ? { kind: "edit", changes } : null;
    }
    case "withdraw":
      return { kind: "withdraw" };
    case "add":
      if (!isId(value.asset_id) || typeof value.keep_photo !== "boolean")
        return null;
      return {
        kind: "add",
        asset_id: value.asset_id.toLowerCase(),
        keep_photo: value.keep_photo,
      };
    case "attach":
      if (
        !isId(value.asset_id) ||
        (value.from !== "waiting" && value.from !== "dismissed")
      )
        return null;
      return {
        kind: "attach",
        asset_id: value.asset_id.toLowerCase(),
        from: value.from,
      };
    case "dismiss":
      if (!isText(value.reason)) return null;
      return { kind: "dismiss", reason: value.reason };
  }
}

/** The first text problem a command carries, so a form can say which. */
export function flagCommandProblem(
  command: FlagCommand,
): { field: FlagTextField; problem: FlagTextProblem } | null {
  if (command.kind === "dismiss") {
    const problem = flagReasonProblem(command.reason);
    return problem ? { field: "reason", problem } : null;
  }
  if (command.kind !== "edit") return null;
  const { name, note } = command.changes;
  const nameProblem = name === undefined ? null : flagNameProblem(name);
  if (nameProblem) return { field: "name", problem: nameProblem };
  const noteProblem = note === undefined ? null : flagNoteProblem(note);
  return noteProblem ? { field: "note", problem: noteProblem } : null;
}

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const id = (v: unknown): string | null => (isId(v) ? v.toLowerCase() : null);
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null;
};

/**
 * A flag from a sync row or an API answer, or null when it isn't one. Sync
 * rows carry `created_by` and `created_at`; the API names them `raised_*`.
 */
export function flagOf(row: unknown): Flag | null {
  if (!isObject(row)) return null;
  const status = row.status;
  if (!(flagStatuses as readonly unknown[]).includes(status)) return null;
  const flagId = id(row.id);
  const site = id(row.site_id);
  const location = id(row.location_id);
  const name = text(row.name);
  const raisedBy = text(row.raised_by ?? row.created_by);
  const raisedAt = time(row.raised_at ?? row.created_at);
  if (!flagId || !site || !location || name === null || !raisedBy || !raisedAt)
    return null;
  const role = text(row.handled_role);
  return {
    id: flagId,
    site_id: site,
    name,
    location_id: location,
    near_asset_id: id(row.near_asset_id),
    note: text(row.note),
    photo_id: id(row.photo_id),
    status: status as FlagStatus,
    asset_id: id(row.asset_id),
    added_new: row.added_new === true,
    photo_on_asset: row.photo_on_asset === true,
    reason: text(row.reason),
    withdrawn: row.withdrawn === true,
    raised_by: raisedBy,
    raised_by_name: text(row.raised_by_name) ?? "",
    raised_at: raisedAt,
    handled_by: text(row.handled_by),
    handled_by_name: text(row.handled_by_name),
    handled_role: role !== null && isRole(role) ? role : null,
    handled_at: time(row.handled_at),
    version: typeof row.version === "number" ? row.version : 0,
  };
}

/**
 * `GET /api/sites/:siteId/flags`: everyone's flags for a person who may
 * handle them, else only the person's own (rule 9). Photos come separately.
 */
export interface FlagsView {
  flags: Flag[];
  waiting_count: number;
  may_flag: boolean;
  may_handle: boolean;
}

/**
 * `GET /api/assets/:id/flags`: the flags added as or attached to an asset
 * that the person may see (their own, or every one when they may handle
 * flags), and the photos kept on the asset, which anyone who reads the asset
 * sees without the flag behind them.
 */
export interface AssetFlagsView {
  flags: Flag[];
  /** Photo ids, oldest first. */
  kept_photos: string[];
}

function flagList(value: unknown): Flag[] | null {
  if (!Array.isArray(value)) return null;
  const flags = value.map(flagOf);
  return flags.every((f) => f !== null) ? (flags as Flag[]) : null;
}

export function parseFlagsView(body: unknown): FlagsView | null {
  if (!isObject(body)) return null;
  const flags = flagList(body.flags);
  if (
    !flags ||
    typeof body.waiting_count !== "number" ||
    typeof body.may_flag !== "boolean" ||
    typeof body.may_handle !== "boolean"
  )
    return null;
  return {
    flags,
    waiting_count: body.waiting_count,
    may_flag: body.may_flag,
    may_handle: body.may_handle,
  };
}

export function parseAssetFlagsView(body: unknown): AssetFlagsView | null {
  if (!isObject(body)) return null;
  const flags = flagList(body.flags);
  const kept = body.kept_photos;
  if (!flags || !Array.isArray(kept) || !kept.every(isId)) return null;
  return { flags, kept_photos: kept.map((k) => k.toLowerCase()) };
}

/** Who a phone shows as acting on its own queued commands. */
export interface FlagActor {
  id: string;
  name: string;
  role: Role | null;
}

/**
 * What a phone shows before the server answers: each queued command applied
 * in order to its copy, the way the server will. A command that no longer
 * fits what the phone holds is skipped; the server will refuse it, and the
 * flag shows Needs review.
 */
export function applyFlagCommands(
  flags: readonly Flag[],
  commands: readonly { flag_id: string; command: FlagCommand; at: string }[],
  actor: FlagActor,
): Flag[] {
  if (commands.length === 0) return [...flags];
  const byId = new Map(flags.map((f) => [f.id, { ...f }]));
  const handled = (flag: Flag, at: string) => {
    flag.handled_by = actor.id;
    flag.handled_by_name = actor.name;
    flag.handled_role = actor.role;
    flag.handled_at = at;
  };
  for (const { flag_id, command, at } of commands) {
    const flag = byId.get(flag_id);
    if (!flag) continue;
    switch (command.kind) {
      case "edit":
        if (flag.status !== "waiting") break;
        Object.assign(flag, command.changes);
        if (command.changes.name !== undefined)
          flag.name = command.changes.name.trim();
        if (command.changes.note !== undefined)
          flag.note = flagNoteValue(command.changes.note);
        break;
      case "withdraw":
        if (flag.status !== "waiting") break;
        flag.status = "dismissed";
        flag.withdrawn = true;
        handled(flag, at);
        break;
      case "add":
      case "attach": {
        const from = command.kind === "add" ? "waiting" : command.from;
        if (flag.status !== from || flag.withdrawn) break;
        flag.status = "added";
        flag.asset_id = command.asset_id;
        flag.added_new = command.kind === "add";
        flag.photo_on_asset =
          command.kind === "add" &&
          command.keep_photo &&
          flag.photo_id !== null;
        flag.reason = null;
        handled(flag, at);
        break;
      }
      case "dismiss":
        if (flag.status !== "waiting") break;
        flag.status = "dismissed";
        flag.reason = command.reason.trim();
        handled(flag, at);
        break;
    }
  }
  return flags.map((f) => byId.get(f.id) as Flag);
}

const newestFirst = (a: Flag, b: Flag) =>
  b.raised_at.localeCompare(a.raised_at) || a.id.localeCompare(b.id);

/** Who is looking, where, and what they may do with flags there. */
export interface FlagsScope {
  personId: string;
  siteId: string;
  may: { flag: boolean; handle: boolean };
}

/**
 * One key per scope. The web and phone shells stay open across a site switch
 * or a role change, so state held for flags belongs to the key it was made
 * under: another key starts it over.
 */
export function flagsScope(
  personId: string,
  siteId: string,
  may: { flag: boolean; handle: boolean },
): string {
  return `${personId}/${siteId}/${may.flag ? "flag" : ""}+${may.handle ? "handle" : ""}`;
}

/**
 * Whether a flag's details may show here now: at the open site, to its raiser
 * or anyone who may handle flags (rule 9). A copy read before a role was
 * taken away is judged again, before Hum or a pull says so.
 */
export function mayOpenFlag(
  flag: Pick<Flag, "site_id" | "raised_by">,
  scope: FlagsScope,
): boolean {
  return (
    flag.site_id === scope.siteId &&
    (scope.may.handle || (scope.may.flag && flag.raised_by === scope.personId))
  );
}

/** The flags a person holds now, out of what this device last read. */
export function flagsHeld<F extends Pick<Flag, "site_id" | "raised_by">>(
  flags: readonly F[],
  scope: FlagsScope,
): F[] {
  return flags.filter((f) => mayOpenFlag(f, scope));
}

/** Your flags (the raiser): waiting first, then added and dismissed, newest first in each. */
export function yourFlags(
  flags: readonly Flag[],
  personId: string,
): { waiting: Flag[]; handled: Flag[] } {
  const own = flags.filter((f) => f.raised_by === personId).sort(newestFirst);
  return {
    waiting: own.filter((f) => f.status === "waiting"),
    handled: own.filter((f) => f.status !== "waiting"),
  };
}

export interface FlagListFilter {
  /** Lists open on waiting flags. */
  status: "waiting" | "all";
  /** A location id, or null for all. */
  location: string | null;
}

export const OPENING_FLAG_FILTER: FlagListFilter = {
  status: "waiting",
  location: null,
};

/** Flags to handle, newest first, by the list's filter. */
export function flagsToHandle(
  flags: readonly Flag[],
  filter: FlagListFilter,
): Flag[] {
  return flags
    .filter(
      (f) =>
        (filter.status === "all" || f.status === "waiting") &&
        (filter.location === null || f.location_id === filter.location),
    )
    .sort(newestFirst);
}

/** The count handlers see on the list (rule 9: nobody is sent a message). */
export function waitingCount(flags: readonly Flag[]): number {
  return flags.filter((f) => f.status === "waiting").length;
}

/** The raiser may edit or withdraw only while their flag waits. */
export function mayChangeFlag(flag: Flag, personId: string): boolean {
  return flag.status === "waiting" && flag.raised_by === personId;
}

/** A handler may add, attach or dismiss only while the flag waits. */
export function mayHandleFlag(flag: Flag): boolean {
  return flag.status === "waiting";
}

interface AttachAsset {
  id: string;
  name: string;
  code: string | null;
  location_id: string;
  state: string;
}

/**
 * The assets `Attach to an asset already added` lists (rule 9, duplicates):
 * the whole site, the flag's location first. Before anything is typed, only
 * the assets in the flag's location, by code; never a list of guesses.
 */
export function attachChoices<A extends AttachAsset>(
  assets: readonly A[],
  locationId: string,
  query: string,
): { here: A[]; elsewhere: A[] } {
  const q = query.trim().toLowerCase();
  const byCode = (a: A, b: A) =>
    (a.code ?? "").length - (b.code ?? "").length ||
    (a.code ?? "").localeCompare(b.code ?? "") ||
    a.name.localeCompare(b.name);
  const live = assets.filter((a) => a.state !== "retired");
  const matches = (a: A) =>
    a.name.toLowerCase().includes(q) ||
    (a.code ?? "").toLowerCase().includes(q);
  if (q === "")
    return {
      here: live.filter((a) => a.location_id === locationId).sort(byCode),
      elsewhere: [],
    };
  const found = live.filter(matches).sort(byCode);
  return {
    here: found.filter((a) => a.location_id === locationId),
    elsewhere: found.filter((a) => a.location_id !== locationId),
  };
}

/**
 * The parent `Add asset from this flag` offers: the asset the flag was found
 * on or near, while it is live in the location the new asset goes in.
 */
export function suggestedParent(
  flag: Pick<Flag, "near_asset_id">,
  locationId: string,
  assets: readonly Pick<AttachAsset, "id" | "location_id" | "state">[],
): string | null {
  const near = assets.find((a) => a.id === flag.near_asset_id);
  return near && near.state !== "retired" && near.location_id === locationId
    ? near.id
    : null;
}

/**
 * The types `Add asset from this flag` offers: live ones that ask for no
 * value up front. The form has no type fields; they're filled in on the
 * asset page once it's added, so a type that requires one can't be picked
 * here.
 */
export function flagAddTypes<
  T extends {
    archivedAt: string | null;
    fields: readonly { required: boolean }[];
  },
>(types: readonly T[]): T[] {
  return types.filter(
    (type) => type.archivedAt === null && !type.fields.some((f) => f.required),
  );
}

/**
 * The flags an asset page lists (rule 9): the ones added as or attached to
 * it that this person already holds, so a flag's details reach only its
 * raiser and handlers. Oldest first, as Hum lists them.
 */
export function flagsOnAsset<F extends Flag>(
  flags: readonly F[],
  assetId: string,
): F[] {
  return flags
    .filter((f) => f.status === "added" && f.asset_id === assetId)
    .sort(
      (a, b) =>
        (a.handled_at ?? "").localeCompare(b.handled_at ?? "") ||
        a.id.localeCompare(b.id),
    );
}

/**
 * The photos kept on an asset: those Hum named for it, then any a flag this
 * person holds kept there, each once.
 */
export function keptPhotosOn(
  flags: readonly Flag[],
  assetId: string,
  fromHum: readonly string[] = [],
): string[] {
  const local = flagsOnAsset(flags, assetId)
    .filter((f) => f.photo_on_asset && f.photo_id !== null)
    .map((f) => f.photo_id as string);
  return [...new Set([...fromHum, ...local])];
}
