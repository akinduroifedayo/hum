import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type HomeAudience,
  type HomeChoice,
  type HomeDefault,
  type HomeDefaultCard,
  type HomeDefaultRefusal,
  type HomeStartAnswer,
  homeStartOf,
  parseHomeDefault,
  parseHomeDefaultCard,
  type SaveHomeDefault,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, type HeldRoles, heldList, mayDo } from "./access.ts";
import { emitEvent } from "./events.ts";
import { publishedTo } from "./home-audience.ts";
import { pmViewRangeRefusal } from "./pm-compliance-views.ts";
import { pmShared } from "./pms.ts";
import type { SettingsRefusal } from "./saved-views.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const REFUSED = { error: "role_refused" } as const;
const CHANGED = { error: "home_default_changed" } as const;
const AUDIENCE_KEPT = { error: "home_default_audience_kept" } as const;
const NOT_AT_SITE = { error: "home_default_not_at_site" } as const;

export type HomeDefaultsService = ReturnType<typeof createHomeDefaultsService>;

type Db = Pool | PoolClient;

interface CardRow {
  id: string;
  version: number;
  name: string;
  summary: string;
  crew_id: string | null;
  role: string | null;
}
interface Row extends CardRow {
  widgets: unknown;
}

const CARD = "d.id, d.version, d.name, d.summary, d.crew_id, d.role";

const headOf = ({ id, version, name, summary, crew_id, role }: CardRow) => ({
  id,
  revision: version,
  name,
  summary,
  audience: crew_id
    ? { level: "team", crew_id }
    : role
      ? { level: "role", role }
      : { level: "site" },
});
const cardOf = (row: CardRow): HomeDefaultCard =>
  parseHomeDefaultCard(headOf(row));
const defaultOf = (row: Row): HomeDefault =>
  parseHomeDefault({ ...headOf(row), widgets: row.widgets });

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const contentOf = ({ name, summary, widgets }: SaveHomeDefault) => ({
  name,
  summary,
  widgets,
});

/** Whether the site has the team and every record the filters name. */
async function atSite(
  db: Db,
  site: string,
  { audience, widgets }: SaveHomeDefault,
): Promise<boolean> {
  const crews: (string | null)[] = [];
  const assets: (string | null)[] = [];
  const locations: (string | null)[] = [];
  const plans: (string | null)[] = [];
  const people: (string | null)[] = [];
  for (const { kind, settings } of widgets) {
    assets.push(settings.filters.asset);
    locations.push(settings.filters.location);
    if (kind === "backlog") people.push(settings.filters.assignee);
    else {
      crews.push(settings.filters.crew);
      plans.push(settings.filters.plan);
    }
  }
  const ids = (each: readonly (string | null)[]) =>
    each.filter((id) => id !== null && id !== "none");
  const { rows } = await db.query<{ ok: boolean }>(
    `SELECT ($2::uuid IS NULL OR EXISTS (
         SELECT 1 FROM site_crew WHERE id = $2 AND site_id = $1
           AND deleted_at IS NULL AND archived_at IS NULL))
       AND NOT EXISTS (SELECT unnest($3::uuid[]) EXCEPT
         SELECT id FROM site_crew WHERE site_id = $1 AND deleted_at IS NULL)
       AND NOT EXISTS (SELECT unnest($4::uuid[]) EXCEPT
         SELECT id FROM asset WHERE site_id = $1 AND deleted_at IS NULL)
       AND NOT EXISTS (SELECT unnest($5::uuid[]) EXCEPT
         SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL)
       AND NOT EXISTS (SELECT unnest($6::uuid[]) EXCEPT
         SELECT id FROM pm WHERE site_id = $1 AND deleted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM unnest($7::text[]) who
         WHERE NOT hum_site_worker($1::uuid, who)) AS ok`,
    [
      site,
      audience.level === "team" ? audience.crew_id : null,
      ids(crews),
      ids(assets),
      ids(locations),
      ids(plans),
      ids(people),
    ],
  );
  return rows[0]?.ok === true;
}

const audienceFields = (audience: HomeAudience) => ({
  crew_id: audience.level === "team" ? audience.crew_id : null,
  role: audience.level === "role" ? audience.role : null,
});

async function startOf(
  db: Db,
  person: string,
  site: string,
  held: HeldRoles,
): Promise<HomeStartAnswer> {
  const published = await db.query<CardRow>(
    `SELECT ${CARD} FROM home_default d
     WHERE d.site_id = $1 AND d.deleted_at IS NULL
       AND ${publishedTo("$2", "$3")}
     ORDER BY lower(d.name), d.id`,
    [site, person, heldList(held)],
  );
  const mine = await db.query<{
    chose: boolean;
    home_default_id: string | null;
    has_own: boolean;
  }>(
    `SELECT c.id IS NOT NULL AS chose, c.home_default_id,
       EXISTS (SELECT 1 FROM home_pin p
               WHERE p.site_id = $1 AND p.person_id = $2
                 AND p.deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM home_layout l
                  WHERE l.site_id = $1 AND l.person_id = $2
                    AND l.deleted_at IS NULL
                    AND l.placements IS NOT NULL) AS has_own
     FROM (SELECT 1) one
     LEFT JOIN home_start_choice c
       ON c.site_id = $1 AND c.person_id = $2 AND c.deleted_at IS NULL`,
    [site, person],
  );
  const row = mine.rows[0];
  const defaults = published.rows.map(cardOf);
  const hasOwn = row?.has_own === true;
  const preference = !row?.chose
    ? null
    : row.home_default_id
      ? ({ kind: "default", id: row.home_default_id } as const)
      : ({ kind: "own" } as const);
  return {
    start: homeStartOf({ preference, hasOwn, defaults }),
    defaults,
    has_own: hasOwn,
  };
}

/** A site's published Home layouts, and which one a person starts with. */
export function createHomeDefaultsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  /** A change by an Admin, checked in the transaction that makes it. */
  const administer = <T>(
    person: string,
    site: string,
    id: string,
    apply: (
      tx: ActorTx,
      row: (Row & { live: boolean }) | undefined,
    ) => Promise<T | HomeDefaultRefusal>,
  ) =>
    withActor<T | HomeDefaultRefusal>(pool, person, async (tx) => {
      const held = await readablePmSite(tx.client, person, site);
      if (!held) return NOT_FOUND;
      if (!mayDo(held, "editSites")) return REFUSED;
      const { rows } = await tx.client.query<
        Row & { here: boolean; live: boolean }
      >(
        `SELECT ${CARD}, d.widgets, d.site_id = $2 AS here,
           d.deleted_at IS NULL AS live
         FROM home_default d WHERE d.id = $1 FOR UPDATE`,
        [id, site],
      );
      const row = rows[0];
      if (row && !row.here) return NOT_FOUND;
      await actAs(tx, held, "editSites");
      return apply(tx, row);
    });

  const tell = (tx: ActorTx, siteId: string, recordId: string) =>
    emitEvent(tx, { kind: "home_default_changed", siteId, recordId });

  return {
    /** Every live default at the site, for the Admins who publish them. */
    async list(
      person: string,
      site: string,
    ): Promise<{ defaults: HomeDefault[] } | HomeDefaultRefusal> {
      const held = await readablePmSite(pool, person, site);
      if (!held) return NOT_FOUND;
      if (!mayDo(held, "editSites")) return REFUSED;
      const { rows } = await pool.query<Row>(
        `SELECT ${CARD}, d.widgets FROM home_default d
         WHERE d.site_id = $1 AND d.deleted_at IS NULL
         ORDER BY lower(d.name), d.id`,
        [site],
      );
      return { defaults: rows.map(defaultOf) };
    },

    /** A repeat of a publication that already landed answers with it as it is. */
    async publish(
      person: string,
      site: string,
      id: string,
      input: SaveHomeDefault,
    ): Promise<HomeDefault | HomeDefaultRefusal | SettingsRefusal> {
      try {
        return await administer<HomeDefault | SettingsRefusal>(
          person,
          site,
          id,
          async (tx, row) => {
            if (row ? !row.live : input.revision > 0) return NOT_FOUND;
            const current = row && defaultOf(row);
            if (current && !same(current.audience, input.audience))
              return AUDIENCE_KEPT;
            if (current && same(contentOf(current), contentOf(input)))
              return current;
            if ((current?.revision ?? 0) !== input.revision) return CHANGED;
            if (!(await atSite(tx.client, site, input))) return NOT_AT_SITE;
            for (const { kind, settings } of input.widgets) {
              if (kind !== "pm_compliance") continue;
              const refused = await pmViewRangeRefusal(
                tx.client,
                site,
                settings.range,
                now,
              );
              if (refused) return refused;
            }
            const fields = {
              name: input.name,
              summary: input.summary,
              widgets: JSON.stringify(input.widgets),
            };
            const { version } = current
              ? await updateRecord(tx, "home_default", id, fields)
              : await createRecord(tx, "home_default", {
                  id,
                  site_id: site,
                  ...audienceFields(input.audience),
                  ...fields,
                });
            await tell(tx, site, id);
            return { id, ...input, revision: version };
          },
        );
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          err.constraint === "home_default_pkey"
        )
          return CHANGED;
        throw err;
      }
    },

    withdraw: (person: string, site: string, id: string, revision: number) =>
      administer<{ removed: true }>(person, site, id, async (tx, row) => {
        if (!row) return NOT_FOUND;
        if (!row.live) return { removed: true };
        if (row.version !== revision) return CHANGED;
        await removeRecord(tx, "home_default", id);
        await tell(tx, site, id);
        return { removed: true };
      }),

    /** The sections of a default the person may open, or its Admin manages. */
    async preview(
      person: string,
      site: string,
      id: string,
    ): Promise<HomeDefault | HomeDefaultRefusal> {
      const held = await readablePmSite(pool, person, site);
      if (!held) return NOT_FOUND;
      const { rows } = await pool.query<Row>(
        `SELECT ${CARD}, d.widgets FROM home_default d
         WHERE d.id = $1 AND d.site_id = $2 AND d.deleted_at IS NULL
           AND ($5::boolean OR ${publishedTo("$3", "$4")})`,
        [id, site, person, heldList(held), mayDo(held, "editSites")],
      );
      return rows[0] ? defaultOf(rows[0]) : NOT_FOUND;
    },

    async start(
      person: string,
      site: string,
    ): Promise<HomeStartAnswer | HomeDefaultRefusal> {
      const held = await readablePmSite(pool, person, site);
      return held ? startOf(pool, person, site, held) : NOT_FOUND;
    },

    /** Points the person's Home at a layout; their pins and arrangement stay. */
    choose: (person: string, site: string, choice: HomeChoice) =>
      withActor<HomeStartAnswer | HomeDefaultRefusal>(
        pool,
        person,
        async (tx) => {
          await tx.client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('home_start_choice:' || $1::text || ':' || $2::text, 0))",
            [site, person],
          );
          const held = await readablePmSite(tx.client, person, site);
          if (!held) return NOT_FOUND;
          if (choice.kind === "default") {
            const { rows } = await tx.client.query<{ version: number }>(
              `SELECT d.version FROM home_default d
               WHERE d.id = $1 AND d.site_id = $2 AND d.deleted_at IS NULL
                 AND ${publishedTo("$3", "$4")} FOR SHARE OF d`,
              [choice.id, site, person, heldList(held)],
            );
            if (!rows[0]) return NOT_FOUND;
            if (rows[0].version !== choice.revision) return CHANGED;
          }
          const home_default_id = choice.kind === "default" ? choice.id : null;
          const { rows } = await tx.client.query<{
            id: string;
            home_default_id: string | null;
          }>(
            `SELECT id, home_default_id FROM home_start_choice
             WHERE site_id = $1 AND person_id = $2`,
            [site, person],
          );
          const kept = rows[0];
          if (!kept || kept.home_default_id !== home_default_id) {
            await actAs(tx, held, "readSiteRecords");
            if (kept)
              await updateRecord(tx, "home_start_choice", kept.id, {
                home_default_id,
              });
            else
              await createRecord(tx, "home_start_choice", {
                site_id: site,
                person_id: person,
                home_default_id,
              });
          }
          return startOf(tx.client, person, site, held);
        },
      ),
  };
}
