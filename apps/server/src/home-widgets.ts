import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type HomeWidget,
  type HomeWidgetSettings,
  parseHomeWidget,
  type ReportRefusal,
  reportRecordFilters,
  type SaveHomeWidget,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND: ReportRefusal = { error: "not_found" };
const CHANGED: ReportRefusal = { error: "changed" };

export type HomeWidgetsService = ReturnType<typeof createHomeWidgetsService>;

interface Row {
  id: string;
  version: number;
  widget: HomeWidgetSettings;
}

const widgetOf = ({ id, version, widget }: Row): HomeWidget =>
  parseHomeWidget({ id, revision: version, ...widget });

const sameSettings = (a: HomeWidgetSettings, b: HomeWidgetSettings) =>
  JSON.stringify([a.chart, a.home]) === JSON.stringify([b.chart, b.home]);

/** The person's own widgets; check they may read the site first. */
export async function homeWidgetsOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<HomeWidget[]> {
  const { rows } = await db.query<Row>(
    `SELECT id, version, widget FROM home_pin
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
       AND widget IS NOT NULL
     ORDER BY created_at, id`,
    [site, person],
  );
  return rows.map(widgetOf);
}

/**
 * A person's own standalone widgets; every call checks they may read the site
 * now. A widget is a pin, so `home-pins.ts` removes it and a layout places it.
 */
export function createHomeWidgetsService({ pool }: { pool: Pool }) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ widgets: HomeWidget[] } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return { widgets: await homeWidgetsOf(pool, person, site) };
    },

    /** A repeat of a save that already landed answers with the widget as it is. */
    async save(
      person: string,
      site: string,
      id: string,
      input: SaveHomeWidget,
    ): Promise<HomeWidget | ReportRefusal> {
      const attempt = (): Promise<HomeWidget | ReportRefusal> =>
        withActor(pool, person, async (tx) => {
          const held = await readablePmSite(tx.client, person, site);
          if (!held) return NOT_FOUND;
          const found = await tx.client.query<Row & { mine: boolean }>(
            `SELECT id, version, widget,
               site_id = $2 AND person_id = $3 AND deleted_at IS NULL
                 AND widget IS NOT NULL AS mine
             FROM home_pin WHERE id = $1 FOR UPDATE`,
            [id, site, person],
          );
          const row = found.rows[0];
          if (row ? !row.mine : input.revision > 0) return NOT_FOUND;
          const current = row ? widgetOf(row) : null;
          if (current && sameSettings(current, input)) return current;
          if ((current?.revision ?? 0) !== input.revision) return CHANGED;
          const { chart, home } = input;
          if (!(await recordsHere(tx.client, site, reportRecordFilters(chart))))
            return { error: "record_not_here" };
          await actAs(tx, held, "readSiteRecords");
          const widget = JSON.stringify({ chart, home });
          const { version } = current
            ? await updateRecord(tx, "home_pin", id, { widget })
            : await createRecord(tx, "home_pin", {
                id,
                site_id: site,
                person_id: person,
                widget,
              });
          return { id, revision: version, chart, home };
        });
      try {
        return await attempt();
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          err.constraint === "home_pin_pkey"
        )
          return attempt();
        throw err;
      }
    },
  };
}
