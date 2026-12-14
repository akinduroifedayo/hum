import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  checkPmDraft,
  type MeterSummary,
  type PmAssetState,
  type PmDraft,
  type PmField,
  type PmMeterChoice,
  type PmMeterField,
  type PmMeterInfo,
  type PmMeterReadingState,
  type PmMode,
  type PmOpenOrder,
  type PmPreview,
  type PmRow,
  type PmRowOpenOrder,
  type PmTriggerChoice,
  pmMeterChoices,
  pmMeterInfoOf,
  pmMeterSetup,
  pmPickMeter,
  pmPreview,
  pmProblemFields,
  pmSaveBody,
} from "@hum/session";
import { meterDate, readingText } from "../meters/copy.ts";

export interface MeterFormAt {
  /** The site's calendar day. */
  today: string;
  now: string;
  timeZone: string;
  siteShare: number;
  /** The asset's meters; null until they load. */
  meters: readonly MeterSummary[] | null;
}

/** Which fields show their error: left once, or every one after a save. */
export interface Seen {
  touched: readonly string[];
  attempted: boolean;
}

export interface MeterOption {
  id: string;
  label: string;
  detail: string;
}

export type MeterBlock =
  | { kind: "loading" }
  /** The asset has no meter: the #517 empty state, and Save stays off. */
  | { kind: "none" }
  | {
      kind: "ready";
      options: MeterOption[];
      picked: PmMeterChoice | null;
      /** The closed select's words; blank before a meter is picked. */
      value: string;
      help: string;
      unit: string | null;
      startHelp: string | null;
      readout: string | null;
      errors: Partial<Record<PmMeterField, string>>;
      spoken: { interval: string; lead: string };
      /** The forecast facts the preview needs. */
      info: PmMeterInfo | null;
    };

export type MeterSave =
  /** A meter trigger with no meter to pick: `Save PM` is off. */
  | { kind: "off" }
  | {
      kind: "fix";
      /** In form order; the first takes focus. */
      fields: (PmField | PmMeterField)[];
      title: string;
      body: string;
    }
  | { kind: "save"; body: Record<string, unknown> };

/** Picks a trigger card. The hidden block's values stay in the draft but aren't saved. */
export function pickTrigger(draft: PmDraft, trigger: PmTriggerChoice): PmDraft {
  return { ...draft, trigger };
}

export function pickMeter(
  draft: PmDraft,
  meters: readonly MeterSummary[],
  id: string,
): PmDraft {
  const choice = pmMeterChoices(meters, draft.asset_id).find(
    (c) => c.id === id,
  );
  return choice ? pmPickMeter(draft, choice) : { ...draft, meter_id: id };
}

/** What the form held when `Add meter` saved. */
export interface AwaitedMeter {
  asset_id: string;
  meter_id: PmDraft["meter_id"];
  before: readonly MeterSummary[];
}

/**
 * The draft once the meter `Add meter` saved is on the phone: that meter,
 * picked. The draft as it was if the asset or the meter was changed
 * meanwhile, and `waiting` until the meter arrives.
 */
export function awaitedMeter(
  draft: PmDraft,
  awaited: AwaitedMeter,
  meters: readonly MeterSummary[],
): PmDraft | "waiting" {
  if (
    draft.asset_id !== awaited.asset_id ||
    draft.meter_id !== awaited.meter_id
  )
    return draft;
  const added = meters.find(
    (m) =>
      m.asset_id === draft.asset_id &&
      !awaited.before.some((b) => b.id === m.id),
  );
  return added ? pickMeter(draft, meters, added.id) : "waiting";
}

function readingWords(reading: PmMeterReadingState, unit: string) {
  switch (reading.kind) {
    case "confirmed":
      return sessionText("session.pm-meter.lastShort", {
        reading: readingText(reading.value, unit),
      });
    case "no_readings":
      return t("mobile.meters.noReadings");
    case "no_confirmed":
      return t("mobile.meters.noConfirmed");
  }
}

function startHelp(
  reading: PmMeterReadingState,
  unit: string,
  timeZone: string,
) {
  return reading.kind === "confirmed"
    ? sessionText("session.pm-meter.startHelp.confirmed", {
        reading: readingText(reading.value, unit),
        date: meterDate(reading.at, timeZone, false),
      })
    : sessionText(`session.pm-meter.startHelp.${reading.kind}`);
}

export function meterBlock(
  draft: PmDraft,
  at: MeterFormAt,
  seen: Seen,
): MeterBlock {
  if (!at.meters) return { kind: "loading" };
  const choices = pmMeterChoices(at.meters, draft.asset_id);
  if (choices.length === 0) return { kind: "none" };
  const picked = choices.find((c) => c.id === draft.meter_id) ?? null;
  const setup = pmMeterSetup(draft, picked ?? undefined, at.meters);
  const unit = picked?.unit ?? null;
  const errors: Partial<Record<PmMeterField, string>> = {};
  if ((draft.trigger ?? "time") !== "time")
    for (const [field, reason] of Object.entries(setup.reasons))
      if (seen.attempted || seen.touched.includes(field))
        errors[field as PmMeterField] = sessionText(
          `session.pm-meter.problem.${reason}`,
        );
  const readout = setup.readout;
  const summary = picked && at.meters.find((m) => m.id === picked.id);
  return {
    kind: "ready",
    options: choices.map((c) => ({
      id: c.id,
      label: c.name,
      detail: readingWords(c.reading, c.unit),
    })),
    picked,
    value: picked
      ? picked.reading.kind === "confirmed"
        ? sessionText("session.pm-meter.option", {
            name: picked.name,
            reading: readingText(picked.reading.value, picked.unit),
          })
        : `${picked.name} · ${readingWords(picked.reading, picked.unit)}`
      : "",
    help: sessionText("session.pm-meter.meterHelp"),
    unit,
    startHelp: picked
      ? startHelp(picked.reading, picked.unit, at.timeZone)
      : null,
    readout:
      readout.kind === "ready" && unit
        ? sessionText("session.pm-meter.readout", {
            reading: readingText(readout.opens_at, unit),
            before: readingText(readout.before_due, unit),
          })
        : readout.kind === "needs_start"
          ? sessionText("session.pm-meter.readoutNeedsStart")
          : null,
    errors,
    spoken: {
      interval: t("mobile.pms.meter.intervalSpoken", {
        label: sessionText("session.pm-meter.interval"),
        unit: unit ?? "",
      }),
      lead: t("mobile.pms.meter.leadSpoken", {
        label: sessionText("session.pm-meter.lead"),
      }),
    },
    info: summary ? pmMeterInfoOf(summary, at.now) : null,
  };
}

const needsMeter = (draft: PmDraft, at: MeterFormAt) =>
  (draft.trigger ?? "time") !== "time" &&
  (!at.meters || pmMeterChoices(at.meters, draft.asset_id).length === 0);

export function meterSave(
  draft: PmDraft,
  at: MeterFormAt & { editTolerance: boolean; current?: PmRow },
): MeterSave {
  if (needsMeter(draft, at)) return { kind: "off" };
  const check = checkPmDraft(draft, {
    today: at.today,
    siteShare: at.siteShare,
    meters: at.meters ?? undefined,
  });
  const fields = pmProblemFields(check, draft.trigger ?? "time");
  if (fields.length > 0)
    return {
      kind: "fix",
      fields,
      title: sessionText("session.pm-meter.fixFields", {
        count: fields.length,
      }),
      body: sessionText("session.pm-meter.fixFieldsFocus"),
    };
  return {
    kind: "save",
    body: pmSaveBody(draft, {
      editTolerance: at.editTolerance,
      current: at.current,
    }),
  };
}

/** The setup preview, forecast from the picked meter's confirmed readings. */
export function meterPreview(
  draft: PmDraft,
  at: MeterFormAt & {
    assetState?: PmAssetState;
    current?: PmRow;
    open?: PmOpenOrder | PmRowOpenOrder | null;
    lastDue?: string | null;
  },
): PmPreview {
  if (needsMeter(draft, at)) return { kind: "none", why: "choose_meter" };
  const summary = at.meters?.find((m) => m.id === draft.meter_id);
  return pmPreview(draft, {
    today: at.today,
    siteShare: at.siteShare,
    assetState: at.assetState,
    current: at.current,
    open: at.open,
    lastDue: at.lastDue,
    meter: summary ? pmMeterInfoOf(summary, at.now) : null,
  });
}

/** The Fixed or Floating help for a meter trigger; null keeps the #518 words. */
export function modeHelp(
  trigger: PmTriggerChoice,
  mode: PmMode,
): string | null {
  if (trigger === "both")
    return sessionText(
      mode === "fixed"
        ? "session.pm-meter.mode.fixedBoth"
        : "session.pm-meter.mode.floatingBoth",
    );
  if (trigger === "meter")
    return sessionText(
      mode === "fixed"
        ? "session.pm-meter.mode.fixedMeter"
        : "session.pm-meter.mode.floatingMeter",
    );
  return null;
}

/** The tolerance help for a meter trigger; null keeps the #518 words. */
export function toleranceHelp(
  trigger: PmTriggerChoice,
  admin: boolean,
): string | null {
  if (trigger === "both")
    return sessionText(
      admin
        ? "session.pm-meter.tolerance.bothAdmin"
        : "session.pm-meter.tolerance.bothHelp",
    );
  return trigger === "meter" && admin
    ? sessionText("session.pm-meter.tolerance.meterAdmin")
    : null;
}

const METER_FIELDS: readonly string[] = [
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
];

/** A server refusal shows at its meter field, as #518 does for the time fields. */
export function withRefusal(
  block: MeterBlock,
  field: string | null,
  words: string,
): MeterBlock {
  if (block.kind !== "ready" || !field || !METER_FIELDS.includes(field))
    return block;
  const at = field as PmMeterField;
  return {
    ...block,
    errors: { ...block.errors, [at]: block.errors[at] ?? words },
  };
}
