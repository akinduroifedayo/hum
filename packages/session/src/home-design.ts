import { isUuid } from "./parse.ts";
import { exactly, oneOf, SavedViewProblem, savedName } from "./saved-view.ts";

/** The data palette in `DESIGN.md`: for chart marks only, never a status. */
export const homeChartColors = ["iris", "teal", "rose"] as const;
export type HomeChartColor = (typeof homeChartColors)[number];

export const homeSpacings = ["standard", "compact"] as const;
export type HomeSpacing = (typeof homeSpacings)[number];

export const homeDensities = ["standard", "compact"] as const;
export type HomeDensity = (typeof homeDensities)[number];

export const homeFolds = ["fixed", "open", "closed"] as const;
/** `open` and `closed` can fold and say how the section starts. */
export type HomeFold = (typeof homeFolds)[number];

export interface HomeTab {
  id: string;
  name: string;
}

/** A group of widgets. One that folds has a heading to open it by. */
export interface HomeSection {
  id: string;
  /** Null only while the layout has no tabs. */
  tab_id: string | null;
  heading: string | null;
  fold: HomeFold;
}

/** How one layout shows a pin of any kind; the pin itself is the same in every layout. */
export interface HomeWidgetLook {
  pin_id: string;
  /** Null shows the pin's own name. */
  title: string | null;
  color: HomeChartColor;
  /** Null is above the sections, on the first tab. */
  section_id: string | null;
}

/** How a layout looks and groups its pins. Tabs and sections are in reading order. */
export interface HomeDesign {
  spacing: HomeSpacing;
  density: HomeDensity;
  tabs: HomeTab[];
  sections: HomeSection[];
  /** A pin with no entry looks as `plainHomeWidget` says. */
  widgets: HomeWidgetLook[];
}

export const plainHomeWidget: Omit<HomeWidgetLook, "pin_id"> = {
  title: null,
  color: "iris",
  section_id: null,
};

export const plainHomeDesign: HomeDesign = {
  spacing: "standard",
  density: "standard",
  tabs: [],
  sections: [],
  widgets: [],
};

export function setHomeWidget(
  design: HomeDesign,
  pinId: string,
  change: Partial<Omit<HomeWidgetLook, "pin_id">>,
): HomeDesign {
  const { widgets } = design;
  const known = widgets.some(({ pin_id }) => pin_id === pinId);
  return {
    ...design,
    widgets: known
      ? widgets.map((each) =>
          each.pin_id === pinId ? { ...each, ...change } : each,
        )
      : [...widgets, { pin_id: pinId, ...plainHomeWidget, ...change }],
  };
}

/** The first tab takes in every section there is. */
export const addHomeTab = (design: HomeDesign, tab: HomeTab): HomeDesign => ({
  ...design,
  tabs: [...design.tabs, tab],
  sections: design.sections.map((section) => ({
    ...section,
    tab_id: section.tab_id ?? tab.id,
  })),
});

/** The tab's sections move to the first tab left. */
export function removeHomeTab(design: HomeDesign, tabId: string): HomeDesign {
  const tabs = design.tabs.filter(({ id }) => id !== tabId);
  const next = tabs[0]?.id ?? null;
  return {
    ...design,
    tabs,
    sections: design.sections.map((section) =>
      section.tab_id === tabId ? { ...section, tab_id: next } : section,
    ),
  };
}

/** The section's widgets move above the sections. */
export const removeHomeSection = (
  design: HomeDesign,
  sectionId: string,
): HomeDesign => ({
  ...design,
  sections: design.sections.filter(({ id }) => id !== sectionId),
  widgets: design.widgets.map((widget) =>
    widget.section_id === sectionId ? { ...widget, section_id: null } : widget,
  ),
});

const FIELD = "design";

function idOf(value: unknown): string {
  if (!isUuid(value)) throw new SavedViewProblem(FIELD);
  return value.toLowerCase();
}

const orNull = <T>(value: unknown, read: (value: unknown) => T): T | null =>
  value === null ? null : read(value);

const wordsOf = (value: unknown) => savedName(value, FIELD);

function tabOf(value: unknown): HomeTab {
  const given = exactly(value, ["id", "name"], FIELD);
  return { id: idOf(given.id), name: wordsOf(given.name) };
}

function sectionOf(value: unknown): HomeSection {
  const given = exactly(value, ["id", "tab_id", "heading", "fold"], FIELD);
  const section = {
    id: idOf(given.id),
    tab_id: orNull(given.tab_id, idOf),
    heading: orNull(given.heading, wordsOf),
    fold: oneOf(given.fold, homeFolds, FIELD),
  };
  if (section.heading === null && section.fold !== "fixed")
    throw new SavedViewProblem(FIELD);
  return section;
}

function widgetOf(value: unknown): HomeWidgetLook {
  const given = exactly(
    value,
    ["pin_id", "title", "color", "section_id"],
    FIELD,
  );
  return {
    pin_id: idOf(given.pin_id),
    title: orNull(given.title, wordsOf),
    color: oneOf(given.color, homeChartColors, FIELD),
    section_id: orNull(given.section_id, idOf),
  };
}

/** Each entry once, and the ids they go by. */
function listOf<T>(
  value: unknown,
  read: (value: unknown) => T,
  key: (each: T) => string,
): { all: T[]; ids: Set<string> } {
  if (!Array.isArray(value)) throw new SavedViewProblem(FIELD);
  const all = value.map(read);
  const ids = new Set(all.map(key));
  if (ids.size !== all.length) throw new SavedViewProblem(FIELD);
  return { all, ids };
}

export function parseHomeDesign(value: unknown): HomeDesign {
  const given = exactly(
    value,
    ["spacing", "density", "tabs", "sections", "widgets"],
    FIELD,
  );
  const tabs = listOf(given.tabs, tabOf, ({ id }) => id);
  const sections = listOf(given.sections, sectionOf, ({ id }) => id);
  const widgets = listOf(given.widgets, widgetOf, ({ pin_id }) => pin_id);
  const placed =
    sections.all.every(({ tab_id }) =>
      tab_id === null ? tabs.ids.size === 0 : tabs.ids.has(tab_id),
    ) &&
    widgets.all.every(
      ({ section_id }) => section_id === null || sections.ids.has(section_id),
    );
  if (!placed) throw new SavedViewProblem(FIELD);
  return {
    spacing: oneOf(given.spacing, homeSpacings, FIELD),
    density: oneOf(given.density, homeDensities, FIELD),
    tabs: tabs.all,
    sections: sections.all,
    widgets: widgets.all,
  };
}
