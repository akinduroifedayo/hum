import { t } from "@hum/i18n/web";
import type { PersonField, PersonProblem, Role } from "@hum/session";
import { setupProblemMessage } from "./auth-copy.ts";

/** The actions in `Your roles at <Site> no longer let you <action>.` */
export const refusedAction = {
  open: t("web.people-copy.refusedAction.open"),
  roles: t("web.people-copy.refusedAction.roles"),
  invite: t("web.people-copy.refusedAction.invite"),
  addEmail: t("web.people-copy.refusedAction.addEmail"),
};

/** Every word Settings › People & roles shows (DESIGN.md "People & roles", #51). */
export const peopleCopy = {
  peopleAndRoles: t("web.people-copy.peopleCopy.peopleAndRoles"),
  findPermission: t("web.people-copy.peopleCopy.findPermission"),
  filter: t("web.people-copy.peopleCopy.filter"),
  role: t("web.people-copy.peopleCopy.role"),
  access: t("web.people-copy.peopleCopy.access"),
  all: t("web.people-copy.peopleCopy.all"),
  accessStates: {
    active: t("web.people-copy.peopleCopy.accessStates.active"),
    invited: t("web.people-copy.peopleCopy.accessStates.invited"),
    not_invited: t("web.people-copy.peopleCopy.accessStates.not_invited"),
    ended: t("web.people-copy.peopleCopy.accessStates.ended"),
  },
  you: t("web.people-copy.peopleCopy.you"),
  everySite: t("web.people-copy.peopleCopy.everySite"),
  linkExpired: t("web.people-copy.peopleCopy.linkExpired"),
  peopleAt: (site: string) =>
    t("web.people-copy.peopleCopy.peopleAt", { site }),
  noMatches: (query: string) =>
    t("web.people-copy.peopleCopy.noMatches", { query }),
  noFilterMatches: t("web.people-copy.peopleCopy.noFilterMatches"),
  clearFilters: t("web.people-copy.peopleCopy.clearFilters"),
  openPeopleTray: t("web.people-copy.peopleCopy.openPeopleTray"),
  closePeopleTray: t("web.people-copy.peopleCopy.closePeopleTray"),
  loading: t("web.people-copy.peopleCopy.loading"),
  addPerson: t("web.people-copy.peopleCopy.addPerson"),

  rolesBySite: t("web.people-copy.peopleCopy.rolesBySite"),
  moreThanOne: t("web.people-copy.peopleCopy.moreThanOne"),
  getsAfterPassword: (first: string) =>
    t("web.people-copy.peopleCopy.getsAfterPassword", { first }),
  companyRole: t("web.people-copy.peopleCopy.companyRole"),
  appliesEverywhere: t("web.people-copy.peopleCopy.appliesEverywhere"),
  none: t("web.people-copy.peopleCopy.none"),
  inherited: (role: string) =>
    t("web.people-copy.peopleCopy.inherited", { role }),
  changeRoles: t("web.people-copy.peopleCopy.changeRoles"),
  changeRolesAt: (site: string) =>
    t("web.people-copy.peopleCopy.changeRolesAt", { site }),
  changeCompanyRole: t("web.people-copy.peopleCopy.changeCompanyRole"),
  companyRoleAside: t("web.people-copy.peopleCopy.companyRoleAside"),
  noCompanyRole: t("web.people-copy.peopleCopy.noCompanyRole"),
  saveRoles: t("web.people-copy.peopleCopy.saveRoles"),
  removeSiteRoles: t("web.people-copy.peopleCopy.removeSiteRoles"),
  companyRoleStillApplies: t(
    "web.people-copy.peopleCopy.companyRoleStillApplies",
  ),
  staleRoles: t("web.people-copy.peopleCopy.staleRoles"),
  rolesChanged: (first: string) =>
    t("web.people-copy.peopleCopy.rolesChanged", { first }),
  rolesOffline: t("web.people-copy.peopleCopy.rolesOffline"),
  lastAdmin: t("web.people-copy.peopleCopy.lastAdmin"),
  canDoAt: (first: string, site: string) =>
    t("web.people-copy.peopleCopy.canDoAt", { first, site }),
  may: t("web.people-copy.peopleCopy.may"),
  mayNot: t("web.people-copy.peopleCopy.mayNot"),

  signInAndAccess: t("web.people-copy.peopleCopy.signInAndAccess"),
  forgottenPassword: t("web.people-copy.peopleCopy.forgottenPassword"),
  forgottenHelp: (first: string) =>
    t("web.people-copy.peopleCopy.forgottenHelp", { first }),
  copyResetLink: t("web.people-copy.peopleCopy.copyResetLink"),
  endAccess: t("web.people-copy.peopleCopy.endAccess"),
  endActiveHelp: (first: string) =>
    t("web.people-copy.peopleCopy.endActiveHelp", { first }),
  endInvitedHelp: (first: string) =>
    t("web.people-copy.peopleCopy.endInvitedHelp", { first }),
  accessOffline: t("web.people-copy.peopleCopy.accessOffline"),
  lockedOffline: t("web.people-copy.peopleCopy.lockedOffline"),
  lockedUntil: (time: string) =>
    t("web.people-copy.peopleCopy.lockedUntil", { time }),
  lockedBody: (time: string) =>
    t("web.people-copy.peopleCopy.lockedBody", { time }),
  lockedBadge: t("web.people-copy.peopleCopy.lockedBadge"),
  guestBadge: t("web.people-copy.peopleCopy.guestBadge"),
  guests: t("web.people-copy.peopleCopy.guests"),
  guestAt: (site: string) => t("web.people-copy.peopleCopy.guestAt", { site }),
  guestEndsOn: (day: string) =>
    t("web.people-copy.peopleCopy.guestEndsOn", { day }),
  guestEndedTitle: (day: string) =>
    t("web.people-copy.peopleCopy.guestEndedTitle", { day }),
  guestEndedReason: {
    end_date: t("web.people-copy.peopleCopy.guestEndedReason.end_date"),
    last_work_closed: t(
      "web.people-copy.peopleCopy.guestEndedReason.last_work_closed",
    ),
    ended_by_person: t(
      "web.people-copy.peopleCopy.guestEndedReason.ended_by_person",
    ),
  },
  guestNoRoles: t("web.people-copy.peopleCopy.guestNoRoles"),
  guestNewEndDate: t("web.people-copy.peopleCopy.guestNewEndDate"),
  nothingToSave: t("web.people-copy.peopleCopy.nothingToSave"),
  guestNewEndDateHelp: t("web.people-copy.peopleCopy.guestNewEndDateHelp"),
  unlockNow: t("web.people-copy.peopleCopy.unlockNow"),
  unlockSooner: (first: string) =>
    t("web.people-copy.peopleCopy.unlockSooner", { first }),
  onlyAdminForAll: (first: string) =>
    t("web.people-copy.peopleCopy.onlyAdminForAll", { first, first2: first }),
  canSignInAgain: (first: string) =>
    t("web.people-copy.peopleCopy.canSignInAgain", { first }),
  copied: t("web.people-copy.peopleCopy.copied"),
  copyFailed: t("web.people-copy.peopleCopy.copyFailed"),

  inviteExpiredTitle: (first: string, day: string) =>
    t("web.people-copy.peopleCopy.inviteExpiredTitle", { first, day }),
  inviteExpiredBody: (first: string) =>
    t("web.people-copy.peopleCopy.inviteExpiredBody", { first, first2: first }),
  inviteLiveTitle: (first: string, day: string) =>
    t("web.people-copy.peopleCopy.inviteLiveTitle", { first, day }),
  inviteLiveBody: (first: string) =>
    t("web.people-copy.peopleCopy.inviteLiveBody", { first, first2: first }),
  copyNewInviteLink: t("web.people-copy.peopleCopy.copyNewInviteLink"),
  newInviteHelp: t("web.people-copy.peopleCopy.newInviteHelp"),

  endTitle: (name: string) =>
    t("web.people-copy.peopleCopy.endTitle", { name }),
  endBody: (first: string) =>
    t("web.people-copy.peopleCopy.endBody", { first, first2: first }),
  rolesThatEnd: t("web.people-copy.peopleCopy.rolesThatEnd"),
  keepAccess: t("web.people-copy.peopleCopy.keepAccess"),

  accessEndedOn: (day: string) =>
    t("web.people-copy.peopleCopy.accessEndedOn", { day }),
  endedBy: (by: string, first: string) =>
    t("web.people-copy.peopleCopy.endedBy", { by, first }),
  endedStays: (first: string) =>
    t("web.people-copy.peopleCopy.endedStays", { first }),
  rolesHad: (first: string) =>
    t("web.people-copy.peopleCopy.rolesHad", { first }),
  restoredWithAccess: t("web.people-copy.peopleCopy.restoredWithAccess"),
  changeAfterRestoring: (first: string) =>
    t("web.people-copy.peopleCopy.changeAfterRestoring", { first }),
  restoreAccess: t("web.people-copy.peopleCopy.restoreAccess"),
  /** With mail on, Hum emails the reset link itself (#413). */
  restoreHelp: (first: string, mailOn: boolean) =>
    mailOn
      ? t("web.people-copy.peopleCopy.restoreHelpMailOn", { first })
      : t("web.people-copy.peopleCopy.restoreHelp", { first }),
  /** The Add person helper: who sends the invite link next (#413). */
  addHelper: (first: string, mailOn: boolean) =>
    mailOn
      ? first
        ? t("web.people-copy.peopleCopy.addHelperMailOn", { first })
        : t("web.people-copy.peopleCopy.addHelperMailOn.2")
      : first
        ? t("web.people-copy.peopleCopy.addHelper", { first })
        : t("web.people-copy.peopleCopy.addHelper.2"),

  /** With mail on, Hum emails the invite itself (#413, Ink round 2). */
  addIntro: (mailOn: boolean) =>
    mailOn
      ? t("web.people-copy.peopleCopy.addIntroMailOn")
      : t("web.people-copy.peopleCopy.addIntro"),
  fullName: t("web.people-copy.peopleCopy.fullName"),
  email: t("web.people-copy.peopleCopy.email"),
  site: t("web.people-copy.peopleCopy.site"),
  rolesAt: (site: string) => t("web.people-copy.peopleCopy.rolesAt", { site }),
  pickOneOrMore: t("web.people-copy.peopleCopy.pickOneOrMore"),
  /** The aside over a site's roles: Requester stands alone where it's offered (#287). */
  siteRolesAside: (offered: readonly Role[]) =>
    // i18n-ignore: a role key, not words
    offered.includes("Requester")
      ? t("web.people-copy.peopleCopy.requesterOrOthers")
      : t("web.people-copy.peopleCopy.pickOneOrMore"),
  othersCleared: (site: string) =>
    t("web.people-copy.peopleCopy.othersCleared", { site }),
  requesterCleared: t("web.people-copy.peopleCopy.requesterCleared"),
  giveAnotherSite: t("web.people-copy.peopleCopy.giveAnotherSite"),
  giveCompanyRole: t("web.people-copy.peopleCopy.giveCompanyRole"),
  pickOne: t("web.people-copy.peopleCopy.pickOne"),
  remove: t("web.people-copy.peopleCopy.remove"),
  cancel: t("web.people-copy.peopleCopy.cancel"),
  adding: t("web.people-copy.peopleCopy.adding"),

  takenTitle: (name: string) =>
    t("web.people-copy.peopleCopy.takenTitle", { name }),
  takenEnded: (role: string | null, day: string) =>
    role
      ? t("web.people-copy.peopleCopy.takenEnded", { role, day })
      : t("web.people-copy.peopleCopy.takenEnded.2", { day }),
  takenBody: (organisation: string, first: string) =>
    t("web.people-copy.peopleCopy.takenBody", {
      organisation,
      first,
      first2: first,
    }),
  restoreThem: (first: string) =>
    t("web.people-copy.peopleCopy.restoreThem", { first }),
  sameRoles: (first: string) =>
    t("web.people-copy.peopleCopy.sameRoles", { first }),
  restoring: t("web.people-copy.peopleCopy.restoring"),
  alreadyHere: (name: string) =>
    t("web.people-copy.peopleCopy.alreadyHere", { name }),
  openPage: (first: string) =>
    t("web.people-copy.peopleCopy.openPage", { first }),
  emailTaken: (organisation: string) =>
    t("web.people-copy.peopleCopy.emailTaken", { organisation }),

  isAdded: (name: string) => t("web.people-copy.peopleCopy.isAdded", { name }),
  roleAtSite: (roles: string, site: string) =>
    t("web.people-copy.peopleCopy.roleAtSite", { roles, site }),
  roleEverySite: (role: string) =>
    t("web.people-copy.peopleCopy.roleEverySite", { role }),
  sendInvite: (first: string) =>
    t("web.people-copy.peopleCopy.sendInvite", { first }),
  sendInviteBody: (first: string) =>
    t("web.people-copy.peopleCopy.sendInviteBody", { first }),
  copyInviteLink: t("web.people-copy.peopleCopy.copyInviteLink"),
  inviteHelp: t("web.people-copy.peopleCopy.inviteHelp"),
  sendReset: (first: string) =>
    t("web.people-copy.peopleCopy.sendReset", { first }),
  sendResetBody: (first: string) =>
    t("web.people-copy.peopleCopy.sendResetBody", { first }),
  resetHelp: t("web.people-copy.peopleCopy.resetHelp"),
  addAnother: t("web.people-copy.peopleCopy.addAnother"),
  /** The mail-on link step (#413): Hum emails the link itself. */
  emailingInvite: (email: string) =>
    t("web.people-copy.peopleCopy.emailingInvite", { email }),
  emailingReset: (email: string) =>
    t("web.people-copy.peopleCopy.emailingReset", { email }),
  inviteHelpMailOn: t("web.people-copy.peopleCopy.inviteHelpMailOn"),
  copyPasswordResetLink: t("web.people-copy.peopleCopy.copyPasswordResetLink"),
  done: t("web.people-copy.peopleCopy.done"),

  onlyYouTitle: t("web.people-copy.peopleCopy.onlyYouTitle"),
  onlyYouBody: (site: string) =>
    t("web.people-copy.peopleCopy.onlyYouBody", { site }),
  onlyYouSteps: [
    t("web.people-copy.peopleCopy.onlyYouSteps"),
    t("web.people-copy.peopleCopy.onlyYouSteps.2"),
    t("web.people-copy.peopleCopy.onlyYouSteps.3"),
  ] as const,

  offlineTitle: t("web.people-copy.peopleCopy.offlineTitle"),
  loadFailedTitle: t("web.people-copy.peopleCopy.loadFailedTitle"),
  offlineSaved: (time: string) =>
    t("web.people-copy.peopleCopy.offlineSaved", { time }),
  offlineChange: t("web.people-copy.peopleCopy.offlineChange"),
  loadNoConnection: t("web.people-copy.peopleCopy.loadNoConnection"),
  tryAgain: t("web.people-copy.peopleCopy.tryAgain"),
  refusedTitle: t("web.people-copy.peopleCopy.refusedTitle"),
  refusedBody: (site: string, action: string = refusedAction.open) =>
    t("web.people-copy.peopleCopy.refusedBody", { site, action }),
  /** The same message once their roles have closed the page it was on. */
  refusedAway: (site: string, action: string = refusedAction.open) =>
    t("web.people-copy.peopleCopy.refusedAway", { site, action }),
  ok: t("web.people-copy.peopleCopy.ok"),
} as const;

/** A person an import brought in, and inviting them (DESIGN.md "Not invited", #1483). */
export const notInvitedCopy = {
  meta: (number: number, hasEmail: boolean) =>
    [
      t("web.people-copy.notInvitedCopy.noRole"),
      hasEmail
        ? t("web.people-copy.notInvitedCopy.fromImport", { number })
        : t("web.people-copy.notInvitedCopy.noEmail"),
    ].join(" · "),
  count: (total: number) =>
    t("web.people-copy.notInvitedCopy.count", { total }),
  choose: (name: string) =>
    t("web.people-copy.notInvitedCopy.choose", { name }),
  notYet: t("web.people-copy.notInvitedCopy.notYet"),
  cameIn: (number: number, day: string, first: string) =>
    t("web.people-copy.notInvitedCopy.cameIn", { number, day, first }),
  invite: t("web.people-copy.notInvitedCopy.invite"),
  inviteCount: (total: number) =>
    t("web.people-copy.notInvitedCopy.inviteCount", { total }),
  invitePeople: (count: number) =>
    t("web.people-copy.notInvitedCopy.invitePeople", { count }),
  inviteOne: (name: string) =>
    t("web.people-copy.notInvitedCopy.inviteOne", { name }),
  inviteSeveral: t("web.people-copy.notInvitedCopy.inviteSeveral"),
  inviting: t("web.people-copy.notInvitedCopy.inviting"),
  addEmail: t("web.people-copy.notInvitedCopy.addEmail"),
  save: t("web.people-copy.notInvitedCopy.save"),
  saving: t("web.people-copy.notInvitedCopy.saving"),
  emailUsed: (name: string) =>
    t("web.people-copy.notInvitedCopy.emailUsed", { name }),
  noLongerWaiting: (name: string) =>
    t("web.people-copy.notInvitedCopy.noLongerWaiting", { name }),
  needEmail: (names: readonly string[]) =>
    t("web.people-copy.notInvitedCopy.needEmail", {
      total: names.length,
      names: names.join(", "),
    }),
  unsure: t("web.people-copy.notInvitedCopy.unsure"),
  invited: (count: number) =>
    count === 0
      ? t("web.people-copy.notInvitedCopy.noneInvited")
      : t("web.people-copy.notInvitedCopy.invited", { count }),
  sendLinks: (count: number) =>
    t("web.people-copy.notInvitedCopy.sendLinks", { count }),
  linksWork: (count: number) =>
    t("web.people-copy.notInvitedCopy.linksWork", { count }),
  emailing: (count: number) =>
    t("web.people-copy.notInvitedCopy.emailing", { count }),
  copyLinkFor: (name: string) =>
    t("web.people-copy.notInvitedCopy.copyLinkFor", { name }),
  copyAll: (total: number) =>
    t("web.people-copy.notInvitedCopy.copyAll", { total }),
  failedTitle: (count: number) =>
    t("web.people-copy.notInvitedCopy.failedTitle", { count }),
  alreadyTitle: (count: number) =>
    t("web.people-copy.notInvitedCopy.alreadyTitle", { count }),
  alreadyBody: t("web.people-copy.notInvitedCopy.alreadyBody"),
  reasons: {
    failed: t("web.people-copy.notInvitedCopy.reasons.failed"),
    changed: t("web.people-copy.notInvitedCopy.reasons.changed"),
    missing_email: t("web.people-copy.notInvitedCopy.reasons.missing_email"),
    not_found: t("web.people-copy.notInvitedCopy.reasons.not_found"),
  },
} as const;

const blank: Partial<Record<PersonField, string>> = {
  name: t("web.people-copy.blank.name"),
  email: t("web.people-copy.blank.email"),
};

const problems: Partial<Record<PersonProblem, string>> = {
  no_role: t("web.people-copy.problems.no_role"),
  bad_role: t("web.people-copy.problems.bad_role"),
  requester_no_sign_in: t("web.people-copy.problems.requester_no_sign_in"),
  requester_alone: t("web.people-copy.problems.requester_alone"),
  duplicate_site: t("web.people-copy.problems.duplicate_site"),
};

/**
 * The message for a problem with one of the add form's fields, or with a role
 * edit. `who` names the person, the first site where they hold Requester and
 * how many other sites they hold it at (#287).
 */
export function personProblemMessage(
  field: PersonField,
  problem: PersonProblem,
  who: { name: string; site?: string; others?: number } = { name: "" },
): string {
  if (problem === "requester_company_role")
    return t("web.people-copy.problems.requester_company_role", {
      name: who.name,
    });
  if (problem === "company_role_requester")
    return who.others
      ? t("web.people-copy.problems.company_role_requester_more", {
          name: who.name,
          site: who.site ?? "",
          count: who.others,
        })
      : t("web.people-copy.problems.company_role_requester", {
          name: who.name,
          site: who.site ?? "",
        });
  if (problem === "blank") return blank[field] ?? "";
  if (problem === "too_long" || problem === "bad_email")
    return setupProblemMessage("admin.email", problem) ?? "";
  return problems[problem] ?? "";
}
