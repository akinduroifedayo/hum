import {
  type AssetFlagsView,
  type Flag,
  type FlagListFilter,
  type FlagsScope,
  type FlagsView,
  flagsHeld,
  flagsToHandle,
  OPENING_FLAG_FILTER,
  yourFlags,
} from "@hum/session";

export { flagsScope } from "@hum/session";

/**
 * The web's equipment flags (#98): one reducer for the list, its filter, the
 * open flag and the dialog over it. Handlers see Flags to handle; anyone who
 * may flag sees Your flags.
 *
 * The shell stays open across a site switch or a role change, so the state
 * belongs to one scope (`flagsScope`): opening another starts it over, and
 * an answer asked for in another scope is dropped.
 */

export type FlagsLoad =
  | { kind: "loading" }
  | { kind: "loaded"; view: FlagsView }
  | { kind: "failed" };

/** Where a new flag starts: the place it was raised from, and any words already typed. */
export interface FlagStart {
  location_id: string | null;
  near_asset_id: string | null;
  name: string;
}

export type FlagDialog =
  | { kind: "none" }
  | { kind: "raise"; start: FlagStart }
  | { kind: "edit"; flag: Flag }
  | { kind: "withdraw"; flag: Flag }
  | { kind: "add"; flag: Flag }
  | { kind: "attach"; flag: Flag }
  | { kind: "dismiss"; flag: Flag };

/**
 * A handler's action reached Hum after someone else's (rule 9, two handlers):
 * the first action stands. `asset` is what this person added anyway; it stays.
 */
export interface FlagRefusal {
  flag_id: string;
  asset: { id: string; code: string | null; name: string } | null;
}

export interface FlagsState {
  /** The scope this state belongs to. */
  key: string;
  load: FlagsLoad;
  /** Which list the panel shows; handlers open on Flags to handle. */
  list: "handle" | "yours";
  filter: FlagListFilter;
  selected: string | null;
  dialog: FlagDialog;
  refusal: FlagRefusal | null;
}

/** What Hum answered, for the scope it was asked in. */
type Answer =
  | { type: "loaded"; view: FlagsView }
  | { type: "failed" }
  | { type: "saved"; flag: Flag }
  | { type: "refused"; refusal: FlagRefusal; flag: Flag | null };

export type FlagsAction =
  | { type: "opened"; key: string }
  | { type: "loading" }
  | (Answer & { key: string })
  | { type: "list"; list: "handle" | "yours" }
  | { type: "filter"; filter: Partial<FlagListFilter> }
  | { type: "select"; id: string | null }
  /**
   * Opens one flag from its asset's page, in the list it belongs to here.
   * `flag` is Hum's fresh copy: it replaces any listed one, and seeds the
   * list with only itself when the list hasn't loaded.
   */
  | {
      type: "show";
      key: string;
      flag: Flag;
      personId: string;
      may: { flag: boolean; handle: boolean };
    }
  | { type: "dialog"; dialog: FlagDialog }
  | { type: "refusal_done" };

export function openFlags(key: string): FlagsState {
  return {
    key,
    load: { kind: "loading" },
    list: "handle",
    filter: OPENING_FLAG_FILTER,
    selected: null,
    dialog: { kind: "none" },
    refusal: null,
  };
}

function withFlag(view: FlagsView, flag: Flag): FlagsView {
  const others = view.flags.filter((f) => f.id !== flag.id);
  const flags = [flag, ...others];
  return {
    ...view,
    flags,
    waiting_count: view.may_handle
      ? flags.filter((f) => f.status === "waiting").length
      : 0,
  };
}

export function flagsReducer(
  state: FlagsState,
  action: FlagsAction,
): FlagsState {
  if ("key" in action && action.key !== state.key)
    return action.type === "opened" ? openFlags(action.key) : state;
  switch (action.type) {
    case "opened":
      return state;
    case "loading":
      return state.load.kind === "loaded"
        ? state
        : { ...state, load: { kind: "loading" } };
    case "loaded":
      return {
        ...state,
        load: { kind: "loaded", view: action.view },
        list:
          state.load.kind === "loaded"
            ? state.list
            : action.view.may_handle
              ? "handle"
              : "yours",
      };
    case "failed":
      return state.load.kind === "loaded"
        ? state
        : { ...state, load: { kind: "failed" } };
    case "list":
      return { ...state, list: action.list, selected: null };
    case "filter":
      return { ...state, filter: { ...state.filter, ...action.filter } };
    case "select":
      return { ...state, selected: action.id, refusal: null };
    case "show": {
      const list = flagListFor(action.flag, action.personId);
      const view: FlagsView =
        state.load.kind === "loaded"
          ? state.load.view
          : {
              flags: [],
              waiting_count: 0,
              may_flag: action.may.flag,
              may_handle: action.may.handle,
            };
      return {
        ...state,
        load: { kind: "loaded", view: withFlag(view, action.flag) },
        list,
        // Handler lists open on waiting flags; an added one needs the rest.
        filter:
          list === "handle" && action.flag.status !== "waiting"
            ? { ...state.filter, status: "all" }
            : state.filter,
        selected: action.flag.id,
        refusal: null,
      };
    }
    case "dialog":
      return { ...state, dialog: action.dialog };
    case "saved":
      return state.load.kind === "loaded"
        ? {
            ...state,
            load: {
              kind: "loaded",
              view: withFlag(state.load.view, action.flag),
            },
            selected: action.flag.id,
            dialog: { kind: "none" },
          }
        : { ...state, dialog: { kind: "none" } };
    case "refused":
      return {
        ...state,
        load:
          state.load.kind === "loaded" && action.flag
            ? { kind: "loaded", view: withFlag(state.load.view, action.flag) }
            : state.load,
        dialog: { kind: "none" },
        selected: action.refusal.flag_id,
        refusal: action.refusal,
      };
    case "refusal_done":
      return { ...state, refusal: null };
  }
}

/** Where a flag opens: Your flags for its raiser, else Flags to handle. */
export function flagListFor(
  flag: Pick<Flag, "raised_by">,
  personId: string,
): "handle" | "yours" {
  return flag.raised_by === personId ? "yours" : "handle";
}

/** The rows the panel lists now. */
export function shownFlags(
  state: FlagsState,
  personId: string,
): { flat: Flag[] } | { waiting: Flag[]; handled: Flag[] } {
  if (state.load.kind !== "loaded") return { flat: [] };
  const { flags } = state.load.view;
  return state.list === "handle"
    ? { flat: flagsToHandle(flags, state.filter) }
    : yourFlags(flags, personId);
}

/**
 * Flags to handle with no rows (DESIGN.md Quiet and empty states, #822). It
 * is all done only on the filters the list opens on; once Status or Location
 * is changed, nothing shown means only that nothing matches.
 */
export function flagsEmptyOf(filter: FlagListFilter): "allDone" | "filtered" {
  return filter.status === OPENING_FLAG_FILTER.status &&
    filter.location === OPENING_FLAG_FILTER.location
    ? "allDone"
    : "filtered";
}

/**
 * An asset page's flags card: the flags behind it only while this person
 * holds them (raiser or handler at the open site), the kept photos for every
 * reader of the asset.
 */
export function assetFlagsFor(
  view: AssetFlagsView,
  scope: FlagsScope,
): AssetFlagsView {
  return { flags: flagsHeld(view.flags, scope), kept_photos: view.kept_photos };
}

/**
 * Whether the parent chosen in `Add asset from this flag` still takes a new
 * child asset there: live, in that location and not Retired. A refresh may
 * have removed, moved or retired it since it was chosen.
 */
export function parentFits(
  parentId: string,
  locationId: string,
  assets: readonly { id: string; location_id: string; state: string }[],
): boolean {
  return assets.some(
    (a) =>
      a.id === parentId &&
      a.location_id === locationId &&
      a.state !== "retired",
  );
}

export function selectedFlag(state: FlagsState): Flag | null {
  if (state.load.kind !== "loaded" || state.selected === null) return null;
  return state.load.view.flags.find((f) => f.id === state.selected) ?? null;
}

/** A photo as the flags API takes it: base64 JPEG without its `data:` prefix. */
export function photoFromDataUrl(dataUrl: string): string | null {
  const match = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  return match?.[1] ?? null;
}

/** The scale that fits a photo's longer side within `max` pixels, never larger. */
export function photoScale(width: number, height: number, max = 1600): number {
  const longer = Math.max(width, height);
  return longer > max ? max / longer : 1;
}
