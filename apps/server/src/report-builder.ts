import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  applyReportView,
  parseSavedReport,
  parseSavedReportTemplate,
  parseSavedReportView,
  type ReportDefinition,
  type ReportRecordField,
  type ReportRefusal,
  type ReportRunSource,
  reportDefinitionRecords,
  reportRecordFilters,
  resolveReportDefinition,
  type SavedReport,
  type SavedReportTemplate,
  type SavedReportView,
  type SaveReport,
  type SaveReportTemplate,
  type SaveReportView,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

type Db = Pool | PoolClient;
type Saved = SavedReport | SavedReportTemplate | SavedReportView;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };

const sameContent = (a: Omit<Saved, "id">, b: Omit<Saved, "id">) =>
  a.name === b.name &&
  JSON.stringify(a.definition) === JSON.stringify(b.definition);

export type ReportBuilderService = ReturnType<
  typeof createReportBuilderService
>;

interface Row {
  id: string;
  version: number;
  name: string;
  definition: unknown;
}

const fieldsOf = ({ id, version, name, definition }: Row) => ({
  id,
  revision: version,
  name,
  definition,
});

export const brokenConstraint = (err: unknown) =>
  err instanceof pg.DatabaseError && err.code === "23505"
    ? err.constraint
    : undefined;

/** Which of `$1` belong to site `$2`, removed records included. */
const RECORDS_HERE: Record<ReportRecordField, string> = {
  asset: "SELECT id FROM asset WHERE id = ANY($1::uuid[]) AND site_id = $2",
  location:
    "SELECT id FROM location WHERE id = ANY($1::uuid[]) AND site_id = $2",
  crew: "SELECT id FROM site_crew WHERE id = ANY($1::uuid[]) AND site_id = $2",
  assignee: `SELECT p.id FROM person p JOIN site s ON s.id = $2
     WHERE p.id = ANY($1::uuid[]) AND p.organisation_id = s.organisation_id
       AND (p.company_role IS NOT NULL
         OR EXISTS (SELECT 1 FROM site_member m
                    WHERE m.site_id = s.id AND m.person_id = p.id::text)
         OR EXISTS (SELECT 1 FROM work_order w
                    WHERE w.site_id = s.id
                      AND (w.lead_id::text = p.id::text
                        OR w.assignee_ids @> to_jsonb(p.id::text))))`,
};

/** Whether every record a report filters by is this site's own. */
async function recordsHere(
  db: Db,
  site: string,
  records: ReturnType<typeof reportRecordFilters>,
): Promise<boolean> {
  const wanted = new Map<ReportRecordField, Set<string>>();
  for (const { field, id } of records)
    wanted.set(field, (wanted.get(field) ?? new Set<string>()).add(id));
  for (const [field, ids] of wanted) {
    const found = await db.query(RECORDS_HERE[field], [[...ids], site]);
    if (found.rowCount !== ids.size) return false;
  }
  return true;
}

async function ownReport(
  db: Db,
  person: string,
  site: string,
  id: string,
): Promise<SavedReport | null> {
  const { rows } = await db.query<Row>(
    `SELECT id, version, name, definition FROM report
     WHERE id = $1 AND site_id = $2 AND person_id = $3 AND deleted_at IS NULL`,
    [id, site, person],
  );
  return rows[0] ? parseSavedReport(fieldsOf(rows[0])) : null;
}

/** What a run prepares: an unsaved definition, or the person's own report as one of its views shows it. */
export async function reportToRun(
  db: Db,
  person: string,
  site: string,
  source: ReportRunSource,
): Promise<
  | { report_id: string | null; name: string; definition: ReportDefinition }
  | ReportRefusal
> {
  if (source.kind === "definition")
    return {
      report_id: null,
      name: source.name,
      definition: resolveReportDefinition(source.definition),
    };
  const report = await ownReport(db, person, site, source.report_id);
  if (!report) return NOT_FOUND;
  const run = {
    report_id: report.id,
    name: report.name,
    definition: resolveReportDefinition(report.definition),
  };
  if (source.view_id === null) return run;
  const { rows } = await db.query<Row>(
    `SELECT id, version, name, definition FROM report_view
     WHERE id = $1 AND report_id = $2 AND person_id = $3 AND deleted_at IS NULL`,
    [source.view_id, report.id, person],
  );
  if (!rows[0]) return NOT_FOUND;
  const view = parseSavedReportView(fieldsOf(rows[0]));
  const definition = applyReportView(run.definition, view.definition);
  return definition ? { ...run, definition } : { error: "view_outdated" };
}

/** A person's own reports; every call checks they may read the site now. */
export function createReportBuilderService({ pool }: { pool: Pool }) {
  /** A repeat of a save that already landed answers with what is there. */
  async function keep<S extends Saved>(
    person: string,
    site: string,
    id: string,
    input: Omit<Saved, "id">,
    {
      table,
      read,
      scope,
      problem,
    }: {
      table: "report" | "report_template" | "report_view";
      read: (value: unknown) => S;
      /** The columns that never change; null when they aren't the person's. */
      scope: (tx: ActorTx) => Promise<Record<string, string> | null>;
      problem?: (tx: ActorTx) => Promise<ReportRefusal | null>;
    },
  ): Promise<S | ReportRefusal> {
    try {
      return await withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const within = await scope(tx);
        if (!within) return NOT_FOUND;
        const fixed = { ...within, person_id: person };
        const found = await tx.client.query<Row & { mine: boolean }>(
          `SELECT id, version, name, definition,
             to_jsonb(r) @> $2::jsonb AND deleted_at IS NULL AS mine
           FROM ${table} r WHERE id = $1 FOR UPDATE`,
          [id, JSON.stringify(fixed)],
        );
        const row = found.rows[0];
        if (row ? !row.mine : input.revision > 0) return NOT_FOUND;
        const current = row ? read(fieldsOf(row)) : null;
        if (current && sameContent(current, input)) return current;
        if ((current?.revision ?? 0) !== input.revision) return CHANGED;
        const refused = await problem?.(tx);
        if (refused) return refused;
        await actAs(tx, held, "readSiteRecords");
        const fields = {
          name: input.name,
          definition: JSON.stringify(input.definition),
        };
        const { version } = current
          ? await updateRecord(tx, table, id, fields)
          : await createRecord(tx, table, { id, ...fixed, ...fields });
        return read({ ...input, id, revision: version });
      });
    } catch (err) {
      switch (brokenConstraint(err)) {
        case `${table}_name_once`:
          return { error: "name_taken" };
        case `${table}_pkey`:
          return CHANGED;
      }
      throw err;
    }
  }

  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ reports: SavedReport[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT id, version, name, definition FROM report
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [site, person],
      );
      return { reports: rows.map((row) => parseSavedReport(fieldsOf(row))) };
    },

    async open(
      person: string,
      site: string,
      id: string,
    ): Promise<SavedReport | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return (await ownReport(pool, person, site, id)) ?? NOT_FOUND;
    },

    save: (person: string, site: string, id: string, input: SaveReport) =>
      keep(person, site, id, input, {
        table: "report",
        read: parseSavedReport,
        scope: async () => ({ site_id: site }),
        problem: async ({ client }) =>
          (await recordsHere(
            client,
            site,
            reportDefinitionRecords(input.definition),
          ))
            ? null
            : { error: "record_not_here" },
      }),

    async views(
      person: string,
      site: string,
      report: string,
    ): Promise<{ views: SavedReportView[] } | ReportRefusal> {
      if (
        !(await readablePmSite(pool, person, site)) ||
        !(await ownReport(pool, person, site, report))
      )
        return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT id, version, name, definition FROM report_view
         WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [report, person],
      );
      return { views: rows.map((row) => parseSavedReportView(fieldsOf(row))) };
    },

    saveView: (
      person: string,
      site: string,
      report: string,
      id: string,
      input: SaveReportView,
    ) =>
      keep(person, site, id, input, {
        table: "report_view",
        read: parseSavedReportView,
        scope: async ({ client }) =>
          (await ownReport(client, person, site, report))
            ? { site_id: site, report_id: report }
            : null,
        problem: async ({ client }) => {
          const original = await ownReport(client, person, site, report);
          if (
            !original ||
            !applyReportView(original.definition, input.definition)
          )
            return { error: "view_outdated" };
          return (await recordsHere(
            client,
            site,
            input.definition.charts.flatMap((c) => reportRecordFilters(c)),
          ))
            ? null
            : { error: "record_not_here" };
        },
      }),

    async templates(
      person: string,
      site: string,
    ): Promise<{ templates: SavedReportTemplate[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT t.id, t.version, t.name, t.definition FROM report_template t
         JOIN site s ON s.organisation_id = t.organisation_id
         WHERE s.id = $1 AND t.person_id = $2 AND t.deleted_at IS NULL
         ORDER BY lower(t.name), t.id`,
        [site, person],
      );
      return {
        templates: rows.map((row) => parseSavedReportTemplate(fieldsOf(row))),
      };
    },

    saveTemplate: (
      person: string,
      site: string,
      id: string,
      input: SaveReportTemplate,
    ) =>
      keep(person, site, id, input, {
        table: "report_template",
        read: parseSavedReportTemplate,
        scope: async ({ client }) => {
          const { rows } = await client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM site WHERE id = $1",
            [site],
          );
          return rows[0] ? { organisation_id: rows[0].organisation_id } : null;
        },
      }),
  };
}
