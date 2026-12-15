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

export type MeterLoad =
  | "loading"
  | "offline"
  | "failed"
  | "refresh_failed"
  | "ready";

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

export function noneConfirmed(readings: readonly PhoneReading[]) {
  return t(
    readings.length > 0
      ? "mobile.meters.noConfirmed"
      : "mobile.meters.noReadings",
  );
}

export function groupRow(view: MeterView, timeZone: string): GroupRow {
  const { meter, summary } = view;
  // A reading still on this phone leads the row only once Hum has confirmed
  // one (#623), and a flagged one waits for a check, so it never does.
  const mine =
    summary.last_confirmed &&
    view.history.readings.findLast((r) => r.local && r.status !== "flagged");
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

const useText = (use: number) => `${use >= 0 ? "+" : ""}${numberText(use)}`;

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

export function checkNoteText(note: CheckNote) {
  return note === "offline"
    ? t("mobile.meters.checkOffline")
    : note === "roles"
      ? t("mobile.meters.checkRoles")
      : null;
}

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

export function chartDates(now: number, timeZone: string) {
  return [forecastWindow, forecastWindow / 2, 0].map((ago) =>
    meterDate(new Date(now - ago).toISOString(), timeZone, false),
  );
}

export function scanOf(
  record: { kind: string; id: string },
  via: LabelVia,
  at: number,
): Scan | null {
  return record.kind === "asset" && via === "scan"
    ? { assetId: record.id, at }
    : null;
}

export const scanCounts = 15 * 60_000;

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

export const typedWhen = (at: string, timeZone: string) =>
  siteDateTimeInput(at, timeZone).replace("T", " ");

export interface ResetTyped {
  kind: "rollover" | "replacement";
  oldFinal: string;
  newStart: string;
  when: string;
}

/**
 * When the counter changed, until someone says otherwise: the waiting reading's
 * own time, but never before the last confirmed reading, which Hum refuses.
 */
export function changedAt(
  reading: PhoneReading | undefined,
  last: MeterView["history"]["last_confirmed"],
  now = new Date().toISOString(),
) {
  const at = reading?.recorded_at ?? now;
  return last && Date.parse(last.at) > Date.parse(at) ? last.at : at;
}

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
  const duePoints = history.pm_plans.map((plan) => {
    const due = plan.next_due_reading;
    return {
      id: plan.id,
      name: [plan.code, plan.title].filter(Boolean).join(" · "),
      change:
        preview && due !== null && plan.state !== "ended"
          ? t("mobile.meters.duePointShift", {
              before: numberText(due),
              after: readingText(due + preview.shift, history.meter.unit),
            })
          : undefined,
    };
  });
  return { errors, preview, decision, duePoints };
}

export interface MeterTyped {
  name: string;
  kind: Meter["kind"];
  unit: string;
  multiple: string;
  start: string;
}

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
