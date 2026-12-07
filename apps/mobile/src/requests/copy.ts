import type { Priority, TriageKind } from "@hum/session";

/** Every word the phone's triage shows (DESIGN.md "Request Triage (#147)", `147-13`–`147-16`). */
export const requestsCopy = {
  section: "Requests",
  backTo: "Requests",
  photos: (n: number) =>
    n === 0 ? "No photo" : n === 1 ? "1 photo" : `${n} photos`,
  openWork: (code: string) => `Open work ${code}`,
  sent: (at: string) => `Sent ${at}`,
  fromLabel: "From the QR label",
  photoNote: "Photos open on the web workbench.",
  approve: "Approve into work order",
  merge: "Merge into a work order",
  reject: "Reject",
  cancel: "Cancel",
  title: "Title",
  titleHelp:
    "From the request’s words. The full request stays on the work order.",
  titleBlank: "Give the work order a title.",
  titleTooLong: "Keep the title to 200 characters.",
  workType: "Work type",
  urgencyRequired: "Pick an urgency to approve.",
  priorityLine: (p: Priority, level: string, urgency: string) =>
    `Priority ${p} · Crit ${level} with ${urgency} urgency.`,
  startsApproved: "The new work order starts Approved.",
  approveAndCreate: "Approve and create work order",
  pickTarget: "Pick the work order to merge into.",
  noOpenWork: "No open work orders at this site.",
  mergeInto: (code: string, count = 1) =>
    count === 1 ? `Merge into ${code}` : `Merge ${count} requests into ${code}`,
  suggestion: "Hum’s suggestion",
  suggestionHelp: "Nothing changes until you decide.",
  ai: "AI",
  aiValue: (value: string) => `AI · ${value}`,
  aiUrgency: (urgency: string) => `AI · ${urgency}`,
  likely: (code: string) => `Likely ${code}`,
  humsMatch: "AI · Hum’s match",
  sources: (place: string) =>
    place ? `Sources: This request · ${place}` : "Source: This request",
  alsoMerge: (at: string) => `Also merge the request sent ${at}`,
  mergeNote: (code: string, p: Priority) =>
    `${code} keeps Priority ${p}. Merging doesn’t change its priority or schedule.`,
  reasonLabel: "Reason the requester sees",
  reasonBlank: "Write a reason to reject. The requester sees it on their link.",
  reasonTooLong: "Keep the reason to 500 characters.",
  rejectRequest: "Reject request",
  queued: {
    approve: "Approving · sends when this phone syncs",
    merge: "Merging · sends when this phone syncs",
    reject: "Rejecting · sends when this phone syncs",
  } satisfies Record<TriageKind, string>,
  takeBack: "Take back",
  offlineNote:
    "Saved on this phone and sent when it syncs. If someone decides first, theirs stands and yours shows in Needs review.",
} as const;
