import type { ActorTx } from "@hum/db";
import {
  type AgentProposalComment,
  COMMENT_EDIT_MS,
  type CommentMention,
  type CommentRefusal,
  commentMentionsOf,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import type { StoredValues } from "./agent-fields.ts";
import {
  applyComment,
  applyCommentVersion,
  type CommentAuthor,
  type CommentError,
  latestCommentVersion,
} from "./comments.ts";

/**
 * A comment an agent or integration writes on a work order (#1473): what its
 * proposal holds, the comment it edits, and the write. Every check, and who
 * is told, is the person's own comment's (`./comments.ts`), except that a
 * mention of someone who can't read the work order is refused, not dropped.
 */

type Db = Pool | PoolClient;

export interface ProgramWords {
  body: string;
  mentions: CommentMention[];
}

/** A program's own write on a comment, and the comment it is about; none for a new one. */
export type ProgramComment =
  | ({ kind: "post"; commentId: null } & ProgramWords)
  | ({ kind: "edit"; commentId: string } & ProgramWords)
  | { kind: "withdraw"; commentId: string };

/**
 * Words without the space around them, as the composer sends a person's. Each
 * mention moves with them; a misplaced one stays, for the write to refuse.
 */
export function trimWords({ body, mentions }: ProgramWords): ProgramWords {
  const cut = body.length - body.trimStart().length;
  return {
    body: body.trim(),
    mentions: mentions.map((m) => ({ ...m, at: Math.max(0, m.at - cut) })),
  };
}

/** The words a program sends. It can't name an author, an ID or a requester; a photo isn't taken. */
export function parseProgramWords(
  fields: Record<string, unknown>,
): ProgramWords | null {
  const { body, mentions, ...rest } = fields;
  const named = commentMentionsOf(mentions);
  return typeof body === "string" && named && Object.keys(rest).length === 0
    ? trimWords({ body, mentions: named })
    : null;
}

/** Words as a proposal stores them: the row's own text, and who it mentions beside it. */
export function commentValues({ body, mentions }: ProgramWords): StoredValues {
  return { comment: body, mentions };
}

export function commentWordsOf(values: StoredValues): ProgramWords {
  return {
    body: String(values.comment ?? ""),
    mentions: commentMentionsOf(values.mentions) ?? [],
  };
}

/** A program's comment as it stands: its latest version, and until when it may be edited. */
export interface CommentNow {
  id: string;
  work_order_id: string | null;
  created_by: string;
  version: number;
  version_id: string;
  withdrawn: boolean;
  words: ProgramWords;
  /**
   * The end of the author's 15 minutes (Comments rule 6), as the database
   * counts them: an edit, or a person's confirm of one, reaches Hum by then.
   */
  edit_until: Date;
  /** Whether the database's clock is past `edit_until`. */
  over: boolean;
}

export async function readCommentNow(
  db: Db,
  id: string,
  lock = false,
): Promise<CommentNow | null> {
  // The versions' own lock (`hum_comment_version_rules`), so none is added meanwhile.
  if (lock)
    await db.query("SELECT 1 FROM comment WHERE id = $1 FOR UPDATE", [id]);
  const { rows } = await db.query<{
    id: string;
    work_order_id: string | null;
    created_by: string;
    created_at: Date;
    over: boolean;
    number: number;
    version_id: string;
    kind: string;
    body: string | null;
    mentions: unknown;
  }>(
    `SELECT c.id, c.work_order_id, c.created_by, c.created_at,
       clock_timestamp() > c.created_at + interval '15 minutes' AS over,
       v.number, v.id AS version_id, v.kind, v.body, v.mentions
     FROM comment c JOIN comment_version v ON v.comment_id = c.id
     WHERE c.id = $1 AND ${latestCommentVersion("v")}`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    work_order_id: row.work_order_id,
    created_by: row.created_by,
    version: row.number,
    version_id: row.version_id,
    withdrawn: row.kind === "withdraw",
    words: {
      body: row.body ?? "",
      mentions: commentMentionsOf(row.mentions) ?? [],
    },
    edit_until: new Date(row.created_at.getTime() + COMMENT_EDIT_MS),
    over: row.over,
  };
}

export async function readCommentVersionWords(
  db: Db,
  id: string,
  version: number,
): Promise<ProgramWords | null> {
  const { rows } = await db.query<{ body: string | null; mentions: unknown }>(
    `SELECT body, mentions FROM comment_version
     WHERE comment_id = $1 AND number = $2 AND kind <> 'withdraw'`,
    [id, version],
  );
  const row = rows[0];
  return row
    ? { body: row.body ?? "", mentions: commentMentionsOf(row.mentions) ?? [] }
    : null;
}

const mentionKey = (m: CommentMention) => `${m.kind}:${m.id}`;

/** Who a proposal's words tell once confirmed: those `before` didn't name, each once. */
export function tells(
  words: ProgramWords,
  before: ProgramWords | null,
): AgentProposalComment["tells"] {
  const had = new Set(before?.mentions.map(mentionKey));
  const added = new Map(
    words.mentions
      .filter((m) => !had.has(mentionKey(m)))
      .map((m) => [mentionKey(m), m.label]),
  );
  return [...added.values()];
}

const REFUSED: readonly CommentRefusal["error"][] = [
  "comment_input_invalid",
  "mention_refused",
  "comment_not_author",
  "comment_edit_window",
  "comment_withdrawn",
];

/** A rule the database refused about a comment. */
export function commentRefusal(err: unknown): CommentRefusal | null {
  if (!(err instanceof pg.DatabaseError)) return null;
  const error = REFUSED.find((r) => r === err.message);
  return error ? { error } : null;
}

function refusalOf(
  err: CommentError,
): CommentRefusal | { error: "not_found" | "role_refused" } {
  if (err.error === "not_found") return { error: "not_found" };
  const named = REFUSED.find((r) => r === err.detail || r === err.error);
  if (named) return { error: named };
  return err.error === "role_refused"
    ? { error: "role_refused" }
    : { error: "comment_input_invalid" };
}

/**
 * Writes it as `tx.actor`, or as `author` when `tx.actor` confirms that
 * program's proposal. `id` is the new version's, and a new comment's too.
 */
export async function writeProgramComment(
  tx: ActorTx,
  order: { id: string; site_id: string },
  id: string,
  call: ProgramComment,
  author?: CommentAuthor,
): Promise<{ ok: true } | ReturnType<typeof refusalOf>> {
  const input = {
    id,
    site: order.site_id,
    madeAt: null,
    offline: false,
    exactMentions: true,
    ...(author ? { author } : {}),
  };
  const done =
    call.kind === "post"
      ? await applyComment(tx, {
          ...input,
          fields: {
            work_order_id: order.id,
            body: call.body,
            mentions: call.mentions,
          },
        })
      : await applyCommentVersion(tx, {
          ...input,
          fields: {
            comment_id: call.commentId,
            kind: call.kind,
            ...(call.kind === "edit"
              ? { body: call.body, mentions: call.mentions }
              : {}),
          },
        });
  return "error" in done ? refusalOf(done) : { ok: true };
}
