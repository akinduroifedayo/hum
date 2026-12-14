import {
  type MeterSummary,
  type PmDraft,
  type PmDraftCheck,
  type PmField,
  type PmMeterChoice,
  type PmMeterField,
  type PmMeterReason,
  type PmMeterSetup,
  type PmRow,
  type PmTriggerChoice,
  pmMeterChoices,
  pmProblemFields,
} from "@hum/session";

export type PmFormField = PmField | PmMeterField;

/**
 * Picks a trigger card. Both blocks keep their values in the draft;
 * `pmSaveBody` sends only the picked trigger's.
 */
export function pmPickTrigger(
  draft: PmDraft,
  trigger: PmTriggerChoice,
): PmDraft {
  return { ...draft, trigger };
}

export const pmShowsTime = (trigger: PmTriggerChoice) => trigger !== "meter";
export const pmShowsMeter = (trigger: PmTriggerChoice) => trigger !== "time";

/** The meter block's field problems a person sees: after a visit or a save try. */
export function pmMeterErrors(
  setup: PmMeterSetup,
  shown: { tried: boolean; touched: ReadonlySet<string> },
): Partial<Record<PmMeterField, PmMeterReason>> {
  const out: Partial<Record<PmMeterField, PmMeterReason>> = {};
  for (const [field, reason] of Object.entries(setup.reasons) as [
    PmMeterField,
    PmMeterReason,
  ][])
    if (shown.tried || shown.touched.has(field)) out[field] = reason;
  return out;
}

/** `Fix N fields to save this PM` after a save try; `first` takes focus. */
export function pmFixSummary(
  check: PmDraftCheck,
  trigger: PmTriggerChoice,
  tried: boolean,
): { count: number; first: PmFormField } | null {
  if (!tried) return null;
  const fields = pmProblemFields(check, trigger);
  const first = fields[0];
  return first ? { count: fields.length, first } : null;
}

export type PmMeterBlock =
  | { kind: "no_asset" }
  | { kind: "loading" }
  | { kind: "failed"; retry: boolean }
  /** `add`: online and allowed; `offline`: allowed, needs a connection; `ask`: not allowed. */
  | { kind: "empty"; add: "add" | "offline" | "ask" }
  | { kind: "choose"; choices: PmMeterChoice[]; chosen: PmMeterChoice | null };

/** What the meter block shows for the asset's meter list as loaded (DESIGN.md, Meter states). */
export function pmMeterBlock(at: {
  assetId: string;
  meterId: string;
  list: { saved?: readonly MeterSummary[]; failed: boolean };
  online: boolean;
  /** `meterActions`: `edit` adds now, `editCopy` may add once online. */
  actions: { edit: boolean; editCopy: boolean };
}): PmMeterBlock {
  if (!at.assetId) return { kind: "no_asset" };
  const saved = at.list.saved;
  if (!saved) {
    if (at.list.failed || !at.online)
      return { kind: "failed", retry: at.online };
    return { kind: "loading" };
  }
  const choices = pmMeterChoices(saved, at.assetId);
  if (choices.length === 0)
    return {
      kind: "empty",
      add: at.actions.edit ? "add" : at.actions.editCopy ? "offline" : "ask",
    };
  const id = at.meterId.trim().toLowerCase();
  return {
    kind: "choose",
    choices,
    chosen: choices.find((c) => c.id === id) ?? null,
  };
}

/** `Save PM` stays off while a meter trigger has no meter to pick. */
export function pmMeterSaveBlocked(
  trigger: PmTriggerChoice,
  block: PmMeterBlock,
): boolean {
  return pmShowsMeter(trigger) && block.kind !== "choose";
}

/** The meter an `Add meter` save made: on the asset, and not in the list before. */
export function pmAddedMeter(
  before: readonly string[],
  after: readonly MeterSummary[],
  assetId: string,
): MeterSummary | null {
  return (
    after.find((m) => m.asset_id === assetId && !before.includes(m.id)) ?? null
  );
}

/** The first invalid field in the form's own order, where `Title` comes before `Asset`. */
export function pmFirstProblem(
  check: PmDraftCheck,
  trigger: PmTriggerChoice,
): PmFormField | null {
  const fields = pmProblemFields(check, trigger);
  return fields.includes("title") ? "title" : (fields[0] ?? null);
}

const METER_FIELDS: readonly PmMeterField[] = [
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
];

/** The meter field a refused save names, so that field shows the refusal. */
export function pmRefusedMeterField(
  failure: { kind: string; field?: string } | null,
): PmMeterField | null {
  if (failure?.kind !== "field") return null;
  return METER_FIELDS.find((f) => f === failure.field) ?? null;
}

/** A saved version's meter, named from the PM's own meter when the ids match, else from the asset's meters. */
export function pmSnapshotMeter(
  meterId: string | null,
  pm: PmRow | null,
  meters: readonly MeterSummary[] | undefined,
): { name: string; unit: string } | null {
  if (!meterId) return null;
  const own = pm?.meter;
  if (own && own.id === meterId) return { name: own.name, unit: own.unit };
  const listed = meters?.find((m) => m.id === meterId);
  return listed ? { name: listed.name, unit: listed.unit } : null;
}
