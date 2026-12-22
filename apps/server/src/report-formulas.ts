import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  embedReportFormula,
  parseSavedReportFormula,
  type ReportFormulaDefinition,
  type ReportRefusal,
  type SavedReportFormula,
  type SaveReportFormula,
} from "@hum/session";
import type { Pool } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";
import { brokenConstraint } from "./report-builder.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };

export type ReportFormulasService = ReturnType<
  typeof createReportFormulasService
>;

interface Row {
  id: string;
  version: number;
  name: string;
  description: string | null;
  formula: unknown;
}

const formulaOf = ({ version, id, name, description, formula }: Row) =>
  parseSavedReportFormula({
    id,
    revision: version,
    name,
    description,
    formula,
  });

const sameContent = (a: ReportFormulaDefinition, b: ReportFormulaDefinition) =>
  JSON.stringify(embedReportFormula(a)) ===
  JSON.stringify(embedReportFormula(b));

/** A person's own formulas; every call checks they may read the site now. */
export function createReportFormulasService({ pool }: { pool: Pool }) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ formulas: SavedReportFormula[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT f.id, f.version, f.name, f.description, f.formula
         FROM report_formula f
         JOIN site s ON s.organisation_id = f.organisation_id
         WHERE s.id = $1 AND f.person_id = $2 AND f.deleted_at IS NULL
         ORDER BY lower(f.name), f.id`,
        [site, person],
      );
      return { formulas: rows.map(formulaOf) };
    },

    /** A repeat of a save that already landed answers with what is there. */
    async save(
      person: string,
      site: string,
      id: string,
      input: SaveReportFormula,
    ): Promise<SavedReportFormula | ReportRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const held = await readablePmSite(tx.client, person, site);
          if (!held) return NOT_FOUND;
          const at = await tx.client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM site WHERE id = $1",
            [site],
          );
          const organisation = at.rows[0]?.organisation_id;
          if (!organisation) return NOT_FOUND;
          const found = await tx.client.query<Row & { mine: boolean }>(
            `SELECT id, version, name, description, formula,
               organisation_id = $2 AND person_id = $3
                 AND deleted_at IS NULL AS mine
             FROM report_formula WHERE id = $1 FOR UPDATE`,
            [id, organisation, person],
          );
          const row = found.rows[0];
          if (row ? !row.mine : input.revision > 0) return NOT_FOUND;
          const current = row ? formulaOf(row) : null;
          if (current && sameContent(current, input)) return current;
          if ((current?.revision ?? 0) !== input.revision) return CHANGED;
          await actAs(tx, held, "readSiteRecords");
          const fields = {
            name: input.name,
            description: input.description,
            formula: JSON.stringify(input.formula),
          };
          const { version } = current
            ? await updateRecord(tx, "report_formula", id, fields)
            : await createRecord(tx, "report_formula", {
                id,
                organisation_id: organisation,
                person_id: person,
                ...fields,
              });
          return { ...input, id, revision: version };
        });
      } catch (err) {
        switch (brokenConstraint(err)) {
          case "report_formula_name_once":
            return { error: "name_taken" };
          case "report_formula_pkey":
            return CHANGED;
        }
        throw err;
      }
    },
  };
}
