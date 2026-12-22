import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import type {
  HomeLayoutName,
  HomeLayoutNameRefusal,
  HomeLayoutNames,
  SaveHomeLayoutName,
  StartingHomeLayout,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { lockHomeStart, pointHomeStart } from "./home-start-choice.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "home_layout_name_changed" } as const;
const TAKEN = { error: "home_layout_name_taken" } as const;

const brokenConstraint = (err: unknown) =>
  err instanceof pg.DatabaseError ? err.constraint : undefined;

/** Whether the layout is this person's own at the site now. */
export async function ownsHomeLayout(
  db: Pool | PoolClient,
  person: string,
  site: string,
  id: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM home_layout_name
     WHERE id = $1 AND site_id = $2 AND person_id = $3
       AND deleted_at IS NULL`,
    [id, site, person],
  );
  return rows.length > 0;
}

/** As `ownsHomeLayout`, and keeps it so until the transaction ends. */
export async function holdHomeLayout(
  { client }: ActorTx,
  person: string,
  site: string,
  id: string,
): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT 1 FROM home_layout_name
     WHERE id = $1 AND site_id = $2 AND person_id = $3
       AND deleted_at IS NULL FOR SHARE`,
    [id, site, person],
  );
  return rows.length > 0;
}

/** `name_id` is every device's; a separate phone opens `phone_name_id` instead. */
interface StartChoice {
  name_id: string | null;
  phone_separate: boolean;
  phone_name_id: string | null;
}

const UNCHOSEN: StartChoice = {
  name_id: null,
  phone_separate: false,
  phone_name_id: null,
};

async function startOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
  lock: "" | "FOR UPDATE" = "",
): Promise<(StartChoice & { id: string }) | undefined> {
  const { rows } = await db.query<StartChoice & { id: string }>(
    `SELECT id, name_id, phone_separate, phone_name_id
     FROM home_starting_layout
     WHERE site_id = $1 AND person_id = $2 ${lock}`,
    [site, person],
  );
  return rows[0];
}

async function readStartChoiceBeforeLayouts(
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<{ chosen: StartChoice | undefined; layouts: HomeLayoutName[] }> {
  const chosen = await startOf(db, person, site);
  const { rows: layouts } = await db.query<HomeLayoutName>(
    `SELECT id, version AS revision, name FROM home_layout_name
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
     ORDER BY lower(name), id`,
    [site, person],
  );
  return { chosen, layouts };
}

async function namesOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
): Promise<HomeLayoutNames> {
  const { chosen, layouts } = await readStartChoiceBeforeLayouts(
    db,
    person,
    site,
  );
  const kept = (choice: string | null | undefined) =>
    layouts.find(({ id }) => id === choice)?.id ?? null;
  const phone = kept(chosen?.phone_name_id);
  const separate =
    chosen?.phone_separate && (phone !== null || chosen.phone_name_id === null);
  return {
    layouts,
    starting: kept(chosen?.name_id),
    phone_starting: separate ? { layout_id: phone } : null,
  };
}

/** The names of a person's own Home layouts, and the ones they start with. */
export function createHomeLayoutNames(pool: Pool) {
  /**
   * Changes only the fields in `choice`; `layout` is the one it names. A shared
   * choice also takes the place of a published default the person picked.
   */
  async function choose(
    person: string,
    site: string,
    layout: string | null,
    choice: Partial<StartChoice>,
  ): Promise<HomeLayoutNames | typeof NOT_FOUND> {
    const shared = choice.name_id !== undefined;
    try {
      return await withActor(pool, person, async (tx) => {
        if (shared) await lockHomeStart(tx, person, site);
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        if (layout && !(await holdHomeLayout(tx, person, site, layout)))
          return NOT_FOUND;
        const row = await startOf(tx.client, person, site, "FOR UPDATE");
        const now = row ?? UNCHOSEN;
        const next = { ...now, ...choice };
        if (
          next.name_id !== now.name_id ||
          next.phone_separate !== now.phone_separate ||
          next.phone_name_id !== now.phone_name_id
        ) {
          await actAs(tx, held, "readSiteRecords");
          if (row)
            await updateRecord(tx, "home_starting_layout", row.id, {
              ...choice,
            });
          else
            await createRecord(tx, "home_starting_layout", {
              site_id: site,
              person_id: person,
              ...choice,
            });
        }
        if (shared) await pointHomeStart(tx, person, site, held, null);
        return namesOf(tx.client, person, site);
      });
    } catch (err) {
      // Another first choice landed; the row is there to change now.
      if (brokenConstraint(err) === "home_starting_layout_once")
        return choose(person, site, layout, choice);
      throw err;
    }
  }

  return {
    async names(
      person: string,
      site: string,
    ): Promise<HomeLayoutNames | typeof NOT_FOUND> {
      return (await readablePmSite(pool, person, site))
        ? namesOf(pool, person, site)
        : NOT_FOUND;
    },

    start: (person: string, site: string, layout: string | null) =>
      choose(person, site, layout, { name_id: layout }),

    /** Null goes back to the start every device shares. */
    startPhone(person: string, site: string, own: StartingHomeLayout | null) {
      const layout = own?.layout_id ?? null;
      return choose(person, site, layout, {
        phone_separate: own !== null,
        phone_name_id: layout,
      });
    },

    /** A repeat of a save that already landed answers with the name as it is. */
    async saveName(
      person: string,
      site: string,
      id: string,
      { revision, name }: SaveHomeLayoutName,
    ): Promise<HomeLayoutName | HomeLayoutNameRefusal> {
      try {
        return await withActor<HomeLayoutName | HomeLayoutNameRefusal>(
          pool,
          person,
          async (tx) => {
            const held = await readablePmSite(tx.client, person, site);
            if (!held) return NOT_FOUND;
            const found = await tx.client.query<
              HomeLayoutName & { mine: boolean }
            >(
              `SELECT id, version AS revision, name,
                 site_id = $2 AND person_id = $3 AND deleted_at IS NULL AS mine
               FROM home_layout_name WHERE id = $1 FOR UPDATE`,
              [id, site, person],
            );
            const row = found.rows[0];
            if (row ? !row.mine : revision > 0) return NOT_FOUND;
            if (row?.name === name) return { id, revision: row.revision, name };
            if ((row?.revision ?? 0) !== revision) return CHANGED;
            await actAs(tx, held, "readSiteRecords");
            const { version } = row
              ? await updateRecord(tx, "home_layout_name", id, { name })
              : await createRecord(tx, "home_layout_name", {
                  id,
                  site_id: site,
                  person_id: person,
                  name,
                });
            return { id, revision: version, name };
          },
        );
      } catch (err) {
        switch (brokenConstraint(err)) {
          case "home_layout_name_once":
            return TAKEN;
          case "home_layout_name_pkey":
            return CHANGED;
        }
        throw err;
      }
    },

    /**
     * The pins stay. If it was the starting layout, the original Home is again;
     * if it was the phone's own, phones share the starting layout again.
     */
    async removeName(
      person: string,
      site: string,
      id: string,
    ): Promise<{ removed: true } | typeof NOT_FOUND> {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return NOT_FOUND;
        const found = await tx.client.query<{ removed: boolean }>(
          `SELECT deleted_at IS NOT NULL AS removed FROM home_layout_name
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
          [id, site, person],
        );
        const row = found.rows[0];
        if (!row) return NOT_FOUND;
        if (!row.removed) {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, "home_layout_name", id);
        }
        return { removed: true };
      });
    },
  };
}
