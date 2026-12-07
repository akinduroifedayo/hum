import type { FlagStatus } from "@hum/session";
import type { FlagProblem } from "./store.ts";

/**
 * Every word the phone shows for equipment flags (DESIGN.md, Equipment
 * Flags #97). "Equipment" appears only in the flag's own phrases.
 */
export const flagCopy = {
  flagEquipment: "Flag equipment",
  flagNotInHum: "Flag equipment that isn’t in Hum",
  flagQuery: (query: string) => `Flag “${query}”`,
  noHitsOffer:
    "Can you see it, but it isn’t in Hum? Flag it. Someone who adds assets will add it or dismiss it with a reason. You’ll see which in Your flags.",
  noHitsOfferHandler:
    "Can you see it, but you can’t add it now? Flag it, and it waits in Flags to handle until you or someone else adds it.",

  toHandle: "Flags to handle",
  yours: "Your flags",
  status: {
    waiting: "Waiting",
    added: "Added",
    dismissed: "Dismissed",
  } as Record<FlagStatus, string>,
  waitingGroup: (n: number) => `Waiting ${n}`,
  handledGroup: (n: number) => `Added and dismissed ${n}`,
  showHandled: "Show added and dismissed flags",
  showWaiting: "Show waiting flags",
  rowLine: (location: string, when: string) => `${location} · ${when}`,
  handlerLine: (location: string, who: string, when: string) =>
    `${location} · ${who} · ${when}`,
  emptyTitle: "No flags waiting",
  emptyBody:
    "When someone finds equipment with no record in Hum, their flag shows up here so you can add it as an asset or dismiss it.",
  emptyYours: "You haven’t flagged anything yet.",
  back: "Back",
  close: "Close",

  formTitle: "Flag equipment",
  editTitle: "Edit flag",
  formIntro: (site: string) =>
    `For equipment with no record in Hum. Someone who adds assets at ${site} will add it or dismiss it with a reason. You’ll see which in Your flags.`,
  editIntro:
    "You can change your flag while it’s waiting. Whoever handles it sees the latest version.",
  name: "Name",
  nameHelp: "In your own words: what it is, or what’s written on it.",
  location: "Location",
  whereIsIt: "Where is it?",
  useLocation: (name?: string) => (name ? `Use ${name}` : "Use location"),
  scanLocation: "Scan a location label",
  scanNotLocation: (site: string) =>
    `That isn’t a location label at ${site}. The location didn’t change.`,
  near: "Found on or near (optional)",
  nearDetail: "Found on or near",
  nearNone: "None",
  nearFooter: (asset: string) =>
    `Filled in because you flagged from its page. Clear it if it isn’t on or near ${asset}.`,
  photo: "Photo (optional)",
  takePhoto: "Take a photo",
  retake: "Retake",
  removePhoto: "Remove",
  shoot: "Take photo",
  cameraDenied:
    "Hum can’t use the camera. Allow it in Settings to add a photo.",
  openSettings: "Open Settings",
  note: "Note (optional)",
  noteDetail: "Note",
  submit: "Flag equipment",
  saveChanges: "Save changes",
  cancel: "Cancel",
  footnote: "Works with no signal. It uploads when you’re back online.",
  savedTitle: "Flag saved on this phone",
  savedOffline: "No signal. It uploads when you’re back online.",
  edited: "Flag changed",
  view: "View",

  tipBody: (asset: string, location: string) =>
    `For example, a part of ${asset} that isn’t listed. The flag opens with ${asset} and ${location} filled in.`,

  youFlagged: (date: string) => `You flagged this on ${date}.`,
  whatYouSent: "What you sent",
  whatRaiserSent: (name: string) => `What ${name} sent`,
  whyDismissed: "Why it was dismissed",
  withdrawnBy: (name: string) => `Withdrawn by ${name}`,
  addedAs: (asset: string) => `Added as ${asset}`,
  kept: "The flag stays in Hum with this reason. Nothing was deleted.",
  editFlag: "Edit flag",
  withdrawFlag: "Withdraw flag",
  changeHint:
    "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
  withdrawTitle: "Withdraw this flag?",
  withdrawBody:
    "It shows as dismissed, withdrawn by you. Nothing is deleted, and nobody needs to handle it.",
  withdraw: "Withdraw",

  addFromFlag: "Add asset from this flag",
  attach: "Attach to an asset already added",
  dismissWithReason: "Dismiss with a reason",
  wherePut: (name: string) => `Where ${name} said it is.`,
  parent: "Parent asset",
  parentNone: "No parent",
  parentFromFlag: "Found on or near it, from the flag.",
  codeNext: "Next free code.",
  addSummary: (note: string | null, name: string, when: string) =>
    [note ? `“${note}”` : null, name, when].filter(Boolean).join(" · "),
  keepPhoto: "Keep the flag’s photo on the asset",
  addNote:
    "You can fill in the type’s fields and score criticality on the asset page once it’s added.",
  addFooter: (name: string) =>
    `${name} will see the flag as added, with a link to this asset.`,
  addAsset: "Add asset",

  dismissTitle: "Dismiss this flag?",
  dismissBody: (name: string) =>
    `${name} sees your reason on the flag. The flag is kept with your reason; nothing is deleted.`,
  reason: "Reason",
  reasonPlaceholder:
    "For example: already in Hum as AST-0388, or not plant equipment.",
  dismissFlag: "Dismiss flag",

  attachSearch: (site: string) => `Find any asset at ${site} by name or code`,
  attachHere: (location: string, name: string, n: number) =>
    `In ${location}, where ${name} flagged it · ${n}`,
  attachElsewhere: (site: string, n: number) => `Elsewhere at ${site} · ${n}`,
  attachedAssetOrigin: (name: string, date: string) =>
    `Added ${date} from ${name}’s flag`,
  attachNone: "No assets match.",
  attachNote:
    "Nothing is merged by itself. Both flags stay on the asset’s activity.",
  attachTo: (code: string | null) => `Attach to ${code ?? "this asset"}`,

  needsReview: "1 needs review",
  refusedTitle: "Your change to this flag wasn’t applied",
  refusedBody: (name: string, what: string, when: string) =>
    `${name} ${what} it at ${when}, before your change reached Hum. The first action stands.`,
  refusedWhat: (status: FlagStatus) =>
    status === "added"
      ? "added"
      : status === "dismissed"
        ? "dismissed"
        : "changed",
  refusedNotAllowed: "Your role here doesn’t allow that change.",
  refusedAssetStays:
    "The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.",
  attachThis: (code: string | null) => `Attach this flag to ${code ?? "it"}`,
  leaveIt: "Leave it",
  photoAlt: (name: string) => `Photo flagged as ${name}`,

  assetFlags: "From flags",
  assetFlagLine: (name: string, addedNew: boolean) =>
    addedNew ? `Added from ${name}’s flag` : `${name}’s flag attached`,
  keptPhotoAlt: "Photo kept on this asset from a flag",
};

/** What a person reads when the phone can't queue their change. */
export function flagProblemText(problem: FlagProblem, raiser = "They"): string {
  switch (problem) {
    case "name_blank":
      return "Write what it is, in your own words, so someone can find it.";
    case "name_too_long":
      return "Keep it to 200 characters.";
    case "note_too_long":
      return "Keep the note to 2,000 characters.";
    case "reason_blank":
      return `Write a reason. ${raiser} sees it on the flag.`;
    case "reason_too_long":
      return "Keep the reason to 500 characters.";
    case "flag_place_missing":
      return "That place is no longer on this phone. Pick another.";
    case "flag_handled":
      return "Someone acted on this flag first. The first action stands.";
    default:
      return "That photo couldn’t be used. Take it again.";
  }
}
