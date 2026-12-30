import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRuleField,
  type AutomationRuleInput,
  type AutomationRuleRun,
  type AutomationRuleRuns,
  type AutomationRuleState,
  type AutomationRulesError,
  type AutomationRulesView,
  isPlanningAction,
  type RuleChoice,
  type RuleCondition,
  type RulePreviewCall,
  type RulePreviewView,
  type RuleRef,
  type RuleWebhookState,
  readAutomationRuleInput,
  readNewAutomationRule,
  readRulePreview,
  ruleBuilderRoles,
  ruleRecipientRoles,
  ruleRefKinds,
  ruleRefs,
  siteToday,
  siteWeekBounds,
  type UnavailableRule,
  type WorkType,
  webhooksCalled,
  weekStartOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  type HeldRoles,
  heldList,
  rolesAt,
  workOrderVisibleTo,
} from "./access.ts";
import { isApprovalKind, KEY_RULE_EVENTS } from "./approval-notices.ts";
import { didText } from "./automation-did.ts";
import { actingAs, previewRule, ruleAccess } from "./automation-match.ts";
import { previewFilled } from "./automation-planning-take.ts";
import { withRaises } from "./automation-raise.ts";
import { lockRuleAuthors } from "./automation-safety.ts";

type Db = Pool | PoolClient;
type Answer = AutomationRulesView | AutomationRulesError;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND = { error: "not_found" } as const;
const ROLE_REFUSED = { error: "role_refused" } as const;
const BAD_REQUEST = { error: "bad_request" } as const;
const ID_REFUSED = { error: "invalid", field: "id" } as const;

const FIELDS = [
  "name",
  "event",
  "conditions",
  "actions",
] as const satisfies readonly (keyof AutomationRuleInput)[];
/** What a switch-on, a resume or a pause changes, and an edit doesn't. */
const STATE_FIELDS = ["state", "state_seq"] as const;

interface Stored {
  id: string;
  name: string;
  /** As stored: maybe one this Hum doesn't know. */
  event: string;
  site_id: string;
  version: number;
  field_versions: Record<string, number>;
  position: number;
  author_id: string;
  author_name: string;
  /** The author may still build rules at the site. */
  author_builds: boolean;
  state: "new" | "on" | "paused" | "paused_by_hum";
  hum_reason: "too_many_runs" | "author_gone" | null;
  state_at: Date | null;
  state_by_name: string | null;
  switch_id: string | null;
  /** Its state was set on this install, not on the one a restore came from. */
  set_here: boolean;
  previewed: string | null;
}
type Row = Stored & AutomationRuleInput;

/** The site's rules in the order they run, with what each does still unread. */
async function storedOf(db: Db, site: string): Promise<Stored[]> {
  const { rows } = await db.query<Stored>(
    `SELECT r.id, r.site_id, r.version, r.field_versions, r.position, r.name, r.event,
            r.conditions, r.actions, r.author_id, author.name AS author_name,
            author.deleted_at IS NULL AND author.access_ended_at IS NULL
              AND (coalesce(author.company_role = ANY ($2::text[]), false)
                   OR EXISTS (SELECT 1 FROM site_member m
                              WHERE m.site_id = r.site_id AND m.person_id = author.id::text
                                AND m.deleted_at IS NULL AND m.roles && $2::text[])) AS author_builds,
            r.state, r.hum_reason, r.state_at, by.name AS state_by_name, r.switch_id,
            r.state_seq > (SELECT base_seq FROM sync_epoch) AS set_here, r.previewed
     FROM automation_rule r
     JOIN person author ON author.id = r.author_id
     LEFT JOIN person by ON by.id = r.state_by
     WHERE r.site_id = $1 AND r.deleted_at IS NULL
     ORDER BY r.position`,
    [site, ruleBuilderRoles],
  );
  return rows;
}

function stateOf(row: Stored): AutomationRuleState {
  if (!row.set_here) return { kind: "restored", at: null };
  const at = row.state_at?.toISOString() ?? "";
  const by = row.state_by_name ?? "";
  switch (row.state) {
    case "new":
      return { kind: "new" };
    case "paused":
      return { kind: "paused", by, at };
    case "on":
      return row.author_builds
        ? { kind: "on", by, at }
        : { kind: "paused_by_hum", reason: "author_gone", at: null };
    case "paused_by_hum":
      return {
        kind: "paused_by_hum",
        reason: row.hum_reason ?? "too_many_runs",
        at,
      };
  }
}

const digest = (parts: unknown) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/**
 * Stands for a rule as its preview shows it: the site, the event, the
 * conditions in any order, and what its actions do, in their order. The order
 * inside a list says nothing. It leaves the rest of the rules out: a rule
 * moved, or changed above this one, keeps its preview, since the overlap
 * warning says which of the two fills a gap.
 */
function previewKey(
  site: string,
  {
    event,
    conditions,
    actions,
  }: Pick<AutomationRuleInput, "event" | "conditions" | "actions">,
): string {
  const parts = conditions.map((c) => JSON.stringify([c.kind, c.value])).sort();
  return digest([
    digest([site, event, parts]),
    actions.map((action) =>
      Object.entries(action)
        .map(([key, value]) => [
          key,
          Array.isArray(value) ? [...value].sort() : value,
        ])
        .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    ),
  ]);
}

const needsPreview = (row: Row) =>
  stateOf(row).kind !== "paused" ||
  row.previewed !== previewKey(row.site_id, row);

interface Thing extends Omit<RuleRef, "state"> {
  work_type: WorkType | null;
  parent_id: string | null;
  meter: RuleChoice["meter"];
  state: RuleWebhookState | null;
}

/** `state` as the page gets it: on a webhook only. */
const stateIn = ({ state }: Thing) => (state ? { state } : {});

/**
 * What a rule at the site can name, with whether it is gone: all of it, or
 * only `ids`. Someone to tell needs a staff sign-in and a role with an inbox,
 * and a lead is anyone who may lead a work order here. A password only a
 * restore took away (`restore_off`) doesn't make someone to tell gone: they
 * kept their access, and notices reach them.
 */
async function thingsAt(
  db: Db,
  site: string,
  ids: readonly string[] | null,
): Promise<Thing[]> {
  const { rows } = await db.query<Thing>(
    `WITH here AS (SELECT id, organisation_id FROM site WHERE id = $1),
     people AS (
       SELECT p.id, p.name,
              p.deleted_at IS NOT NULL OR p.access_ended_at IS NOT NULL
                OR NOT coalesce(p.company_role = ANY ($3::text[]), false)
                   AND NOT coalesce(m.roles && $3::text[], false) AS gone,
              EXISTS (SELECT 1 FROM login l WHERE l.person_id = p.id AND l.kind = 'staff'
                        AND l.deleted_at IS NULL
                        AND (l.password_hash IS NOT NULL
                             OR EXISTS (SELECT 1 FROM restore_off o
                                        WHERE o.kind = 'password' AND o.record_id = p.id
                                          AND o.settled_at IS NULL))) AS signs_in
       FROM here JOIN person p ON p.organisation_id = here.organisation_id
       LEFT JOIN site_member m
         ON m.site_id = here.id AND m.person_id = p.id::text AND m.deleted_at IS NULL)
     SELECT thing.*, CASE WHEN hook.off_reason IN ('restore', 'failures') THEN 'off'
              WHEN hook.id IS NOT NULL THEN coalesce(hook.off_reason, 'on') END AS state
     FROM (
       SELECT 'person' AS kind, id, NULL AS code, name, gone OR NOT signs_in AS gone,
              NULL AS work_type, NULL::uuid AS parent_id, NULL::jsonb AS meter FROM people
       UNION ALL SELECT 'raised_by', id, NULL, name, gone, NULL, NULL, NULL FROM people
       UNION ALL SELECT 'lead', id, NULL, name, NOT hum_site_worker($1, id::text), NULL, NULL, NULL
         FROM people
       UNION ALL SELECT 'sub_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, t.work_type, NULL, NULL
         FROM work_sub_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, NULL, NULL, NULL
         FROM asset_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset', id, code, name,
              deleted_at IS NOT NULL OR undone_at IS NOT NULL OR state = 'retired', NULL, NULL, NULL
         FROM asset WHERE site_id = $1
       UNION ALL SELECT 'location', l.id, l.code, hum_location_name(l, $4),
              l.deleted_at IS NOT NULL OR l.undone_at IS NOT NULL, NULL, l.parent_id, NULL
         FROM location l WHERE l.site_id = $1
       UNION ALL SELECT 'crew', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL, NULL, NULL
         FROM site_crew WHERE site_id = $1
       UNION ALL SELECT 'shift', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL, NULL, NULL
         FROM site_shift WHERE site_id = $1
       UNION ALL SELECT 'checklist_template', id, NULL, name,
                        deleted_at IS NOT NULL OR retired_at IS NOT NULL, NULL, NULL, NULL
         FROM checklist_template WHERE site_id = $1
       UNION ALL SELECT 'meter', m.id, a.code, m.name,
              m.deleted_at IS NOT NULL OR a.deleted_at IS NOT NULL OR a.undone_at IS NOT NULL
                OR a.state = 'retired', NULL, NULL,
              jsonb_build_object('kind', m.kind, 'unit', m.unit)
         FROM meter m JOIN asset a ON a.id = m.asset_id WHERE m.site_id = $1
       UNION ALL SELECT 'part', p.id, p.code, p.name, p.deleted_at IS NOT NULL, NULL, NULL, NULL
         FROM part p JOIN here ON here.organisation_id = p.organisation_id
          AND (p.site_id IS NULL OR p.site_id = here.id)
       UNION ALL SELECT 'webhook', id, NULL, name, deleted_at IS NOT NULL, NULL, NULL, NULL
         FROM webhook WHERE site_id = $1
     ) thing
     LEFT JOIN webhook hook ON thing.kind = 'webhook' AND hook.id = thing.id
     WHERE $2::uuid[] IS NULL OR thing.id = ANY ($2::uuid[])
     ORDER BY thing.name, thing.code, thing.id`,
    [
      site,
      ids,
      ruleRecipientRoles,
      sessionText("session.records.unplacedAssets"),
    ],
  );
  return rows;
}

/** The events whose runs a reader sees: null, every one, for a person. */
const runEventsFor = (key: boolean) => (key ? KEY_RULE_EVENTS : null);

/** Each rule's runs since the site's week began, and its last one, of those a `key` or a person may read. */
async function runsOf(
  db: Db,
  rules: readonly string[],
  timeZone: string,
  key: boolean,
): Promise<Map<string, AutomationRule["runs"]>> {
  const week = weekStartOf(siteToday(new Date(), timeZone));
  const { rows } = await db.query<{
    id: string;
    week: number;
    last: Date | null;
  }>(
    `SELECT rule.id,
            (SELECT count(*)::int FROM automation_rule_run
             WHERE rule_id = rule.id AND created_at >= $2
               AND ($3::text[] IS NULL OR event = ANY ($3))) AS week,
            (SELECT max(created_at) FROM automation_rule_run
             WHERE rule_id = rule.id
               AND ($3::text[] IS NULL OR event = ANY ($3))) AS last
     FROM unnest($1::uuid[]) AS rule (id)`,
    [rules, siteWeekBounds(week, timeZone).start, runEventsFor(key)],
  );
  return new Map(
    rows.map(({ id, week, last }) => [
      id,
      { week, last: last?.toISOString() ?? null },
    ]),
  );
}

/** The site's day of the restore this install began with, or null when none was recorded. An entry from an earlier restore dates no later one. */
async function restoredOn(db: Db, timeZone: string): Promise<string | null> {
  const { rows } = await db.query<{ at: Date }>(
    `SELECT a.created_at AS at FROM sync_epoch e JOIN audit_entry a
       ON a.table_name = 'restore_completion' AND a.action = 'restore'
      AND a.sync_seq <= e.base_seq
     WHERE NOT EXISTS (SELECT 1 FROM sync_era x
                       WHERE x.last_seq >= a.sync_seq AND x.last_seq < e.base_seq)
     ORDER BY a.id DESC LIMIT 1`,
  );
  return rows[0] ? siteToday(rows[0].at, timeZone) : null;
}

/** The site's rules. No answer to a program's `key` names an approval's event, so it isn't told of a rule on one, read or not, nor of the webhooks a rule calls. */
async function viewOf(
  db: Db,
  site: string,
  { key = false } = {},
): Promise<AutomationRulesView> {
  const rows: Row[] = [];
  const unavailable: UnavailableRule[] = [];
  const storedRows = (await storedOf(db, site)).filter(
    ({ event }) => !key || !isApprovalKind(event),
  );
  const { rows: zones } = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [site],
  );
  const timeZone = zones[0]?.time_zone ?? "UTC";
  const restored = storedRows.some((row) => !row.set_here)
    ? await restoredOn(db, timeZone)
    : null;
  for (const stored of storedRows) {
    const read = readAutomationRuleInput(stored);
    if ("field" in read) {
      const { id, version, name, position } = stored;
      unavailable.push({
        ...(!stored.set_here ? { restored_on: restored } : {}),
        id,
        version,
        position,
        name: shownName(name),
      });
    } else rows.push({ ...stored, ...read.rule });
  }
  const runs = await runsOf(
    db,
    rows.map((row) => row.id),
    timeZone,
    key,
  );
  const things = await thingsAt(
    db,
    site,
    rows.flatMap((row) => ruleRefs(row).map((ref) => ref.id)),
  );
  return {
    ...(unavailable.length ? { unavailable } : {}),
    rules: rows.map((row) => {
      const named = ruleRefs(row);
      const state = stateOf(row);
      return {
        id: row.id,
        version: row.version,
        name: row.name,
        event: row.event,
        conditions: row.conditions,
        actions: row.actions.map((action) =>
          action.kind === "webhook" && key
            ? { ...action, webhook: null }
            : action,
        ),
        author: { id: row.author_id, name: row.author_name },
        state: state.kind === "restored" ? { ...state, at: restored } : state,
        needs_preview: needsPreview(row),
        refs: things
          .filter((x) => !key || x.kind !== "webhook")
          .filter((x) => named.some((n) => n.kind === x.kind && n.id === x.id))
          .map((x) => ({
            kind: x.kind,
            id: x.id,
            code: x.code,
            name: x.name,
            gone: x.gone,
            ...stateIn(x),
          })),
        runs: runs.get(row.id) ?? { week: 0, last: null },
      };
    }),
  };
}

/** A rule's name as a page can show it: one this Hum can't read may hold anything. */
const shownName = (name: string) => name.replace(/[\p{Cc}\p{Cs}]/gu, "�");

/**
 * The site's rules that call each of `webhooks`, by its id, in the order they
 * run: also those that are off, and those this Hum can't read. Only for someone
 * who may build the site's rules, as each Admin may.
 */
export async function rulesCalling(
  db: Db,
  site: string,
  webhooks: readonly string[],
): Promise<Map<string, { id: string; name: string }[]>> {
  const { rows } = await db.query<{
    webhook: string;
    id: string;
    name: string;
  }>(
    `SELECT called.webhook, r.id, r.name
     FROM unnest($2::text[]) AS called (webhook)
     JOIN automation_rule r ON r.site_id = $1 AND r.deleted_at IS NULL
       AND EXISTS (SELECT FROM jsonb_array_elements(r.actions) action
                   WHERE action ->> 'kind' = 'webhook' AND lower(action ->> 'webhook') = called.webhook)
     ORDER BY r.position, r.id`,
    [site, webhooks],
  );
  const rules = new Map<string, { id: string; name: string }[]>();
  for (const { webhook, id, name } of rows)
    rules.set(webhook, [
      ...(rules.get(webhook) ?? []),
      { id, name: shownName(name) },
    ]);
  return rules;
}

const RUNS_PAGE = 50;

/** The names of the site's webhooks, removed ones too, by id. */
async function webhookNames(
  db: Db,
  site: string,
): Promise<Record<string, string>> {
  const { rows } = await db.query<{ id: string; name: string }>(
    "SELECT id, name FROM webhook WHERE site_id = $1",
    [site],
  );
  return Object.fromEntries(rows.map(({ id, name }) => [id, name]));
}

/**
 * A page of the runs of a rule that did something, newest first, after the run
 * `before`: only those on a record `actor` may open now, as `canRead` in
 * `notifications.ts` decides it for someone who builds the site's rules. The
 * record is the work order the run raised or matched again, else the run's own.
 * A `key` gets none that an approval started, whatever the rule starts from
 * now, and can't page from one.
 */
async function runsPage(
  db: Db,
  actor: string,
  { id, site }: { id: string; site: string },
  before: string | null,
  limit: number,
  key: boolean,
): Promise<AutomationRuleRuns> {
  const { rows } = await db.query<
    Omit<AutomationRuleRun, "at" | "did"> & { at: Date; did: unknown }
  >(
    `SELECT run.id, run.created_at AS at, about.record_table, about.record_id,
            record.code, record.name, run.did
     FROM automation_rule_run run
     CROSS JOIN LATERAL (
       SELECT (SELECT (one ->> 'work_order_id')::uuid FROM jsonb_array_elements(run.did) one
               WHERE one ->> 'work_order_id' IS NOT NULL LIMIT 1) AS work_order_id
     ) raised
     CROSS JOIN LATERAL (
       SELECT CASE WHEN raised.work_order_id IS NULL THEN run.record_table
                   ELSE 'work_order' END AS record_table,
              coalesce(raised.work_order_id, run.record_id) AS record_id
     ) about
     JOIN LATERAL (
       SELECT w.code, w.title AS name FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE about.record_table = 'work_order' AND w.id = about.record_id
         AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}
       UNION ALL SELECT code, name FROM asset
       WHERE about.record_table = 'asset' AND id = about.record_id AND deleted_at IS NULL AND undone_at IS NULL
       UNION ALL SELECT l.code, hum_location_name(l, $6) FROM location l
       WHERE about.record_table = 'location' AND l.id = about.record_id AND l.deleted_at IS NULL AND l.undone_at IS NULL
       UNION ALL SELECT code, title FROM pm
       WHERE about.record_table = 'pm' AND id = about.record_id AND deleted_at IS NULL
     ) record ON true
     WHERE run.rule_id = $2 AND run.site_id = $3 AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(run.did) one WHERE one ->> 'did' IS DISTINCT FROM 'nothing')
       AND ($7::text[] IS NULL OR run.event = ANY ($7))
       AND ($4::uuid IS NULL OR (run.created_at, run.id) <
            (SELECT created_at, id FROM automation_rule_run WHERE id = $4 AND rule_id = $2
               AND ($7::text[] IS NULL OR event = ANY ($7))))
     ORDER BY run.created_at DESC, run.id DESC
     LIMIT $5`,
    [
      actor,
      id,
      site,
      before,
      limit + 1,
      sessionText("session.records.unplacedAssets"),
      runEventsFor(key),
    ],
  );
  const webhooks = key ? null : await webhookNames(db, site);
  const runs = rows.slice(0, limit).map((run) => ({
    ...run,
    at: run.at.toISOString(),
    did: didText(run.did, webhooks),
  }));
  return { runs, next: rows.length > limit ? (runs.at(-1)?.id ?? null) : null };
}

async function choicesAt(db: Db, site: string): Promise<AutomationRuleChoices> {
  const usable = (await thingsAt(db, site, null)).filter((x) => !x.gone);
  return Object.fromEntries(
    ruleRefKinds.map((kind) => [
      kind,
      usable
        .filter((x) => x.kind === kind)
        .map((x) => ({
          id: x.id,
          code: x.code,
          name: x.name,
          work_type: x.work_type,
          parent_id: x.parent_id,
          meter: x.meter,
          ...stateIn(x),
        })),
    ]),
  ) as AutomationRuleChoices;
}

/**
 * What `matches` calls to each of `ids` would have come to with the webhook as
 * it is now, or null when one isn't the site's. It only reads.
 */
async function previewCalls(
  db: Db,
  site: string,
  ids: readonly string[],
  matches: number,
): Promise<RulePreviewCall[] | null> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    account_id: string;
    skipped: "removed" | "paused" | "off" | null;
  }>(
    `SELECT id, name, account_id,
            CASE WHEN deleted_at IS NOT NULL THEN 'removed' WHEN off_reason = 'paused' THEN 'paused'
                 WHEN off_reason IS NOT NULL THEN 'off' END AS skipped
     FROM webhook WHERE site_id = $1 AND id = ANY ($2::uuid[])
     ORDER BY array_position($2::uuid[], id)`,
    [site, ids],
  );
  if (rows.length < ids.length) return null;
  const calls: RulePreviewCall[] = [];
  for (const { id, name, account_id, skipped: stopped } of rows) {
    const held = await rolesAt(db, account_id, site);
    const skipped =
      stopped ?? (heldList(held).length === 0 ? "no_access" : null);
    calls.push({ webhook: id, name, calls: skipped ? 0 : matches, skipped });
  }
  return calls;
}

/** Whether each reading among `conditions` is of a meter the site has now, in the unit it has. */
async function metersHere(
  db: Db,
  site: string,
  conditions: readonly RuleCondition[],
): Promise<boolean> {
  const tests = conditions.flatMap((c) =>
    c.kind === "reading" ? [c.value] : [],
  );
  if (tests.length === 0) return true;
  const meters = (await thingsAt(db, site, null)).filter((x) => !x.gone);
  return tests.every((test) =>
    meters.some(
      ({ id, meter }) =>
        meter?.unit === test.unit &&
        ("meter_id" in test
          ? id === test.meter_id
          : meter.kind === test.meter_kind),
    ),
  );
}

/**
 * The first part of `changes` that names something the site can't use now, or
 * a sub-type of another work type than the one `rule` is for.
 */
async function refusedField(
  db: Db,
  site: string,
  rule: AutomationRuleInput,
  changes: Partial<AutomationRuleInput>,
): Promise<AutomationRulesError | null> {
  for (const field of ["conditions", "actions"] as const) {
    const named = ruleRefs({ [field]: changes[field] });
    if (named.length === 0) continue;
    const things = await thingsAt(
      db,
      site,
      named.map((ref) => ref.id),
    );
    const usable = ({ kind, id }: (typeof named)[number]) =>
      things.some((x) => x.kind === kind && x.id === id && !x.gone);
    if (!named.every(usable)) return { error: "invalid", field };
  }
  if (!(await metersHere(db, site, changes.conditions ?? [])))
    return { error: "invalid", field: "conditions" };
  if (!changes.conditions && !changes.actions) return null;
  const workType = rule.conditions.find((c) => c.kind === "work_type")?.value;
  const filled = rule.actions.flatMap((action) =>
    action.kind === "fill_sub_type" ? [action.value] : [],
  );
  if (!workType || filled.length === 0) return null;
  const [subType] = (await thingsAt(db, site, filled)).filter(
    (x) => x.kind === "sub_type",
  );
  return subType && subType.work_type !== workType
    ? { error: "invalid", field: "actions" }
    : null;
}

/** Who last changed any of `fields`, when that was after `version`. */
async function changedSince(
  db: Db,
  row: Stored,
  fields: readonly string[],
  version: number,
): Promise<AutomationRulesError | null> {
  const latest = Math.max(...fields.map((f) => row.field_versions[f] ?? 1));
  if (latest <= version) return null;
  const { rows } = await db.query<{ by: string | null; at: Date }>(
    `SELECT p.name AS by, e.created_at AS at
     FROM audit_entry e LEFT JOIN person p ON p.id::text = e.created_by
     WHERE e.table_name = 'automation_rule' AND e.record_id = $1
       AND (e.after_value ->> 'version')::int = $2`,
    [row.id, latest],
  );
  const change = rows[0];
  if (!change) throw new Error(`no audit entry for automation rule ${row.id}`);
  return {
    error: "automation_rule_changed",
    by: change.by,
    at: change.at.toISOString(),
  };
}

/** How long a preview somebody ran counts as current, and how many are remembered. */
const PREVIEW_LIFE_MS = 60 * 60 * 1000;
const PREVIEWS_KEPT = 10_000;

/** What the caller of `decide` may do to the site's rules, in its transaction. */
export interface RuleSteps {
  /** Adds a rule as `add` does. An id the site has already is refused. */
  add(
    id: string,
    rule: AutomationRuleInput,
  ): Promise<AutomationRulesError | undefined>;
  /** Whether this person added the rule with exactly this content, whatever became of it. */
  added(id: string, rule: AutomationRuleInput): Promise<boolean>;
  /** Whether `key` is of a preview this person ran in the last hour, for what the rule matches and does. */
  previewed(rule: AutomationRuleInput, key: unknown): boolean;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Whether `actor` added the rule with exactly this content, whatever it says now. */
async function addedAs(
  db: Db,
  id: string,
  actor: string,
  rule: AutomationRuleInput,
): Promise<boolean> {
  const { rows } = await db.query<{ after_value: unknown }>(
    `SELECT after_value FROM audit_entry
     WHERE table_name = 'automation_rule' AND record_id = $1
       AND action = 'create' AND created_by = $2`,
    [id, actor],
  );
  return rows.some((row) =>
    same(readAutomationRuleInput(row.after_value), { rule }),
  );
}

/** A new number for `state_seq`, above this install's `base_seq`, and the database's time. */
async function hereAndNow(db: Db): Promise<{ seq: string; at: Date }> {
  const { rows } = await db.query<{ seq: string; at: Date }>(
    "SELECT nextval('hum_sync_seq') AS seq, clock_timestamp() AS at",
  );
  return rows[0] as { seq: string; at: Date };
}

/** Gives each rule its place in `order`, from 1. */
async function place(tx: ActorTx, order: readonly Stored[]): Promise<void> {
  for (const [index, { id, position }] of order.entries())
    if (position !== index + 1)
      await updateRecord(tx, "automation_rule", id, { position: index + 1 });
}

/** The site had the rule and somebody removed it. */
async function wasRemoved(db: Db, site: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const { rows } = await db.query(
    "SELECT 1 FROM automation_rule WHERE id = $1 AND site_id = $2 AND deleted_at IS NOT NULL",
    [id, site],
  );
  return rows.length > 0;
}

const jsonColumns = (values: Partial<AutomationRuleInput>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    ]),
  );

const versionIn = (body: unknown): number | null => {
  const version = (body as { version?: unknown } | null)?.version;
  return typeof version === "number" && Number.isInteger(version)
    ? version
    : null;
};

export interface RunnableRule extends AutomationRuleInput {
  id: string;
  site_id: string;
  version: number;
  author_id: string;
  /** New at each switch-on, and at each edit of what it does while on. */
  switch_id: string;
}

/** A rule that was on for an event and that this Hum can't read, such as one a newer Hum saved. */
export interface UnreadableRule
  extends Pick<
    RunnableRule,
    "id" | "site_id" | "version" | "author_id" | "switch_id"
  > {
  conditions: null;
  /** The first field that doesn't read. */
  unreadable: AutomationRuleField;
}

/** The planning side of the rules that are on above `id`, or of all of them when it isn't in the list. */
async function rulesAbove(db: Db, site: string, id: string | null) {
  const above = [];
  for (const row of await storedOf(db, site)) {
    if (row.id === id) break;
    if (stateOf(row).kind !== "on" || !row.switch_id) continue;
    const read = readAutomationRuleInput(row);
    if ("field" in read) continue;
    const { event, conditions } = read.rule;
    const actions = read.rule.actions.filter(isPlanningAction);
    if (actions.length) above.push({ event, conditions, actions });
  }
  return above;
}

/**
 * The rules that may run now and were on for an event that holds `on`
 * (`rules_on`), in list order. Each is as it was for that event: one edited
 * since keeps its old event, conditions, actions and version, from the audit
 * trail, and only that decides whether it reads. `state_seq` is new at each
 * switch-on, so one paused since isn't here, even when it is on again.
 */
export async function rulesOnFor(
  db: Db,
  site: string,
  on: readonly string[],
): Promise<(RunnableRule | UnreadableRule)[]> {
  const rules = (await storedOf(db, site)).flatMap((row) =>
    stateOf(row).kind === "on" && row.switch_id
      ? [{ ...row, switch_id: row.switch_id }]
      : [],
  );
  const asItWas = (
    { id, site_id, name, author_id, switch_id }: (typeof rules)[number],
    was: { version: number },
  ): RunnableRule | UnreadableRule => {
    const rule = { id, site_id, version: was.version, author_id, switch_id };
    const read = readAutomationRuleInput(was);
    return "field" in read
      ? { ...rule, conditions: null, unreadable: read.field }
      : { ...rule, ...read.rule, name };
  };
  const known = new Set(rules.map((rule) => rule.switch_id));
  if (on.every((id) => known.has(id)))
    return rules
      .filter((rule) => on.includes(rule.switch_id))
      .map((rule) => asItWas(rule, rule));
  const { rows } = await db.query<{ id: string; was: { version: number } }>(
    `SELECT DISTINCT ON (r.id) r.id, e.after_value AS was
     FROM automation_rule r
     JOIN audit_entry e ON e.table_name = 'automation_rule' AND e.record_id = r.id
     WHERE r.id = ANY ($1::uuid[])
       AND (e.after_value ->> 'switch_id')::uuid = ANY ($2::uuid[])
       AND (e.after_value ->> 'state_seq')::bigint = r.state_seq
     ORDER BY r.id, e.id DESC`,
    [rules.map((rule) => rule.id), on],
  );
  return rules.flatMap((rule) => {
    const was = rows.find((row) => row.id === rule.id)?.was;
    return was ? [asItWas(rule, was)] : [];
  });
}

/**
 * A site's automation rules (#1494): listed and changed by its Planners,
 * Managers and Admins. It runs no rule and tells nobody. Every change may be
 * sent again after a lost answer and lands once.
 */
export function createAutomationRulesService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  /**
   * When each person last ran each preview, oldest first. The key says nothing
   * of who or when, so this does, for `decide`. A restart forgets it, and the
   * preview is run again.
   */
  const previews = new Map<string, number>();
  const runOf = (actor: string, key: string) => `${actor} ${key}`;
  const remember = (run: string) => {
    previews.delete(run);
    previews.set(run, now());
    for (const [oldest, at] of previews) {
      if (previews.size <= PREVIEWS_KEPT && at > now() - PREVIEW_LIFE_MS) break;
      previews.delete(oldest);
    }
  };

  /** One change at a time per site: the site's row is held until it commits. */
  const change = <E extends { error: string } = AutomationRulesError>(
    actor: string,
    site: string,
    apply: (
      tx: ActorTx,
      rules: Stored[],
      held: HeldRoles,
    ) => Promise<E | undefined>,
  ): Promise<Answer | E> =>
    withActor(pool, actor, async (tx): Promise<Answer | E> => {
      const locked = await tx.client.query(
        "SELECT 1 FROM site WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE",
        [site],
      );
      if (locked.rows.length === 0) return NOT_FOUND;
      await lockRuleAuthors(tx.client, site, actor);
      const access = await ruleAccess(tx.client, actor, site);
      if ("error" in access) return access;
      const role = actingAs(access.held, ruleBuilderRoles);
      if (!access.builds || !role) return ROLE_REFUSED;
      await setAuditContext(tx, { role });
      const refused = await apply(
        tx,
        await storedOf(tx.client, site),
        access.held,
      );
      return refused ?? viewOf(tx.client, site);
    });

  /** Puts a new rule last in the list, off, with `actor` as its author. */
  const addLast = async (
    tx: ActorTx,
    actor: string,
    site: string,
    rules: readonly Stored[],
    id: string,
    rule: AutomationRuleInput,
  ): Promise<AutomationRulesError | undefined> => {
    const refused = await refusedField(tx.client, site, rule, rule);
    if (refused) return refused;
    const { seq } = await hereAndNow(tx.client);
    await createRecord<RecordFields>(tx, "automation_rule", {
      ...jsonColumns(rule),
      id,
      site_id: site,
      position: rules.length + 1,
      author_id: actor,
      state_seq: seq,
    });
    return undefined;
  };

  /** An id some rule anywhere has or had is refused, saying no more. */
  const idFree = async <T>(adding: Promise<T>) => {
    try {
      return await adding;
    } catch (err) {
      if (
        (err as { constraint?: string }).constraint === "automation_rule_pkey"
      )
        return ID_REFUSED;
      throw err;
    }
  };

  const changeRule = (
    actor: string,
    site: string,
    id: string,
    apply: (
      tx: ActorTx,
      rule: Row,
      held: HeldRoles,
    ) => Promise<AutomationRulesError | undefined>,
  ) =>
    change(actor, site, async (tx, rules, held) => {
      const rule = rules.find((r) => r.id === id);
      if (!rule) return NOT_FOUND;
      const read = readAutomationRuleInput(rule);
      if ("field" in read) return NOT_FOUND;
      return apply(tx, { ...rule, ...read.rule }, held);
    });

  return {
    async list(actor: string, site: string): Promise<Answer> {
      const access = await ruleAccess(pool, actor, site);
      if ("error" in access) return access;
      const view = await viewOf(pool, site, { key: !access.builds });
      return access.builds
        ? { ...view, choices: await choicesAt(pool, site) }
        : view;
    },

    /**
     * What a rule would have matched, saved or not (rule 8): what its planning
     * actions would have filled after those of the rules on above it, what it
     * would have raised, and the calls to webhooks it would have made. `id`
     * names a saved rule, whose own open work counts; any other is judged last
     * in the list.
     */
    async preview(
      actor: string,
      site: string,
      body: unknown,
    ): Promise<RulePreviewView | AutomationRulesError> {
      const read = readRulePreview(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { id, rule } = read;
      const now = new Date();
      const planning = rule.actions.filter(isPlanningAction);
      const preview =
        planning.length === 0
          ? await previewRule(pool, actor, site, rule, now)
          : await previewFilled(
              pool,
              actor,
              site,
              { ...rule, actions: planning },
              await rulesAbove(pool, site, id),
              now,
            );
      if ("error" in preview) return preview;
      const raises = rule.actions.some((a) => a.kind === "raise_work_order");
      const view = raises ? await withRaises(pool, site, id, preview) : preview;
      const called = webhooksCalled(rule.actions);
      const count = preview.matches.length;
      const calls = await previewCalls(pool, site, called, count);
      if (!calls) return { error: "invalid", field: "actions" };
      const key = previewKey(site, rule);
      remember(runOf(actor, key));
      return { ...view, ...(called.length ? { calls } : {}), key };
    },

    /** Adds a rule last in the list, off, under the id the caller chose. */
    async add(actor: string, site: string, body: unknown): Promise<Answer> {
      const read = readNewAutomationRule(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { id, rule } = read;
      return idFree(
        change<AutomationRulesError>(actor, site, async (tx, rules) => {
          if (rules.some((r) => r.id === id))
            return (await addedAs(tx.client, id, actor, rule))
              ? undefined
              : ID_REFUSED;
          return addLast(tx, actor, site, rules, id, rule);
        }),
      );
    },

    /**
     * One change the caller works out, for someone who may build the site's
     * rules now: a drafted rule and the decision about it (#1505). What
     * `apply` writes commits with the rule it adds. An error it returns must
     * come before it writes; anything it throws undoes all of it.
     */
    decide: <E extends { error: string }>(
      actor: string,
      site: string,
      apply: (tx: ActorTx, steps: RuleSteps) => Promise<E | undefined>,
    ) =>
      idFree(
        change<E>(actor, site, (tx, rules) =>
          apply(tx, {
            add: async (id, rule) =>
              rules.some((r) => r.id === id)
                ? ID_REFUSED
                : addLast(tx, actor, site, rules, id, rule),
            added: (id, rule) => addedAs(tx.client, id, actor, rule),
            previewed: (rule, key) =>
              key === previewKey(site, rule) &&
              (previews.get(runOf(actor, previewKey(site, rule))) ?? 0) >
                now() - PREVIEW_LIFE_MS,
          }),
        ),
      ),

    /**
     * Saves the whole rule over the `version` the person was shown. It stays on
     * or off as it is. While it is on, a new `switch_id` marks what it does from
     * now, so an event already written still runs it as it was (`rulesOnFor`).
     */
    async edit(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = versionIn(body);
      if (version === null) return BAD_REQUEST;
      const read = readAutomationRuleInput(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      return changeRule(actor, site, id, async (tx, rule) => {
        const changes: Partial<AutomationRuleInput> = Object.fromEntries(
          FIELDS.filter((field) => !same(read.rule[field], rule[field])).map(
            (field) => [field, read.rule[field]],
          ),
        );
        if (Object.keys(changes).length === 0) return undefined;
        const refused =
          (await changedSince(tx.client, rule, FIELDS, version)) ??
          (await refusedField(tx.client, site, read.rule, changes));
        if (refused) return refused;
        const redefined = Object.keys(changes).some(
          (field) => field !== "name",
        );
        await updateRecord(tx, "automation_rule", id, {
          ...jsonColumns(changes),
          ...(rule.state === "on" && redefined && { switch_id: randomUUID() }),
        });
        return undefined;
      });
    },

    /**
     * Switches on a rule as it was at `version`, or resumes a paused one, from
     * now: it runs for nothing that reached Hum before. `preview_key` is needed
     * unless a person paused the rule and it still matches and does what it did
     * when it was last switched on.
     */
    async switchOn(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = versionIn(body);
      if (version === null) return BAD_REQUEST;
      const sent = (body as { preview_key?: unknown }).preview_key;
      return changeRule(actor, site, id, async (tx, rule, held) => {
        const state = stateOf(rule);
        if (state.kind === "on") return undefined;
        const clash = await changedSince(
          tx.client,
          rule,
          [...FIELDS, ...STATE_FIELDS],
          version,
        );
        if (clash) return clash;
        if (state.kind === "restored") {
          // i18n-ignore: a role code
          const role = actingAs(held, ["Admin"]);
          if (!role) return { error: "admin_only" };
          await setAuditContext(tx, { role });
        }
        const key = previewKey(rule.site_id, rule);
        if (needsPreview(rule) && sent !== key)
          return { error: "preview_needed" };
        const { seq, at } = await hereAndNow(tx.client);
        await updateRecord(tx, "automation_rule", id, {
          state: "on",
          hum_reason: null,
          state_at: at,
          state_by: actor,
          switch_id: randomUUID(),
          state_seq: seq,
          previewed: key,
          // Rule 5, also when that author may build again since.
          ...(rule.author_builds && rule.hum_reason !== "author_gone"
            ? {}
            : { author_id: actor }),
        });
        return undefined;
      });
    },

    /** Pauses a rule that is on. One that isn't stays as it is. */
    async pause(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = versionIn(body);
      if (version === null) return BAD_REQUEST;
      return changeRule(actor, site, id, async (tx, rule) => {
        if (stateOf(rule).kind !== "on") return undefined;
        const clash = await changedSince(
          tx.client,
          rule,
          STATE_FIELDS,
          version,
        );
        if (clash) return clash;
        const { at } = await hereAndNow(tx.client);
        await updateRecord(tx, "automation_rule", id, {
          state: "paused",
          state_at: at,
          state_by: actor,
        });
        return undefined;
      });
    },

    /** Puts the list in the order `to`, if it is still in the order `from`. */
    async reorder(actor: string, site: string, body: unknown): Promise<Answer> {
      const { from, to } = (body ?? {}) as { from?: unknown; to?: unknown };
      const ids = (value: unknown): value is string[] =>
        Array.isArray(value) && value.every((id) => typeof id === "string");
      if (!ids(from) || !ids(to) || !same([...from].sort(), [...to].sort()))
        return BAD_REQUEST;
      return change<AutomationRulesError>(actor, site, async (tx, rules) => {
        const now = rules.map((r) => r.id);
        if (same(now, to)) return undefined;
        if (!same(now, from)) return { error: "automation_order_changed" };
        await place(
          tx,
          to.flatMap((id) => rules.filter((r) => r.id === id)),
        );
        return undefined;
      });
    },

    /** Takes a rule in any state off the list, as the person saw it at `version`. What it did stays. */
    async remove(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = versionIn(body);
      if (version === null) return BAD_REQUEST;
      return change(actor, site, async (tx, rules) => {
        const rule = rules.find((r) => r.id === id);
        if (!rule)
          return (await wasRemoved(tx.client, site, id))
            ? undefined
            : NOT_FOUND;
        const clash = await changedSince(tx.client, rule, FIELDS, version);
        if (clash) return clash;
        await removeRecord(tx, "automation_rule", id);
        await place(
          tx,
          rules.filter((r) => r !== rule),
        );
        return undefined;
      });
    },

    /** What a rule on the list did, a page at a time. */
    async runs(
      actor: string,
      site: string,
      id: string,
      before: string | null,
      limit = RUNS_PAGE,
    ): Promise<AutomationRuleRuns | AutomationRulesError> {
      const access = await ruleAccess(pool, actor, site);
      if ("error" in access) return access;
      if (before !== null && !UUID.test(before)) return BAD_REQUEST;
      if (!UUID.test(id)) return NOT_FOUND;
      const { rows } = await pool.query<{ event: string }>(
        "SELECT event FROM automation_rule WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL",
        [id, site],
      );
      if (!rows[0] || (!access.builds && isApprovalKind(rows[0].event)))
        return NOT_FOUND;
      return runsPage(pool, actor, { id, site }, before, limit, !access.builds);
    },
  };
}
