import { t } from "@hum/i18n/mobile";
import type { AgentKind } from "@hum/session";

/**
 * Every word the phone shows for outside agents (#571, #573, DESIGN *Outside
 * agents: proposals and agent settings*). Phones never add an agent, issue
 * a key or set a grant, so none of those words are here. The read-only and
 * Last activity words are shared with web, in `agentGrantCopy`.
 */

export const kindFilter = {
  programs: t("mobile.agents.copy.kindFilter.programs"),
};

export const agentRow = {
  badge: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("mobile.agents.copy.agentRow.integrationBadge")
      : t("mobile.agents.copy.agentRow.badge"),
  serviceAccount: t("mobile.agents.copy.agentRow.serviceAccount"),
  actsFor: (name: string) => t("mobile.agents.copy.agentRow.actsFor", { name }),
  keyRevoked: t("mobile.agents.copy.agentRow.keyRevoked"),
  actsForEnded: (name: string, day: string) =>
    t("mobile.agents.copy.agentRow.actsForEnded", { name, day }),
  keyOff: (count: number) => t("mobile.agents.copy.agentRow.keyOff", { count }),
  keyEnding: (lastFour: string) =>
    t("mobile.agents.copy.agentRow.keyEnding", { lastFour }),
  noKey: t("mobile.agents.copy.agentRow.noKey"),
  everySite: (role: string) =>
    t("mobile.agents.copy.agentRow.everySite", { role }),
};

export const agentsEmpty = {
  title: t("mobile.agents.copy.agentsEmpty.titleV2"),
  body: t("mobile.agents.copy.agentsEmpty.bodyV2"),
  web: t("mobile.agents.copy.agentsEmpty.webV2"),
};

export const agentScreen = {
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
  offUntil: (first: string) =>
    t("mobile.agents.copy.agentScreen.offUntil", { first }),
  revoke: t("mobile.agents.copy.agentScreen.revoke"),
  revoked: (time: string) =>
    t("mobile.agents.copy.agentScreen.revoked", { time }),
  revokedBy: (name: string, time: string) =>
    t("mobile.agents.copy.agentScreen.revokedBy", { name, time }),
  lastActivity: t("mobile.agents.copy.agentScreen.lastActivity"),
  keyLastUsed: t("mobile.agents.copy.agentScreen.keyLastUsed"),
  /** The #151 web-only guard: grants are never set on phones. */
  webOnly: t("mobile.agents.copy.agentScreen.webOnlyGrantsV2"),
};

export const onlyAdmin = {
  sites: (sites: string, name: string) =>
    t("mobile.agents.copy.onlyAdmin.sites", { sites, name }),
  company: (name: string) =>
    t("mobile.agents.copy.onlyAdmin.company", { name }),
  /** The same line once the server sends read-only (#573). */
  sitesReadOnly: (sites: string, name: string) =>
    t("mobile.agents.copy.onlyAdmin.sitesReadOnly", { sites, name }),
  companyReadOnly: (name: string) =>
    t("mobile.agents.copy.onlyAdmin.companyReadOnly", { name }),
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
  refused: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("mobile.agents.copy.revokeKey.refusedIntegration")
      : t("mobile.agents.copy.revokeKey.refused"),
};

export const readOnly = {
  /** For "Your roles at <site> no longer let you …". */
  refused: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("mobile.agents.copy.readOnly.refusedIntegration")
      : t("mobile.agents.copy.readOnly.refused"),
  failed: t("mobile.agents.copy.readOnly.failed"),
};
