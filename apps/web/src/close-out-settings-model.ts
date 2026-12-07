import {
  type CloseOutField,
  type CloseOutSetting,
  type CloseOutSettingInput,
  closeOutFieldLabels,
  closeOutFields,
  DEFAULT_CLOSE_OUT_RULES,
  MAX_PICK_NAME_LENGTH,
  OTHER_LABEL,
  type PickList,
  pickLists,
  type WorkType,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import { closeOutSettingsCopy as words } from "./close-out-settings-copy.ts";
import type { CloseOutSettingApiError } from "./work-orders-api.ts";

// Settings › Close-out (#162; WO rules 10, 11 and 23): an Admin's draft of
// each work type's required fields, Close automatically and its three pick
// lists, saved whole with the version check. Keys are never removed (retire
// instead), and every list holds at most 8 choices with Other last.

/** WO rule 23: 8 choices or fewer, Other included. */
export const MAX_CHOICES = 8;
const MAX_LIVE = MAX_CHOICES - 1;

export interface PickRowDraft {
  /** Stable local React key: the entry's key, or a temporary id for a new one. */
  id: string;
  /** The saved key, or null for an entry added here. */
  key: string | null;
  name: string;
  retired: boolean;
}

export interface TypeDraft {
  required: CloseOutField[];
  close_automatically: boolean;
  lists: Record<PickList, PickRowDraft[]>;
}

export type SettingDraft = Record<WorkType, TypeDraft>;

export function draftOfSetting(setting: CloseOutSetting): SettingDraft {
  const out: Partial<SettingDraft> = {};
  for (const type of workTypes) {
    const lists: Partial<Record<PickList, PickRowDraft[]>> = {};
    for (const which of pickLists)
      lists[which] = setting.lists[type][which].map((e) => ({
        id: e.key,
        key: e.key,
        name: e.name,
        retired: e.retired_at !== null,
      }));
    out[type] = {
      required: [...setting.rules[type].required],
      close_automatically: setting.rules[type].close_automatically,
      lists: lists as Record<PickList, PickRowDraft[]>,
    };
  }
  return out as SettingDraft;
}

export function toSettingInput(
  version: number,
  draft: SettingDraft,
): CloseOutSettingInput {
  const rules = {} as CloseOutSettingInput["rules"];
  const lists = {} as CloseOutSettingInput["lists"];
  for (const type of workTypes) {
    const d = draft[type];
    rules[type] = {
      required: closeOutFields.filter((f) => d.required.includes(f)),
      close_automatically: d.close_automatically,
    };
    lists[type] = {
      problem: d.lists.problem.map(entryInput),
      cause: d.lists.cause.map(entryInput),
      remedy: d.lists.remedy.map(entryInput),
    };
  }
  return { version, rules, lists };
}

const entryInput = (row: PickRowDraft) => ({
  key: row.key,
  name: row.name.trim(),
  retired: row.retired,
});

export function isSettingDirty(
  setting: CloseOutSetting,
  draft: SettingDraft,
): boolean {
  const saved = toSettingInput(setting.version, draftOfSetting(setting));
  return (
    JSON.stringify(saved) !==
    JSON.stringify(toSettingInput(setting.version, draft))
  );
}

function withType(
  draft: SettingDraft,
  type: WorkType,
  change: (t: TypeDraft) => TypeDraft,
): SettingDraft {
  return { ...draft, [type]: change(draft[type]) };
}

function withList(
  draft: SettingDraft,
  type: WorkType,
  which: PickList,
  change: (rows: PickRowDraft[]) => PickRowDraft[],
): SettingDraft {
  return withType(draft, type, (t) => ({
    ...t,
    lists: { ...t.lists, [which]: change(t.lists[which]) },
  }));
}

export function toggleRequired(
  draft: SettingDraft,
  type: WorkType,
  field: CloseOutField,
): SettingDraft {
  return withType(draft, type, (t) => ({
    ...t,
    required: t.required.includes(field)
      ? t.required.filter((f) => f !== field)
      : closeOutFields.filter((f) => f === field || t.required.includes(f)),
  }));
}

export function setCloseAutomatically(
  draft: SettingDraft,
  type: WorkType,
  on: boolean,
): SettingDraft {
  return withType(draft, type, (t) => ({ ...t, close_automatically: on }));
}

/** The type's required fields and Close automatically are Hum's default. */
export function rulesAreDefault(draft: SettingDraft, type: WorkType): boolean {
  const hum = DEFAULT_CLOSE_OUT_RULES[type];
  const t = draft[type];
  return (
    t.close_automatically === hum.close_automatically &&
    closeOutFields.every(
      (f) => t.required.includes(f) === hum.required.includes(f),
    )
  );
}

/** Puts the type's required fields and Close automatically back; lists stay. */
export function resetRules(draft: SettingDraft, type: WorkType): SettingDraft {
  const hum = DEFAULT_CLOSE_OUT_RULES[type];
  return withType(draft, type, (t) => ({
    ...t,
    required: closeOutFields.filter((f) => hum.required.includes(f)),
    close_automatically: hum.close_automatically,
  }));
}

const liveCount = (rows: readonly PickRowDraft[]) =>
  rows.filter((r) => !r.retired).length;

/** Room for one more live choice (Other takes the 8th place). */
export function hasRoom(rows: readonly PickRowDraft[]): boolean {
  return liveCount(rows) < MAX_LIVE;
}

export function addPick(
  draft: SettingDraft,
  type: WorkType,
  which: PickList,
  name: string,
  tempId: string,
): SettingDraft {
  const trimmed = name.trim();
  if (!trimmed || !hasRoom(draft[type].lists[which])) return draft;
  return withList(draft, type, which, (rows) => [
    ...rows,
    { id: tempId, key: null, name: trimmed, retired: false },
  ]);
}

export function renamePick(
  draft: SettingDraft,
  type: WorkType,
  which: PickList,
  id: string,
  name: string,
): SettingDraft {
  return withList(draft, type, which, (rows) =>
    rows.map((r) => (r.id === id ? { ...r, name } : r)),
  );
}

/**
 * Retire or restore one choice. A choice added here and never saved has no
 * key, so retiring it simply takes it off the draft; restoring needs room.
 */
export function toggleRetired(
  draft: SettingDraft,
  type: WorkType,
  which: PickList,
  id: string,
): SettingDraft {
  const rows = draft[type].lists[which];
  const row = rows.find((r) => r.id === id);
  if (!row) return draft;
  if (row.key === null)
    return withList(draft, type, which, (all) =>
      all.filter((r) => r.id !== id),
    );
  if (row.retired && !hasRoom(rows)) return draft;
  return withList(draft, type, which, (all) =>
    all.map((r) => (r.id === id ? { ...r, retired: !r.retired } : r)),
  );
}

/**
 * Swap a live choice with the nearest live one above or below it; retired
 * choices keep their places in the saved order.
 */
export function movePick(
  draft: SettingDraft,
  type: WorkType,
  which: PickList,
  id: string,
  delta: -1 | 1,
): SettingDraft {
  const rows = draft[type].lists[which];
  const from = rows.findIndex((r) => r.id === id && !r.retired);
  if (from < 0) return draft;
  let to = from + delta;
  while (rows[to]?.retired) to += delta;
  const target = rows[to];
  const row = rows[from];
  if (!target || !row) return draft;
  return withList(draft, type, which, (all) =>
    all.map((r, i) => (i === from ? target : i === to ? row : r)),
  );
}

/** `6 of 8 choices · Other is always last`. */
export function listCountLine(rows: readonly PickRowDraft[]): string {
  return words.listCount(liveCount(rows), MAX_CHOICES);
}

const listWord = (which: PickList) => words.listHeading[which].toLowerCase();

/** The first thing to fix before saving, named by type and list. */
export function settingDraftError(draft: SettingDraft): string | null {
  for (const type of workTypes)
    for (const which of pickLists) {
      const rows = draft[type].lists[which];
      const typeName = workTypeLabels[type];
      const list = listWord(which);
      for (const r of rows) {
        const name = r.name.trim();
        if (name === "") return words.blankError(list, typeName);
        if ([...name].length > MAX_PICK_NAME_LENGTH)
          return words.tooLongError(list, typeName);
      }
      if (liveCount(rows) > MAX_LIVE)
        return words.fullError(list, typeName, MAX_CHOICES);
      const live = [
        OTHER_LABEL.toLowerCase(),
        ...rows
          .filter((r) => !r.retired)
          .map((r) => r.name.trim().toLowerCase()),
      ];
      if (new Set(live).size !== live.length)
        return words.duplicateError(list, typeName);
    }
  return null;
}

export function settingFailureMessage(
  err: CloseOutSettingApiError | "offline" | "other",
): string {
  if (err === "offline") return words.offlineNote;
  if (err === "other") return words.genericError;
  switch (err.error) {
    case "closeout_setting_changed":
      return words.staleError;
    case "closeout_entry_kept":
      return words.keptError;
    case "closeout_entry_name_taken":
      return words.nameTakenError;
    default:
      return words.genericError;
  }
}

/** The required-field rows in the order people see them. */
export function requiredRows(
  t: TypeDraft,
): { field: CloseOutField; label: string; on: boolean }[] {
  return closeOutFields.map((field) => ({
    field,
    label: closeOutFieldLabels[field],
    on: t.required.includes(field),
  }));
}

/** Live choices for display, then retired ones (kept, never removed). */
export function splitRows(rows: readonly PickRowDraft[]): {
  live: PickRowDraft[];
  retired: PickRowDraft[];
} {
  return {
    live: rows.filter((r) => !r.retired),
    retired: rows.filter((r) => r.retired),
  };
}
