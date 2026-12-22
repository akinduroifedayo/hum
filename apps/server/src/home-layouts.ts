import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  arrangeHomePins,
  type HomeAddition,
  type HomeDesign,
  type HomeLayout,
  type HomeLayoutContent,
  type HomeLayoutDraft,
  type HomeLayoutRefusal,
  type HomePlacement,
  type HomeSurface,
  parseHomeDesign,
  plainHomeDesign,
  plainHomeWidget,
  type SaveHomeLayout,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, type HeldRoles } from "./access.ts";
import { createHomeLayoutNames, ownsHomeLayout } from "./home-layout-names.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

const NOT_FOUND = { error: "not_found" } as const;
const CHANGED = { error: "home_layout_changed" } as const;
const PINS_CHANGED = { error: "home_pins_changed" } as const;

export type HomeLayoutsService = ReturnType<typeof createHomeLayoutsService>;

interface Row extends RecordFields {
  surface: HomeSurface;
  placements: HomePlacement[] | null;
  design: unknown;
  draft: HomePlacement[] | null;
  draft_design: unknown;
}

/** One surface of one of a person's layouts, as they may see it now. */
interface Home {
  person: string;
  site: string;
  surface: HomeSurface;
  /** The named layout, or null for the original Home. */
  layout: string | null;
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
  layout: string | null,
): Promise<Home | null> {
  const held = await readablePmSite(db, person, site);
  if (!held) return null;
  if (layout && !(await ownsHomeLayout(db, person, site, layout))) return null;
  const pins = await db.query<{ id: string }>(
    `SELECT id FROM home_pin
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL
     ORDER BY created_at, id`,
    [site, person],
  );
  const { rows } = await db.query<Row>(
    `SELECT * FROM home_layout
     WHERE site_id = $1 AND person_id = $2 AND name_id IS NOT DISTINCT FROM $3
       AND deleted_at IS NULL`,
    [site, person, layout],
  );
  const on = (each: HomeSurface) => rows.find((row) => row.surface === each);
  return {
    person,
    site,
    surface,
    layout,
    held,
    pins: pins.rows,
    own: on(surface),
    web: on("web"),
  };
}

/**
 * What is stored, over the pins there are now. Web takes in `every` pin; a
 * phone's own arrangement leaves the ones it hasn't placed to `additionsTo`.
 */
function contentOf(
  { pins, surface }: Home,
  placements: readonly HomePlacement[],
  stored: unknown,
  every = surface === "web",
): HomeLayoutContent {
  const design = stored ? parseHomeDesign(stored) : plainHomeDesign;
  const ids = new Set(pins.map(({ id }) => id));
  const placed = new Set(placements.map(({ pin_id }) => pin_id));
  const shown = every ? pins : pins.filter(({ id }) => placed.has(id));
  return {
    placements: arrangeHomePins(shown, placements).map(({ pin, size }) => ({
      pin_id: pin.id,
      size,
    })),
    design: {
      ...design,
      widgets: design.widgets.filter(({ pin_id }) => ids.has(pin_id)),
    },
  };
}

/** The pins an arrangement leaves out, as web's saved Home shows them. */
function additionsTo(
  home: Home,
  { placements }: HomeLayoutContent,
): HomeAddition[] {
  const placed = new Set(placements.map(({ pin_id }) => pin_id));
  const web = contentOf(
    home,
    home.web?.placements ?? [],
    home.web?.design,
    true,
  );
  const looks = new Map(web.design.widgets.map((each) => [each.pin_id, each]));
  return web.placements
    .filter(({ pin_id }) => !placed.has(pin_id))
    .map((placement) => {
      const { title, color } = looks.get(placement.pin_id) ?? plainHomeWidget;
      return { ...placement, title, color };
    });
}

function layoutOf(home: Home): HomeLayout {
  const { surface, layout, own, web } = home;
  const inherited = surface === "phone" && !own?.placements;
  const saved = inherited ? web : own;
  const content = contentOf(
    home,
    saved?.placements ?? [],
    saved?.design,
    inherited || surface === "web",
  );
  return {
    surface,
    layout_id: layout,
    revision: own?.version ?? 0,
    ...content,
    to_add: additionsTo(home, content),
    inherited,
    has_draft: Boolean(own?.draft),
  };
}

function draftOf(home: Home): HomeLayoutDraft | typeof CHANGED {
  const { surface, layout, own } = home;
  if (!own?.draft) return CHANGED;
  const content = contentOf(home, own.draft, own.draft_design);
  return {
    surface,
    layout_id: layout,
    revision: own.version,
    ...content,
    to_add: additionsTo(home, content),
  };
}

const samePlacements = (
  a: readonly HomePlacement[],
  b: readonly HomePlacement[],
) =>
  a.length === b.length &&
  a.every(
    ({ pin_id, size }, i) => pin_id === b[i]?.pin_id && size === b[i]?.size,
  );

/** `parseHomeDesign` gives every design the same key order. */
const sameDesign = (a: HomeDesign, b: HomeDesign) =>
  JSON.stringify(a) === JSON.stringify(b);

const same = (a: HomeLayoutContent, b: HomeLayoutContent) =>
  samePlacements(a.placements, b.placements) && sameDesign(a.design, b.design);

const placesOnly = (
  { pins }: Home,
  { placements, design }: SaveHomeLayout,
): boolean => {
  const ids = new Set(pins.map(({ id }) => id));
  return [...placements, ...(design?.widgets ?? [])].every(({ pin_id }) =>
    ids.has(pin_id),
  );
};

interface Change {
  /** Left out, the saved Home stays as it is. */
  saved?: HomeLayoutContent;
  draft: HomeLayoutContent | null;
}

async function write(
  tx: ActorTx,
  home: Home,
  { saved, draft }: Change,
): Promise<Home> {
  await actAs(tx, home.held, "readSiteRecords");
  const fields = {
    ...(saved && {
      placements: JSON.stringify(saved.placements),
      design: JSON.stringify(saved.design),
    }),
    draft: draft && JSON.stringify(draft.placements),
    draft_design: draft && JSON.stringify(draft.design),
  };
  const own = home.own
    ? await updateRecord<Row>(tx, "home_layout", home.own.id, fields)
    : await createRecord<Row>(tx, "home_layout", {
        site_id: home.site,
        person_id: home.person,
        name_id: home.layout,
        surface: home.surface,
        ...fields,
      });
  return { ...home, own };
}

/**
 * A person's own Home layouts; every call checks they may read the site now.
 * A call that names no layout is about the original Home.
 */
export function createHomeLayoutsService({ pool }: { pool: Pool }) {
  /** Access, name and pins are read under the locks, after any change ahead of this one. */
  async function change<T>(
    person: string,
    site: string,
    surface: HomeSurface,
    layout: string | null,
    apply: (tx: ActorTx, home: Home) => Promise<T | HomeLayoutRefusal>,
  ): Promise<T | HomeLayoutRefusal> {
    try {
      return await withActor(pool, person, async (tx) => {
        if (
          layout &&
          !(await ownsHomeLayout(tx.client, person, site, layout, "FOR SHARE"))
        )
          return NOT_FOUND;
        await tx.client.query(
          `SELECT 1 FROM home_layout
           WHERE site_id = $1 AND person_id = $2 AND surface = $3
             AND name_id IS NOT DISTINCT FROM $4 FOR UPDATE`,
          [site, person, surface, layout],
        );
        const home = await homeOf(tx.client, person, site, surface, layout);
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
    ...createHomeLayoutNames(pool),

    async read(
      person: string,
      site: string,
      surface: HomeSurface,
      layout: string | null = null,
    ): Promise<HomeLayout | HomeLayoutRefusal> {
      const home = await homeOf(pool, person, site, surface, layout);
      return home ? layoutOf(home) : NOT_FOUND;
    },

    /** What a preview or a resume shows. */
    async draft(
      person: string,
      site: string,
      surface: HomeSurface,
      layout: string | null = null,
    ): Promise<HomeLayoutDraft | HomeLayoutRefusal> {
      const home = await homeOf(pool, person, site, surface, layout);
      return home ? draftOf(home) : NOT_FOUND;
    },

    /** A repeat of a draft that already landed answers with it as it is. */
    saveDraft: (
      person: string,
      site: string,
      surface: HomeSurface,
      input: SaveHomeLayout,
      layout: string | null = null,
    ) =>
      change<HomeLayoutDraft>(
        person,
        site,
        surface,
        layout,
        async (tx, home) => {
          if (!placesOnly(home, input)) return PINS_CHANGED;
          const drafted = draftOf(home);
          const kept = "error" in drafted ? null : drafted;
          const draft = contentOf(
            home,
            input.placements,
            input.design ?? (kept ?? layoutOf(home)).design,
          );
          if (kept && same(kept, draft)) return kept;
          if ((home.own?.version ?? 0) !== input.revision) return CHANGED;
          return draftOf(await write(tx, home, { draft }));
        },
      ),

    discardDraft: (
      person: string,
      site: string,
      surface: HomeSurface,
      revision: number,
      layout: string | null = null,
    ) =>
      change<HomeLayout>(person, site, surface, layout, async (tx, home) => {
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
      layout: string | null = null,
    ) =>
      change<HomeLayout>(person, site, surface, layout, async (tx, home) => {
        if (!placesOnly(home, input)) return PINS_CHANGED;
        const { own } = home;
        const drafted = draftOf(home);
        const shown = layoutOf(home);
        const saved = contentOf(
          home,
          input.placements,
          input.design ?? ("error" in drafted ? shown : drafted).design,
        );
        if (own?.placements && !own.draft && same(shown, saved)) return shown;
        if ((own?.version ?? 0) !== input.revision) return CHANGED;
        return layoutOf(await write(tx, home, { saved, draft: null }));
      }),
  };
}
