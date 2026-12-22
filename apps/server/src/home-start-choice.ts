import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import { actAs, type HeldRoles } from "./access.ts";

/** Makes a person's changes to their shared start at a site take turns. Call it first. */
export const lockHomeStart = (
  { client }: ActorTx,
  person: string,
  site: string,
) =>
  client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('home_start_choice:' || $1::text || ':' || $2::text, 0))",
    [site, person],
  );

/** Points the shared start at a published default, or at the person's own Home when null. */
export async function pointHomeStart(
  tx: ActorTx,
  person: string,
  site: string,
  held: HeldRoles,
  home_default_id: string | null,
): Promise<void> {
  const { rows } = await tx.client.query<{
    id: string;
    home_default_id: string | null;
  }>(
    `SELECT id, home_default_id FROM home_start_choice
     WHERE site_id = $1 AND person_id = $2`,
    [site, person],
  );
  const kept = rows[0];
  if (kept?.home_default_id === home_default_id) return;
  await actAs(tx, held, "readSiteRecords");
  if (kept)
    await updateRecord(tx, "home_start_choice", kept.id, { home_default_id });
  else
    await createRecord(tx, "home_start_choice", {
      site_id: site,
      person_id: person,
      home_default_id,
    });
}
