import {
  type AddPersonRequest,
  addPersonProblem,
  type PersonField,
  type PersonProblem,
  type PersonWithLink,
  type Role,
  rolesOfferedAt,
  type TakenPerson,
  toggleSiteRole,
} from "@hum/session";
import { firstRun } from "../auth/copy.ts";
import type { PeopleAnswer } from "./api.ts";
import { addPerson } from "./copy.ts";
import { firstName } from "./model.ts";

/** The roles given at one site. */
export interface Grant {
  siteId: string;
  roles: Role[];
}

export type AddStatus =
  | { kind: "editing" }
  | { kind: "saving" }
  /** The email belongs to someone the signed-in person may act on (Foundation rule 10). */
  | { kind: "taken"; person: TakenPerson }
  | { kind: "restoring"; person: TakenPerson }
  | { kind: "done"; result: PersonWithLink; via: "added" | "restored" }
  /** The person's roles no longer let them add or restore people. */
  | { kind: "refused" }
  | { kind: "failed" }
  | { kind: "ended"; error: "signed_out" | "session_ended" };

export interface AddFormState {
  organisation: string;
  name: string;
  email: string;
  /** The first is the form's `Site` field; `Give a role at another site` adds more. */
  grants: Grant[];
  /** Offered only to a company-level Admin; open once they ask for it. */
  companyOpen: boolean;
  companyRole: Role | null;
  problem: { field: PersonField; text: string } | null;
  status: AddStatus;
  /** The view's `sign_in_sites`: where Requester is offered (#287). */
  signInSites: readonly string[];
}

export type AddFormEvent =
  | { type: "typed"; field: "name" | "email"; value: string }
  | { type: "site"; index: number; siteId: string }
  | { type: "role"; index: number; role: Role }
  | { type: "add-site"; siteId: string }
  | { type: "remove-site"; index: number }
  | { type: "company"; open: boolean }
  | { type: "company-role"; role: Role }
  | { type: "save" }
  | { type: "restore" }
  | { type: "answered"; answer: PeopleAnswer<PersonWithLink> };

export function newAddForm(
  organisation: string,
  siteId: string,
  signInSites: readonly string[] = [],
): AddFormState {
  return {
    organisation,
    name: "",
    email: "",
    grants: [{ siteId, roles: [] }],
    companyOpen: false,
    companyRole: null,
    problem: null,
    status: { kind: "editing" },
    signInSites,
  };
}

/** Whether leaving would lose anything: `openedAt` is the site it began at. */
export const addFormChanged = (state: AddFormState, openedAt: string) =>
  state.name !== "" ||
  state.email !== "" ||
  pickedCompanyRole(state) !== null ||
  state.grants.length > 1 ||
  state.grants.some((g) => g.siteId !== openedAt || g.roles.length > 0);

/** The company-level role the form will save, if any. */
export function pickedCompanyRole(state: AddFormState): Role | null {
  return state.companyOpen ? state.companyRole : null;
}

/** What one site offers here: never `Requester` beside a company role (#287). */
export function offeredAtSite(
  state: AddFormState,
  siteId: string,
): readonly Role[] {
  return rolesOfferedAt(
    state.signInSites,
    siteId,
    [],
    pickedCompanyRole(state),
  );
}

/** The site rows that hold `Requester` now: a company-role pick clears them. */
export function requesterGrants(state: AddFormState): number[] {
  return state.grants.flatMap((g, i) =>
    // i18n-ignore: a role key, not words
    g.roles.includes("Requester") ? [i] : [],
  );
}

export function addRequest(state: AddFormState): AddPersonRequest {
  return {
    name: state.name.trim(),
    email: state.email.trim(),
    sites: state.grants
      .filter((g) => g.roles.length > 0)
      .map((g) => ({ site_id: g.siteId, roles: g.roles })),
    company_role: state.companyOpen ? state.companyRole : null,
  };
}

function problemText(
  field: PersonField,
  problem: PersonProblem,
  name: string,
): string {
  const p = addPerson.problems;
  switch (problem) {
    case "blank":
      return field === "name" ? p.nameBlank : p.emailBlank;
    case "too_long":
      return firstRun.problems.tooLong;
    case "bad_email":
      return firstRun.problems.badEmail;
    case "no_role":
    case "bad_role":
      return p.noRole;
    case "requester_no_sign_in":
      return p.requesterNoSignIn;
    case "requester_alone":
      return p.requesterAlone;
    case "requester_company_role":
      return p.requesterCompanyRole(firstName(name));
    case "company_role_requester":
      return p.companyRoleRequester(firstName(name), "");
    case "duplicate_site":
      return p.duplicateSite;
  }
}

const resting = (state: AddFormState): AddStatus =>
  state.status.kind === "restoring"
    ? { kind: "taken", person: state.status.person }
    : { kind: "editing" };

function answered(
  state: AddFormState,
  answer: PeopleAnswer<PersonWithLink>,
): AddFormState {
  const restoring = state.status.kind === "restoring";
  if (answer.kind === "ok")
    return {
      ...state,
      status: {
        kind: "done",
        result: answer.value,
        via: restoring ? "restored" : "added",
      },
    };
  // The screen shows no connection; the form keeps what was typed.
  if (answer.kind === "unreachable")
    return { ...state, status: resting(state) };
  const { error } = answer;
  switch (error.error) {
    case "invalid":
      return {
        ...state,
        problem: {
          field: error.field,
          text: problemText(error.field, error.problem, state.name),
        },
        status: { kind: "editing" },
      };
    case "email_taken":
      return error.person
        ? { ...state, status: { kind: "taken", person: error.person } }
        : {
            ...state,
            problem: {
              field: "email",
              text: addPerson.problems.emailTaken(state.organisation),
            },
            status: { kind: "editing" },
          };
    case "not_allowed":
      return { ...state, status: { kind: "refused" } };
    case "signed_out":
    case "session_ended":
      return { ...state, status: { kind: "ended", error: error.error } };
    default:
      return { ...state, status: { kind: "failed" } };
  }
}

function editGrant(
  state: AddFormState,
  index: number,
  change: (grant: Grant) => Grant,
): AddFormState {
  return {
    ...state,
    grants: state.grants.map((g, i) => (i === index ? change(g) : g)),
    problem: null,
  };
}

const busy = (state: AddFormState) =>
  state.status.kind === "saving" || state.status.kind === "restoring";

export function reduceAddForm(
  state: AddFormState,
  event: AddFormEvent,
): AddFormState {
  if (event.type === "answered")
    return busy(state) ? answered(state, event.answer) : state;
  if (busy(state)) return state;
  switch (event.type) {
    case "typed":
      return {
        ...state,
        [event.field]: event.value,
        problem: state.problem?.field === event.field ? null : state.problem,
        // A new email is a new question: the person it belonged to goes.
        status:
          event.field === "email" && state.status.kind === "taken"
            ? { kind: "editing" }
            : state.status,
      };
    case "site": {
      // A site that doesn't require sign-in takes Requester away (#287).
      const offered = offeredAtSite(state, event.siteId);
      return editGrant(state, event.index, (g) => ({
        siteId: event.siteId,
        roles: g.roles.filter((r) => offered.includes(r)),
      }));
    }
    case "role":
      return editGrant(state, event.index, (g) => ({
        ...g,
        roles: toggleSiteRole(g.roles, event.role),
      }));
    case "add-site":
      return {
        ...state,
        grants: [...state.grants, { siteId: event.siteId, roles: [] }],
      };
    case "remove-site":
      return event.index === 0
        ? state
        : {
            ...state,
            grants: state.grants.filter((_, i) => i !== event.index),
            problem: null,
          };
    case "company":
      return {
        ...state,
        companyOpen: event.open,
        companyRole: event.open ? state.companyRole : null,
        problem: null,
      };
    case "company-role": {
      const companyRole = state.companyRole === event.role ? null : event.role;
      // A company-level role already makes them a member of every site, so
      // Requester goes everywhere (#287).
      const next = { ...state, companyRole, problem: null };
      return {
        ...next,
        grants: next.grants.map((g) => {
          const offered = offeredAtSite(next, g.siteId);
          return { ...g, roles: g.roles.filter((r) => offered.includes(r)) };
        }),
      };
    }
    case "save": {
      if (state.status.kind === "taken") return state;
      const found = addPersonProblem(addRequest(state), state.signInSites);
      if (found)
        return {
          ...state,
          problem: {
            field: found.field,
            text: problemText(found.field, found.problem, state.name),
          },
          status: { kind: "editing" },
        };
      return { ...state, problem: null, status: { kind: "saving" } };
    }
    case "restore":
      return state.status.kind === "taken" &&
        state.status.person.access === "ended"
        ? {
            ...state,
            status: { kind: "restoring", person: state.status.person },
          }
        : state;
  }
}
