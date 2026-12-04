import type { SyncState } from "@hum/sync/device";
import type { Refusal } from "./store.ts";

const codeLater = "Code given when it uploads";
const count = (n: number) =>
  n === 0 ? "No locations inside" : n === 1 ? "1 location" : `${n} locations`;

export const locations = {
  section: "Locations",
  back: "Back",
  codeLater,
  noCode: "No code yet",
  /** `LOC-0213 · 4 locations`: the code, then how many locations are inside at any depth. */
  meta: (code: string | null, inside: number) =>
    `${code ?? codeLater} · ${count(inside)}`,
  insideCount: (n: number) =>
    n === 1 ? "1 location inside" : `${n} locations inside`,
  showPath: "Show full path",
  hidePath: "Show short path",
  emptyLevel: (name: string) => `No locations inside ${name} yet.`,
  addInside: (name: string) => `Add location inside ${name}`,
  addToSite: (site: string) => `Add location to ${site}`,
  rename: "Rename",
  move: "Move to another location…",
  actions: (name: string) => `Actions for ${name}`,
  holdForActions: "Touch and hold for actions",
  reasonHint: "Shows why",
};

export const emptySite = {
  title: "No locations or assets yet",
  canAdd: (site: string) =>
    `Tap + to add the first location for ${site}. It works without signal.`,
  readOnly: (site: string) => `No locations have been added to ${site} yet.`,
  add: "Add location",
};

export const search = {
  placeholder: "Find location, asset or code",
  label: "Find a location or asset by name or code",
  clear: "Clear search",
  cancel: "Cancel",
  close: "Close search",
  everywhere: (site: string) => `Searching all of ${site}`,
  noResults: (query: string) => `No results for “${query}”`,
  help: "Search finds location and asset names and codes, like LOC-0213 or AST-0304.",
  reset: "Reset search",
};

/** A row's sync state; Synced shows nothing. */
export const rowPill: Record<Exclude<SyncState, "synced">, string> = {
  saved_on_device: "Saved on device",
  queued: "Queued",
  uploading: "Uploading",
  needs_review: "Needs review",
};

export const recordSynced = "Synced";

/** Why a location needs review, in one plain sentence. */
export function refusalText(refusal: Refusal | null): string {
  if (!refusal)
    return "Changed on another device at the same time. It waits for review.";
  switch (refusal.reason) {
    case "not_allowed":
      return "Your role doesn’t allow changing locations.";
    case "not_a_member":
      return "You no longer belong to this site.";
    case "invalid":
      switch (refusal.detail) {
        case "location_cycle":
          return "Can’t move a location inside itself.";
        case "location_parent_missing":
          return "The location it goes inside isn’t at this site any more.";
        case "location_parent_other_site":
          return "The location it goes inside is at another site.";
      }
      return "Hum couldn’t save this change as it was entered.";
    default:
      return "The Hum server didn’t apply this change.";
  }
}

export const locationForm = {
  title: "New location",
  add: "Add",
  cancel: "Cancel",
  close: "Close",
  name: "Name",
  namePlaceholder: "For example, Line 3",
  nameInlinePlaceholder: "Required",
  code: "Code",
  codeLater,
  inside: "Inside",
  codeNote: (name: string) =>
    name.trim()
      ? `Only Hum’s server gives codes, so two phones never pick the same one. ${name.trim()} gets the next free code when it uploads.`
      : "Only Hum’s server gives codes, so two phones never pick the same one.",
  noSignal: {
    title: "No signal.",
    body: "Adding works anyway. It uploads when you’re back online.",
  },
};

export const renameDialog = {
  title: "Rename location",
  name: "Name",
  keepsCode: (code: string | null) =>
    code ? `Code ${code} stays the same.` : "It gets its code when it uploads.",
  cancel: "Cancel",
  rename: "Rename",
};

export const movePicker = {
  title: (name: string) => `Move ${name}`,
  nowIn: "Now in",
  nowHere: "Now here",
  topLevel: "Top level",
  insideItself: "A location can’t move inside itself",
  open: (name: string) => `Open ${name}`,
  up: "Up one level",
  newPath: "New path",
  choose: (name: string) => `Choose where ${name} goes.`,
  history: (name: string) => `History stays with ${name}.`,
  moveHere: "Move here",
  cancel: "Cancel",
  close: "Close",
  moved: (name: string, into: string) => `${name} moved to ${into}.`,
};
