import { createRecord, removeRecord, withActor } from "@hum/db";
import {
  type AddHomePin,
  type HomePin,
  type HomePinRefusal,
  parseBacklogViewSettings,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "home_pin_changed" } as const;

export type HomePinsService = ReturnType<typeof createHomePinsService>;

interface Row {
  id: string;
  view_id: string;
  link: HomePin["link"];
  source_removed: boolean;
  name: string;
  settings: unknown;
}

const PIN = `p.id, p.backlog_view_id AS view_id,
  CASE WHEN p.copied_settings IS NULL THEN 'linked' ELSE 'copy' END AS link,
  p.copied_settings IS NULL AND v.deleted_at IS NOT NULL AS source_removed,
  coalesce(p.copied_name, v.name) AS name,
  coalesce(p.copied_settings, v.settings) AS settings`;
const PINS = "home_pin p JOIN backlog_view v ON v.id = p.backlog_view_id";

function pinOf(row: Row): HomePin {
  const { id, view_id, link, name } = row;
  const pin = { id, kind: "backlog", view_id, link } as const;
  return row.source_removed
    ? { ...pin, link: "linked", state: "source_removed" }
    : {
        ...pin,
        state: "available",
        name,
        settings: parseBacklogViewSettings(row.settings),
      };
}

export function createHomePinsService({ pool }: { pool: Pool }) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ pins: HomePin[] } | typeof NOT_FOUND> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT ${PIN} FROM ${PINS}
         WHERE p.site_id = $1 AND p.person_id = $2 AND p.deleted_at IS NULL
         ORDER BY p.created_at, p.id`,
        [site, person],
      );
      return { pins: rows.map(pinOf) };
    },

    async add(
      person: string,
      site: string,
      id: string,
      { view_id, link }: AddHomePin,
    ): Promise<HomePin | HomePinRefusal> {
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
            return row.view_id === view_id && row.link === link
              ? pinOf(row)
              : CHANGED;
          }
          const views = await tx.client.query<Pick<Row, "name" | "settings">>(
            `SELECT name, settings FROM backlog_view
             WHERE id = $1 AND site_id = $2 AND person_id = $3
               AND deleted_at IS NULL FOR SHARE`,
            [view_id, site, person],
          );
          const view = views.rows[0];
          if (!view) return NOT_FOUND;
          await actAs(tx, held, "readSiteRecords");
          await createRecord(tx, "home_pin", {
            id,
            site_id: site,
            person_id: person,
            backlog_view_id: view_id,
            ...(link === "copy" && {
              copied_name: view.name,
              copied_settings: JSON.stringify(view.settings),
            }),
          });
          return pinOf({ id, view_id, link, source_removed: false, ...view });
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
