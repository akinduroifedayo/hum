import { t } from "@hum/i18n/web";
import type { PushMode } from "./push-mode-api.ts";

export const pushModeCopy = {
  title: t("web.pushMode.title"),
  selfHosted: t("web.pushMode.selfHosted"),
  modes: {
    fetch: {
      title: t("web.pushMode.fetch.title"),
      body: t("web.pushMode.fetch.body"),
    },
    sealed: {
      title: t("web.pushMode.sealed.title"),
      body: t("web.pushMode.sealed.body"),
    },
    off: {
      title: t("web.pushMode.off.title"),
      body: t("web.pushMode.off.body"),
    },
  } satisfies Record<PushMode, { title: string; body: string }>,
  scope: t("web.pushMode.scope"),
  relayNote: t("web.pushMode.relayNote"),
  noConnection: t("web.pushMode.noConnection"),
  saving: t("web.pushMode.saving"),
  loadFailed: t("web.pushMode.loadFailed"),
  tryAgain: t("web.pushMode.tryAgain"),
  saveFailed: t("web.pushMode.saveFailed"),
  done: {
    fetch: t("web.pushMode.done.fetch"),
    sealed: t("web.pushMode.done.sealed"),
    off: t("web.pushMode.done.off"),
  } satisfies Record<PushMode, string>,
  offTitle: t("web.pushMode.offTitle"),
  offBody: t("web.pushMode.offBody"),
  keep: t("web.pushMode.keep"),
  turnOff: t("web.pushMode.turnOff"),
  turningOff: t("web.pushMode.turningOff"),
};
