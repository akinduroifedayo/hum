import {
  type RequestState,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";

/** `1 photo`, `5 photos`: every limit reads its number and handles 1. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const MB = 1024 * 1024;

/** `1.3 / 2.1 MB`: bytes sent of the total, one decimal. */
export function uploadedText(sent: number, total: number): string {
  return `${(sent / MB).toFixed(1)} / ${(total / MB).toFixed(1)} MB`;
}

/** The request form and status page a requester sees (#146, #167). */
export const requestsCopy = {
  hum: "Hum",
  noAccount: "No account needed",
  title: "Report a problem",
  steps: [
    "Say what’s wrong",
    "Add a photo if you can",
    "Keep the link to follow it",
  ],
  photo: "Photo",
  addPhoto: "Add photo",
  photoCount: (n: number, limit: number) => `${n} of ${limit}`,
  removePhoto: (name: string) => `Remove ${name}`,
  preparingPhoto: "Getting the photo ready…",
  unreadablePhoto: "Hum couldn’t read that photo. Try another one.",
  required: "· required",
  whatsWrong: "What’s wrong?",
  whatsWrongHint: "What you see, hear or smell, and when it started.",
  tooLong: (max: number, over: number) =>
    `Keep it to ${max} characters. Remove ${count(over, "character")}.`,
  send: "Send request",
  sending: "Sending…",
  sendFrom: (time: string) => `Send from ${time}`,
  sendHint: "You get a link to follow it. No account, no app.",
  emptyHint: "Say what’s wrong to send. A photo helps the planner.",
  creating: "Sending your request · Keep this page open",
  uploading: (photos: number, sent: number, total: number) =>
    `Uploading ${photos === 1 ? "photo" : "photos"} · ${uploadedText(sent, total)} · Keep this page open`,
  finding: "Finding this label…",
  tryAgain: "Try again",

  // Sent (146-08)
  sentTitle: "Request sent",
  sentBody: (site: string) =>
    `A planner at ${site} will look at it. This link shows what they decide.`,
  keepLink: "Keep this link",
  copyLink: "Copy link",
  anyoneWithLink: "Anyone with this link can see this page.",
  reportAnother: "Report another problem",

  // Error (146-12) and limits on send (146-16, 146-17)
  noConnection: "Couldn’t send. No connection.",
  serverError: "Couldn’t send. Hum had a problem.",
  browserKeeps:
    "A phone browser can’t keep it for later. The Hum app can. Keep this page open and try again.",
  deviceLimitTitle: (limit: number) =>
    `This phone has sent ${count(limit, "request")} in the last hour`,
  deviceLimitBody: (time: string) =>
    `That’s this site’s limit for one phone right now. Your words and photos are still here. You can send from ${time}.`,
  networkLimitTitle: "This network has sent a lot of requests",
  networkLimitBody: (time: string) =>
    `Your words and photos are still here. You can send from ${time}.`,
  urgentShort: "Urgent or unsafe? Tell your supervisor now.",
  tooManyPhotos: (limit: number, picked: number, kept: number) =>
    `This site allows ${count(limit, "photo")} per request. You picked ${picked}, so Hum kept the first ${kept}. Remove one to add another.`,
  photoLimitReached: (limit: number) =>
    `This site allows ${count(limit, "photo")} per request. Remove one to add another.`,
  fileTooLarge: (size: string) =>
    `A photo is larger than this site takes (${size}). Remove it, then send.`,
  invalid: "Hum couldn’t read this request. Check what you wrote, then send.",

  // Guards (146-13, 146-14, 146-15, 146-18, 146-19)
  signInTitle: "Sign in to report a problem",
  signInBody: "This site takes requests from its people only.",
  signIn: "Sign in",
  signInHelp: "No account? Ask your supervisor or the site’s admin to add you.",
  pausedTitle: "Requests from this label are paused",
  pausedBody: (site: string, place: string) =>
    `An admin at ${site} has paused this label for now. To report a problem with ${place}, tell your supervisor or the maintenance team.`,
  pausedOther: "Other labels at this site still work.",
  labelLimitTitle: "This label has had a lot of requests",
  labelLimitBody: (limit: number, time: string) =>
    `It’s had ${limit} in the last hour. That’s this site’s limit for one label right now. Someone has probably reported this already. You can send yours from ${time}.`,
  urgent:
    "Urgent or unsafe? Tell your supervisor now. Don’t wait for this page.",
  noAccessTitle: "You don’t have access to this site",
  noAccessBody:
    "This label belongs to a site that takes requests only from its people.",
  openMySite: "Open my site",
  unknownTitle: "Hum doesn’t know this label yet",
  unknownBody:
    "If it was printed recently on a device with no signal, it opens once that device syncs.",
  lookupFailedTitle: "Couldn’t open this label",
  lookupOffline: "No connection. Check your signal, then try again.",
  lookupError: "Hum had a problem. Try again in a moment.",

  // Status page (146-09 to 146-11)
  requestAbout: "Your request about",
  states: {
    sent: "Sent",
    approved: "Approved",
    merged: "Merged",
    rejected: "Rejected",
  } satisfies Record<RequestState, string>,
  headline: {
    sent: "A planner will look at your request.",
    approved: "A planner approved your request.",
    merged: "Added to work already planned.",
    rejected: "A planner rejected your request, with this reason:",
  } satisfies Record<RequestState, string>,
  workStatus: "Work status",
  workStatusLabel: (status: WorkOrderStatus) => workOrderStatusLabels[status],
  rejectedAt: (when: string, site: string) => `Rejected ${when} · ${site} time`,
  reportAgain: "Still happening? Report it again",
  youWrote: "What you wrote",
  photos: "Photos",
  photoUploading: "Photo still uploading",
  photoOf: (n: number, total: number) => `Photo ${n} of ${total}`,
  timeline: "What’s happened",
  timesAre: (site: string) => `Times are ${site} local time.`,
  statusLoading: "Loading your request",
  notFoundTitle: "Hum can’t find this request",
  notFoundBody:
    "Check the link is complete. A request link is the whole address you copied.",
  statusFailedTitle: "Couldn’t load this request",
} as const;
