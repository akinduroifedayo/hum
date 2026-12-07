import type { Priority, RequestState } from "@hum/session";

/** Every word the web's triage workbench shows (DESIGN.md "Request Triage (#147)"). */
export const triageCopy = {
  requests: "Requests",
  workOrders: "Work orders",
  switchLabel: "Requests or work orders",
  queueLabel: (site: string) => `Requests waiting at ${site}`,
  openQueue: "Open the request queue",
  closeQueue: "Close the request queue",
  queueButton: (n: number) => `Requests ${n}`,
  search: "Find a request",
  searchLabel: "Find a request by place or words",
  waiting: (n: number) => `${n} waiting`,
  oldestFirst: "Oldest first",
  footer: (n: number) => `Oldest first · ${n} waiting`,
  suggestedFooter: (n: number) => `By urgency, then oldest · ${n} waiting`,
  likelyDuplicate: (code: string) => `Likely ${code}`,
  allFilter: (n: number) => `All ${n}`,
  filtersLabel: "Show requests",
  likelyFilter: (n: number) => `Likely duplicate ${n}`,
  suggestion: "Hum’s suggestion",
  suggestionHelp: "Nothing changes until you decide.",
  why: (reason: string) => `Why: ${reason}`,
  requestSource: "Request text",
  humsMatch: "AI · Hum’s match",
  beforeToday: "Before today",
  today: "Today",
  oldest: (age: string) => `oldest ${age}`,
  photos: (n: number) =>
    n === 0 ? "No photo" : n === 1 ? "1 photo" : `${n} photos`,
  openWork: (code: string) => `Open work ${code}`,
  emptyTitle: "No requests waiting",
  emptyBody: "New ones show up here within seconds of being sent.",
  decidedToday: (n: number) => `Decided today ${n}`,
  decidedLine: (a: number, m: number, r: number) =>
    `Approved ${a} · Merged ${m} · Rejected ${r}`,
  noMatches: (q: string) => `No waiting requests match “${q}”.`,
  loading: "Loading requests",
  loadFailedTitle: "Requests didn’t load",
  loadFailedBody: "Hum couldn’t reach the request list. Your filters are kept.",
  stillFailing: "Still not loading. Check the status bar, or tell your admin.",
  tryAgain: "Try again",
  lastUpdated: (at: string) => `Last updated ${at}`,

  states: {
    sent: "Sent",
    approved: "Approved",
    merged: "Merged",
    rejected: "Rejected",
  } satisfies Record<RequestState, string>,
  waitingSince: (at: string, ago: string) =>
    `Waiting for triage · sent ${at}, ${ago}`,
  fromLabel: "From the QR label, no account",
  fromPerson: "From the QR label, signed in",
  requesterSees:
    "The requester sees the request’s state, and the work order’s status, on their link. Nothing is sent to them.",
  photo: (n: number) => `Photo ${n}`,
  openPhoto: (n: number) => `Open photo ${n}`,
  photoWaiting: "Photo still uploading",

  approve: "Approve into work order",
  merge: "Merge…",
  reject: "Reject…",
  keyHint: (key: string) => `Key ${key}`,
  cancel: "Cancel",

  approveTitle: "Approve into a work order",
  title: "Title",
  titleHelp:
    "From the request’s words. The full request stays on the work order.",
  workType: "Work type",
  urgency: "Urgency",
  urgencyRequired: "Pick an urgency to approve.",
  priorityLine: (p: Priority, level: string, urgency: string) =>
    `Priority ${p} · Crit ${level} with ${urgency} urgency.`,
  finishLine: (within: string, by: string) =>
    `Finish within ${within}, by ${by}.`,
  openWorkNote: (asset: string, code: string, status: string, p: Priority) =>
    `${asset} already has open work, ${code} (${status}, Priority ${p}). Approving makes a second work order on it. If it is the same problem, merge instead.`,
  startsApproved:
    "The new work order starts Approved. Nothing is saved until you approve.",
  approveAndCreate: "Approve and create work order",
  titleBlank: "Give the work order a title.",
  titleTooLong: "Keep the title to 200 characters.",

  mergeTitle: "Merge into a work order",
  mergeSearch: "Find an open work order",
  mergeSearchLabel: "Find an open work order by code or title",
  onThisAsset: "Open work on this asset",
  otherOpen: "Other open work",
  noOpenWork: "No open work orders match.",
  mergeNote: (code: string, p: Priority) =>
    `${code} keeps Priority ${p}. Merging doesn’t change its priority or schedule.`,
  mergeInto: (code: string) => `Merge into ${code}`,
  mergePair: (code: string) => `Merge 2 requests into ${code}`,
  mergeRelated: (at: string) => `Also merge the ${at} request`,
  relatedUnavailable:
    "The related request is no longer waiting. You can still merge this request.",
  pickTarget: "Pick the work order to merge into.",

  rejectTitle: "Reject the request",
  reasonLabel: "Reason the requester sees",
  reasonBlank: "Write a reason to reject. The requester sees it on their link.",
  reasonTooLong: "Keep the reason to 500 characters.",
  starters: "Starters",
  preview: "What the requester sees",
  rejectRequest: "Reject request",

  approved: (code: string, place: string, p: Priority) =>
    `Approved. ${code} made from the ${place} request, Priority ${p}.`,
  merged: (place: string, code: string) =>
    `Merged. The ${place} request is now on ${code}.`,
  rejected: (place: string) =>
    `Rejected. The ${place} request shows your reason on its link.`,
  openOrder: (code: string) => `Open ${code}`,

  decidedFirst: (who: string, what: string, at: string) =>
    `${who} ${what} at ${at}.`,
  decidedWhat: {
    approved: (code: string) => `approved this request into ${code}`,
    merged: (code: string) => `merged this request into ${code}`,
    rejected: () => "rejected this request",
  },
  decidedNote:
    "First decision to reach Hum stands. Nothing you started was saved.",
  nextRequest: "Next request",

  noConnection:
    "No connection. Your reason stays in the box; decide when Hum is back. Nothing is saved or sent from this browser.",
  roleChanged: "Your roles changed. Only a Planner triages requests.",
  gone: "This request isn’t at this site any more.",
  locked: (code: string) =>
    `${code} is Closed or Cancelled. Pick an open work order.`,
  retired:
    "The asset is Retired, so it can’t take new work. Reject or merge instead.",
  failed: "Hum couldn’t save that. Try again.",

  railAsset: "Asset",
  railPlace: "Place",
  railOpenWork: "Open work on this asset",
  railWaiting: "Waiting requests on this asset",
  railHistory: "Work history · 90 days",
  railNone: "None",
  railLabel: "Request context",
} as const;
