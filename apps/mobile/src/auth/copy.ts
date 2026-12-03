/** Every word the phone's sign-in and first-run screens show (DESIGN.md "Sign in & First Run"). */

import { currencyLabel, type Units } from "@hum/session";

const changes = (n: number) => (n === 1 ? "1 change" : `${n} changes`);

export const signIn = {
  title: (organisation: string | null) => `Sign in to ${organisation ?? "Hum"}`,
  help: "Use the email your admin added you with.",
  signedOut: "You signed out. Sign in again when you’re ready.",
  alreadySetUp: "This server is already set up. Sign in instead.",
  footer: "New to Hum? Ask your admin for an invite link.",
  email: "Email",
  password: "Password",
  emailPlaceholder: "name@company.com",
  /** iOS only, as in Settings rows. */
  passwordPlaceholder: "Required",
  showPassword: "Show password",
  forgot: "Forgot password?",
  primary: "Sign in",
  loading: "Signing in…",
  wrongDetails:
    "That email and password don’t match. Check both and try again.",
  paused: {
    title: "Sign-in is paused",
    body: "Too many wrong tries. Wait 15 minutes, or try again after your admin unlocks sign-in.",
    retry: "Try again",
  },
  noConnection: {
    title: "No connection",
    body: "Signing in needs signal or Wi-Fi the first time on this phone. After that, Hum opens without signal.",
  },
};

export const server = {
  label: "Server",
  humCloud: "Hum Cloud",
  change: "Change",
  androidRow: (name: string) => `Server: ${name}`,
  spokenRow: (name: string) => `Server: ${name}. Change`,
  /** Android's floating label; iOS uses `label` in its inline column. */
  address: "Server address",
  placeholder: "hum.yourcompany.com",
  help: "For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.",
  useHumCloud: "Use Hum Cloud",
  inviteFooter:
    "Have an invite link? Open it on this phone and the server fills in for you.",
  unreachable: (address: string) =>
    `Hum can’t find a server at ${address}. Check the address with your admin.`,
  insecure: (address: string) =>
    `Hum can’t connect securely to ${address}. Check the address with your admin.`,
  badAddress: "Type the address your admin gave you, like hum.yourcompany.com.",
};

export const forgotPassword = {
  title: "Forgot your password?",
  body: "Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.",
  back: "Back to sign in",
  note: "When your site has email set up, Hum sends reset links for you.",
};

export const sessionEnded = {
  title: "Your session ended",
  body: (organisation: string) =>
    `This phone hasn’t connected to Hum for 30 days. Sign in to ${organisation} again to carry on.`,
  queuedChip: (n: number) => `Queued · ${n}`,
  queuedBody: (n: number) =>
    `${changes(n)} ${n === 1 ? "is" : "are"} safe on this phone. They upload as soon as you sign in.`,
  notYou: (firstName: string) => `Not ${firstName}?`,
  differentEmail: "Sign in with a different email.",
};

export const signOut = {
  title: (n: number) =>
    `${changes(n)} ${n === 1 ? "hasn’t" : "haven’t"} uploaded yet`,
  body: "They stay on this phone and upload when you sign in here again. Nobody else who signs in on this phone sees them.",
  confirm: "Sign out",
  cancel: "Cancel",
};

export const noSite = {
  title: "You don’t belong to a site yet",
  body: "Ask your admin to add you to a site, then sign in again.",
};

export const firstRun = {
  stepOf: (n: number) => `Step ${n} of 3`,
  noConnection: {
    title: "No connection",
    body: "Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.",
  },
  back: "Back",
  next: "Continue",
  steps: [
    {
      title: "Set up Hum",
      intro: (_organisation: string) =>
        "This server is new. Create your organisation, your admin login and your first site.",
      footer:
        "Joining a company that already uses Hum? Ask your admin for an invite link.",
    },
    {
      title: "Create your admin login",
      intro: (organisation: string) =>
        `You’ll be the first Admin of ${organisation}. You can invite everyone else later.`,
      footer: null,
    },
    {
      title: "Add your first site",
      intro: (_organisation: string) =>
        "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
      footer: null,
    },
  ] as const,
  organisation: "Organisation name",
  organisationPlaceholder: "For example, Northfield Foods",
  organisationHelp:
    "The company using Hum. Every site and person sits inside it.",
  units: "Units",
  unitNames: { us: "US", metric: "Metric" } satisfies Record<Units, string>,
  unitsHelp:
    "Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.",
  name: "Name",
  namePlaceholder: "Your full name",
  email: "Email",
  password: "Password",
  passwordHelp:
    "At least 12 characters. Hum checks it against lists of leaked passwords.",
  siteName: "Site name",
  siteNamePlaceholder: "For example, Dallas Plant 02",
  siteNameInlinePlaceholder: "Dallas Plant 02",
  siteCode: "Short code",
  siteCodePlaceholder: "D02",
  siteCodeHelp:
    "Shown on the site chip at the top of the app. 2 to 4 characters.",
  timeZone: "Time zone",
  currency: "Currency",
  /** `US dollar (USD)`, or the bare code when the phone has no name for it. */
  currencyValue: (code: string) => currencyLabel(code, "en"),
  fromPhone:
    "Filled in from this phone. Change them if the site is somewhere else.",
  choose: "Choose",
  find: (what: string) => `Find a ${what.toLowerCase()}`,
  use: (value: string) => `Use “${value}”`,
  create: "Create organisation and site",
  creating: (organisation: string) => `Creating ${organisation}…`,
  done: (organisation: string, site: string) =>
    `${organisation} and ${site} are set up.`,
  problems: {
    blank: {
      "organisation.name": "Enter the organisation name.",
      "admin.name": "Enter your name.",
      "admin.email": "Enter your email.",
      "admin.password": "Enter a password.",
      "site.name": "Enter the site name.",
      "site.code": "Enter a short code.",
      "site.time_zone": "Choose a time zone from the list.",
      "site.currency": "Choose a currency.",
    } as Partial<Record<string, string>>,
    tooLong: "Use 200 characters or fewer.",
    badEmail: "Enter a full email address, with an @.",
    passwordTooShort: "Use at least 12 characters.",
    passwordTooLong: "Use 1,000 characters or fewer.",
    passwordLeaked:
      "This password is on a list of leaked passwords, so anyone could guess it. Choose a different one.",
    badCode: "Use 2–4 letters, numbers or hyphens.",
    badTimeZone: "Choose a time zone from the list.",
    badCurrency: "Choose a currency.",
    badUnits: "Choose US or metric.",
    failed: "Hum couldn’t set up this phone. Try again.",
  },
};

export const chooseSite = {
  title: "Choose a site",
  help: (sites: number, organisation: string) =>
    `You belong to ${sites} sites at ${organisation}. You can switch later by tapping the site code at the top.`,
  lastOpened: "Last opened",
  signedInAs: (email: string) => `Signed in as ${email}`,
  signOut: "Sign out",
};
