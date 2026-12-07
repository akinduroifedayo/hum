import { t } from "@hum/i18n/mobile";
import type { SyncState } from "@hum/sync/device";
import type { Refusal } from "./store.ts";

const codeLater = t("mobile.locations.copy.codeLater");
const count = (n: number) =>
  n === 0
    ? t("mobile.locations.copy.count")
    : n === 1
      ? t("mobile.locations.copy.count.2")
      : t("mobile.locations.copy.count.3", { n });

export const locations = {
  section: t("mobile.locations.copy.locations.section"),
  back: t("mobile.locations.copy.locations.back"),
  codeLater,
  noCode: t("mobile.locations.copy.locations.noCode"),
  /** `LOC-0213 · 4 locations`: the code, then how many locations are inside at any depth. */
  meta: (code: string | null, inside: number) =>
    `${code ?? codeLater} · ${count(inside)}`,
  insideCount: (n: number) =>
    n === 1
      ? t("mobile.locations.copy.locations.insideCount")
      : t("mobile.locations.copy.locations.insideCount.2", { n }),
  showPath: t("mobile.locations.copy.locations.showPath"),
  hidePath: t("mobile.locations.copy.locations.hidePath"),
  emptyLevel: (name: string) =>
    t("mobile.locations.copy.locations.emptyLevel", { name }),
  addInside: (name: string) =>
    t("mobile.locations.copy.locations.addInside", { name }),
  addToSite: (site: string) =>
    t("mobile.locations.copy.locations.addToSite", { site }),
  rename: t("mobile.locations.copy.locations.rename"),
  move: t("mobile.locations.copy.locations.move"),
  actions: (name: string) =>
    t("mobile.locations.copy.locations.actions", { name }),
  holdForActions: t("mobile.locations.copy.locations.holdForActions"),
  reasonHint: t("mobile.locations.copy.locations.reasonHint"),
};

export const emptySite = {
  title: t("mobile.locations.copy.emptySite.title"),
  canAdd: (site: string) =>
    t("mobile.locations.copy.emptySite.canAdd", { site }),
  readOnly: (site: string) =>
    t("mobile.locations.copy.emptySite.readOnly", { site }),
  add: t("mobile.locations.copy.emptySite.add"),
};

export const search = {
  placeholder: t("mobile.locations.copy.search.placeholder"),
  label: t("mobile.locations.copy.search.label"),
  clear: t("mobile.locations.copy.search.clear"),
  cancel: t("mobile.locations.copy.search.cancel"),
  close: t("mobile.locations.copy.search.close"),
  everywhere: (site: string) =>
    t("mobile.locations.copy.search.everywhere", { site }),
  noResults: (query: string) =>
    t("mobile.locations.copy.search.noResults", { query }),
  help: t("mobile.locations.copy.search.help"),
  reset: t("mobile.locations.copy.search.reset"),
};

/** A row's sync state; Synced shows nothing. */
export const rowPill: Record<Exclude<SyncState, "synced">, string> = {
  saved_on_device: t("mobile.locations.copy.rowPill.saved_on_device"),
  queued: t("mobile.locations.copy.rowPill.queued"),
  uploading: t("mobile.locations.copy.rowPill.uploading"),
  needs_review: t("mobile.locations.copy.rowPill.needs_review"),
};

export const recordSynced = t("mobile.locations.copy.recordSynced");

/** Why a location needs review, in one plain sentence. */
export function refusalText(refusal: Refusal | null): string {
  if (!refusal) return t("mobile.locations.copy.refusalText");
  switch (refusal.reason) {
    case "not_allowed":
      return t("mobile.locations.copy.refusalText.2");
    case "not_a_member":
      return t("mobile.locations.copy.refusalText.3");
    case "invalid":
      switch (refusal.detail) {
        case "location_cycle":
          return t("mobile.locations.copy.refusalText.4");
        case "location_parent_missing":
          return t("mobile.locations.copy.refusalText.5");
        case "location_parent_other_site":
          return t("mobile.locations.copy.refusalText.6");
      }
      return t("mobile.locations.copy.refusalText.7");
    default:
      return t("mobile.locations.copy.refusalText.8");
  }
}

export const locationForm = {
  title: t("mobile.locations.copy.locationForm.title"),
  add: t("mobile.locations.copy.locationForm.add"),
  cancel: t("mobile.locations.copy.locationForm.cancel"),
  close: t("mobile.locations.copy.locationForm.close"),
  name: t("mobile.locations.copy.locationForm.name"),
  namePlaceholder: t("mobile.locations.copy.locationForm.namePlaceholder"),
  nameInlinePlaceholder: t(
    "mobile.locations.copy.locationForm.nameInlinePlaceholder",
  ),
  code: t("mobile.locations.copy.locationForm.code"),
  codeLater,
  inside: t("mobile.locations.copy.locationForm.inside"),
  noCodeYet: t("mobile.locations.copy.locationForm.noCodeYet"),
  codeHelp: t("mobile.locations.copy.locationForm.codeHelp"),
  noSignal: {
    title: t("mobile.locations.copy.locationForm.noSignal.title"),
    body: t("mobile.locations.copy.locationForm.noSignal.body"),
  },
};

export const renameDialog = {
  title: t("mobile.locations.copy.renameDialog.title"),
  name: t("mobile.locations.copy.renameDialog.name"),
  keepsCode: (code: string | null) =>
    code
      ? t("mobile.locations.copy.renameDialog.keepsCode", { code })
      : t("mobile.locations.copy.renameDialog.keepsCode.2"),
  cancel: t("mobile.locations.copy.renameDialog.cancel"),
  rename: t("mobile.locations.copy.renameDialog.rename"),
};

export const movePicker = {
  title: (name: string) =>
    t("mobile.locations.copy.movePicker.title", { name }),
  nowIn: t("mobile.locations.copy.movePicker.nowIn"),
  nowHere: t("mobile.locations.copy.movePicker.nowHere"),
  topLevel: t("mobile.locations.copy.movePicker.topLevel"),
  insideItself: t("mobile.locations.copy.movePicker.insideItself"),
  open: (name: string) => t("mobile.locations.copy.movePicker.open", { name }),
  up: t("mobile.locations.copy.movePicker.up"),
  newPath: t("mobile.locations.copy.movePicker.newPath"),
  choose: (name: string) =>
    t("mobile.locations.copy.movePicker.choose", { name }),
  history: (name: string) =>
    t("mobile.locations.copy.movePicker.history", { name }),
  moveHere: t("mobile.locations.copy.movePicker.moveHere"),
  cancel: t("mobile.locations.copy.movePicker.cancel"),
  close: t("mobile.locations.copy.movePicker.close"),
  moved: (name: string, into: string) =>
    t("mobile.locations.copy.movePicker.moved", { name, into }),
};
