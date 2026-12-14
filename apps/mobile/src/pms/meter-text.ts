import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  dayLabel,
  dayWithYear,
  type PmCycleOutcome,
  type PmDueRow,
  type PmDueView,
  type PmMeterNote,
  type PmNoForecast,
  type PmPreviewWait,
  type PmRow,
  type PmTrigger,
  type PmTriggerPreview,
} from "@hum/session";
import {
  forecastText,
  meterDate,
  meterIcon,
  noForecastHelp,
  numberText,
  readingText,
} from "../meters/copy.ts";
import type { IconName } from "../shell/icons";
import { pmCopy } from "./copy.ts";
import { outcomePill } from "./model.ts";

const or = (point: string) =>
  sessionText("session.pm-meter.register.or", { point });

/** Why there is no forecast, in the #517 sentence of a full view. */
const whyNoForecast = (reason: PmNoForecast) =>
  noForecastHelp(reason === "short_span" ? reason : null);

const compact = (reason: PmNoForecast) =>
  sessionText(`session.pm-meter.compact.${reason}`);

export function previewWaitText(why: PmPreviewWait): string {
  return sessionText(`session.pm-meter.wait.${why}`);
}

export interface PreviewTable {
  /** Null on a meter-only PM: one column. */
  time: { label: string; likely: boolean } | null;
  meter: { label: string; likely: boolean };
  rows: { label: string; time: string | null; meter: string }[];
  /** `Following due`, across both columns. */
  following: { label: string; value: string };
  /** The note under the table; `likely` puts the chip beside it. */
  outlook: { text: string; likely: PmTrigger | null } | null;
  notes: string[];
  tolerance: string;
  /** `Current next due`, when the scheduler's points differ from the first cycle. */
  current: { label: string; values: string[]; caption: string | null } | null;
}

/** The meter or combined setup preview, in the words of DESIGN.md's Schedule preview. */
export function triggerPreviewTable(
  p: PmTriggerPreview,
  unit: string,
): PreviewTable {
  const reading = (n: number) => readingText(n, unit);
  const f = p.meter.forecast;
  const likely = p.outlook?.kind === "likely_first" ? p.outlook.trigger : null;
  const forecast =
    f.kind === "date"
      ? sessionText("session.pm-meter.preview.about", { date: dayLabel(f.on) })
      : f.kind === "zero_use"
        ? sessionText("session.pm-meter.preview.noForecastDate")
        : f.kind === "no_forecast"
          ? t("mobile.meters.noForecast")
          : t("mobile.meters.dash");
  const time = p.time;
  return {
    time: time
      ? {
          label: sessionText("session.pm-meter.trigger.time"),
          likely: likely === "time",
        }
      : null,
    meter: {
      label: sessionText("session.pm-meter.meter"),
      likely: likely === "meter",
    },
    rows: [
      {
        label: sessionText("session.pm-meter.preview.firstDue"),
        time: time && dayWithYear(time.due_on),
        meter: reading(p.meter.due),
      },
      {
        label: sessionText("session.pm-meter.preview.workOrder"),
        time: time && dayLabel(time.order_on),
        meter: sessionText("session.pm-meter.preview.orderAt", {
          reading: reading(p.meter.order_at),
        }),
      },
      {
        label: sessionText("session.pm-meter.preview.onTimeWindow"),
        time:
          time &&
          pmCopy.windowValue(
            dayLabel(time.on_time_from),
            dayLabel(time.on_time_through),
          ),
        meter: pmCopy.windowValue(
          reading(p.meter.on_time_from),
          reading(p.meter.on_time_through),
        ),
      },
      {
        label: sessionText("session.pm-meter.preview.forecast"),
        time: time && t("mobile.meters.dash"),
        meter: forecast,
      },
    ],
    following: {
      label: pmCopy.previewFollowing,
      value:
        p.following.kind === "reading"
          ? reading(p.following.due)
          : p.following.kind === "set_when_cycle_ends"
            ? sessionText("session.pm-meter.preview.setWhenCycleEnds")
            : pmCopy.afterCompletion,
    },
    outlook: outlookNote(p, unit),
    notes: time
      ? [
          sessionText("session.pm-meter.orderNote.both", {
            date: dayLabel(time.order_on),
            reading: reading(p.meter.order_at),
          }),
          sessionText("session.pm-meter.orderNote.window"),
        ]
      : [
          sessionText("session.pm-meter.orderNote.meter", {
            reading: reading(p.meter.order_at),
          }),
        ],
    tolerance: time
      ? sessionText("session.pm-meter.tolerance.both", {
          days: pmCopy.days(Math.round(p.tolerance.days * 10) / 10),
          reading: reading(p.tolerance.reading ?? 0),
        })
      : sessionText("session.pm-meter.tolerance.meter", {
          reading: reading(p.tolerance.reading ?? 0),
        }),
    current: currentOf(p, unit),
  };
}

function outlookNote(
  p: PmTriggerPreview,
  unit: string,
): PreviewTable["outlook"] {
  const o = p.outlook;
  const f = p.meter.forecast;
  const both = p.time !== null;
  if (!o) return null;
  switch (o.kind) {
    case "likely_first": {
      if (f.kind !== "date") return null;
      const rate = forecastText(f.average, unit);
      return {
        likely: o.trigger,
        text:
          o.trigger === "meter" || !p.time
            ? sessionText("session.pm-meter.outlook.meterFirst", {
                date: dayLabel(f.on),
                rate,
              })
            : sessionText("session.pm-meter.outlook.timeFirst", {
                date: dayWithYear(p.time.due_on),
                forecast: dayLabel(f.on),
                rate,
              }),
      };
    }
    case "same_day":
      return p.time
        ? {
            likely: null,
            text: sessionText("session.pm-meter.outlook.sameDay", {
              date: dayWithYear(p.time.due_on),
            }),
          }
        : null;
    case "zero_use":
      return {
        likely: null,
        text: sessionText(
          both
            ? "session.pm-meter.outlook.zeroUseBoth"
            : "session.pm-meter.outlook.zeroUseMeter",
        ),
      };
    case "no_forecast":
      return {
        likely: null,
        text: [
          sessionText(
            both
              ? "session.pm-meter.outlook.noForecastBoth"
              : "session.pm-meter.outlook.noForecastMeter",
          ),
          whyNoForecast(o.reason),
        ].join(" "),
      };
    case "forecast":
    case "behind":
      return null;
  }
}

function currentOf(p: PmTriggerPreview, unit: string): PreviewTable["current"] {
  const c = p.current;
  if (!c) return null;
  const label = pmCopy.previewCurrent;
  if (c.kind === "after_completion")
    return { label, values: [pmCopy.afterCompletion], caption: null };
  if (c.kind === "after_open_order") {
    const points = [
      c.due_reading === null ? null : readingText(c.due_reading, unit),
      c.due_on && dayWithYear(c.due_on),
    ].filter((s): s is string => !!s);
    return {
      label,
      values: [
        pmCopy.previewAfterOpenOrder(
          points.length === 2
            ? `${points[0]} ${or(points[1] as string)}`
            : (points[0] ?? ""),
        ),
      ],
      caption: null,
    };
  }
  const { time, meter } = c.triggers;
  const values: string[] = [];
  if (time) values.push(dayWithYear(time.due_on));
  if (meter) {
    values.push(readingText(meter.due, unit));
    if (meter.forecast.kind === "date")
      values.push(
        sessionText("session.pm-meter.currentMeter", {
          reading: readingText(meter.lead, unit),
          date: dayLabel(meter.forecast.on),
        }),
      );
  }
  return {
    label,
    values,
    caption: c.floor ? sessionText(`session.pm-meter.floor.${c.floor}`) : null,
  };
}

export interface DueRowText {
  key: string;
  icon: IconName;
  point: string;
  sub: string;
  caption: string | null;
  /** The #517 sentence on why there is no forecast. */
  help: string | null;
  /** Shares of the interval: use so far and the lead tick. Null: no bar progress. */
  bar: { used: number; lead: number } | null;
  likely: boolean;
  /** The row as one sentence for VoiceOver and TalkBack. */
  spoken: string;
}

const share = (n: number, of: number) =>
  of > 0 ? Math.min(1, Math.max(0, n / of)) : 0;

/** The `Next due` rows on the PM page, in the order `pmDueView` gives. */
export function nextDueRows(
  view: PmDueView,
  at: { timeZone: string; meterKind?: "hours" | "counter" },
): DueRowText[] {
  return view.rows.map((row) => {
    const text = rowText(row, at);
    return {
      ...text,
      spoken: [
        text.point,
        text.sub,
        text.caption,
        text.likely ? sessionText("session.pm-meter.likelyFirst") : null,
        text.help,
      ]
        .filter(Boolean)
        .join(", "),
    };
  });
}

function rowText(
  row: PmDueRow,
  at: { timeZone: string; meterKind?: "hours" | "counter" },
): Omit<DueRowText, "spoken"> {
  if (row.kind === "time")
    return {
      key: "time",
      // i18n-ignore: a Hum icon ID
      icon: "clock",
      point: dayWithYear(row.due_on),
      sub: sessionText(
        row.only_date
          ? "session.pm-meter.next.timeOnly"
          : "session.pm-meter.next.time",
      ),
      caption: row.order_on
        ? sessionText("session.pm-meter.next.timeUseOrder", {
            used: row.used,
            interval: row.interval,
            date: dayLabel(row.order_on),
          })
        : sessionText("session.pm-meter.next.timeUse", {
            used: row.used,
            interval: row.interval,
          }),
      help: null,
      bar: {
        used: share(row.used, row.interval),
        lead: share(row.lead_after, row.interval),
      },
      likely: row.likely_first,
    };
  if (row.kind === "meter_later")
    return {
      key: "meter",
      icon: meterIcon(at.meterKind ?? "hours"),
      point: sessionText("session.pm-meter.next.meterLater"),
      sub: sessionText("session.pm-meter.meter"),
      caption: null,
      help: null,
      bar: null,
      likely: false,
    };
  const { unit, name } = row.meter;
  const reading = (n: number) => readingText(n, unit);
  const f = row.forecast;
  const sub =
    f.kind === "date"
      ? sessionText("session.pm-meter.next.forecast", {
          meter: name,
          date: dayLabel(f.on),
        })
      : f.kind === "zero_use"
        ? sessionText("session.pm-meter.next.noForecastDate", { meter: name })
        : f.stale
          ? sessionText("session.pm-meter.next.stale", {
              reading: reading(f.stale.value),
              date: meterDate(f.stale.at, at.timeZone, false),
              days: pmCopy.days(f.stale.days_ago),
            })
          : sessionText("session.pm-meter.next.noForecast", { meter: name });
  const caption =
    row.used === null
      ? row.order_at === null
        ? t("mobile.meters.noConfirmed")
        : sessionText("session.pm-meter.next.noConfirmedOrder", {
            reading: reading(row.order_at),
          })
      : row.order_at === null
        ? sessionText("session.pm-meter.next.meterUse", {
            used: numberText(row.used),
            interval: reading(row.interval),
          })
        : sessionText("session.pm-meter.next.meterUseOrder", {
            used: numberText(row.used),
            interval: reading(row.interval),
            reading: reading(row.order_at),
          });
  return {
    key: "meter",
    icon: meterIcon(row.meter.kind),
    point: reading(row.due),
    sub,
    caption,
    help: f.kind === "no_forecast" ? whyNoForecast(f.reason) : null,
    bar:
      row.used === null
        ? null
        : {
            used: share(row.used, row.interval),
            lead: share(row.lead_after, row.interval),
          },
    likely: row.likely_first,
  };
}

const combined = (view: PmDueView) =>
  view.rows.some((r) => r.kind === "time") &&
  view.rows.some((r) => r.kind !== "time");

/** The line under a combined PM's rows, or null. */
export function nextDueFooter(
  view: PmDueView,
  openCode: string | null,
): string | null {
  const o = view.outlook;
  if (!o || !combined(view)) return null;
  switch (o.kind) {
    case "likely_first":
      return sessionText("session.pm-meter.footer.likelyFirst");
    case "zero_use":
      return sessionText("session.pm-meter.footer.zeroUse");
    case "same_day":
      return sessionText("session.pm-meter.footer.sameDay");
    case "no_forecast":
      return sessionText("session.pm-meter.footer.noForecast");
    case "open_time_only":
      return openCode
        ? sessionText("session.pm-meter.footer.openTimeOnly", {
            order: openCode,
          })
        : null;
    default:
      return null;
  }
}

/** `No new work order while WO-1240 is open.`, when the open order holds the next one. */
export function heldText(
  view: PmDueView,
  openCode: string | null,
): string | null {
  return view.open_order?.held && openCode
    ? sessionText("session.pm-meter.held", { order: openCode })
    : null;
}

/** The helper under `None` for the open work order: only the server's `opens_at`. */
export function opensAtText(view: PmDueView, unit: string): string | null {
  const at = view.opens_at;
  if (!at || at.reading === null || view.open_order) return null;
  return at.on
    ? sessionText("session.pm-meter.opensAt.both", {
        reading: readingText(at.reading, unit),
        date: dayLabel(at.on),
      })
    : sessionText("session.pm-meter.opensAt.meter", {
        reading: readingText(at.reading, unit),
      });
}

/** `1 reading to check`, and that it doesn't count toward the lead point. */
export function checkText(
  view: PmDueView,
): { title: string; body: string } | null {
  return view.readings_to_check > 0
    ? {
        title: t("mobile.meters.needsCheck", {
          count: view.readings_to_check,
        }),
        body: sessionText("session.pm-meter.flagged.lead"),
      }
    : null;
}

/** The detail's `meter_note`, as a neutral note. */
export function meterNoteText(
  note: PmMeterNote,
  at: { meter: string; unit: string; pm: string; timeZone: string },
): { title: string; body: string } {
  const reading = (n: number) => readingText(n, at.unit);
  switch (note.kind) {
    case "meter_reset":
      return {
        title: sessionText(
          note.reset === "replacement"
            ? "session.pm-meter.note.meter_reset.replacement.title"
            : "session.pm-meter.note.meter_reset.rollover.title",
          { date: meterDate(note.on, at.timeZone, false) },
        ),
        body: sessionText("session.pm-meter.note.meter_reset.body", {
          meter: at.meter,
          pm: at.pm,
          reading: reading(note.due_reading),
          left: reading(note.use_left),
        }),
      };
    case "due_point_updated":
      return {
        title: sessionText("session.pm-meter.note.due_point_updated.title"),
        body: sessionText("session.pm-meter.note.due_point_updated.body", {
          order: note.work_order.code,
          from: reading(note.from),
          to: reading(note.to),
        }),
      };
    case "start_corrected":
      return {
        title: sessionText("session.pm-meter.note.start_corrected.title"),
        body: note.work_order
          ? sessionText("session.pm-meter.note.start_corrected.body", {
              order: note.work_order.code,
              reading: reading(note.reading),
              date: meterDate(note.confirmed_at, at.timeZone, false),
              outcome: outcomePill(note.work_order.outcome as PmCycleOutcome)
                .label,
            })
          : sessionText("session.pm-meter.note.start_corrected.bodyNoOrder", {
              reading: reading(note.reading),
              date: meterDate(note.confirmed_at, at.timeZone, false),
            }),
      };
  }
}

export interface DueLine {
  /** The earlier projected point. */
  lead: string;
  likely: boolean;
  /** The leading reading's forecast, beside the chip on a combined row. */
  about: string | null;
  /** The other point, or the meter-only forecast line. */
  lines: string[];
  /** `1 reading to check`, in amber. */
  check: string | null;
}

/** A meter or combined PM's due cell in the list; null keeps the #518 line. */
export function dueLine(view: PmDueView): DueLine | null {
  const rows = view.rows;
  if (!rows.some((r) => r.kind !== "time")) return null;
  const point = (row: Exclude<PmDueRow, { kind: "meter_later" }>) =>
    row.kind === "time"
      ? dayLabel(row.due_on)
      : readingText(row.due, row.meter.unit);
  // The meter point of an open combined PM isn't known yet; the page says so.
  const [first, ...rest] = rows.filter((r) => r.kind !== "meter_later");
  if (!first) return null;
  const about = (on: string) =>
    sessionText("session.pm-meter.register.about", { date: dayLabel(on) });
  const lines: string[] = [];
  for (const row of rest) {
    if (row.kind !== "meter") lines.push(or(point(row)));
    else if (row.forecast.kind === "zero_use")
      lines.push(
        sessionText("session.pm-meter.register.zeroUse", {
          reading: point(row),
        }),
      );
    else if (view.outlook?.kind === "same_day")
      lines.push(
        sessionText("session.pm-meter.register.sameDay", {
          reading: point(row),
        }),
      );
    else if (row.forecast.kind === "date")
      lines.push(
        sessionText("session.pm-meter.register.orAbout", {
          reading: point(row),
          date: dayLabel(row.forecast.on),
        }),
      );
    else lines.push(or(point(row)), compact(row.forecast.reason));
  }
  if (first.kind === "meter" && rest.length === 0) {
    const f = first.forecast;
    lines.push(
      f.kind === "date"
        ? about(f.on)
        : f.kind === "zero_use"
          ? sessionText("session.pm-meter.preview.noForecastDate")
          : compact(f.reason),
    );
  }
  return {
    lead: pmCopy.due(point(first)),
    likely: first.likely_first,
    about:
      first.kind === "meter" &&
      first.forecast.kind === "date" &&
      rest.length > 0
        ? about(first.forecast.on)
        : null,
    lines,
    check:
      view.readings_to_check > 0
        ? t("mobile.meters.needsCheck", { count: view.readings_to_check })
        : null,
  };
}

/** The interval naming both triggers: `Every 90 days or 500 hr`. */
export function intervalText(pm: PmRow): string {
  const unit = pm.meter?.unit;
  const meter =
    pm.meter_interval != null && unit
      ? readingText(pm.meter_interval, unit)
      : null;
  const days = pm.interval_days;
  if (days == null)
    return meter ? t("mobile.pms.meter.every", { reading: meter }) : "";
  return meter ? `${pmCopy.every(days)} ${or(meter)}` : pmCopy.every(days);
}
