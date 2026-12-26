import { MIGRATIONS_TABLE } from "@hum/db";
import {
  addDays,
  type CriticalityLevel,
  criticalityLevel,
  criticalityOf,
  daysBetween,
  type Priority,
  type Role,
  siteToday,
  type Urgency,
  type WorkType,
  wallInstant,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldList, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import type { RecordEventKind } from "./events.ts";

/**
 * What starts an automation rule, and how often it would have matched
 * (#1494, Automation rules 2, 6 and 8). It reads only: no rule is stored,
 * run or switched on here.
 */

/** The events a rule can start from so far: the ones migration 0164 raises. */
export type RuleEventKind = RecordEventKind;
const EVENTS_SINCE = "0164_record_events.sql";

/** One condition. Ids are the record's; "or" is a second rule (rule 2). */
export type RuleCondition =
  | { kind: "work_type"; value: WorkType }
  | { kind: "priority"; value: Priority }
  | { kind: "urgency"; value: Urgency }
  | { kind: "criticality"; value: CriticalityLevel }
  | {
      kind:
        | "sub_type"
        | "asset"
        | "asset_type"
        /** The location and anything under it. */
        | "location"
        | "crew"
        /** The shift the work is planned on. */
        | "shift"
        /** Who made the record, as `created_by` has it, not who caused the event. */
        | "raised_by"
        /** Every word, whole, in any order and letter case. */
        | "title_words";
      value: string;
    };

type Values = Record<string, unknown>;

/** What Hum recorded about an event's record when it happened. A column missing from `Values` is unknown; null is none. */
export interface RuleFacts {
  record: Values;
  /** The record's asset, or the record itself when it is one. */
  asset: Values | null;
  /** The record's location and every one above it. */
  places: readonly string[];
  /** Whether `places` goes all the way up. */
  placesKnown: boolean;
}

const RECORD_COLUMN = {
  work_type: "work_type",
  sub_type: "sub_type_id",
  priority: "priority",
  urgency: "urgency",
  crew: "crew_id",
  shift: "scheduled_shift_id",
  raised_by: "created_by",
} as const;

/** The columns of a record and its asset that a condition or an example reads. */
const COLUMNS = [
  ...Object.values(RECORD_COLUMN),
  "id",
  "code",
  "title",
  "name",
  "asset_id",
  "asset_type_id",
  "criticality",
];

const wordsOf = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

function matchesOne(
  condition: RuleCondition,
  { record, asset, places, placesKnown }: RuleFacts,
): boolean | null {
  const { kind, value } = condition;
  const same = (held: unknown) => (held === undefined ? null : held === value);
  const ofAsset = (column: string) =>
    asset ? asset[column] : record.asset_id === null ? null : undefined;
  switch (kind) {
    case "asset":
      return same(ofAsset("id"));
    case "asset_type":
      return same(ofAsset("asset_type_id"));
    case "criticality": {
      const answers = ofAsset("criticality");
      return same(answers && criticalityLevel(criticalityOf(answers)));
    }
    case "location":
      return places.includes(value) || (placesKnown ? false : null);
    case "title_words": {
      if (typeof record.title !== "string") return null;
      const title = new Set(wordsOf(record.title));
      const wanted = wordsOf(value);
      return wanted.length > 0 && wanted.every((word) => title.has(word));
    }
    default:
      return same(record[RECORD_COLUMN[kind]]);
  }
}

/** Whether every condition matches; null when Hum's records can't settle it, which is never a match. */
export function matchesRule(
  conditions: readonly RuleCondition[],
  facts: RuleFacts,
): boolean | null {
  const answers = conditions.map((condition) => matchesOne(condition, facts));
  if (answers.includes(false)) return false;
  return answers.includes(null) ? null : true;
}

interface EventRow extends RuleFacts {
  event_id: string;
  record_table: string;
  record_id: string;
  created_at: Date;
}

/** SQL: record `id` of `table` as its latest audit entry up to the event's own entry has it. */
const asThen = (table: string, id: string) =>
  `(SELECT a.id, a.after_value AS value FROM audit_entry a
    WHERE a.table_name = '${table}' AND a.record_id = ${id} AND a.id <= own.id
    ORDER BY a.id DESC LIMIT 1)`;

/** SQL: only `COLUMNS` of an audited value. */
const trimmed = (value: string) =>
  `(SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(${value}) f
    WHERE f.key = ANY($5::text[]))`;

/**
 * The site's events of one kind that may start a rule, newest first, each
 * with its facts. Imports and other quiet changes raise no event. An event in
 * a transaction an automation rule wrote in was caused by that rule, even
 * where a step Hum took inside it has the source 'hum' (rule 6).
 */
async function startingEvents(
  db: Pool | PoolClient,
  siteId: string,
  kind: RuleEventKind,
  from: Date,
  to: Date,
): Promise<EventRow[]> {
  const { rows } = await db.query<EventRow>(
    `SELECT e.id AS event_id, e.record_table, e.record_id, e.created_at,
            ${trimmed("own.after_value")} AS record,
            ${trimmed("machine.value")} AS asset,
            place.ids AS places, place.known AS "placesKnown"
     FROM hum_event e
     JOIN audit_entry own ON own.id = (e.changes -> 0 ->> 'audit_entry_id')::bigint
     LEFT JOIN LATERAL ${asThen(
       "asset",
       `CASE own.table_name WHEN 'asset' THEN own.record_id
             ELSE (own.after_value ->> 'asset_id')::uuid END`,
     )} machine ON true
     CROSS JOIN LATERAL (
       WITH RECURSIVE up(id, known) AS (
         SELECT start.id, start.id IS NOT NULL
         FROM (SELECT CASE own.table_name WHEN 'location' THEN own.record_id
                 ELSE coalesce(own.after_value ->> 'location_id',
                               machine.value ->> 'location_id')::uuid END AS id) start
         UNION
         SELECT (l.value ->> 'parent_id')::uuid, l.id IS NOT NULL
         FROM up LEFT JOIN LATERAL ${asThen("location", "up.id")} l ON true
         WHERE up.id IS NOT NULL
       )
       SELECT coalesce(array_agg(up.id) FILTER (WHERE up.id IS NOT NULL), '{}') AS ids,
              bool_and(up.known) AS known
       FROM up
     ) place
     WHERE e.site_id = $1 AND e.kind = $2 AND e.created_at >= $3 AND e.created_at <= $4
       AND own.sync_txid NOT IN (SELECT r.sync_txid FROM audit_entry r
                                 WHERE r.site_id = $1 AND r.source = 'automation_rule')
     ORDER BY e.created_at DESC, e.id`,
    [siteId, kind, from, to, COLUMNS],
  );
  return rows;
}

const PREVIEW_DAYS = 30;
/** Automation rule 1. The role table's row comes with the code that saves a rule. */
// i18n-ignore: role codes
const RULE_BUILDERS: readonly Role[] = ["Planner", "Manager", "Admin"];

/** An event the rule would have matched, with its record as it was then. */
export interface RuleMatch {
  event_id: string;
  record_table: string;
  record_id: string;
  code: string | null;
  title: string | null;
  /** When the event reached Hum, which is when the rule would have run. */
  at: string;
}

export interface RulePreview {
  /** The moment the preview starts from. */
  from: string;
  /** The site days it covers, today included: 30, or fewer while Hum has less history. */
  days: number;
  /** Newest first. */
  matches: RuleMatch[];
  /** Events whose recorded details can't settle a condition. They aren't matches. */
  unknown: number;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

/**
 * How often a rule would have matched in the last 30 days on the site's
 * calendar (Automation rule 8), for someone who may build the site's rules.
 */
export async function previewRule(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
  rule: { event: RuleEventKind; conditions: readonly RuleCondition[] },
  now: Date,
): Promise<RulePreview | { error: "not_found" | "role_refused" }> {
  const found = await db.query<{
    time_zone: string;
    created_at: Date;
    events_since: Date | null;
  }>(
    `SELECT s.time_zone, s.created_at,
            (SELECT applied_at FROM ${MIGRATIONS_TABLE} WHERE name = $3) AS events_since
     FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId, EVENTS_SINCE],
  );
  const site = found.rows[0];
  const held = await rolesAt(db, personId, siteId);
  if (!site || !mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!heldList(held).some((role) => RULE_BUILDERS.includes(role)))
    return { error: "role_refused" };
  if (!site.events_since) throw new Error(`${EVENTS_SINCE} is not applied`);

  const today = siteToday(now, site.time_zone);
  const first = addDays(today, 1 - PREVIEW_DAYS);
  const from = new Date(
    Math.max(
      wallInstant(`${first} 00:00`, site.time_zone).getTime(),
      site.created_at.getTime(),
      site.events_since.getTime(),
    ),
  );
  const preview: RulePreview = {
    from: from.toISOString(),
    days: daysBetween(siteToday(from, site.time_zone), today) + 1,
    matches: [],
    unknown: 0,
  };
  for (const event of await startingEvents(db, siteId, rule.event, from, now)) {
    const answer = matchesRule(rule.conditions, event);
    if (answer === null) preview.unknown += 1;
    if (answer)
      preview.matches.push({
        event_id: event.event_id,
        record_table: event.record_table,
        record_id: event.record_id,
        code: text(event.record.code),
        title: text(event.record.title ?? event.record.name),
        at: event.created_at.toISOString(),
      });
  }
  return preview;
}
