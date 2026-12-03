import type { PersonField, PersonProblem } from "@hum/session";
import { setupProblemMessage } from "./auth-copy.ts";

/** The actions in `Your roles at <Site> no longer let you <action>.` */
export const refusedAction = {
  open: "add people and give roles",
  roles: "change this person’s roles",
};

/** Every word Settings › People & roles shows (DESIGN.md "People & roles", #51). */
export const peopleCopy = {
  peopleAndRoles: "People & roles",
  filter: "Filter name or email",
  role: "Role:",
  access: "Access:",
  all: "All",
  accessStates: {
    active: "Active",
    invited: "Invited",
    ended: "Access ended",
  },
  you: "(you)",
  everySite: "Every site",
  linkExpired: "Link expired",
  peopleAt: (site: string) => `People at ${site}`,
  noMatches: (query: string) => `No results for “${query}”`,
  noFilterMatches: "No one matches these filters.",
  openPeopleTray: "Open people",
  closePeopleTray: "Close people",
  loading: "Loading people",
  addPerson: "Add person",

  rolesBySite: "Roles by site",
  moreThanOne: "A person can hold more than one role at a site",
  getsAfterPassword: (first: string) =>
    `${first} gets these after setting a password`,
  companyRole: "Company-level role",
  appliesEverywhere: "Applies at every site",
  none: "None",
  inherited: (role: string) => `${role} · company`,
  changeRoles: "Change",
  changeRolesAt: (site: string) => `Change roles at ${site}`,
  changeCompanyRole: "Change company-level role",
  companyRoleAside: "One role, at every site",
  noCompanyRole: "No company-level role",
  saveRoles: "Save roles",
  removeSiteRoles: "Remove site roles",
  companyRoleStillApplies: "The company-level role still applies at this site.",
  staleRoles:
    "Someone changed these roles while the editor was open. Review the current roles before saving again.",
  rolesChanged: (first: string) => `${first}’s roles changed`,
  rolesOffline: "Roles change when this computer reconnects.",
  lastAdmin:
    "Hum needs at least one company-level Admin. Give someone else Admin first.",
  canDoAt: (first: string, site: string) => `What ${first} can do at ${site}`,
  may: "May",
  mayNot: "May not",

  signInAndAccess: "Sign-in and access",
  forgottenPassword: "Forgotten password",
  forgottenHelp: (first: string) =>
    `Copy a reset link and send it to ${first} yourself.`,
  copyResetLink: "Copy reset link",
  endAccess: "End access",
  endActiveHelp: (first: string) =>
    `Signs ${first} out on every device. Work and history stay.`,
  endInvitedHelp: (first: string) =>
    `${first} can’t join with any link. The record and history stay.`,
  accessOffline:
    "Reset links and ending access come back when this computer reconnects.",
  lockedOffline:
    "Unlocking, reset links and ending access come back when this computer reconnects.",
  lockedUntil: (time: string) => `Sign-in locked until ${time}`,
  lockedBody: (time: string) =>
    `Too many wrong passwords. It unlocks by itself at ${time}.`,
  lockedBadge: "Locked",
  unlockNow: "Unlock now",
  unlockSooner: (first: string) =>
    `An Admin for all of ${first}’s sites can unlock it sooner.`,
  onlyAdminForAll: (first: string) =>
    `Only an Admin for all of ${first}’s sites can copy ${first} a reset link, unlock sign-in or end access.`,
  canSignInAgain: (first: string) => `${first} can sign in again.`,
  copied: "Copied",
  copyFailed: "Copy the link below and send it yourself.",

  inviteExpiredTitle: (first: string, day: string) =>
    `${first}’s invite link expired on ${day}`,
  inviteExpiredBody: (first: string) =>
    `${first} hasn’t set a password yet. Invite links work once, for 7 days. Copy a new link and send it to ${first} yourself. The old link stops working.`,
  inviteLiveTitle: (first: string, day: string) =>
    `${first}’s invite link works until ${day}`,
  inviteLiveBody: (first: string) =>
    `${first} hasn’t set a password yet. Copy a new link if the first one is lost, and send it to ${first} yourself. The old link stops working.`,
  copyNewInviteLink: "Copy new invite link",
  newInviteHelp: "The new link works once, for 7 days.",

  endTitle: (name: string) => `End ${name}’s access?`,
  endBody: (first: string) =>
    `${first} is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. ${first}’s work and history stay.`,
  rolesThatEnd: "Roles that end",
  keepAccess: "Keep access",

  accessEndedOn: (day: string) => `Access ended ${day}`,
  endedBy: (by: string, first: string) =>
    `${by} ended it. ${first}’s work orders, readings and history stay in Hum.`,
  endedStays: (first: string) =>
    `${first}’s work orders, readings and history stay in Hum.`,
  rolesHad: (first: string) => `Roles ${first} had`,
  restoredWithAccess: "Restored with access",
  changeAfterRestoring: (first: string) =>
    `You can change ${first}’s roles after restoring.`,
  restoreAccess: "Restore access",
  restoreHelp: (first: string) =>
    `${first} sets a new password from a reset link you copy next`,

  addIntro:
    "You’ll get an invite link to copy and send. They set their own password.",
  fullName: "Full name",
  email: "Email",
  site: "Site",
  rolesAt: (site: string) => `Roles at ${site}`,
  pickOneOrMore: "Pick one or more",
  giveAnotherSite: "Give a role at another site",
  giveCompanyRole: "Give a company-level role",
  pickOne: "Pick one",
  remove: "Remove",
  cancel: "Cancel",
  adding: "Adding…",

  takenTitle: (name: string) => `This email belongs to ${name}`,
  takenEnded: (role: string | null, day: string) =>
    role ? `${role} · Access ended ${day}` : `Access ended ${day}`,
  takenBody: (organisation: string, first: string) =>
    `One email is one person at ${organisation}. Restore ${first}’s access instead of adding a second person. ${first}’s work and history are still here.`,
  restoreThem: (first: string) => `Restore ${first}’s access`,
  sameRoles: (first: string) => `${first} comes back with the same roles`,
  restoring: "Restoring…",
  alreadyHere: (name: string) => `${name} is already here`,
  openPage: (first: string) => `Open ${first}’s page`,
  emailTaken: (organisation: string) =>
    `This email belongs to someone at ${organisation}.`,

  isAdded: (name: string) => `${name} is added`,
  roleAtSite: (roles: string, site: string) => `${roles} at ${site}`,
  roleEverySite: (role: string) => `${role} at every site`,
  sendInvite: (first: string) => `Send ${first} this invite link`,
  sendInviteBody: (first: string) =>
    `Send it yourself by message or email. ${first} opens it, sets a password and signs in.`,
  copyInviteLink: "Copy invite link",
  inviteHelp:
    "The link works once, for 7 days. Hum emails invites itself once this site has a mail service set up.",
  sendReset: (first: string) => `Send ${first} this reset link`,
  sendResetBody: (first: string) =>
    `Send it yourself by message or email. ${first} opens it, sets a new password and signs in.`,
  resetHelp: "The link works once, for 24 hours.",
  addAnother: "Add another person",

  onlyYouTitle: "Only you are here so far",
  onlyYouBody: (site: string) =>
    `Add the people who work at ${site}. You give each person a role at each site, then copy an invite link for them. They open it and set a password.`,
  onlyYouSteps: [
    "Add a person with their name and email",
    "Pick their roles at this site. A person can hold more than one.",
    "Copy the invite link and send it to them yourself",
  ] as const,

  offlineTitle: "No connection",
  offlineSaved: (time: string) =>
    `People and roles change only with a connection. This is what was saved on this computer at ${time}.`,
  offlineChange: "People and roles change only with a connection.",
  loadNoConnection:
    "People need a connection to load. Check Wi-Fi or the network, then try again.",
  tryAgain: "Try again",
  refusedTitle: "Your roles changed",
  refusedBody: (site: string, action: string = refusedAction.open) =>
    `Your roles at ${site} no longer let you ${action}. Nothing was changed. This screen now shows what you can do.`,
  ok: "OK",
} as const;

const blank: Partial<Record<PersonField, string>> = {
  name: "Enter their full name.",
  email: "Enter their email.",
};

const problems: Partial<Record<PersonProblem, string>> = {
  no_role: "Pick at least one role.",
  bad_role: "Pick roles from the list.",
  duplicate_site: "Pick each site once.",
};

/** The message for a problem with one of the add form's fields. */
export function personProblemMessage(
  field: PersonField,
  problem: PersonProblem,
): string {
  if (problem === "blank") return blank[field] ?? "";
  if (problem === "too_long" || problem === "bad_email")
    return setupProblemMessage("admin.email", problem) ?? "";
  return problems[problem] ?? "";
}
