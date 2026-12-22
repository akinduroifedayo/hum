import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogViewRefusal,
  parseSavedBacklogView,
  type SaveBacklogView,
  type SavedBacklogView,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "backlog_view_changed" } as const;
const NAME_TAKEN = { error: "backlog_view_name_taken" } as const;

export type BacklogViewsService = ReturnType<typeof createBacklogViewsService>;

interface Row {
  id: string;
  version: number;
  name: string;
  settings: unknown;
}

const viewOf = ({ id, version, name, settings }: Row): SavedBacklogView =>
  parseSavedBacklogView({ id, revision: version, name, settings });

const sameContent = (a: SaveBacklogView, b: SaveBacklogView) =>
  a.name === b.name &&
  JSON.stringify(a.settings) === JSON.stringify(b.settings);

const brokenConstraint = (err: unknown) =>
  err instanceof pg.DatabaseError && err.code === "23505"
    ? err.constraint
    : undefined;

/** A person's own Backlog views; every call checks they may read the site now. */
export function createBacklogViewsService({ pool }: { pool: Pool }) {
  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ views: SavedBacklogView[] } | typeof NOT_FOUND> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT id, version, name, settings FROM backlog_view
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [site, person],
      );
      return { views: rows.map(viewOf) };
    },

    /** A repeat of a save that already landed answers with the view as it is. */
    async save(
      person: string,
      site: string,
      id: string,
      input: SaveBacklogView,
    ): Promise<SavedBacklogView | BacklogViewRefusal> {
      try {
        return await withActor(pool, person, async (tx) => {
          const held = await readablePmSite(tx.client, person, site);
          if (!held) return NOT_FOUND;
          const found = await tx.client.query<Row & { mine: boolean }>(
            `SELECT id, version, name, settings,
               site_id = $2 AND person_id = $3 AND deleted_at IS NULL AS mine
             FROM backlog_view WHERE id = $1 FOR UPDATE`,
            [id, site, person],
          );
          const row = found.rows[0];
          if (row ? !row.mine : input.revision > 0) return NOT_FOUND;
          const current = row ? viewOf(row) : null;
          if (current && sameContent(current, input)) return current;
          if ((current?.revision ?? 0) !== input.revision) return CHANGED;
          await actAs(tx, held, "readSiteRecords");
          const fields = {
            name: input.name,
            settings: JSON.stringify(input.settings),
          };
          const { version } = current
            ? await updateRecord(tx, "backlog_view", id, fields)
            : await createRecord(tx, "backlog_view", {
                id,
                site_id: site,
                person_id: person,
                ...fields,
              });
          return { ...input, id, revision: version };
        });
      } catch (err) {
        switch (brokenConstraint(err)) {
          case "backlog_view_name_once":
            return NAME_TAKEN;
          case "backlog_view_pkey":
            return CHANGED;
        }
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
          `SELECT deleted_at IS NOT NULL AS removed FROM backlog_view
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
          [id, site, person],
        );
        const row = found.rows[0];
        if (!row) return NOT_FOUND;
        if (!row.removed) {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "backlog_view", id);
        }
        return { removed: true };
      });
    },
  };
}
