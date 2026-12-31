import { perLanguage } from "@hum/i18n";
import {
  englishRecordText,
  recordKeyAt,
  recordText,
  t,
} from "@hum/i18n/session";
import type { ChecklistGate } from "./checklist.ts";
import type { DraftState } from "./close-out-draft.ts";
import { viewerMay } from "./guests.ts";
import { isObject } from "./parse.ts";
import { type Action, can, type Role } from "./roles.ts";
import { mayWorkOn, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";
import {
  isLocked,
  type ReasonProblem,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";
import { isWorkType, type WorkType, workTypes } from "./work-orders.ts";

// Close-out by hand (#162; WO rules 10, 11 and 23). What a technician
// records to mark a work order Complete, the fields each work type requires
// at a site, and confirming it, by the technician or, when they can't, by a
// Planner, Supervisor, Manager or Admin in their place (Q8).

/** The fields a site can require, in the order people see them. */
export const closeOutFields = [
  "problem",
  "cause",
  "remedy",
  "time",
  "parts",
  "checklist",
] as const;
export type CloseOutField = (typeof closeOutFields)[number];

export const closeOutFieldLabels: Record<CloseOutField, string> = perLanguage(
  () => ({
    problem: t("session.close-out.closeOutFieldLabels.problem"),
    cause: t("session.close-out.closeOutFieldLabels.cause"),
    remedy: t("session.close-out.closeOutFieldLabels.remedy"),
    time: t("session.close-out.closeOutFieldLabels.time"),
    parts: t("session.close-out.closeOutFieldLabels.parts"),
    checklist: t("session.close-out.closeOutFieldLabels.checklist"),
  }),
);

/**
 * Fields a person types, so a person confirms them. Time comes from each
 * person's own timer and the checklist from its steps: nothing to confirm.
 */
const TYPED: readonly CloseOutField[] = ["problem", "cause", "remedy", "parts"];

export function isCloseOutField(value: unknown): value is CloseOutField {
  return (closeOutFields as readonly unknown[]).includes(value);
}

export interface CloseOutRule {
  required: CloseOutField[];
  /** WO rule 10: Closed once Complete with its close-out confirmed. */
  close_automatically: boolean;
}

/**
 * WO rule 11 for Breakdown, Corrective, Preventive and Inspection. Safety
 * starts like Corrective and Improvement like Preventive (product lead,
 * #162). The note is optional on every work type. An Admin changes any of
 * them per work type at the site.
 */
const FIVE: CloseOutField[] = ["problem", "cause", "remedy", "time", "parts"];
const ROUTINE_FIELDS: CloseOutField[] = ["checklist", "time"];

export const DEFAULT_CLOSE_OUT_RULES: Readonly<Record<WorkType, CloseOutRule>> =
  {
    breakdown: { required: [...FIVE], close_automatically: false },
    corrective: { required: [...FIVE], close_automatically: false },
    preventive: { required: [...ROUTINE_FIELDS], close_automatically: false },
    inspection: { required: [...ROUTINE_FIELDS], close_automatically: false },
    safety: { required: [...FIVE], close_automatically: false },
    improvement: { required: [...ROUTINE_FIELDS], close_automatically: false },
  };

// Problem, cause and remedy lists (WO rule 23): per work type, per site,
// each ending in "Other", which asks for a short description.

export const pickLists = ["problem", "cause", "remedy"] as const;
export type PickList = (typeof pickLists)[number];

/** Always last on every list, never stored on it. */
export const OTHER_KEY = "other";
export const OTHER_LABEL = t("session.close-out.OTHER_LABEL");
export const OTHER_HINT = t("session.close-out.OTHER_HINT");

/**
 * A cause the crew looked for and couldn't establish (#1725): an answer of
 * its own on every cause list, never stored on one. It is what the person
 * recording the repair said, not proof of anything; no answer stays null.
 */
export const UNKNOWN_CAUSE_KEY = "unknown";
export const unknownCauseLabel = () =>
  t("session.failedComponent.causeUnknown");

const isUnknownCause = (which: PickList, key: string) =>
  which === "cause" && key === UNKNOWN_CAUSE_KEY;

export interface PickEntry {
  /** Stays when the name changes. */
  key: string;
  name: string;
  /** Retired: not offered for new close-outs, kept on old ones. Never removed. */
  retired_at: string | null;
  retired_by: string | null;
}

export type PickLists = Record<PickList, PickEntry[]>;

const entries = (...names: Array<[string, string]>): PickEntry[] =>
  names.map(([key, name]) => ({
    key,
    name,
    retired_at: null,
    retired_by: null,
  }));

const FAILURE: PickLists = perLanguage(() => ({
  problem: entries(
    ["not_running", t("session.close-out.FAILURE.problem")],
    ["leaking", t("session.close-out.FAILURE.problem.2")],
    ["noise", t("session.close-out.FAILURE.problem.3")],
    ["overheating", t("session.close-out.FAILURE.problem.4")],
    ["electrical", t("session.close-out.FAILURE.problem.5")],
    ["broken", t("session.close-out.FAILURE.problem.6")],
  ),
  cause: entries(
    ["past_life", t("session.close-out.FAILURE.cause")],
    ["wear", t("session.close-out.FAILURE.cause.2")],
    ["lubrication", t("session.close-out.FAILURE.cause.3")],
    ["contamination", t("session.close-out.FAILURE.cause.4")],
    ["misalignment", t("session.close-out.FAILURE.cause.5")],
    ["operation", t("session.close-out.FAILURE.cause.6")],
    ["design", t("session.close-out.FAILURE.cause.7")],
  ),
  remedy: entries(
    ["replaced", t("session.close-out.FAILURE.remedy")],
    ["repaired", t("session.close-out.FAILURE.remedy.2")],
    ["adjusted", t("session.close-out.FAILURE.remedy.3")],
    ["tightened", t("session.close-out.FAILURE.remedy.4")],
    ["cleaned", t("session.close-out.FAILURE.remedy.5")],
    ["lubricated", t("session.close-out.FAILURE.remedy.6")],
    ["reset", t("session.close-out.FAILURE.remedy.7")],
  ),
}));

const ROUTINE: PickLists = perLanguage(() => ({
  problem: entries(
    ["worn", t("session.close-out.ROUTINE.problem")],
    ["leaking", t("session.close-out.ROUTINE.problem.2")],
    ["loose", t("session.close-out.ROUTINE.problem.3")],
    ["out_of_limits", t("session.close-out.ROUTINE.problem.4")],
  ),
  cause: entries(
    ["wear", t("session.close-out.ROUTINE.cause")],
    ["lubrication", t("session.close-out.ROUTINE.cause.2")],
    ["contamination", t("session.close-out.ROUTINE.cause.3")],
  ),
  remedy: entries(
    ["replaced", t("session.close-out.ROUTINE.remedy")],
    ["adjusted", t("session.close-out.ROUTINE.remedy.2")],
    ["cleaned", t("session.close-out.ROUTINE.remedy.3")],
    ["lubricated", t("session.close-out.ROUTINE.remedy.4")],
    ["follow_up", t("session.close-out.ROUTINE.remedy.5")],
  ),
}));

/**
 * The starter lists Hum ships for each work type (WO rule 23): editable
 * defaults, plain words, 8 choices or fewer with Other, which is always
 * last. Breakdown, Corrective and Safety share one set; its causes are the
 * design lead's board (product lead, #162).
 */
export const DEFAULT_PICK_LISTS: Readonly<Record<WorkType, PickLists>> =
  perLanguage(() => ({
    breakdown: { ...FAILURE },
    corrective: { ...FAILURE },
    preventive: { ...ROUTINE },
    inspection: { ...ROUTINE },
    safety: { ...FAILURE },
    improvement: {
      problem: entries(
        ["slow", t("session.close-out.DEFAULT_PICK_LISTS.improvement.problem")],
        [
          "access",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.problem.2"),
        ],
        [
          "repeat",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.problem.3"),
        ],
      ),
      cause: entries(
        ["design", t("session.close-out.DEFAULT_PICK_LISTS.improvement.cause")],
        [
          "layout",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.cause.2"),
        ],
        ["wear", t("session.close-out.DEFAULT_PICK_LISTS.improvement.cause.3")],
      ),
      remedy: entries(
        [
          "modified",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.remedy"),
        ],
        [
          "upgraded",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.2"),
        ],
        [
          "added",
          t("session.close-out.DEFAULT_PICK_LISTS.improvement.remedy.3"),
        ],
      ),
    },
  }));

export interface CloseOutSetting {
  rules: Record<WorkType, CloseOutRule>;
  lists: Record<WorkType, PickLists>;
  /** The site's names for parts that fail (#1725), for every work type that asks. */
  components: PickEntry[];
  /** 0 while the site uses the defaults. */
  version: number;
}

export const defaultCloseOutSetting: CloseOutSetting = perLanguage(() => ({
  rules: { ...DEFAULT_CLOSE_OUT_RULES },
  lists: { ...DEFAULT_PICK_LISTS },
  components: [],
  version: 0,
}));

/** The entries people may pick now, in the order they see them. */
export function livePicks(list: readonly PickEntry[]): PickEntry[] {
  return list.filter((e) => e.retired_at === null);
}

export interface PickOption {
  key: string;
  name: string;
  /** Only Other's: it asks for the words. */
  hint: string | null;
}

/** What a list offers: its live entries in order, Cause unknown on a cause list, then Other, always last. */
export function pickOptions(
  list: readonly PickEntry[],
  which: PickList,
): PickOption[] {
  return [
    ...livePicks(list).map((e) => ({ key: e.key, name: e.name, hint: null })),
    ...(which === "cause"
      ? [{ key: UNKNOWN_CAUSE_KEY, name: unknownCauseLabel(), hint: null }]
      : []),
    { key: OTHER_KEY, name: OTHER_LABEL, hint: OTHER_HINT },
  ];
}

// Reading values.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const have = Object.keys(value);
  return have.length === keys.length && have.every((k) => keys.includes(k));
}

const chars = (text: string) => [...text].length;
const isText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= 4 * max && !v.includes("\0");
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

function ruleOf(value: unknown): CloseOutRule | null {
  if (
    !isObject(value) ||
    !exactKeys(value, ["required", "close_automatically"])
  )
    return null;
  const { required, close_automatically } = value;
  if (
    !Array.isArray(required) ||
    !required.every(isCloseOutField) ||
    new Set(required).size !== required.length ||
    typeof close_automatically !== "boolean"
  )
    return null;
  return {
    required: closeOutFields.filter((f) => required.includes(f)),
    close_automatically,
  };
}

function pickEntryOf(value: unknown): PickEntry | null {
  if (!isObject(value)) return null;
  const { key, name, retired_at, retired_by } = value;
  if (typeof key !== "string" || typeof name !== "string") return null;
  return {
    key,
    name,
    retired_at: typeof retired_at === "string" ? retired_at : null,
    retired_by: typeof retired_by === "string" ? retired_by : null,
  };
}

function byType<T>(
  value: unknown,
  read: (v: unknown) => T | null,
): Record<WorkType, T> | null {
  if (!isObject(value)) return null;
  const out: Partial<Record<WorkType, T>> = {};
  for (const type of workTypes) {
    const read1 = read(value[type]);
    if (read1 === null) return null;
    out[type] = read1;
  }
  return out as Record<WorkType, T>;
}

function pickListOf(value: unknown): PickEntry[] | null {
  if (!Array.isArray(value)) return null;
  const read = value.map(pickEntryOf);
  return read.every((e) => e !== null) ? read : null;
}

function pickListsOf(value: unknown): PickLists | null {
  if (!isObject(value)) return null;
  const out: Partial<PickLists> = {};
  for (const which of pickLists) {
    const list = pickListOf(value[which]);
    if (!list) return null;
    out[which] = list;
  }
  return out as PickLists;
}

/** A site's setting from its row (or the API), or null when it doesn't read. */
export function parseCloseOutSetting(value: unknown): CloseOutSetting | null {
  if (!isObject(value)) return null;
  const rules = byType(value.rules, ruleOf);
  const lists = byType(value.lists, pickListsOf);
  // A copy saved before the component list existed has none (#1725).
  const components = pickListOf(value.components ?? []);
  if (!rules || !lists || !components) return null;
  for (const type of workTypes) {
    for (const field of pickLists) {
      for (const entry of lists[type][field]) {
        entry.name = recordText(
          recordKeyAt(value.name_keys, `${type}.${field}.${entry.key}`),
          entry.name,
        );
      }
    }
  }
  return {
    rules,
    lists,
    components,
    version: typeof value.version === "number" ? value.version : 0,
  };
}

// The close-out itself.

/** A pick from a list: the entry's name as given, or Other with its words. */
export interface PickValue {
  key: string;
  text: string;
}

/** A part typed with a quantity, kept as typed until the catalogue (Q11). */
export interface PartUsed {
  name: string;
  quantity: number;
  /** On a route's work order, the stop's asset the part went into (#522). */
  asset_id?: string;
}

export const confirmReasons = ["has_left", "access_ended", "other"] as const;
export type ConfirmReason = (typeof confirmReasons)[number];

export const confirmReasonLabels: Record<ConfirmReason, string> = perLanguage(
  () => ({
    has_left: t("session.close-out.confirmReasonLabels.has_left"),
    access_ended: t("session.close-out.confirmReasonLabels.access_ended"),
    other: t("session.close-out.confirmReasonLabels.other"),
  }),
);

/**
 * The part of the machine that failed (#1725), as the crew names it: one of
 * the machine's own component assets, or a name from the site's list, which
 * makes no asset. `text` is the name when it was recorded and outlives a
 * rename. It never moves the work order or its cost to that asset, and a
 * part issued to the job never sets it.
 */
export type FailedComponent =
  | { kind: "asset"; asset_id: string; text: string }
  | { kind: "entry"; key: string; text: string };

export interface CloseOutValues {
  problem: PickValue | null;
  cause: PickValue | null;
  remedy: PickValue | null;
  /** Null: not given. Empty: "No parts used", an explicit answer. */
  parts_used: PartUsed[] | null;
  note: string | null;
  /** Null or left out: none recorded, as on every close-out before #1725. */
  component?: FailedComponent | null;
}

export const closeOutValueFields = [
  "problem",
  "cause",
  "remedy",
  "parts_used",
  "note",
  "component",
] as const satisfies readonly (keyof CloseOutValues)[];

export interface CloseOut extends CloseOutValues {
  /** The work order's id: one close-out per work order. */
  id: string;
  site_id: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  confirmed_by_name: string | null;
  /** Confirmed in this person's place (Q8), with why. */
  confirmed_for: string | null;
  confirmed_for_name: string | null;
  confirm_reason: ConfirmReason | null;
  confirm_note: string | null;
  version: number;
}

export const MAX_PICK_NAME_LENGTH = 120;
export const MAX_OTHER_LENGTH = 200;
export const MAX_PART_NAME_LENGTH = 200;
export const MAX_PARTS = 100;
export const MAX_PART_QUANTITY = 1_000_000;
export const MAX_CLOSE_OUT_NOTE_LENGTH = 2000;
export const MAX_CONFIRM_NOTE_LENGTH = 500;

function pickValueOf(value: unknown): PickValue | null | undefined {
  if (value === null) return null;
  if (
    !isObject(value) ||
    !exactKeys(value, ["key", "text"]) ||
    typeof value.key !== "string" ||
    !KEY.test(value.key) ||
    !isText(value.text, MAX_OTHER_LENGTH)
  )
    return undefined;
  return { key: value.key, text: value.text };
}

function componentOf(value: unknown): FailedComponent | null | undefined {
  if (value === null) return null;
  if (!isObject(value) || !isText(value.text, MAX_OTHER_LENGTH))
    return undefined;
  if (
    value.kind === "asset" &&
    exactKeys(value, ["kind", "asset_id", "text"])
  ) {
    const asset = id(value.asset_id);
    return asset
      ? { kind: "asset", asset_id: asset, text: value.text }
      : undefined;
  }
  return value.kind === "entry" &&
    exactKeys(value, ["kind", "key", "text"]) &&
    typeof value.key === "string" &&
    KEY.test(value.key)
    ? { kind: "entry", key: value.key, text: value.text }
    : undefined;
}

const PART_ASSET =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function partsOf(value: unknown): PartUsed[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > MAX_PARTS) return undefined;
  const out: PartUsed[] = [];
  for (const p of value) {
    if (
      !isObject(p) ||
      !(
        exactKeys(p, ["name", "quantity"]) ||
        (exactKeys(p, ["name", "quantity", "asset_id"]) &&
          typeof p.asset_id === "string" &&
          PART_ASSET.test(p.asset_id))
      ) ||
      !isText(p.name, MAX_PART_NAME_LENGTH) ||
      typeof p.quantity !== "number" ||
      !Number.isFinite(p.quantity)
    )
      return undefined;
    out.push({
      name: p.name,
      quantity: p.quantity,
      ...(typeof p.asset_id === "string" && {
        asset_id: p.asset_id.toLowerCase(),
      }),
    });
  }
  return out;
}

export type CloseOutChanges = Partial<CloseOutValues>;

/** Close-out fields from the API or a phone: only these, each well formed. */
export function parseCloseOutChanges(value: unknown): CloseOutChanges | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (
    keys.length === 0 ||
    keys.some((k) => !(closeOutValueFields as readonly string[]).includes(k))
  )
    return null;
  const out: CloseOutChanges = {};
  for (const which of pickLists)
    if (which in value) {
      const pick = pickValueOf(value[which]);
      if (pick === undefined) return null;
      out[which] = pick;
    }
  if ("parts_used" in value) {
    const parts = partsOf(value.parts_used);
    if (parts === undefined) return null;
    out.parts_used = parts;
  }
  if ("note" in value) {
    const note = value.note;
    if (note !== null && !isText(note, MAX_CLOSE_OUT_NOTE_LENGTH)) return null;
    out.note = note;
  }
  if ("component" in value) {
    const component = componentOf(value.component);
    if (component === undefined) return null;
    out.component = component;
  }
  return out;
}

export type CloseOutProblem =
  | ReasonProblem
  | "entry_unknown"
  | "part_name_blank"
  | "quantity"
  | "too_many_parts";

export type CloseOutValueField = (typeof closeOutValueFields)[number];

const isQuantity = (q: number) =>
  Number.isFinite(q) &&
  q > 0 &&
  q <= MAX_PART_QUANTITY &&
  Number(q.toFixed(3)) === q;

export const failedComponentLabel = () => t("session.failedComponent.label");

/** The work types that ask which component failed (#1725). */
export const componentOffered = (workType: string): boolean =>
  workType === "breakdown" || workType === "corrective";

interface ComponentAsset {
  id: string;
  parent_id?: string | null;
  name: string;
  code: string | null;
  state: string;
}

/** What a failed component may name on one work order. */
export interface ComponentsKnown {
  workType: string;
  /** The work order's asset; only what sits inside it is its component. */
  assetId: string | null;
  assets: readonly ComponentAsset[];
  /** The site's own list. */
  entries: readonly PickEntry[];
}

/** Everything inside an asset, at any depth, in the order given. */
function assetsInside(
  assetId: string | null,
  assets: readonly ComponentAsset[],
): ComponentAsset[] {
  if (assetId === null) return [];
  const inside = new Set([assetId]);
  for (let size = 0; size !== inside.size; ) {
    size = inside.size;
    for (const a of assets)
      if (a.parent_id && inside.has(a.parent_id)) inside.add(a.id);
  }
  inside.delete(assetId);
  return assets.filter((a) => inside.has(a.id));
}

export interface ComponentChoice {
  /** Stable among the choices, for a select's value or a list's key. */
  id: string;
  value: FailedComponent;
  name: string;
  /** The asset's code; null for a name from the site's list. */
  code: string | null;
}

export const componentId = (c: FailedComponent): string =>
  c.kind === "asset" ? `asset:${c.asset_id}` : `entry:${c.key}`;

/**
 * The components a person can pick: the machine's own, less retired ones,
 * then the site's live list. None on a work type that doesn't ask.
 */
export function componentChoices(known: ComponentsKnown): ComponentChoice[] {
  if (!componentOffered(known.workType)) return [];
  const choice = (
    value: FailedComponent,
    code: string | null,
  ): ComponentChoice => ({
    id: componentId(value),
    value,
    name: value.text,
    code,
  });
  return [
    ...assetsInside(known.assetId, known.assets)
      .filter((a) => a.state !== "retired")
      .map((a) =>
        choice({ kind: "asset", asset_id: a.id, text: a.name }, a.code),
      ),
    ...livePicks(known.entries).map((e) =>
      choice({ kind: "entry", key: e.key, text: e.name }, null),
    ),
  ];
}

/** The name a component goes by now, or null when the work order can't name it. */
function componentName(
  component: FailedComponent,
  known: ComponentsKnown | undefined,
): string | null {
  if (!known || !componentOffered(known.workType)) return null;
  // Retired since it was picked with no signal is still what was picked.
  return component.kind === "asset"
    ? (assetsInside(known.assetId, known.assets).find(
        (a) => a.id === component.asset_id,
      )?.name ?? null)
    : (known.entries.find((e) => e.key === component.key)?.name ?? null);
}

/**
 * What is wrong with close-out fields typed by hand, or null. A pick names
 * an entry on the work type's list at the site (retired ones too: it was
 * offered when it was picked), Cause unknown for the cause, or Other with a
 * short description. A failed component is one `components` holds; without
 * them none can be named.
 */
export function closeOutChangesProblem(
  changes: CloseOutChanges,
  lists: PickLists,
  components?: ComponentsKnown,
): { field: CloseOutValueField; problem: CloseOutProblem } | null {
  for (const which of pickLists) {
    const pick = changes[which];
    if (!pick) continue;
    if (pick.key === OTHER_KEY) {
      const typed = pick.text.trim();
      if (typed === "") return { field: which, problem: "blank" };
      if (chars(typed) > MAX_OTHER_LENGTH)
        return { field: which, problem: "too_long" };
    } else if (
      !isUnknownCause(which, pick.key) &&
      !lists[which].some((e) => e.key === pick.key)
    )
      return { field: which, problem: "entry_unknown" };
  }
  if (
    changes.component &&
    componentName(changes.component, components) === null
  )
    return { field: "component", problem: "entry_unknown" };
  if (changes.parts_used) {
    if (changes.parts_used.length > MAX_PARTS)
      return { field: "parts_used", problem: "too_many_parts" };
    for (const part of changes.parts_used) {
      const name = part.name.trim();
      if (name === "")
        return { field: "parts_used", problem: "part_name_blank" };
      if (chars(name) > MAX_PART_NAME_LENGTH)
        return { field: "parts_used", problem: "too_long" };
      if (!isQuantity(part.quantity))
        return { field: "parts_used", problem: "quantity" };
    }
  }
  if (changes.note && chars(changes.note.trim()) > MAX_CLOSE_OUT_NOTE_LENGTH)
    return { field: "note", problem: "too_long" };
  return null;
}

/**
 * The fields as Hum stores them: a list entry or component takes its name now, Other
 * and part names are trimmed, a blank note is none. Call after
 * `closeOutChangesProblem` finds nothing.
 */
export function normaliseCloseOutChanges(
  changes: CloseOutChanges,
  lists: PickLists,
  components?: ComponentsKnown,
): CloseOutChanges {
  const out: CloseOutChanges = {};
  for (const which of pickLists) {
    if (!(which in changes)) continue;
    const pick = changes[which] ?? null;
    out[which] =
      pick === null
        ? null
        : pick.key === OTHER_KEY
          ? { key: OTHER_KEY, text: pick.text.trim() }
          : {
              key: pick.key,
              text: isUnknownCause(which, pick.key)
                ? englishRecordText("session.failedComponent.causeUnknown")
                : (lists[which].find((e) => e.key === pick.key)?.name ??
                  pick.text),
            };
  }
  if ("parts_used" in changes)
    out.parts_used =
      changes.parts_used?.map((p) => ({
        name: p.name.trim(),
        quantity: p.quantity,
        ...(p.asset_id !== undefined && { asset_id: p.asset_id }),
      })) ?? null;
  if ("note" in changes) {
    const note = changes.note?.trim() ?? "";
    out.note = note === "" ? null : note;
  }
  if ("component" in changes) {
    const component = changes.component ?? null;
    out.component = component && {
      ...component,
      text: componentName(component, components) ?? component.text,
    };
  }
  return out;
}

export function closeOutOf(row: unknown): CloseOut | null {
  if (!isObject(row)) return null;
  const orderId = id(row.id);
  const site = id(row.site_id);
  if (!orderId || !site) return null;
  const pick = (field: PickList) => {
    const value = pickValueOf(row[field]);
    if (!value) return null;
    if (isUnknownCause(field, value.key))
      return { ...value, text: unknownCauseLabel() };
    return {
      ...value,
      text: recordText(recordKeyAt(row.pick_message_keys, field), value.text),
    };
  };
  const parts = partsOf(row.parts_used);
  return {
    id: orderId,
    site_id: site,
    problem: pick("problem"),
    cause: pick("cause"),
    remedy: pick("remedy"),
    parts_used: parts ?? null,
    note: text(row.note),
    component: componentOf(row.component ?? null) ?? null,
    confirmed_at: time(row.confirmed_at),
    confirmed_by: text(row.confirmed_by),
    confirmed_by_name: text(row.confirmed_by_name),
    confirmed_for: id(row.confirmed_for),
    confirmed_for_name: text(row.confirmed_for_name),
    confirm_reason:
      confirmReasons.find((r) => r === row.confirm_reason) ?? null,
    confirm_note: text(row.confirm_note),
    version: typeof row.version === "number" ? row.version : 0,
  };
}

/**
 * A close-out edit or confirm that reached Hum late (WO rule 18): after
 * Close or Cancel, or after its author's access ended. Shown on the work
 * order as late while a Supervisor decides it in the review queue; never
 * written until accepted (product lead, #162; the #158 late-time pattern).
 */
export interface LateCloseOut {
  review_id: string;
  person_id: string;
  kind: "edit" | CloseOutCommand["kind"];
  late_reason: string;
  late_at: string;
  status: "open" | "resolved";
  resolution: "accepted" | "noted" | "rejected" | null;
}

const lateKinds = [
  "edit",
  "confirm",
  "confirm_for",
  "confirm_draft",
  "confirm_draft_for",
  "dismiss_draft",
] as const satisfies readonly LateCloseOut["kind"][];

export function lateCloseOutOf(row: unknown): LateCloseOut | null {
  if (!isObject(row)) return null;
  const review = id(row.review_id);
  const person = id(row.person_id);
  const kind = lateKinds.find((k) => k === row.kind);
  const lateAt = time(row.late_at);
  const status =
    row.status === "open" || row.status === "resolved" ? row.status : null;
  const resolution =
    row.resolution === "accepted" ||
    row.resolution === "noted" ||
    row.resolution === "rejected"
      ? row.resolution
      : null;
  if (
    !review ||
    !person ||
    !kind ||
    !lateAt ||
    !status ||
    typeof row.late_reason !== "string"
  )
    return null;
  return {
    review_id: review,
    person_id: person,
    kind,
    late_reason: row.late_reason,
    late_at: lateAt,
    status,
    resolution,
  };
}

export function emptyCloseOut(workOrderId: string, siteId: string): CloseOut {
  return {
    id: workOrderId,
    site_id: siteId,
    problem: null,
    cause: null,
    remedy: null,
    parts_used: null,
    note: null,
    component: null,
    confirmed_at: null,
    confirmed_by: null,
    confirmed_by_name: null,
    confirmed_for: null,
    confirmed_for_name: null,
    confirm_reason: null,
    confirm_note: null,
    version: 0,
  };
}

// What Complete and Close wait for.

/** What one move waits for: required fields not filled, and the confirm. */
export interface CloseOutNeeds {
  /** Required fields not filled, in the order people see them. */
  missing: CloseOutField[];
  /** A typed field is required and no one has confirmed the close-out. */
  unconfirmed: boolean;
  ready: boolean;
}

/**
 * What Close (by hand or automatically) waits for at the top level, and what
 * Complete waits for in `complete`. They differ only around an AI draft
 * (#165, WO rules 10 and 11): while one is pending Complete goes ahead
 * without the typed fields and the confirm, and Close still waits for both;
 * while one is open (drafting or ready) Close waits for it to be confirmed
 * or dismissed whatever the work type requires.
 */
export interface CloseOutState extends CloseOutNeeds {
  /** An AI draft is drafting or ready (`draftHoldsClose`): Close is unconfirmed until someone decides it. */
  draftOpen: boolean;
  /** What Complete waits for: Close's needs, less what a pending AI draft will fill. */
  complete: CloseOutNeeds & {
    /** The phone can't tell whether Hum drafts here: Complete goes, and Hum decides when the move arrives. */
    humDecides: boolean;
  };
  /** An AI draft is on its way (`draftPendingFor`), none is, or it isn't known here (null). */
  draftPending: boolean | null;
  /** The checklist as given: whether one is attached, its blank required steps and the first, for "Complete" to link to; null when it isn't known here. */
  checklist: ChecklistGate | null;
  /** Which checklist gap holds Complete, so a screen picks its words without working it out again. */
  checklistGap: ChecklistGap | null;
}

/**
 * `none`: the work type requires a checklist and the work order, not made
 * from a PM, has none.
 * `blank_required`: a required step on its checklist has no result.
 */
export type ChecklistGap = "none" | "blank_required";

/**
 * Whether a PM made the work order, for `closeOutMissing`: a row keeps
 * `pm_id` (every PM sets it), a parsed work order its `pm` or `pm_meter`.
 */
export function madeFromPm(order: {
  pm_id?: unknown;
  pm?: unknown;
  pm_meter?: unknown;
}): boolean {
  return (order.pm_id ?? order.pm ?? order.pm_meter ?? null) !== null;
}

/**
 * The checklist gap that holds Complete, or null: a blank required step
 * always does (WO rule 22); having no checklist does only when the work
 * type requires one and no PM made the work order (WO rule 11). A checklist
 * not known here (null) holds nothing: Hum judges it.
 */
export function checklistGap(
  rule: CloseOutRule,
  checklist: ChecklistGate | null,
  fromPm: boolean,
): ChecklistGap | null {
  if (checklist === null) return null;
  if (!checklist.attached)
    return rule.required.includes("checklist") && !fromPm ? "none" : null;
  return checklist.required_left > 0 ? "blank_required" : null;
}

/**
 * What a work order still needs before Complete or Close (WO rules 10, 11
 * and 22): each required field filled (an explicit "No parts used" counts,
 * an empty field never does; time worked is the time people logged), a
 * close-out with typed fields confirmed, every required checklist step with
 * a result whatever the work type's fields, and, when the work type
 * requires Checklist and no PM made the work order (`fromPm`), at least one
 * checklist attached (`checklistGate` from `checklistState`; none given is a
 * work order with no checklist, null is one not known here, which only Hum
 * judges). While an AI draft is pending
 * (`draftPending`, #165), Complete waits for none of the typed fields and
 * no confirm; time and the checklist still hold it, and Close waits for
 * everything. A draft not known to be pending or not (null) lets Complete
 * go and says Hum decides. While the work order's draft (`draftState`) is
 * drafting or ready, Close (by hand or automatically) is unconfirmed
 * whatever the work type requires, so a work type that requires only time
 * worked still waits for the draft to be confirmed or dismissed.
 */
export function closeOutMissing({
  closeOut,
  rule,
  workedMs,
  checklist = NO_CHECKLIST,
  fromPm = false,
  draftPending = false,
  draftState = null,
  catalogueParts = false,
}: {
  closeOut: CloseOutValues | null;
  rule: CloseOutRule;
  workedMs: number;
  checklist?: ChecklistGate | null;
  /** A PM made the work order (`madeFromPm`). */
  fromPm?: boolean;
  draftPending?: boolean | null;
  /** The work order's AI draft as it stands, or null for none. */
  draftState?: DraftState | null;
  catalogueParts?: boolean;
}): CloseOutState {
  const gap = checklistGap(rule, checklist, fromPm);
  const filled: Record<CloseOutField, boolean> = {
    problem: closeOut?.problem != null,
    cause: closeOut?.cause != null,
    remedy: closeOut?.remedy != null,
    parts: catalogueParts || closeOut?.parts_used != null,
    time: workedMs > 0,
    checklist: gap === null,
  };
  const missing = closeOutFields.filter(
    (f) => (rule.required.includes(f) || f === "checklist") && !filled[f],
  );
  const confirmed =
    closeOut !== null &&
    "confirmed_at" in closeOut &&
    (closeOut as CloseOut).confirmed_at !== null;
  const typedUnconfirmed =
    rule.required.some((f) => TYPED.includes(f)) && !confirmed;
  const draftOpen = draftHoldsClose(draftState);
  const unconfirmed = typedUnconfirmed || draftOpen;
  const ready = missing.length === 0 && !unconfirmed;
  const drafted = draftPending !== false;
  const completeMissing = drafted
    ? missing.filter((f) => !TYPED.includes(f))
    : missing;
  const completeReady =
    completeMissing.length === 0 && (drafted || !typedUnconfirmed);
  return {
    missing,
    unconfirmed,
    ready,
    complete: {
      missing: completeMissing,
      unconfirmed: drafted ? false : typedUnconfirmed,
      ready: completeReady,
      humDecides:
        draftPending === null &&
        completeReady &&
        (missing.length > 0 || typedUnconfirmed),
    },
    draftOpen,
    draftPending,
    checklist,
    checklistGap: gap,
  };
}

const NO_CHECKLIST: ChecklistGate = { attached: false };

/**
 * Whether a work order's AI draft holds Close (#165, WO rules 10 and 11):
 * while Hum is drafting or the draft waits for a decision. A failed,
 * dismissed or confirmed draft, or none, holds nothing.
 */
export const draftHoldsClose = (state: DraftState | null | undefined) =>
  state === "drafting" || state === "ready";

// What Hum's AI drafted from a recording (#165, AI rules 4 and 6): the four
// typed fields and a follow-up, never time worked. `close-out-draft.ts`
// holds the draft record; the shapes live here because confirming one is a
// close-out command.

/** A follow-up Hum proposes: a Corrective work order that starts Approved (WO rules 13, 24). */
export interface DraftFollowUp {
  title: string;
}

export interface DraftProposal {
  problem: PickValue | null;
  cause: PickValue | null;
  remedy: PickValue | null;
  /** Null: not drafted. Empty: "No parts used". */
  parts_used: PartUsed[] | null;
  follow_up: DraftFollowUp | null;
}

export const proposalFields = [
  "problem",
  "cause",
  "remedy",
  "parts_used",
  "follow_up",
] as const satisfies readonly (keyof DraftProposal)[];
export type ProposalField = (typeof proposalFields)[number];

export const proposalFieldLabels: Record<ProposalField, string> = perLanguage(
  () => ({
    problem: t("session.close-out.proposalFieldLabels.problem"),
    cause: t("session.close-out.proposalFieldLabels.cause"),
    remedy: t("session.close-out.proposalFieldLabels.remedy"),
    parts_used: t("session.close-out.proposalFieldLabels.parts_used"),
    follow_up: t("session.close-out.proposalFieldLabels.follow_up"),
  }),
);

/**
 * What the person changed in the proposal before confirming, by field: a
 * value of their own (edited), or null to leave Hum's value out
 * (dismissed). A field left out is confirmed as Hum drafted it.
 */
export type DraftEdits = Partial<DraftProposal>;

const MAX_FOLLOW_UP_TITLE = 200;

function followUpOf(value: unknown): DraftFollowUp | null | undefined {
  if (value === null) return null;
  if (
    !isObject(value) ||
    !exactKeys(value, ["title"]) ||
    !isText(value.title, MAX_FOLLOW_UP_TITLE)
  )
    return undefined;
  return { title: value.title };
}

/** A proposal as Hum stores it: every field, each well formed, or null. */
export function parseDraftProposal(value: unknown): DraftProposal | null {
  if (!isObject(value) || !exactKeys(value, proposalFields)) return null;
  const edits = parseDraftEdits(value);
  return edits ? (edits as DraftProposal) : null;
}

/** Edits a person sends with a confirm: only proposal fields, each well formed. */
export function parseDraftEdits(value: unknown): DraftEdits | null {
  if (!isObject(value)) return null;
  if (
    Object.keys(value).some(
      (k) => !(proposalFields as readonly string[]).includes(k),
    )
  )
    return null;
  const out: DraftEdits = {};
  for (const which of pickLists)
    if (which in value) {
      const pick = pickValueOf(value[which]);
      if (pick === undefined) return null;
      out[which] = pick;
    }
  if ("parts_used" in value) {
    const parts = partsOf(value.parts_used);
    if (parts === undefined) return null;
    out.parts_used = parts;
  }
  if ("follow_up" in value) {
    const followUp = followUpOf(value.follow_up);
    if (followUp === undefined) return null;
    out.follow_up = followUp;
  }
  return out;
}

/** What is wrong with a follow-up title a person typed, or null. */
export function followUpTitleProblem(title: string): ReasonProblem | null {
  const typed = title.trim();
  if (typed === "") return "blank";
  return chars(typed) > MAX_FOLLOW_UP_TITLE ? "too_long" : null;
}

// Confirming.

interface DraftConfirm {
  /** The close-out as the person saw it: typed values win over Hum's. */
  seen: CloseOutValues;
  /** Hum's proposal as the person saw it; a newer draft refuses the confirm. */
  proposal: DraftProposal;
  edits: DraftEdits;
}

export type CloseOutCommand =
  | { kind: "confirm"; seen: CloseOutValues }
  | {
      kind: "confirm_for";
      seen: CloseOutValues;
      /** The technician who can't confirm. */
      for: string;
      reason: ConfirmReason;
      note: string | null;
    }
  /** Confirm Hum's draft (#165): fills only empty fields, then confirms. */
  | ({ kind: "confirm_draft" } & DraftConfirm)
  | ({
      kind: "confirm_draft_for";
      for: string;
      reason: ConfirmReason;
      note: string | null;
    } & DraftConfirm)
  /** "Dismiss and type instead": the recording and photos stay. */
  | { kind: "dismiss_draft" };

/** Commands that confirm in a technician's place (Q8), with why. */
export type ConfirmForCommand = Extract<
  CloseOutCommand,
  { kind: "confirm_for" | "confirm_draft_for" }
>;

export const isConfirmFor = (
  command: CloseOutCommand,
): command is ConfirmForCommand =>
  command.kind === "confirm_for" || command.kind === "confirm_draft_for";

/**
 * The role table row each command needs: the technician's own is the
 * Start/Complete row (WO rule 8 checked by its authority); in someone's
 * place is Q8's row. Dismissing a draft is either: the technician types
 * instead, or the one confirming in their place does (AI rule 2).
 */
export const closeOutCommandAction = {
  confirm: "startAndCompleteWork",
  confirm_for: "confirmCloseOutForTechnician",
  confirm_draft: "startAndCompleteWork",
  confirm_draft_for: "confirmCloseOutForTechnician",
  dismiss_draft: ["startAndCompleteWork", "confirmCloseOutForTechnician"],
} as const satisfies Record<
  CloseOutCommand["kind"],
  Action | readonly [Action, ...Action[]]
>;

/** Bound the complete alternative reviews carried by one manual retry. */
export const MAX_CLOSE_OUT_SUBMISSIONS = 4;

export function parseCloseOutSubmissions(
  value: unknown,
): CloseOutValues[] | null {
  // Older guests send just one snapshot.
  const entries = Array.isArray(value) ? value : [value];
  if (!entries.length || entries.length > MAX_CLOSE_OUT_SUBMISSIONS)
    return null;
  const result: CloseOutValues[] = [];
  for (const entry of entries) {
    const parsed = parseCloseOutValues(entry);
    if (!parsed) return null;
    result.push(parsed);
  }
  return result;
}

export function parseCloseOutValues(value: unknown): CloseOutValues | null {
  // An older phone sends no component, which reads as having seen none.
  if (
    !isObject(value) ||
    !exactKeys({ component: null, ...value }, closeOutValueFields)
  )
    return null;
  const parsed = parseCloseOutChanges(value);
  return parsed ? (parsed as CloseOutValues) : null;
}

function standInOf(
  value: Record<string, unknown>,
): Pick<ConfirmForCommand, "for" | "reason" | "note"> | null {
  const person = id(value.for);
  const reason = confirmReasons.find((r) => r === value.reason);
  const note = value.note;
  if (
    !person ||
    !reason ||
    (note !== null && !isText(note, MAX_CONFIRM_NOTE_LENGTH))
  )
    return null;
  return { for: person, reason, note };
}

const STAND_IN = ["for", "reason", "note"];
const DRAFT_CONFIRM = ["kind", "seen", "proposal", "edits"];

export function parseCloseOutCommand(value: unknown): CloseOutCommand | null {
  if (!isObject(value)) return null;
  if (value.kind === "dismiss_draft")
    return exactKeys(value, ["kind"]) ? { kind: "dismiss_draft" } : null;
  const seen = parseCloseOutValues(value.seen);
  if (!seen) return null;
  if (value.kind === "confirm")
    return exactKeys(value, ["kind", "seen"])
      ? { kind: "confirm", seen }
      : null;
  if (value.kind === "confirm_for") {
    if (!exactKeys(value, ["kind", "seen", ...STAND_IN])) return null;
    const standIn = standInOf(value);
    return standIn && { kind: "confirm_for", seen, ...standIn };
  }
  const drafted = value.kind === "confirm_draft";
  if (
    (!drafted && value.kind !== "confirm_draft_for") ||
    !exactKeys(value, drafted ? DRAFT_CONFIRM : [...DRAFT_CONFIRM, ...STAND_IN])
  )
    return null;
  const proposal = parseDraftProposal(value.proposal);
  const edits = parseDraftEdits(value.edits);
  if (!proposal || !edits) return null;
  const confirm = { seen, proposal, edits };
  if (drafted) return { kind: "confirm_draft", ...confirm };
  const standIn = standInOf(value);
  return standIn && { kind: "confirm_draft_for", ...confirm, ...standIn };
}

/** Other needs the reason in words (DESIGN #145, `145-34`). */
export function confirmProblem(command: CloseOutCommand): ReasonProblem | null {
  if (!isConfirmFor(command)) return null;
  const note = command.note?.trim() ?? "";
  if (command.reason === "other" && note === "") return "blank";
  return chars(note) > MAX_CONFIRM_NOTE_LENGTH ? "too_long" : null;
}

const samePick = (a: PickValue | null, b: PickValue | null) =>
  a === null || b === null
    ? a === b
    : a.key === b.key && (a.key !== OTHER_KEY || a.text === b.text);

const sameComponent = (
  a: FailedComponent | null = null,
  b: FailedComponent | null = null,
) => (a && componentId(a)) === (b && componentId(b));

/**
 * Whether the close-out is still what the person saw when they confirmed.
 * A list entry or component renamed since is the same pick.
 */
export function seenMatches(
  seen: CloseOutValues,
  now: CloseOutValues | null,
): boolean {
  const current: CloseOutValues = now ?? {
    problem: null,
    cause: null,
    remedy: null,
    parts_used: null,
    note: null,
  };
  return (
    pickLists.every((w) => samePick(seen[w], current[w])) &&
    sameComponent(seen.component, current.component) &&
    (seen.note ?? null) === (current.note ?? null) &&
    JSON.stringify(seen.parts_used) === JSON.stringify(current.parts_used)
  );
}

// Parts typed earlier at the site (Q11).

/**
 * Part names typed earlier at the site, for the one being typed: the most
 * used first, names that start with it ahead of ones that contain it. Each
 * is kept as it was typed, so near spellings stay apart.
 */
export function partSuggestions(
  closeOuts: Iterable<{ parts_used: readonly PartUsed[] | null }>,
  typed: string,
  limit = 8,
): string[] {
  const uses = new Map<string, number>();
  for (const c of closeOuts)
    for (const p of c.parts_used ?? [])
      uses.set(p.name, (uses.get(p.name) ?? 0) + 1);
  const q = typed.trim().toLowerCase();
  const rank = (name: string) => {
    const lower = name.toLowerCase();
    return q === "" || lower.startsWith(q) ? 0 : lower.includes(q) ? 1 : 2;
  };
  return [...uses.entries()]
    .filter(([name]) => rank(name) < 2)
    .sort(
      ([a, ua], [b, ub]) => rank(a) - rank(b) || ub - ua || a.localeCompare(b),
    )
    .slice(0, limit)
    .map(([name]) => name);
}

// An Admin's settings (#151): required fields, Close automatically and the
// three lists per work type. Nothing on a list is ever removed.

export interface PickEntryInput {
  key: string | null;
  name: string;
  retired: boolean;
}

export interface CloseOutSettingInput {
  version: number;
  rules: Record<WorkType, CloseOutRule>;
  lists: Record<WorkType, Record<PickList, PickEntryInput[]>>;
  /** Left out by a client from before #1725: the site's list stays. */
  components?: PickEntryInput[];
}

const MAX_PICKS = 100;
/** The most names a site's component list holds, retired ones too (#1725). */
export const MAX_COMPONENTS = MAX_PICKS;

function entryInputsOf(value: unknown): PickEntryInput[] | null {
  if (!Array.isArray(value) || value.length > MAX_PICKS) return null;
  const out: PickEntryInput[] = [];
  for (const e of value) {
    if (!isObject(e) || !exactKeys(e, ["key", "name", "retired"])) return null;
    if (e.key !== null && (typeof e.key !== "string" || !KEY.test(e.key)))
      return null;
    if (
      e.key === OTHER_KEY ||
      !isText(e.name, MAX_PICK_NAME_LENGTH) ||
      typeof e.retired !== "boolean"
    )
      return null;
    out.push({ key: e.key, name: e.name, retired: e.retired });
  }
  return out;
}

export function parseCloseOutSettingInput(
  value: unknown,
): CloseOutSettingInput | null {
  if (
    !isObject(value) ||
    !exactKeys({ components: null, ...value }, [
      "version",
      "rules",
      "lists",
      "components",
    ])
  )
    return null;
  const { version } = value;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0)
    return null;
  const rules = byType(value.rules, ruleOf);
  const lists = byType(value.lists, (three) => {
    if (!isObject(three) || !exactKeys(three, pickLists)) return null;
    const out: Partial<Record<PickList, PickEntryInput[]>> = {};
    for (const which of pickLists) {
      const read = entryInputsOf(three[which]);
      if (!read) return null;
      out[which] = read;
    }
    return out as Record<PickList, PickEntryInput[]>;
  });
  if (!rules || !lists) return null;
  if (!("components" in value)) return { version, rules, lists };
  const components = entryInputsOf(value.components);
  return components && { version, rules, lists, components };
}

export type CloseOutSettingError =
  | { error: "invalid"; field: "name"; problem: ReasonProblem }
  | { error: "closeout_entry_kept" }
  | { error: "closeout_entry_name_taken" };

function savedList(
  before: readonly PickEntry[],
  input: readonly PickEntryInput[],
  stamp: { by: string; at: string; newKey: () => string },
  /** Hum's own choices beside the list, which no live entry may read like. */
  reserved: readonly string[],
): PickEntry[] | CloseOutSettingError {
  const was = new Map(before.map((e) => [e.key, e]));
  const keys = input.map((e) => e.key).filter((k): k is string => k !== null);
  if (
    new Set(keys).size !== keys.length ||
    keys.some((k) => !was.has(k)) ||
    before.some((e) => !keys.includes(e.key))
  )
    return { error: "closeout_entry_kept" };
  for (const e of input) {
    const name = e.name.trim();
    if (name === "")
      return { error: "invalid", field: "name", problem: "blank" };
    if (chars(name) > MAX_PICK_NAME_LENGTH)
      return { error: "invalid", field: "name", problem: "too_long" };
  }
  const saved = input.map((e): PickEntry => {
    const old = e.key === null ? undefined : was.get(e.key);
    const retired = e.retired
      ? old?.retired_at
        ? { retired_at: old.retired_at, retired_by: old.retired_by }
        : { retired_at: stamp.at, retired_by: stamp.by }
      : { retired_at: null, retired_by: null };
    return { key: e.key ?? stamp.newKey(), name: e.name.trim(), ...retired };
  });
  const live = [
    ...reserved.map((name) => name.toLowerCase()),
    ...livePicks(saved).map((e) => e.name.toLowerCase()),
  ];
  if (new Set(live).size !== live.length)
    return { error: "closeout_entry_name_taken" };
  return saved;
}

/** Whether a cause list already has a choice of its own that reads like Hum's Cause unknown. */
export const namesUnknownCause = (
  list: readonly Pick<PickEntry, "name">[],
): boolean =>
  list.some(
    (e) => e.name.trim().toLowerCase() === unknownCauseLabel().toLowerCase(),
  );

/**
 * The setting as it will be saved: required fields in the order people see
 * them, list names trimmed, newly retired entries stamped with who and
 * when, restored ones cleared, new ones keyed. Every entry a list had stays
 * on it (`closeout_entry_kept`), and no two live names, "Other" included,
 * read the same. "Cause unknown" is taken on a cause list too, unless the
 * site had named a choice that before Hum did (#1725).
 */
export function savedCloseOutSetting(
  before: Pick<CloseOutSetting, "lists" | "components">,
  input: Pick<CloseOutSettingInput, "rules" | "lists" | "components">,
  stamp: { by: string; at: string; newKey: () => string },
): Omit<CloseOutSetting, "version"> | CloseOutSettingError {
  const lists: Partial<Record<WorkType, PickLists>> = {};
  for (const type of workTypes) {
    const three: Partial<PickLists> = {};
    for (const which of pickLists) {
      const saved = savedList(
        before.lists[type][which],
        input.lists[type][which],
        stamp,
        which === "cause" && !namesUnknownCause(before.lists[type].cause)
          ? [OTHER_LABEL, unknownCauseLabel()]
          : [OTHER_LABEL],
      );
      if ("error" in saved) return saved;
      three[which] = saved;
    }
    lists[type] = three as PickLists;
  }
  const components = input.components
    ? savedList(before.components, input.components, stamp, [])
    : before.components;
  if ("error" in components) return components;
  return {
    rules: input.rules,
    lists: lists as Record<WorkType, PickLists>,
    components,
  };
}

/** The rule for a work type at a site; unknown types read as Corrective's. */
export function closeOutRuleFor(
  setting: Pick<CloseOutSetting, "rules">,
  workType: string,
): CloseOutRule {
  return isWorkType(workType)
    ? setting.rules[workType]
    : setting.rules.corrective;
}

// What a close-out screen shows (#162 boards P1 to P13, W1 to W4): one view
// for web and phone, so both read WO rules 8, 10 and 11 the same way.

/** The rows a close-out can show, in the order people see them. */
export const closeOutRows = [
  "problem",
  "cause",
  "remedy",
  "parts",
  "checklist",
  "time",
  "note",
] as const;
export type CloseOutRowField = (typeof closeOutRows)[number];

export interface CloseOutRow {
  field: CloseOutRowField;
  required: boolean;
  missing: boolean;
}

export type CloseOutMode =
  /** The person types it and confirms it: the Start/Complete row with WO rule 8. */
  | { kind: "edit" }
  /** Q8: they may confirm in this technician's place, never type it. */
  | { kind: "waiting_for"; technician: { id: string; name: string } }
  | { kind: "read_only" }
  /** WO rule 18: entries that reached Hum after Close or Cancel, in review. */
  | { kind: "late"; entries: LateCloseOut[] };

/** What a close-out shows whoever reads it: its rows and what they still need. */
export interface CloseOutRowsView {
  rows: CloseOutRow[];
  /** Required fields still empty, and the first of them to go to. */
  summary: { missing: number; first: CloseOutRowField | null };
  state: CloseOutState;
  /** WO rule 10: Closed once Complete with its close-out confirmed. */
  closeAutomatically: boolean;
}

export interface CloseOutView extends CloseOutRowsView {
  mode: CloseOutMode;
}

const FAILURE_FIELDS: readonly CloseOutField[] = [
  "problem",
  "cause",
  "remedy",
  "parts",
];

/**
 * The rows a close-out shows. Failure work shows problem, cause, remedy and
 * parts; routine work its checklist and an optional note. Time always shows
 * (it comes from people's timers), and so does any field that already holds
 * a value.
 */
export function closeOutRowsView(input: {
  rule: CloseOutRule;
  closeOut: CloseOutValues | null;
  workedMs: number;
}): CloseOutRowsView {
  const { rule } = input;
  // The view has no checklist: its row shows from the rule, and Hum and
  // the screen holding the checklist judge it.
  const state = closeOutMissing({
    closeOut: input.closeOut,
    rule,
    workedMs: input.workedMs,
    checklist: null,
  });
  const failure = rule.required.some((f) => FAILURE_FIELDS.includes(f));
  const c = input.closeOut;
  const shows: Record<CloseOutRowField, boolean> = {
    problem: failure || c?.problem != null,
    cause: failure || c?.cause != null,
    remedy: failure || c?.remedy != null,
    parts: failure || c?.parts_used != null,
    checklist: rule.required.includes("checklist"),
    time: true,
    note: !failure || c?.note != null,
  };
  const rows = closeOutRows
    .filter((f) => shows[f])
    .map((field): CloseOutRow => {
      const required = field !== "note" && rule.required.includes(field);
      return {
        field,
        required,
        missing: field !== "note" && state.missing.includes(field),
      };
    });
  const missingRows = rows.filter((r) => r.missing);
  return {
    rows,
    summary: {
      missing: missingRows.length,
      first: missingRows[0]?.field ?? null,
    },
    state,
    closeAutomatically: rule.close_automatically,
  };
}

/** Who a close-out is for: typing it, confirming it for someone, or reading it. */
export type CloseOutRole = "edit" | "confirm_for" | "read";

/**
 * Typing is for whoever may Complete this work order (WO rule 8); a
 * Planner, Supervisor, Manager or Admin who may not confirms in the
 * technician's place (Q8), never types. Closed and Cancelled work reads
 * only.
 */
export function closeOutRole(
  status: WorkOrderStatus,
  may: { complete: boolean; confirmFor: boolean },
): CloseOutRole {
  if (isLocked(status)) return "read";
  if (may.complete) return "edit";
  return may.confirmFor ? "confirm_for" : "read";
}

/** Each person among `ids` once, by name, never the viewer. */
function namedOnce(
  ids: readonly (string | null)[],
  people: readonly { id: string; name: string }[],
  viewerId: string,
): { id: string; name: string }[] {
  const seen = new Set<string>();
  const out: { id: string; name: string }[] = [];
  for (const pid of ids) {
    if (pid === null || pid === viewerId || seen.has(pid)) continue;
    seen.add(pid);
    const person = people.find((p) => p.id === pid);
    if (person) out.push({ id: person.id, name: person.name });
  }
  return out;
}

/**
 * The people someone may confirm a close-out for (Q8): the lead, the
 * others on it, anyone who logged time, then its crew, each once and never
 * the viewer.
 */
export function confirmForCandidates(input: {
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  timePersonIds: readonly string[];
  people: readonly { id: string; name: string }[];
  viewerId: string;
}): { id: string; name: string }[] {
  const { plan } = input;
  const crew = input.crews.find((c) => c.id === plan.crew_id);
  return namedOnce(
    [
      plan.lead_id,
      ...plan.assignee_ids,
      ...input.timePersonIds,
      ...(crew?.member_ids ?? []),
    ],
    input.people,
    input.viewerId,
  );
}

/**
 * What a viewer may do with a close-out (WO rules 8 and 11, sites rule 11:
 * every role they hold counts, site and company level alike). Typing is for
 * whoever may Complete this work order: once it is assigned, its lead,
 * others, crew and a Supervisor. Confirming for someone is a role row.
 */
export function closeOutMay(input: {
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  /** Site and company roles together; `guest`: a guest on work assigned to them (#176). */
  viewer: { id: string; roles: readonly Role[]; guest?: boolean };
}): { complete: boolean; confirmFor: boolean } {
  const { viewer } = input;
  return {
    complete:
      viewerMay(viewer, "startAndCompleteWork") &&
      mayWorkOn(input.plan, viewer.id, input.crews, viewer.roles),
    confirmFor: viewer.roles.some((r) =>
      can(r, "confirmCloseOutForTechnician"),
    ),
  };
}

/**
 * The close-out as a screen shows it (`closeOutRowsView`) and who it is
 * for (`closeOutRole`): a person who may type it edits it; a Planner,
 * Supervisor, Manager or Admin who may not waits for the technician and may
 * confirm in their place (Q8); Closed and Cancelled work reads only, or
 * late while an entry that arrived after it is in review.
 */
export function closeOutView(input: {
  status: WorkOrderStatus;
  workType: string;
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  /** `guest`: a guest on work assigned to them (#176). */
  viewer: { id: string; roles: readonly Role[]; guest?: boolean };
  people: readonly { id: string; name: string }[];
  timePersonIds: readonly string[];
  setting: Pick<CloseOutSetting, "rules">;
  closeOut: CloseOut | null;
  workedMs: number;
  late?: readonly LateCloseOut[];
}): CloseOutView {
  const shown = closeOutRowsView({
    rule: closeOutRuleFor(input.setting, input.workType),
    closeOut: input.closeOut,
    workedMs: input.workedMs,
  });
  const { viewer } = input;
  const role = closeOutRole(
    input.status,
    closeOutMay({ plan: input.plan, crews: input.crews, viewer }),
  );
  const openLate = (input.late ?? []).filter((e) => e.status === "open");
  // The first person they may confirm for: the lead, the others on it,
  // anyone who logged time, then its crew (WO rule 8).
  const technician =
    confirmForCandidates({
      plan: input.plan,
      crews: input.crews,
      timePersonIds: input.timePersonIds,
      people: input.people,
      viewerId: viewer.id,
    })[0] ?? null;
  const mode: CloseOutMode = isLocked(input.status)
    ? openLate.length > 0
      ? { kind: "late", entries: openLate }
      : { kind: "read_only" }
    : role === "edit"
      ? { kind: "edit" }
      : role === "confirm_for" && shown.state.unconfirmed && technician !== null
        ? { kind: "waiting_for", technician }
        : { kind: "read_only" };
  return { mode, ...shown };
}
