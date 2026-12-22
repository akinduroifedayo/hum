import { bool, isObject, SessionViewError, str } from "./parse.ts";
import type { ReportResult } from "./report-builder.ts";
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

function inBoth<T>(mine: readonly T[], theirs: readonly T[]): T[] {
  const seen = new Set(mine.map((each) => JSON.stringify(each)));
  return theirs.filter((each) => seen.has(JSON.stringify(each)));
}

/**
 * Two people's results for one report cut to the records that read the same
 * for both, so neither learns what only the other may see.
 */
export function sharedReportResults(
  mine: readonly ReportResult[],
  theirs: readonly ReportResult[],
): ReportResult[] {
  return theirs.flatMap((result): ReportResult[] => {
    const own = mine.find((each) => each.chart.id === result.chart.id);
    if (result.source === "backlog" && own?.source === "backlog") {
      const { chart, backlog } = result;
      const orders = inBoth(own.backlog.orders, backlog.orders);
      return [{ source: "backlog", chart, backlog: { ...backlog, orders } }];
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
