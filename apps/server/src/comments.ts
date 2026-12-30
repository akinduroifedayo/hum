import { isDeepStrictEqual } from "node:util";
import { type ActorTx, withActor } from "@hum/db";
import {
  type AgentKind,
  COMMENT_TABLES,
  type CommentMention,
  type CommentRecordRef,
  type CommentTarget,
  commentMentionsOf,
  commentProblem,
  isRole,
  mentionable,
  programInText,
  type RequestMessage,
  requesterReach,
  seesCommentHistory,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, heldList, mayDo, rolesAt, rolesOnWorkOrder } from "./access.ts";
import { asSystem } from "./close-out.ts";
import { crewMembers, emitEvent } from "./events.ts";
import type { PurchaseOrderRead } from "./purchasing.ts";
import { emailUpdatesOf, type SiteCanEmail } from "./request-email.ts";

type Db = Pool | PoolClient;
type Fields = Readonly<Record<string, unknown>>;
type EntryTable = "comment" | "comment_version";
type ErrorCode =
  | "not_found"
  | "role_refused"
  | "invalid"
  | "comment_edit_window";
export type CommentError = { error: ErrorCode; detail?: string };
/** The agent or integration whose comment `tx.actor` confirms, with the role it asked in. */
export interface CommentAuthor {
  id: string;
  role: string;
  company: boolean;
}
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function commentId(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value)
    ? value.toLowerCase()
    : null;
}

export function commentRecord(
  table: unknown,
  id: unknown,
): CommentRecordRef | null {
  const key = commentId(id);
  for (const candidate of COMMENT_TABLES)
    if (candidate === table && key) return { table: candidate, id: key };
  return null;
}

export function commentParent(fields: Fields): CommentRecordRef | null {
  for (const table of COMMENT_TABLES) {
    const ref = commentRecord(table, fields[`${table}_id`]);
    if (ref) return ref;
  }
  return null;
}

export async function commentOwner(db: Db, id: string) {
  const { rows } = await db.query<{
    id: string;
    site_id: string;
    work_order_id: string | null;
    request_id: string | null;
    asset_id: string | null;
    purchase_order_id: string | null;
    to_requester: boolean;
    created_by: string;
  }>("SELECT * FROM comment WHERE id = $1", [id]);
  return rows[0];
}

async function targetOf(db: Db, ref: CommentRecordRef) {
  const { rows } = await db.query<{
    site_id: string;
    assignee_ids: string[] | null;
    created_by: string;
  }>(
    `SELECT r.site_id, r.created_by,
      ${ref.table === "work_order" ? "r.assignee_ids" : "NULL"} AS assignee_ids
    FROM ${ref.table} r JOIN site s ON s.id = r.site_id
    WHERE r.id = $1 AND r.deleted_at IS NULL AND s.deleted_at IS NULL
      ${ref.table === "work_order" || ref.table === "asset" ? "AND r.undone_at IS NULL" : ""}`,
    [ref.id],
  );
  const row = rows[0];
  if (!row) return null;
  const target: CommentTarget =
    ref.table === "work_order"
      ? { ...ref, table: "work_order", assignee_ids: row.assignee_ids ?? [] }
      : { ...ref, table: ref.table };
  return { ...row, target };
}

async function readers(
  db: Db,
  site: string,
  record: CommentTarget,
  purchaseOrderRead?: PurchaseOrderRead,
) {
  const { rows } = await db.query<{
    id: string;
    name: string;
    company_role: string | null;
    roles: string[] | null;
    guest: boolean;
  }>(
    `SELECT p.id, p.name, p.company_role, m.roles,
        hum_site_guest(s.id, p.id::text) AS guest
      FROM site s JOIN person p ON p.organisation_id = s.organisation_id
      LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = p.id::text AND m.deleted_at IS NULL
      WHERE s.id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
        -- An outside agent is never mentioned or told (issue 571).
        AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
        AND (p.company_role IS NOT NULL OR m.id IS NOT NULL
          OR hum_site_guest(s.id, p.id::text))`,
    [site],
  );
  const crews = await db.query<{
    id: string;
    name: string;
    member_ids: string[];
    archived_at: null;
  }>(
    "SELECT id, name, member_ids, archived_at FROM site_crew WHERE site_id = $1 AND deleted_at IS NULL AND archived_at IS NULL",
    [site],
  );
  const allowed = new Set<string>();
  if (record.table === "purchase_order" && purchaseOrderRead) {
    for (const row of rows) {
      if (await purchaseOrderRead(db, row.id, record.id)) allowed.add(row.id);
    }
  }
  const people = rows
    .filter((row) => record.table !== "purchase_order" || allowed.has(row.id))
    .map(({ id, name, company_role, roles, guest }) => ({
      id,
      name,
      roles: [
        ...new Set(
          [...(company_role ? [company_role] : []), ...(roles ?? [])].filter(
            isRole,
          ),
        ),
      ],
      active: true,
      ...(guest ? { guest: true as const } : {}),
    }));
  return mentionable({
    members: people.filter((p) => !p.guest),
    guests: people.filter((p) => p.guest),
    crews:
      record.table === "purchase_order"
        ? crews.rows.filter((crew) =>
            crew.member_ids.some((id) => allowed.has(id)),
          )
        : crews.rows,
    record,
  });
}

async function keptMentions(
  db: Db,
  site: string,
  target: CommentTarget,
  value: unknown,
  purchaseOrderRead?: PurchaseOrderRead,
) {
  const given = commentMentionsOf(value) ?? [];
  if (given.length === 0) return given;
  const allowed = new Set(
    (await readers(db, site, target, purchaseOrderRead)).map(
      (m) => `${m.kind}:${m.id}`,
    ),
  );
  return given.filter((m) => allowed.has(`${m.kind}:${m.id}`));
}

export function latestCommentVersion(row: string): string {
  return `NOT EXISTS (SELECT 1 FROM comment_version later
    WHERE later.comment_id = ${row}.comment_id AND later.number > ${row}.number)`;
}

/**
 * SQL: what a comment (or its version, with `version`) adds to its row when
 * an agent or integration wrote it (#1473): the program, and who confirmed a
 * version's words. Its author's name says what it is, for a client that
 * doesn't know `program_name`.
 */
export function programFields(row: string, version = false): string {
  const named = (kind: AgentKind) =>
    // i18n-ignore: the place SQL puts the name
    pg.escapeLiteral(programInText({ kind, name: "{name}" }));
  // i18n-ignore: SQL
  const program = `, 'program_name', ${row}.author_name, 'program_kind', ag.kind`;
  return `coalesce((SELECT jsonb_build_object(
      'author_name', replace(CASE ag.kind WHEN 'integration' THEN ${named("integration")}
        ELSE ${named("agent")} END, '{name}', ${row}.author_name)
      ${version ? "" : program})
      ${
        version
          ? `|| coalesce((SELECT jsonb_build_object('confirmed', jsonb_build_object(
              'by_name', d.name, 'edited', p.decision -> 'outcomes' ->> 'comment' = 'edited'))
            FROM agent_proposal p JOIN person d ON d.id = p.decided_by
            WHERE p.id = ${row}.id AND p.status = 'confirmed'), '{}')`
          : ""
      }
    FROM agent ag WHERE ag.id::text = ${row}.created_by), '{}')`;
}

/** The messages each request's sender reads, in their current words. */
export async function requesterMessagesOf(
  db: Db,
  requests: readonly string[],
): Promise<
  { request_id: string; version_id: string; message: RequestMessage }[]
> {
  const { rows } = await db.query<
    RequestMessage & { request_id: string; version_id: string }
  >(
    `SELECT c.request_id, v.id AS version_id, c.id, v.body,
            c.made_at::text AS sent_at, v.number > 1 AS edited
     FROM comment c JOIN comment_version v ON v.comment_id = c.id
     WHERE c.request_id = ANY($1::uuid[]) AND c.to_requester AND v.kind <> 'withdraw'
       AND ${latestCommentVersion("v")} ORDER BY c.made_at, c.id`,
    [requests],
  );
  return rows.map(({ request_id, version_id, ...message }) => ({
    request_id,
    version_id,
    message,
  }));
}

export async function requesterMessages(
  db: Db,
  request: string,
): Promise<RequestMessage[]> {
  return (await requesterMessagesOf(db, [request])).map((m) => m.message);
}

/** A work order's comments for the close-out drafter; a program's names it as one. */
export async function workCommentSources(db: Db, workOrder: string) {
  const { rows } = await db.query<{
    id: string;
    author: string;
    made_at: string;
    body: string;
  }>(
    `SELECT c.id, coalesce(${programFields("c")} ->> 'author_name', c.author_name) AS author,
            c.made_at::text, v.body
     FROM comment c JOIN comment_version v ON v.comment_id = c.id
     WHERE (c.work_order_id = $1 OR c.request_id IN
       (SELECT id FROM request WHERE work_order_id = $1 AND deleted_at IS NULL))
       AND v.kind <> 'withdraw' AND ${latestCommentVersion("v")}
     ORDER BY c.made_at, c.id`,
    [workOrder],
  );
  return rows;
}

export async function readThread(
  db: Db,
  person: string,
  ref: CommentRecordRef,
  mail?: SiteCanEmail,
  purchaseOrderRead?: PurchaseOrderRead,
) {
  const parent = await targetOf(db, ref);
  if (
    !parent ||
    (ref.table === "purchase_order" &&
      !(await purchaseOrderRead?.(db, person, ref.id)))
  )
    return { error: "not_found" } as const;
  const held =
    ref.table === "work_order"
      ? await rolesOnWorkOrder(db, person, {
          id: ref.id,
          site_id: parent.site_id,
        })
      : await rolesAt(db, person, parent.site_id);
  const reads = mayDo(held, "readSiteRecords");
  const requester =
    !reads &&
    ref.table === "request" &&
    parent.created_by === person &&
    held.site.includes("Requester");
  if (!reads && !requester) return { error: "not_found" } as const;
  const history = seesCommentHistory({
    roles: heldList(held),
    guest: held.guest,
  });
  const carried =
    ref.table === "work_order" && !held.guest
      ? (
          await db.query<{
            request_id: string;
            place: string;
            sent_at: string;
          }>(
            `SELECT r.id AS request_id, coalesce(a.name, l.name) AS place,
              to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sent_at
       FROM request r JOIN location l ON l.id = r.location_id
       LEFT JOIN asset a ON a.id = r.asset_id WHERE r.work_order_id = $1 AND r.deleted_at IS NULL`,
            [ref.id],
          )
        ).rows
      : [];
  const selection = `c.site_id = $1 AND (c.${ref.table}_id = $2 OR c.request_id = ANY($3::uuid[]))`;
  const args = [parent.site_id, ref.id, carried.map((r) => r.request_id)];
  const result = await db.query<{
    comment: Fields;
    versions: Fields[];
    media: Fields[];
  }>(
    `SELECT to_jsonb(c) - 'sync_txid' || ${programFields("c")} AS comment,
        (SELECT jsonb_agg(to_jsonb(v) - 'sync_txid' || ${programFields("v", true)} ORDER BY v.number)
         FROM comment_version v WHERE v.comment_id = c.id
         AND (${history ? "true" : latestCommentVersion("v")})) AS versions,
        coalesce((SELECT jsonb_agg(to_jsonb(m) - 'sync_txid' - 'peaks' ORDER BY m.created_at, m.id)
          FROM media m WHERE m.comment_id = c.id AND m.deleted_at IS NULL AND m.purged_at IS NULL), '[]') AS media
       FROM comment c WHERE ${selection}
       ${
         requester
           ? `AND c.to_requester AND EXISTS (
         SELECT 1 FROM comment_version v WHERE v.comment_id = c.id
           AND v.kind <> 'withdraw' AND ${latestCommentVersion("v")})`
           : ""
       }
       ORDER BY c.made_at, c.id`,
    args,
  );
  const mayComment = mayDo(held, "commentOnRecords");
  const mayMessageRequester =
    ref.table === "request" && mayDo(held, "messageRequester");
  return {
    comments: result.rows.map((r) => r.comment),
    versions: result.rows.flatMap((r) => r.versions),
    media: result.rows.flatMap((r) => r.media),
    carried,
    viewer: {
      may_comment: mayComment,
      may_message_requester: mayMessageRequester,
      sees_history: history,
    },
    mentionable: mayComment
      ? await readers(db, parent.site_id, parent.target, purchaseOrderRead)
      : [],
    ...(ref.table === "request"
      ? {
          requester: {
            reach: requesterReach(ref),
            ...(mayMessageRequester && (await mail?.(parent.site_id))
              ? {
                  email_updates: (await emailUpdatesOf(db, [ref.id])).get(
                    ref.id,
                  ),
                }
              : {}),
          },
        }
      : {}),
  };
}

type CommentAttachment = {
  id: string;
  mime_type: "image/jpeg" | "audio/mp4";
  duration_ms: number | null;
  byte_size: number;
  part_size: number;
  part_count: number;
  digest: string;
};

export function commentPhotos(value: unknown): CommentAttachment[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const photos: CommentAttachment[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object") return null;
    const { mime_type, byte_size, part_size, part_count, digest } = item;
    const duration_ms = item.duration_ms ?? null;
    const id = commentId(item.id);
    if (
      !id ||
      photos.some((photo) => photo.id === id) ||
      (mime_type !== "image/jpeg" && mime_type !== "audio/mp4") ||
      (mime_type === "image/jpeg"
        ? duration_ms !== null
        : !Number.isInteger(duration_ms) ||
          duration_ms <= 0 ||
          duration_ms > 2147483647) ||
      !Number.isSafeInteger(byte_size) ||
      !Number.isSafeInteger(part_size) ||
      !Number.isSafeInteger(part_count) ||
      typeof digest !== "string" ||
      !/^[a-f\d]{64}$/.test(digest)
    )
      return null;
    photos.push({
      id,
      mime_type,
      byte_size,
      part_size,
      part_count,
      digest,
      duration_ms,
    });
  }
  return photos;
}

async function applyEntry(
  tx: ActorTx,
  table: EntryTable,
  input: {
    id: string;
    site: string;
    fields: Fields;
    madeAt: Date | null;
    offline: boolean;
    photos?: CommentAttachment[];
    purchaseOrderRead?: PurchaseOrderRead;
    /** Whose it is, when that isn't `tx.actor`: a program's, which this person confirms (#1473). */
    author?: CommentAuthor;
    /** Refuses a mention of someone who can't read the record, instead of leaving it out. */
    exactMentions?: boolean;
  },
): Promise<(CommentRecordRef & { number: number }) | CommentError> {
  const { id, site, fields, madeAt, offline, photos = [] } = input;
  const authorId = input.author?.id ?? tx.actor;
  const problem = commentProblem(table, fields);
  if (problem) return { error: "invalid", detail: problem };
  const posted = table === "comment";
  const owner = posted
    ? null
    : await commentOwner(tx.client, String(fields.comment_id));
  const ref = commentParent(owner ?? fields);
  if (!ref || (!posted && owner?.site_id !== site))
    return { error: "not_found" };
  const parent = await targetOf(tx.client, ref);
  if (
    !parent ||
    parent.site_id !== site ||
    (ref.table === "purchase_order" &&
      !(await input.purchaseOrderRead?.(tx.client, tx.actor, ref.id)))
  )
    return { error: "not_found" };
  const held =
    ref.table === "work_order"
      ? await rolesOnWorkOrder(tx.client, tx.actor, {
          id: ref.id,
          site_id: site,
        })
      : await rolesAt(tx.client, tx.actor, site);
  const toRequester = posted
    ? fields.to_requester === true
    : owner?.to_requester === true;
  const action =
    toRequester && (posted || fields.kind === "edit")
      ? "messageRequester"
      : "commentOnRecords";
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, action)) return { error: "role_refused" };
  if (owner && owner.created_by !== authorId)
    return { error: "role_refused", detail: "comment_not_author" };
  if (
    photos.length &&
    ref.table !== "work_order" &&
    ref.table !== "purchase_order"
  )
    return { error: "invalid", detail: "media_comment_missing" };

  if (
    ref.table !== "purchase_order" &&
    photos.some((attachment) => attachment.mime_type === "audio/mp4")
  )
    return { error: "invalid", detail: "media_comment_missing" };

  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('comment-id:' || $1, 0))",
    [id],
  );
  const comment = posted ? await commentOwner(tx.client, id) : owner;
  const kind = posted ? "post" : fields.kind;
  const body = kind === "withdraw" ? null : fields.body;
  const mentions =
    kind === "withdraw"
      ? []
      : await keptMentions(
          tx.client,
          site,
          parent.target,
          fields.mentions,
          input.purchaseOrderRead,
        );
  if (
    input.exactMentions &&
    kind !== "withdraw" &&
    mentions.length !== (commentMentionsOf(fields.mentions) ?? []).length
  )
    return { error: "invalid", detail: "mention_refused" };
  const existing = await tx.client.query<{
    comment_id: string;
    number: number;
    site_id: string;
    kind: string;
    body: string | null;
    mentions: CommentMention[];
    created_by: string;
  }>(
    "SELECT comment_id, site_id, number, kind, body, mentions, created_by FROM comment_version WHERE id = $1",
    [id],
  );
  const version = existing.rows[0];
  const commentKey = posted ? id : String(fields.comment_id).toLowerCase();
  if (version || (posted && comment)) {
    if (
      version?.comment_id !== commentKey ||
      version.site_id !== site ||
      version.created_by !== authorId ||
      version.kind !== kind ||
      version.body !== body ||
      !isDeepStrictEqual(version.mentions, mentions) ||
      (posted &&
        (comment?.to_requester !== toRequester ||
          !isDeepStrictEqual(commentParent(comment), ref)))
    )
      return { error: "invalid", detail: "id_taken" };
    if (posted && input.photos !== undefined) {
      const saved = await tx.client.query<CommentAttachment>(
        `SELECT id, mime_type, byte_size::double precision AS byte_size,
          part_size, part_count, digest, duration_ms FROM media WHERE comment_id = $1 ORDER BY id`,
        [id],
      );
      if (
        !isDeepStrictEqual(
          saved.rows,
          [...photos].sort((a, b) => a.id.localeCompare(b.id)),
        )
      )
        return { error: "invalid", detail: "id_taken" };
    }
    return { ...ref, number: version.number };
  }
  /** Writes it and tells its people, as whoever the transaction acts as. */
  const save = async (tx: ActorTx) => {
    const before =
      kind === "edit"
        ? await tx.client.query<{ id: string; mentions: CommentMention[] }>(
            "SELECT id, mentions FROM comment_version WHERE comment_id = $1 ORDER BY number DESC LIMIT 1",
            [commentKey],
          )
        : null;
    if (posted) {
      await tx.client.query(
        `INSERT INTO comment (id, site_id, ${ref.table}_id, to_requester, made_at, made_offline)
      VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, site, ref.id, toRequester, madeAt, offline],
      );
    }
    const inserted = await tx.client.query<{ number: number }>(
      `INSERT INTO comment_version (id, site_id, comment_id, kind, body, mentions, made_at, made_offline)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING number`,
      [
        id,
        site,
        commentKey,
        kind,
        body,
        JSON.stringify(mentions),
        madeAt,
        offline,
      ],
    );
    const replaces = before?.rows[0]?.id;
    const changed = [
      { table: "comment", id: commentKey },
      { table: "comment_version", id, ...(replaces && { replaces }) },
    ];
    if (ref.table === "request" && toRequester && kind !== "withdraw") {
      await emitEvent(tx, {
        kind: "requester_message",
        siteId: site,
        recordId: ref.id,
        payload: { version_id: id },
        changed,
      });
    }
    // Comments rule 3 and Notifications rule 3: a mention tells who it names,
    // an edit only those it adds; a post on work tells the rest of its people.
    // A message to the requester tells no staff (ids only, never the words).
    if (!toRequester && (kind === "post" || kind === "edit")) {
      const had = new Set(
        (before?.rows[0]?.mentions ?? []).map((m) => `${m.kind}:${m.id}`),
      );
      const added = mentions.filter((m) => !had.has(`${m.kind}:${m.id}`));
      const named = (of: CommentMention["kind"]) =>
        added.filter((m) => m.kind === of).map((m) => m.id);
      const personIds = named("person");
      const crewIds = named("crew");
      if (added.length > 0) {
        await emitEvent(tx, {
          kind: "mentioned",
          recordTable: ref.table,
          siteId: site,
          recordId: ref.id,
          payload: {
            comment_id: commentKey,
            person_ids: personIds,
            crew_ids: crewIds,
          },
          changed,
        });
      }
      if (kind === "post" && ref.table === "work_order") {
        const skip = [
          ...personIds,
          ...(await crewMembers(tx.client, site, crewIds)),
        ];
        await emitEvent(tx, {
          kind: "work_commented",
          siteId: site,
          recordId: ref.id,
          payload: {
            comment_id: commentKey,
            skip_person_ids: [...new Set(skip)],
          },
          changed,
        });
      }
    }
    for (const photo of photos) {
      await tx.client.query(
        `INSERT INTO media (id, site_id, work_order_id, comment_id, kind, mime_type,
      byte_size, part_size, part_count, digest, duration_ms)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          photo.id,
          site,
          ref.table === "work_order" ? ref.id : null,
          id,
          photo.mime_type === "audio/mp4" ? "recording" : "photo",
          photo.mime_type,
          photo.byte_size,
          photo.part_size,
          photo.part_count,
          photo.digest,
          photo.duration_ms,
        ],
      );
    }
    return { ...ref, number: inserted.rows[0]?.number ?? 1 };
  };
  const { author } = input;
  if (author)
    return asSystem(
      tx,
      "program_comment",
      [author.id, author.role, String(author.company)],
      (program) => save(program),
    );
  if (held.guest)
    await tx.client.query(
      "SELECT set_config('hum.actor_role', '', true), set_config('hum.actor_company_role', '', true)",
    );
  else await actAs(tx, held, action, { siteId: site, madeAt });
  return save(tx);
}

type EntryInput = Parameters<typeof applyEntry>[2];
export const applyComment = (tx: ActorTx, input: EntryInput) =>
  applyEntry(tx, "comment", input);
export const applyCommentVersion = (tx: ActorTx, input: EntryInput) =>
  applyEntry(tx, "comment_version", input);

export function createCommentsService(
  pool: Pool,
  {
    mail,
    purchaseOrderRead,
  }: { mail?: SiteCanEmail; purchaseOrderRead?: PurchaseOrderRead } = {},
) {
  async function write(
    person: string,
    table: EntryTable,
    ref: CommentRecordRef,
    input: Omit<EntryInput, "site" | "madeAt" | "offline">,
  ) {
    try {
      return await withActor(pool, person, async (tx) => {
        const parent = await targetOf(tx.client, ref);
        if (!parent) return { error: "not_found" } as const;
        const result = await applyEntry(tx, table, {
          ...input,
          site: parent.site_id,
          madeAt: null,
          offline: false,
          purchaseOrderRead,
        });
        return "error" in result
          ? result
          : readThread(tx.client, person, result, mail, purchaseOrderRead);
      });
    } catch (err) {
      if (!(err instanceof pg.DatabaseError)) throw err;
      if (err.message === "comment_edit_window")
        return { error: "comment_edit_window" } as const;
      if (err.code === "P0001")
        return { error: "invalid", detail: err.message } as const;
      if (err.code === "23505")
        return { error: "invalid", detail: "id_taken" } as const;
      if (err.code?.startsWith("22") || err.code?.startsWith("23"))
        return {
          error: "invalid",
          detail: err.constraint ?? "bad_request",
        } as const;
      throw err;
    }
  }
  return {
    read: (person: string, ref: CommentRecordRef) =>
      readThread(pool, person, ref, mail, purchaseOrderRead),
    post: (
      person: string,
      ref: CommentRecordRef,
      id: string,
      fields: Fields,
      photos: CommentAttachment[],
    ) =>
      write(person, "comment", ref, {
        id,
        fields: { ...fields, [`${ref.table}_id`]: ref.id },
        photos,
      }),
    async version(person: string, key: string, id: string, fields: Fields) {
      const comment = await commentOwner(pool, key);
      const ref = comment ? commentParent(comment) : null;
      if (!ref) return { error: "not_found" } as const;
      return write(person, "comment_version", ref, {
        id,
        fields: { ...fields, comment_id: key },
      });
    },
  };
}

export type CommentsService = ReturnType<typeof createCommentsService>;
