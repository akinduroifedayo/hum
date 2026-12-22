import { createRecord, removeRecord } from "@hum/db";
import {
  can,
  type ReportAccessBlock,
  type ReportAudience,
  type ReportAudienceGrant,
  type ReportGrantAccess,
  type ReportReader,
  type ReportSharing,
  type SaveReportAudience,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, heldAt, mayDo, rolesOf } from "./access.ts";
import { asReportOwner, otherReader, settleGrant } from "./report-builder.ts";

export type ReportSharingService = ReturnType<
  typeof createReportSharingService
>;

/** SQL: a row's audience in the shape of `ReportAudience`. */
const audienceSql = (row: string) =>
  `jsonb_strip_nulls(jsonb_build_object(
     'kind', ${row}.audience, 'crew_id', ${row}.crew_id, 'role', ${row}.role))`;

/** A group the owner may share with now: a live crew here, or a role that reads the site. */
async function audienceHere(
  client: PoolClient,
  site: string,
  audience: ReportAudience,
): Promise<boolean> {
  switch (audience.kind) {
    case "site":
      return true;
    case "role":
      return can(audience.role, "readSiteRecords");
    case "crew": {
      const found = await client.query(
        `SELECT 1 FROM site_crew
         WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
           AND archived_at IS NULL`,
        [audience.crew_id, site],
      );
      return found.rowCount === 1;
    }
  }
}

async function sharingOf(
  client: PoolClient,
  site: string,
  report: string,
): Promise<ReportSharing> {
  const audiences = await client.query<ReportAudienceGrant>(
    `SELECT ${audienceSql("a")} AS audience, c.name, a.access
     FROM report_audience a LEFT JOIN site_crew c ON c.id = a.crew_id
     WHERE a.report_id = $1 AND a.deleted_at IS NULL
     ORDER BY array_position(ARRAY['site', 'role', 'crew'], a.audience),
       lower(coalesce(c.name, a.role)), a.id`,
    [report],
  );
  const blocks = await client.query<ReportAccessBlock>(
    `SELECT b.person_id, p.name
     FROM report_block b JOIN person p ON p.id = b.person_id
     WHERE b.report_id = $1 AND b.deleted_at IS NULL
     ORDER BY lower(p.name), b.person_id`,
    [report],
  );
  const reached = await client.query<ReportReader>(
    `SELECT * FROM (
       SELECT g.person_id, p.name, hum_report_access($1, g.person_id) AS access,
         jsonb_agg(jsonb_build_object(
             'audience', ${audienceSql("g")}, 'access', g.access)
           ORDER BY g.audience, g.role, g.crew_id) AS through
       FROM hum_report_reach($1) g JOIN person p ON p.id = g.person_id
       GROUP BY g.person_id, p.name) r
     WHERE r.access IN ('viewer', 'editor')
     ORDER BY lower(r.name), r.person_id`,
    [report],
  );
  const held = await rolesOf(
    client,
    reached.rows.map((r) => r.person_id),
  );
  return {
    audiences: audiences.rows,
    blocks: blocks.rows,
    readers: reached.rows.filter(({ person_id }) => {
      const person = held.get(person_id);
      return person && mayDo(heldAt(person, site), "readSiteRecords");
    }),
  };
}

/** Who a report is shared with beyond its individual grants, and who that lets in; for its owner only. */
export function createReportSharingService({ pool }: { pool: Pool }) {
  const setBlock = (
    owner: string,
    site: string,
    report: string,
    person: string,
    blocked: boolean,
  ) =>
    asReportOwner<ReportSharing>(
      pool,
      owner,
      site,
      report,
      async (tx, held) => {
        const { client } = tx;
        if (blocked && !(await otherReader(client, owner, person, site)))
          return { error: "person_not_here" };
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM report_block
           WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
          [report, person],
        );
        const block = rows[0];
        if (blocked !== (block !== undefined)) {
          await actAs(tx, held, "readSiteRecords");
          if (block) await removeRecord(tx, "report_block", block.id);
          else
            await createRecord(tx, "report_block", {
              site_id: site,
              report_id: report,
              person_id: person,
            });
        }
        return sharingOf(client, site, report);
      },
    );

  return {
    read: (owner: string, site: string, report: string) =>
      asReportOwner<ReportSharing>(pool, owner, site, report, ({ client }) =>
        sharingOf(client, site, report),
      ),

    /** Gives a crew, a role or the site this access, or takes theirs away with null. */
    setAudience: (
      owner: string,
      site: string,
      report: string,
      { audience, access }: SaveReportAudience,
    ) =>
      asReportOwner<ReportSharing>(
        pool,
        owner,
        site,
        report,
        async (tx, held) => {
          const { client } = tx;
          if (access !== null && !(await audienceHere(client, site, audience)))
            return { error: "audience_not_here" };
          const named = {
            audience: audience.kind,
            crew_id: audience.kind === "crew" ? audience.crew_id : null,
            role: audience.kind === "role" ? audience.role : null,
          };
          const { rows } = await client.query<{
            id: string;
            access: ReportGrantAccess;
          }>(
            `SELECT id, access FROM report_audience
             WHERE report_id = $1 AND audience = $2 AND deleted_at IS NULL
               AND crew_id IS NOT DISTINCT FROM $3
               AND role IS NOT DISTINCT FROM $4`,
            [report, named.audience, named.crew_id, named.role],
          );
          await settleGrant(tx, held, "report_audience", rows[0], access, {
            site_id: site,
            report_id: report,
            ...named,
          });
          return sharingOf(client, site, report);
        },
      ),

    /** Shuts one person out, whatever grants reach them. */
    block: (owner: string, site: string, report: string, person: string) =>
      setBlock(owner, site, report, person, true),

    /** Lets the person's grants count again. */
    unblock: (owner: string, site: string, report: string, person: string) =>
      setBlock(owner, site, report, person, false),
  };
}
