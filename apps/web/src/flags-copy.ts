import type { FlagError, FlagStatus } from "@hum/session";

/**
 * Every word the web shows for equipment flags (DESIGN.md, Equipment Flags
 * #97). "Equipment" appears only in the flag's own phrases.
 */
export const flagsCopy = {
  flagEquipment: "Flag equipment",
  flagHere: "Flag equipment here",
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
  statusChip: (status: "waiting" | "all") =>
    status === "waiting" ? "Status: Waiting" : "Status: All",
  locationChip: (name: string | null) => `Location: ${name ?? "All"}`,
  showHandled: "Show added and dismissed flags",
  waitingGroup: (n: number) => `Waiting ${n}`,
  handledGroup: (n: number) => `Added and dismissed ${n}`,
  columns: {
    name: "Name, in their words",
    location: "Location",
    by: "Flagged by",
    when: "Flagged",
    photo: "Photo",
    status: "Status",
  },
  emptyTitle: "No flags waiting",
  emptyBody:
    "When someone finds equipment with no record in Hum, their flag shows up here so you can add it as an asset or dismiss it.",
  emptyYours: "You haven’t flagged anything yet.",
  loadFailed: "Flags didn’t load.",
  tryAgain: "Try again",

  formTitle: "Flag equipment",
  editTitle: "Edit flag",
  formIntro: (site: string) =>
    `For equipment with no record in Hum. Someone who adds assets at ${site} will add it or dismiss it with a reason. You’ll see which in Your flags.`,
  editIntro:
    "You can change your flag while it’s waiting. Whoever handles it sees the latest version.",
  name: "Name",
  nameHelp: "In your own words: what it is, or what’s written on it.",
  nameBlank: "Write what it is, in your own words, so someone can find it.",
  nameLong: "Keep it to 200 characters.",
  location: "Location",
  near: "Found on or near (optional)",
  nearNone: "None",
  photo: "Photo (optional)",
  takePhoto: "Take a photo",
  retake: "Retake",
  removePhoto: "Remove",
  photoBad:
    "That photo couldn’t be used. Try a JPEG or PNG under 1 MB once shrunk.",
  note: "Note (optional)",
  noteLong: "Keep the note to 2,000 characters.",
  submit: "Flag equipment",
  saveChanges: "Save changes",
  saving: "Saving…",
  cancel: "Cancel",
  raised: "Flag sent",
  edited: "Flag changed",

  youFlagged: (date: string) => `You flagged this on ${date}.`,
  you: "You",
  noteDetail: "Note",
  whatYouSent: "What you sent",
  whyDismissed: "Why it was dismissed",
  handledLine: (name: string, role: string | null, when: string) =>
    [name, role, when].filter(Boolean).join(" · "),
  withdrawnBy: (name: string) => `Withdrawn by ${name}`,
  addedAs: (code: string | null, name: string) =>
    `Added as ${[code, name].filter(Boolean).join(" ")}`,
  kept: "The flag stays in Hum with this reason. Nothing was deleted.",
  editFlag: "Edit flag",
  withdrawFlag: "Withdraw flag",
  changeHint:
    "You can change or withdraw it while it’s waiting. A withdrawn flag stays in Hum as dismissed.",
  withdrawTitle: "Withdraw this flag?",
  withdrawBody:
    "It shows as dismissed, withdrawn by you. Nothing is deleted, and nobody needs to handle it.",
  withdraw: "Withdraw",
  withdrawn: "Flag withdrawn",

  addFromFlag: "Add asset from this flag",
  attach: "Attach to an asset already added",
  dismissWithReason: "Dismiss with a reason",
  addTitle: "Add asset from this flag",
  wherePut: (name: string) => `Where ${name} said it is.`,
  parent: "Parent asset",
  parentNone: "No parent",
  parentFromFlag: "Found on or near it, from the flag.",
  addSummary: (note: string | null, name: string, when: string) =>
    [note ? `“${note}”` : null, name, when].filter(Boolean).join(" · "),
  keepPhoto: "Keep the flag’s photo on the asset",
  addNote:
    "You can fill in the type’s fields and score criticality on the asset page once it’s added.",
  addFooter: (name: string) =>
    `${name} will see the flag as added, with a link to this asset.`,
  addAsset: "Add asset",
  added: "Asset added from the flag",

  dismissTitle: "Dismiss this flag?",
  dismissBody: (name: string) =>
    `${name} sees your reason on the flag. The flag is kept with your reason; nothing is deleted.`,
  reason: "Reason",
  reasonPlaceholder:
    "For example: already in Hum as AST-0388, or not plant equipment.",
  reasonBlank: (name: string) => `Write a reason. ${name} sees it on the flag.`,
  reasonLong: "Keep the reason to 500 characters.",
  dismissFlag: "Dismiss flag",
  dismissed: "Flag dismissed",

  attachTitle: "Attach to an asset already added",
  attachSearch: (site: string) => `Find any asset at ${site} by name or code`,
  attachHere: (location: string, name: string, n: number) =>
    `In ${location}, where ${name} flagged it ${n}`,
  attachElsewhere: (site: string, n: number) => `Elsewhere at ${site} ${n}`,
  attachedAssetOrigin: (name: string, date: string) =>
    `Added ${date} from ${name}’s flag`,
  attachNote:
    "Nothing is merged by itself. Both flags stay on the asset’s activity.",
  attachTo: (code: string | null) => `Attach to ${code ?? "this asset"}`,
  attachNone: "No assets match.",
  attached: "Flag attached",

  needsReview: "1 needs review",
  refusedTitle: "Your change to this flag wasn’t applied",
  refusedBody: (name: string, what: string, when: string) =>
    `${name} ${what} it at ${when}, before your change reached Hum. The first action stands.`,
  refusedWhat: { added: "added", dismissed: "dismissed" } as Record<
    "added" | "dismissed",
    string
  >,
  refusedAsset: (asset: string) => `You added ${asset}.`,
  refusedAssetStays:
    "The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.",
  attachThis: (code: string | null) => `Attach this flag to ${code ?? "it"}`,
  leaveIt: "Leave it",

  assetFlags: "From flags",
  assetFlagLine: (name: string, addedNew: boolean) =>
    addedNew ? `Added from ${name}’s flag` : `${name}’s flag attached`,
  photoAlt: (name: string) => `Photo flagged as ${name}`,
  keptPhotoAlt: "Photo kept on this asset from a flag",
  noConnection: "No connection. Try again when you’re back online.",
};

/** What a person reads when a flag call fails. */
export function flagErrorText(
  error: FlagError | { error: "no_connection" } | { error: "server_error" },
  raiser = "They",
): string {
  switch (error.error) {
    case "no_connection":
      return flagsCopy.noConnection;
    case "invalid":
      if (error.field === "name")
        return error.problem === "blank"
          ? flagsCopy.nameBlank
          : flagsCopy.nameLong;
      if (error.field === "reason")
        return error.problem === "blank"
          ? flagsCopy.reasonBlank(raiser)
          : flagsCopy.reasonLong;
      if (error.field === "note") return flagsCopy.noteLong;
      return flagsCopy.photoBad;
    case "flag_handled":
    case "flag_not_dismissed":
    case "flag_withdrawn":
      return "Someone acted on this flag first. The first action stands.";
    case "flag_location_missing":
      return "That location is no longer in Hum. Pick another.";
    case "flag_asset_missing":
      return "That asset is no longer in Hum. Pick another.";
    case "flag_photo_invalid":
      return flagsCopy.photoBad;
    default:
      return "That didn’t work. Try again.";
  }
}
