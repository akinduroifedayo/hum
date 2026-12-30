import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  parseSavedView,
  type SavedView,
  type SavedViewRefusal,
  type SavedViewTable,
  type SaveView,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;

export type SavedViewsService<S, T extends SavedViewTable> = ReturnType<
  typeof createSavedViewsService<S, T>
>;

/** Well-formed settings the site can't take now. */
export interface SettingsRefusal {
  error: "bad_request";
  field: string;
  problem: string;
}

type SaveRefusal<T extends SavedViewTable> =
  | SavedViewRefusal<T>
  | SettingsRefusal;

interface Row {
  id: string;
  version: number;
  name: string;
  settings: unknown;
  apart?: unknown;
}

const sameContent = <S>(a: SaveView<S>, b: SaveView<S>) =>
  a.name === b.name &&
  JSON.stringify(a.settings) === JSON.stringify(b.settings);

const brokenConstraint = (err: unknown) =>
  err instanceof pg.DatabaseError && err.code === "23505"
    ? err.constraint
    : undefined;

/** A person's own views in one table; every call checks they may read the site now. */
export function createSavedViewsService<S, T extends SavedViewTable>({
  pool,
  table,
  apart,
  parseSettings,
  refuseSettings,
}: {
  pool: Pool;
  table: T;
  /**
   * A setting kept in its own column of the same name, so a Hum from before it
   * still reads and saves the rest, and leaves it as it was.
   */
  apart?: keyof S & "period";
  parseSettings: (value: unknown) => S;
  /** Asked on each save, once the person may read the site and owns the view. */
  refuseSettings?: (
    db: PoolClient,
    site: string,
    settings: S,
  ) => Promise<SettingsRefusal | typeof NOT_FOUND | null>;
}) {
  // i18n-ignore: SQL columns
  const columns = `id, version, name, settings${apart ? `, ${apart} AS apart` : ""}`;
  const viewOf = ({ id, version, name, ...row }: Row): SavedView<S> => {
    const settings =
      apart && row.apart != null
        ? { ...(row.settings as object), [apart]: row.apart }
        : row.settings;
    return parseSavedView(
      { id, revision: version, name, settings },
      parseSettings,
    );
  };
  const partsOf = (settings: S) => {
    if (!apart) return { rest: settings };
    const { [apart]: own, ...rest } = settings;
    return { rest, own };
  };
  const refuse = (why: "changed" | "name_taken"): SavedViewRefusal<T> =>
    why === "changed"
      ? { error: `${table}_changed` }
      : { error: `${table}_name_taken` };

  return {
    async list(
      person: string,
      site: string,
    ): Promise<{ views: SavedView<S>[] } | typeof NOT_FOUND> {
      if (!(await readablePmSite(pool, person, site))) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT ${columns} FROM ${table}
         WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [site, person],
      );
      return { views: rows.map(viewOf) };
    },

    /**
     * A repeat of a save that already landed answers with the view as it is.
     * `given` is false when the caller didn't send the setting kept apart: a
     * saved view then keeps its own.
     */
    async save(
      person: string,
      site: string,
      id: string,
      sent: SaveView<S>,
      given = true,
    ): Promise<SavedView<S> | SaveRefusal<T>> {
      try {
        return await withActor<SavedView<S> | SaveRefusal<T>>(
          pool,
          person,
          async (tx) => {
            const held = await readablePmSite(tx.client, person, site);
            if (!held) return NOT_FOUND;
            const found = await tx.client.query<Row & { mine: boolean }>(
              `SELECT ${columns},
                 site_id = $2 AND person_id = $3 AND deleted_at IS NULL AS mine
               FROM ${table} WHERE id = $1 FOR UPDATE`,
              [id, site, person],
            );
            const row = found.rows[0];
            if (row ? !row.mine : sent.revision > 0) return NOT_FOUND;
            const current = row ? viewOf(row) : null;
            const input =
              apart && !given && current
                ? {
                    ...sent,
                    settings: {
                      ...sent.settings,
                      [apart]: current.settings[apart],
                    },
                  }
                : sent;
            const refused = await refuseSettings?.(
              tx.client,
              site,
              input.settings,
            );
            if (refused) return refused;
            if (current && sameContent(current, input)) return current;
            if ((current?.revision ?? 0) !== input.revision)
              return refuse("changed");
            await actAs(tx, held, "readSiteRecords");
            const { rest, own } = partsOf(input.settings);
            const fields = {
              name: input.name,
              settings: JSON.stringify(rest),
              ...(apart && { period: JSON.stringify(own) }),
            };
            const { version } = current
              ? await updateRecord(tx, table, id, fields)
              : await createRecord(tx, table, {
                  id,
                  site_id: site,
                  person_id: person,
                  ...fields,
                });
            return { ...input, id, revision: version };
          },
        );
      } catch (err) {
        switch (brokenConstraint(err)) {
          case `${table}_name_once`:
            return refuse("name_taken");
          case `${table}_pkey`:
            return refuse("changed");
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
          `SELECT deleted_at IS NOT NULL AS removed FROM ${table}
           WHERE id = $1 AND site_id = $2 AND person_id = $3 FOR UPDATE`,
          [id, site, person],
        );
        const row = found.rows[0];
        if (!row) return NOT_FOUND;
        if (!row.removed) {
          await actAs(tx, held, "readSiteRecords");
          await removeRecord(tx, table, id);
        }
        return { removed: true };
      });
    },
  };
}
