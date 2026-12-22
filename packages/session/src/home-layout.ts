import {
  type HomeDesign,
  type HomeWidgetLook,
  homeChartColors,
  parseHomeDesign,
} from "./home-design.ts";
import { bool, isObject, isUuid, SessionViewError } from "./parse.ts";
import { oneOf, SavedViewProblem, savedName } from "./saved-view.ts";

const homeSurfaces = ["web", "phone"] as const;
export type HomeSurface = (typeof homeSurfaces)[number];

export const homePinSizes = ["small", "medium", "large"] as const;
/** Each surface draws a size in its own grid; no size leaves a pin out. */
export type HomePinSize = (typeof homePinSizes)[number];

export interface HomePlacement {
  pin_id: string;
  size: HomePinSize;
}

export interface HomeLayoutContent {
  /** In reading order. */
  placements: HomePlacement[];
  design: HomeDesign;
}

/** What to save over the revision last read. A design left out stays as it is. */
export interface SaveHomeLayout {
  revision: number;
  placements: HomePlacement[];
  design?: HomeDesign;
}

/** A pin an arranged phone hasn't placed yet, as web shows it. */
export type HomeAddition = HomePlacement &
  Pick<HomeWidgetLook, "title" | "color">;

/** A person's unfinished changes: Home shows them only once saved. */
export interface HomeLayoutDraft extends HomeLayoutContent {
  surface: HomeSurface;
  /** The named layout it belongs to; null is the original Home. */
  layout_id: string | null;
  revision: number;
  /** For Add to mobile, in web's order. Web places every pin, so it has none. */
  to_add: HomeAddition[];
}

/** Home as saved. It says a draft exists, never what is in it. */
export interface HomeLayout extends HomeLayoutDraft {
  /** The phone has no layout of its own, so it follows web's. */
  inherited: boolean;
  has_draft: boolean;
}

export type HomeLayoutRefusal =
  | { error: "not_found" }
  /** The layout or its draft moved on since the revision last read. */
  | { error: "home_layout_changed" }
  /** It places a pin that isn't on this person's Home now. */
  | { error: "home_pins_changed" };

/** Every pin, once: as placed, then any the layout leaves out. */
export function arrangeHomePins<P extends { id: string }>(
  pins: readonly P[],
  placements: readonly HomePlacement[],
): { pin: P; size: HomePinSize }[] {
  const left = new Map(pins.map((pin) => [pin.id, pin]));
  const placed = placements.flatMap(({ pin_id, size }) => {
    const pin = left.get(pin_id);
    left.delete(pin_id);
    return pin ? [{ pin, size }] : [];
  });
  return [
    ...placed,
    ...[...left.values()].map((pin) => ({ pin, size: "medium" as const })),
  ];
}

export function moveHomePin(
  placements: readonly HomePlacement[],
  pinId: string,
  to: number,
): HomePlacement[] {
  const moved = placements.filter(({ pin_id }) => pin_id === pinId);
  const rest = placements.filter(({ pin_id }) => pin_id !== pinId);
  const place = Math.max(0, to);
  return [...rest.slice(0, place), ...moved, ...rest.slice(place)];
}

export const resizeHomePin = (
  placements: readonly HomePlacement[],
  pinId: string,
  size: HomePinSize,
): HomePlacement[] =>
  placements.map((each) => (each.pin_id === pinId ? { ...each, size } : each));

export const homeSurfaceOf = (value: unknown): HomeSurface | undefined =>
  homeSurfaces.find((surface) => surface === value);

export const isHomeLayoutRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function placementsOf(value: unknown): HomePlacement[] | null {
  if (!Array.isArray(value)) return null;
  const placements: HomePlacement[] = [];
  for (const each of value) {
    if (!isObject(each) || Object.keys(each).length !== 2) return null;
    const { pin_id } = each;
    const size = homePinSizes.find((known) => known === each.size);
    if (!isUuid(pin_id) || !size) return null;
    placements.push({ pin_id: pin_id.toLowerCase(), size });
  }
  const pins = new Set(placements.map(({ pin_id }) => pin_id));
  return pins.size === placements.length ? placements : null;
}

export function parseSaveHomeLayout(
  body: unknown,
): SaveHomeLayout | { error: "bad_request"; field: keyof SaveHomeLayout } {
  const refuse = (field: keyof SaveHomeLayout) =>
    ({ error: "bad_request", field }) as const;
  if (!isObject(body)) return refuse("placements");
  const { revision, placements: given, design, ...others } = body;
  if (Object.keys(others).length > 0) return refuse("placements");
  if (!isHomeLayoutRevision(revision)) return refuse("revision");
  const placements = placementsOf(given);
  if (!placements) return refuse("placements");
  if (design === undefined) return { revision, placements };
  try {
    return { revision, placements, design: parseHomeDesign(design) };
  } catch (err) {
    if (!(err instanceof SavedViewProblem)) throw err;
    return refuse("design");
  }
}

function additionsOf(
  value: unknown,
  placements: readonly HomePlacement[],
): HomeAddition[] {
  const problem = () => new SessionViewError("layout.to_add can't be read");
  if (!Array.isArray(value)) throw problem();
  const additions = value.map((each: unknown): HomeAddition => {
    if (!isObject(each)) throw problem();
    const { pin_id, size, title, color } = each;
    const [placement] = placementsOf([{ pin_id, size }]) ?? [];
    if (!placement) throw problem();
    return {
      ...placement,
      title: title === null ? null : savedName(title, "to_add"),
      color: oneOf(color, homeChartColors, "to_add"),
    };
  });
  const all = [...placements, ...additions];
  if (new Set(all.map(({ pin_id }) => pin_id)).size !== all.length)
    throw problem();
  return additions;
}

export function parseHomeLayoutDraft(value: unknown): HomeLayoutDraft {
  if (!isObject(value)) throw new SessionViewError("layout is not an object");
  const surface = homeSurfaceOf(value.surface);
  if (!surface) throw new SessionViewError("layout.surface is not a surface");
  const { layout_id, revision, placements } = value;
  if (layout_id !== null && !isUuid(layout_id))
    throw new SessionViewError("layout.layout_id is not an id");
  const saved = parseSaveHomeLayout({ revision, placements });
  if ("error" in saved)
    throw new SessionViewError(`layout.${saved.field} can't be read`);
  const design = parseHomeDesign(value.design);
  const to_add = additionsOf(value.to_add, saved.placements);
  return { surface, layout_id, ...saved, design, to_add };
}

export function parseHomeLayout(value: unknown): HomeLayout {
  const draft = parseHomeLayoutDraft(value);
  const { inherited, has_draft } = value as Record<string, unknown>;
  return {
    ...draft,
    inherited: bool(inherited, "layout.inherited"),
    has_draft: bool(has_draft, "layout.has_draft"),
  };
}
