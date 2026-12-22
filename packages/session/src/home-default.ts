import type { BacklogViewSettings } from "./backlog-report.ts";
import { parseBacklogViewSettings } from "./backlog-view.ts";
import {
  type HomePinSize,
  homePinSizes,
  isHomeLayoutRevision,
} from "./home-layout.ts";
import type { HomePinKind } from "./home-pin.ts";
import { bool, isObject, isUuid } from "./parse.ts";
import {
  type PmComplianceViewSettings,
  parsePmComplianceViewSettings,
} from "./pm-compliance-saved-view.ts";
import { can, type Role, roles } from "./roles.ts";
import {
  exactly,
  MAX_SAVED_VIEW_NAME,
  oneOf,
  type SavedViewField,
  SavedViewProblem,
} from "./saved-view.ts";

/** Whose default wins, first to last. */
const homeLevels = ["team", "role", "site"] as const;

/** Who at one site a default is for; a team is a crew. */
export type HomeAudience =
  | { level: "team"; crew_id: string }
  | { level: "role"; role: Role }
  | { level: "site" };

interface Widget<K extends HomePinKind, S> {
  kind: K;
  name: string;
  size: HomePinSize;
  settings: S;
}

/** What a section shows, never whose pin it was or what it read. */
export type HomeDefaultWidget =
  | Widget<"backlog", BacklogViewSettings>
  | Widget<"pm_compliance", PmComplianceViewSettings>;

interface HomeDefaultHead {
  /** Goes up with each published change; 0 publishes a new default. */
  revision: number;
  name: string;
  summary: string;
  audience: HomeAudience;
}

export interface SaveHomeDefault extends HomeDefaultHead {
  /** In reading order, whatever is urgent. */
  widgets: HomeDefaultWidget[];
}

/** What a person sees before they open or preview it. */
export interface HomeDefaultCard extends HomeDefaultHead {
  id: string;
}

export interface HomeDefault extends HomeDefaultCard {
  widgets: HomeDefaultWidget[];
}

export type HomeDefaultRefusal =
  | { error: "not_found" }
  | { error: "role_refused" }
  /** It was published again or withdrawn since the revision last read. */
  | { error: "home_default_changed" }
  /** Another audience needs a default of its own. */
  | { error: "home_default_audience_kept" }
  /** Its team or a filter names a record this site doesn't have. */
  | { error: "home_default_not_at_site" };

/** The starting layout a person picked: their own Home or a published default. */
export type HomePreference = { kind: "own" } | { kind: "default"; id: string };

/** A default is picked at the revision previewed. */
export type HomeChoice =
  | { kind: "own" }
  | { kind: "default"; id: string; revision: number };

export type HomeStart =
  | { kind: "own" }
  | { kind: "default"; default: HomeDefaultCard }
  /** Equal matches at the highest level: the person picks one. */
  | { kind: "choose"; options: HomeDefaultCard[] }
  /** Nothing picked or published: the layout Hum ships for their role. */
  | { kind: "role" };

export interface HomeStartAnswer {
  start: HomeStart;
  /** Every default the person may open now, for switching. */
  defaults: HomeDefaultCard[];
  has_own: boolean;
}

/** `defaults` holds only what the person may open now. */
export function homeStartOf({
  preference,
  hasOwn,
  defaults,
}: {
  preference: HomePreference | null;
  hasOwn: boolean;
  defaults: readonly HomeDefaultCard[];
}): HomeStart {
  if (preference?.kind === "own") return { kind: "own" };
  const pickedId = preference?.id;
  const picked = defaults.find(({ id }) => id === pickedId);
  if (picked) return { kind: "default", default: picked };
  if (hasOwn) return { kind: "own" };
  for (const level of homeLevels) {
    const options = defaults.filter(({ audience }) => audience.level === level);
    const [only] = options;
    if (!only) continue;
    return options.length === 1
      ? { kind: "default", default: only }
      : { kind: "choose", options };
  }
  return { kind: "role" };
}

const MAX_SUMMARY = 200;
const MAX_WIDGETS = 24;

function textOf(value: unknown, max: number, field: SavedViewField): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0 || text.length > max || /\p{Cc}/u.test(text))
    throw new SavedViewProblem(field);
  return text;
}

function idOf(value: unknown, field: SavedViewField): string {
  if (!isUuid(value)) throw new SavedViewProblem(field);
  return value.toLowerCase();
}

function revisionOf(value: unknown, least: 0 | 1): number {
  if (!isHomeLayoutRevision(value) || value < least)
    throw new SavedViewProblem("revision");
  return value;
}

function audienceOf(value: unknown): HomeAudience {
  const field = "audience";
  const level = oneOf(
    isObject(value) ? value.level : undefined,
    homeLevels,
    field,
  );
  switch (level) {
    case "team": {
      const { crew_id } = exactly(value, ["level", "crew_id"], field);
      return { level, crew_id: idOf(crew_id, field) };
    }
    case "role": {
      const { role } = exactly(value, ["level", "role"], field);
      const readers = roles.filter((each) => can(each, "readSiteRecords"));
      return { level, role: oneOf(role, readers, field) };
    }
    case "site":
      exactly(value, ["level"], field);
      return { level };
  }
}

function widgetOf(value: unknown): HomeDefaultWidget {
  const field = "widgets";
  const given = exactly(value, ["kind", "name", "size", "settings"], field);
  const shown = {
    name: textOf(given.name, MAX_SAVED_VIEW_NAME, field),
    size: oneOf(given.size, homePinSizes, field),
  };
  switch (given.kind) {
    case "backlog":
      return {
        kind: "backlog",
        ...shown,
        settings: parseBacklogViewSettings(given.settings),
      };
    case "pm_compliance":
      return {
        kind: "pm_compliance",
        ...shown,
        settings: parsePmComplianceViewSettings(given.settings),
      };
    default:
      throw new SavedViewProblem(field);
  }
}

function widgetsOf(value: unknown): HomeDefaultWidget[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_WIDGETS)
    throw new SavedViewProblem("widgets");
  return value.map(widgetOf);
}

const HEAD = ["revision", "name", "summary", "audience"] as const;

const headOf = (
  given: Record<(typeof HEAD)[number], unknown>,
  least: 0 | 1,
): HomeDefaultHead => ({
  revision: revisionOf(given.revision, least),
  name: textOf(given.name, MAX_SAVED_VIEW_NAME, "name"),
  summary: textOf(given.summary, MAX_SUMMARY, "summary"),
  audience: audienceOf(given.audience),
});

export function parseSaveHomeDefault(body: unknown): SaveHomeDefault {
  const given = exactly(body, [...HEAD, "widgets"], "widgets");
  return { ...headOf(given, 0), widgets: widgetsOf(given.widgets) };
}

export function parseHomeDefaultCard(value: unknown): HomeDefaultCard {
  const given = exactly(value, ["id", ...HEAD], "default");
  return { id: idOf(given.id, "id"), ...headOf(given, 1) };
}

export function parseHomeDefault(value: unknown): HomeDefault {
  const given = exactly(value, ["id", ...HEAD, "widgets"], "default");
  return {
    id: idOf(given.id, "id"),
    ...headOf(given, 1),
    widgets: widgetsOf(given.widgets),
  };
}

function listOf<T>(value: unknown, parse: (each: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new SavedViewProblem("defaults");
  return value.map(parse);
}

export const parseHomeDefaults = (body: unknown): HomeDefault[] =>
  listOf(exactly(body, ["defaults"], "defaults").defaults, parseHomeDefault);

export function parseHomeChoice(body: unknown): HomeChoice {
  const kind = oneOf(
    isObject(body) ? body.kind : undefined,
    ["own", "default"],
    "kind",
  );
  if (kind === "own") {
    exactly(body, ["kind"], "kind");
    return { kind };
  }
  const given = exactly(body, ["kind", "id", "revision"], "kind");
  return {
    kind,
    id: idOf(given.id, "id"),
    revision: revisionOf(given.revision, 1),
  };
}

function startOf(value: unknown): HomeStart {
  const kind = oneOf(
    isObject(value) ? value.kind : undefined,
    ["own", "default", "choose", "role"],
    "start",
  );
  switch (kind) {
    case "own":
    case "role":
      return { kind };
    case "default": {
      const given = exactly(value, ["kind", "default"], "start");
      return { kind, default: parseHomeDefaultCard(given.default) };
    }
    case "choose": {
      const given = exactly(value, ["kind", "options"], "start");
      const options = listOf(given.options, parseHomeDefaultCard);
      if (options.length < 2) throw new SavedViewProblem("start");
      return { kind, options };
    }
  }
}

export function parseHomeStart(body: unknown): HomeStartAnswer {
  const given = exactly(body, ["start", "defaults", "has_own"], "start");
  return {
    start: startOf(given.start),
    defaults: listOf(given.defaults, parseHomeDefaultCard),
    has_own: bool(given.has_own, "has_own"),
  };
}
