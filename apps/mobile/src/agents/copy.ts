import { t } from "@hum/i18n/mobile";

/**
 * Every word the phone shows for outside agents (#571, DESIGN *Outside
 * agents: proposals and agent settings*). Phones never add an agent or issue
 * a key, so none of those words are here.
 */

export const kindFilter = {
  label: t("mobile.agents.copy.kindFilter.label"),
  people: t("mobile.agents.copy.kindFilter.people"),
  agents: t("mobile.agents.copy.kindFilter.agents"),
};

export const agentRow = {
  badge: t("mobile.agents.copy.agentRow.badge"),
  serviceAccount: t("mobile.agents.copy.agentRow.serviceAccount"),
  actsFor: (name: string) => t("mobile.agents.copy.agentRow.actsFor", { name }),
  keyRevoked: t("mobile.agents.copy.agentRow.keyRevoked"),
  keyEnding: (lastFour: string) =>
    t("mobile.agents.copy.agentRow.keyEnding", { lastFour }),
  noKey: t("mobile.agents.copy.agentRow.noKey"),
  everySite: (role: string) =>
    t("mobile.agents.copy.agentRow.everySite", { role }),
};

export const agentsEmpty = {
  title: t("mobile.agents.copy.agentsEmpty.title"),
  body: t("mobile.agents.copy.agentsEmpty.body"),
  web: t("mobile.agents.copy.agentsEmpty.web"),
};

export const agentScreen = {
  title: t("mobile.agents.copy.agentScreen.title"),
  loading: t("mobile.agents.copy.agentScreen.loading"),
  loadFailed: t("mobile.agents.copy.agentScreen.loadFailed"),
  roles: t("mobile.agents.copy.agentScreen.roles"),
  key: t("mobile.agents.copy.agentScreen.key"),
  keyEndingIn: t("mobile.agents.copy.agentScreen.keyEndingIn"),
  issued: (day: string) => t("mobile.agents.copy.agentScreen.issued", { day }),
  issuedBy: (day: string, name: string) =>
    t("mobile.agents.copy.agentScreen.issuedBy", { day, name }),
  noExpiry: t("mobile.agents.copy.agentScreen.noExpiry"),
  worksFor: t("mobile.agents.copy.agentScreen.worksForV2"),
  lastUsed: (time: string) =>
    t("mobile.agents.copy.agentScreen.lastUsed", { time }),
  notUsedYet: t("mobile.agents.copy.agentScreen.notUsedYet"),
  revoke: t("mobile.agents.copy.agentScreen.revoke"),
  revoked: (time: string) =>
    t("mobile.agents.copy.agentScreen.revoked", { time }),
  revokedBy: (name: string, time: string) =>
    t("mobile.agents.copy.agentScreen.revokedBy", { name, time }),
  lastActivity: t("mobile.agents.copy.agentScreen.lastActivity"),
  keyLastUsed: t("mobile.agents.copy.agentScreen.keyLastUsed"),
  /** The #151 web-only guard, without grants: this slice has none. */
  webOnly: t("mobile.agents.copy.agentScreen.webOnly"),
};

export const onlyAdmin = {
  sites: (sites: string, name: string) =>
    t("mobile.agents.copy.onlyAdmin.sites", { sites, name }),
  company: (name: string) =>
    t("mobile.agents.copy.onlyAdmin.company", { name }),
  hiddenOne: t("mobile.agents.copy.onlyAdmin.hiddenOne"),
  hiddenMany: (count: number) =>
    t("mobile.agents.copy.onlyAdmin.hiddenMany", { count }),
  yours: (sites: string) => t("mobile.agents.copy.onlyAdmin.yours", { sites }),
  listTwo: (first: string, last: string) =>
    t("mobile.agents.copy.onlyAdmin.listTwo", { first, last }),
  listMany: (rest: string, last: string) =>
    t("mobile.agents.copy.onlyAdmin.listMany", { rest, last }),
};

export const revokeKey = {
  title: (name: string) => t("mobile.agents.copy.revokeKey.title", { name }),
  body: t("mobile.agents.copy.revokeKey.bodyV2"),
  keep: t("mobile.agents.copy.revokeKey.keep"),
  revoke: t("mobile.agents.copy.revokeKey.revoke"),
  /** For "Your roles at <site> no longer let you …". */
  refused: t("mobile.agents.copy.revokeKey.refused"),
};
