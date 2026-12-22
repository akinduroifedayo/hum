import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddHomeReportPin,
  changeHomeReportPinFilters,
  type HomePinFilterChanges,
  type HomeReportPin,
  homeFilterRecords,
  homeReportPinFrom,
  homeReportPinName,
  homeWidgetFromReportPin,
  ownHomeFilters,
  parseHomePinFilters,
  type ReportChart,
  type ReportDependent,
  type ReportPinChange,
  type ReportRefusal,
  replaceHomeReportPin,
  reportRecordFilters,
  resolveHomeReportPin,
  type SavedReport,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";
import { openReport, openReports, shareReports } from "./report-access.ts";
import type { ReportDependentSource, ReportUse } from "./report-trash.ts";
import type { SettingsRefusal } from "./saved-views.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };
const REPLACEMENT_REFUSED: ReportRefusal = { error: "replacement_refused" };

export type HomeReportPinsService = ReturnType<
  typeof createHomeReportPinsService
>;

interface Row extends AddHomeReportPin {
  id: string;
  filters: unknown;
}
const SELECT_PIN = "SELECT id, report_id, report_chart_id AS chart_id, filters";

const pinOf = (row: Row, report: SavedReport | null): HomeReportPin =>
  homeReportPinFrom(row, report, parseHomePinFilters(row.filters ?? {}));

/** The person's own report pins over what is published now; check they may read the site first. */
export async function homeReportPinsOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<HomeReportPin[]> {
  const { rows } = await db.query<Row>(
    `${SELECT_PIN} FROM home_pin
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
       AND report_id IS NOT NULL
     ORDER BY created_at, id`,
    [site, person],
  );
  const reports = await openReports(
    db,
    person,
    site,
    rows.map(({ report_id }) => report_id),
  );
  return rows.map((row) => pinOf(row, reports.get(row.report_id) ?? null));
}

interface VersionedRow extends Row {
  version: number;
}

/** What a copied or replaced pin is stored as, and the chart it then shows. */
async function changedPin(
  db: PoolClient,
  { person, site, report }: ReportUse,
  pin: HomeReportPin,
  choice: ReportPinChange,
): Promise<
  { chart: ReportChart; fields: Record<string, unknown> } | ReportRefusal
> {
  if (choice.action === "copy") {
    const widget = homeWidgetFromReportPin(pin, choice.name);
    if (!widget) return CHANGED;
    return {
      chart: widget.chart,
      fields: {
        report_id: null,
        report_chart_id: null,
        filters: null,
        widget: JSON.stringify(widget),
      },
    };
  }
  const next =
    choice.report === report.id
      ? null
      : await openReport(db, person, site, choice.report);
  const moved = next && replaceHomeReportPin(pin, next, choice.chart);
  if (!moved) return REPLACEMENT_REFUSED;
  return {
    chart: resolveHomeReportPin(moved, {}),
    fields: {
      report_id: moved.report_id,
      report_chart_id: moved.chart_id,
      filters: JSON.stringify(moved.filters),
    },
  };
}

/**
 * The person's own pins of a report. One left alone keeps its overrides and
 * shows again once the report is restored, as other people's do unmentioned.
 * Restoring never links a copied or replaced one again.
 */
export const pinnedReports: ReportDependentSource = {
  kind: "pin",
  async find(db, { person, site, report }) {
    const { rows } = await db.query<VersionedRow>(
      `${SELECT_PIN}, version FROM home_pin
       WHERE site_id = $1 AND person_id = $2 AND report_id = $3
         AND deleted_at IS NULL
       ORDER BY created_at, id`,
      [site, person, report.id],
    );
    return rows.map((row): Omit<ReportDependent, "kind"> => {
      const pin = pinOf(row, report);
      const name =
        pin.state === "available" ? homeReportPinName(pin) : report.name;
      return {
        id: pin.id,
        name,
        revision: row.version,
        actions: homeWidgetFromReportPin(pin, name)
          ? ["leave", "replace", "copy", "remove"]
          : ["leave", "remove"],
      };
    });
  },
  async settle(tx, use, choices) {
    const { person, site, report } = use;
    for (const choice of choices) {
      if (choice.kind !== "pin") continue;
      const { rows } = await tx.client.query<VersionedRow>(
        `${SELECT_PIN}, version FROM home_pin
         WHERE id = $1 AND site_id = $2 AND person_id = $3 AND report_id = $4
           AND deleted_at IS NULL FOR UPDATE`,
        [choice.id, site, person, report.id],
      );
      const row = rows[0];
      if (!row) return CHANGED;
      if (choice.action !== "copy" && choice.action !== "replace") {
        await removeRecord(tx, "home_pin", row.id);
        continue;
      }
      if (row.version !== choice.revision) return CHANGED;
      const pin = pinOf(row, report);
      const changed = await changedPin(tx.client, use, pin, choice);
      if ("error" in changed) return changed;
      const records = reportRecordFilters(changed.chart);
      if (!(await recordsHere(tx.client, site, records)))
        return { error: "record_not_here" };
      await updateRecord(tx, "home_pin", row.id, changed.fields);
    }
    return null;
  },
};

/**
 * A person's own pins linked to published reports; every call checks they may
 * read the site, and the report, now. `home-pins.ts` removes one and a layout
 * places it, like any other pin.
 */
export function createHomeReportPinsService({ pool }: { pool: Pool }) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ pins: HomeReportPin[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return { pins: await homeReportPinsOf(pool, person, site) };
    },

    /** A repeat of an add that already landed answers with the pin as it is. */
    async add(
      person: string,
      site: string,
      id: string,
      { report_id, chart_id }: AddHomeReportPin,
    ): Promise<HomeReportPin | ReportRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const { client } = tx;
          const held = await readablePmSite(client, person, site);
          if (!held) return NOT_FOUND;
          await shareReports(client, [report_id]);
          const { rows } = await client.query<Row & { mine: boolean }>(
            `${SELECT_PIN},
               site_id = $2 AND person_id = $3 AND deleted_at IS NULL
                 AND report_id IS NOT NULL AS mine
             FROM home_pin WHERE id = $1 FOR UPDATE`,
            [id, site, person],
          );
          const row = rows[0];
          if (row && !row.mine) return NOT_FOUND;
          if (row && (row.report_id !== report_id || row.chart_id !== chart_id))
            return CHANGED;
          const pin = pinOf(
            row ?? { id, report_id, chart_id, filters: {} },
            await openReport(client, person, site, report_id),
          );
          if (row) return pin;
          if (pin.state === "unavailable") return NOT_FOUND;
          await actAs(tx, held, "readSiteRecords");
          await createRecord(tx, "home_pin", {
            id,
            site_id: site,
            person_id: person,
            report_id,
            report_chart_id: chart_id,
          });
          return pin;
        });
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          err.constraint === "home_pin_pkey"
        )
          return CHANGED;
        throw err;
      }
    },

    /** Changes the overrides given and leaves the pin's others, and the report. */
    setFilters(
      person: string,
      site: string,
      id: string,
      changes: HomePinFilterChanges,
    ): Promise<HomeReportPin | ReportRefusal | SettingsRefusal> {
      return withActor(pool, person, async (tx) => {
        const { client } = tx;
        const held = await readablePmSite(client, person, site);
        if (!held) return NOT_FOUND;
        const { rows } = await client.query<Row>(
          `${SELECT_PIN} FROM home_pin
           WHERE id = $1 AND site_id = $2 AND person_id = $3
             AND deleted_at IS NULL AND report_id IS NOT NULL FOR UPDATE`,
          [id, site, person],
        );
        const row = rows[0];
        if (!row) return NOT_FOUND;
        const report = await openReport(client, person, site, row.report_id);
        const pin = pinOf(row, report);
        if (pin.state === "unavailable") return NOT_FOUND;
        const next = changeHomeReportPinFilters(pin, changes);
        if (!next)
          return {
            error: "bad_request",
            field: "filters",
            problem: "not_compatible",
          };
        const records = homeFilterRecords(ownHomeFilters(changes));
        if (!(await recordsHere(client, site, records)))
          return { error: "record_not_here" };
        await actAs(tx, held, "readSiteRecords");
        await updateRecord(tx, "home_pin", id, {
          filters: JSON.stringify(next.filters),
        });
        return next;
      });
    },
  };
}
