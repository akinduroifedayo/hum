import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  type AutomationRuleChoices,
  type AutomationRuleInput,
  type AutomationRuleState,
  type AutomationRulesError,
  type AutomationRulesView,
  type RuleNamedKind,
  type RulePreviewView,
  type RuleRef,
  type RuleTest,
  readAutomationRuleInput,
  readNewAutomationRule,
  readRuleActions,
  readRuleTrigger,
  ruleBuilderRoles,
  ruleRecipientRoles,
  ruleRefKinds,
  ruleRefs,
  type SavedAutomationRule,
  type WorkType,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { HeldRoles } from "./access.ts";
import { actingAs, previewRule, ruleAccess } from "./automation-match.ts";
import { withRaises } from "./automation-raise.ts";
import { lockRuleAuthors } from "./automation-safety.ts";

type Db = Pool | PoolClient;
type SavedRulesView = AutomationRulesView<SavedAutomationRule>;
type Answer = SavedRulesView | AutomationRulesError;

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
/** What a switch-on, a resume or a pause changes. */
const STATE_FIELDS = ["state", "switch_id"] as const;

interface Stored {
  id: string;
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
/** `rule` is null when this Hum can't read what is stored, as one a newer Hum saved. */
type StoredRow = Stored & { name: string; event: string } & {
  rule: AutomationRuleInput | null;
};

/** The site's rules in the order they run. */
async function storedAt(db: Db, site: string): Promise<StoredRow[]> {
  const { rows } = await db.query<Stored & { name: string; event: string }>(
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
  return rows.map((row) => {
    const read = readAutomationRuleInput(row);
    return { ...row, rule: "rule" in read ? read.rule : null };
  });
}

/** The ones that read: one that doesn't never keeps the others from being listed or changed. */
const rowsOf = async (db: Db, site: string): Promise<Row[]> =>
  (await storedAt(db, site)).flatMap(({ rule, ...row }) =>
    rule ? [{ ...row, ...rule }] : [],
  );

function stateOf(row: Stored): AutomationRuleState {
  if (!row.set_here) return { kind: "restored" };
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

/** Stands for exactly what decides a match: site, event and conditions, in any order. */
function previewKey(
  site: string,
  { event, conditions }: Pick<AutomationRuleInput, "event" | "conditions">,
): string {
  const parts = conditions.map((c) => JSON.stringify([c.kind, c.value])).sort();
  return createHash("sha256")
    .update(JSON.stringify([site, event, parts]))
    .digest("hex");
}

const needsPreview = (row: Row) =>
  stateOf(row).kind !== "paused" ||
  row.previewed !== previewKey(row.site_id, row);

interface Thing extends RuleRef<RuleNamedKind> {
  work_type: WorkType | null;
  /** Of a meter; null for anything else. */
  unit: string | null;
}

/**
 * What a rule at the site can name, with whether it is gone: all of it, or
 * only `ids`. Someone to tell needs a staff sign-in and a role with an inbox.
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
                        AND l.password_hash IS NOT NULL AND l.deleted_at IS NULL) AS signs_in
       FROM here JOIN person p ON p.organisation_id = here.organisation_id
       LEFT JOIN site_member m
         ON m.site_id = here.id AND m.person_id = p.id::text AND m.deleted_at IS NULL)
     SELECT * FROM (
       SELECT 'person' AS kind, id, NULL AS code, name, gone OR NOT signs_in AS gone,
              NULL AS work_type, NULL AS unit FROM people
       UNION ALL SELECT 'raised_by', id, NULL, name, gone, NULL, NULL FROM people
       UNION ALL SELECT 'sub_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, t.work_type, NULL
         FROM work_sub_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, NULL, NULL
         FROM asset_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset', id, code, name, deleted_at IS NOT NULL OR state = 'retired', NULL, NULL
         FROM asset WHERE site_id = $1
       UNION ALL SELECT 'location', l.id, l.code, hum_location_name(l, $4), l.deleted_at IS NOT NULL, NULL, NULL
         FROM location l WHERE l.site_id = $1
       UNION ALL SELECT 'crew', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL, NULL
         FROM site_crew WHERE site_id = $1
       UNION ALL SELECT 'shift', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL, NULL
         FROM site_shift WHERE site_id = $1
       UNION ALL SELECT 'meter', m.id, a.code, m.name,
              m.deleted_at IS NOT NULL OR a.deleted_at IS NOT NULL OR a.state = 'retired', NULL, m.unit
         FROM meter m JOIN asset a ON a.id = m.asset_id WHERE m.site_id = $1
     ) thing
     WHERE $2::uuid[] IS NULL OR id = ANY ($2::uuid[])
     ORDER BY name, code, id`,
    [
      site,
      ids,
      ruleRecipientRoles,
      sessionText("session.records.unplacedAssets"),
    ],
  );
  return rows;
}

async function viewOf(
  db: Db,
  site: string,
): Promise<{ rules: SavedAutomationRule[] }> {
  const rows = await rowsOf(db, site);
  const things = await thingsAt(
    db,
    site,
    rows.flatMap((row) => ruleRefs(row).map((ref) => ref.id)),
  );
  return {
    rules: rows.map((row) => {
      const named = ruleRefs(row);
      return {
        id: row.id,
        version: row.version,
        name: row.name,
        event: row.event,
        conditions: row.conditions,
        actions: row.actions,
        author: { id: row.author_id, name: row.author_name },
        state: stateOf(row),
        needs_preview: needsPreview(row),
        refs: things
          .filter((x) => named.some((n) => n.kind === x.kind && n.id === x.id))
          .map(({ kind, id, code, name, gone }) => ({
            kind,
            id,
            code,
            name,
            gone,
          })),
      };
    }),
  };
}

async function choicesAt(db: Db, site: string): Promise<AutomationRuleChoices> {
  const usable = (await thingsAt(db, site, null)).filter((x) => !x.gone);
  const of = (kind: RuleNamedKind) =>
    usable
      .filter((x) => x.kind === kind)
      .map(({ id, code, name, work_type, unit }) => ({
        id,
        code,
        name,
        work_type,
        ...(kind === "meter" ? { unit } : {}),
      }));
  return Object.fromEntries(
    [...ruleRefKinds, "meter" as const].map((kind) => [kind, of(kind)]),
  ) as AutomationRuleChoices;
}

/** The first part of `rule` that names something the site can't use now. */
async function refusedField(
  db: Db,
  site: string,
  rule: Partial<AutomationRuleInput>,
): Promise<AutomationRulesError | null> {
  for (const field of ["conditions", "actions"] as const) {
    const named = ruleRefs({ [field]: rule[field] });
    if (named.length === 0) continue;
    const things = await thingsAt(
      db,
      site,
      named.map((ref) => ref.id),
    );
    const usable = ({ kind, id }: (typeof named)[number]) =>
      things.some((x) => x.kind === kind && x.id === id && !x.gone);
    if (!named.every(usable)) return { error: "invalid", field };
    const inItsUnit = (condition: RuleTest) =>
      condition.kind !== "reading" ||
      things.some(
        (x) =>
          x.id === condition.value.meter_id && x.unit === condition.value.unit,
      );
    if (field === "conditions" && !rule.conditions?.every(inItsUnit))
      return { error: "invalid", field };
  }
  return null;
}

/** Who last changed any of `fields`, when that was after `version`. */
async function changedSince(
  db: Db,
  row: Row,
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

interface RuleOn {
  id: string;
  site_id: string;
  version: number;
  author_id: string;
  /** New at each switch-on. It runs only for an event that holds it in `rules_on`. */
  switch_id: string;
}
export interface RunnableRule extends RuleOn, AutomationRuleInput {}
/** A rule that is on and that this Hum can't read, so it can do nothing. */
export interface UnreadableRule extends RuleOn {
  name: string;
  event: string;
  conditions: null;
}

/**
 * The site's rules that may run now, in list order. Read when an event is
 * processed, so a pause or a new order made since it arrived applies.
 */
export async function runnableRules(
  db: Db,
  site: string,
): Promise<(RunnableRule | UnreadableRule)[]> {
  return (await storedAt(db, site)).flatMap((row) => {
    const { id, site_id, version, author_id, switch_id, name, event } = row;
    if (stateOf(row).kind !== "on" || !switch_id) return [];
    const on = { id, site_id, version, author_id, switch_id };
    return [
      row.rule
        ? { ...on, ...row.rule }
        : { ...on, name, event, conditions: null },
    ];
  });
}

/**
 * A site's automation rules (#1494): listed and changed by its Planners,
 * Managers and Admins. It runs no rule and tells nobody. Every change may be
 * sent again after a lost answer and lands once.
 */
export function createAutomationRulesService({ pool }: { pool: Pool }) {
  /** One change at a time per site: the site's row is held until it commits. */
  const change = (
    actor: string,
    site: string,
    apply: (
      tx: ActorTx,
      rules: Row[],
      held: HeldRoles,
    ) => Promise<AutomationRulesError | undefined>,
  ): Promise<Answer> =>
    withActor(pool, actor, async (tx): Promise<Answer> => {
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
        await rowsOf(tx.client, site),
        access.held,
      );
      return refused ?? viewOf(tx.client, site);
    });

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
      return rule ? apply(tx, rule, held) : NOT_FOUND;
    });

  return {
    async list(actor: string, site: string): Promise<Answer> {
      const access = await ruleAccess(pool, actor, site);
      if ("error" in access) return access;
      const view = await viewOf(pool, site);
      return access.builds
        ? { ...view, choices: await choicesAt(pool, site) }
        : view;
    },

    /**
     * What an event and conditions would have matched, saved or not (rule 8).
     * With `actions` that raise a work order it also says what they would have
     * raised, and with the saved rule's `id` it counts the work that rule has open.
     */
    async preview(
      actor: string,
      site: string,
      body: unknown,
    ): Promise<RulePreviewView | AutomationRulesError> {
      const read = readRuleTrigger(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { trigger } = read;
      const { id, actions: sent } = (body ?? {}) as Record<string, unknown>;
      const actions = sent === undefined ? [] : readRuleActions(sent);
      if (!actions) return { error: "invalid", field: "actions" };
      const preview = await previewRule(pool, actor, site, trigger, new Date());
      if ("error" in preview) return preview;
      const raises = actions.some(({ kind }) => kind === "raise_work_order");
      const saved = raises
        ? (await rowsOf(pool, site)).find((rule) => rule.id === id)
        : undefined;
      return {
        ...(raises
          ? await withRaises(pool, site, saved?.id ?? null, preview)
          : preview),
        key: previewKey(site, trigger),
      };
    },

    /** Adds a rule last in the list, off, under the id the caller chose. */
    async add(actor: string, site: string, body: unknown): Promise<Answer> {
      const read = readNewAutomationRule(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { id } = read;
      try {
        return await change(actor, site, async (tx, rules) => {
          if (rules.some((r) => r.id === id))
            return (await addedAs(tx.client, id, actor, read.rule))
              ? undefined
              : ID_REFUSED;
          const refused = await refusedField(tx.client, site, read.rule);
          if (refused) return refused;
          const { seq } = await hereAndNow(tx.client);
          const last = Math.max(
            0,
            ...(await storedAt(tx.client, site)).map((r) => r.position),
          );
          await createRecord<RecordFields>(tx, "automation_rule", {
            ...jsonColumns(read.rule),
            id,
            site_id: site,
            position: last + 1,
            author_id: actor,
            state_seq: seq,
          });
          return undefined;
        });
      } catch (err) {
        if (
          (err as { constraint?: string }).constraint === "automation_rule_pkey"
        )
          return ID_REFUSED;
        throw err;
      }
    },

    /** Saves the whole rule over the `version` the person was shown. It stays on or off as it is. */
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
          (await refusedField(tx.client, site, changes));
        if (refused) return refused;
        await updateRecord(tx, "automation_rule", id, jsonColumns(changes));
        return undefined;
      });
    },

    /**
     * Switches on a rule as it was at `version`, or resumes a paused one, from
     * now: it runs for nothing that reached Hum before. `preview_key` is needed unless the rule is
     * paused by a person with its conditions as they were last switched on.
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
      return change(actor, site, async (tx, rules) => {
        const now = rules.map((r) => r.id);
        if (same(now, to)) return undefined;
        if (!same(now, from)) return { error: "automation_order_changed" };
        // The places these rules have between them, so one that doesn't read keeps its own.
        for (const rule of rules) {
          const position = rules[to.indexOf(rule.id)]?.position;
          if (position !== undefined && position !== rule.position)
            await updateRecord(tx, "automation_rule", rule.id, { position });
        }
        return undefined;
      });
    },
  };
}
