import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type AddHomePin,
  changeHomePinFilters,
  type HomePin,
  type HomePinFilterChanges,
  type HomePinFilterRule,
  type HomePinKind,
  type HomePinRefusal,
  homeFilterEntries,
  homeFilterRecords,
  parseHomePin,
  parsePmComplianceViewSettings,
  type SavedViewTable,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs } from "./access.ts";
import { pmViewRangeRefusal } from "./pm-compliance-views.ts";
import { pmShared } from "./pms.ts";
import type { SettingsRefusal } from "./saved-views.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "home_pin_changed" } as const;

export type HomePinsService = ReturnType<typeof createHomePinsService>;

interface Row extends AddHomePin {
  id: string;
  state: HomePin["state"];
  name: string;
  settings: unknown;
  filters: unknown;
}

const SOURCES: Record<HomePinKind, { table: SavedViewTable; column: string }> =
  {
    backlog: { table: "backlog_view", column: "backlog_view_id" },
    pm_compliance: {
      table: "pm_compliance_view",
      column: "pm_compliance_view_id",
    },
  };

const PIN = `p.id,
  CASE WHEN p.backlog_view_id IS NULL THEN 'pm_compliance' ELSE 'backlog' END
    AS kind,
  coalesce(p.backlog_view_id, p.pm_compliance_view_id) AS view_id,
  CASE WHEN p.copied_settings IS NULL THEN 'linked' ELSE 'copy' END AS link,
  CASE WHEN p.copied_settings IS NULL
      AND coalesce(b.deleted_at, c.deleted_at) IS NOT NULL
    THEN 'source_removed' ELSE 'available' END AS state,
  coalesce(p.copied_name, b.name, c.name) AS name,
  coalesce(p.copied_settings, b.settings, c.settings) AS settings,
  p.filters`;
const PINS = `home_pin p
  LEFT JOIN backlog_view b ON b.id = p.backlog_view_id
  LEFT JOIN pm_compliance_view c ON c.id = p.pm_compliance_view_id`;

export function createHomePinsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ pins: HomePin[] } | typeof NOT_FOUND> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT ${PIN} FROM ${PINS}
         WHERE p.site_id = $1 AND p.person_id = $2 AND p.deleted_at IS NULL
           AND p.widget IS NULL
         ORDER BY p.created_at, p.id`,
        [site, person],
      );
      return { pins: rows.map(parseHomePin) };
    },

    async add(
      person: string,
      site: string,
      id: string,
      { kind, view_id, link }: AddHomePin,
    ): Promise<HomePin | HomePinRefusal | SettingsRefusal> {
      const source = SOURCES[kind];
      try {
        return await withActor(pool, person, async (tx) => {
          const held = await readablePmSite(tx.client, person, site);
          if (!held) return NOT_FOUND;
          const found = await tx.client.query<Row & { mine: boolean }>(
            `SELECT ${PIN},
               p.site_id = $2 AND p.person_id = $3 AND p.deleted_at IS NULL AS mine
             FROM ${PINS} WHERE p.id = $1`,
            [id, site, person],
          );
          const row = found.rows[0];
          if (row) {
            if (!row.mine) return NOT_FOUND;
            return row.kind === kind &&
              row.view_id === view_id &&
              row.link === link
              ? parseHomePin(row)
              : CHANGED;
          }
          const views = await tx.client.query<Pick<Row, "name" | "settings">>(
            `SELECT name, settings FROM ${source.table}
             WHERE id = $1 AND site_id = $2 AND person_id = $3
               AND deleted_at IS NULL FOR SHARE`,
            [view_id, site, person],
          );
          const view = views.rows[0];
          if (!view) return NOT_FOUND;
          if (kind === "pm_compliance") {
            const { range } = parsePmComplianceViewSettings(view.settings);
            const refused = await pmViewRangeRefusal(
              tx.client,
              site,
              range,
              now,
            );
            if (refused) return refused;
          }
          await actAs(tx, held, "readSiteRecords");
          await createRecord(tx, "home_pin", {
            id,
            site_id: site,
            person_id: person,
            [source.column]: view_id,
            ...(link === "copy" && {
              copied_name: view.name,
              copied_settings: JSON.stringify(view.settings),
            }),
          });
          const state = "available";
          return parseHomePin({ id, kind, view_id, link, state, ...view });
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

    /** Changes the fields given and leaves the pin's others, its source and every other pin. */
    setFilters(
      person: string,
      site: string,
      id: string,
      changes: HomePinFilterChanges,
    ): Promise<
      | HomePin
      | typeof NOT_FOUND
      | { error: "record_not_here" }
      | SettingsRefusal
    > {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const { rows } = await tx.client.query<Row>(
          `SELECT ${PIN} FROM ${PINS}
           WHERE p.id = $1 AND p.site_id = $2 AND p.person_id = $3
             AND p.deleted_at IS NULL AND p.widget IS NULL FOR UPDATE OF p`,
          [id, site, person],
        );
        const pin = rows[0] ? parseHomePin(rows[0]) : null;
        if (pin?.state !== "available") return NOT_FOUND;
        const next = changeHomePinFilters(pin, changes);
        if (next?.state !== "available")
          return {
            error: "bad_request",
            field: "filters",
            problem: "not_compatible",
          };
        const own = Object.fromEntries(
          homeFilterEntries<HomePinFilterRule>(changes).flatMap(
            ([field, rule]) =>
              rule.from === "own" ? [[field, rule.value]] : [],
          ),
        );
        if (!(await recordsHere(tx.client, site, homeFilterRecords(own))))
          return { error: "record_not_here" };
        await actAs(tx, held, "readSiteRecords");
        await updateRecord(tx, "home_pin", id, {
          filters: JSON.stringify(next.filters ?? {}),
        });
        return next;
      });
    },

    /** Takes a pin or a standalone widget off Home. */
    async remove(
      person: string,
      site: string,
      id: string,
    ): Promise<{ removed: true } | typeof NOT_FOUND> {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const found = await tx.client.query<{ removed: boolean }>(
          `SELECT deleted_at IS NOT NULL AS removed FROM home_pin
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
          [id, site, person],
        );
        const row = found.rows[0];
        if (!row) return NOT_FOUND;
        if (!row.removed) {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "home_pin", id);
        }
        return { removed: true };
      });
    },
  };
}
