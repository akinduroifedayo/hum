import { t } from "@hum/i18n/web";
import type { PmRecoveryRow } from "@hum/session";
import { numberText, readingText } from "./meters-copy.ts";
import { pmDayText } from "./pms-model.ts";

const dayText = (iso: string) => pmDayText(iso, undefined, true);
const readingIn = (unit: string | null) => (value: number) =>
  unit ? readingText(value, unit) : numberText(value);

export function pmRecoveryStatusText({ status, window: w }: PmRecoveryRow) {
  if (w.kind === "time") {
    const through = { date: dayText(w.through) };
    if (status === "late") return t("web.pm-recovery.late", through);
    if (status === "upcoming")
      return t("web.pm-recovery.upcoming", { date: dayText(w.from) });
    return t("web.pm-recovery.atRisk", through);
  }
  const reading = readingIn(w.unit);
  switch (status) {
    case "late":
      return t("web.pm-recovery.lateAt", { reading: reading(w.through) });
    case "at_risk":
      return t("web.pm-recovery.atRiskAt", { reading: reading(w.through) });
    case "upcoming":
      return t("web.pm-recovery.upcomingAt", { reading: reading(w.from) });
    case null:
      return t("web.pm-recovery.readingNeeded", {
        from: numberText(w.from),
        through: reading(w.through),
      });
  }
}

export function pmRecoveryMeta({ window: w }: PmRecoveryRow) {
  if (w.kind === "time")
    return t("web.pm-compliance.dueOn", { date: dayText(w.due_on) });
  const reading = readingIn(w.unit);
  const due = t("web.pm-recovery.dueAt", { reading: reading(w.due) });
  return w.reading === null
    ? due
    : `${due} · ${t("web.pm-recovery.lastConfirmed", { reading: reading(w.reading) })}`;
}

export function pmRecoveryMissingText(row: PmRecoveryRow) {
  if (!row.missing_reading) return null;
  return row.window.kind === "meter"
    ? t("web.pm-recovery.missingReading")
    : t("web.pm-recovery.missingReadingDated");
}
