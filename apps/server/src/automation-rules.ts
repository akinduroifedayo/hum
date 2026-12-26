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
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRuleInput,
  type AutomationRuleState,
  type AutomationRulesError,
  type AutomationRulesView,
  type RuleCondition,
  type RulePreviewCall,
  type RulePreviewView,
  type RuleRef,
  type RuleWebhookState,
  readAutomationRuleInput,
  readNewAutomationRule,
  readRulePreviewInput,
  ruleBuilderRoles,
  ruleRecipientRoles,
  ruleRefKinds,
  ruleRefs,
  type WorkType,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { type HeldRoles, heldList, rolesAt } from "./access.ts";
import { actingAs, previewRule, ruleAccess } from "./automation-match.ts";

type Db = Pool | PoolClient;
type Answer = AutomationRulesView | AutomationRulesError;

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

/** The site's rules in the order they run. */
async function rowsOf(db: Db, site: string): Promise<Row[]> {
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
  return rows.map((row) => {
    const read = readAutomationRuleInput(row);
    if ("field" in read)
      throw new Error(`automation_rule ${row.id} ${read.field} does not read`);
    return { ...row, ...read.rule };
  });
}

function stateOf(row: Row): AutomationRuleState {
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
  { event, conditions }: { event: string; conditions: RuleCondition[] },
): string {
  const parts = conditions.map((c) => JSON.stringify([c.kind, c.value])).sort();
  return createHash("sha256")
    .update(JSON.stringify([site, event, parts]))
    .digest("hex");
}

const needsPreview = (row: Row) =>
  stateOf(row).kind !== "paused" ||
  row.previewed !== previewKey(row.site_id, row);

interface Thing extends Omit<RuleRef, "state"> {
  work_type: WorkType | null;
  state: RuleWebhookState | null;
}

/** `state` as the page gets it: on a webhook only. */
const stateIn = ({ state }: Thing) => (state ? { state } : {});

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
     SELECT thing.*, CASE WHEN hook.off_reason IN ('restore', 'failures') THEN 'off'
              WHEN hook.id IS NOT NULL THEN coalesce(hook.off_reason, 'on') END AS state
     FROM (
       SELECT 'person' AS kind, id, NULL AS code, name, gone OR NOT signs_in AS gone,
              NULL AS work_type FROM people
       UNION ALL SELECT 'raised_by', id, NULL, name, gone, NULL FROM people
       UNION ALL SELECT 'sub_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, t.work_type
         FROM work_sub_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset_type', t.id, NULL, t.name, t.deleted_at IS NOT NULL, NULL
         FROM asset_type t JOIN here USING (organisation_id)
       UNION ALL SELECT 'asset', id, code, name, deleted_at IS NOT NULL OR state = 'retired', NULL
         FROM asset WHERE site_id = $1
       UNION ALL SELECT 'location', l.id, l.code, hum_location_name(l, $4), l.deleted_at IS NOT NULL, NULL
         FROM location l WHERE l.site_id = $1
       UNION ALL SELECT 'crew', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL
         FROM site_crew WHERE site_id = $1
       UNION ALL SELECT 'shift', id, NULL, name, deleted_at IS NOT NULL OR archived_at IS NOT NULL, NULL
         FROM site_shift WHERE site_id = $1
       UNION ALL SELECT 'webhook', id, NULL, name, deleted_at IS NOT NULL, NULL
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

/** The rules as someone who may build them reads them. Anyone else learns nothing of the webhooks they call. */
async function viewOf(
  db: Db,
  site: string,
  builds = true,
): Promise<{ rules: AutomationRule[] }> {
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
        actions: row.actions.map((action) =>
          action.kind === "webhook" && !builds
            ? { ...action, webhook: null }
            : action,
        ),
        author: { id: row.author_id, name: row.author_name },
        state: stateOf(row),
        needs_preview: needsPreview(row),
        refs: things
          .filter((x) => builds || x.kind !== "webhook")
          .filter((x) => named.some((n) => n.kind === x.kind && n.id === x.id))
          .map((x) => ({
            kind: x.kind,
            id: x.id,
            code: x.code,
            name: x.name,
            gone: x.gone,
            ...stateIn(x),
          })),
      };
    }),
  };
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

export interface RunnableRule extends AutomationRuleInput {
  id: string;
  site_id: string;
  version: number;
  author_id: string;
  /** New at each switch-on. It runs only for an event that holds it in `rules_on`. */
  switch_id: string;
}

/**
 * The site's rules that may run now, in list order. Read when an event is
 * processed, so a pause or a new order made since it arrived applies.
 */
export async function runnableRules(
  db: Db,
  site: string,
): Promise<RunnableRule[]> {
  return (await rowsOf(db, site)).flatMap((row) =>
    stateOf(row).kind === "on" && row.switch_id
      ? [
          {
            id: row.id,
            site_id: row.site_id,
            version: row.version,
            name: row.name,
            event: row.event,
            conditions: row.conditions,
            actions: row.actions,
            author_id: row.author_id,
            switch_id: row.switch_id,
          },
        ]
      : [],
  );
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
      await tx.client.query("SELECT 1 FROM person WHERE id = $1 FOR SHARE", [
        actor,
      ]);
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
      const view = await viewOf(pool, site, access.builds);
      return access.builds
        ? { ...view, choices: await choicesAt(pool, site) }
        : view;
    },

    /** What an event and conditions would have matched, saved or not, and the calls to `webhooks` it would have made (rule 8). */
    async preview(
      actor: string,
      site: string,
      body: unknown,
    ): Promise<RulePreviewView | AutomationRulesError> {
      const read = readRulePreviewInput(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { trigger, webhooks } = read;
      const preview = await previewRule(pool, actor, site, trigger, new Date());
      if ("error" in preview) return preview;
      const count = preview.matches.length;
      const calls = await previewCalls(pool, site, webhooks, count);
      return calls
        ? { ...preview, calls, key: previewKey(site, trigger) }
        : { error: "invalid", field: "actions" };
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
          await createRecord<RecordFields>(tx, "automation_rule", {
            ...jsonColumns(read.rule),
            id,
            site_id: site,
            position: rules.length + 1,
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
        for (const rule of rules) {
          const position = to.indexOf(rule.id) + 1;
          if (position !== rule.position)
            await updateRecord(tx, "automation_rule", rule.id, { position });
        }
        return undefined;
      });
    },
  };
}
