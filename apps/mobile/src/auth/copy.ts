/** Every word the phone's sign-in and first-run screens show (DESIGN.md "Sign in & First Run"). */

import { t } from "@hum/i18n/mobile";
import { currencyLabel, type Units } from "@hum/session";

const changes = (n: number) =>
  n === 1
    ? t("mobile.auth.copy.changes")
    : t("mobile.auth.copy.changes.2", { n });

export const signIn = {
  title: (organisation: string | null) =>
    t("mobile.auth.copy.signIn.title.2", {
      value: organisation ?? t("mobile.auth.copy.signIn.title"),
    }),
  help: t("mobile.auth.copy.signIn.help"),
  signedOut: t("mobile.auth.copy.signIn.signedOut"),
  alreadySetUp: t("mobile.auth.copy.signIn.alreadySetUp"),
  footer: t("mobile.auth.copy.signIn.footer"),
  email: t("mobile.auth.copy.signIn.email"),
  password: t("mobile.auth.copy.signIn.password"),
  emailPlaceholder: "name@company.com",
  /** iOS only, as in Settings rows. */
  passwordPlaceholder: t("mobile.auth.copy.signIn.passwordPlaceholder"),
  showPassword: t("mobile.auth.copy.signIn.showPassword"),
  forgot: t("mobile.auth.copy.signIn.forgot"),
  primary: t("mobile.auth.copy.signIn.primary"),
  loading: t("mobile.auth.copy.signIn.loading"),
  checking: t("mobile.auth.copy.signIn.checking"),
  wrongDetails: t("mobile.auth.copy.signIn.wrongDetails"),
  paused: {
    title: t("mobile.auth.copy.signIn.paused.title"),
    body: t("mobile.auth.copy.signIn.paused.body"),
    retry: t("mobile.auth.copy.signIn.paused.retry"),
  },
  noConnection: {
    title: t("mobile.auth.copy.signIn.noConnection.title"),
    body: t("mobile.auth.copy.signIn.noConnection.body"),
  },
};

export const server = {
  label: t("mobile.auth.copy.server.label"),
  humCloud: t("mobile.auth.copy.server.humCloud"),
  change: t("mobile.auth.copy.server.change"),
  spokenRow: (name: string) => t("mobile.auth.copy.server.spokenRow", { name }),
  /** Android's label for the address field; iPhone uses `label`. */
  address: t("mobile.auth.copy.server.address"),
  placeholder: "hum.yourcompany.com",
  help: t("mobile.auth.copy.server.help"),
  useHumCloud: t("mobile.auth.copy.server.useHumCloud"),
  inviteFooter: t("mobile.auth.copy.server.inviteFooter"),
  unreachable: (address: string) =>
    t("mobile.auth.copy.server.unreachable", { address }),
  insecure: (address: string) =>
    t("mobile.auth.copy.server.insecure", { address }),
  badAddress: t("mobile.auth.copy.server.badAddress"),
};

export const forgotPassword = {
  title: t("mobile.auth.copy.forgotPassword.title"),
  body: t("mobile.auth.copy.forgotPassword.body"),
  back: t("mobile.auth.copy.forgotPassword.back"),
  note: t("mobile.auth.copy.forgotPassword.note"),
};

export const sessionEnded = {
  restored: (organisation: string) =>
    t("mobile.auth.copy.sessionEnded.restored", { organisation }),
  title: t("mobile.auth.copy.sessionEnded.title"),
  body: (organisation: string) =>
    t("mobile.auth.copy.sessionEnded.body", { organisation }),
  queuedChip: (n: number) =>
    t("mobile.auth.copy.sessionEnded.queuedChip", { n }),
  queuedBody: (n: number) =>
    t("mobile.auth.copy.sessionEnded.queuedBody.3", {
      changes: changes(n),
      value:
        n === 1
          ? t("mobile.auth.copy.sessionEnded.queuedBody")
          : t("mobile.auth.copy.sessionEnded.queuedBody.2"),
    }),
  notYou: (firstName: string) =>
    t("mobile.auth.copy.sessionEnded.notYou", { firstName }),
  differentEmail: t("mobile.auth.copy.sessionEnded.differentEmail"),
};

/** The signed-out gate when a guest's access ended (#176), by Hum's reason. */
export const guestEnded = {
  title: t("mobile.auth.copy.guestEnded.title"),
  reason: {
    end_date: t("mobile.auth.copy.guestEnded.reason.end_date"),
    last_work_closed: t("mobile.auth.copy.guestEnded.reason.last_work_closed"),
    ended_by_person: t("mobile.auth.copy.guestEnded.reason.ended_by_person"),
    unsaid: t("mobile.auth.copy.guestEnded.reason.unsaid"),
  },
};

export const signOut = {
  title: (n: number) =>
    t("mobile.auth.copy.signOut.title.3", {
      changes: changes(n),
      value:
        n === 1
          ? t("mobile.auth.copy.signOut.title")
          : t("mobile.auth.copy.signOut.title.2"),
    }),
  body: t("mobile.auth.copy.signOut.body"),
  confirm: t("mobile.auth.copy.signOut.confirm"),
  cancel: t("mobile.auth.copy.signOut.cancel"),
};

export const noSite = {
  title: t("mobile.auth.copy.noSite.title"),
  body: t("mobile.auth.copy.noSite.body"),
};

export const firstRun = {
  stepOf: (n: number) => t("mobile.auth.copy.firstRun.stepOf", { n }),
  noConnection: {
    title: t("mobile.auth.copy.firstRun.noConnection.title"),
    body: t("mobile.auth.copy.firstRun.noConnection.body"),
  },
  back: t("mobile.auth.copy.firstRun.back"),
  next: t("mobile.auth.copy.firstRun.next"),
  steps: [
    {
      title: t("mobile.auth.copy.firstRun.steps.title"),
      intro: (_organisation: string) =>
        t("mobile.auth.copy.firstRun.steps.intro"),
      footer: [
        t("mobile.auth.copy.firstRun.steps.footer"),
        t("mobile.auth.copy.firstRun.restore"),
      ].join("\n"),
    },
    {
      title: t("mobile.auth.copy.firstRun.steps.title.2"),
      intro: (organisation: string) =>
        t("mobile.auth.copy.firstRun.steps.intro.2", { organisation }),
      footer: null,
    },
    {
      title: t("mobile.auth.copy.firstRun.steps.title.3"),
      intro: (_organisation: string) =>
        t("mobile.auth.copy.firstRun.steps.intro.3"),
      footer: null,
    },
  ] as const,
  organisation: t("mobile.auth.copy.firstRun.organisation"),
  organisationPlaceholder: t(
    "mobile.auth.copy.firstRun.organisationPlaceholder",
  ),
  organisationHelp: t("mobile.auth.copy.firstRun.organisationHelp"),
  units: t("mobile.auth.copy.firstRun.units"),
  unitNames: {
    us: t("mobile.auth.copy.firstRun.unitNames.us"),
    metric: t("mobile.auth.copy.firstRun.unitNames.metric"),
  } satisfies Record<Units, string>,
  unitsHelp: t("mobile.auth.copy.firstRun.unitsHelp"),
  name: t("mobile.auth.copy.firstRun.name"),
  namePlaceholder: t("mobile.auth.copy.firstRun.namePlaceholder"),
  email: t("mobile.auth.copy.firstRun.email"),
  password: t("mobile.auth.copy.firstRun.password"),
  passwordHelp: t("mobile.auth.copy.firstRun.passwordHelp"),
  siteName: t("mobile.auth.copy.firstRun.siteName"),
  siteNamePlaceholder: t("mobile.auth.copy.firstRun.siteNamePlaceholder"),
  siteNameInlinePlaceholder: t(
    "mobile.auth.copy.firstRun.siteNameInlinePlaceholder",
  ),
  siteCode: t("mobile.auth.copy.firstRun.siteCode"),
  siteCodePlaceholder: t("mobile.auth.copy.firstRun.siteCodePlaceholder"),
  siteCodeHelp: t("mobile.auth.copy.firstRun.siteCodeHelp"),
  timeZone: t("mobile.auth.copy.firstRun.timeZone"),
  currency: t("mobile.auth.copy.firstRun.currency"),
  /** `US dollar (USD)`, or the bare code when the phone has no name for it. */
  currencyValue: (code: string) =>
    // i18n-ignore: a locale code, not words
    currencyLabel(code, "en"),
  fromPhone: t("mobile.auth.copy.firstRun.fromPhone"),
  choose: t("mobile.auth.copy.firstRun.choose"),
  find: (what: string) =>
    t("mobile.auth.copy.firstRun.find", { toLowerCase: what.toLowerCase() }),
  use: (value: string) => t("mobile.auth.copy.firstRun.use", { value }),
  create: t("mobile.auth.copy.firstRun.create"),
  creating: (organisation: string) =>
    t("mobile.auth.copy.firstRun.creating", { organisation }),
  done: (organisation: string, site: string) =>
    t("mobile.auth.copy.firstRun.done", { organisation, site }),
  problems: {
    blank: {
      "organisation.name": t(
        "mobile.auth.copy.firstRun.problems.blank.organisation_name",
      ),
      "admin.name": t("mobile.auth.copy.firstRun.problems.blank.admin_name"),
      "admin.email": t("mobile.auth.copy.firstRun.problems.blank.admin_email"),
      "admin.password": t(
        "mobile.auth.copy.firstRun.problems.blank.admin_password",
      ),
      "site.name": t("mobile.auth.copy.firstRun.problems.blank.site_name"),
      "site.code": t("mobile.auth.copy.firstRun.problems.blank.site_code"),
      "site.time_zone": t(
        "mobile.auth.copy.firstRun.problems.blank.site_time_zone",
      ),
      "site.currency": t(
        "mobile.auth.copy.firstRun.problems.blank.site_currency",
      ),
    } as Partial<Record<string, string>>,
    tooLong: t("mobile.auth.copy.firstRun.problems.tooLong"),
    badEmail: t("mobile.auth.copy.firstRun.problems.badEmail"),
    passwordTooShort: t("mobile.auth.copy.firstRun.problems.passwordTooShort"),
    passwordTooLong: t("mobile.auth.copy.firstRun.problems.passwordTooLong"),
    passwordLeaked: t("mobile.auth.copy.firstRun.problems.passwordLeaked"),
    badCode: t("mobile.auth.copy.firstRun.problems.badCode"),
    badTimeZone: t("mobile.auth.copy.firstRun.problems.badTimeZone"),
    badCurrency: t("mobile.auth.copy.firstRun.problems.badCurrency"),
    badUnits: t("mobile.auth.copy.firstRun.problems.badUnits"),
    failed: t("mobile.auth.copy.firstRun.problems.failed"),
  },
};

export const chooseSite = {
  title: t("mobile.auth.copy.chooseSite.title"),
  help: (sites: number, organisation: string) =>
    t("mobile.auth.copy.chooseSite.help", { sites, organisation }),
  lastOpened: t("mobile.auth.copy.chooseSite.lastOpened"),
  signedInAs: (email: string) =>
    t("mobile.auth.copy.chooseSite.signedInAs", { email }),
  signOut: t("mobile.auth.copy.chooseSite.signOut"),
};
