import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  changeHomeFilters,
  type HomeFilterChanges,
  type HomeFilters,
  homeFilterRecords,
  parseHomeFilters,
  type ReportRefusal,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";
import { recordsHere } from "./site-records.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND: ReportRefusal = { error: "not_found" };

export type HomeFiltersService = ReturnType<typeof createHomeFiltersService>;

async function rowOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
  lock: "" | "FOR UPDATE" = "",
): Promise<{ id: string | null; filters: HomeFilters }> {
  const { rows } = await db.query<{ id: string; filters: unknown }>(
    `SELECT id, filters FROM home_filter
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL ${lock}`,
    [site, person],
  );
  const row = rows[0];
  return row
    ? { id: row.id, filters: parseHomeFilters({ filters: row.filters }) }
    : { id: null, filters: {} };
}

/** What the person's Home is filtered by; check they may read the site first. */
export const homeFiltersOf = async (
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<HomeFilters> => (await rowOf(db, person, site)).filters;

/** A person's own Home filters; every call checks they may read the site now. */
export function createHomeFiltersService({ pool }: { pool: Pool }) {
  /** Changes the fields given and leaves the rest, so two devices keep both changes. */
  async function change(
    person: string,
    site: string,
    changes: HomeFilterChanges,
  ): Promise<{ filters: HomeFilters } | ReportRefusal> {
    try {
      return await withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const { id, filters: kept } = await rowOf(
          tx.client,
          person,
          site,
          "FOR UPDATE",
        );
        if (!(await recordsHere(tx.client, site, homeFilterRecords(changes))))
          return { error: "record_not_here" };
        const filters = changeHomeFilters(kept, changes);
        const fields = { filters: JSON.stringify(filters) };
        if (fields.filters === JSON.stringify(changeHomeFilters(kept, {})))
          return { filters };
        await actAs(tx, held, "readSiteRecords");
        if (id) await updateRecord(tx, "home_filter", id, fields);
        else
          await createRecord(tx, "home_filter", {
            site_id: site,
            person_id: person,
            ...fields,
          });
        return { filters };
      });
    } catch (err) {
      // Another device made the row first: change that one.
      if (
        err instanceof pg.DatabaseError &&
        err.constraint === "home_filter_once"
      )
        return change(person, site, changes);
      throw err;
    }
  }

  return {
    async read(
      person: string,
      site: string,
    ): Promise<{ filters: HomeFilters } | ReportRefusal> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      return { filters: await homeFiltersOf(pool, person, site) };
    },
    change,
  };
}
