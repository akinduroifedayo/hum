import { t } from "@hum/i18n/web";
import type { AiSetupMode } from "@hum/session";

export const aiCopy = {
  ai: t("web.ai-copy.aiCopy.ai"),
  settings: t("web.ai-copy.aiCopy.settings"),
  providerSetup: t("web.ai-copy.aiCopy.providerSetup"),
  providerSetupRow: t("web.ai-copy.aiCopy.providerSetupRow"),
  noTraining: t("web.ai-copy.aiCopy.noTraining"),
  onTitle: t("web.ai-copy.aiCopy.onTitle"),
  offTitle: t("web.ai-copy.aiCopy.offTitle"),
  unavailableTitle: t("web.ai-copy.aiCopy.unavailableTitle"),
  setUpAgainTitle: t("web.ai-copy.aiCopy.setUpAgainTitle"),
  atSite: t("web.ai-copy.aiCopy.atSite"),
  provider: t("web.ai-copy.aiCopy.provider"),
  providerGroup: t("web.ai-copy.aiCopy.providerGroup"),
  providerOptions: t("web.ai-copy.aiCopy.providerOptions"),
  siteChanged: (on: boolean) =>
    t("web.ai-copy.aiCopy.siteChanged.3", {
      value: on
        ? t("web.ai-copy.aiCopy.siteChanged")
        : t("web.ai-copy.aiCopy.siteChanged.2"),
    }),
  features: t("web.ai-copy.aiCopy.features"),
  featureSaved: (feature: string, on: boolean) =>
    t("web.ai-copy.aiCopy.featureSaved.3", {
      feature,
      value: on
        ? t("web.ai-copy.aiCopy.featureSaved")
        : t("web.ai-copy.aiCopy.featureSaved.2"),
    }),
  useFeature: {
    structured_close_out: t(
      "web.ai-copy.aiCopy.useFeature.structured_close_out",
    ),
    ask_hum: t("web.ai-copy.aiCopy.useFeature.ask_hum"),
    triage_suggestions: t("web.ai-copy.aiCopy.useFeature.triage_suggestions"),
    pm_drafts: t("web.ai-copy.aiCopy.useFeature.pm_drafts"),
    pm_interval_proposals: t(
      "web.ai-copy.aiCopy.useFeature.pm_interval_proposals",
    ),
    week_drafts: t("web.ai-copy.aiCopy.useFeature.week_drafts"),
    purchase_suggestions: t(
      "web.ai-copy.aiCopy.useFeature.purchase_suggestions",
    ),
    nameplate_reading: t("web.ai-copy.aiCopy.useFeature.nameplate_reading"),
    import_matching: t("web.ai-copy.aiCopy.useFeature.import_matching"),
    report_drafts: t("web.ai-copy.aiCopy.useFeature.report_drafts"),
    similar_fixes: t("web.ai-copy.aiCopy.useFeature.similar_fixes"),
    rule_drafts: t("web.ai-copy.aiCopy.useFeature.rule_drafts"),
    first_week_suggestions: t(
      "web.ai-copy.aiCopy.useFeature.first_week_suggestions",
    ),
    approver_brief: t("web.ai-copy.aiCopy.useFeature.approver_brief"),
  },
  dataSent: (provider: string) =>
    t("web.ai-copy.aiCopy.dataSent", { provider }),
  saveFeature: t("web.ai-copy.aiCopy.saveFeature"),
  proposalNote: t("web.ai-copy.aiCopy.proposalNote"),
  loading: t("web.ai-copy.aiCopy.loading"),
  loadFailed: t("web.ai-copy.aiCopy.loadFailed"),
  loadOfflineBody: t("web.ai-copy.aiCopy.loadOfflineBody"),
  tryAgain: t("web.ai-copy.aiCopy.tryAgain"),
  noConnection: t("web.ai-copy.aiCopy.noConnection"),
  offlineBody: t("web.ai-copy.aiCopy.offlineBody"),
  serverError: t("web.ai-copy.aiCopy.serverError"),
  refusedTitle: t("web.ai-copy.aiCopy.refusedTitle"),
  refusedBody: (site: string) => t("web.ai-copy.aiCopy.refusedBody", { site }),
  staleBody: t("web.ai-copy.aiCopy.staleBody"),
  dataFollows: t("web.ai-copy.aiCopy.dataFollows"),
  dataFollowsBody: t("web.ai-copy.aiCopy.dataFollowsBody"),
  modes: t("web.ai-copy.aiCopy.modes"),
  selected: t("web.ai-copy.aiCopy.selected"),
  setUp: t("web.ai-copy.aiCopy.setUp"),
  selfHostOnly: t("web.ai-copy.aiCopy.selfHostOnly"),
  cloudOnly: t("web.ai-copy.aiCopy.cloudOnly"),
  modeDetail: {
    on: t("web.ai-copy.aiCopy.modeDetail.on"),
    own_key: t("web.ai-copy.aiCopy.modeDetail.own_key"),
    own_agent: t("web.ai-copy.aiCopy.modeDetail.own_agent"),
    local: t("web.ai-copy.aiCopy.modeDetail.local"),
    off: t("web.ai-copy.aiCopy.modeDetail.off"),
  },
  save: t("web.ai-copy.aiCopy.save"),
  checking: t("web.ai-copy.aiCopy.checking"),
  cancel: t("web.ai-copy.aiCopy.cancel"),
  modeInUse: (mode: string) => t("web.ai.setup.modeInUse", { mode }),
  onlyAdmin: t("web.ai.features.onlyAdmin"),
  saved: (mode: string, site: string) =>
    t("web.ai-copy.aiCopy.saved", { mode, site }),
  show: t("web.ai-copy.aiCopy.show"),
  choose: t("web.ai-copy.aiCopy.choose"),
  onlyNoTraining: t("web.ai-copy.aiCopy.onlyNoTraining"),
  replace: t("web.ai-copy.aiCopy.replace"),
  fields: {
    own_key: {
      profile: t("web.ai-copy.aiCopy.fields.own_key.profile"),
      secret: t("web.ai-copy.aiCopy.fields.own_key.secret"),
    },
    own_agent: {
      profile: t("web.ai-copy.aiCopy.fields.own_agent.profile"),
      secret: t("web.ai-copy.aiCopy.fields.own_agent.secret"),
    },
    local: {
      profile: t("web.ai-copy.aiCopy.fields.local.profile"),
      secret: t("web.ai-copy.aiCopy.fields.local.secret"),
    },
  } satisfies Record<AiSetupMode, { profile: string; secret: string }>,
  secretHelp: {
    own_key: t("web.ai-copy.aiCopy.secretHelp.own_key"),
    own_agent: t("web.ai-copy.aiCopy.secretHelp.own_agent"),
    local: t("web.ai-copy.aiCopy.secretHelp.local"),
  } satisfies Record<AiSetupMode, string>,
  savedSecret: {
    own_key: t("web.ai-copy.aiCopy.savedSecret.own_key"),
    own_agent: t("web.ai-copy.aiCopy.savedSecret.own_agent"),
    local: t("web.ai-copy.aiCopy.savedSecret.local"),
  } satisfies Record<AiSetupMode, string>,
  savedSecretShort: {
    own_key: t("web.ai-copy.aiCopy.savedSecretShort.own_key"),
    own_agent: t("web.ai-copy.aiCopy.savedSecretShort.own_agent"),
    local: t("web.ai-copy.aiCopy.savedSecretShort.local"),
  } satisfies Record<AiSetupMode, string>,
  empty: {
    own_key: t("web.ai-copy.aiCopy.empty.own_key"),
    own_agent: t("web.ai-copy.aiCopy.empty.own_agent"),
    local: t("web.ai-copy.aiCopy.empty.local"),
  } satisfies Record<AiSetupMode, string>,
  chooseProfile: {
    own_key: t("web.ai-copy.aiCopy.chooseProfile.own_key"),
    own_agent: t("web.ai-copy.aiCopy.chooseProfile.own_agent"),
    local: t("web.ai-copy.aiCopy.chooseProfile.local"),
  } satisfies Record<AiSetupMode, string>,
  enterSecret: {
    own_key: t("web.ai-copy.aiCopy.enterSecret.own_key"),
    own_agent: t("web.ai-copy.aiCopy.enterSecret.own_agent"),
    local: t("web.ai-copy.aiCopy.enterSecret.local"),
  } satisfies Record<AiSetupMode, string>,
  secretTooLong: t("web.ai-copy.aiCopy.secretTooLong"),
  checkFailed: {
    own_key: (p: string) => t("web.ai-copy.aiCopy.checkFailed.own_key", { p }),
    own_agent: (p: string) =>
      t("web.ai-copy.aiCopy.checkFailed.own_agent", { p }),
    local: (p: string) => t("web.ai-copy.aiCopy.checkFailed.local", { p }),
  } satisfies Record<AiSetupMode, (provider: string) => string>,
  back: t("web.ai-copy.aiCopy.back"),

  // Recordings and language (#165, AI rule 9). Shown with AI on or off:
  // voice notes are kept under the retention rule either way.
  recordings: t("web.ai.recordings.heading"),
  retention: t("web.ai.recordings.retention"),
  retentionDetail: t("web.ai.recordings.retentionDetail"),
  keep: {
    days: t("web.ai.recordings.keepForSetTime"),
    forever: t("web.ai.recordings.keepForever"),
    until_confirmed: t("web.ai.recordings.keepUntilConfirmed"),
  },
  days: t("web.ai.recordings.days"),
  daysHelp: (max: number) => t("web.ai.recordings.daysHelp", { max }),
  language: t("web.ai.recordings.language"),
  languageHelp: t("web.ai.recordings.languageHelp"),
  saveRecordings: t("web.ai.recordings.save"),
  saving: t("web.ai.recordings.saving"),
  discard: t("web.settings.foot.discard"),
  recordingsSaved: (site: string) => t("web.ai.recordings.saved", { site }),
  recordingsFailed: t("web.ai.recordings.loadFailed"),
} as const;
