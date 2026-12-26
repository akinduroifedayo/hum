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
  isRate,
  nameProblem,
  normaliseEmail,
} from "@hum/session";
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

function visibleMatches(
  tx: ActorTx,
  organisationId: string,
  site: string,
  owners: string[],
  names: string[],
) {
  return tx.client.query<{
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
     ORDER BY p.id FOR SHARE OF p`,
    [organisationId, site, owners, names],
  );
}

// A preview can use an address as a label. History is readable beyond Admins.
function unsafeName(name: string) {
  return nameProblem(name) || /[^\s@<>]+@[^\s@<>]+/.test(name);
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
      tx,
      batch.organisation_id,
      site,
      owner ? [owner] : [],
      owner ? [] : [name],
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
  await setAuditContext(tx, batch.context);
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
    fresh: boolean;
  }>(
    `SELECT s.organisation_id, b.file_name,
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
    context: {
      role,
      source: {
        kind: "import" as const,
        id: batchId,
        name: batch.file_name,
        by: { personId: actor, role },
      },
    },
  };
}

/** The runner owns the transaction. Refusals throw so even its earlier writes roll back. */
async function lockBatch(tx: ActorTx, site: string, batchId: string) {
  const batch = await batchAccess(tx, site, batchId);
  if ("error" in batch) throw new Error(batch.error);
  return batch;
}

/** One call for the entire reviewed set, before its work orders. */
export async function storeReviewedPeople(
  tx: ActorTx,
  site: string,
  batchId: string,
  reviewed: readonly { match: PersonPreview; rate?: string | null }[],
  merges: readonly { keep: PersonPreview; other: PersonPreview }[] = [],
) {
  const batch = await lockBatch(tx, site, batchId);
  if (!batch.fresh) throw new Error("not_new_batch");
  const mentions = reviewed.flatMap(({ match }) => match.mentions);
  const emails = new Set<string>();
  for (const m of mentions) {
    if (
      !Number.isSafeInteger(m.row) ||
      m.row < 1 ||
      (m.email && emailProblem(m.email))
    )
      throw new Error("invalid");
    if (m.email) emails.add(normaliseEmail(m.email));
  }
  // The same address can be claimed at two different sites. Both batches
  // take the global locks in address order, independent of file order.
  const owners = new Map<string, string>();
  for (const email of [...emails].sort()) {
    const owner = await lockEmailOwner(tx.client, batch.organisation_id, email);
    if (owner) owners.set(email, owner);
  }
  const visible = await visibleMatches(
    tx,
    batch.organisation_id,
    site,
    [...owners.values()],
    mentions.map((m) => m.name),
  );
  const ids = new Set(visible.rows.map((p) => p.id));
  if ([...owners.values()].some((id) => !ids.has(id)))
    throw new Error("unavailable");
  let current = previewPeople(mentions, visible.rows);
  for (const { keep, other } of merges) {
    const next = mergePeople(current, keep, other);
    if (!Array.isArray(next)) throw new Error("preview_changed");
    current = next;
  }
  if (
    !isDeepStrictEqual(
      current,
      reviewed.map((r) => r.match),
    )
  )
    throw new Error("preview_changed");
  await setAuditContext(tx, batch.context);
  const result: {
    id: string;
    action: "new" | "no_change";
    origins: Pick<PersonMention, "source" | "row" | "source_id" | "field">[];
  }[] = [];
  for (const { match, rate = null } of reviewed) {
    const { name, email, action, existing } = match;
    if (action !== "new" && action !== "no_change") throw new Error("invalid");
    let id = existing;
    if (action === "new") {
      if (unsafeName(name)) throw new Error("name_required");
      if (
        rate !== null &&
        (!mayDo(batch.held, "setLabourRates") || !isRate(rate))
      )
        throw new Error("invalid");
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
    if (!id) throw new Error("preview_changed");
    result.push({
      id,
      action,
      origins: match.mentions.map(({ source, row, source_id, field }) => ({
        source,
        row,
        source_id,
        field,
      })),
    });
  }
  return result;
}

interface PersonUndo {
  site: string;
  batchId: string;
  remove: { id: string; version: number; personVersion: number }[];
  keep: { id: string; name: string }[];
  blocked: { id: string; name: string }[];
}

/** Inspect only identities created here. An exact match never transfers ownership.
 * Only preview can discount assignments. Time, costs and close-outs stay. */
async function inspectPeople(
  tx: ActorTx,
  site: string,
  batchId: string,
  removingWorkOrders: readonly string[] = [],
): Promise<PersonUndo> {
  const { rows } = await tx.client.query<{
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
              WHERE w.site_id=$1 AND w.id=ANY($3::uuid[])
                AND e.table_name='work_order' AND e.record_id=w.id AND e.action='create'
                AND e.source='import' AND e.source_id=$2 AND e.site_id=$1))
        OR EXISTS(SELECT 1 FROM site_crew WHERE (member_ids ? i.id::text OR lead_ids ? i.id::text) AND deleted_at IS NULL)
       ) AS linked
     FROM import_person i JOIN person p ON p.id=i.id AND p.organisation_id=i.organisation_id
     WHERE i.site_id=$1 AND i.batch_id=$2 AND i.deleted_at IS NULL AND p.deleted_at IS NULL
     ORDER BY i.id`,
    [site, batchId, removingWorkOrders],
  );
  const plan: PersonUndo = { site, batchId, remove: [], keep: [], blocked: [] };
  for (const { id, name, version, person_version, invited, linked } of rows) {
    if (invited) plan.keep.push({ id, name });
    else if (linked) plan.blocked.push({ id, name });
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
  return inspectPeople(tx, site, batchId, removingWorkOrders);
}

export async function writePeopleUndo(
  tx: ActorTx,
  site: string,
  batchId: string,
  expected: PersonUndo,
) {
  const batch = await lockBatch(tx, site, batchId);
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
  const current = await inspectPeople(tx, site, batchId);
  if (!isDeepStrictEqual(current, expected)) throw new Error("preview_changed");
  if (current.blocked.length) throw new Error("blocked");
  await setAuditContext(tx, batch.context);
  for (const { id } of current.remove) {
    await removeRecord(tx, "import_person", id);
    await removeRecord(tx, "person", id);
  }
  return current.keep;
}
