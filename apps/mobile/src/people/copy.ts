/**
 * Every word the People & roles screens show (#66, the #51 artboards). The
 * phone has no clipboard, so where the artboards say Copy it shares the link:
 * the system share sheet holds Copy.
 */

export const peopleScreen = {
  title: "People & roles",
  back: "Back",
  addPerson: "Add person",
  filter: "Filter name or email",
  clearFilter: "Clear filter",
  loading: "Loading people",
  you: "(you)",
  invited: "Invited",
  everySite: "Every site",
  accessEnded: "Access ended",
  linkExpired: "Link expired",
  noMatch: (query: string) => `No one matches “${query}”.`,
};

export const noConnection = {
  title: "No connection",
  body: "People and roles change only with a connection.",
  saved: (time: string) =>
    `People and roles change only with a connection. You’re seeing what this phone saved at ${time}.`,
};

export const loadError = {
  title: "Showing what this phone saved",
  body: (time: string) =>
    `Saved at ${time}. People and roles can’t be changed until the latest list loads.`,
  snackbar: "Couldn’t load the latest people",
  nothingSaved: "Couldn’t load people.",
  action: "Try again",
};

export const personScreen = {
  title: "Person",
  back: "Back",
  active: "Active",
  companyRole: "Company-level role",
  companyApplies: "Applies at every site",
  none: "None",
  noCompanyRole: "Roles apply only at the sites below",
  rolesBySite: "Roles by site",
  moreThanOne: "More than one is fine",
  inherited: (role: string) => `${role} · company`,
  signIn: "Sign-in and access",
  shareInvite: "Share invite link",
  shareReset: "Share reset link",
  shared: "Shared",
  endAccess: "End access",
  locked: {
    badge: "Locked",
    title: (time: string) => `Sign-in locked until ${time}`,
    body: (time: string) =>
      `Too many wrong passwords. It unlocks by itself at ${time}.`,
    unlock: "Unlock now",
    sooner: (first: string) =>
      `An Admin for all of ${first}’s sites can unlock it sooner.`,
    onlyAdmin: (first: string) =>
      `Only an Admin for all of ${first}’s sites can share ${first} a reset link, unlock sign-in or end access.`,
    offline:
      "Unlocking, reset links and ending access come back when this phone reconnects.",
    unlocked: (first: string) => `${first} can sign in again.`,
  },
  inviteExpired: {
    title: (first: string, date: string) =>
      `${first}’s invite link expired on ${date}`,
    body: (first: string) =>
      `${first} hasn’t set a password yet. Invite links work once, for 7 days. Share a new link with ${first} yourself. The old link stops working.`,
    action: "Share new invite link",
    help: "The new link works once, for 7 days.",
  },
  ended: {
    title: (date: string) => `Access ended ${date}`,
    body: (first: string, by: string | null) =>
      `${by ? `${by} ended it. ` : ""}${first}’s work orders, readings and history stay in Hum.`,
    rolesHad: (first: string) => `Roles ${first} had`,
    restoredWith: "Restored with access",
    restore: "Restore access",
    restoreHelp: (first: string) =>
      `${first} sets a new password from a reset link you share next`,
  },
};

export const endAccess = {
  title: (name: string) => `End ${name}’s access?`,
  body: (first: string) =>
    `${first} is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. ${first}’s work and history stay.`,
  rolesThatEnd: "Roles that end",
  confirm: "End access",
  keep: "Keep access",
};

export const addPerson = {
  title: "Add person",
  cancel: "Cancel",
  close: "Close",
  name: "Full name",
  email: "Email",
  site: "Site",
  rolesAt: (site: string) => `Roles at ${site}`,
  pickOneOrMore: "Pick one or more",
  anotherSite: "Give a role at another site",
  removeSite: "Remove this site",
  giveCompanyRole: "Give a company-level role",
  companyRole: "Company-level role",
  companyApplies: "Applies at every site",
  removeCompanyRole: "Remove company-level role",
  helper: (first: string) =>
    first
      ? `You share an invite link with ${first} next`
      : "You share an invite link next",
  problems: {
    nameBlank: "Enter their full name.",
    emailBlank: "Enter their email.",
    noRole: "Pick at least one role.",
    duplicateSite: "Give each site its roles once.",
    emailTaken: (organisation: string) =>
      `This email belongs to someone in ${organisation}.`,
    failed: "Hum couldn’t add this person. Try again.",
  },
  taken: {
    title: (name: string) => `This email belongs to ${name}`,
    ended: (roles: string, date: string) => `${roles} · Access ended ${date}`,
    body: (organisation: string, first: string) =>
      `One email is one person at ${organisation}. Restore ${first}’s access instead of adding a second person. ${first}’s work and history are still here.`,
    rolesHad: (first: string) => `Roles ${first} had`,
    restore: (first: string) => `Restore ${first}’s access`,
    restoreHelp: (first: string) => `${first} comes back with the same roles`,
    here: (name: string) => `${name} is already here`,
    open: (first: string) => `Open ${first}’s page`,
  },
};

export const linkStep = {
  addedTitle: "Person added",
  done: "Done",
  close: "Close",
  added: (name: string) => `${name} is added`,
  restored: (name: string) => `${name}’s access is restored`,
  rolesAt: (roles: string, site: string) => `${roles} at ${site}`,
  everySite: (role: string) => `${role} at every site`,
  invited: "Invited",
  invite: {
    card: (first: string) => `Send ${first} this invite link`,
    body: (first: string) =>
      `Send it yourself by message or email. ${first} opens it, sets a password and signs in.`,
    help: "The link works once, for 7 days. Hum emails invites itself once this site has a mail service set up.",
    share: "Share invite link",
  },
  reset: {
    card: (first: string) => `Send ${first} this reset link`,
    body: (first: string) =>
      `Send it yourself by message or email. ${first} opens it, sets a new password and signs in.`,
    help: "The link works once, for 24 hours.",
    share: "Share reset link",
  },
  shared: "Shared",
  addAnother: "Add another person",
  shareTitle: (organisation: string) => `Join ${organisation} on Hum`,
};

/** The actions in `Your roles at <Site> no longer let you <action>.` */
export const refusedAction = {
  open: "open People & roles",
  add: "add people",
  link: "share a link for this person",
  end: "end this person’s access",
  restore: "restore this person’s access",
  unlock: "unlock this person’s sign-in",
  roles: "change this person’s roles",
};

export const roleSheet = {
  changeAt: (site: string) => `Change roles at ${site}`,
  changeCompany: "Change company-level role",
  giveAt: (site: string) => `Give a role at ${site}`,
  save: "Save",
  removeSiteRoles: "Remove site roles",
  companyRoleStillApplies: "The company-level role still applies at this site.",
  staleRoles:
    "Someone changed these roles while the editor was open. Review the current roles before saving again.",
  changed: (first: string) => `${first}’s roles changed`,
  lastAdmin:
    "Hum needs at least one company-level Admin. Give someone else Admin first.",
};
