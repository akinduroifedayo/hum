import type { NotReadReason, UnreadableReason } from "@hum/session";

const fields = (n: number) => `${n} ${n === 1 ? "field" : "fields"}`;

const notReadBecause: Record<NotReadReason, string> = {
  glare: "glare covers it",
  out_of_focus: "it’s out of focus",
  cut_off: "it’s cut off at the edge of the photo",
  worn: "it’s worn away",
  covered: "something covers it",
};

const unreadableBecause: Record<
  Exclude<UnreadableReason, "no_plate">,
  string
> = {
  out_of_focus: "The plate is out of focus",
  glare: "Glare covers the plate",
  cut_off: "The plate is cut off at the edge of the photo",
};

/** New Asset from Nameplate Photo (DESIGN.md #154, web). */
export const nameplateCopy = {
  panel: "Nameplate photo",
  startTitle: "Start from a nameplate photo",
  startBody:
    "Hum reads the make, model, serial number and ratings, and shows where it read each one. You check them before adding the asset.",
  choosePhoto: "Choose photo",
  orDrop: "or drop it here",
  hint: "Best results: the whole plate, straight on, no glare. JPG, PNG or HEIC.",
  noPhoto:
    "No photo? Fill in the fields yourself. Everything works without one.",
  undecodable:
    "This browser can’t open that photo. Choose a JPG or PNG, or fill in the fields yourself.",
  photoAlt: "The nameplate photo",

  reading: "Reading the nameplate…",
  stopReading: "Stop reading",
  readingNote:
    "Hum needs a connection to read the plate. Usually a few seconds. Keep filling in the form: nothing you type is replaced.",
  readNameplate: "Read the nameplate",
  readingUnavailable:
    "This reading is no longer available. Choose the photo again or remove it and add the asset by hand.",
  stopped: "Hum stopped reading. Nothing was filled in.",

  bannerTitle: (read: number) =>
    `Hum read ${fields(read)} from the nameplate photo`,
  bannerBody:
    "They’re a proposal, marked AI. Check each against the photo and fix any that’s wrong. Hum adds the asset when you confirm.",
  bannerMarked: (marked: number) =>
    marked === 0
      ? "None are marked AI now. Review the fields before adding the asset."
      : `${marked} ${marked === 1 ? "is" : "are"} still marked AI. Check each against the photo and fix any that’s wrong. Hum adds the asset when you confirm.`,
  clear: "Clear what Hum read",
  clearedTitle: "You cleared what Hum read",
  clearedBody: "Every field is yours to fill in.",
  pairing:
    "Each number on the photo matches a field. Point at a field to see where Hum read it.",
  retake: "Retake",
  remove: "Remove",
  keepPhoto: "Keep this photo on the asset",
  keepPhotoFailed:
    "The nameplate photo couldn’t be saved. Add it from Documents.",
  aiChip: (n: number) => `AI · ${n}`,
  aiChipLabel: (n: number) => `Read by Hum, mark ${n}`,
  notReadChip: (n: number) => `Not read · ${n}`,
  notReadPlaceholder: "Type it from the plate",
  notReadHelp: (field: string, reason: NotReadReason) =>
    `Hum couldn’t read the ${field}: ${notReadBecause[reason]}. Type it from the plate, or leave it empty.`,
  editedHelp: (read: string) => `Edited by you. Hum read ${read}.`,
  alsoTitle: "Also on the plate · not added",
  alsoBody: (type: string | null) =>
    type
      ? `The ${type} type has no fields for these. They stay on the photo.`
      : "No field holds these. They stay on the photo.",

  confirm: "Confirm and add asset",
  confirmNote: (marked: number) =>
    `${fields(marked)} marked AI. Confirm and add asset accepts them as you see them, in your name. Edit a field and its AI mark goes.`,

  unreadableTitle: "Hum couldn’t read this photo",
  unreadableBody: (reason: Exclude<UnreadableReason, "no_plate">) =>
    `${unreadableBecause[reason]}, so nothing was filled in. Hum doesn’t guess. Take it again, or fill in the fields yourself.`,
  noPlateTitle: "Hum couldn’t find a nameplate in this photo",
  noPlateBody:
    "No plate is in view, so nothing was filled in. Hum doesn’t guess. Take it again closer to the plate, or fill in the fields yourself.",
  tip: "Tip: the whole plate, straight on, no glare, held still.",
  retakePhoto: "Retake photo",
  removePhoto: "Remove photo",
  nothingRead:
    "Nothing was read from the photo. Every field is yours to fill in.",
  failedTitle: "Hum couldn’t read the photo just now",
  failedBody:
    "Reading didn’t finish, so nothing was filled in. Try again, or fill in the fields from the photo.",
  readAgain: "Read again",

  aiOffTitle: (site: string) => `Hum doesn’t read photos at ${site}`,
  aiOffBody: "No AI marks, no proposal: everything here is what you typed.",

  offlineTitle: "No connection, so Hum can’t read it yet",
  offlineBody:
    "Reading the plate needs a connection. Your photo stays here. When you’re back online, choose Read the nameplate and check what Hum reads. Or fill in the fields from the photo now.",
  offlineIntro:
    "No connection, so Add asset is off. What you type and the photo stay here, and it turns back on when you’re online.",
} as const;
