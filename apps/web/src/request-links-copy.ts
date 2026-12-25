import { t } from "@hum/i18n/web";
import type { RequestCode } from "@hum/session";

/** Settings › Request links for an Admin (#151 row, #167). */
export const requestLinksCopy = {
  requestLinks: t("web.request-links-copy.requestLinksCopy.requestLinks"),
  scope: (site: string) =>
    t("web.request-links-copy.requestLinksCopy.scope", { site }),
  requireSignIn: t("web.request-links-copy.requestLinksCopy.requireSignIn"),
  requireSignInDetail: t(
    "web.request-links-copy.requestLinksCopy.requireSignInDetail",
  ),
  limits: t("web.request-links-copy.requestLinksCopy.limits"),
  perCode: t("web.request-links-copy.requestLinksCopy.perCode"),
  perDevice: t("web.request-links-copy.requestLinksCopy.perDevice"),
  photos: t("web.request-links-copy.requestLinksCopy.photos"),
  range: (min: number, max: number) =>
    t("web.request-links-copy.requestLinksCopy.range", { min, max }),
  whole: t("web.request-links-copy.requestLinksCopy.whole"),
  outOfRange: (min: number, max: number) =>
    t("web.request-links-copy.requestLinksCopy.outOfRange", { min, max }),
  wrong: (count: number) =>
    t("web.request-links-copy.requestLinksCopy.wrong", { count }),
  save: t("web.request-links-copy.requestLinksCopy.save"),
  saving: t("web.request-links-copy.requestLinksCopy.saving"),
  discard: t("web.request-links-copy.requestLinksCopy.discard"),
  saved: (site: string) =>
    t("web.request-links-copy.requestLinksCopy.saved", { site }),
  // Turning sign-in off ends the site's Requester roles (#287).
  signInOffTitle: (site: string) =>
    t("web.request-links-copy.requestLinksCopy.signInOffTitle", { site }),
  signInOffBody: (requesters: number) =>
    t("web.request-links-copy.requestLinksCopy.signInOffBody", {
      count: requesters,
      n: requesters.toLocaleString("en-US"),
    }),
  keepSignIn: t("web.request-links-copy.requestLinksCopy.keepSignIn"),
  turnOffSignIn: t("web.request-links-copy.requestLinksCopy.turnOffSignIn"),
  signInOffFailed: t("web.request-links-copy.requestLinksCopy.signInOffFailed"),
  signInOffToast: (site: string, ended: number) =>
    ended === 0
      ? t("web.request-links-copy.requestLinksCopy.noSignInToast", { site })
      : t("web.request-links-copy.requestLinksCopy.signInOffToast", {
          site,
          count: ended,
          n: ended.toLocaleString("en-US"),
        }),
  qrCodes: t("web.request-links-copy.requestLinksCopy.qrCodes"),
  codeCounts: (active: number, paused: number) =>
    t("web.request-links-copy.requestLinksCopy.codeCounts", { active, paused }),
  noCodes: t("web.request-links-copy.requestLinksCopy.noCodes"),
  active: t("web.request-links-copy.requestLinksCopy.active"),
  paused: t("web.request-links-copy.requestLinksCopy.paused"),
  pause: t("web.request-links-copy.requestLinksCopy.pause"),
  resume: t("web.request-links-copy.requestLinksCopy.resume"),
  pauseRow: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.pauseRow", { name: code.name }),
  resumeRow: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.resumeRow", { name: code.name }),
  pauseTitle: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.pauseTitle", {
      name: code.name,
    }),
  pauseBody: t("web.request-links-copy.requestLinksCopy.pauseBody"),
  resumeTitle: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.resumeTitle", {
      name: code.name,
    }),
  resumeBody: t("web.request-links-copy.requestLinksCopy.resumeBody"),
  confirmPause: t("web.request-links-copy.requestLinksCopy.confirmPause"),
  confirmResume: t("web.request-links-copy.requestLinksCopy.confirmResume"),
  cancel: t("web.request-links-copy.requestLinksCopy.cancel"),
  pausedToast: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.pausedToast", {
      name: code.name,
    }),
  resumedToast: (code: RequestCode) =>
    t("web.request-links-copy.requestLinksCopy.resumedToast", {
      name: code.name,
    }),
  leaveTitle: t("web.request-links-copy.requestLinksCopy.leaveTitle"),
  leaveBody: t("web.request-links-copy.requestLinksCopy.leaveBody"),
  keepEditing: t("web.request-links-copy.requestLinksCopy.keepEditing"),
  loading: t("web.request-links-copy.requestLinksCopy.loading"),
  loadFailed: t("web.request-links-copy.requestLinksCopy.loadFailed"),
  loadOfflineBody: t("web.request-links-copy.requestLinksCopy.loadOfflineBody"),
  codesFailedTitle: t(
    "web.request-links-copy.requestLinksCopy.codesFailedTitle",
  ),
  codesOfflineBody: t(
    "web.request-links-copy.requestLinksCopy.codesOfflineBody",
  ),
  offlineBody: t("web.request-links-copy.requestLinksCopy.offlineBody"),
  serverError: t("web.request-links-copy.requestLinksCopy.serverError"),
  refusedTitle: t("web.request-links-copy.requestLinksCopy.refusedTitle"),
  refusedBody: (site: string) =>
    t("web.request-links-copy.requestLinksCopy.refusedBody", { site }),
} as const;
