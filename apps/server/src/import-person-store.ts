import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
} from "@hum/db";
import {
  emailProblem,
  holdsEmail,
  type ImportOrigin,
  type ImportSourceInfo,
  importFileNames,
  isRate,
  nameProblem,
  normaliseEmail,
  personKey,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  actingRole,
  mayDo,
  mayManagePeople,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { lockEmailOwner } from "./auth.ts";
import {
  mergePeople,
  type PersonMention,
  type PersonPreview,
  previewPeople,
} from "./import-people.ts";
import { type PeopleSite, refOf } from "./import-people-plan.ts";

type Db = Pool | PoolClient;

/**
 * Thrown so the whole import or undo rolls back. The server's log shows it, so
 * it names a record by its place, never by who it is.
 */
export class PeopleRefusedError extends Error {
  constructor(why: string, outcome?: number) {
    super(
      outcome === undefined
        ? `import refused: ${why}`
        : `import refused at record ${outcome + 1}: ${why}`,
    );
  }
}

function visibleMatches(
  db: Db,
  organisationId: string,
  site: string,
  owners: string[],
  names: string[],
  lock = "",
) {
  return db.query<{
    id: string;
    name: string;
    email: string | null;
  }>(
    `SELECT p.id,p.name,coalesce(l.email,i.email) AS email FROM person p
     LEFT JOIN login l ON l.person_id=p.id
     LEFT JOIN import_person i ON i.id=p.id AND i.site_id=$2 AND i.deleted_at IS NULL
     WHERE p.organisation_id=$1 AND p.deleted_at IS NULL
       AND (p.id=ANY($3::uuid[]) OR btrim(p.name)=ANY($4::text[]))
       AND ((l.id IS NULL AND i.id IS NOT NULL)
          OR (l.id IS NOT NULL AND l.deleted_at IS NULL AND (p.company_role IS NOT NULL
            OR EXISTS(SELECT 1 FROM site_member m WHERE m.site_id=$2 AND m.person_id=p.id::text AND m.deleted_at IS NULL AND cardinality(m.roles)>0)
            OR EXISTS(SELECT 1 FROM site_guest g WHERE g.site_id=$2 AND g.person_id=p.id))))
     ORDER BY p.id ${lock}`,
    [organisationId, site, owners, names],
  );
}
// i18n-ignore: SQL row lock clause
const SHARE = "FOR SHARE OF p";

// A preview can use an address as a label. History is readable beyond Admins.
const unsafeName = (name: string) => nameProblem(name) || holdsEmail(name);

const emailsIn = (mentions: readonly PersonMention[]) =>
  [
    ...new Set(
      mentions.flatMap(({ email }) =>
        email && !emailProblem(email) ? [normaliseEmail(email)] : [],
      ),
    ),
  ].sort();

/** Who the files' people could already be, for a preview. Locks nothing. */
export async function peopleAt(
  db: Db,
  site: string,
  mentions: readonly PersonMention[],
): Promise<PeopleSite> {
  const { rows } = await db.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id = $1",
    [site],
  );
  const organisationId = rows[0]?.organisation_id;
  if (!organisationId) return { people: [], reserved: [] };
  const owners = await db.query<{ email: string; person_id: string }>(
    `SELECT email, person_id FROM login WHERE organisation_id = $1 AND email = ANY ($2::text[])
     UNION ALL
     SELECT email, id FROM import_person
     WHERE organisation_id = $1 AND email = ANY ($2::text[]) AND deleted_at IS NULL`,
    [organisationId, emailsIn(mentions)],
  );
  const { rows: people } = await visibleMatches(
    db,
    organisationId,
    site,
    owners.rows.map((o) => o.person_id),
    mentions.map((m) => m.name),
  );
  const seen = new Set(people.map((p) => p.id));
  const workers = await db.query<{ id: string }>(
    `SELECT id FROM unnest($2::text[]) AS p (id) WHERE hum_site_worker($1, id)
     ORDER BY id`,
    [site, [...seen]],
  );
  return {
    people,
    workers: workers.rows.map(({ id }) => id),
    reserved: owners.rows
      .filter((o) => !seen.has(o.person_id))
      .map((o) => o.email),
  };
}

/**
 * Holds the emails, then the people a file could match, still until the import
 * ends. Taken before any stock lock: an invite and an ended access take theirs
 * in this order too. An email is locked in address order, so two sites'
 * imports never wait for each other.
 */
export async function lockPeople(
  tx: ActorTx,
  organisationId: string,
  site: string,
  mentions: readonly PersonMention[],
) {
  const owners = new Map<string, string>();
  for (const email of emailsIn(mentions)) {
    const owner = await lockEmailOwner(tx.client, organisationId, email);
    if (owner) owners.set(email, owner);
  }
  await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
    tx.actor,
  ]);
  const visible = await visibleMatches(
    tx.client,
    organisationId,
    site,
    [...owners.values()],
    mentions.map((m) => m.name),
    SHARE,
  );
  return { owners, people: visible.rows };
}

/** Inside the batch transaction. A stale or hidden identity never becomes a new person. */
export async function storeImportedPerson(
  tx: ActorTx,
  batchId: string,
  match: PersonPreview,
  rate: string | null = null,
) {
  const { client } = tx;
  const foundBatch = await client.query<{ site_id: string }>(
    "SELECT site_id FROM import_batch WHERE id=$1",
    [batchId],
  );
  const site = foundBatch.rows[0]?.site_id;
  if (!site) return { error: "not_found" } as const;
  const batch = await batchAccess(tx, site, batchId);
  if (batch.error) return { error: batch.error } as const;
  const email = match.email === null ? null : normaliseEmail(match.email);
  const name = match.name.trim();
  if (
    (match.action !== "new" && match.action !== "no_change") ||
    (email !== null && emailProblem(email))
  )
    return { error: "invalid" } as const;

  const owner = email
    ? await lockEmailOwner(client, batch.organisation_id, email)
    : null;
  let existing = owner;
  if (!email || owner) {
    const found = await visibleMatches(
      client,
      batch.organisation_id,
      site,
      owner ? [owner] : [],
      owner ? [] : [name],
      SHARE,
    );
    if (owner && !found.rowCount) return { error: "unavailable" } as const;
    if (found.rows.length > 1) return { error: "preview_changed" } as const;
    existing = found.rows[0]?.id;
  }
  if (
    match.action === "no_change" &&
    (!existing || existing !== match.existing)
  )
    return { error: "preview_changed" } as const;
  if (existing) return { id: existing, action: "no_change" } as const;
  if (unsafeName(name)) return { error: "name_required" } as const;
  if (rate !== null && (!mayDo(batch.held, "setLabourRates") || !isRate(rate)))
    return { error: "invalid" } as const;
  await setAuditContext(tx, batch.context(batch.file_name));
  return insertPerson(
    tx,
    site,
    batchId,
    batch.organisation_id,
    name,
    email,
    rate,
  );
}

async function insertPerson(
  tx: ActorTx,
  site: string,
  batchId: string,
  organisationId: string,
  name: string,
  email: string | null,
  rate: string | null,
) {
  const { id } = await createRecord(tx, "person", {
    organisation_id: organisationId,
    name,
  });
  await createRecord(tx, "import_person", {
    id,
    organisation_id: organisationId,
    site_id: site,
    batch_id: batchId,
    email,
    rate,
  });
  return { id, action: "new" } as const;
}

/** Saving the first email reserves it. It does not issue a link. */
export async function addImportedEmail(
  tx: ActorTx,
  site: string,
  id: string,
  typed: string,
) {
  const email = normaliseEmail(typed);
  if (emailProblem(email)) return "invalid";
  const held = await rolesAt(tx.client, tx.actor, site);
  if (!mayManagePeople(held)) return "role_refused";
  const { rows } = await tx.client.query<{
    organisation_id: string;
    email: string | null;
  }>(
    `SELECT i.organisation_id, i.email
     FROM import_person i JOIN site s ON s.id = i.site_id
     JOIN person p ON p.id = i.id
     WHERE ${siteVisibleTo("$1")} AND i.site_id = $2 AND i.id = $3
       AND i.deleted_at IS NULL AND p.deleted_at IS NULL
     FOR UPDATE OF i`,
    [tx.actor, site, id],
  );
  const record = rows[0];
  if (!record) return "not_found";
  // The row lock may have waited for an invitation that moved its email to login.
  if (
    (await tx.client.query("SELECT 1 FROM login WHERE person_id = $1", [id]))
      .rowCount
  )
    return "not_found";
  if (record.email !== null)
    return record.email === email ? "saved" : "email_taken";
  if (await lockEmailOwner(tx.client, record.organisation_id, email))
    return "email_taken";
  await actAs(tx, held, "managePeople");
  await updateRecord(tx, "import_person", id, { email });
  return "saved";
}

async function batchAccess(tx: ActorTx, site: string, batchId: string) {
  const { client, actor } = tx;
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
    [site],
  );
  const { rows } = await client.query<{
    organisation_id: string;
    file_name: string;
    sources: ImportSourceInfo[] | null;
    fresh: boolean;
  }>(
    `SELECT s.organisation_id, b.file_name, b.sources,
      b.created_by = $1::text AND b.version = 1 AND b.sync_txid = pg_current_xact_id() AS fresh
     FROM import_batch b JOIN site s ON s.id=b.site_id
     JOIN person a ON a.id=$1::uuid AND a.deleted_at IS NULL AND a.access_ended_at IS NULL
     JOIN login l ON l.person_id=a.id AND l.kind='staff' AND l.deleted_at IS NULL
     WHERE b.id=$2 AND b.site_id=$3 AND b.deleted_at IS NULL AND ${siteVisibleTo("$1")}
     FOR SHARE OF a,b`,
    [actor, batchId, site],
  );
  const batch = rows[0];
  if (!batch) return { error: "not_found" } as const;
  const held = await rolesAt(client, actor, site);
  const role = actingRole(held, "importRecords");
  if (!role) return { error: "role_refused" } as const;
  return {
    ...batch,
    held,
    context: (name: string) => ({
      role,
      source: {
        kind: "import" as const,
        id: batchId,
        name,
        by: { personId: actor, role },
      },
    }),
  };
}

/** The runner owns the transaction. Refusals throw so even its earlier writes roll back. */
async function lockBatch(tx: ActorTx, site: string, batchId: string) {
  const batch = await batchAccess(tx, site, batchId);
  if ("error" in batch) throw new PeopleRefusedError(`people, ${batch.error}`);
  return batch;
}

/** Where each person of the reviewed set ended up, by the rows that name them. */
export interface StoredPerson {
  id: string;
  action: "new" | "no_change";
  origins: Pick<
    PersonMention,
    "source" | "row" | "source_id" | "field" | "index"
  >[];
}

/** One call for the entire reviewed set, before its work orders. One marked `error` was shown as an error and stays out. */
export async function storeReviewedPeople(
  tx: ActorTx,
  site: string,
  batchId: string,
  reviewed: readonly {
    match: PersonPreview;
    rate?: string | null;
    error?: boolean;
    /** Its place in the plan, for the log. */
    outcome?: number;
  }[],
  merges: readonly { keep: PersonPreview; other: PersonPreview }[] = [],
): Promise<StoredPerson[]> {
  const batch = await lockBatch(tx, site, batchId);
  if (!batch.fresh)
    throw new PeopleRefusedError("people not stored, not_new_batch");
  const mentions = reviewed.flatMap(({ match }) => match.mentions);
  const coming = reviewed.filter((r) => !r.error);
  const refuse = (why: string, outcome?: number): never => {
    throw new PeopleRefusedError(`person not stored, ${why}`, outcome);
  };
  for (const { match, outcome } of coming)
    if (
      match.mentions.some(
        (m) =>
          !Number.isSafeInteger(m.row) ||
          m.row < 1 ||
          (m.email && emailProblem(m.email)),
      )
    )
      refuse("invalid", outcome);
  const { owners, people } = await lockPeople(
    tx,
    batch.organisation_id,
    site,
    mentions,
  );
  const ids = new Set(people.map((p) => p.id));
  const reserved = [...owners].flatMap(([email, id]) =>
    ids.has(id) ? [] : [email],
  );
  const taken = coming.find(({ match }) =>
    match.mentions.some((m) => m.email && reserved.includes(m.email)),
  );
  if (taken) refuse("unavailable", taken.outcome);
  let current = previewPeople(mentions, people, reserved);
  for (const { keep, other } of merges) {
    const next = mergePeople(current, keep, other);
    if (!Array.isArray(next))
      throw new PeopleRefusedError("people not merged, preview_changed");
    current = next;
  }
  const moved = reviewed.find(
    ({ match }, i) => !isDeepStrictEqual(current[i], match),
  );
  if (moved || current.length !== reviewed.length)
    refuse("preview_changed", moved?.outcome);
  const result: StoredPerson[] = [];
  let named = "";
  for (const { match, rate = null, outcome } of coming) {
    const { name, email, action, existing } = match;
    if (action !== "new" && action !== "no_change")
      return refuse("invalid", outcome);
    let id = existing;
    if (action === "new") {
      if (unsafeName(name)) refuse("name_required", outcome);
      if (
        rate !== null &&
        (!mayDo(batch.held, "setLabourRates") || !isRate(rate))
      )
        refuse("invalid", outcome);
      const from = match.mentions[0]?.source ?? batch.file_name;
      if (from !== named) await setAuditContext(tx, batch.context(from));
      named = from;
      id = (
        await insertPerson(
          tx,
          site,
          batchId,
          batch.organisation_id,
          name,
          email,
          rate,
        )
      ).id;
    }
    if (!id) return refuse("preview_changed", outcome);
    result.push({
      id,
      action,
      origins: match.mentions.map(
        ({ source, row, source_id, field, index }) => ({
          source,
          row,
          source_id,
          field,
          ...(index !== undefined && { index }),
        }),
      ),
    });
  }
  return result;
}

/**
 * The id of the person a row names, for a later kind's writer in the same
 * transaction. It goes by the row, never by a name, and throws for one the
 * import didn't store. An id never leaves the server except to an Admin.
 */
export function personIds(
  stored: readonly StoredPerson[],
): (ref: ImportOrigin) => string {
  const ids = new Map(
    stored.flatMap(({ id, origins }) =>
      origins.map((o) => [personKey(refOf(o)), id] as const),
    ),
  );
  return (ref) => {
    const id = ids.get(personKey(ref));
    if (!id) throw new Error("the import stored no person for this row");
    return id;
  };
}

export interface PersonUndo {
  site: string;
  batchId: string;
  remove: { id: string; version: number; personVersion: number }[];
  keep: { id: string; name: string }[];
  /** Still Not invited, but a Cancelled work order that stays names them. */
  named?: { id: string; name: string }[];
  blocked: { id: string; name: string }[];
}

/** The batch's Cancelled work orders, and the people the database keeps for them. */
export interface StayingWork {
  orders: readonly string[];
  people: readonly string[];
}

/** Inspect only identities created here. An exact match never transfers ownership.
 * Only preview can discount assignments. Time, costs and close-outs stay. */
export async function inspectPeople(
  db: Db,
  site: string,
  batchId: string,
  removingWorkOrders: readonly string[] = [],
  staying: StayingWork = { orders: [], people: [] },
): Promise<PersonUndo> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    version: number;
    person_version: number;
    invited: boolean;
    linked: boolean;
  }>(
    `SELECT i.id,p.name,i.version,p.version AS person_version,
       EXISTS(SELECT 1 FROM login WHERE person_id=i.id) AS invited,
       (p.company_role IS NOT NULL
        OR EXISTS(SELECT 1 FROM site_member WHERE person_id=i.id::text AND deleted_at IS NULL)
        OR EXISTS(SELECT 1 FROM site_guest WHERE person_id=i.id)
        OR EXISTS(SELECT 1 FROM labour_rate WHERE person_id=i.id)
        OR EXISTS(SELECT 1 FROM work_order_time_cost WHERE person_id=i.id)
        OR EXISTS(SELECT 1 FROM work_order_time WHERE person_id=i.id AND deleted_at IS NULL)
        OR EXISTS(SELECT 1 FROM work_order_closeout WHERE (confirmed_for=i.id OR confirmed_by=i.id::text) AND deleted_at IS NULL)
        OR EXISTS(SELECT 1 FROM work_order w
          WHERE (w.lead_id=i.id OR w.assignee_ids ? i.id::text) AND w.deleted_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM audit_entry e
              WHERE w.site_id=$1
                AND ((w.id=ANY($3::uuid[]) AND w.status <> 'cancelled')
                  OR (w.id=ANY($4::uuid[]) AND i.id=ANY($5::uuid[])))
                AND e.table_name='work_order' AND e.record_id=w.id AND e.action='create'
                AND e.source='import' AND e.source_id=$2 AND e.site_id=$1))
        OR EXISTS(SELECT 1 FROM site_crew WHERE (member_ids ? i.id::text OR lead_ids ? i.id::text) AND deleted_at IS NULL)
       ) AS linked
     FROM import_person i JOIN person p ON p.id=i.id AND p.organisation_id=i.organisation_id
     WHERE i.site_id=$1 AND i.batch_id=$2 AND i.deleted_at IS NULL AND p.deleted_at IS NULL
     ORDER BY i.id`,
    [site, batchId, removingWorkOrders, staying.orders, staying.people],
  );
  const plan: PersonUndo = { site, batchId, remove: [], keep: [], blocked: [] };
  for (const { id, name, version, person_version, invited, linked } of rows) {
    if (invited) plan.keep.push({ id, name });
    else if (linked) plan.blocked.push({ id, name });
    else if (staying.people.includes(id))
      plan.named = [...(plan.named ?? []), { id, name }];
    else plan.remove.push({ id, version, personVersion: person_version });
  }
  return plan;
}

export async function planPeopleUndo(
  tx: ActorTx,
  site: string,
  batchId: string,
  removingWorkOrders: readonly string[] = [],
) {
  await lockBatch(tx, site, batchId);
  return inspectPeople(tx.client, site, batchId, removingWorkOrders);
}

/** Holds the batch's people still. An invite takes the same rows in the same order. */
export async function lockImportedPeople(
  tx: ActorTx,
  site: string,
  batchId: string,
) {
  // Promotion locks import_person first. Read login in a new statement after
  // waiting, so a concurrent invitation is visible under READ COMMITTED.
  await tx.client.query(
    `SELECT id FROM import_person WHERE site_id=$1 AND batch_id=$2
    AND deleted_at IS NULL ORDER BY id FOR UPDATE`,
    [site, batchId],
  );
  await tx.client.query(
    `SELECT p.id FROM person p JOIN import_person i ON p.id=i.id
    WHERE i.site_id=$1 AND i.batch_id=$2 AND i.deleted_at IS NULL AND p.deleted_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM login WHERE person_id=p.id)
    ORDER BY p.id FOR UPDATE OF p`,
    [site, batchId],
  );
}

export async function writePeopleUndo(
  tx: ActorTx,
  site: string,
  batchId: string,
  expected: PersonUndo,
  staying?: StayingWork,
) {
  const batch = await lockBatch(tx, site, batchId);
  await lockImportedPeople(tx, site, batchId);
  const current = await inspectPeople(tx.client, site, batchId, [], staying);
  if (!isDeepStrictEqual(current, expected))
    throw new PeopleRefusedError("people not removed, preview_changed");
  if (current.blocked.length)
    throw new PeopleRefusedError("people not removed, blocked");
  await setAuditContext(tx, batch.context(importFileNames(batch).join(", ")));
  for (const { id } of current.remove) {
    await removeRecord(tx, "import_person", id);
    await removeRecord(tx, "person", id);
  }
  return current.keep;
}
