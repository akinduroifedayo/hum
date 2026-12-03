import {
  normaliseSite,
  type SetupField,
  type SetupProblem,
  SITE_FIELDS,
  type SiteDetails,
  type SiteError,
  type SiteField,
  type SiteInput,
  siteProblem,
} from "@hum/session";
import { problemText } from "../auth/first-run.ts";
import type { SiteAnswer } from "./api.ts";
import { siteForm } from "./copy.ts";

/**
 * Where a save stands. `saving` is the cue to send `saveRequest(state)`;
 * `done`, `refused` and `ended` close the form (`refused` after the plain
 * message of Foundation rule 10, `ended` signs the phone out).
 */
export type SaveStatus =
  | { kind: "editing" }
  | { kind: "saving" }
  | { kind: "done"; site: SiteDetails | null }
  | { kind: "refused" }
  /** The save got no answer: the no-connection banner shows. */
  | { kind: "unreachable" }
  | { kind: "failed" }
  | { kind: "ended"; error: "signed_out" | "session_ended" };

export interface SiteFormState {
  /** null for a new site. */
  id: string | null;
  /** What the form opened with, so an edit sends only what changed. */
  initial: SiteInput;
  values: SiteInput;
  problem: { field: SiteField; text: string } | null;
  status: SaveStatus;
}

export type SiteFormEvent =
  | { type: "typed"; field: SiteField; value: string }
  | { type: "save" }
  | { type: "answered"; answer: SiteAnswer<SiteDetails> };

export function newSiteForm(defaults: {
  timeZone: string;
  currency: string;
}): SiteFormState {
  const initial = {
    name: "",
    code: "",
    time_zone: defaults.timeZone,
    currency: defaults.currency,
  };
  return {
    id: null,
    initial,
    values: initial,
    problem: null,
    status: { kind: "editing" },
  };
}

export function editSiteForm(site: SiteInput & { id: string }): SiteFormState {
  const initial = {
    name: site.name,
    code: site.code,
    time_zone: site.time_zone,
    currency: site.currency,
  };
  return {
    id: site.id,
    initial,
    values: initial,
    problem: null,
    status: { kind: "editing" },
  };
}

export type SaveRequest =
  | { kind: "create"; site: SiteInput }
  | { kind: "update"; id: string; changes: Partial<SiteInput> };

/** What a save sends: every field for a new site, only the changed ones for an edit. */
export function saveRequest(state: SiteFormState): SaveRequest {
  const values = normaliseSite(state.values);
  if (state.id === null) return { kind: "create", site: values };
  const initial = normaliseSite(state.initial);
  const changes: Partial<SiteInput> = {};
  for (const field of SITE_FIELDS)
    if (values[field] !== initial[field]) changes[field] = values[field];
  return { kind: "update", id: state.id, changes };
}

const SETUP_FIELD: Record<SiteField, SetupField> = {
  name: "site.name",
  code: "site.code",
  time_zone: "site.time_zone",
  currency: "site.currency",
};

/** A field's message, in first run's words for the same site fields. */
const message = (field: SiteField, problem: SetupProblem) => ({
  field,
  text: problemText(SETUP_FIELD[field], problem),
});

function fieldProblem(
  state: SiteFormState,
  error: SiteError,
): SiteFormState["problem"] {
  if (error.error === "invalid") return message(error.field, error.problem);
  if (error.error === "code_taken")
    return {
      field: "code",
      text: siteForm.codeTaken(
        normaliseSite(state.values).code,
        error.taken_by,
      ),
    };
  return null;
}

function answered(
  state: SiteFormState,
  answer: SiteAnswer<SiteDetails>,
): SiteFormState {
  if (answer.kind === "ok")
    return { ...state, status: { kind: "done", site: answer.value } };
  if (answer.kind === "unreachable")
    return { ...state, status: { kind: "unreachable" } };
  const { error } = answer;
  switch (error.error) {
    case "invalid":
    case "code_taken":
      return {
        ...state,
        problem: fieldProblem(state, error),
        status: { kind: "editing" },
      };
    case "not_allowed":
    case "not_found":
      return { ...state, status: { kind: "refused" } };
    case "signed_out":
    case "session_ended":
      return { ...state, status: { kind: "ended", error: error.error } };
    case "bad_request":
      return { ...state, status: { kind: "failed" } };
  }
}

/** Pure: the site form's one reducer. Typing clears that field's message. */
export function reduceSiteForm(
  state: SiteFormState,
  event: SiteFormEvent,
): SiteFormState {
  switch (event.type) {
    case "typed":
      if (state.status.kind === "saving") return state;
      return {
        ...state,
        values: { ...state.values, [event.field]: event.value },
        problem: state.problem?.field === event.field ? null : state.problem,
      };
    case "save": {
      if (state.status.kind === "saving") return state;
      const found = siteProblem(state.values);
      if (found)
        return {
          ...state,
          problem: message(found.field, found.problem),
          status: { kind: "editing" },
        };
      const request = saveRequest(state);
      if (
        request.kind === "update" &&
        Object.keys(request.changes).length === 0
      )
        return {
          ...state,
          problem: null,
          status: { kind: "done", site: null },
        };
      return { ...state, problem: null, status: { kind: "saving" } };
    }
    case "answered":
      return state.status.kind === "saving"
        ? answered(state, event.answer)
        : state;
  }
}
