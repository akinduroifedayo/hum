import { t } from "@hum/i18n/mobile";
import type { Role } from "@hum/session";
/**
 * Every word the People & roles screens show (#66, the #51 artboards). The
 * phone has no clipboard, so where the artboards say Copy it shares the link:
 * the system share sheet holds Copy.
 */

export const peopleScreen = {
  title: t("mobile.people.copy.peopleScreen.title"),
  back: t("mobile.people.copy.peopleScreen.back"),
  /** The back pill names the screen underneath (#672). */
  manage: t("mobile.people.copy.peopleScreen.manage"),
  addPerson: t("mobile.people.copy.peopleScreen.addPerson"),
  filter: t("mobile.people.copy.peopleScreen.filter"),
  findPermission: t("mobile.people.copy.peopleScreen.findPermission"),
  noPermission: (query: string) =>
    t("mobile.people.copy.peopleScreen.noPermission", { query }),
  loading: t("mobile.people.copy.peopleScreen.loading"),
  you: t("mobile.people.copy.peopleScreen.you"),
  invited: t("mobile.people.copy.peopleScreen.invited"),
  all: t("mobile.people.copy.peopleScreen.all"),
  notInvited: t("mobile.people.copy.peopleScreen.notInvited"),
  separateCount: (count: number) =>
    t("mobile.people.copy.peopleScreen.separateCount", { count }),
  noEmail: t("mobile.people.copy.peopleScreen.noEmail"),
  fromImport: (batch: number) =>
    t("mobile.people.copy.peopleScreen.fromImport", { batch }),
  notYet: t("mobile.people.copy.peopleScreen.notYet"),
  importedNote: (batch: number, day: string, name: string) =>
    t("mobile.people.copy.peopleScreen.importedNotePhone", {
      batch,
      day,
      name,
    }),
  noStatusMatch: t("mobile.people.copy.peopleScreen.noStatusMatch"),
  guest: t("mobile.people.copy.peopleScreen.guest"),
  guestAt: (site: string, day: string) =>
    t("mobile.people.copy.peopleScreen.guestAt", { site, day }),
  guestEnded: {
    end_date: t("mobile.people.copy.peopleScreen.guestEnded.end_date"),
    last_work_closed: t(
      "mobile.people.copy.peopleScreen.guestEnded.last_work_closed",
    ),
    ended_by_person: t(
      "mobile.people.copy.peopleScreen.guestEnded.ended_by_person",
    ),
  },
  everySite: t("mobile.people.copy.peopleScreen.everySite"),
  accessEnded: t("mobile.people.copy.peopleScreen.accessEnded"),
  linkExpired: t("mobile.people.copy.peopleScreen.linkExpired"),
  noMatch: (query: string) =>
    t("mobile.people.copy.peopleScreen.noMatch", { query }),
  searchScope: (site: string) =>
    t("mobile.people.copy.peopleScreen.searchScope", { site }),
  resetSearch: t("mobile.people.copy.peopleScreen.resetSearch"),
};

export const noConnection = {
  title: t("mobile.people.copy.noConnection.title"),
  body: t("mobile.people.copy.noConnection.body"),
  nothingSaved: t("mobile.people.copy.noConnection.nothingSaved"),
  saved: (time: string) => t("mobile.people.copy.noConnection.saved", { time }),
};

export const loadError = {
  title: t("mobile.people.copy.loadError.title"),
  body: (time: string) => t("mobile.people.copy.loadError.body", { time }),
  snackbar: t("mobile.people.copy.loadError.snackbar"),
  nothingSaved: t("mobile.people.copy.loadError.nothingSaved"),
  action: t("mobile.people.copy.loadError.action"),
};

export const personScreen = {
  title: t("mobile.people.copy.personScreen.title"),
  back: t("mobile.people.copy.personScreen.back"),
  active: t("mobile.people.copy.personScreen.active"),
  companyRole: t("mobile.people.copy.personScreen.companyRole"),
  companyApplies: t("mobile.people.copy.personScreen.companyApplies"),
  none: t("mobile.people.copy.personScreen.none"),
  noCompanyRole: t("mobile.people.copy.personScreen.noCompanyRole"),
  rolesBySite: t("mobile.people.copy.personScreen.rolesBySite"),
  moreThanOne: t("mobile.people.copy.personScreen.moreThanOne"),
  inherited: (role: string) =>
    t("mobile.people.copy.personScreen.inherited", { role }),
  signIn: t("mobile.people.copy.personScreen.signIn"),
  shareInvite: t("mobile.people.copy.personScreen.shareInvite"),
  shareReset: t("mobile.people.copy.personScreen.shareReset"),
  shared: t("mobile.people.copy.personScreen.shared"),
  endAccess: t("mobile.people.copy.personScreen.endAccess"),
  locked: {
    badge: t("mobile.people.copy.personScreen.locked.badge"),
    title: (time: string) =>
      t("mobile.people.copy.personScreen.locked.title", { time }),
    body: (time: string) =>
      t("mobile.people.copy.personScreen.locked.body", { time }),
    unlock: t("mobile.people.copy.personScreen.locked.unlock"),
    sooner: (first: string) =>
      t("mobile.people.copy.personScreen.locked.sooner", { first }),
    onlyAdmin: (first: string) =>
      t("mobile.people.copy.personScreen.locked.onlyAdmin", {
        first,
        first2: first,
      }),
    offline: t("mobile.people.copy.personScreen.locked.offline"),
    unlocked: (first: string) =>
      t("mobile.people.copy.personScreen.locked.unlocked", { first }),
  },
  inviteExpired: {
    title: (first: string, date: string) =>
      t("mobile.people.copy.personScreen.inviteExpired.title", { first, date }),
    body: (first: string) =>
      t("mobile.people.copy.personScreen.inviteExpired.body", {
        first,
        first2: first,
      }),
    action: t("mobile.people.copy.personScreen.inviteExpired.action"),
    help: t("mobile.people.copy.personScreen.inviteExpired.help"),
  },
  ended: {
    title: (date: string) =>
      t("mobile.people.copy.personScreen.ended.title", { date }),
    body: (first: string, by: string | null) =>
      t("mobile.people.copy.personScreen.ended.body.2", {
        value: by
          ? t("mobile.people.copy.personScreen.ended.body", { by })
          : "",
        first,
      }),
    rolesHad: (first: string) =>
      t("mobile.people.copy.personScreen.ended.rolesHad", { first }),
    restoredWith: t("mobile.people.copy.personScreen.ended.restoredWith"),
    restore: t("mobile.people.copy.personScreen.ended.restore"),
    /** With mail on, Hum emails the reset link itself (#413). */
    restoreHelp: (first: string, mailOn: boolean) =>
      mailOn
        ? t("mobile.people.copy.personScreen.ended.restoreHelpMailOn", {
            first,
          })
        : t("mobile.people.copy.personScreen.ended.restoreHelp", { first }),
  },
};

export const endAccess = {
  title: (name: string) => t("mobile.people.copy.endAccess.title", { name }),
  body: (first: string) =>
    t("mobile.people.copy.endAccess.body", { first, first2: first }),
  rolesThatEnd: t("mobile.people.copy.endAccess.rolesThatEnd"),
  confirm: t("mobile.people.copy.endAccess.confirm"),
  keep: t("mobile.people.copy.endAccess.keep"),
};

export const addPerson = {
  title: t("mobile.people.copy.addPerson.title"),
  /** The line over the fields: who sends the invite, by the site's mail state (#413). */
  intro: (mailOn: boolean) =>
    mailOn
      ? t("mobile.people.copy.addPerson.introMailOn")
      : t("mobile.people.copy.addPerson.intro"),
  cancel: t("mobile.people.copy.addPerson.cancel"),
  close: t("mobile.people.copy.addPerson.close"),
  name: t("mobile.people.copy.addPerson.name"),
  email: t("mobile.people.copy.addPerson.email"),
  site: t("mobile.people.copy.addPerson.site"),
  rolesAt: (site: string) =>
    t("mobile.people.copy.addPerson.rolesAt", { site }),
  pickOneOrMore: t("mobile.people.copy.addPerson.pickOneOrMore"),
  /** The aside over a site's roles: Requester stands alone where it's offered (#287). */
  siteRolesAside: (offered: readonly Role[]) =>
    // i18n-ignore: a role key, not words
    offered.includes("Requester")
      ? t("mobile.people.copy.addPerson.requesterOrOthers")
      : t("mobile.people.copy.addPerson.pickOneOrMore"),
  othersCleared: (site: string) =>
    t("mobile.people.copy.addPerson.othersCleared", { site }),
  requesterCleared: t("mobile.people.copy.addPerson.requesterCleared"),
  anotherSite: t("mobile.people.copy.addPerson.anotherSite"),
  removeSite: t("mobile.people.copy.addPerson.removeSite"),
  giveCompanyRole: t("mobile.people.copy.addPerson.giveCompanyRole"),
  companyRole: t("mobile.people.copy.addPerson.companyRole"),
  companyApplies: t("mobile.people.copy.addPerson.companyApplies"),
  removeCompanyRole: t("mobile.people.copy.addPerson.removeCompanyRole"),
  /** Who sends the invite link next: Hum, with mail on (#413). */
  helper: (first: string, mailOn: boolean) =>
    mailOn
      ? first
        ? t("mobile.people.copy.addPerson.helperMailOn", { first })
        : t("mobile.people.copy.addPerson.helperMailOn.2")
      : first
        ? t("mobile.people.copy.addPerson.helper", { first })
        : t("mobile.people.copy.addPerson.helper.2"),
  problems: {
    nameBlank: t("mobile.people.copy.addPerson.problems.nameBlank"),
    emailBlank: t("mobile.people.copy.addPerson.problems.emailBlank"),
    noRole: t("mobile.people.copy.addPerson.problems.noRole"),
    duplicateSite: t("mobile.people.copy.addPerson.problems.duplicateSite"),
    requesterNoSignIn: t(
      "mobile.people.copy.addPerson.problems.requesterNoSignIn",
    ),
    requesterAlone: t("mobile.people.copy.addPerson.problems.requesterAlone"),
    requesterCompanyRole: (name: string) =>
      t("mobile.people.copy.addPerson.problems.requesterCompanyRole", {
        name,
      }),
    companyRoleRequester: (name: string, site: string, others = 0) =>
      others > 0
        ? t("mobile.people.copy.addPerson.problems.companyRoleRequesterMore", {
            name,
            site,
            count: others,
          })
        : t("mobile.people.copy.addPerson.problems.companyRoleRequester", {
            name,
            site,
          }),
    emailTaken: (organisation: string) =>
      t("mobile.people.copy.addPerson.problems.emailTaken", { organisation }),
    failed: t("mobile.people.copy.addPerson.problems.failed"),
  },
  taken: {
    title: (name: string) =>
      t("mobile.people.copy.addPerson.taken.title", { name }),
    ended: (roles: string, date: string) =>
      t("mobile.people.copy.addPerson.taken.ended", { roles, date }),
    body: (organisation: string, first: string) =>
      t("mobile.people.copy.addPerson.taken.body", {
        organisation,
        first,
        first2: first,
      }),
    rolesHad: (first: string) =>
      t("mobile.people.copy.addPerson.taken.rolesHad", { first }),
    restore: (first: string) =>
      t("mobile.people.copy.addPerson.taken.restore", { first }),
    restoreHelp: (first: string) =>
      t("mobile.people.copy.addPerson.taken.restoreHelp", { first }),
    here: (name: string) =>
      t("mobile.people.copy.addPerson.taken.here", { name }),
    open: (first: string) =>
      t("mobile.people.copy.addPerson.taken.open", { first }),
  },
};

export const linkStep = {
  addedTitle: t("mobile.people.copy.linkStep.addedTitle"),
  done: t("mobile.people.copy.linkStep.done"),
  close: t("mobile.people.copy.linkStep.close"),
  added: (name: string) => t("mobile.people.copy.linkStep.added", { name }),
  restored: (name: string) =>
    t("mobile.people.copy.linkStep.restored", { name }),
  rolesAt: (roles: string, site: string) =>
    t("mobile.people.copy.linkStep.rolesAt", { roles, site }),
  everySite: (role: string) =>
    t("mobile.people.copy.linkStep.everySite", { role }),
  invited: t("mobile.people.copy.linkStep.invited"),
  invite: {
    card: (first: string) =>
      t("mobile.people.copy.linkStep.invite.card", { first }),
    body: (first: string) =>
      t("mobile.people.copy.linkStep.invite.body", { first }),
    help: t("mobile.people.copy.linkStep.invite.help"),
    share: t("mobile.people.copy.linkStep.invite.share"),
    /** Mail on (#413, DESIGN.md L470): the secondary keeps the Copy label; it opens the Share sheet. */
    copy: t("mobile.people.copy.linkStep.invite.copy"),
    /** Mail on (#413): Hum emails the invite itself. */
    emailing: (email: string) =>
      t("mobile.people.copy.linkStep.invite.emailing", { email }),
    helpMailOn: t("mobile.people.copy.linkStep.invite.helpMailOn"),
  },
  reset: {
    card: (first: string) =>
      t("mobile.people.copy.linkStep.reset.card", { first }),
    body: (first: string) =>
      t("mobile.people.copy.linkStep.reset.body", { first }),
    help: t("mobile.people.copy.linkStep.reset.help"),
    share: t("mobile.people.copy.linkStep.reset.share"),
    copy: t("mobile.people.copy.linkStep.reset.copy"),
    emailing: (email: string) =>
      t("mobile.people.copy.linkStep.reset.emailing", { email }),
  },
  shared: t("mobile.people.copy.linkStep.shared"),
  addAnother: t("mobile.people.copy.linkStep.addAnother"),
  shareTitle: (organisation: string) =>
    t("mobile.people.copy.linkStep.shareTitle", { organisation }),
};

/** The actions in `Your roles at <Site> no longer let you <action>.` */
export const refusedAction = {
  open: t("mobile.people.copy.refusedAction.open"),
  add: t("mobile.people.copy.refusedAction.add"),
  link: t("mobile.people.copy.refusedAction.link"),
  end: t("mobile.people.copy.refusedAction.end"),
  restore: t("mobile.people.copy.refusedAction.restore"),
  unlock: t("mobile.people.copy.refusedAction.unlock"),
  roles: t("mobile.people.copy.refusedAction.roles"),
};

export const roleSheet = {
  recordStops: t("mobile.people.recordStops"),
  recordStopsHelp: t("mobile.people.recordStopsHelp"),
  changeAt: (site: string) =>
    t("mobile.people.copy.roleSheet.changeAt", { site }),
  changeCompany: t("mobile.people.copy.roleSheet.changeCompany"),
  giveAt: (site: string) => t("mobile.people.copy.roleSheet.giveAt", { site }),
  save: t("mobile.people.copy.roleSheet.save"),
  removeSiteRoles: t("mobile.people.copy.roleSheet.removeSiteRoles"),
  companyRoleStillApplies: t(
    "mobile.people.copy.roleSheet.companyRoleStillApplies",
  ),
  staleRoles: t("mobile.people.copy.roleSheet.staleRoles"),
  changed: (first: string) =>
    t("mobile.people.copy.roleSheet.changed", { first }),
  lastAdmin: t("mobile.people.copy.roleSheet.lastAdmin"),
};
