import type { HomeStart } from "./home-default.ts";
import {
  type HomeChartColor,
  type HomeSection,
  type HomeTab,
  plainHomeWidget,
  setHomeWidget,
} from "./home-design.ts";
import {
  arrangeHomePins,
  type HomeLayoutContent,
  type HomeLayoutDraft,
  type HomePinSize,
  type HomeSurface,
  moveHomePin,
} from "./home-layout.ts";
import type { HomeLayoutNames } from "./home-layout-names.ts";

/**
 * Where a person is on Home this session, kept by the client for one person at
 * one site. Changing it never changes the starting layout. Filters and rolling
 * dates stay with each pin's settings, so a return reads them afresh.
 */
export interface HomeView {
  layout_id: string | null;
  tab_id: string | null;
  /** Sections folded or opened by hand, by id. */
  folded: Readonly<Record<string, boolean>>;
}

export const openHomeLayout = (layoutId: string | null): HomeView => ({
  layout_id: layoutId,
  tab_id: null,
  folded: {},
});

/** The view left this session, or the starting layout when there is none to return to. */
export function returnToHome(
  { layouts, starting, phone_starting }: HomeLayoutNames,
  left: HomeView | null,
  surface: HomeSurface,
): HomeView {
  const there = [null, ...layouts.map(({ id }) => id)];
  if (left && there.includes(left.layout_id)) return left;
  const own = surface === "phone" ? phone_starting : null;
  return openHomeLayout(own ? own.layout_id : starting);
}

/** What Home opens on a surface: a layout of the person's own, or as `HomeStart` says. */
export type HomeOpening =
  | { kind: "own"; view: HomeView }
  | Exclude<HomeStart, { kind: "own" }>;

/**
 * Joins the shared start with the person's layouts. The view left this session
 * comes first, then a phone's separate start, then the start devices share.
 */
export function openHome(
  start: HomeStart,
  names: HomeLayoutNames,
  left: HomeView | null,
  surface: HomeSurface,
): HomeOpening {
  const view = returnToHome(names, left, surface);
  const separate = surface === "phone" && names.phone_starting !== null;
  return start.kind === "own" || separate || view === left
    ? { kind: "own", view }
    : start;
}

export interface HomeScreenWidget<P> {
  pin: P;
  size: HomePinSize;
  /** Null shows the pin's own name. */
  title: string | null;
  color: HomeChartColor;
}

export interface HomeScreenGroup<P> {
  /** Null for the widgets above the sections. */
  section: HomeSection | null;
  folded: boolean;
  widgets: HomeScreenWidget<P>[];
}

export interface HomeScreen<P> {
  tabs: HomeTab[];
  tab_id: string | null;
  groups: HomeScreenGroup<P>[];
  /** Previews for Add to mobile. */
  to_add: HomeScreenWidget<P>[];
  /** Pins on another tab, folded away or still to add: show their required warnings outside the groups. */
  out_of_sight: P[];
}

/** Null when `layout` answers for a layout the person has since switched away from. */
export function homeScreen<P extends { id: string }>(
  pins: readonly P[],
  layout: HomeLayoutContent & Pick<HomeLayoutDraft, "layout_id" | "to_add">,
  view: HomeView,
): HomeScreen<P> | null {
  if (layout.layout_id !== view.layout_id) return null;
  const to_add = layout.to_add.flatMap(({ pin_id, size, title, color }) => {
    const pin = pins.find(({ id }) => id === pin_id);
    return pin ? [{ pin, size, title, color }] : [];
  });
  const waiting = to_add.map(({ pin }) => pin);
  const { tabs, sections, widgets } = layout.design;
  const first = tabs[0]?.id ?? null;
  const tab_id = tabs.find(({ id }) => id === view.tab_id)?.id ?? first;
  const looks = new Map(widgets.map((widget) => [widget.pin_id, widget]));
  const arranged = arrangeHomePins(
    pins.filter((pin) => !waiting.includes(pin)),
    layout.placements,
  ).map((placed) => ({
    ...placed,
    look: looks.get(placed.pin.id) ?? plainHomeWidget,
  }));
  const within = (sectionId: string | null): HomeScreenWidget<P>[] =>
    arranged
      .filter(({ look }) => look.section_id === sectionId)
      .map(({ pin, size, look }) => ({
        pin,
        size,
        title: look.title,
        color: look.color,
      }));
  const above = tab_id === first ? within(null) : [];
  const groups: HomeScreenGroup<P>[] = [
    ...(above.length > 0
      ? [{ section: null, folded: false, widgets: above }]
      : []),
    ...sections
      .filter((section) => section.tab_id === tab_id)
      .map((section) => ({
        section,
        folded:
          section.fold !== "fixed" &&
          (view.folded[section.id] ?? section.fold === "closed"),
        widgets: within(section.id),
      })),
  ];
  const seen = new Set(
    groups.flatMap(({ folded, widgets: shown }) =>
      folded ? [] : shown.map(({ pin }) => pin.id),
    ),
  );
  return {
    tabs,
    tab_id,
    groups,
    to_add,
    out_of_sight: [
      ...arranged.flatMap(({ pin }) => (seen.has(pin.id) ? [] : [pin])),
      ...waiting,
    ],
  };
}

/** Puts a waiting widget in a group, at a place counted from 1. */
export function addHomePin<
  C extends HomeLayoutContent & Pick<HomeLayoutDraft, "to_add">,
>(
  content: C,
  pinId: string,
  { section_id, position }: Pick<HomePinPlace, "section_id" | "position">,
): C {
  const adding = content.to_add.find(({ pin_id }) => pin_id === pinId);
  const known =
    section_id === null ||
    content.design.sections.some(({ id }) => id === section_id);
  if (!adding || !known) return content;
  const { size, title, color } = adding;
  const added = {
    ...content,
    placements: [...content.placements, { pin_id: pinId, size }],
    design: setHomeWidget(content.design, pinId, { title, color, section_id }),
    to_add: content.to_add.filter((each) => each !== adding),
  };
  const next = groupOf(added, pinId).pins[Math.max(1, position) - 1] ?? pinId;
  const to = added.placements.findIndex(({ pin_id }) => pin_id === next);
  return { ...added, placements: moveHomePin(added.placements, pinId, to) };
}

/** A move a button can make, for people who don't drag. */
export type HomeMove =
  | { to: "earlier" }
  | { to: "later" }
  | { to: "section"; section_id: string | null };

/** Where a widget is in its group, counted from 1, and the moves that would change it. */
export interface HomePinPlace {
  section_id: string | null;
  position: number;
  count: number;
  moves: HomeMove[];
}

function groupOf({ placements, design }: HomeLayoutContent, pinId: string) {
  const sectionOf = (pin: string) =>
    design.widgets.find(({ pin_id }) => pin_id === pin)?.section_id ?? null;
  const section_id = sectionOf(pinId);
  const pins = placements
    .map(({ pin_id }) => pin_id)
    .filter((pin) => sectionOf(pin) === section_id);
  return { section_id, pins, index: pins.indexOf(pinId) };
}

export function homePinPlace(
  content: HomeLayoutContent,
  pinId: string,
): HomePinPlace | null {
  const { section_id, pins, index } = groupOf(content, pinId);
  if (index < 0) return null;
  const others = [null, ...content.design.sections.map(({ id }) => id)].filter(
    (id) => id !== section_id,
  );
  return {
    section_id,
    position: index + 1,
    count: pins.length,
    moves: [
      ...(index > 0 ? [{ to: "earlier" } as const] : []),
      ...(index < pins.length - 1 ? [{ to: "later" } as const] : []),
      ...others.map((id) => ({ to: "section", section_id: id }) as const),
    ],
  };
}

/** Steps past one widget in the same group, or goes to the end of another. */
export function moveOnHome<C extends HomeLayoutContent>(
  content: C,
  pinId: string,
  move: HomeMove,
): C {
  const { placements, design } = content;
  const { section_id, pins, index } = groupOf(content, pinId);
  if (index < 0) return content;
  if (move.to === "section") {
    const known =
      move.section_id === null ||
      design.sections.some(({ id }) => id === move.section_id);
    if (!known || move.section_id === section_id) return content;
    return {
      ...content,
      placements: moveHomePin(placements, pinId, placements.length),
      design: setHomeWidget(design, pinId, { section_id: move.section_id }),
    };
  }
  const neighbour = pins[move.to === "earlier" ? index - 1 : index + 1];
  if (neighbour === undefined) return content;
  const to = placements.findIndex(({ pin_id }) => pin_id === neighbour);
  return { ...content, placements: moveHomePin(placements, pinId, to) };
}
