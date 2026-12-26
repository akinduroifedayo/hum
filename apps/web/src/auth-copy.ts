import { t } from "@hum/i18n/web";
import type { LinkInfo, SetupField, SetupProblem } from "@hum/session";

/** Every word the signed-out screens show (DESIGN.md "Sign in & First Run"). */
export const authCopy = {
  hum: t("web.auth-copy.authCopy.hum"),
  noConnection: t("web.auth-copy.authCopy.noConnection"),

  signInTo: (organisation: string) =>
    t("web.auth-copy.authCopy.signInTo", { organisation }),
  signInHelp: t("web.auth-copy.authCopy.signInHelp"),
  signedOutHelp: t("web.auth-copy.authCopy.signedOutHelp"),
  sessionEndedTitle: t("web.auth-copy.authCopy.sessionEndedTitle"),
  guestEndedTitle: t("web.auth-copy.authCopy.guestEndedTitle"),
  guestEndedEndDate: t("web.auth-copy.authCopy.guestEndedHelp.end_date"),
  guestEndedLastWork: t(
    "web.auth-copy.authCopy.guestEndedHelp.last_work_closed",
  ),
  guestEndedByPerson: t(
    "web.auth-copy.authCopy.guestEndedHelp.ended_by_person",
  ),
  sessionEndedHelp: (organisation: string) =>
    t("web.auth-copy.authCopy.sessionEndedHelp", { organisation }),
  notYou: (firstName: string) =>
    t("web.auth-copy.authCopy.notYou", { firstName }),
  differentEmail: t("web.auth-copy.authCopy.differentEmail"),
  newToHum: t("web.auth-copy.authCopy.newToHum"),
  email: t("web.auth-copy.authCopy.email"),
  emailExample: "name@company.com",
  password: t("web.auth-copy.authCopy.password"),
  forgotLink: t("web.auth-copy.authCopy.forgotLink"),
  showPassword: t("web.auth-copy.authCopy.showPassword"),
  signIn: t("web.auth-copy.authCopy.signIn"),
  signingIn: t("web.auth-copy.authCopy.signingIn"),
  wrongDetails: t("web.auth-copy.authCopy.wrongDetails"),
  pausedTitle: t("web.auth-copy.authCopy.pausedTitle"),
  pausedBody: t("web.auth-copy.authCopy.pausedBody"),
  noConnectionBody: t("web.auth-copy.authCopy.noConnectionBody"),
  setupNoConnectionBody: t("web.auth-copy.authCopy.setupNoConnectionBody"),
  serverErrorTitle: t("web.auth-copy.authCopy.serverErrorTitle"),
  serverErrorBody: t("web.auth-copy.authCopy.serverErrorBody"),

  forgotTitle: t("web.auth-copy.authCopy.forgotTitle"),
  forgotBody: t("web.auth-copy.authCopy.forgotBody"),
  backToSignIn: t("web.auth-copy.authCopy.backToSignIn"),
  forgotNote: t("web.auth-copy.authCopy.forgotNote"),

  stepOf: (step: number) => t("web.auth-copy.authCopy.stepOf", { step }),
  setupTitles: [
    t("web.auth-copy.authCopy.setupTitles"),
    t("web.auth-copy.authCopy.setupTitles.2"),
    t("web.auth-copy.authCopy.setupTitles.3"),
  ] as const,
  setupIntro: t("web.auth-copy.authCopy.setupIntroChosen"),
  adminIntro: (organisation: string) =>
    t("web.auth-copy.authCopy.adminIntro", { organisation }),
  siteIntro: t("web.auth-copy.authCopy.siteIntro"),
  organisationName: t("web.auth-copy.authCopy.organisationName"),
  organisationExample: t("web.auth-copy.authCopy.organisationExample"),
  organisationHelp: t("web.auth-copy.authCopy.organisationHelp"),
  units: t("web.auth-copy.authCopy.units"),
  us: t("web.auth-copy.authCopy.us"),
  metric: t("web.auth-copy.authCopy.metric"),
  unitsHelp: t("web.auth-copy.authCopy.unitsHelp"),
  name: t("web.auth-copy.authCopy.name"),
  newPasswordHelp: t("web.auth-copy.authCopy.newPasswordHelp"),
  siteName: t("web.auth-copy.authCopy.siteName"),
  siteNameExample: t("web.auth-copy.authCopy.siteNameExample"),
  shortCode: t("web.auth-copy.authCopy.shortCode"),
  shortCodeExample: t("web.auth-copy.authCopy.shortCodeExample"),
  shortCodeHelp: t("web.auth-copy.authCopy.shortCodeHelp"),
  timeZone: t("web.auth-copy.authCopy.timeZone"),
  currency: t("web.auth-copy.authCopy.currency"),
  chooseCurrency: t("web.auth-copy.authCopy.chooseCurrency"),
  continue: t("web.auth-copy.authCopy.continue"),
  back: t("web.auth-copy.authCopy.back"),
  createOrganisation: t("web.auth-copy.authCopy.createOrganisation"),
  creating: (organisation: string) =>
    t("web.auth-copy.authCopy.creating", { organisation }),
  setUp: (organisation: string, site: string) =>
    t("web.auth-copy.authCopy.setUp", { organisation, site }),

  joinTitle: (organisation: string) =>
    t("web.auth-copy.authCopy.joinTitle", { organisation }),
  yourName: t("web.auth-copy.authCopy.yourName"),
  setPasswordAndJoin: t("web.auth-copy.authCopy.setPasswordAndJoin"),
  notInvitee: (firstName: string) =>
    t("web.auth-copy.authCopy.notInvitee", { firstName }),
  resetTitle: t("web.auth-copy.authCopy.resetTitle"),
  resetHelp: t("web.auth-copy.authCopy.resetHelp"),
  newPassword: t("web.auth-copy.authCopy.newPassword"),
  savePasswordAndSignIn: t("web.auth-copy.authCopy.savePasswordAndSignIn"),
  notResetHolder: (firstName: string) =>
    t("web.auth-copy.authCopy.notResetHolder", { firstName }),
  savingPassword: t("web.auth-copy.authCopy.savingPassword"),
  inviteBrokenTitle: t("web.auth-copy.authCopy.inviteBrokenTitle"),
  inviteBrokenBody: t("web.auth-copy.authCopy.inviteBrokenBody"),
  resetBrokenTitle: t("web.auth-copy.authCopy.resetBrokenTitle"),
  resetBrokenBody: t("web.auth-copy.authCopy.resetBrokenBody"),
  goToSignIn: t("web.auth-copy.authCopy.goToSignIn"),
  linkNoConnectionBody: t("web.auth-copy.authCopy.linkNoConnectionBody"),
  tryAgain: t("web.auth-copy.authCopy.tryAgain"),

  noSiteTitle: t("web.auth-copy.authCopy.noSiteTitle"),
  noSiteBody: t("web.auth-copy.authCopy.noSiteBody"),
  signedInAs: (email: string) =>
    t("web.auth-copy.authCopy.signedInAs", { email }),
  signOut: t("web.auth-copy.authCopy.signOut"),
  signOutNeedsConnection: t("web.auth-copy.authCopy.signOutNeedsConnection"),
} as const;

const blank: Partial<Record<SetupField, string>> = {
  "organisation.name": t("web.auth-copy.blank.organisation_name"),
  "admin.name": t("web.auth-copy.blank.admin_name"),
  "admin.email": t("web.auth-copy.blank.admin_email"),
  "admin.password": t("web.auth-copy.blank.admin_password"),
  "site.name": t("web.auth-copy.blank.site_name"),
  "site.code": t("web.auth-copy.blank.site_code"),
  "site.time_zone": t("web.auth-copy.blank.site_time_zone"),
  "site.currency": t("web.auth-copy.blank.site_currency"),
};

const problems: Partial<Record<SetupProblem, string>> = {
  too_long: t("web.auth-copy.problems.too_long"),
  bad_email: t("web.auth-copy.problems.bad_email"),
  password_too_short: t("web.auth-copy.problems.password_too_short"),
  password_too_long: t("web.auth-copy.problems.password_too_long"),
  password_leaked: t("web.auth-copy.problems.password_leaked"),
  bad_code: t("web.auth-copy.problems.bad_code"),
  bad_time_zone: t("web.auth-copy.problems.bad_time_zone"),
  bad_currency: t("web.auth-copy.problems.bad_currency"),
  bad_units: t("web.auth-copy.problems.bad_units"),
};

/** The message under a first-run field, or null for a problem no field shows. */
export function setupProblemMessage(
  field: SetupField,
  problem: SetupProblem,
): string | null {
  return (problem === "blank" ? blank[field] : problems[problem]) ?? null;
}

/** 49-08's line under the title: who added them, as what and where, when the link says. */
export function joinHelp({
  added_by,
  first_site,
}: Pick<Extract<LinkInfo, { state: "ok" }>, "added_by" | "first_site">) {
  const finish = t("web.auth-copy.joinHelp.finish");
  const [first, ...rest] = first_site?.roles ?? [];
  if (!added_by || !first_site || !first) return finish;
  const roles = rest.length
    ? t("web.auth-copy.joinHelp.roles", {
        join: [first, ...rest.slice(0, -1)].join(", "),
        at: String(rest.at(-1)),
      })
    : first;
  const article = /^[AEIOU]/.test(roles)
    ? t("web.auth-copy.joinHelp.article")
    : t("web.auth-copy.joinHelp.article.2");
  return t("web.auth-copy.joinHelp", {
    added_by,
    article,
    roles,
    name: first_site.name,
    finish,
  });
}
