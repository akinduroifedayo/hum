import { t } from "@hum/i18n/session";
import type { AgentKind } from "./agents.ts";
import { roleName } from "./code-words.ts";
import { viewerMay } from "./guests.ts";
import { type Media, mayPlayRecording, mediaMissingOf } from "./media.ts";
import { isObject } from "./parse.ts";
import { inRoleOrder } from "./people.ts";
import { can, isRole, type Role } from "./roles.ts";
import type { SiteCrew, SitePerson, WorkOrderPlan } from "./schedule.ts";

/**
 * Comments, mentions and messages to the requester (#415, Comments rules 1
 * to 11): the one model the server, the web and the phone share. A comment
 * sits on one work order, request or asset. `comment` is the thread entry;
 * `comment_version` holds every body it has had (the post as number 1, each
 * edit, a withdrawal). Both are only ever added, so a comment never clashes
 * (rule 5). Everything here is pure.
 */

// What and limits.

/** The records that take comments (rule 1). */
export const COMMENT_TABLES = [
  "work_order",
  "request",
  "asset",
  "purchase_order",
] as const;
export type CommentTable = (typeof COMMENT_TABLES)[number];

/** The record a comment sits on. */
export interface CommentRecordRef {
  table: CommentTable;
  id: string;
}

export const COMMENT_VERSION_KINDS = ["post", "edit", "withdraw"] as const;
export type CommentVersionKind = (typeof COMMENT_VERSION_KINDS)[number];

/** The author edits a comment for 15 minutes after it reaches Hum (rule 6). */
export const COMMENT_EDIT_MS = 15 * 60_000;

/** A body's longest, in characters (code points), as the database counts. */
export const COMMENT_BODY_MAX = 4000;

/**
 * Who sees a comment's earlier versions and withdrawn words (rule 6), at
 * the comment's site. No role row: the same three as Missing marks.
 */
// i18n-ignore: role codes compared in code; screens show them through roleName
export const COMMENT_HISTORY_ROLES: readonly Role[] = [
  "Supervisor",
  "Manager",
  "Admin",
];

// Rows.

/**
 * A mention in a body: a person or a crew who could read the record when
 * the version reached Hum (rule 3). `at` is the UTF-16 offset of `@label`
 * in the body, so `body.slice(at, at + label.length + 1) === "@" + label`.
 */
export interface CommentMention {
  kind: "person" | "crew";
  id: string;
  label: string;
  at: number;
}

/** The agent or integration that wrote a comment (#1473, rule 10). */
export interface CommentProgram {
  name: string;
  kind: AgentKind;
}

/** A program in plain text, where no badge can mark it: `Agent Plant Copilot`. */
export function programInText({ name, kind }: CommentProgram): string {
  return kind === "integration"
    ? t("session.comments.integrationNamed", { name })
    : t("session.comments.agentNamed", { name });
}

/** Who confirmed a program's words, and whether they edited them first. */
export interface CommentConfirmed {
  by_name: string;
  edited: boolean;
}

/** A `comment` row, from a pull, the REST thread or the device's queue. */
export interface CommentRow {
  id: string;
  site_id: string;
  record: CommentRecordRef;
  /** A Planner's message to the requester (rule 8); requests only. */
  to_requester: boolean;
  /** `created_by`: the author's person id. Empty on a comment still on the device. */
  author_id: string;
  /** A program's reads `Agent Plant Copilot`, for a client from before `program_name`. */
  author_name: string;
  /** Set when an agent or integration wrote it. */
  program?: CommentProgram;
  /** The role the author acted in then; null for a guest, or when not yet known. */
  author_role: Role | null;
  /** When it was made, by the device's clock (never later than `created_at`). */
  made_at: string;
  made_offline: boolean;
  /** When it reached Hum; null while it is only on this device. */
  created_at: string | null;
  /**
   * The post's words, only on a comment still on this device (a queued
   * create carries them). Hum keeps them in version 1, so a pulled row has
   * null and no mentions here.
   */
  body: string | null;
  mentions: CommentMention[];
}

/** A `comment_version` row. */
export interface CommentVersionRow {
  id: string;
  site_id: string;
  comment_id: string;
  /** 1 for the post, then in the order versions reached Hum; null while on this device. */
  number: number | null;
  kind: CommentVersionKind;
  /** Null exactly for a withdrawal. */
  body: string | null;
  mentions: CommentMention[];
  author_id: string;
  author_name: string;
  /** Who confirmed these words, when a person did; a program's others were written under a grant. */
  confirmed?: CommentConfirmed;
  made_at: string;
  made_offline: boolean;
  created_at: string | null;
}

/** A comment's photo (rule 4): a `media` row carrying `comment_id`. */
export type CommentPhoto = Pick<
  Media,
  "id" | "verified_at" | "deleted_at" | "purged_at" | "missing"
> & { comment_id: string | null; duration_ms?: number };

/** A request whose comments carry over to a work order (rule 9), and its asset or location name. */
export interface CarriedFrom {
  request_id: string;
  place: string;
  /** When the request was sent, for the label's link name (#764). */
  sent_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

function timeOf(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" ? v : null;
}

/** A JSON list as `pg` gives it, or as text when it rode a sync change. */
function listOf(v: unknown): unknown[] | null {
  if (typeof v === "string") {
    try {
      return listOf(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return Array.isArray(v) ? v : null;
}

function mentionOf(v: unknown): CommentMention | null {
  if (!isObject(v)) return null;
  const { kind, id, label, at } = v;
  if (
    (kind !== "person" && kind !== "crew") ||
    !isId(id) ||
    typeof label !== "string" ||
    label === "" ||
    typeof at !== "number" ||
    !Number.isInteger(at) ||
    at < 0
  )
    return null;
  return { kind, id, label, at };
}

/** A mentions list; null when it isn't a list of well-formed mentions. */
export function commentMentionsOf(value: unknown): CommentMention[] | null {
  if (value === null || value === undefined) return [];
  const list = listOf(value);
  if (!list) return null;
  const out: CommentMention[] = [];
  for (const item of list) {
    const mention = mentionOf(item);
    if (!mention) return null;
    out.push(mention);
  }
  return out;
}

function recordOf(row: Record<string, unknown>): CommentRecordRef | null {
  const given = COMMENT_TABLES.flatMap((table) => {
    const id = row[`${table}_id`];
    return id === null || id === undefined ? [] : [{ table, id }];
  });
  const [only] = given;
  if (given.length !== 1 || !only || !isId(only.id)) return null;
  return { table: only.table, id: only.id };
}

/** Reads attachment status from an already authorized comment thread. */
export function commentPhotoOf(row: unknown): CommentPhoto | null {
  if (
    !isObject(row) ||
    (row.kind !== "photo" &&
      (row.kind !== "recording" ||
        typeof row.duration_ms !== "number" ||
        row.duration_ms <= 0)) ||
    !isId(row.id) ||
    !isId(row.comment_id)
  )
    return null;
  return {
    id: row.id,
    comment_id: row.comment_id,
    verified_at: timeOf(row.verified_at),
    deleted_at: timeOf(row.deleted_at),
    purged_at: timeOf(row.purged_at),
    missing: mediaMissingOf(row),
    ...(row.kind === "recording" && typeof row.duration_ms === "number"
      ? { duration_ms: row.duration_ms }
      : {}),
  };
}

export function commentProgramOf(value: unknown): CommentProgram | null {
  return isObject(value) &&
    typeof value.name === "string" &&
    (value.kind === "agent" || value.kind === "integration")
    ? { name: value.name, kind: value.kind }
    : null;
}

function confirmedOf(value: unknown): CommentConfirmed | null {
  return isObject(value) && typeof value.by_name === "string"
    ? { by_name: value.by_name, edited: value.edited === true }
    : null;
}

/** A comment from a row; null when malformed. */
export function commentRowOf(row: unknown): CommentRow | null {
  if (!isObject(row)) return null;
  const record = recordOf(row);
  const made = timeOf(row.made_at);
  const mentions = commentMentionsOf(row.mentions);
  const role = text(row.author_role);
  // As a program's reading carries its name (#1472).
  const program = commentProgramOf({
    name: row.program_name,
    kind: row.program_kind,
  });
  if (
    !isId(row.id) ||
    typeof row.site_id !== "string" ||
    !record ||
    made === null ||
    !mentions
  )
    return null;
  return {
    id: row.id,
    site_id: row.site_id,
    record,
    to_requester: row.to_requester === true,
    author_id: text(row.created_by) ?? "",
    author_name: text(row.author_name) ?? "",
    ...(program ? { program } : {}),
    author_role: role !== null && isRole(role) ? role : null,
    made_at: made,
    made_offline: row.made_offline === true,
    created_at: timeOf(row.created_at),
    body: text(row.body),
    mentions,
  };
}

const isKind = (v: unknown): v is CommentVersionKind =>
  typeof v === "string" &&
  (COMMENT_VERSION_KINDS as readonly string[]).includes(v);

/** A version from a row; null when malformed. */
export function commentVersionRowOf(row: unknown): CommentVersionRow | null {
  if (!isObject(row)) return null;
  const made = timeOf(row.made_at);
  const mentions = commentMentionsOf(row.mentions);
  const body = text(row.body);
  const confirmed = confirmedOf(row.confirmed);
  if (
    !isId(row.id) ||
    typeof row.site_id !== "string" ||
    !isId(row.comment_id) ||
    !isKind(row.kind) ||
    (row.kind === "withdraw") !== (body === null) ||
    made === null ||
    !mentions
  )
    return null;
  return {
    id: row.id,
    site_id: row.site_id,
    comment_id: row.comment_id,
    number: typeof row.number === "number" ? row.number : null,
    kind: row.kind,
    body,
    mentions,
    author_id: text(row.created_by) ?? "",
    author_name: text(row.author_name) ?? "",
    ...(confirmed ? { confirmed } : {}),
    made_at: made,
    made_offline: row.made_offline === true,
    created_at: timeOf(row.created_at),
  };
}

// Checking what a device sends.

/** Why a comment or version can't be taken, before any role or record check. */
export type CommentProblem =
  /** Not exactly one comment parent. */
  | "bad_record"
  /** `to_requester` that isn't true or false, or true off a request. */
  | "bad_to_requester"
  /** A version with no comment id. */
  | "bad_comment"
  /** A version that isn't an edit or a withdrawal (the post rides the comment). */
  | "bad_kind"
  | "body_blank"
  | "body_too_long"
  /** Space at either end: composers send the trimmed body, mentions counted in it. */
  | "body_untrimmed"
  | "withdraw_has_body"
  /** Not a list of `{ kind, id, label, at }`. */
  | "bad_mentions"
  /** A mention whose `at` isn't `@label` in the body, or two that overlap. */
  | "mention_misplaced";

function bodyProblem(body: unknown, mentions: unknown): CommentProblem | null {
  if (typeof body !== "string" || body.trim() === "") return "body_blank";
  if (body.trim() !== body) return "body_untrimmed";
  if ([...body].length > COMMENT_BODY_MAX) return "body_too_long";
  const list = commentMentionsOf(mentions);
  if (!list) return "bad_mentions";
  let end = 0;
  for (const m of [...list].sort((a, b) => a.at - b.at)) {
    const token = `@${m.label}`;
    if (m.at < end || body.slice(m.at, m.at + token.length) !== token)
      return "mention_misplaced";
    end = m.at + token.length;
  }
  return null;
}

/**
 * Checks the fields of a `comment` create (the post: its record, whether
 * it is to the requester, its body and mentions) or a `comment_version`
 * create (an edit's or withdrawal's `comment_id`, `kind`, body and
 * mentions), as the sync registry lets a device send them. The server and
 * the phone both use it; null when the shape is fine.
 */
export function commentProblem(
  table: "comment" | "comment_version",
  fields: Readonly<Record<string, unknown>>,
): CommentProblem | null {
  if (table === "comment") {
    const record = recordOf(fields);
    if (!record) return "bad_record";
    const toRequester = fields.to_requester ?? false;
    if (
      typeof toRequester !== "boolean" ||
      (toRequester && record.table !== "request")
    )
      return "bad_to_requester";
    return bodyProblem(fields.body, fields.mentions);
  }
  if (!isId(fields.comment_id)) return "bad_comment";
  if (fields.kind === "withdraw") {
    const mentions = commentMentionsOf(fields.mentions);
    return (fields.body ?? null) !== null || (mentions && mentions.length > 0)
      ? "withdraw_has_body"
      : null;
  }
  if (fields.kind !== "edit") return "bad_kind";
  return bodyProblem(fields.body, fields.mentions);
}

// Who.

/**
 * Who is looking: the person, and their roles at the record's site
 * (company-level roles included) or, for a contractor guest, `guest` and no
 * roles. The shape `viewerMay` takes, plus who they are.
 */
export interface CommentViewer {
  id: string;
  name: string;
  roles: readonly Role[];
  guest?: boolean;
}

/** The record being commented on: for a work order, who it is assigned to (a guest only ever as one of `assignee_ids`). */
export type CommentTarget =
  | ({ table: "work_order"; id: string } & Pick<WorkOrderPlan, "assignee_ids">)
  | { table: Exclude<CommentTable, "work_order">; id: string };

/** Supervisors, Managers and Admins see earlier versions and withdrawn words (rule 6); never a guest. */
export function seesCommentHistory(
  viewer: Pick<CommentViewer, "roles" | "guest">,
): boolean {
  return (
    !viewer.guest && viewer.roles.some((r) => COMMENT_HISTORY_ROLES.includes(r))
  );
}

const guestOn = (personId: string, record: CommentTarget): boolean =>
  record.table === "work_order" && record.assignee_ids.includes(personId);

/**
 * Comments on a record and mentions people (rule 2): every role at the site
 * but Requester and Viewer, and a guest only on work orders assigned to
 * them. Closed and Cancelled work and Retired assets take comments too
 * (rule 7).
 */
export function mayComment(
  viewer: CommentViewer,
  record: CommentTarget,
): boolean {
  if (viewer.guest) return guestOn(viewer.id, record);
  return viewerMay(viewer, "commentOnRecords");
}

/** Posts a message to the requester on a request (rule 8): the Planner. */
export function mayMessageRequester(
  viewer: Pick<CommentViewer, "roles" | "guest">,
): boolean {
  return !viewer.guest && viewer.roles.some((r) => can(r, "messageRequester"));
}

/**
 * Whether someone at the site reads a record's comments (rules 1 and 8):
 * an active person whose roles read the site's records, or a guest on a
 * work order assigned to them. A Requester reads only messages to them, so
 * is never a reader here.
 */
function readsComments(person: SitePerson, record: CommentTarget): boolean {
  if (!person.active) return false;
  if (person.guest) return guestOn(person.id, record);
  return person.roles.some((r) => can(r, "readSiteRecords"));
}

/** Someone the mention picker offers. `detail` is their roles, `Guest`, or a crew's size. */
export interface Mentionable {
  kind: "person" | "crew";
  id: string;
  name: string;
  detail: string;
}

/**
 * Who a comment on `record` may mention (rule 3): the people who read it
 * (site members, and guests on a work order assigned to them) and the
 * site's live crews, people first, each by name. The server keeps only
 * mentions this list holds.
 */
export function mentionable(input: {
  members: readonly SitePerson[];
  guests: readonly SitePerson[];
  crews: readonly Pick<
    SiteCrew,
    "id" | "name" | "member_ids" | "archived_at"
  >[];
  record: CommentTarget;
}): Mentionable[] {
  const seen = new Set<string>();
  const people: Mentionable[] = [];
  for (const person of [...input.members, ...input.guests]) {
    if (seen.has(person.id) || !readsComments(person, input.record)) continue;
    seen.add(person.id);
    people.push({
      kind: "person",
      id: person.id,
      name: person.name,
      detail: person.guest
        ? t("session.comments.guest")
        : inRoleOrder(person.roles).map(roleName).join(", "),
    });
  }
  const crews: Mentionable[] = input.crews
    .filter((crew) => crew.archived_at === null)
    .map((crew) => ({
      kind: "crew" as const,
      id: crew.id,
      name: crew.name,
      detail: t("session.comments.crewSize", {
        count: crew.member_ids.length,
      }),
    }));
  const byName = (a: Mentionable, b: Mentionable) =>
    a.name.localeCompare(b.name);
  return [...people.sort(byName), ...crews.sort(byName)];
}

// What shows.

/** Versions in the order they happened: by number, then those still on the device by time made. */
function versionOrder(
  a: Pick<CommentVersionRow, "number" | "made_at" | "id">,
  b: Pick<CommentVersionRow, "number" | "made_at" | "id">,
): number {
  if (a.number !== null && b.number !== null) return a.number - b.number;
  if (a.number !== null) return -1;
  if (b.number !== null) return 1;
  return a.made_at.localeCompare(b.made_at) || a.id.localeCompare(b.id);
}

/**
 * What a viewer sees of versions (rule 6, design decision 8): with history,
 * every version; without, only each comment's current one (the latest to
 * reach Hum, or queued after it on this device). When that is a withdrawal
 * it is the only row, so the words are gone. In version order per comment.
 */
export function visibleVersions<
  V extends Pick<CommentVersionRow, "comment_id" | "number" | "made_at" | "id">,
>(versions: readonly V[], seesHistory: boolean): V[] {
  const byComment = new Map<string, V[]>();
  for (const v of versions) {
    const list = byComment.get(v.comment_id) ?? [];
    list.push(v);
    byComment.set(v.comment_id, list);
  }
  return [...byComment.values()].flatMap((list) => {
    const ordered = list.sort(versionOrder);
    const current = ordered.at(-1);
    return seesHistory ? ordered : current ? [current] : [];
  });
}

/** One entry of a comment's history, newest first. `number` is null while on this device. */
export interface CommentHistoryEntry {
  number: number | null;
  kind: CommentVersionKind;
  body: string | null;
  at: string;
}

/** One comment as a screen shows it. */
export interface CommentView {
  id: string;
  record: CommentRecordRef;
  /** The role then; null for a guest (shown as Guest) or before Hum stamps it. */
  author: { id: string; name: string; role: Role | null };
  /**
   * Set when an agent or integration wrote it, never shown as a person's:
   * its kind, and who confirmed the words now shown (null: under a grant).
   */
  program?: { kind: AgentKind; confirmed: CommentConfirmed | null };
  /** By the device's clock: the thread's order (rule 5). */
  madeAt: string;
  /** When it reached Hum; null while only on this device. */
  reachedAt: string | null;
  madeOffline: boolean;
  /** The current words; null once withdrawn. */
  body: string | null;
  mentions: CommentMention[];
  withdrawn: { name: string; at: string } | null;
  /** The current version is an edit (shown to everyone who reads it). */
  edited: boolean;
  /** History viewers only, and only when there are earlier versions or a withdrawal. */
  history: CommentHistoryEntry[] | null;
  /** The author's own, reached Hum and not withdrawn: time left to edit; null otherwise. */
  editLeftMs: number | null;
  /** The author may edit: still on this device (the 15 minutes haven't started) or time left. */
  mayEdit: boolean;
  /** The author may withdraw at any time, until withdrawn. */
  mayWithdraw: boolean;
  toRequester: boolean;
  /** A request's comment shown on the work order it went into (rule 9). */
  carriedFrom: CarriedFrom | null;
  photos: { id: string; verified: boolean; durationMs?: number }[];
  /** A photo isn't verified yet (and isn't marked Missing): the comment shows Uploading (rule 4). */
  uploading: boolean;
}

const msOf = (iso: string): number => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
};

/** Newest first by device time, ties by id (design decision 11, reversed). */
const newestFirst = (
  a: { madeAt: string; id: string },
  b: { madeAt: string; id: string },
): number => msOf(b.madeAt) - msOf(a.madeAt) || b.id.localeCompare(a.id);

/**
 * A record's thread, newest first by the time each comment was made on its
 * device. `comments` are the record's own and, on a work order, those
 * carried from requests listed in `carried`. A comment still on this device
 * is always the viewer's (only its author's device holds it unsent), and
 * shows its queued words until Hum's version 1 arrives. A comment with no
 * words yet (its version not pulled) is left out. `now` is `Date.now()`.
 */
export function commentThread(input: {
  comments: readonly CommentRow[];
  versions: readonly CommentVersionRow[];
  media: readonly CommentPhoto[];
  viewer: CommentViewer;
  now: number;
  carried?: readonly CarriedFrom[];
  /** Granted by the thread API for online readers. */
  historyAccess?: boolean;
}): CommentView[] {
  const { viewer, now } = input;
  const history = input.historyAccess ?? seesCommentHistory(viewer);
  const versionsOf = new Map<string, CommentVersionRow[]>();
  for (const v of input.versions) {
    const list = versionsOf.get(v.comment_id) ?? [];
    list.push(v);
    versionsOf.set(v.comment_id, list);
  }
  const carried = new Map(
    (input.carried ?? []).map((c) => [c.request_id, c] as const),
  );

  const views: CommentView[] = [];
  for (const c of input.comments) {
    let all = versionsOf.get(c.id) ?? [];
    if (all.length === 0 && c.body !== null)
      all = [
        {
          id: c.id,
          site_id: c.site_id,
          comment_id: c.id,
          number: null,
          kind: "post",
          body: c.body,
          mentions: c.mentions,
          author_id: c.author_id,
          author_name: c.author_name,
          made_at: c.made_at,
          made_offline: c.made_offline,
          created_at: null,
        },
      ];
    const shown = visibleVersions(all, history);
    const current = shown.at(-1);
    if (!current) continue;

    const local = c.created_at === null;
    const authorId = local ? viewer.id : c.author_id;
    const own = authorId === viewer.id;
    const withdrawn =
      current.kind === "withdraw"
        ? {
            name:
              c.program?.name ||
              current.author_name ||
              (local ? viewer.name : c.author_name),
            at: current.made_at,
          }
        : null;
    const left =
      own && !withdrawn && c.created_at !== null
        ? msOf(c.created_at) + COMMENT_EDIT_MS - now
        : null;
    const editLeftMs = left !== null && left > 0 ? left : null;
    const photos = input.media.filter(
      (m) =>
        m.comment_id === c.id &&
        m.deleted_at === null &&
        m.purged_at === null &&
        (m.duration_ms === undefined ||
          mayPlayRecording(viewer.roles, authorId, viewer.id)),
    );
    const carriedFrom =
      c.record.table === "request" ? (carried.get(c.record.id) ?? null) : null;

    views.push({
      id: c.id,
      record: c.record,
      author: {
        id: authorId,
        name:
          c.program?.name ??
          (local ? c.author_name || viewer.name : c.author_name),
        role: c.author_role,
      },
      ...(c.program
        ? {
            program: {
              kind: c.program.kind,
              confirmed: current.confirmed ?? null,
            },
          }
        : {}),
      madeAt: c.made_at,
      reachedAt: c.created_at,
      madeOffline: c.made_offline,
      body: withdrawn ? null : current.body,
      mentions: withdrawn ? [] : current.mentions,
      withdrawn,
      edited: !withdrawn && current.kind === "edit",
      history:
        history && shown.length > 1
          ? [...shown].reverse().map((v) => ({
              number: v.number,
              kind: v.kind,
              body: v.body,
              at: v.made_at,
            }))
          : null,
      editLeftMs,
      mayEdit: own && !withdrawn && (local || editLeftMs !== null),
      mayWithdraw: own && !withdrawn,
      toRequester: c.to_requester,
      carriedFrom,
      photos: photos.map((m) => ({
        id: m.id,
        verified: m.verified_at !== null,
        ...(m.duration_ms !== undefined ? { durationMs: m.duration_ms } : {}),
      })),
      uploading: photos.some(
        (m) => m.verified_at === null && m.missing === null,
      ),
    });
  }
  return views.sort(newestFirst);
}

/**
 * What a program's comment ends with: `Confirmed by Priya Nair`, or
 * `Written under grant`. Null for a person's, and once withdrawn.
 */
export function commentProgramLine(
  view: Pick<CommentView, "program" | "withdrawn">,
): string | null {
  if (!view.program || view.withdrawn) return null;
  const { confirmed } = view.program;
  if (!confirmed) return t("session.comments.underGrant");
  return confirmed.edited
    ? t("session.comments.editedAndConfirmedBy", { name: confirmed.by_name })
    : t("session.comments.confirmedBy", { name: confirmed.by_name });
}

/** A piece of a body: plain text, or a mention to show bold (`@Dana Reyes`). */
export interface CommentSegment {
  text: string;
  mention?: CommentMention;
}

/**
 * A body cut into text and mentions for showing. A mention that doesn't
 * sit at its `at` as `@label`, or overlaps an earlier one, stays plain text.
 */
export function mentionSegments(
  body: string,
  mentions: readonly CommentMention[],
): CommentSegment[] {
  const out: CommentSegment[] = [];
  let cursor = 0;
  for (const mention of [...mentions].sort((a, b) => a.at - b.at)) {
    const token = `@${mention.label}`;
    if (
      mention.at < cursor ||
      body.slice(mention.at, mention.at + token.length) !== token
    )
      continue;
    if (mention.at > cursor) out.push({ text: body.slice(cursor, mention.at) });
    out.push({ text: token, mention });
    cursor = mention.at + token.length;
  }
  if (cursor < body.length) out.push({ text: body.slice(cursor) });
  return out;
}

/** One line of a record's Activity with its comments merged in (rule 11). */
export type CommentActivityItem<E> =
  | { kind: "entry"; entry: E }
  | { kind: "comment"; comment: CommentView }
  /** A run of comments carried from one request, side by side in time: `From request · <place>`. */
  | {
      kind: "carried";
      from: CarriedFrom;
      label: string;
      comments: CommentView[];
    };

/**
 * Merges a record's change entries and its thread into one Activity,
 * newest first by device time (`sortAtOf` gives an entry's, as audit
 * entries sort). Each run of carried comments next to each other from the
 * same request is one group, so an approval or merge entry sits between the
 * comments made before and after it. At the same moment an entry comes
 * before a comment; comments keep the thread's order.
 */
export function commentActivity<E>(
  entries: readonly E[],
  comments: readonly CommentView[],
  sortAtOf: (entry: E) => string,
): CommentActivityItem<E>[] {
  type Line = { at: number; entry: E } | { at: number; comment: CommentView };
  const lines: Line[] = [
    ...entries.map((entry) => ({ at: msOf(sortAtOf(entry)), entry })),
    ...[...comments]
      .sort(newestFirst)
      .map((comment) => ({ at: msOf(comment.madeAt), comment })),
  ];
  lines.sort((a, b) => b.at - a.at);

  const out: CommentActivityItem<E>[] = [];
  for (const line of lines) {
    if ("entry" in line) {
      out.push({ kind: "entry", entry: line.entry });
      continue;
    }
    const { comment } = line;
    const from = comment.carriedFrom;
    const last = out.at(-1);
    if (!from) out.push({ kind: "comment", comment });
    else if (
      last?.kind === "carried" &&
      last.from.request_id === from.request_id
    )
      last.comments.push(comment);
    else
      out.push({
        kind: "carried",
        from,
        label: t("session.comments.carriedFrom", { place: from.place }),
        comments: [comment],
      });
  }
  return out;
}

/**
 * Where a message to the requester reaches them (rule 8). Today only their
 * request's status page: no email goes out yet (#413 sends it, and adds the
 * email reach when the request carries one).
 */
export type RequesterReach = "status_page";

export function requesterReach(_request: { id: string }): RequesterReach {
  return "status_page";
}

/** Keep mention offsets in UTF-16 when a person changes the surrounding text. */
export function moveCommentMentions(
  before: string,
  after: string,
  mentions: readonly CommentMention[],
): CommentMention[] {
  if (before === after) return [...mentions];
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = before.length;
  let nextEnd = after.length;
  while (
    end > start &&
    nextEnd > start &&
    before[end - 1] === after[nextEnd - 1]
  ) {
    end--;
    nextEnd--;
  }
  return mentions.flatMap((mention) => {
    if (mention.at + mention.label.length + 1 <= start) return [mention];
    if (mention.at >= end)
      return [{ ...mention, at: mention.at + nextEnd - end }];
    return [];
  });
}

export function commentMentionQuery(body: string, caret: number) {
  const before = body.slice(0, caret);
  const match = /(?:^|\s)@([^@\n]*)$/.exec(before);
  return match
    ? { start: caret - (match[1]?.length ?? 0) - 1, query: match[1] ?? "" }
    : null;
}

/** Composer field values keep their offsets when whitespace is removed at either end. */
export function trimCommentDraft(
  body: string,
  mentions: readonly CommentMention[],
) {
  const trimmed = body.trim();
  const start = body.length - body.trimStart().length;
  return {
    body: trimmed,
    mentions: mentions.flatMap((mention) => {
      const at = mention.at - start;
      return at >= 0 &&
        trimmed.slice(at, at + mention.label.length + 1) === `@${mention.label}`
        ? [{ ...mention, at }]
        : [];
    }),
  };
}
