import { t } from "@hum/i18n/mobile";
import {
  filteredReadings,
  forecastWindow,
  type Meter,
  numberInput,
  type ReadingDecision,
  type ReadingFilter,
  rolloverPreview,
  siteDateTimeInput,
  siteInstantOf,
  useForReading,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import type { LabelVia } from "../labels/lookup.ts";
import type { IconName } from "../shell/icons.tsx";
import type {
  MeterDecision,
  MeterFields,
  StartingReading,
  WriteProblem,
} from "./api.ts";
import {
  clockText,
  forecastText,
  lateText,
  meterDate,
  meterIcon,
  numberText,
  readingText,
  sourceIcon,
  sourceText,
  storedFlagText,
} from "./copy.ts";
import type { CheckNote, MeterView, PhoneReading } from "./data.ts";

/**
 * What the phone's meter screens show in each state (#517), kept apart from
 * the components so every state reads in a test.
 */

export type MeterLoad =
  | "loading"
  | "offline"
  | "failed"
  | "refresh_failed"
  | "ready";

/**
 * Meters come with the phone's sync: before its first pull there is nothing
 * to show, and after it the last pull's rows stay while a refresh fails.
 */
export function meterLoad({
  syncedAt,
  failed,
  online,
}: {
  syncedAt: number | null;
  failed: boolean;
  online: boolean;
}): MeterLoad {
  if (syncedAt === null)
    return !online ? "offline" : failed ? "failed" : "loading";
  return failed && online ? "refresh_failed" : "ready";
}

/** The least advanced of the phone's own readings: Saved on device first. */
export function pendingState(
  readings: readonly PhoneReading[],
): Exclude<SyncState, "synced"> | null {
  const states = new Set(readings.filter((r) => r.local).map((r) => r.sync));
  for (const state of [
    "needs_review",
    "saved_on_device",
    "queued",
    "uploading",
  ] as const)
    if (states.has(state)) return state;
  return null;
}

export interface GroupRow {
  name: string;
  icon: IconName;
  /** `14,280 hr`, or `noneConfirmed` when `empty`. */
  reading: string;
  /** `13 Dec 00:45`, or `Just now` for a reading still on this phone. */
  when: string | null;
  empty: boolean;
  /** `18.6 hr a day` or `No forecast yet`; none with no readings. */
  forecast: string | null;
  noForecast: boolean;
  toCheck: string | null;
  pending: Exclude<SyncState, "synced"> | null;
}

/** Stands in for the last confirmed reading; `No readings yet` is only for an empty history. */
export function noneConfirmed(readings: readonly PhoneReading[]) {
  return t(
    readings.length > 0
      ? "mobile.meters.noConfirmed"
      : "mobile.meters.noReadings",
  );
}

/**
 * An asset page row: the newest reading this phone made, else the last
 * confirmed one, with use per day and the readings waiting for a check,
 * counting the flags this phone raised on readings it hasn't sent.
 */
export function groupRow(view: MeterView, timeZone: string): GroupRow {
  const { meter, summary } = view;
  const mine = view.history.readings.findLast((r) => r.local);
  const shown = mine
    ? { value: mine.value, at: mine.recorded_at }
    : summary.last_confirmed;
  const anyReading = view.history.readings.length > 0;
  const flagged = view.history.readings.filter(
    (r) => r.status === "flagged",
  ).length;
  return {
    name: meter.name,
    icon: meterIcon(meter.kind),
    reading: shown
      ? readingText(shown.value, meter.unit)
      : noneConfirmed(view.history.readings),
    when: mine
      ? t("mobile.meters.justNow")
      : shown
        ? meterDate(shown.at, timeZone)
        : null,
    empty: !shown,
    forecast: !anyReading
      ? null
      : view.average === null
        ? t("mobile.meters.noForecastYet")
        : forecastText(view.average, meter.unit),
    noForecast: anyReading && view.average === null,
    toCheck: flagged ? t("mobile.meters.needsCheck", { count: flagged }) : null,
    pending: pendingState(view.history.readings),
  };
}

type Decision = MeterView["history"]["decisions"][number];

export interface StatusLine {
  kind: "void" | "held" | "flag" | "confirmed" | "late" | "provisional";
  icon: IconName | null;
  text: string;
}

export interface ReadingRowView {
  value: string;
  struck: boolean;
  flagged: boolean;
  sourceIcon: IconName;
  meta: string;
  lines: StatusLine[];
  pending: Exclude<SyncState, "synced"> | null;
}

/** The signed use since the reading before it, as `+38` or `\u221212`. */
const useText = (use: number) => `${use >= 0 ? "+" : ""}${numberText(use)}`;

/** One reading on the meter page, with only the states that speak. */
export function readingRow(
  reading: PhoneReading,
  history: MeterView["history"],
  decision: Decision | undefined,
  timeZone: string,
): ReadingRowView {
  const meter = history.meter;
  const meta = t("mobile.meters.readingMeta", {
    when: meterDate(reading.recorded_at, timeZone),
    name: reading.actor_name,
    source: sourceText(reading.source),
  });
  const use = useForReading(history.confirmed, reading);
  const lines: StatusLine[] = [];
  if (reading.status === "void" && decision)
    lines.push({
      kind: "void",
      icon: "ban",
      text: t("mobile.meters.voidBy", {
        name: decision.actor_name,
        reason: decision.reason ?? "",
      }),
    });
  if (reading.status === "held")
    lines.push({ kind: "held", icon: "people", text: t("mobile.meters.held") });
  if (reading.status === "flagged" && reading.flag)
    lines.push({
      kind: "flag",
      icon: "warning",
      text: storedFlagText(reading, meter),
    });
  if (reading.status === "confirmed" && reading.flag && decision)
    lines.push({
      kind: "confirmed",
      icon: null,
      text: t("mobile.meters.confirmedBy", {
        name: decision.actor_name,
        when: meterDate(decision.created_at, timeZone),
      }),
    });
  if (reading.late_reason && reading.status !== "held")
    lines.push({
      kind: "late",
      icon: null,
      text: lateText(reading.late_reason),
    });
  if (reading.local && reading.status === "flagged")
    lines.push({
      kind: "provisional",
      icon: "sync",
      text: t("mobile.meters.provisional"),
    });
  return {
    value: readingText(reading.value, meter.unit),
    struck: reading.status === "void",
    flagged: reading.status === "flagged",
    sourceIcon: sourceIcon(reading.source),
    meta:
      use === null || reading.local
        ? meta
        : t("mobile.meters.useSince", { meta, use: useText(use) }),
    lines,
    pending: reading.local && reading.sync !== "synced" ? reading.sync : null,
  };
}

export type HistoryEntry =
  | { kind: "reading"; reading: PhoneReading; decision: Decision | undefined }
  | {
      kind: "reset";
      decision: Decision;
      text: string;
      label: string;
      meta: string;
    };

/**
 * The Readings list, newest first: readings in the filter, and on `All` the
 * rollovers and replacements between them.
 */
export function historyEntries(
  history: MeterView["history"],
  filter: ReadingFilter,
  timeZone: string,
): HistoryEntry[] {
  const unit = history.meter.unit;
  const decisions = new Map(history.decisions.map((d) => [d.reading_id, d]));
  const readings = filteredReadings(history.readings, filter).map(
    (reading) => ({
      at: reading.recorded_at,
      entry: {
        kind: "reading" as const,
        reading,
        decision: decisions.get(reading.id),
      },
    }),
  );
  const resets =
    filter === "all"
      ? history.decisions.flatMap((decision) =>
          decision.old_final === null || decision.new_start === null
            ? []
            : [
                {
                  at: decision.effective_at,
                  entry: {
                    kind: "reset" as const,
                    decision,
                    text: t("mobile.meters.resetReadings", {
                      old: readingText(decision.old_final, unit),
                      start: readingText(decision.new_start, unit),
                    }),
                    label: resetLabel(decision.kind),
                    meta: `${meterDate(decision.effective_at, timeZone)} · ${decision.actor_name}`,
                  },
                },
              ],
        )
      : [];
  return [...readings, ...resets]
    .reverse()
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((row) => row.entry);
}

const resetLabel = (kind: ReadingDecision["kind"]) =>
  t(
    kind === "rollover"
      ? "mobile.meters.rollover"
      : "mobile.meters.replacement",
  );

/** What an empty filter says; `All` with nothing is `No readings yet`. */
export function filterEmpty(filter: ReadingFilter) {
  return {
    text: t(
      filter === "all"
        ? "mobile.meters.noReadings"
        : filter === "flagged"
          ? "mobile.meters.noFlagged"
          : "mobile.meters.noVoids",
    ),
    showAll: filter !== "all",
  };
}

/** The line under the amber note for people who can't check it here. */
export function checkNoteText(note: CheckNote) {
  return note === "offline"
    ? t("mobile.meters.checkOffline")
    : note === "roles"
      ? t("mobile.meters.checkRoles")
      : null;
}

/**
 * The message after readings are saved with no signal: iPhone's toast has a
 * second line, Android's Snackbar one sentence.
 */
export function savedMessage(count: number, platform: "ios" | "android") {
  return platform === "ios"
    ? {
        text: t("mobile.meters.savedToast", { count }),
        body: t("mobile.meters.savedToastBody", { count }),
      }
    : { text: t("mobile.meters.savedSnackbar", { count }), body: null };
}

export interface Scan {
  assetId: string;
  at: number;
}

/** The dates under the use chart's axis: its first, middle and last day. */
export function chartDates(now: number, timeZone: string) {
  return [forecastWindow, forecastWindow / 2, 0].map((ago) =>
    meterDate(new Date(now - ago).toISOString(), timeZone, false),
  );
}

/** Only a scanned label counts as a scan; a typed code is `Typed`. */
export function scanOf(
  record: { kind: string; id: string },
  via: LabelVia,
  at: number,
): Scan | null {
  return record.kind === "asset" && via === "scan"
    ? { assetId: record.id, at }
    : null;
}

/** How long a scan of the asset counts for the readings taken after it. */
export const scanCounts = 15 * 60_000;

/** `Scanned 09:41` when this asset was just scanned, else `Typed`. */
export function readingSource(
  scan: Scan | null,
  assetId: string,
  now: number,
  timeZone: string,
) {
  const scanned =
    scan !== null &&
    scan.assetId === assetId &&
    now >= scan.at &&
    now - scan.at <= scanCounts;
  return scanned
    ? {
        source: "scanned" as const,
        label: t("mobile.meters.scannedAt", {
          time: clockText(new Date(scan.at), timeZone),
        }),
      }
    : { source: "typed" as const, label: t("mobile.meters.typed") };
}

/** iPhone's bar says how many readings Save keeps; Android's says Save. */
export function saveLabel(count: number, platform: "ios" | "android") {
  return platform === "ios" && count > 0
    ? t("mobile.meters.saveShort", { count })
    : t("mobile.meters.save");
}

export type MeterAction =
  | "confirm"
  | "rollover"
  | "replacement"
  | "void"
  | "meter";

// i18n-ignore: catalog keys for each action's failure
const failed = {
  confirm: "mobile.meters.confirmFailed",
  rollover: "mobile.meters.rolloverFailed",
  replacement: "mobile.meters.replacementFailed",
  void: "mobile.meters.voidFailed",
  meter: "mobile.meters.meterFailed",
} as const satisfies Record<MeterAction, string>;

/** The red note in an open form after a write that didn't go through. */
export function problemText(problem: WriteProblem, action: MeterAction) {
  switch (problem) {
    case "failed":
      return t(failed[action]);
    case "unknown":
      return t("mobile.meters.unknown");
    case "unknown_add":
      return t("mobile.meters.unknownAdd");
    case "reading_changed":
      return t("mobile.meters.readingChanged");
    case "unit_locked":
      return t("mobile.meters.meterChanged");
  }
}

/** `When it changed` as typed: `YYYY-MM-DD HH:MM` in the site's time. */
export const typedWhen = (at: string, timeZone: string) =>
  siteDateTimeInput(at, timeZone).replace("T", " ");

export interface ResetTyped {
  kind: "rollover" | "replacement";
  oldFinal: string;
  newStart: string;
  when: string;
}

/**
 * The rollover or replacement form: its errors once Record is tried, the
 * use it carries across, and the decision it sends. `initial` is the time the
 * form opened with; while `when` still reads it, that exact instant is sent.
 */
export function resetDraft(
  history: MeterView["history"],
  reading: PhoneReading | undefined,
  typed: ResetTyped,
  initial: string,
  timeZone: string,
) {
  const last = history.last_confirmed;
  const at =
    typed.when.trim() === typedWhen(initial, timeZone)
      ? initial
      : siteInstantOf(typed.when.trim().replace(" ", "T"), timeZone);
  const oldFinal = numberInput(typed.oldFinal);
  const newStart = numberInput(typed.newStart);
  const errors = {
    oldFinal:
      oldFinal === null || oldFinal < Math.max(last?.value ?? 0, 0)
        ? t("mobile.meters.resetFinalError")
        : undefined,
    newStart:
      newStart === null || newStart < 0
        ? t("mobile.meters.resetStartError")
        : undefined,
    when:
      !at || (last && Date.parse(at) < Date.parse(last.at))
        ? t("mobile.meters.resetAtError")
        : undefined,
  };
  const preview =
    at && oldFinal !== null && newStart !== null
      ? rolloverPreview(last, oldFinal, newStart, at, reading)
      : null;
  const decision: MeterDecision | null =
    preview && at && oldFinal !== null && newStart !== null
      ? {
          kind: typed.kind,
          old_final: oldFinal,
          new_start: newStart,
          effective_at: at,
          ...(preview.counts && reading ? { reading_id: reading.id } : {}),
        }
      : null;
  return { errors, preview, decision };
}

export interface MeterTyped {
  name: string;
  kind: Meter["kind"];
  unit: string;
  multiple: string;
  start: string;
}

/**
 * Add meter or Edit meter: its errors once Save is tried, and what it sends.
 * Kind and unit go only while they can change; `Flag at` only from an Admin;
 * a starting reading only on add, from someone who records readings.
 */
export function meterDraft(
  typed: MeterTyped,
  rules: { adding: boolean; locked: boolean; flagAt: boolean; start: boolean },
  startingReading: (value: number) => StartingReading,
) {
  const start = numberInput(typed.start);
  const multiple = numberInput(typed.multiple);
  const showStart = rules.adding && rules.start;
  const errors = {
    name: typed.name.trim() ? undefined : t("mobile.meters.nameError"),
    unit:
      !rules.locked && typed.kind === "counter" && !typed.unit.trim()
        ? t("mobile.meters.unitError")
        : undefined,
    start:
      showStart && typed.start.trim() && start === null
        ? t("mobile.meters.numberError")
        : undefined,
    multiple:
      rules.flagAt && (multiple === null || multiple <= 0)
        ? t("mobile.meters.flagAtError")
        : undefined,
  };
  const ok = Object.values(errors).every((e) => e === undefined);
  const fields: MeterFields | null = ok
    ? {
        name: typed.name.trim(),
        ...(!rules.locked
          ? {
              kind: typed.kind,
              unit: typed.kind === "hours" ? "hr" : typed.unit.trim(),
            }
          : {}),
        ...(rules.flagAt && multiple !== null
          ? { flag_multiple: multiple }
          : {}),
        ...(showStart && start !== null
          ? { starting_reading: startingReading(start) }
          : {}),
      }
    : null;
  return { errors, fields };
}
