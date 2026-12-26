import { t } from "@hum/i18n/web";
import {
  elapsedDays,
  type MeterFlag as Flag,
  forecastValue,
  type LateReason,
  type Meter,
  type NoForecast,
  type MeterPoint as Point,
  type MeterReading as Reading,
  type ReadingProgram,
  type ReadingSource,
} from "@hum/session";
import { proposalsCopy } from "./agent-proposals-copy.ts";
import type { IconId } from "./shell-model.ts";

export function numberText(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 12 }).format(
    value,
  );
}

export function rateText(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
    value,
  );
}

export function forecastText(average: number | null, unit: string) {
  const forecast = forecastValue(average);
  return forecast.kind === "none"
    ? t("web.meters.noForecast")
    : t("web.meters.rate", {
        reading: t("web.meters.numberUnit", {
          value: rateText(forecast.average),
          unit,
        }),
      });
}

/** What stands in for the last confirmed reading when there is none (#623). */
export function noneConfirmed(hasReadings: boolean) {
  return hasReadings ? t("web.meters.noConfirmed") : t("web.meters.noReadings");
}

/** Why there is no forecast: under it on the meter page, a tooltip in the
 * asset's meters table. */
export function noForecastHelp(reason: NoForecast | null) {
  return reason === "short_span"
    ? t("web.meters.noForecastShortSpan")
    : t("web.meters.noForecastHelp");
}

export function readingText(value: number, unit: string) {
  return t("web.meters.numberUnit", { value: numberText(value), unit });
}

export function deltaText(value: number, unit: string) {
  return t("web.meters.numberUnit", {
    value: `${value >= 0 ? "+" : ""}${numberText(value)}`,
    unit,
  });
}

export function meterDate(at: string, timeZone: string, withTime = true) {
  const date = new Date(at);
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(date);
  if (!withTime) return day;
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
  return `${day} ${time}`;
}

export function kindText(kind: Meter["kind"]) {
  return t(kind === "hours" ? "web.meters.hours" : "web.meters.counter");
}

export function meterIcon(kind: Meter["kind"]): IconId {
  // i18n-ignore: these are Hum icon IDs
  return kind === "hours" ? "timer" : "reading";
}

// i18n-ignore: each pair is a catalog key and a Hum icon ID
const sources = {
  typed: ["web.meters.typed", "pencil"],
  scanned: ["web.meters.scanned", "reading"],
  route_checkpoint: ["web.meters.route", "checklist"],
  sensor: ["web.meters.sensor", "source-sensor"],
  api: ["web.meters.api", "source-integration"],
} as const;

export const sourceText = (source: ReadingSource) => t(sources[source][0]);
export const sourceIcon = (source: ReadingSource): IconId => sources[source][1];

/** Who let a program's reading in (#1472); null when it wrote it under a grant. */
export function acceptedText(program: ReadingProgram): string | null {
  const { accepted } = program;
  if (!accepted) return null;
  const name = accepted.by_name ?? proposalsCopy.someone;
  return accepted.edited
    ? t("web.meters.editedBy", { name })
    : t("web.meters.acceptedBy", { name });
}

// i18n-ignore: catalog keys looked up by the server's reason code
const lateReasons = {
  retired: "web.meters.lateRetired",
  access_ended: "web.meters.lateAccess",
  closed: "web.meters.lateClosed",
  cancelled: "web.meters.lateCancelled",
  completed: "web.meters.lateCompleted",
  signed_off: "web.meters.lateSignedOff",
  count_replayed: "web.conflicts-copy.conflictsCopy.countReplayed",
  count_timing: "web.conflicts-copy.conflictsCopy.countTiming",
  count_discrepancy: "web.conflicts-copy.conflictsCopy.countDiscrepancy",
} as const satisfies Record<LateReason, string>;

export const lateText = (reason: LateReason) =>
  t("web.meters.lateEntry", { reason: t(lateReasons[reason]) });

export function flagText(
  flag: Flag,
  meter: Pick<Meter, "unit" | "flag_multiple">,
  last: Pick<Point, "value" | "at"> | null | undefined,
  average: number | null,
  value: number,
  at: string,
) {
  if (flag === "lower") {
    return last
      ? t("web.meters.lower", { last: readingText(last.value, meter.unit) })
      : t("web.meters.lowerShort");
  }
  const days = last ? elapsedDays(last.at, at) : 0;
  const multiple = numberText(meter.flag_multiple);
  if (!last || days <= 0 || (flag === "high_use" && average === null))
    return flag === "high_use"
      ? t("web.meters.highUseShort", { multiple })
      : t("web.meters.hoursLimitShort");
  const interval = {
    change: readingText(value - last.value, meter.unit),
    days:
      days < 0.1
        ? t("web.meters.lessThanDay")
        : t("web.meters.days", {
            // As written, so 1.01 days reads `1 day`.
            count: Number(days.toFixed(1)),
            value: rateText(days),
          }),
  };
  return flag === "high_use" && average !== null
    ? t("web.meters.highUse", {
        ...interval,
        multiple,
        average: rateText(average),
      })
    : t("web.meters.hoursLimit", interval);
}

/** The multiple a stored flag was checked against (#842). A flag raised
 * before that was stored reads the meter's. */
const checkedMultiple = (reading: Reading, meter: Meter) =>
  numberText(reading.flag_multiple ?? meter.flag_multiple);

export function storedFlagText(reading: Reading, meter: Meter) {
  if (reading.flag === "lower") return t("web.meters.lowerShort");
  return reading.flag === "high_use"
    ? t("web.meters.highUseShort", {
        multiple: checkedMultiple(reading, meter),
      })
    : t("web.meters.hoursLimitShort");
}

/** The needs-check sentence for a stored flag. */
export function flagSentence(reading: Reading, meter: Meter) {
  if (reading.flag === "lower") return t("web.meters.lowerBodyShort");
  return reading.flag === "high_use"
    ? t("web.meters.highUseBody", { multiple: checkedMultiple(reading, meter) })
    : t("web.meters.hoursLimitBody");
}
