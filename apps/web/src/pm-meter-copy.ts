import * as session from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  type PmCycleOutcome,
  type PmDueRow,
  type PmDueView,
  type PmMeterChoice,
  type PmMeterNote,
  type PmMeterReadingState,
  type PmMeterReadout,
  type PmMeterReason,
  type PmMode,
  type PmNoForecast,
  type PmOrderSource,
  type PmOutcome,
  type PmPreviewWait,
  type PmRow,
  type PmSwitchMove,
  type PmTolerance,
  type PmTrigger,
  type PmTriggerChoice,
  type PmTriggerPreview,
  type PmTriggerSettings,
  pmEndedText,
  pmOpenOrderText,
  pmPointsText,
  pmSwitchedText,
} from "@hum/session";
import {
  meterDate,
  meterIcon,
  noForecastHelp,
  numberText,
  rateText,
  readingText,
} from "./meters-copy.ts";
import type { PmAnswer } from "./pms-api.ts";
import {
  daysText,
  happenedText,
  intervalText,
  outcomeText,
  withOrder,
} from "./pms-copy.ts";
import {
  pmAnswerView,
  pmDayText,
  pmHappened,
  pmRangeText,
} from "./pms-model.ts";
import type { IconId } from "./shell-model.ts";

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;

export function triggerTitle(trigger: PmTriggerChoice) {
  switch (trigger) {
    case "time":
      return session.t("session.pm-meter.trigger.time");
    case "meter":
      return session.t("session.pm-meter.trigger.meter");
    case "both":
      return session.t("session.pm-meter.trigger.both");
  }
}

export function triggerHelp(trigger: PmTriggerChoice) {
  switch (trigger) {
    case "time":
      return session.t("session.pm-meter.trigger.timeHelp");
    case "meter":
      return session.t("session.pm-meter.trigger.meterHelp");
    case "both":
      return session.t("session.pm-meter.trigger.bothHelp");
  }
}

/** The #517 words for a meter with no confirmed reading (#623). */
function noneText(state: PmMeterReadingState) {
  return state.kind === "no_readings"
    ? t("web.meters.noReadings")
    : t("web.meters.noConfirmed");
}

/** `Run hours · last 14,280 hr`, `Motor starts · No readings yet`. */
export function meterOptionText(choice: PmMeterChoice) {
  return choice.reading.kind === "confirmed"
    ? session.t("session.pm-meter.option", {
        name: choice.name,
        reading: readingText(choice.reading.value, choice.unit),
      })
    : t("web.pm-meter.optionNone", {
        name: choice.name,
        state: noneText(choice.reading),
      });
}

export function startHelpText(
  state: PmMeterReadingState | null,
  unit: string,
  timeZone: string,
) {
  if (!state) return null;
  switch (state.kind) {
    case "confirmed":
      return session.t("session.pm-meter.startHelp.confirmed", {
        reading: readingText(state.value, unit),
        date: meterDate(state.at, timeZone, false),
      });
    case "no_readings":
      return session.t("session.pm-meter.startHelp.no_readings");
    case "no_confirmed":
      return session.t("session.pm-meter.startHelp.no_confirmed");
  }
}

/** A reading at a fixed number of decimals, so the lead readout shows the exact threshold. */
export function fixedReadingText(
  value: number,
  decimals: number,
  unit: string,
) {
  const text = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return t("web.meters.numberUnit", { value: text, unit });
}

/** The live lead readout; null when the block shows none. */
export function readoutText(readout: PmMeterReadout, unit: string) {
  switch (readout.kind) {
    case "ready":
      return session.t("session.pm-meter.readout", {
        reading: fixedReadingText(readout.opens_at, readout.decimals, unit),
        before: fixedReadingText(readout.before_due, readout.decimals, unit),
      });
    case "needs_start":
      return session.t("session.pm-meter.readoutNeedsStart");
    case "invalid":
    case "no_meter":
      return null;
  }
}

export function meterReasonText(reason: PmMeterReason) {
  switch (reason) {
    case "choose_meter":
      return session.t("session.pm-meter.problem.choose_meter");
    case "interval_above_zero":
      return session.t("session.pm-meter.problem.interval_above_zero");
    case "start_blank":
      return session.t("session.pm-meter.problem.start_blank");
    case "start_zero_or_more":
      return session.t("session.pm-meter.problem.start_zero_or_more");
    case "whole_percent":
      return session.t("session.pm-meter.problem.whole_percent");
  }
}

export function fixFieldsText(count: number) {
  return session.t("session.pm-meter.fixFields", { count });
}

/** The time lead's help: the limit for the entered interval, once it reads. */
export function timeLeadHelp(leadMax: number | null, intervalDays: string) {
  return leadMax === null
    ? t("web.pms.fieldLeadHelp")
    : session.t("session.pm-meter.timeLeadHelp", {
        max: leadMax,
        interval: intervalDays.trim(),
      });
}

/** The Fixed and Floating cards' help for the picked trigger. */
export function modeHelp(mode: PmMode, trigger: PmTriggerChoice) {
  if (trigger === "both")
    return mode === "fixed"
      ? session.t("session.pm-meter.mode.fixedBoth")
      : session.t("session.pm-meter.mode.floatingBoth");
  if (trigger === "meter" && mode === "fixed")
    return session.t("session.pm-meter.mode.fixedMeter");
  return mode === "fixed" ? t("web.pms.fixedHelp") : t("web.pms.floatingHelp");
}

/** The tolerance control's help on a meter or combined PM; null keeps the #518 help. */
export function toleranceHelp(trigger: PmTriggerChoice, admin: boolean) {
  if (trigger === "time") return null;
  if (admin)
    return trigger === "both"
      ? session.t("session.pm-meter.tolerance.bothAdmin")
      : session.t("session.pm-meter.tolerance.meterAdmin");
  return trigger === "both"
    ? session.t("session.pm-meter.tolerance.bothHelp")
    : null;
}

/** The scheduler's window in each trigger's unit, under the tolerance control. */
export function toleranceReadout(tolerance: PmTolerance, unit: string) {
  if (tolerance.reading === undefined) return null;
  const reading = readingText(tidy(tolerance.reading), unit);
  return tolerance.days > 0
    ? session.t("session.pm-meter.tolerance.both", {
        days: daysText(tidy(tolerance.days)),
        reading,
      })
    : session.t("session.pm-meter.tolerance.meter", { reading });
}

export function waitText(why: PmPreviewWait) {
  switch (why) {
    case "choose_meter":
      return session.t("session.pm-meter.wait.choose_meter");
    case "needs_start":
      return session.t("session.pm-meter.wait.needs_start");
    case "invalid":
      return session.t("session.pm-meter.wait.invalid");
  }
}

export function readingRangeText(from: number, to: number, unit: string) {
  return t("web.pm-meter.readingRange", {
    from: numberText(tidy(from)),
    to: readingText(tidy(to), unit),
  });
}

const rateOf = (average: number, unit: string) =>
  t("web.meters.rate", {
    reading: t("web.meters.numberUnit", { value: rateText(average), unit }),
  });

export interface PmPreviewRow {
  label: string;
  /** Null on a meter-only PM, which has no time column. */
  time: string | null;
  meter: string;
}

/** The first-cycle table (DESIGN.md, Schedule preview). */
export function previewRows(
  preview: PmTriggerPreview,
  unit: string,
  today: string,
): PmPreviewRow[] {
  const { time, meter } = preview;
  const dash = t("web.meters.dash");
  const forecast =
    meter.forecast.kind === "date"
      ? session.t("session.pm-meter.preview.about", {
          date: pmDayText(meter.forecast.on, today),
        })
      : meter.forecast.kind === "zero_use"
        ? session.t("session.pm-meter.preview.noForecastDate")
        : meter.forecast.kind === "no_forecast"
          ? t("web.meters.noForecast")
          : dash;
  return [
    {
      label: session.t("session.pm-meter.preview.firstDue"),
      time: time && pmDayText(time.due_on, today, true),
      meter: readingText(tidy(meter.due), unit),
    },
    {
      label: session.t("session.pm-meter.preview.workOrder"),
      time: time && pmDayText(time.order_on, today),
      meter: session.t("session.pm-meter.preview.orderAt", {
        reading: readingText(tidy(meter.order_at), unit),
      }),
    },
    {
      label: session.t("session.pm-meter.preview.onTimeWindow"),
      time: time && pmRangeText(time.on_time_from, time.on_time_through),
      meter: readingRangeText(meter.on_time_from, meter.on_time_through, unit),
    },
    {
      label: session.t("session.pm-meter.preview.forecast"),
      time: time && dash,
      meter: forecast,
    },
  ];
}

export function previewFollowingText(preview: PmTriggerPreview, unit: string) {
  switch (preview.following.kind) {
    case "reading":
      return readingText(tidy(preview.following.due), unit);
    case "after_completion":
      return t("web.pms.next.after_completion");
    case "set_when_cycle_ends":
      return session.t("session.pm-meter.preview.setWhenCycleEnds");
  }
}

/** The note under the table: the outlook, then the #517 reason when there is no forecast. */
export function previewOutlookText(
  preview: PmTriggerPreview,
  unit: string,
  today: string,
): { chip: boolean; lines: string[] } {
  const outlook = preview.outlook;
  const forecast = preview.meter.forecast;
  const time = preview.time;
  if (!outlook) return { chip: false, lines: [] };
  switch (outlook.kind) {
    case "likely_first":
      if (forecast.kind !== "date") return { chip: false, lines: [] };
      return {
        chip: true,
        lines: [
          outlook.trigger === "meter" || !time
            ? session.t("session.pm-meter.outlook.meterFirst", {
                date: pmDayText(forecast.on, today),
                rate: rateOf(forecast.average, unit),
              })
            : session.t("session.pm-meter.outlook.timeFirst", {
                date: pmDayText(time.due_on, today, true),
                forecast: pmDayText(forecast.on, today),
                rate: rateOf(forecast.average, unit),
              }),
        ],
      };
    case "same_day":
      return {
        chip: false,
        lines: [
          session.t("session.pm-meter.outlook.sameDay", {
            date: time ? pmDayText(time.due_on, today, true) : "",
          }),
        ],
      };
    case "zero_use":
      return {
        chip: false,
        lines: [
          time
            ? session.t("session.pm-meter.outlook.zeroUseBoth")
            : session.t("session.pm-meter.outlook.zeroUseMeter"),
        ],
      };
    case "no_forecast":
      return {
        chip: false,
        lines: [
          time
            ? session.t("session.pm-meter.outlook.noForecastBoth")
            : session.t("session.pm-meter.outlook.noForecastMeter"),
          noForecastHelp(outlook.reason === "short_span" ? "short_span" : null),
        ],
      };
    case "forecast":
    case "behind":
      return { chip: false, lines: [] };
  }
}

/** When the work order is made, never at the forecast. */
export function previewOrderNote(
  preview: PmTriggerPreview,
  unit: string,
  today: string,
): string[] {
  const reading = readingText(tidy(preview.meter.order_at), unit);
  return preview.time
    ? [
        session.t("session.pm-meter.orderNote.both", {
          date: pmDayText(preview.time.order_on, today),
          reading,
        }),
        session.t("session.pm-meter.orderNote.window"),
      ]
    : [session.t("session.pm-meter.orderNote.meter", { reading })];
}

export function likelyFirstText() {
  return session.t("session.pm-meter.likelyFirst");
}

export function floorText(floor: PmTrigger | "both") {
  switch (floor) {
    case "time":
      return session.t("session.pm-meter.floor.time");
    case "meter":
      return session.t("session.pm-meter.floor.meter");
    case "both":
      return session.t("session.pm-meter.floor.both");
  }
}

export interface PmCurrentLine {
  point: string;
  sub: string | null;
}

/** `Current next due` above the first-cycle example, per applicable trigger. */
export function previewCurrentLines(
  preview: PmTriggerPreview,
  unit: string,
  today: string,
): { lines: PmCurrentLine[]; floor: string | null } | null {
  const current = preview.current;
  if (!current) return null;
  if (current.kind === "after_completion")
    return {
      lines: [{ point: t("web.pms.next.after_completion"), sub: null }],
      floor: null,
    };
  if (current.kind === "after_open_order") {
    const date =
      current.due_on === null ? null : pmDayText(current.due_on, today);
    const reading =
      current.due_reading === null
        ? null
        : readingText(tidy(current.due_reading), unit);
    const point =
      date && reading
        ? `${date} ${session.t("session.pm-meter.register.or", { point: reading })}`
        : (date ?? reading ?? "");
    return {
      lines: [
        {
          point: t("web.pms.previewAfterOpenOrder", { date: point }),
          sub: null,
        },
      ],
      floor: null,
    };
  }
  const { time, meter } = current.triggers;
  const lines: PmCurrentLine[] = [];
  if (time)
    lines.push({
      point: pmDayText(time.due_on, today, true),
      sub: null,
    });
  if (meter) {
    const lead = readingText(tidy(meter.lead), unit);
    lines.push({
      point: readingText(tidy(meter.due), unit),
      sub:
        meter.forecast.kind === "date"
          ? session.t("session.pm-meter.currentMeter", {
              reading: lead,
              date: pmDayText(meter.forecast.on, today),
            })
          : session.t("session.pm-meter.preview.orderAt", { reading: lead }),
    });
  }
  return {
    lines,
    floor: current.floor ? floorText(current.floor) : null,
  };
}

export interface PmDueRowText {
  icon: IconId;
  point: string;
  sub: string;
  /** Use or days since the cycle's start, and the lead tick, as shares of the interval. */
  bar: { used: number; tick: number } | null;
  caption: string | null;
  help: string | null;
  likely_first: boolean;
}

const share = (n: number, of: number) =>
  of > 0 ? Math.min(1, Math.max(0, n / of)) : 0;

/** One `Next due` row on the PM page (DESIGN.md, Next due on the PM page). */
export function dueRowText(row: PmDueRow, today: string, timeZone: string) {
  switch (row.kind) {
    case "time":
      return {
        // i18n-ignore: icon id
        icon: "calendar",
        point: pmDayText(row.due_on, today, true),
        sub: row.only_date
          ? session.t("session.pm-meter.next.timeOnly")
          : session.t("session.pm-meter.next.time"),
        bar: {
          used: share(row.used, row.interval),
          tick: share(row.lead_after, row.interval),
        },
        caption: row.order_on
          ? session.t("session.pm-meter.next.timeUseOrder", {
              used: row.used,
              interval: row.interval,
              date: pmDayText(row.order_on, today),
            })
          : session.t("session.pm-meter.next.timeUse", {
              used: row.used,
              interval: row.interval,
            }),
        help: null,
        likely_first: row.likely_first,
      } satisfies PmDueRowText;
    case "meter": {
      const { unit, name } = row.meter;
      const f = row.forecast;
      const order =
        row.order_at === null ? null : readingText(tidy(row.order_at), unit);
      const sub =
        f.kind === "date"
          ? session.t("session.pm-meter.next.forecast", {
              meter: name,
              date: pmDayText(f.on, today),
            })
          : f.kind === "zero_use"
            ? session.t("session.pm-meter.next.noForecastDate", {
                meter: name,
              })
            : f.stale
              ? session.t("session.pm-meter.next.stale", {
                  reading: readingText(f.stale.value, unit),
                  date: meterDate(f.stale.at, timeZone, false),
                  days: t("web.meters.days", {
                    count: f.stale.days_ago,
                    value: f.stale.days_ago,
                  }),
                })
              : f.reason === "no_readings"
                ? t("web.meters.noReadings")
                : session.t("session.pm-meter.next.noForecast", {
                    meter: name,
                  });
      let caption: string;
      if (row.used === null)
        caption = order
          ? session.t("session.pm-meter.next.noConfirmedOrder", {
              reading: order,
            })
          : t("web.meters.noConfirmed");
      else {
        const use = {
          used: numberText(tidy(row.used)),
          interval: readingText(tidy(row.interval), unit),
        };
        caption = order
          ? session.t("session.pm-meter.next.meterUseOrder", {
              ...use,
              reading: order,
            })
          : session.t("session.pm-meter.next.meterUse", use);
      }
      return {
        icon: meterIcon(row.meter.kind),
        point: readingText(tidy(row.due), unit),
        sub,
        bar:
          row.used === null
            ? null
            : {
                used: share(row.used, row.interval),
                tick: share(row.lead_after, row.interval),
              },
        caption,
        help:
          f.kind === "no_forecast" && f.reason !== "no_readings"
            ? noForecastHelp(f.reason === "short_span" ? "short_span" : null)
            : null,
        likely_first: row.likely_first,
      } satisfies PmDueRowText;
    }
    case "meter_later":
      return {
        // i18n-ignore: icon id
        icon: "reading",
        point: session.t("session.pm-meter.next.meterLater"),
        sub: "",
        bar: null,
        caption: null,
        help: null,
        likely_first: false,
      } satisfies PmDueRowText;
  }
}

/** The footer under the `Next due` rows of a combined PM. */
export function dueFooterText(view: PmDueView, openCode: string | null) {
  const combined =
    view.rows.some((r) => r.kind === "time") &&
    view.rows.some((r) => r.kind !== "time");
  const outlook = view.outlook;
  if (!combined || !outlook) return null;
  switch (outlook.kind) {
    case "likely_first":
      return session.t("session.pm-meter.footer.likelyFirst");
    case "zero_use":
      return session.t("session.pm-meter.footer.zeroUse");
    case "same_day":
      return session.t("session.pm-meter.footer.sameDay");
    case "no_forecast":
      return session.t("session.pm-meter.footer.noForecast");
    case "open_time_only":
      return openCode
        ? session.t("session.pm-meter.footer.openTimeOnly", {
            order: openCode,
          })
        : null;
    default:
      return null;
  }
}

export function heldText(openCode: string) {
  return session.t("session.pm-meter.held", { order: openCode });
}

/** The muted helper under `None`: where the next order opens (#622). */
export function opensAtText(
  opensAt: { reading: number | null; on: string | null } | null,
  unit: string,
  today: string,
) {
  if (!opensAt || opensAt.reading === null) return null;
  const reading = readingText(tidy(opensAt.reading), unit);
  return opensAt.on
    ? session.t("session.pm-meter.opensAt.both", {
        reading,
        date: pmDayText(opensAt.on, today),
      })
    : session.t("session.pm-meter.opensAt.meter", { reading });
}

export function needsCheckText(count: number) {
  return t("web.meters.needsCheck", { count });
}

export function compactText(reason: PmNoForecast) {
  switch (reason) {
    case "no_readings":
      return session.t("session.pm-meter.compact.no_readings");
    case "no_confirmed":
      return session.t("session.pm-meter.compact.no_confirmed");
    case "few_readings":
      return session.t("session.pm-meter.compact.few_readings");
    case "short_span":
      return session.t("session.pm-meter.compact.short_span");
  }
}

export interface PmRegisterDue {
  lead: string;
  chip: boolean;
  /** The leading reading's forecast, beside the chip on a combined row. */
  about?: string;
  lines: string[];
}

function pointText(
  row: Exclude<PmDueRow, { kind: "meter_later" }>,
  today: string,
) {
  return row.kind === "time"
    ? pmDayText(row.due_on, today)
    : readingText(tidy(row.due), row.meter.unit);
}

/** The register's due cell for a meter or combined PM (DESIGN.md, PM register); null leaves the #518 cell. */
export function registerDue(
  view: PmDueView,
  today: string,
): PmRegisterDue | null {
  const rows = view.rows.filter(
    (r): r is Exclude<PmDueRow, { kind: "meter_later" }> =>
      r.kind !== "meter_later",
  );
  const first = rows[0];
  if (!first) return null;
  const meter = rows.find((r) => r.kind === "meter");
  if (rows.length === 1) {
    if (!meter)
      return { lead: pointText(first, today), chip: false, lines: [] };
    const f = meter.forecast;
    return {
      lead: pointText(meter, today),
      chip: false,
      lines: [
        f.kind === "date"
          ? session.t("session.pm-meter.register.about", {
              date: pmDayText(f.on, today),
            })
          : f.kind === "zero_use"
            ? session.t("session.pm-meter.preview.noForecastDate")
            : compactText(f.reason),
      ],
    };
  }
  const other = rows[1] as Exclude<PmDueRow, { kind: "meter_later" }>;
  const reading = meter ? pointText(meter, today) : "";
  const outlook = view.outlook;
  if (outlook?.kind === "zero_use")
    return {
      lead: pointText(first, today),
      chip: false,
      lines: [session.t("session.pm-meter.register.zeroUse", { reading })],
    };
  if (outlook?.kind === "same_day")
    return {
      lead: pointText(first, today),
      chip: false,
      lines: [session.t("session.pm-meter.register.sameDay", { reading })],
    };
  const or = session.t("session.pm-meter.register.or", {
    point: pointText(other, today),
  });
  const f = meter?.forecast;
  const date = f?.kind === "date" ? pmDayText(f.on, today) : null;
  const row = { lead: pointText(first, today), chip: first.likely_first };
  if (date !== null)
    return first.kind === "meter"
      ? {
          ...row,
          about: session.t("session.pm-meter.register.about", { date }),
          lines: [or],
        }
      : {
          ...row,
          lines: [
            session.t("session.pm-meter.register.orAbout", { reading, date }),
          ],
        };
  return {
    ...row,
    lines: f?.kind === "no_forecast" ? [or, compactText(f.reason)] : [or],
  };
}

/** The register's interval cell: `90 days or 500 hr`. */
export function pmIntervalText(pm: PmRow) {
  const unit = pm.meter?.unit;
  const reading =
    pm.meter_interval != null && unit
      ? readingText(pm.meter_interval, unit)
      : null;
  if (pm.interval_days === null) return reading ?? "";
  return reading
    ? t("web.pm-meter.intervalBoth", {
        days: daysText(pm.interval_days),
        reading,
      })
    : intervalText(pm.interval_days);
}

/**
 * The settings rows a meter or combined PM shows in place of #518's
 * trigger, interval, start and lead rows; null on a time-only PM.
 */
export function meterSettingRows(
  pm: PmRow,
  today: string,
): [string, string, boolean][] | null {
  if (!pm.meter_id || pm.meter_interval == null) return null;
  const unit = pm.meter?.unit ?? "";
  const facts = pm.triggers?.meter ?? null;
  const percent = pm.meter_lead_percent ?? 10;
  const meterLead = facts
    ? t("web.pm-meter.leadShare", {
        percent,
        reading: readingText(tidy(facts.due - facts.lead), unit),
      })
    : t("web.pm-meter.leadPercent", { percent });
  const start = facts?.start ?? pm.start_reading ?? null;
  const time = pm.interval_days !== null && pm.start_on !== null;
  const rows: [string, string, boolean][] = [
    [
      t("web.pms.trigger"),
      // i18n-ignore: trigger codes
      triggerTitle(time ? "both" : "meter"),
      false,
    ],
  ];
  if (time && pm.interval_days !== null && pm.start_on !== null)
    rows.push(
      [t("web.pms.interval"), daysText(pm.interval_days), true],
      [t("web.pms.startDate"), pmDayText(pm.start_on, today, true), true],
    );
  rows.push([
    session.t("session.pm-meter.meter"),
    t("web.pm-meter.meterEvery", {
      meter: pm.meter?.name ?? "",
      reading: readingText(pm.meter_interval, unit),
    }),
    false,
  ]);
  if (start !== null)
    rows.push([
      session.t("session.pm-meter.start"),
      facts
        ? t("web.pm-meter.startThisCycle", {
            reading: readingText(start, unit),
          })
        : readingText(start, unit),
      true,
    ]);
  rows.push([
    t("web.pm-meter.lead"),
    time && pm.lead_days !== null
      ? t("web.pm-meter.leadBoth", {
          days: daysText(pm.lead_days),
          meter: meterLead,
        })
      : meterLead,
    true,
  ]);
  return rows;
}

/** The PM page's note for the latest meter change; null for none. */
export function meterNoteText(
  note: PmMeterNote | null,
  at: { pm: string; meter: string; unit: string; timeZone: string },
): { title: string; body: string } | null {
  if (!note) return null;
  const reading = (n: number) => readingText(tidy(n), at.unit);
  switch (note.kind) {
    case "meter_reset":
      return {
        title: session.t(
          note.reset === "replacement"
            ? "session.pm-meter.note.meter_reset.replacement.title"
            : "session.pm-meter.note.meter_reset.rollover.title",
          { date: meterDate(note.on, at.timeZone, false) },
        ),
        body: session.t("session.pm-meter.note.meter_reset.body", {
          meter: at.meter,
          pm: at.pm,
          reading: reading(note.due_reading),
          left: reading(note.use_left),
        }),
      };
    case "due_point_updated":
      return {
        title: session.t("session.pm-meter.note.due_point_updated.title"),
        body: session.t("session.pm-meter.note.due_point_updated.body", {
          order: note.work_order.code,
          from: reading(note.from),
          to: reading(note.to),
        }),
      };
    case "start_corrected":
      return {
        title: session.t("session.pm-meter.note.start_corrected.title"),
        body: note.work_order
          ? session.t("session.pm-meter.note.start_corrected.body", {
              order: note.work_order.code,
              reading: reading(note.reading),
              date: meterDate(note.confirmed_at, at.timeZone, false),
              outcome: outcomeText(note.work_order.outcome as PmCycleOutcome),
            })
          : session.t("session.pm-meter.note.start_corrected.bodyNoOrder", {
              reading: reading(note.reading),
              date: meterDate(note.confirmed_at, at.timeZone, false),
            }),
      };
  }
}

/** A cycle's points in web words, for the session cycle helpers; with no unit a reading is the bare number. */
export function pointFormat(today: string, unit: string) {
  return {
    day: (iso: string) => pmDayText(iso, today),
    days: daysText,
    reading: (value: number) =>
      unit ? readingText(tidy(value), unit) : numberText(tidy(value)),
    dayRange: (from: string, through: string) => pmRangeText(from, through),
    readingRange: (from: number, through: number) =>
      readingRangeText(from, through, unit),
  };
}

/** What a switch off or on did, with the due points it goes on from. */
export function switchedText(
  move: PmSwitchMove,
  detail: PmAnswer,
  today: string,
) {
  const { pm } = detail;
  return pmSwitchedText(move, {
    pausedBy: pmAnswerView(detail).pausedBy,
    next: pmPointsText(
      { due_on: pm.next_due_on, due_reading: pm.next_due_reading },
      pointFormat(today, pm.meter?.unit ?? ""),
    ),
  });
}

/** A cycle history row's `Happened`: `Completed 3 Feb at 14,990 hr · WO-1240` when the cycle ended at a reading. */
export function cycleHappenedText(
  outcome: PmOutcome,
  today: string,
  unit: string,
) {
  const happened = pmHappened(outcome);
  if (happened.kind !== "completed" || outcome.ended_reading == null)
    return happenedText(happened, today);
  return withOrder(
    t("web.pms.happenedCompleted", {
      date: pmEndedText(outcome, pointFormat(today, unit)),
    }),
    happened.order,
  );
}

/**
 * A saved version's trigger rows, as stored: its own start reading, never this
 * cycle's. With no meter name or unit to go by, the numbers stand alone.
 */
export function snapshotMeterRows(
  snapshot: PmTriggerSettings,
  meter: { name: string; unit: string } | null,
): [string, string, boolean][] | null {
  if (!snapshot.meter_id || snapshot.meter_interval === null) return null;
  const reading = (value: number) =>
    meter ? readingText(tidy(value), meter.unit) : numberText(tidy(value));
  const every = reading(snapshot.meter_interval);
  const percent = t("web.pm-meter.leadPercent", {
    percent: snapshot.meter_lead_percent ?? 10,
  });
  const time =
    snapshot.interval_days !== null && snapshot.start_on !== null
      ? { days: snapshot.interval_days, start: snapshot.start_on }
      : null;
  const rows: [string, string, boolean][] = [
    // i18n-ignore: trigger codes
    [t("web.pms.trigger"), triggerTitle(time ? "both" : "meter"), false],
  ];
  if (time)
    rows.push(
      [t("web.pms.interval"), daysText(time.days), true],
      [t("web.pms.startDate"), pmDayText(time.start, undefined, true), true],
    );
  rows.push([
    session.t("session.pm-meter.meter"),
    meter
      ? t("web.pm-meter.meterEvery", { meter: meter.name, reading: every })
      : t("web.pm-meter.every", { reading: every }),
    false,
  ]);
  if (snapshot.start_reading !== null)
    rows.push([
      session.t("session.pm-meter.start"),
      reading(snapshot.start_reading),
      true,
    ]);
  rows.push([
    t("web.pm-meter.lead"),
    time && snapshot.lead_days !== null
      ? t("web.pm-meter.leadBoth", {
          days: daysText(snapshot.lead_days),
          meter: percent,
        })
      : percent,
    true,
  ]);
  return rows;
}

/** A generated order's recorded due point or points and on-time window, with the year. */
export function provenancePoints({ order, unit }: PmOrderSource) {
  const day = (iso: string) => pmDayText(iso, undefined, true);
  const dayRange = (from: string, through: string) =>
    pmRangeText(from, through, true);
  const text = pmOpenOrderText(order, {
    ...pointFormat("", unit ?? ""),
    day,
    dayRange,
  });
  return {
    due: text?.due ?? (order.due_on ? day(order.due_on) : null),
    window: text
      ? text.window
      : order.on_time_from && order.on_time_through
        ? dayRange(order.on_time_from, order.on_time_through)
        : null,
  };
}
