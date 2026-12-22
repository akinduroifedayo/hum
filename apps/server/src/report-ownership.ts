import { removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  ReportActivity,
  ReportActivityDetail,
  ReportActivityEntry,
  ReportActivityFilter,
  ReportAwaitingOwner,
  ReportPerson,
  ReportRefusal,
  ReportTransfer,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, mayManagePeople } from "./access.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint, lockReport, otherReader } from "./report-builder.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const ACCESS_REFUSED: ReportRefusal = { error: "access_refused" };
const PAGE = 50;

export type ReportOwnershipService = ReturnType<
  typeof createReportOwnershipService
>;

async function adminAt(
  db: Db,
  person: string,
  site: string,
): Promise<{ held: HeldRoles } | ReportRefusal> {
  const held = await readablePmSite(db, person, site);
  if (!held) return NOT_FOUND;
  return mayManagePeople(held) ? { held } : ACCESS_REFUSED;
}

const personSql = (row: string) =>
  `CASE WHEN ${row}.id IS NOT NULL
     THEN jsonb_build_object('person_id', ${row}.id, 'name', ${row}.name) END`;

const ACTIVITY = `
  SELECT e.id, e.created_at, e.created_by, e.actor_name, e.table_name,
    e.before_value AS was, e.after_value AS made,
    CASE e.table_name WHEN 'report' THEN e.record_id
      ELSE (e.after_value ->> 'report_id')::uuid END AS report_id,
    CASE e.table_name
      WHEN 'report' THEN CASE e.action
        WHEN 'create' THEN 'created'
        WHEN 'remove' THEN 'removed'
        WHEN 'restore' THEN 'restored'
        ELSE CASE WHEN e.before_value ->> 'person_id' <> e.after_value ->> 'person_id'
          THEN 'transferred' ELSE 'changed' END END
      WHEN 'report_block' THEN
        CASE e.action WHEN 'remove' THEN 'unblocked' ELSE 'blocked' END
      ELSE CASE e.action
        WHEN 'update' THEN 'access_changed'
        WHEN 'remove' THEN 'access_removed'
        ELSE 'access_given' END
    END AS event
  FROM audit_entry e
  WHERE e.site_id = $1
    AND e.table_name IN ('report', 'report_grant', 'report_audience', 'report_block')`;

type Row = Pick<ReportActivityEntry, "id" | "by"> & {
  at: Date;
  report_id: string;
  name: string | null;
  detail: ReportActivityDetail;
};

export function createReportOwnershipService({ pool }: { pool: Pool }) {
  return {
    async awaiting(
      admin: string,
      site: string,
    ): Promise<{ reports: ReportAwaitingOwner[] } | ReportRefusal> {
      const may = await adminAt(pool, admin, site);
      if ("error" in may) return may;
      const { rows } = await pool.query<ReportAwaitingOwner>(
        `SELECT r.id AS report_id, r.name, ${personSql("p")} AS owner
         FROM report r JOIN person p ON p.id = r.person_id
         WHERE r.site_id = $1 AND r.deleted_at IS NULL
           AND NOT hum_person_reads_site(r.person_id, r.site_id)
         ORDER BY lower(r.name), r.id`,
        [site],
      );
      return { reports: rows };
    },

    async transfer(
      admin: string,
      site: string,
      id: string,
      heir: string,
    ): Promise<ReportTransfer | ReportRefusal> {
      try {
        return await withActor(pool, admin, async (tx) => {
          const { client } = tx;
          await lockReport(client, id, [admin, heir]);
          const may = await adminAt(client, admin, site);
          if ("error" in may) return may;
          const { rows } = await client.query<{
            owner: string;
            owned: boolean;
            blocked: boolean;
            grant_id: string | null;
          }>(
            `SELECT r.person_id AS owner,
               hum_person_reads_site(r.person_id, r.site_id) AS owned,
               EXISTS (SELECT 1 FROM report_block b
                       WHERE b.report_id = r.id AND b.person_id = $3
                         AND b.deleted_at IS NULL) AS blocked,
               (SELECT g.id FROM report_grant g
                WHERE g.report_id = r.id AND g.person_id = $3
                  AND g.deleted_at IS NULL) AS grant_id
             FROM report r
             WHERE r.id = $1 AND r.site_id = $2 AND r.deleted_at IS NULL`,
            [id, site, heir],
          );
          const report = rows[0];
          if (!report) return NOT_FOUND;
          if (report.owned && report.owner !== heir)
            return { error: "owner_active" };
          if (!report.owned) {
            if (!(await otherReader(client, report.owner, heir, site)))
              return { error: "person_not_here" };
            if (report.blocked) return { error: "person_blocked" };
            await actAs(tx, may.held, "managePeople");
            await updateRecord(tx, "report", id, { person_id: heir });
            if (report.grant_id)
              await removeRecord(tx, "report_grant", report.grant_id);
          }
          const person = await client.query<ReportPerson>(
            "SELECT id AS person_id, name FROM person WHERE id = $1",
            [heir],
          );
          const owner = person.rows[0];
          return owner ? { report_id: id, owner } : NOT_FOUND;
        });
      } catch (err) {
        if (brokenConstraint(err) !== "report_name_once") throw err;
        return { error: "name_taken" };
      }
    },

    async activity(
      admin: string,
      site: string,
      { report, actor, events, from, to, cursor }: ReportActivityFilter,
    ): Promise<ReportActivity | ReportRefusal> {
      const may = await adminAt(pool, admin, site);
      if ("error" in may) return may;
      const { rows } = await pool.query<Row>(
        `SELECT a.id::text AS id, a.created_at AS at,
           CASE WHEN actor.id IS NOT NULL THEN jsonb_build_object(
             'person_id', actor.id, 'name', coalesce(a.actor_name, actor.name))
           END AS by,
           r.id AS report_id,
           CASE WHEN hum_report_access(r.id, $2) IS NOT NULL
                  OR (r.deleted_at IS NULL
                    AND NOT hum_person_reads_site(r.person_id, r.site_id))
             THEN r.name END AS name,
           jsonb_build_object('event', a.event) || CASE
             WHEN a.event = 'transferred' THEN jsonb_build_object(
               'from', ${personSql("earlier")}, 'to', ${personSql("person")})
             WHEN a.table_name = 'report' THEN '{}'::jsonb
             ELSE jsonb_build_object('who', CASE
                 WHEN a.table_name = 'report_audience' THEN jsonb_strip_nulls(
                   jsonb_build_object('kind', a.made ->> 'audience',
                     'crew_id', crew.id, 'name', crew.name,
                     'role', a.made ->> 'role'))
                 ELSE jsonb_build_object('kind', 'person',
                   'person_id', person.id, 'name', person.name) END)
               || CASE WHEN a.table_name = 'report_block' THEN '{}'::jsonb
                    ELSE jsonb_build_object(
                      'was', a.was ->> 'access',
                      'now', CASE WHEN a.event <> 'access_removed'
                               THEN a.made ->> 'access' END) END
           END AS detail
         FROM (${ACTIVITY}) a
         JOIN site s ON s.id = $1
         JOIN report r ON r.id = a.report_id
         LEFT JOIN person actor ON actor.id::text = a.created_by
         LEFT JOIN person ON person.id = (a.made ->> 'person_id')::uuid
         LEFT JOIN person earlier ON earlier.id = (a.was ->> 'person_id')::uuid
         LEFT JOIN site_crew crew ON crew.id = (a.made ->> 'crew_id')::uuid
         WHERE ($3::uuid IS NULL OR a.report_id = $3::uuid)
           AND ($4::text IS NULL OR a.created_by = $4::text)
           AND ($5::text[] IS NULL OR a.event = ANY ($5::text[]))
           AND ($6::date IS NULL
             OR a.created_at >= $6::date::timestamp AT TIME ZONE s.time_zone)
           AND ($7::date IS NULL
             OR a.created_at < ($7::date + 1)::timestamp AT TIME ZONE s.time_zone)
           AND ($8::bigint IS NULL OR a.id < $8::bigint)
         ORDER BY a.id DESC LIMIT ${PAGE + 1}`,
        [
          site,
          admin,
          report ?? null,
          actor ?? null,
          events ?? null,
          from ?? null,
          to ?? null,
          cursor ?? null,
        ],
      );
      const entries = rows
        .slice(0, PAGE)
        .map(({ at, report_id, name, detail, ...head }) => ({
          ...head,
          at: at.toISOString(),
          report: { report_id, name },
          ...detail,
        }));
      return {
        entries,
        next: rows.length > PAGE ? (entries.at(-1)?.id ?? null) : null,
      };
    },
  };
}
