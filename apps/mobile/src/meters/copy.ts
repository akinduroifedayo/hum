import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  dayWithYear,
  elapsedDays,
  type MeterFlag as Flag,
  forecastValue,
  type LateReason,
  type Meter,
  type MeterHistory,
  meterPmForecastOn,
  type NoForecast,
  type MeterPoint as Point,
  previousPoint,
  type MeterReading as Reading,
  type ReadingSource,
  siteToday,
} from "@hum/session";
import type { IconName } from "../shell/icons.tsx";
import type { MeterView } from "./data.ts";

export function numberText(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 12 })
    .format(value)
    .replace("-", "\u2212");
}

export function rateText(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
    value,
  );
}

export function readingText(value: number, unit: string) {
  return t("mobile.meters.numberUnit", { value: numberText(value), unit });
}

/** `14,450–14,550 hr`. The unit stays on the last number's line. */
export function readingRangeText(
  from: number,
  through: number,
  unit: string | null,
) {
  const range = t("mobile.pms.meter.readingRange", {
    from: numberText(from),
    to: numberText(through),
  });
  return unit
    ? t("mobile.meters.numberUnit", { value: range, unit }).replace(
        " ",
        "\u00a0",
      )
    : range;
}

export function deltaText(value: number, unit: string) {
  return t("mobile.meters.numberUnit", {
    value: `${value >= 0 ? "+" : ""}${numberText(value)}`,
    unit,
  });
}

export function forecastText(average: number | null, unit: string) {
  const forecast = forecastValue(average);
  return forecast.kind === "none"
    ? t("mobile.meters.noForecast")
    : t("mobile.meters.rate", {
        reading: t("mobile.meters.numberUnit", {
          value: rateText(forecast.average),
          unit,
        }),
      });
}

export function planForecasts(
  view: MeterView,
  timeZone: string,
  at = new Date(),
) {
  const today = siteToday(at, timeZone);
  const facts = {
    last_confirmed: view.history.last_confirmed,
    average_per_day: view.average,
    no_forecast: view.noForecast,
  };
  return view.history.pm_plans.map((plan) => {
    const on = meterPmForecastOn(plan, facts, today);
    return {
      id: plan.id,
      text: on
        ? `${plan.title} · ${sessionText("session.pm-meter.preview.about", { date: dayWithYear(on) })}`
        : plan.title,
    };
  });
}

export function noForecastHelp(reason: NoForecast | null) {
  return reason === "short_span"
    ? t("mobile.meters.noForecastShortSpan")
    : t("mobile.meters.noForecastHelp");
}

export function meterDate(at: string, timeZone: string, withTime = true) {
  const date = new Date(at);
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(date);
  if (!withTime) return day;
  return `${day} ${clockText(at, timeZone)}`;
}

export function clockText(at: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(at));
}

export function kindText(kind: Meter["kind"]) {
  return t(kind === "hours" ? "mobile.meters.hours" : "mobile.meters.counter");
}

export function meterIcon(kind: Meter["kind"]): IconName {
  // i18n-ignore: these are Hum icon IDs
  return kind === "hours" ? "timer" : "reading";
}

// i18n-ignore: each pair is a catalog key and a Hum icon ID
const sources = {
  typed: ["mobile.meters.typed", "pencil"],
  scanned: ["mobile.meters.scanned", "scan"],
  route_checkpoint: ["mobile.meters.route", "checklist"],
  sensor: ["mobile.meters.sensor", "waveform"],
  api: ["mobile.meters.api", "source-integration"],
} as const;

export const sourceText = (source: ReadingSource) => t(sources[source][0]);
export const sourceIcon = (source: ReadingSource): IconName =>
  sources[source][1];

// i18n-ignore: catalog keys looked up by the server's reason code
const lateReasons = {
  retired: "mobile.meters.lateRetired",
  access_ended: "mobile.meters.lateAccess",
  closed: "mobile.meters.lateClosed",
  cancelled: "mobile.meters.lateCancelled",
  completed: "mobile.meters.lateCompleted",
  signed_off: "mobile.meters.lateSignedOff",
  count_replayed: "mobile.inbox.copy.inboxCopy.countReplayed",
  count_timing: "mobile.inbox.copy.inboxCopy.countTiming",
  count_discrepancy: "mobile.inbox.copy.inboxCopy.countDiscrepancy",
} as const satisfies Record<LateReason, string>;

export const lateText = (reason: LateReason) =>
  t("mobile.meters.lateEntry", { reason: t(lateReasons[reason]) });

export function flagText(
  flag: Flag,
  meter: Pick<Meter, "unit" | "flag_multiple">,
  last: Point | null | undefined,
  average: number | null,
  value: number,
  at: string,
) {
  if (flag === "lower") {
    return last
      ? t("mobile.meters.lower", { last: readingText(last.value, meter.unit) })
      : t("mobile.meters.lowerShort");
  }
  const days = last ? elapsedDays(last.at, at) : 0;
  const multiple = numberText(meter.flag_multiple);
  if (!last || days <= 0 || (flag === "high_use" && average === null))
    return flag === "high_use"
      ? t("mobile.meters.highUseShort", { multiple })
      : t("mobile.meters.hoursLimitShort");
  const interval = {
    change: readingText(value - last.value, meter.unit),
    days:
      days < 0.1
        ? t("mobile.meters.lessThanDay")
        : t("mobile.meters.days", { count: days, value: rateText(days) }),
  };
  return flag === "high_use" && average !== null
    ? t("mobile.meters.highUse", {
        ...interval,
        multiple,
        average: rateText(average),
      })
    : t("mobile.meters.hoursLimit", interval);
}

const checkedMultiple = (reading: Reading, meter: Meter) =>
  numberText(reading.flag_multiple ?? meter.flag_multiple);

export function storedFlagText(reading: Reading, meter: Meter) {
  if (reading.flag === "lower") return t("mobile.meters.lowerShort");
  return reading.flag === "high_use"
    ? t("mobile.meters.highUseShort", {
        multiple: checkedMultiple(reading, meter),
      })
    : t("mobile.meters.hoursLimitShort");
}

export function flagSentence(
  reading: Reading,
  meter: Meter,
  last: Point | undefined,
) {
  if (reading.flag === "lower")
    return last
      ? t("mobile.meters.lowerBody", { last: numberText(last.value) })
      : t("mobile.meters.lowerBodyShort");
  return reading.flag === "high_use"
    ? t("mobile.meters.highUseBody", {
        multiple: checkedMultiple(reading, meter),
      })
    : t("mobile.meters.hoursLimitBody");
}

export function needsCheckText(
  reading: Reading,
  history: Pick<MeterHistory, "meter" | "confirmed">,
  timeZone: string,
) {
  const { meter } = history;
  const values = {
    reading: readingText(reading.value, meter.unit),
    when: meterDate(reading.recorded_at, timeZone),
    reason: flagSentence(
      reading,
      meter,
      previousPoint(history.confirmed, reading),
    ),
  };
  return reading.flag === "lower"
    ? t("mobile.meters.needsCheckBody", values)
    : t("mobile.meters.needsCheckBodyHigh", values);
}
