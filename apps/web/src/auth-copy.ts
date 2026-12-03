import type { LinkInfo, SetupField, SetupProblem } from "@hum/session";

/** Every word the signed-out screens show (DESIGN.md "Sign in & First Run"). */
export const authCopy = {
  hum: "Hum",
  noConnection: "No connection",

  signInTo: (organisation: string) => `Sign in to ${organisation}`,
  signInHelp: "Use the email your admin added you with.",
  signedOutHelp: "You signed out. Sign in again when you’re ready.",
  sessionEndedTitle: "Your session ended",
  sessionEndedHelp: (organisation: string) =>
    `This device hasn’t connected to Hum for 30 days. Sign in to ${organisation} again to carry on.`,
  notYou: (firstName: string) => `Not ${firstName}?`,
  differentEmail: "Sign in with a different email.",
  newToHum: "New to Hum? Ask your admin for an invite link.",
  email: "Email",
  emailExample: "name@company.com",
  password: "Password",
  forgotLink: "Forgot password?",
  showPassword: "Show password",
  signIn: "Sign in",
  signingIn: "Signing in…",
  wrongDetails:
    "That email and password don’t match. Check both and try again.",
  pausedTitle: "Sign-in is paused",
  pausedBody:
    "Too many wrong tries. Wait 15 minutes, or try again after your admin unlocks sign-in.",
  noConnectionBody:
    "Signing in needs a connection. Check Wi-Fi or the network, then try again.",
  setupNoConnectionBody:
    "Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.",
  serverErrorTitle: "Hum’s server didn’t answer",
  serverErrorBody:
    "Try again in a moment. If it keeps happening, tell your admin.",

  forgotTitle: "Forgot your password?",
  forgotBody:
    "Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.",
  backToSignIn: "Back to sign in",
  forgotNote: "When your site has email set up, Hum sends reset links for you.",

  stepOf: (step: number) => `Step ${step} of 3`,
  setupTitles: [
    "Set up Hum",
    "Create your admin login",
    "Add your first site",
  ] as const,
  setupIntro:
    "This server is new. Create your organisation, your admin login and your first site.",
  adminIntro: (organisation: string) =>
    `You’ll be the first Admin of ${organisation}. You can invite everyone else later.`,
  siteIntro:
    "A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.",
  organisationName: "Organisation name",
  organisationExample: "For example, Northfield Foods",
  organisationHelp:
    "The company using Hum. Every site and person sits inside it.",
  units: "Units",
  us: "US",
  metric: "Metric",
  unitsHelp:
    "Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.",
  name: "Name",
  newPasswordHelp:
    "At least 12 characters. Hum checks it against lists of leaked passwords.",
  siteName: "Site name",
  siteNameExample: "For example, Dallas Plant 02",
  shortCode: "Short code",
  shortCodeExample: "D02",
  shortCodeHelp: "Shown on the site badge in the dock. 2 to 4 characters.",
  timeZone: "Time zone",
  currency: "Currency",
  chooseCurrency: "Choose a currency",
  continue: "Continue",
  back: "Back",
  createOrganisation: "Create organisation and site",
  creating: (organisation: string) => `Creating ${organisation}…`,
  setUp: (organisation: string, site: string) =>
    `${organisation} and ${site} are set up.`,

  joinTitle: (organisation: string) => `Join ${organisation} on Hum`,
  yourName: "Your name",
  setPasswordAndJoin: "Set password and join",
  notInvitee: (firstName: string) =>
    `Not ${firstName}? Ask your admin to check the invite.`,
  resetTitle: "Set a new password",
  resetHelp:
    "This reset link works once, for 24 hours. Your old password stops working when you save.",
  newPassword: "New password",
  savePasswordAndSignIn: "Save password and sign in",
  notResetHolder: (firstName: string) =>
    `Not ${firstName}? Ask your admin to check the link.`,
  savingPassword: "Saving password…",
  inviteBrokenTitle: "This invite link no longer works",
  inviteBrokenBody:
    "Invite links work once, for 7 days. Ask your admin to copy you a new one. If you already set a password, sign in instead.",
  resetBrokenTitle: "This reset link no longer works",
  resetBrokenBody:
    "Reset links work once, for 24 hours. Ask your admin to copy you a new one.",
  goToSignIn: "Go to sign in",
  linkNoConnectionBody:
    "Setting a password needs a connection. Check Wi-Fi or the network, then try again.",
  tryAgain: "Try again",

  noSiteTitle: "You don’t belong to a site yet",
  noSiteBody: "Ask your admin to add you to a site, then sign in again.",
  signedInAs: (email: string) => `Signed in as ${email}`,
  signOut: "Sign out",
  signOutNeedsConnection:
    "Signing out needs a connection. Check Wi-Fi or the network, then try again.",
} as const;

const blank: Partial<Record<SetupField, string>> = {
  "organisation.name": "Enter the organisation name.",
  "admin.name": "Enter your name.",
  "admin.email": "Enter your email.",
  "admin.password": "Enter a password.",
  "site.name": "Enter the site name.",
  "site.code": "Enter a short code.",
  "site.time_zone": "Choose a time zone from the list.",
  "site.currency": "Choose a currency.",
};

const problems: Partial<Record<SetupProblem, string>> = {
  too_long: "Use 200 characters or fewer.",
  bad_email: "Enter a full email address, with an @.",
  password_too_short: "Use at least 12 characters.",
  password_too_long: "Use 1,000 characters or fewer.",
  password_leaked:
    "This password is on a list of leaked passwords, so anyone could guess it. Choose a different one.",
  bad_code: "Use 2–4 letters, numbers or hyphens.",
  bad_time_zone: "Choose a time zone from the list.",
  bad_currency: "Choose a currency.",
  bad_units: "Choose US or metric.",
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
  const finish = "Set a password to finish.";
  const [first, ...rest] = first_site?.roles ?? [];
  if (!added_by || !first_site || !first) return finish;
  const roles = rest.length
    ? `${[first, ...rest.slice(0, -1)].join(", ")} and ${rest.at(-1)}`
    : first;
  const article = /^[AEIOU]/.test(roles) ? "an" : "a";
  return `${added_by} added you as ${article} ${roles} at ${first_site.name}. ${finish}`;
}
