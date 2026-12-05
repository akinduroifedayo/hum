import {
  type Flag,
  type FlagListFilter,
  type FlagsView,
  flagsToHandle,
  OPENING_FLAG_FILTER,
  yourFlags,
} from "@hum/session";

/**
 * The web's equipment flags (#98): one reducer for the list, its filter, the
 * open flag and the dialog over it. Handlers see Flags to handle; anyone who
 * may flag sees Your flags.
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
  load: FlagsLoad;
  /** Which list the panel shows; handlers open on Flags to handle. */
  list: "handle" | "yours";
  filter: FlagListFilter;
  selected: string | null;
  dialog: FlagDialog;
  refusal: FlagRefusal | null;
}

export type FlagsAction =
  | { type: "loading" }
  | { type: "loaded"; view: FlagsView }
  | { type: "failed" }
  | { type: "list"; list: "handle" | "yours" }
  | { type: "filter"; filter: Partial<FlagListFilter> }
  | { type: "select"; id: string | null }
  | { type: "dialog"; dialog: FlagDialog }
  | { type: "saved"; flag: Flag }
  | { type: "refused"; refusal: FlagRefusal; flag: Flag | null }
  | { type: "refusal_done" };

export const initialFlags: FlagsState = {
  load: { kind: "loading" },
  list: "handle",
  filter: OPENING_FLAG_FILTER,
  selected: null,
  dialog: { kind: "none" },
  refusal: null,
};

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
  switch (action.type) {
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
