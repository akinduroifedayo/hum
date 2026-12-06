import type { RequestCode } from "@hum/session";

/** Settings › Request links for an Admin (#151 row, #167). */
export const requestLinksCopy = {
  requestLinks: "Request links",
  scope: (site: string) =>
    `Changes apply to new requests at ${site}. Requests already sent keep going.`,
  requireSignIn: "Require sign-in",
  requireSignInDetail:
    "Only this site’s people can send a request. Anyone else who scans a label is asked to sign in.",
  limits: "Limits",
  perCode: "Requests per QR code an hour",
  perDevice: "Requests per device an hour",
  photos: "Photos per request",
  range: (min: number, max: number) => `${min} to ${max}`,
  whole: "Enter a whole number.",
  outOfRange: (min: number, max: number) =>
    `Enter a number from ${min} to ${max}.`,
  save: "Save changes",
  saving: "Saving…",
  discard: "Discard",
  saved: (site: string) => `Request links saved for ${site}.`,
  qrCodes: "QR codes",
  codeCounts: (active: number, paused: number) =>
    `${active} active · ${paused} paused`,
  noCodes: "No QR codes at this site yet.",
  active: "Active",
  paused: "Paused",
  pause: "Pause",
  resume: "Resume",
  pauseRow: (code: RequestCode) => `Pause ${code.name}`,
  resumeRow: (code: RequestCode) => `Resume ${code.name}`,
  pauseTitle: (code: RequestCode) => `Pause requests from ${code.name}?`,
  pauseBody:
    "People who scan this label can’t send a request until you resume it. The label still opens the record for this site’s people.",
  resumeTitle: (code: RequestCode) => `Resume requests from ${code.name}?`,
  resumeBody:
    "Anyone who scans this label can send a request again, within this site’s limits.",
  confirmPause: "Pause label",
  confirmResume: "Resume label",
  cancel: "Cancel",
  pausedToast: (code: RequestCode) => `Requests from ${code.name} paused.`,
  resumedToast: (code: RequestCode) => `Requests from ${code.name} resumed.`,
  leaveTitle: "Discard unsaved changes?",
  leaveBody: "Your changes to request links aren’t saved.",
  keepEditing: "Keep editing",
  loading: "Loading request links",
  loadFailed: "Couldn’t load request links",
  tryAgain: "Try again",
  noConnection: "No connection",
  offlineBody: "Connect to change request links. You can still read them here.",
  serverError: "Hum couldn’t save that. Try again.",
  refusedTitle: "Your role changed",
  refusedBody: (site: string) =>
    `You no longer manage request links at ${site}. Ask an Admin there if you need access.`,
} as const;
