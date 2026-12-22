import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  arrangeHomePins,
  type HomeLayout,
  type HomeLayoutDraft,
  type HomeLayoutRefusal,
  type HomePlacement,
  type HomeSurface,
  type SaveHomeLayout,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "home_layout_changed" } as const;
const PINS_CHANGED = { error: "home_pins_changed" } as const;

export type HomeLayoutsService = ReturnType<typeof createHomeLayoutsService>;

interface Row extends RecordFields {
  surface: HomeSurface;
  placements: HomePlacement[] | null;
  draft: HomePlacement[] | null;
}

/** One surface of a person's Home, as they may see it now. */
interface Home {
  person: string;
  site: string;
  surface: HomeSurface;
  held: HeldRoles;
  pins: { id: string }[];
  own: Row | undefined;
  /** What a phone follows until it has its own. */
  web: Row | undefined;
}

async function homeOf(
  db: Pool | PoolClient,
  person: string,
  site: string,
  surface: HomeSurface,
): Promise<Home | null> {
  const held = await readablePmSite(db, person, site);
  if (!held) return null;
  const pins = await db.query<{ id: string }>(
    `SELECT id FROM home_pin
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
     ORDER BY created_at, id`,
    [site, person],
  );
  const { rows } = await db.query<Row>(
    `SELECT * FROM home_layout
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
    [site, person],
  );
  const on = (each: HomeSurface) => rows.find((row) => row.surface === each);
  return {
    person,
    site,
    surface,
    held,
    pins: pins.rows,
    own: on(surface),
    web: on("web"),
  };
}

const arrange = ({ pins }: Home, placements: readonly HomePlacement[]) =>
  arrangeHomePins(pins, placements).map(
    ({ pin, size }): HomePlacement => ({ pin_id: pin.id, size }),
  );

function layoutOf(home: Home): HomeLayout {
  const { surface, own, web } = home;
  const inherited = surface === "phone" && !own?.placements;
  const saved = inherited ? web?.placements : own?.placements;
  return {
    surface,
    revision: own?.version ?? 0,
    placements: arrange(home, saved ?? []),
    inherited,
    has_draft: Boolean(own?.draft),
  };
}

const draftOf = (home: Home): HomeLayoutDraft | typeof CHANGED =>
  home.own?.draft
    ? {
        surface: home.surface,
        revision: home.own.version,
        placements: arrange(home, home.own.draft),
      }
    : CHANGED;

const same = (a: readonly HomePlacement[], b: readonly HomePlacement[]) =>
  a.length === b.length &&
  a.every(
    ({ pin_id, size }, i) => pin_id === b[i]?.pin_id && size === b[i]?.size,
  );

const placesOnly = (
  { pins }: Home,
  placements: readonly HomePlacement[],
): boolean => {
  const ids = new Set(pins.map(({ id }) => id));
  return placements.every(({ pin_id }) => ids.has(pin_id));
};

async function write(
  tx: ActorTx,
  home: Home,
  { placements, draft }: Partial<Pick<Row, "placements">> & Pick<Row, "draft">,
): Promise<Home> {
  await actAs(tx, home.held, "readSiteRecords");
  const fields = {
    ...(placements && { placements: JSON.stringify(placements) }),
    draft: draft && JSON.stringify(draft),
  };
  const own = home.own
    ? await updateRecord<Row>(tx, "home_layout", home.own.id, fields)
    : await createRecord<Row>(tx, "home_layout", {
        site_id: home.site,
        person_id: home.person,
        surface: home.surface,
        ...fields,
      });
  return { ...home, own };
}

/** A person's own Home layouts; every call checks they may read the site now. */
export function createHomeLayoutsService({ pool }: { pool: Pool }) {
  /** Access and pins are read under the row's lock, after any change ahead of this one. */
  async function change<T>(
    person: string,
    site: string,
    surface: HomeSurface,
    apply: (tx: ActorTx, home: Home) => Promise<T | HomeLayoutRefusal>,
  ): Promise<T | HomeLayoutRefusal> {
    try {
      return await withActor(pool, person, async (tx) => {
        await tx.client.query(
          `SELECT 1 FROM home_layout
           WHERE site_id = $1 AND person_id = $2 AND surface = $3 FOR UPDATE`,
          [site, person, surface],
        );
        const home = await homeOf(tx.client, person, site, surface);
        return home ? apply(tx, home) : NOT_FOUND;
      });
    } catch (err) {
      if (
        err instanceof pg.DatabaseError &&
        err.constraint === "home_layout_once"
      )
        return CHANGED;
      throw err;
    }
  }

  return {
    async read(
      person: string,
      site: string,
      surface: HomeSurface,
    ): Promise<HomeLayout | HomeLayoutRefusal> {
      const home = await homeOf(pool, person, site, surface);
      return home ? layoutOf(home) : NOT_FOUND;
    },

    /** What a preview or a resume shows. */
    async draft(
      person: string,
      site: string,
      surface: HomeSurface,
    ): Promise<HomeLayoutDraft | HomeLayoutRefusal> {
      const home = await homeOf(pool, person, site, surface);
      return home ? draftOf(home) : NOT_FOUND;
    },

    /** A repeat of a draft that already landed answers with it as it is. */
    saveDraft: (
      person: string,
      site: string,
      surface: HomeSurface,
      input: SaveHomeLayout,
    ) =>
      change<HomeLayoutDraft>(person, site, surface, async (tx, home) => {
        if (!placesOnly(home, input.placements)) return PINS_CHANGED;
        const draft = arrange(home, input.placements);
        const kept = home.own?.draft;
        if (kept && same(arrange(home, kept), draft)) return draftOf(home);
        if ((home.own?.version ?? 0) !== input.revision) return CHANGED;
        return draftOf(await write(tx, home, { draft }));
      }),

    discardDraft: (
      person: string,
      site: string,
      surface: HomeSurface,
      revision: number,
    ) =>
      change<HomeLayout>(person, site, surface, async (tx, home) => {
        if (!home.own?.draft) return layoutOf(home);
        if (home.own.version !== revision) return CHANGED;
        return layoutOf(await write(tx, home, { draft: null }));
      }),

    /** Puts the arrangement on Home and ends the draft. A repeat answers with it as it is. */
    save: (
      person: string,
      site: string,
      surface: HomeSurface,
      input: SaveHomeLayout,
    ) =>
      change<HomeLayout>(person, site, surface, async (tx, home) => {
        if (!placesOnly(home, input.placements)) return PINS_CHANGED;
        const placements = arrange(home, input.placements);
        const { own } = home;
        if (
          own?.placements &&
          !own.draft &&
          same(arrange(home, own.placements), placements)
        )
          return layoutOf(home);
        if ((own?.version ?? 0) !== input.revision) return CHANGED;
        return layoutOf(await write(tx, home, { placements, draft: null }));
      }),
  };
}
