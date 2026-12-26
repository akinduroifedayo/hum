import { t } from "@hum/i18n/web";
import type { AgentKind } from "@hum/session";

/**
 * Every word outside agents and integrations show in People (DESIGN.md "Outside agents:
 * proposals and agent settings", #554). A key works for the API and the MCP
 * server (#574); the grant and read-only words are the session's
 * (`agentGrantCopy`, #573).
 */
export const agentsCopy = {
  programs: t("web.agents-copy.agentsCopy.programs"),
  programsTab: t("web.agents-copy.agentsCopy.programsTab"),
  agentCount: (count: number) =>
    t("web.agents-copy.agentsCopy.agentCount", { count }),
  integrationCount: (count: number) =>
    t("web.agents-copy.agentsCopy.integrationCount", { count }),
  badge: t("web.agents-copy.agentsCopy.badge"),
  integrationBadge: t("web.agents-copy.agentsCopy.integrationBadge"),
  serviceAccount: t("web.agents-copy.agentsCopy.serviceAccount"),
  actsFor: (name: string) => t("web.agents-copy.agentsCopy.actsFor", { name }),
  keyRevoked: t("web.agents-copy.agentsCopy.keyRevoked"),
  actsForEnded: (name: string, day: string) =>
    t("web.agents-copy.agentsCopy.actsForEnded", { name, day }),
  keyOff: (count: number) => t("web.agents-copy.agentsCopy.keyOff", { count }),
  offUntil: (first: string) =>
    t("web.agents-copy.agentsCopy.offUntil", { first }),
  issueOnceRestored: (first: string) =>
    t("web.agents-copy.agentsCopy.issueOnceRestored", { first }),
  noKey: t("web.agents-copy.agentsCopy.noKey"),
  ending: (last: string) => t("web.agents-copy.agentsCopy.ending", { last }),

  emptyTitle: t("web.agents-copy.agentsCopy.emptyTitleV2"),
  emptyBody: t("web.agents-copy.agentsCopy.emptyBodyV2"),

  addProgram: t("web.agents-copy.agentsCopy.addProgram"),
  addTitle: t("web.agents-copy.agentsCopy.addTitle"),
  whatIsIt: t("web.agents-copy.agentsCopy.whatIsIt"),
  whatIsItHelp: t("web.agents-copy.agentsCopy.whatIsItHelp"),
  kindHelp: {
    agent: t("web.agents-copy.agentsCopy.kindHelp.agent"),
    integration: t("web.agents-copy.agentsCopy.kindHelp.integration"),
  },
  kindBlank: t("web.agents-copy.agentsCopy.kindBlank"),
  markHelp: t("web.agents-copy.agentsCopy.markHelp"),
  addAndIssue: {
    none: t("web.agents-copy.agentsCopy.addAndIssueKey"),
    agent: t("web.agents-copy.agentsCopy.addAndIssue"),
    integration: t("web.agents-copy.agentsCopy.addIntegrationAndIssue"),
  },
  notAdded: (name: string) =>
    t("web.agents-copy.agentsCopy.notAdded", { name }),
  name: t("web.agents-copy.agentsCopy.name"),
  actsForLabel: t("web.agents-copy.agentsCopy.actsForLabel"),
  nobody: t("web.agents-copy.agentsCopy.nobodyV2"),
  roles: t("web.agents-copy.agentsCopy.roles"),
  nameBlank: t("web.agents-copy.agentsCopy.nameBlankV2"),
  actsForInvalid: t("web.agents-copy.agentsCopy.actsForInvalid"),

  addedBy: (name: string, day: string) =>
    t("web.agents-copy.agentsCopy.addedBy", { name, day }),
  addedOn: (day: string) => t("web.agents-copy.agentsCopy.addedOn", { day }),
  key: t("web.agents-copy.agentsCopy.key"),
  keyEndingIn: t("web.agents-copy.agentsCopy.keyEndingIn"),
  issuedBy: (day: string, name: string) =>
    t("web.agents-copy.agentsCopy.issuedBy", { day, name }),
  issuedOn: (day: string) => t("web.agents-copy.agentsCopy.issuedOn", { day }),
  noExpiry: t("web.agents-copy.agentsCopy.noExpiry"),
  worksForApi: t("web.agents-copy.agentsCopy.worksForApiV2"),
  lastUsed: (time: string) =>
    t("web.agents-copy.agentsCopy.lastUsed", { time }),
  notUsedYet: t("web.agents-copy.agentsCopy.notUsedYet"),
  revokeKey: t("web.agents-copy.agentsCopy.revokeKey"),
  issueNewKey: t("web.agents-copy.agentsCopy.issueNewKey"),
  revokedBy: (name: string, time: string) =>
    t("web.agents-copy.agentsCopy.revokedBy", { name, time }),
  revokedAt: (time: string) =>
    t("web.agents-copy.agentsCopy.revokedAt", { time }),

  onceTitle: (name: string) =>
    t("web.agents-copy.agentsCopy.onceTitle", { name }),
  onceHelp: t("web.agents-copy.agentsCopy.onceHelpV2"),
  copy: t("web.agents-copy.agentsCopy.copy"),

  revokeTitle: (name: string) =>
    t("web.agents-copy.agentsCopy.revokeTitle", { name }),
  revokeBody: t("web.agents-copy.agentsCopy.revokeBodyV2"),
  keepKey: t("web.agents-copy.agentsCopy.keepKey"),

  lastActivity: t("web.agents-copy.agentsCopy.lastActivity"),
  keyLastUsed: t("web.agents-copy.agentsCopy.keyLastUsed"),

  otherSites: (count: number) =>
    t("web.agents-copy.agentsCopy.otherSites", { count }),
  onlyAdminAt: (sites: string, name: string) =>
    t("web.agents-copy.agentsCopy.onlyAdminAtSettings", { sites, name }),
  onlyCompanyAdmin: (name: string) =>
    t("web.agents-copy.agentsCopy.onlyCompanyAdminSettings", { name }),
  youreAdminAt: (sites: string) =>
    t("web.agents-copy.agentsCopy.youreAdminAt", { sites }),

  readOnlyOn: t("web.agents-copy.agentsCopy.readOnlyOn"),
  readOnlyOff: t("web.agents-copy.agentsCopy.readOnlyOff"),
  neverGranted: t("web.agents-copy.agentsCopy.neverGranted"),
  neverGrantedHelp: t("web.agents-copy.agentsCopy.neverGrantedHelp"),
  refusedGrants: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("web.agents-copy.agentsCopy.refusedGrantsIntegration")
      : t("web.agents-copy.agentsCopy.refusedGrants"),
  refusedReadOnly: (kind: AgentKind | undefined) =>
    kind === "integration"
      ? t("web.agents-copy.agentsCopy.refusedReadOnlyIntegration")
      : t("web.agents-copy.agentsCopy.refusedReadOnly"),
} as const;
