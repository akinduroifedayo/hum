import { MIGRATIONS_TABLE } from "@hum/db";
import {
  addDays,
  criticalityLevel,
  criticalityOf,
  daysBetween,
  type ReadingTest,
  type Role,
  type RuleCondition,
  type RuleEventKind,
  type RuleMatch,
  type RulePreview,
  roles,
  ruleBuilderRoles,
  siteToday,
  wallInstant,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, mayDo, rolesAt, siteVisibleTo } from "./access.ts";

/**
 * What starts an automation rule, and how often it would have matched
 * (#1494, Automation rules 2, 6 and 8). It reads only: `automation-rules.ts`
 * keeps the rules and `automation-engine.ts` runs them.
 */

/** The events whose facts Hum kept from the start of automation rules. */
const FIRST_EVENTS: ReadonlySet<RuleEventKind> = new Set<RuleEventKind>([
  "work_order_created",
  "work_order_status_moved",
  "asset_created",
  "asset_changed",
  "location_created",
  "location_changed",
  "pm_created",
  "pm_changed",
]);

/**
 * The migration that began to keep all of an event's facts, so its preview
 * reaches no further back. Without its number, which can change before it
 * lands.
 */
export const factsSince = (event: RuleEventKind) =>
  FIRST_EVENTS.has(event)
    ? "automation_rules.sql"
    : "automation_rule_events.sql";

type Values = Record<string, unknown>;

/**
 * What an event's record was when it happened, as the database's
 * `hum_event_seen` and, for a reading's own values, `hum_reading_confirmed`
 * keep it in `hum_event.facts`. A column missing from
 * `Values` is unknown; null is none.
 */
export interface RuleFacts {
  /** A reading's holds its value, with its meter's id, kind, name and unit. */
  record: Values;
  /** The record's asset, or the record itself when it is one. */
  asset: Values | null;
  /** Where its asset was, or the record itself without one, and every location above. */
  places: readonly string[];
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

const wordsOf = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

function matchesReading(test: ReadingTest, read: Values): boolean | null {
  const one = "meter_id" in test;
  const [held, wanted] = one
    ? [read.meter_id, test.meter_id]
    : [read.meter_kind, test.meter_kind];
  if (typeof held !== "string") return null;
  if (held !== wanted) return false;
  // A meter of the kind in another unit isn't covered. The one meter named is,
  // but its limit can't be read in the unit it has now.
  if (read.unit !== test.unit) return one ? null : false;
  if (typeof read.value !== "number") return null;
  return test.is === "over" ? read.value > test.limit : read.value < test.limit;
}

function matchesOne(
  condition: RuleCondition,
  { record, asset, places }: RuleFacts,
): boolean | null {
  if (condition.kind === "reading")
    return matchesReading(condition.value, record);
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
      return places.includes(value);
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

/** The record a rule acts on and its run is listed with: a reading's is its asset. */
export function ruleSubject(event: {
  record_table: string;
  record_id: string;
  facts: RuleFacts | null;
}): { record_table: string; record_id: string } | null {
  const { record_table, record_id, facts } = event;
  if (record_table !== "meter_reading") return { record_table, record_id };
  const asset = facts?.asset?.id;
  return typeof asset === "string"
    ? { record_table: "asset", record_id: asset }
    : null;
}

/** Whether every condition matches; null when what the event kept can't settle it, which is never a match. */
export function matchesRule(
  conditions: readonly RuleCondition[],
  facts: RuleFacts | null,
): boolean | null {
  if (!facts) return null;
  const answers = conditions.map((condition) => matchesOne(condition, facts));
  if (answers.includes(false)) return false;
  return answers.includes(null) ? null : true;
}

interface StartingEvent {
  event_id: string;
  record_table: string;
  record_id: string;
  created_at: Date;
  facts: RuleFacts | null;
}

/**
 * The site's events of one kind that may start a rule, newest first. Imports
 * and other quiet changes raise no event, and one an automation rule caused
 * starts none (rule 6). Nor does one about an asset, a location, a work order
 * or a PM, or a reading of an asset, that an import's undo removed, or keeps
 * hidden. A PM is only ever removed.
 */
async function startingEvents(
  db: Pool | PoolClient,
  siteId: string,
  kind: RuleEventKind,
  from: Date,
  to: Date,
): Promise<StartingEvent[]> {
  const { rows } = await db.query<StartingEvent>(
    `SELECT id AS event_id, record_table, record_id, created_at, facts
     FROM hum_event
     WHERE site_id = $1 AND kind = $2 AND created_at >= $3 AND created_at <= $4
       AND caused_by_rule IS NULL
       AND NOT (record_table IN ('asset', 'meter_reading') AND EXISTS (
         SELECT 1 FROM asset a WHERE a.id = CASE record_table
             WHEN 'asset' THEN record_id ELSE (facts -> 'asset' ->> 'id')::uuid END
           AND (a.deleted_at IS NOT NULL OR a.undone_at IS NOT NULL)))
       AND NOT (record_table = 'location' AND EXISTS (
         SELECT 1 FROM location l WHERE l.id = record_id
           AND (l.deleted_at IS NOT NULL OR l.undone_at IS NOT NULL)))
       AND NOT (record_table = 'work_order' AND EXISTS (
         SELECT 1 FROM work_order w WHERE w.id = record_id
           AND (w.deleted_at IS NOT NULL OR w.undone_at IS NOT NULL)))
       AND NOT (record_table = 'pm' AND EXISTS (
         SELECT 1 FROM pm p WHERE p.id = record_id AND p.deleted_at IS NOT NULL))
     ORDER BY created_at DESC, id`,
    [siteId, kind, from, to],
  );
  return rows;
}

const PREVIEW_DAYS = 30;

/** The most senior of `allowed` held at the site, else the company role when it is one. */
export function actingAs(
  held: HeldRoles,
  allowed: readonly Role[],
): { role: Role; company: boolean } | null {
  const site = roles.findLast(
    (r) => held.site.includes(r) && allowed.includes(r),
  );
  if (site) return { role: site, company: false };
  return held.company && allowed.includes(held.company)
    ? { role: held.company, company: true }
    : null;
}

/** Someone who may look at a site's rules now, and whether they may build them (rule 1): an outside program may not. */
export async function ruleAccess(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<
  { held: HeldRoles; builds: boolean } | { error: "not_found" | "role_refused" }
> {
  const { rows } = await db.query<{ program: boolean }>(
    `SELECT hum_is_agent($1) AS program FROM site s
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  const held = await rolesAt(db, personId, siteId);
  if (!rows[0] || !mayDo(held, "readSiteRecords"))
    return { error: "not_found" };
  if (!actingAs(held, ruleBuilderRoles)) return { error: "role_refused" };
  return { held, builds: !rows[0].program };
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

const readingOf = ({ record }: RuleFacts): Pick<RuleMatch, "reading"> =>
  typeof record.value === "number" && typeof record.unit === "string"
    ? { reading: { value: record.value, unit: record.unit } }
    : {};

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
  const access = await ruleAccess(db, personId, siteId);
  if ("error" in access) return access;
  if (!access.builds) return { error: "role_refused" };
  const found = await db.query<{
    time_zone: string;
    created_at: Date;
    facts_since: Date | null;
  }>(
    `SELECT s.time_zone, s.created_at,
            (SELECT min(applied_at) FROM ${MIGRATIONS_TABLE}
             WHERE substr(name, 6) = $2) AS facts_since
     FROM site s WHERE s.id = $1`,
    [siteId, factsSince(rule.event)],
  );
  const site = found.rows[0];
  if (!site) return { error: "not_found" };
  if (!site.facts_since)
    throw new Error(`${factsSince(rule.event)} is not applied`);

  const today = siteToday(now, site.time_zone);
  const first = addDays(today, 1 - PREVIEW_DAYS);
  const from = new Date(
    Math.max(
      wallInstant(`${first} 00:00`, site.time_zone).getTime(),
      site.created_at.getTime(),
      site.facts_since.getTime(),
    ),
  );
  const preview: RulePreview = {
    from: from.toISOString(),
    days: daysBetween(siteToday(from, site.time_zone), today) + 1,
    matches: [],
    unknown: 0,
  };
  for (const event of await startingEvents(db, siteId, rule.event, from, now)) {
    const { facts } = event;
    const answer = matchesRule(rule.conditions, facts);
    if (answer === null) preview.unknown += 1;
    const subject = ruleSubject(event);
    if (answer && facts && subject)
      preview.matches.push({
        event_id: event.event_id,
        ...subject,
        code: text(facts.record.code),
        title: text(facts.record.title ?? facts.record.name),
        at: event.created_at.toISOString(),
        planning: [],
        ...readingOf(facts),
      });
  }
  return preview;
}
