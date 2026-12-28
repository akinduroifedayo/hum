import { t } from "@hum/i18n/mobile";

// Manage › AI settings on the phone (#407): the web page's words (#164,
// #165), plus `webOnly` for provider setup, which stays on the web.
export const aiCopy = {
  title: t("mobile.ai.title"),
  manage: t("mobile.ai.manage"),
  back: t("mobile.ai.back"),
  onTitle: t("mobile.ai.onTitle"),
  offTitle: t("mobile.ai.offTitle"),
  unavailableTitle: t("mobile.ai.unavailableTitle"),
  setUpAgainTitle: t("mobile.ai.setUpAgainTitle"),
  tryAgain: t("mobile.ai.tryAgain"),
  providerGroup: t("mobile.ai.providerGroup"),
  atSite: t("mobile.ai.atSite"),
  provider: t("mobile.ai.provider"),
  noTraining: t("mobile.ai.noTraining"),
  webOnly: t("mobile.ai.webOnly"),
  features: t("mobile.ai.features"),
  siteChanged: (on: boolean) =>
    t("mobile.ai.siteChanged", {
      value: on ? t("mobile.ai.turnedOn") : t("mobile.ai.turnedOff"),
    }),
  featureSaved: (feature: string, on: boolean) =>
    t("mobile.ai.featureSaved", {
      feature,
      value: on ? t("mobile.ai.turnedOn") : t("mobile.ai.turnedOff"),
    }),
  loading: t("mobile.ai.loading"),
  loadFailed: t("mobile.ai.loadFailed"),
  offlineBody: t("mobile.ai.offlineBody"),
  offlineLoad: t("mobile.ai.offlineLoad"),
  serverError: t("mobile.ai.serverError"),
  refusedTitle: t("mobile.ai.refusedTitle"),
  refusedBody: (site: string) => t("mobile.ai.refusedBody", { site }),
  staleBody: t("mobile.ai.staleBody"),
  retention: t("mobile.ai.recordings.retention"),
  retentionDetail: t("mobile.ai.recordings.retentionDetail"),
  keep: {
    days: t("mobile.ai.recordings.keepForSetTime"),
    forever: t("mobile.ai.recordings.keepForever"),
    until_confirmed: t("mobile.ai.recordings.keepUntilConfirmed"),
  },
  days: t("mobile.ai.recordings.days"),
  daysHelp: (max: number) => t("mobile.ai.recordings.daysHelp", { max }),
  language: t("mobile.ai.recordings.language"),
  languageHelp: t("mobile.ai.recordings.languageHelp"),
  save: t("mobile.ai.recordings.save"),
  saving: t("mobile.ai.recordings.saving"),
  recordingsSaved: (site: string) => t("mobile.ai.recordings.saved", { site }),
  recordingsFailed: t("mobile.ai.recordings.loadFailed"),
};
