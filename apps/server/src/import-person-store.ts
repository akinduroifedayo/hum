import {
  type ActorTx,
  createRecord,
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
  mayManagePeople,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { lockEmailOwner } from "./auth.ts";
import type { PersonPreview } from "./import-people.ts";

/** Inside the batch transaction. A stale or hidden identity never becomes a new person. */
export async function storeImportedPerson(
  tx: ActorTx,
  batchId: string,
  match: PersonPreview,
  rate: string | null = null,
) {
  const { client, actor } = tx;
  const { rows } = await client.query<{
    site_id: string;
    organisation_id: string;
    file_name: string;
  }>(
    `SELECT b.site_id, s.organisation_id, b.file_name
     FROM import_batch b JOIN site s ON s.id = b.site_id
     WHERE b.id = $2 AND b.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
    [actor, batchId],
  );
  const batch = rows[0];
  if (!batch) return { error: "not_found" } as const;
  const site = batch.site_id;
  const held = await rolesAt(client, actor, site);
  const role = actingRole(held, "importRecords");
  if (!role) return { error: "role_refused" } as const;
  const email = match.email === null ? null : normaliseEmail(match.email);
  const name = match.name.trim();
  if (
    (match.action !== "new" && match.action !== "no_change") ||
    (email !== null && emailProblem(email))
  )
    return { error: "invalid" } as const;

  // Same lock as the import runner, so two name-only imports see one another.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
    [site],
  );
  const owner = email
    ? await lockEmailOwner(client, batch.organisation_id, email)
    : null;
  let existing = owner;
  if (!email || owner) {
    const found = await client.query<{ id: string }>(
      `SELECT p.id FROM person p
       LEFT JOIN login l ON l.person_id = p.id
       LEFT JOIN import_person i ON i.id = p.id AND i.site_id = $4 AND i.deleted_at IS NULL
       LEFT JOIN site_member m ON m.person_id = p.id::text AND m.site_id = $4 AND m.deleted_at IS NULL
       LEFT JOIN site_guest g ON g.person_id = p.id AND g.site_id = $4
       WHERE p.organisation_id = $1 AND p.deleted_at IS NULL
         AND CASE WHEN $2::uuid IS NULL THEN p.name = $3 ELSE p.id = $2 END
         AND ((l.id IS NULL AND i.id IS NOT NULL)
           OR (l.id IS NOT NULL AND l.deleted_at IS NULL
             AND (p.company_role IS NOT NULL OR cardinality(m.roles) > 0 OR g.id IS NOT NULL)))
       LIMIT 2`,
      [batch.organisation_id, owner, name, site],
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
  // The preview may use an address as its label. History is readable beyond Admins.
  if (nameProblem(name) || /[^\s@<>]+@[^\s@<>]+/.test(name))
    return { error: "name_required" } as const;
  if (rate !== null && !isRate(rate)) return { error: "invalid" } as const;
  await setAuditContext(tx, {
    role,
    source: {
      kind: "import",
      id: batchId,
      name: batch.file_name,
      by: { personId: actor, role },
    },
  });
  const { id } = await createRecord(tx, "person", {
    organisation_id: batch.organisation_id,
    name,
  });
  await createRecord(tx, "import_person", {
    id,
    organisation_id: batch.organisation_id,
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
