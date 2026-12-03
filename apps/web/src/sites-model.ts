import {
  normaliseSite,
  type Role,
  type Session,
  type Site,
  type SiteDetails,
  type SiteField,
  type SiteInput,
  siteDay,
  siteProblem,
} from "@hum/session";
import type { SitesFailure, SitesResult } from "./sites-api.ts";
import { type SiteFieldProblem, sitesCopy } from "./sites-copy.ts";

/** Only an Admin manages sites (Foundation rule 7): a company Admin, or a site's own Admin. */
export function managesSites(session: Session): boolean {
  return (
    session.companyRole === "Admin" ||
    Object.values(session.roleAt).includes("Admin")
  );
}

/** The switcher's rows for what is typed in `Find a site`: code or name, any case. */
export function filterSites(sites: readonly Site[], query: string): Site[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return [...sites];
  return sites.filter(
    (s) =>
      s.code.toLowerCase().includes(wanted) ||
      s.name.toLowerCase().includes(wanted),
  );
}

/** `↑ ↓` through `count` rows, wrapping at either end. */
export function stepRow(index: number, count: number, step: 1 | -1): number {
  if (count === 0) return 0;
  return (index + step + count) % count;
}

/** The switcher's group heading: a company Admin sees the organisation's count. */
export function switcherHeading(
  session: Session,
  organisation: string,
): string {
  const n = session.sites.length;
  return session.companyRole === "Admin"
    ? sitesCopy.organisationSites(organisation, n)
    : sitesCopy.yourSites(n);
}

export type SiteTag = "current" | "created_today" | null;

/** A Sites list row's tag: `Current` wins over `Created today` (in the site's own time zone). */
export function siteTag(
  site: SiteDetails,
  currentSiteId: string,
  now: Date,
): SiteTag {
  if (site.id === currentSiteId) return "current";
  return siteDay(site.created_at, site.time_zone, now).kind === "today"
    ? "created_today"
    : null;
}

/** The side panel's line under the name. */
export function siteSubtitle(
  site: SiteDetails,
  currentSiteId: string,
  now: Date,
): string {
  if (site.id === currentSiteId) return sitesCopy.currentSite;
  const day = siteDay(site.created_at, site.time_zone, now);
  return sitesCopy.created(
    day.kind === "today" ? sitesCopy.today : day.text,
    site.created_by,
  );
}

/** The role the side panel shows: the last one the person holds, in the spec's order. */
export function shownRole(site: SiteDetails, session: Session): Role | null {
  return session.roleAt[site.code] ?? site.roles.at(-1) ?? null;
}

// The site form (New and Edit), one reducer.

export type SiteFormMode =
  | { kind: "new" }
  | { kind: "edit"; site: SiteDetails };

export type SiteFormNote = "no_connection" | "server_error";

export type SiteFormStatus =
  | {
      kind: "editing";
      problem: SiteFieldProblem | null;
      note: SiteFormNote | null;
    }
  | { kind: "saving" }
  /** Done: close the dialog, re-read the session and the list. */
  | { kind: "saved"; site: SiteDetails | null }
  /** The server refused (Foundation rule 10): show the plain message and reload. */
  | { kind: "refused"; reason: "not_allowed" | "not_found" }
  | { kind: "signed_out"; reason: "signed_out" | "session_ended" };

export interface SiteFormState {
  mode: SiteFormMode;
  values: SiteInput;
  status: SiteFormStatus;
}

export type SiteFormEvent =
  | { type: "edited"; field: SiteField; value: string }
  | { type: "submitted"; online: boolean }
  | { type: "answered"; result: SitesResult<SiteDetails> };

export function openSiteForm(
  mode: SiteFormMode,
  defaults: { timeZone: string; currency: string },
): SiteFormState {
  const values: SiteInput =
    mode.kind === "edit"
      ? {
          name: mode.site.name,
          code: mode.site.code,
          time_zone: mode.site.time_zone,
          currency: mode.site.currency,
        }
      : {
          name: "",
          code: "",
          time_zone: defaults.timeZone,
          currency: defaults.currency,
        };
  return { mode, values, status: editing(null, null) };
}

const editing = (
  problem: SiteFieldProblem | null,
  note: SiteFormNote | null,
): SiteFormStatus => ({ kind: "editing", problem, note });

/** What a save sends: every field for a new site, only the changed ones for an edit. */
export function siteRequest(state: SiteFormState): Partial<SiteInput> {
  const values = normaliseSite(state.values);
  if (state.mode.kind === "new") return values;
  const { site } = state.mode;
  const changed: Partial<SiteInput> = {};
  for (const field of Object.keys(values) as SiteField[]) {
    if (values[field] !== site[field]) changed[field] = values[field];
  }
  return changed;
}

function answer(
  state: SiteFormState,
  result: SitesResult<SiteDetails>,
): SiteFormState {
  if (result.ok)
    return { ...state, status: { kind: "saved", site: result.value } };
  const failure: SitesFailure = result.error;
  switch (failure.error) {
    case "invalid":
      return {
        ...state,
        status: editing(
          { field: failure.field, problem: failure.problem },
          null,
        ),
      };
    case "code_taken":
      return {
        ...state,
        status: editing(
          {
            field: "code",
            taken: {
              code: normaliseSite(state.values).code,
              by: failure.taken_by,
            },
          },
          null,
        ),
      };
    case "not_allowed":
    case "not_found":
      return { ...state, status: { kind: "refused", reason: failure.error } };
    case "signed_out":
    case "session_ended":
      return {
        ...state,
        status: { kind: "signed_out", reason: failure.error },
      };
    case "no_connection":
      return { ...state, status: editing(null, "no_connection") };
    default:
      return { ...state, status: editing(null, "server_error") };
  }
}

export function siteFormReducer(
  state: SiteFormState,
  event: SiteFormEvent,
): SiteFormState {
  const { status } = state;
  switch (event.type) {
    case "edited":
      if (status.kind !== "editing") return state;
      return {
        ...state,
        values: { ...state.values, [event.field]: event.value },
        status: editing(null, null),
      };
    case "submitted": {
      if (status.kind !== "editing") return state;
      const request = siteRequest(state);
      const problem = siteProblem(request);
      if (problem) return { ...state, status: editing(problem, status.note) };
      if (!event.online)
        return { ...state, status: editing(null, "no_connection") };
      if (Object.keys(request).length === 0)
        return { ...state, status: { kind: "saved", site: null } };
      return { ...state, status: { kind: "saving" } };
    }
    case "answered":
      return status.kind === "saving" ? answer(state, event.result) : state;
  }
}
