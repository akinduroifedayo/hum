import {
  type Action,
  type AddPersonRequest,
  addPersonProblem,
  COMPANY_ROLES,
  can,
  type Emailing,
  endAccessAgentsLine,
  type IssuedLink,
  level,
  mayEditRoles,
  mayMakeRoleEdit,
  type NotInvitedPerson,
  type PeopleView,
  type PersonAccess,
  type PersonDetail,
  type PersonField,
  type PersonProblem,
  type PersonRow,
  type PersonSite,
  type PersonWithLink,
  permissions,
  type Role,
  type RoleChangeAnswer,
  type RoleEdit,
  roleName,
  roles,
  rolesOfferedAt,
  stopGrantOffered,
  type TakenPerson,
  toggleSiteRole,
} from "@hum/session";
import { firstName } from "./device.ts";
import {
  isRestoreFilter,
  personOff,
  type RestoreFilter,
  type RestoreMarks,
} from "./off-since-restore-model.ts";
import type {
  PeopleFailure,
  PeoplePageView,
  PeopleResult,
} from "./people-api.ts";
import { peopleCopy } from "./people-copy.ts";

/** Foundation rule 10: an Admin role at the site opens People & roles. */
export function mayManagePeople(roles: readonly Role[]): boolean {
  return roles.some((r) => can(r, "managePeople"));
}

/** A list row's status: `not_invited` came with an import and has no access. */
export type ListAccess = PersonAccess | NotInvitedPerson["access"];

export interface PeopleFilter {
  query: string;
  /** `guest`: contractor guests (#152), who hold no role. */
  role: Role | "guest" | "all";
  /** A `RestoreFilter` keeps what a restore left off (#1487). */
  access: ListAccess | RestoreFilter | "all";
}

export const NO_FILTER: PeopleFilter = {
  query: "",
  role: "all",
  access: "all",
};

/** A role or access filter is set, so `Clear filters` has something to clear. */
export function filtersSet(filter: PeopleFilter): boolean {
  return filter.role !== NO_FILTER.role || filter.access !== NO_FILTER.access;
}

export function filterPeople(
  people: readonly PersonRow[],
  filter: PeopleFilter,
  marks: RestoreMarks | null = null,
): PersonRow[] {
  const { access } = filter;
  const wanted = filter.query.trim().toLowerCase();
  return people.filter(
    (p) =>
      (wanted === "" ||
        p.name.toLowerCase().includes(wanted) ||
        p.email.toLowerCase().includes(wanted)) &&
      (filter.role === "all" ||
        (filter.role === "guest"
          ? p.login === "guest"
          : p.roles.includes(filter.role) || p.company_role === filter.role)) &&
      (access === "all" ||
        (isRestoreFilter(access)
          ? personOff(marks, p) ===
            (access === "no_password" ? "password" : "link")
          : p.access === access &&
            // They were never invited again: only their password is gone.
            personOff(marks, p) !== "password")),
  );
}

/** Not invited people hold no role, so any role filter leaves them out. */
export function filterNotInvited(
  people: readonly NotInvitedPerson[],
  filter: PeopleFilter,
): NotInvitedPerson[] {
  const wanted = filter.query.trim().toLowerCase();
  return people.filter(
    (p) =>
      (wanted === "" ||
        p.name.toLowerCase().includes(wanted) ||
        (p.email ?? "").toLowerCase().includes(wanted)) &&
      filter.role === "all" &&
      (filter.access === "all" || filter.access === p.access),
  );
}

/** One list by name, in the order the server lists people. */
export function peopleByName(
  people: readonly PersonRow[],
  notInvited: readonly NotInvitedPerson[],
): (PersonRow | NotInvitedPerson)[] {
  if (notInvited.length === 0) return [...people];
  return [...people, ...notInvited].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
  );
}

/**
 * The roles the list's Role filter offers: Requester only once someone here
 * holds it, since only sites that require sign-in have Requesters (#287).
 */
export function filterRoles(view: Pick<PeopleView, "people">): readonly Role[] {
  return view.people.some((p) => p.roles.includes("Requester"))
    ? roles
    : COMPANY_ROLES;
}

/** Nobody but the signed-in person yet (51-06). */
export function onlyYou(
  view: Pick<PeoplePageView, "people" | "not_invited">,
): boolean {
  return view.not_invited.length === 0 && view.people.every((p) => p.you);
}

/**
 * The row's second line: site roles, a company role at every site (once),
 * then its state. A guest's role text stays empty; the Guest badge says it
 * (#152).
 */
export function rowMeta(row: PersonRow): string {
  const parts: string[] = row.roles.filter((r) => r !== row.company_role);
  if (row.company_role) parts.push(row.company_role, peopleCopy.everySite);
  if (row.access === "ended") parts.push(peopleCopy.accessStates.ended);
  else if (row.access === "invited" && row.link?.expired)
    parts.push(peopleCopy.linkExpired);
  return parts.join(" · ");
}

const LATER: readonly Action[] = [
  "inviteContractorGuest",
  "editDocuments",
  "markDocumentNeedsUpdate",
  "approveSafetyProcedure",
  "planWorkOrders",
  "triageRequests",
  "buildChecklists",
  "confirmCloseOutForTechnician",
  // Labour cost has no screen yet (#416 slice 1 is server only).
  "seeLabourCost",
  "setLabourRates",
  "correctTimeCategory",
  // Comments have no screen yet (#415 phase 1 is server only).
  "commentOnRecords",
  "messageRequester",
  // Other cost has no screen yet (#416 slice 3 is server and sync only).
  "addOtherCost",
  "correctOtherCost",
];

/**
 * What a person's roles at a site allow, in the role table's words: roles
 * combine, and a company-level-only row counts only the company role.
 */
export function abilities(
  siteRoles: readonly Role[],
  companyRole: Role | null,
  /** Given the permission to record a stop without a work order here (#1734). */
  recordsStops = false,
): { may: string[]; mayNot: string[] } {
  const may: string[] = [];
  const mayNot: string[] = [];
  for (const action of Object.keys(permissions) as Action[]) {
    if (LATER.includes(action)) continue;
    const held =
      level(action) === "company"
        ? companyRole
          ? [companyRole]
          : []
        : [...siteRoles, ...(companyRole ? [companyRole] : [])];
    const label = permissions[action].specLabel.replaceAll("'", "’");
    const given =
      action === "recordStopWithoutWorkOrder" &&
      recordsStops &&
      stopGrantOffered(siteRoles, companyRole);
    (given || held.some((r) => can(r, action)) ? may : mayNot).push(label);
  }
  return { may, mayNot };
}

/** The confirm's `Roles that end` lines, as `Planner, Storekeeper · Dallas Plant 02`. */
export function rolesThatEnd(person: PersonDetail): string[] {
  const lines = person.sites
    .filter((s) => s.roles.length > 0)
    .map((s) => `${s.roles.map(roleName).join(", ")} · ${s.name}`);
  if (person.company_role)
    lines.push(`${roleName(person.company_role)} · ${peopleCopy.everySite}`);
  return lines;
}

/** The End access confirm's text, with the agents that stop working too (#1008). */
export function endAccessIntro(person: PersonDetail): string {
  const agents = endAccessAgentsLine(person.name, person.agents ?? []);
  const body = peopleCopy.endBody(firstName(person.name));
  return agents ? `${body} ${agents}` : body;
}

/** `Technician at Dallas Plant 02`, for the Person added header. */
export function rolesSummary(person: {
  sites: readonly PersonSite[];
  company_role: Role | null;
}): string {
  const parts = person.sites
    .filter((s) => s.roles.length > 0)
    .map((s) =>
      peopleCopy.roleAtSite(s.roles.map(roleName).join(", "), s.name),
    );
  if (person.company_role)
    parts.push(peopleCopy.roleEverySite(roleName(person.company_role)));
  return parts.join(" · ");
}

/** `Nov 26`, with the year when it isn't this year. */
export function shortDay(
  iso: string,
  now: Date,
  locale = "en-US",
  timeZone?: string,
): string {
  const date = new Date(iso);
  return date.toLocaleDateString(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** `09:42` on a 24-hour clock. */
export function clockTime(date: Date, locale = "en-US"): string {
  return date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export type PeopleList =
  | { kind: "loading" }
  | { kind: "loaded"; view: PeoplePageView; at: Date }
  | { kind: "failed"; failure: PeopleFailure };

/**
 * What the page does with a failed people call. `refused`: their roles
 * changed (Foundation rule 10), so it says so and reloads. `signed_out`: the
 * session ended, so the app goes back to sign-in. `stale`: the person changed
 * under them, so the page reloads them.
 */
export type FailureEffect =
  | "refused"
  | "signed_out"
  | "stale"
  | "last_admin"
  | "no_connection"
  | "server_error";

export function failureEffect(failure: PeopleFailure): FailureEffect {
  switch (failure.error) {
    case "not_allowed":
      return "refused";
    case "signed_out":
    case "session_ended":
      return "signed_out";
    case "not_found":
    case "not_ended":
    case "access_ended":
    case "roles_changed":
    case "guest_end_date_passed":
      return "stale";
    case "last_admin":
      return "last_admin";
    case "no_connection":
      return "no_connection";
    default:
      return "server_error";
  }
}

/* The person page. */

export type PersonAction = "link" | "end" | "restore" | "unlock" | "roles";

export type PersonPage =
  | { kind: "loading"; id: string }
  | { kind: "failed"; id: string; failure: PeopleFailure }
  | {
      kind: "ready";
      person: PersonDetail;
      /** A link issued on this page, shown once to copy. */
      link: IssuedLink | null;
      /** Who Hum is emailing that link to, when the site has mail (#413). */
      emailing: Emailing | null;
      busy: PersonAction | null;
      confirming: boolean;
      editing: RoleEdit | null;
    };

export type PersonPageEvent =
  | { type: "loaded"; result: PeopleResult<PersonDetail> }
  | { type: "confirm_opened" }
  | { type: "confirm_closed" }
  | { type: "edit_opened"; edit: RoleEdit }
  | { type: "edit_changed"; edit: RoleEdit }
  | { type: "edit_closed" }
  | { type: "started"; action: PersonAction }
  | {
      type: "answered";
      result: PeopleResult<PersonDetail | PersonWithLink | RoleChangeAnswer>;
    };

export function openPersonPage(
  id: string,
  issued: PersonWithLink | null = null,
): PersonPage {
  return issued && issued.person.id === id
    ? {
        kind: "ready",
        person: issued.person,
        link: issued.link,
        emailing: issued.emailing,
        busy: null,
        confirming: false,
        editing: null,
      }
    : { kind: "loading", id };
}

export function mayStart(person: PersonDetail, action: PersonAction): boolean {
  if (action === "roles") return mayEditRoles(person);
  if (!person.may_act) return false;
  switch (action) {
    case "link":
      return person.access !== "ended";
    case "end":
      return person.may_end && person.access !== "ended";
    case "restore":
      return person.access === "ended";
    case "unlock":
      return person.locked_until !== null;
  }
}

export function personPageReducer(
  page: PersonPage,
  event: PersonPageEvent,
): PersonPage {
  switch (event.type) {
    case "loaded": {
      if (page.kind === "ready" && page.busy) return page;
      const id = page.kind === "ready" ? page.person.id : page.id;
      if (!event.result.ok)
        return page.kind === "ready"
          ? page
          : { kind: "failed", id, failure: event.result.error };
      const person = event.result.value;
      const editing = page.kind === "ready" ? page.editing : null;
      const keeps = page.kind === "ready" && person.may_act;
      return {
        kind: "ready",
        person,
        link: keeps ? page.link : null,
        emailing: keeps ? page.emailing : null,
        busy: null,
        confirming: false,
        editing: editing && mayMakeRoleEdit(person, editing) ? editing : null,
      };
    }
    case "edit_opened":
    case "edit_changed":
      return page.kind === "ready" &&
        !page.busy &&
        (event.type === "edit_opened" || page.editing !== null) &&
        mayMakeRoleEdit(page.person, event.edit)
        ? { ...page, editing: event.edit }
        : page;
    case "edit_closed":
      return page.kind === "ready" && page.busy !== "roles"
        ? { ...page, editing: null }
        : page;
    case "confirm_opened":
      return page.kind === "ready" && !page.busy && mayStart(page.person, "end")
        ? { ...page, confirming: true }
        : page;
    case "confirm_closed":
      return page.kind === "ready" && page.busy !== "end"
        ? { ...page, confirming: false }
        : page;
    case "started":
      return page.kind === "ready" &&
        !page.busy &&
        mayStart(page.person, event.action)
        ? { ...page, busy: event.action }
        : page;
    case "answered": {
      if (page.kind !== "ready" || !page.busy) return page;
      const done = { ...page, busy: null, confirming: false };
      if (!event.result.ok)
        return event.result.error.error === "no_connection"
          ? done
          : { ...done, editing: null };
      const value = event.result.value;
      if ("link" in value && "person" in value)
        return {
          ...done,
          person: value.person,
          link: value.link,
          emailing: value.emailing,
        };
      // A role change; with no person they left the Admin's sight, and the
      // page closes.
      if ("person" in value)
        return {
          ...done,
          person: value.person ?? page.person,
          editing: null,
        };
      const unlock = page.busy === "unlock";
      return {
        ...done,
        person: value,
        link: unlock ? page.link : null,
        emailing: unlock ? page.emailing : null,
      };
    }
  }
}

/**
 * The words and buttons of the step that hands over a new link. With mail
 * on (#413), Hum is emailing it: no "Send it yourself", Done comes first and
 * copying is second. With mail off, the copy-only step as before.
 */
export interface LinkStep {
  title: string | null;
  body: string | null;
  emailing: string | null;
  copy: string;
  help: string;
  primary: "done" | "copy";
}

export function linkStep(
  link: IssuedLink,
  emailing: Emailing | null,
  first: string,
): LinkStep {
  const invite = link.kind === "invite";
  if (emailing)
    return {
      title: null,
      body: null,
      emailing: invite
        ? peopleCopy.emailingInvite(emailing.to)
        : peopleCopy.emailingReset(emailing.to),
      copy: invite
        ? peopleCopy.copyInviteLink
        : peopleCopy.copyPasswordResetLink,
      help: invite ? peopleCopy.inviteHelpMailOn : peopleCopy.resetHelp,
      primary: "done",
    };
  return invite
    ? {
        title: peopleCopy.sendInvite(first),
        body: peopleCopy.sendInviteBody(first),
        emailing: null,
        copy: peopleCopy.copyInviteLink,
        help: peopleCopy.inviteHelp,
        primary: "copy",
      }
    : {
        title: peopleCopy.sendReset(first),
        body: peopleCopy.sendResetBody(first),
        emailing: null,
        copy: peopleCopy.copyResetLink,
        help: peopleCopy.resetHelp,
        primary: "copy",
      };
}

/**
 * Whether the person page keeps showing a new link: one that didn't copy
 * stays to copy by hand, and one Hum is emailing stays until Done.
 */
export function showsLinkStep(
  copied: boolean,
  emailing: Emailing | null,
): boolean {
  return !copied || emailing !== null;
}

/* The add form. */

export interface SiteRoles {
  site_id: string;
  roles: Role[];
}

export interface AddValues {
  name: string;
  email: string;
  sites: SiteRoles[];
  /** Undefined while the company-level role isn't offered on the form. */
  companyRole: Role | null | undefined;
}

export type AddNote = "no_connection" | "server_error";

/** `person` when the server may say who holds the email; null when it may not. */
export type Taken = { person: TakenPerson | null };

export type AddStatus =
  | {
      kind: "editing";
      problem: { field: PersonField; problem: PersonProblem } | null;
      taken: Taken | null;
      note: AddNote | null;
    }
  | { kind: "adding" }
  | { kind: "restoring"; person: TakenPerson }
  | { kind: "added"; answer: PersonWithLink }
  | { kind: "restored"; answer: PersonWithLink }
  | { kind: "failed"; effect: "refused" | "signed_out" };

export interface AddForm {
  values: AddValues;
  status: AddStatus;
  /** The view's `sign_in_sites`: where Requester is offered (#287). */
  signInSites: readonly string[];
}

export type AddEvent =
  | { type: "edited"; field: "name" | "email"; value: string }
  | { type: "site_picked"; index: number; siteId: string }
  | { type: "role_toggled"; index: number; role: Role }
  | { type: "site_added"; siteId: string }
  | { type: "site_removed"; index: number }
  | { type: "company_opened" }
  | { type: "company_picked"; role: Role }
  | { type: "company_removed" }
  | { type: "submitted"; online: boolean }
  | { type: "answered"; result: PeopleResult<PersonWithLink> }
  | { type: "restore_started"; online: boolean }
  | { type: "restore_answered"; result: PeopleResult<PersonWithLink> };

const editing = (
  problem: { field: PersonField; problem: PersonProblem } | null = null,
  taken: Taken | null = null,
  note: AddNote | null = null,
): AddStatus => ({ kind: "editing", problem, taken, note });

export function openAddForm(
  siteId: string,
  signInSites: readonly string[] = [],
): AddForm {
  return {
    values: {
      name: "",
      email: "",
      sites: [{ site_id: siteId, roles: [] }],
      companyRole: undefined,
    },
    status: editing(),
    signInSites,
  };
}

/** Roles picked at one site, less any the site doesn't offer (#287). */
export function offeredHere(
  signInSites: readonly string[],
  siteId: string,
  picked: readonly Role[],
  companyRole: Role | null = null,
): Role[] {
  const offered = rolesOfferedAt(signInSites, siteId, [], companyRole);
  return picked.filter((r) => offered.includes(r));
}

/**
 * The add form's sites where picking a company-level role takes Requester
 * away (#287): it already makes them a member everywhere.
 */
export function requesterClearedBy(values: AddValues): number[] {
  return values.sites.flatMap((s, i) =>
    // i18n-ignore: a role key, not words
    s.roles.includes("Requester") ? [i] : [],
  );
}

/** A role edit moved to another site, keeping only roles offered there. */
export function editAtSite(
  edit: Extract<RoleEdit, { scope: "site" }>,
  siteId: string,
  signInSites: readonly string[],
): RoleEdit {
  return {
    ...edit,
    site_id: siteId,
    roles: offeredHere(signInSites, siteId, edit.roles),
  };
}

export function addRequest(values: AddValues): AddPersonRequest {
  return {
    name: values.name.trim(),
    email: values.email.trim(),
    sites: values.sites
      .filter((s) => s.roles.length > 0)
      .map((s) => ({ site_id: s.site_id, roles: s.roles })),
    company_role: values.companyRole ?? null,
  };
}

/** Sites the form can still offer for another row. */
export function sitesLeft<T extends { id: string }>(
  sites: readonly T[],
  values: AddValues,
): T[] {
  return sites.filter((s) => !values.sites.some((r) => r.site_id === s.id));
}

function failed(
  form: AddForm,
  failure: PeopleFailure,
  taken: Taken | null,
): AddForm {
  const effect = failureEffect(failure);
  if (effect === "refused" || effect === "signed_out")
    return { ...form, status: { kind: "failed", effect } };
  if (failure.error === "invalid")
    return {
      ...form,
      status: editing({ field: failure.field, problem: failure.problem }),
    };
  if (failure.error === "email_taken")
    return {
      ...form,
      status: editing(null, { person: failure.person ?? null }),
    };
  return {
    ...form,
    status: editing(
      null,
      taken,
      effect === "no_connection" ? "no_connection" : "server_error",
    ),
  };
}

function editValues(
  form: AddForm,
  values: AddValues,
  keepTaken: boolean,
): AddForm {
  if (form.status.kind !== "editing") return form;
  return {
    ...form,
    values,
    status: editing(null, keepTaken ? form.status.taken : null),
  };
}

export function addFormReducer(form: AddForm, event: AddEvent): AddForm {
  const { values, status } = form;
  switch (event.type) {
    case "edited":
      return editValues(
        form,
        { ...values, [event.field]: event.value },
        event.field !== "email",
      );
    case "site_picked":
      return editValues(
        form,
        {
          ...values,
          sites: values.sites.map((s, i) =>
            i === event.index
              ? {
                  site_id: event.siteId,
                  roles: offeredHere(
                    form.signInSites,
                    event.siteId,
                    s.roles,
                    values.companyRole ?? null,
                  ),
                }
              : s,
          ),
        },
        true,
      );
    case "role_toggled":
      return editValues(
        form,
        {
          ...values,
          sites: values.sites.map((s, i) =>
            i !== event.index
              ? s
              : {
                  ...s,
                  roles: toggleSiteRole(s.roles, event.role),
                },
          ),
        },
        true,
      );
    case "site_added":
      return values.sites.some((s) => s.site_id === event.siteId)
        ? form
        : editValues(
            form,
            {
              ...values,
              sites: [...values.sites, { site_id: event.siteId, roles: [] }],
            },
            true,
          );
    case "site_removed":
      return event.index === 0
        ? form
        : editValues(
            form,
            {
              ...values,
              sites: values.sites.filter((_, i) => i !== event.index),
            },
            true,
          );
    case "company_opened":
      return values.companyRole === undefined
        ? editValues(form, { ...values, companyRole: null }, true)
        : form;
    case "company_picked":
      return editValues(
        form,
        {
          ...values,
          companyRole: event.role,
          sites: values.sites.map((s) => ({
            ...s,
            roles: offeredHere(
              form.signInSites,
              s.site_id,
              s.roles,
              event.role,
            ),
          })),
        },
        true,
      );
    case "company_removed":
      return editValues(form, { ...values, companyRole: undefined }, true);
    case "submitted": {
      if (status.kind !== "editing") return form;
      const problem = addPersonProblem(addRequest(values), form.signInSites);
      if (problem) return { ...form, status: editing(problem, status.taken) };
      if (status.taken) return form;
      if (!event.online)
        return { ...form, status: editing(null, null, "no_connection") };
      return { ...form, status: { kind: "adding" } };
    }
    case "answered":
      if (status.kind !== "adding") return form;
      return event.result.ok
        ? { ...form, status: { kind: "added", answer: event.result.value } }
        : failed(form, event.result.error, null);
    case "restore_started": {
      const person =
        status.kind === "editing" ? status.taken?.person : undefined;
      if (person?.access !== "ended") return form;
      if (!event.online)
        return {
          ...form,
          status: editing(null, { person }, "no_connection"),
        };
      return { ...form, status: { kind: "restoring", person } };
    }
    case "restore_answered":
      if (status.kind !== "restoring") return form;
      return event.result.ok
        ? { ...form, status: { kind: "restored", answer: event.result.value } }
        : failed(form, event.result.error, { person: status.person });
  }
}

/** True when this event sends the form: the caller makes the call. */
export function started(
  before: AddForm,
  after: AddForm,
): "add" | "restore" | null {
  if (before.status.kind === after.status.kind) return null;
  if (after.status.kind === "adding") return "add";
  if (after.status.kind === "restoring") return "restore";
  return null;
}
