import { t } from "@hum/i18n/session";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import { formatLocale } from "./pm-interval-proposal.ts";
import type { ReportResult } from "./report-builder.ts";
import {
  type MaintenanceCost,
  maintenanceCostPostingId,
  withoutMissingRates,
} from "./report-cost.ts";
import {
  exactly,
  listOf,
  oneOf,
  ReportProblem,
  revisionOf,
  unique,
  uuidOf,
} from "./report-parse.ts";
import { siteToday } from "./schedule.ts";
import { siteInstantFrom } from "./sites.ts";

export const MAX_REPORT_RECIPIENTS = 50;

/** Monday is 1, Sunday 7. */
const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;

export type ReportCadence =
  | { kind: "daily" }
  | { kind: "weekly"; weekday: (typeof weekdays)[number] }
  /** A month too short for `day` runs on its last day. */
  | { kind: "monthly"; day: number };

export interface ReportScheduleSettings {
  cadence: ReportCadence;
  /** `HH:MM` on the site's clock. */
  time: string;
  recipient_ids: string[];
  ai_summary: boolean;
}

export interface SaveReportSchedule extends ReportScheduleSettings {
  revision: number;
}

const pauses = ["person", "report_deleted", "owner_lost"] as const;
export type ReportSchedulePause = (typeof pauses)[number];

export interface ReportSchedule extends SaveReportSchedule {
  id: string;
  report_id: string;
  time_zone: string;
  /** Null exactly while paused; only the report's owner can resume it. */
  next_run_at: string | null;
  paused: ReportSchedulePause | null;
}

const recipientStates = ["ready", "no_access", "no_email"] as const;
export interface ReportRecipientPreview {
  person_id: string;
  /** Null without access: the sender learns nothing about that person. */
  name: string | null;
  state: (typeof recipientStates)[number];
  /** From what the sender and this person both see; null when left out. */
  summary: string | null;
}

export interface ReportSchedulePreview {
  next_run_at: string;
  time_zone: string;
  mail_ready: boolean;
  recipients: ReportRecipientPreview[];
}

const skips = ["no_access", "no_email", "no_mail"] as const;
export type ReportDeliverySkip = (typeof skips)[number];

export interface ReportDelivery {
  id: string;
  person_id: string;
  name: string;
  run_at: string;
  last_attempt_at: string | null;
  /** Why the run left this person out; null when it was stopped later. */
  skipped: ReportDeliverySkip | null;
  retryable: boolean;
}

export const reportDeliveryStates = [
  "delivered",
  "failed",
  "waiting",
  "skipped",
] as const;
export type ReportDeliveryState = (typeof reportDeliveryStates)[number];
export type ReportDeliveries = Record<ReportDeliveryState, ReportDelivery[]>;

const DAY_MS = 86_400_000;

function runsOn(cadence: ReportCadence, day: Date): boolean {
  switch (cadence.kind) {
    case "daily":
      return true;
    case "weekly":
      return (day.getUTCDay() || 7) === cadence.weekday;
    case "monthly": {
      const last = new Date(
        Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0),
      ).getUTCDate();
      return day.getUTCDate() === Math.min(cadence.day, last);
    }
  }
}

/** The first run strictly after `after`, on the site's calendar and clock. */
export function nextReportRun(
  { cadence, time }: Pick<ReportScheduleSettings, "cadence" | "time">,
  timeZone: string,
  after: Date,
): Date {
  const today = Date.parse(`${siteToday(after, timeZone)}T00:00:00Z`);
  for (let ahead = 0; ahead <= 62; ahead += 1) {
    const day = new Date(today + ahead * DAY_MS);
    if (!runsOn(cadence, day)) continue;
    const at = new Date(
      siteInstantFrom(day.toISOString().slice(0, 10), time, timeZone),
    );
    if (at > after) return at;
  }
  throw new Error("Every cadence runs within two months.");
}

/** The report's live page. Opening it checks the reader's rights again. */
export const reportLink = (server: string, site: string, report: string) =>
  `${server.replace(/\/+$/, "")}/?report=${report}&site=${site}`;

const weekdayText = (weekday: number) =>
  new Intl.DateTimeFormat(formatLocale(), {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`2024-01-0${weekday}T12:00:00Z`));

/** When a schedule runs, in the reader's language. */
export function reportScheduleText({
  cadence,
  time,
}: Pick<ReportScheduleSettings, "cadence" | "time">): string {
  switch (cadence.kind) {
    case "daily":
      return t("session.report-schedule.daily", { time });
    case "weekly":
      return t("session.report-schedule.weekly", {
        weekday: weekdayText(cadence.weekday),
        time,
      });
    case "monthly":
      return t("session.report-schedule.monthly", { day: cadence.day, time });
  }
}

const withoutEnd = (period: unknown) =>
  isObject(period) ? { ...period, end: null } : period;

/**
 * What a result says, as text to compare. Two reads of the same records differ
 * only in when they were read, which also ends a stop still going on, and a
 * period that isn't over with the one it is matched to.
 */
export const reportEvidenceText = (evidence: unknown): string =>
  JSON.stringify(evidence, (key, value) => {
    if (key === "as_of" || key === "ends_at") return null;
    if (!isObject(value)) return value;
    if (value.ongoing === true) return { ...value, to: null };
    return value.state === "dated" &&
      isObject(value.current) &&
      value.current.ended === false
      ? {
          ...value,
          current: withoutEnd(value.current),
          previous: withoutEnd(value.previous),
        }
      : value;
  });

function inBoth<T>(mine: readonly T[], theirs: readonly T[]): T[] {
  const seen = new Set(mine.map(reportEvidenceText));
  return theirs.filter((each) => seen.has(reportEvidenceText(each)));
}

function costInBoth(
  mine: MaintenanceCost,
  theirs: MaintenanceCost,
): MaintenanceCost {
  const own = new Map(
    mine.postings.map((each) => [maintenanceCostPostingId(each), each]),
  );
  const postings = theirs.postings.flatMap((posting) => {
    const seen = own.get(maintenanceCostPostingId(posting));
    if (!seen) return [];
    const no_cost = seen.no_cost && posting.no_cost;
    const shared = { ...posting, no_cost };
    return inBoth([{ ...seen, no_cost }], [shared]);
  });
  const { monthly_target: _, ...cost } = mine.excludes_labour
    ? mine
    : mine.states_missing_rates
      ? theirs
      : withoutMissingRates(theirs);
  return { ...cost, postings };
}

/**
 * Two people's results for one report cut to the records that read the same
 * for both, so neither learns what only the other may see. No chart keeps the
 * earlier period it compares with; a Backlog chart keeps its dates.
 */
export function sharedReportResults(
  mine: readonly ReportResult[],
  theirs: readonly ReportResult[],
): ReportResult[] {
  return theirs.flatMap((result): ReportResult[] => {
    const own = mine.find((each) => each.chart.id === result.chart.id);
    if (result.source === "backlog" && own?.source === "backlog") {
      const { chart, backlog, period } = result;
      const orders = inBoth(own.backlog.orders, backlog.orders);
      return [
        {
          source: "backlog",
          chart,
          backlog: { ...backlog, orders },
          ...(period && { period: { dates: period.dates, previous: null } }),
        },
      ];
    }
    if (result.source === "pm_compliance" && own?.source === "pm_compliance") {
      const { chart, as_of, compliance } = result;
      const cycles = inBoth(own.compliance.cycles, compliance.cycles);
      return [
        {
          source: "pm_compliance",
          chart,
          as_of,
          compliance: { ...compliance, cycles },
        },
      ];
    }
    if (result.source === "asset_stops" && own?.source === "asset_stops") {
      const { chart, reliability } = result;
      const events = inBoth(own.reliability.events, reliability.events);
      return [
        {
          source: "asset_stops",
          chart,
          reliability: { ...reliability, events },
        },
      ];
    }
    if (
      result.source === "maintenance_cost" &&
      own?.source === "maintenance_cost"
    ) {
      const { chart, cost } = result;
      return [
        { source: "maintenance_cost", chart, cost: costInBoth(own.cost, cost) },
      ];
    }
    if (result.source === "part_usage" && own?.source === "part_usage") {
      const { chart, usage } = result;
      const movements = inBoth(own.usage.movements, usage.movements);
      return [{ source: "part_usage", chart, usage: { ...usage, movements } }];
    }
    return [];
  });
}

export function parseReportCadence(value: unknown): ReportCadence {
  const kind = oneOf(
    isObject(value) ? value.kind : null,
    ["daily", "weekly", "monthly"],
    "cadence",
  );
  switch (kind) {
    case "daily":
      exactly(value, ["kind"], "cadence");
      return { kind };
    case "weekly": {
      const { weekday } = exactly(value, ["kind", "weekday"], "cadence");
      return { kind, weekday: oneOf(weekday, weekdays, "cadence") };
    }
    case "monthly": {
      const { day } = exactly(value, ["kind", "day"], "cadence");
      if (
        typeof day !== "number" ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > 31
      )
        throw new ReportProblem("cadence");
      return { kind, day };
    }
  }
}

const SETTINGS = ["cadence", "time", "recipient_ids", "ai_summary"] as const;

function settingsOf(
  given: Record<(typeof SETTINGS)[number], unknown>,
): ReportScheduleSettings {
  const { time, ai_summary } = given;
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new ReportProblem("time");
  const recipient_ids = unique(
    listOf(
      given.recipient_ids,
      (each) => uuidOf(each, "recipients"),
      "recipients",
    ),
    (each) => each,
    "recipients",
  );
  if (
    recipient_ids.length === 0 ||
    recipient_ids.length > MAX_REPORT_RECIPIENTS
  )
    throw new ReportProblem("recipients");
  if (typeof ai_summary !== "boolean") throw new ReportProblem("summary");
  return {
    cadence: parseReportCadence(given.cadence),
    time,
    recipient_ids,
    ai_summary,
  };
}

export const parseReportScheduleSettings = (
  body: unknown,
): ReportScheduleSettings => settingsOf(exactly(body, SETTINGS, "source"));

export function parseSaveReportSchedule(body: unknown): SaveReportSchedule {
  const given = exactly(body, [...SETTINGS, "revision"], "source");
  return { ...settingsOf(given), revision: revisionOf(given.revision) };
}

function timeOf(value: unknown): string {
  const at = str(value, "time");
  if (Number.isNaN(Date.parse(at))) throw new ReportProblem("time");
  return at;
}
const timeOrNull = (value: unknown) => (value === null ? null : timeOf(value));

export function parseReportSchedule(value: unknown): ReportSchedule {
  const given = exactly(
    value,
    [
      ...SETTINGS,
      "id",
      "report_id",
      "revision",
      "time_zone",
      "next_run_at",
      "paused",
    ],
    "source",
  );
  const next_run_at = timeOrNull(given.next_run_at);
  const paused =
    given.paused === null ? null : oneOf(given.paused, pauses, "source");
  if ((next_run_at === null) !== (paused !== null))
    throw new SessionViewError("schedule does not match its state");
  return {
    ...settingsOf(given),
    id: uuidOf(given.id, "id"),
    report_id: uuidOf(given.report_id, "id"),
    revision: revisionOf(given.revision),
    time_zone: str(given.time_zone, "schedule.time_zone"),
    next_run_at,
    paused,
  };
}

export const parseReportSchedules = (body: unknown): ReportSchedule[] =>
  listOf(
    exactly(body, ["schedules"], "source").schedules,
    parseReportSchedule,
    "source",
  );

export function parseReportSchedulePreview(
  body: unknown,
): ReportSchedulePreview {
  const given = exactly(
    body,
    ["next_run_at", "time_zone", "mail_ready", "recipients"],
    "source",
  );
  return {
    next_run_at: timeOf(given.next_run_at),
    time_zone: str(given.time_zone, "preview.time_zone"),
    mail_ready: bool(given.mail_ready, "preview.mail_ready"),
    recipients: listOf(
      given.recipients,
      (each): ReportRecipientPreview => {
        const { person_id, name, state, summary } = exactly(
          each,
          ["person_id", "name", "state", "summary"],
          "recipients",
        );
        return {
          person_id: uuidOf(person_id, "id"),
          name: name === null ? null : str(name, "recipient.name"),
          state: oneOf(state, recipientStates, "recipients"),
          summary: summary === null ? null : str(summary, "recipient.summary"),
        };
      },
      "recipients",
    ),
  };
}

function deliveryOf(value: unknown): ReportDelivery {
  const given = exactly(
    value,
    [
      "id",
      "person_id",
      "name",
      "run_at",
      "last_attempt_at",
      "skipped",
      "retryable",
    ],
    "source",
  );
  return {
    id: uuidOf(given.id, "id"),
    person_id: uuidOf(given.person_id, "id"),
    name: str(given.name, "delivery.name"),
    run_at: timeOf(given.run_at),
    last_attempt_at: timeOrNull(given.last_attempt_at),
    skipped:
      given.skipped === null ? null : oneOf(given.skipped, skips, "source"),
    retryable: bool(given.retryable, "delivery.retryable"),
  };
}

export function parseReportDeliveries(body: unknown): ReportDeliveries {
  const given = exactly(body, reportDeliveryStates, "source");
  const read = (state: ReportDeliveryState) =>
    listOf(given[state], deliveryOf, "source");
  return {
    delivered: read("delivered"),
    failed: read("failed"),
    waiting: read("waiting"),
    skipped: read("skipped"),
  };
}
