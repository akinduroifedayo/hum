import { siteToday, weekStartOf } from "@hum/session";
import type { Pool } from "pg";
import { heldList, rolesAt } from "./access.ts";

/**
 * "Your first week" (#1493, AI rule 15): the first Admin's six setup steps at
 * the organisation's first site. A step is done at its first real one, read
 * from records nothing removes: the audit trail, and the first Admin's report
 * library, whose openings the trail leaves out. So it stays done whatever is
 * later removed. The counts are what is there now.
 *
 * An import's end isn't recorded yet (#1471), so only an asset added by hand
 * does the first step. Hum records opening a saved report from the library,
 * and no other report.
 */

export const firstWeekSteps = [
  "data",
  "labels",
  "people",
  "pms",
  "close",
  "report",
] as const;
export type FirstWeekStep = (typeof firstWeekSteps)[number];

export interface FirstWeekDone {
  /** For the report, when it was last opened: Hum keeps no earlier time. */
  at: string;
  by_name: string | null;
  /**
   * The work order's code or the report's name, for those two steps. Null for
   * a report the first Admin may no longer open, one in the trash included.
   */
  record: string | null;
}

interface Step<Count extends string> {
  done: FirstWeekDone | null;
  counts: Record<Count, number>;
}

export interface FirstWeek {
  site_id: string;
  steps: {
    data: Step<"assets" | "parts">;
    labels: Step<"assets" | "labelled">;
    /** `others` is everyone with access at the site but the first Admin. */
    people: Step<"others" | "invited" | "joined">;
    pms: Step<"pms" | "on" | "imported_off">;
    close: Step<"work_orders" | "complete" | "closed">;
    report: Step<"closed_this_week">;
  };
}

/**
 * Each step as the list shows it. A skipped step isn't done, and turns done
 * by itself when the real thing happens.
 */
export function firstWeekList(
  steps: Record<FirstWeekStep, { done: unknown }>,
  skipped: ReadonlySet<FirstWeekStep>,
) {
  const states = firstWeekSteps.map((step) => ({
    step,
    state: steps[step].done
      ? ("done" as const)
      : skipped.has(step)
        ? ("skipped" as const)
        : ("to_do" as const),
  }));
  const count = (state: "done" | "skipped") =>
    states.filter((s) => s.state === state).length;
  return {
    steps: states,
    next: states.find((s) => s.state === "to_do")?.step ?? null,
    done: count("done"),
    skipped: count("skipped"),
  };
}

/** SQL: a person made the change of audit entry `e`; not Hum, an import, an agent or an integration. */
// i18n-ignore: SQL syntax
const BY_A_PERSON = `coalesce(e.source, 'person') = 'person'
  AND EXISTS (SELECT 1 FROM person actor WHERE actor.id::text = e.created_by)`;

/**
 * SQL: audit entry `e` came from a phone. Its device is the session's, so the
 * session that device last started before it says which kind of client it was.
 * A change made on the web has no device, and looks no session up.
 */
// i18n-ignore: SQL syntax
const FROM_A_PHONE = `e.device_id IS NOT NULL AND (SELECT s.after_value ->> 'client' FROM audit_entry s
  WHERE s.table_name = 'auth_session' AND s.action = 'create' AND s.id < e.id
    AND s.after_value ->> 'device_id' = e.device_id
    AND s.after_value ->> 'person_id' = e.created_by
  ORDER BY s.id DESC LIMIT 1) = 'phone'`;

export function createFirstWeekService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  /** The first site, when `person` set Hum up: first run writes them all in one transaction. */
  async function firstSiteOf(person: string) {
    const { rows } = await pool.query<{ id: string; time_zone: string }>(
      `SELECT s.id, s.time_zone
       FROM person p
       JOIN audit_entry o ON o.table_name = 'organisation' AND o.action = 'create'
         AND o.record_id = p.organisation_id AND o.created_by = p.id::text
       JOIN audit_entry a ON a.table_name = 'person' AND a.action = 'create'
         AND a.record_id = p.id AND a.sync_txid = o.sync_txid
         AND a.after_value ->> 'company_role' = 'Admin'
       JOIN audit_entry f ON f.table_name = 'site' AND f.action = 'create'
         AND f.organisation_id = o.record_id AND f.sync_txid = o.sync_txid
       JOIN site s ON s.id = f.record_id AND s.deleted_at IS NULL
       WHERE p.id = $1`,
      [person],
    );
    return rows[0] ?? null;
  }

  /** The first audit entry `e` a person made that `where` holds for. */
  async function first(
    where: string,
    values: unknown[],
    record = "NULL",
  ): Promise<FirstWeekDone | null> {
    const { rows } = await pool.query<{
      at: Date;
      by_name: string | null;
      record: string | null;
    }>(
      `SELECT coalesce(e.made_at, e.created_at) AS at, e.actor_name AS by_name,
              ${record} AS record
       FROM audit_entry e WHERE ${where} AND ${BY_A_PERSON}
       ORDER BY e.id LIMIT 1`,
      values,
    );
    return rows[0] ? { ...rows[0], at: rows[0].at.toISOString() } : null;
  }

  /** The library row's own rules let only its person write it, never an agent. */
  async function openedReport(
    person: string,
    site: string,
  ): Promise<FirstWeekDone | null> {
    const { rows } = await pool.query<{
      at: Date;
      by_name: string;
      record: string | null;
    }>(
      `SELECT l.opened_at AS at, p.name AS by_name,
              CASE WHEN hum_report_access(r.id, p.id) IS NOT NULL THEN r.name END AS record
       FROM report_library_entry l
       JOIN report r ON r.id = l.report_id JOIN person p ON p.id = l.person_id
       WHERE l.site_id = $1 AND l.person_id = $2 AND l.opened_at IS NOT NULL
       ORDER BY l.opened_at LIMIT 1`,
      [site, person],
    );
    return rows[0] ? { ...rows[0], at: rows[0].at.toISOString() } : null;
  }

  async function counted<Count extends string>(
    sql: string,
    values: unknown[],
  ): Promise<Record<Count, number>> {
    const { rows } = await pool.query<Record<Count, number>>(sql, values);
    if (!rows[0]) throw new Error("first week count returned no row");
    return rows[0];
  }

  return {
    /** The steps, or null for anyone but the first Admin while they are an Admin there. */
    async read(person: string): Promise<FirstWeek | null> {
      const site = await firstSiteOf(person);
      if (!site) return null;
      if (!heldList(await rolesAt(pool, person, site.id)).includes("Admin"))
        return null;
      const week = weekStartOf(siteToday(new Date(now()), site.time_zone));
      return {
        site_id: site.id,
        steps: {
          data: {
            done: await first(
              "e.site_id = $1 AND e.table_name = 'asset' AND e.action = 'create'",
              [site.id],
            ),
            counts: await counted(
              `SELECT
                 (SELECT count(*)::int FROM asset WHERE site_id = $1
                    AND deleted_at IS NULL AND state <> 'retired') AS assets,
                 (SELECT count(*)::int FROM part WHERE deleted_at IS NULL
                    AND organisation_id = (SELECT organisation_id FROM site WHERE id = $1)
                    AND (site_id IS NULL OR site_id = $1)) AS parts`,
              [site.id],
            ),
          },
          labels: {
            done: await first(
              `e.site_id = $1 AND e.table_name = 'label_print' AND e.action = 'create'
               AND e.after_value -> 'entries' @> '[{"kind": "asset"}]'`,
              [site.id],
            ),
            counts: await counted(
              `SELECT count(*)::int AS assets,
                 (count(*) FILTER (WHERE a.id::text IN (
                    SELECT entry ->> 'id' FROM label_print l,
                      jsonb_array_elements(l.entries) entry
                    WHERE l.site_id = $1 AND entry ->> 'kind' = 'asset')))::int AS labelled
               FROM asset a
               WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.state <> 'retired'`,
              [site.id],
            ),
          },
          people: {
            done: await first(
              `e.table_name = 'login' AND e.after_value ->> 'link_kind' = 'invite'
               AND e.after_value ->> 'person_id' <> $2::text
               AND (EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = $1
                            AND m.person_id = e.after_value ->> 'person_id')
                 OR EXISTS (SELECT 1 FROM site_guest g WHERE g.site_id = $1
                            AND g.person_id::text = e.after_value ->> 'person_id')
                 OR EXISTS (SELECT 1 FROM audit_entry c WHERE c.table_name = 'person'
                            AND c.record_id = (e.after_value ->> 'person_id')::uuid
                            AND c.after_value ->> 'company_role' IS NOT NULL))`,
              [site.id, person],
            ),
            counts: await counted(
              `SELECT count(*)::int AS others,
                 (count(*) FILTER (WHERE invited))::int AS invited,
                 (count(*) FILTER (WHERE invited AND joined))::int AS joined
               FROM (
                 SELECT EXISTS (SELECT 1 FROM audit_entry i
                          WHERE i.record_id = l.id AND i.table_name = 'login'
                            AND i.after_value ->> 'link_kind' = 'invite') AS invited,
                   -- Using a link clears it as the person; ending access does as an Admin.
                   EXISTS (SELECT 1 FROM audit_entry u
                          WHERE u.record_id = l.id AND u.table_name = 'login'
                            AND u.created_by = p.id::text
                            AND u.before_value ->> 'link_kind' IS NOT NULL
                            AND u.after_value ->> 'link_kind' IS NULL) AS joined
                 FROM person p LEFT JOIN login l ON l.person_id = p.id
                 WHERE p.organisation_id = (SELECT organisation_id FROM site WHERE id = $1)
                   AND p.id <> $2 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
                   AND NOT hum_is_agent(p.id::text)
                   AND (p.company_role IS NOT NULL
                     OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = $1
                                AND m.person_id = p.id::text AND m.deleted_at IS NULL)
                     OR EXISTS (SELECT 1 FROM site_guest g WHERE g.site_id = $1
                                AND g.person_id = p.id))) others`,
              [site.id, person],
            ),
          },
          pms: {
            // A PM made by hand is on from the start; one that is imported or
            // copied from an asset type waits for a person to switch it on.
            done: await first(
              `e.site_id = $1 AND e.table_name = 'pm'
               AND e.after_value ->> 'switched_off' = 'false'
               AND coalesce(e.before_value ->> 'switched_off', 'true') = 'true'`,
              [site.id],
            ),
            counts: await counted(
              `SELECT count(*)::int AS pms,
                 (count(*) FILTER (WHERE NOT p.switched_off))::int AS on,
                 (count(*) FILTER (WHERE p.switched_off_by_import))::int AS imported_off
               FROM pm p LEFT JOIN asset a ON a.id = p.asset_id
               WHERE p.site_id = $1 AND p.deleted_at IS NULL
                 AND NOT coalesce((p.schedule ->> 'ended')::boolean, false)
                 AND a.state IS DISTINCT FROM 'retired'`,
              [site.id],
            ),
          },
          close: {
            done: await first(
              `e.site_id = $1 AND e.table_name = 'work_order' AND e.action = 'update'
               AND e.after_value ->> 'status' = 'closed'
               AND e.before_value ->> 'status' <> 'closed' AND ${FROM_A_PHONE}`,
              [site.id],
              "e.after_value ->> 'code'",
            ),
            counts: await counted(
              `SELECT count(*)::int AS work_orders,
                 (count(*) FILTER (WHERE status = 'complete'))::int AS complete,
                 (count(*) FILTER (WHERE status = 'closed'))::int AS closed
               FROM work_order WHERE site_id = $1 AND deleted_at IS NULL`,
              [site.id],
            ),
          },
          report: {
            done: await openedReport(person, site.id),
            counts: await counted(
              `SELECT count(DISTINCT w.id)::int AS closed_this_week
               FROM work_order w JOIN work_order_event e ON e.work_order_id = w.id
               WHERE w.site_id = $1 AND w.deleted_at IS NULL AND w.status = 'closed'
                 AND e.kind = 'closed'
                 AND (coalesce(e.made_at, e.created_at) AT TIME ZONE $2)::date >= $3::date`,
              [site.id, site.time_zone, week],
            ),
          },
        },
      };
    },
  };
}
