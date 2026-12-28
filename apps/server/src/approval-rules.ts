import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  type ApprovalAsksOn,
  type ApprovalChoices,
  type ApprovalFactRead,
  type ApprovalPerson,
  type ApprovalRule,
  type ApprovalRuleInput,
  type ApprovalRulesError,
  type ApprovalRulesView,
  type ApprovalWork,
  approvalFactsCrossed,
  approvalRuleAsked,
  readApprovalRuleInput,
  type WorkType,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { actAs, type HeldRoles, mayDo, rolesAt } from "./access.ts";
import { decidersOf, waitingAt } from "./approvals-waiting.ts";

type Db = Pool | PoolClient;
type Answer = ApprovalRulesView | ApprovalRulesError;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND = { error: "not_found" } as const;
const ROLE_REFUSED = { error: "role_refused" } as const;
const BAD_REQUEST = { error: "bad_request" } as const;
const ID_TAKEN = { error: "id_taken" } as const;
const ORDER_CHANGED = { error: "approval_order_changed" } as const;

const FIELDS = [
  "name",
  "work_type",
  "cost_over",
  "location_id",
  "asset_id",
  "approver_person_id",
  "approver_role",
  "backup_person_id",
  "forbid_own_request",
] as const satisfies readonly (keyof ApprovalRuleInput)[];

interface Row extends ApprovalRuleInput {
  id: string;
  version: number;
  field_versions: Record<string, number>;
  position: number;
  enabled: boolean;
  place_code: string | null;
  place_name: string | null;
  approver_name: string | null;
  backup_name: string;
}

async function rowsOf(db: Db, site: string): Promise<Row[]> {
  const { rows } = await db.query<Row>(
    `SELECT r.id, r.version, r.field_versions, r.position, r.enabled, r.name,
            r.work_type, r.cost_over::float8 AS cost_over, r.location_id, r.asset_id,
            r.approver_person_id, r.approver_role, r.backup_person_id, r.forbid_own_request,
            coalesce(a.code, l.code) AS place_code,
            coalesce(a.name, hum_location_name(l, $2)) AS place_name,
            approver.name AS approver_name, backup.name AS backup_name
     FROM approval_rule r
     JOIN person backup ON backup.id = r.backup_person_id
     LEFT JOIN person approver ON approver.id = r.approver_person_id
     LEFT JOIN asset a ON a.id = r.asset_id
     LEFT JOIN location l ON l.id = r.location_id
     WHERE r.site_id = $1 AND r.deleted_at IS NULL
     ORDER BY r.position`,
    [site, sessionText("session.records.unplacedAssets")],
  );
  return rows;
}

async function placesOf(
  db: Db,
  site: string,
): Promise<ApprovalChoices["places"]> {
  const { rows } = await db.query<ApprovalChoices["places"][number]>(
    `SELECT 'location' AS kind, l.id, l.code, hum_location_name(l, $2) AS name,
            l.parent_id, NULL::uuid AS location_id, false AS retired
     FROM location l WHERE l.site_id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL
     UNION ALL
     SELECT 'asset', a.id, a.code, a.name, a.parent_id, a.location_id, a.state = 'retired'
     FROM asset a WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
     ORDER BY name, code`,
    [site, sessionText("session.records.unplacedAssets")],
  );
  return rows;
}

function ruleOf(row: Row, deciders: ApprovalChoices["people"]): ApprovalRule {
  const person = (id: string, name: string): ApprovalPerson => ({
    id,
    name,
    can_decide: deciders.some((p) => p.id === id),
  });
  const { approver_role, approver_person_id, asset_id, location_id } = row;
  const place = asset_id ?? location_id;
  return {
    id: row.id,
    version: row.version,
    name: row.name,
    enabled: row.enabled,
    work_type: row.work_type,
    cost_over: row.cost_over,
    place: place
      ? {
          kind: asset_id ? "asset" : "location",
          id: place,
          code: row.place_code ?? "",
          name: row.place_name ?? "",
        }
      : null,
    approver: approver_role
      ? {
          kind: "role",
          role: approver_role,
          holders: deciders.filter((p) => p.roles.includes(approver_role))
            .length,
        }
      : {
          kind: "person",
          ...person(approver_person_id ?? "", row.approver_name ?? ""),
        },
    backup: person(row.backup_person_id, row.backup_name),
    forbid_own_request: row.forbid_own_request,
  };
}

async function viewOf(db: Db, site: string, held: HeldRoles): Promise<Answer> {
  const found = await db.query<{ on: boolean; currency: string }>(
    `SELECT approval_rules_on AS "on", currency FROM site
     WHERE id = $1 AND deleted_at IS NULL`,
    [site],
  );
  const setting = found.rows[0];
  if (!setting) return NOT_FOUND;
  const people = await decidersOf(db, site);
  return {
    ...setting,
    rules: (await rowsOf(db, site)).map((row) => ruleOf(row, people)),
    ...(mayDo(held, "setUpApprovalRules")
      ? {
          choices: { people, places: await placesOf(db, site) },
          waiting: await waitingAt(db, site),
        }
      : {}),
  };
}

/** The site's rules as they are now; none while the site has them off. */
export async function rulesNow(db: Db, site: string): Promise<ApprovalRule[]> {
  const view = await viewOf(db, site, { company: null, site: [] });
  return "error" in view || !view.on ? [] : view.rules;
}

/** The rule as it is now, or null when it asks nobody any more. */
export async function askingRule(
  db: Db,
  site: string,
  rule: string,
): Promise<ApprovalRule | null> {
  const rules = await rulesNow(db, site);
  return rules.find(({ id, enabled }) => enabled && id === rule) ?? null;
}

async function refusedField(
  db: Db,
  site: string,
  rule: ApprovalRuleInput,
): Promise<"place" | "approver" | "backup" | null> {
  const place = rule.asset_id ?? rule.location_id;
  if (place) {
    const kind = rule.asset_id ? "asset" : "location";
    const { rows } = await db.query(
      `SELECT 1 FROM ${kind} WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
         AND undone_at IS NULL`,
      [place, site],
    );
    if (rows.length === 0) return "place";
  }
  const people = await decidersOf(db, site);
  const decides = (id: string) => people.some((p) => p.id === id);
  if (rule.approver_person_id && !decides(rule.approver_person_id))
    return "approver";
  return decides(rule.backup_person_id) ? null : "backup";
}

async function overwritten(
  db: Db,
  row: Row,
  version: number,
): Promise<ApprovalRulesError | null> {
  const latest = Math.max(
    ...FIELDS.map((field) => row.field_versions[field] ?? 1),
  );
  if (latest <= version) return null;
  const { rows } = await db.query<{ by: string | null; at: Date }>(
    `SELECT p.name AS by, e.created_at AS at
     FROM audit_entry e LEFT JOIN person p ON p.id::text = e.created_by
     WHERE e.table_name = 'approval_rule' AND e.record_id = $1
       AND (e.after_value ->> 'version')::int = $2`,
    [row.id, latest],
  );
  const change = rows[0];
  if (!change) throw new Error(`no audit entry for approval rule ${row.id}`);
  return {
    error: "approval_rule_changed",
    by: change.by,
    at: change.at.toISOString(),
  };
}

async function place(tx: ActorTx, rules: readonly Row[]): Promise<void> {
  for (const [index, rule] of rules.entries())
    if (rule.position !== index + 1)
      await updateRecord(tx, "approval_rule", rule.id, { position: index + 1 });
}

/**
 * The add this person already made here with `id`, as it was saved then. Null
 * when the id is new, and `id_taken` when it names anyone or anything else.
 */
async function earlierAdd(
  db: Db,
  actor: string,
  site: string,
  id: string,
): Promise<Record<string, unknown> | { error: "id_taken" } | null> {
  const { rows } = await db.query<{
    created_by: string;
    after_value: Record<string, unknown>;
  }>(
    `SELECT created_by, after_value FROM audit_entry
     WHERE table_name = 'approval_rule' AND record_id = $1 AND action = 'create'`,
    [id],
  );
  const made = rows[0];
  if (!made) return null;
  return made.created_by === actor && made.after_value.site_id === site
    ? made.after_value
    : ID_TAKEN;
}

/** The rule a save asks to go above: null when none is, undefined when it isn't an id. */
function aboveIn(body: unknown): string | null | undefined {
  const above = (body as { above?: unknown } | null)?.above ?? null;
  return above === null || typeof above === "string" ? above : undefined;
}

/** Puts rule `id` just above rule `above`, unless it is above it already. */
async function placeAbove(
  tx: ActorTx,
  site: string,
  id: string,
  above: string,
): Promise<void> {
  const rules = await rowsOf(tx.client, site);
  const at = rules.findIndex((r) => r.id === id);
  const target = rules.findIndex((r) => r.id === above);
  if (at <= target) return;
  rules.splice(target, 0, ...rules.splice(at, 1));
  await place(tx, rules);
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** What the rules read of a work order. */
export interface RuledWork {
  work_type: WorkType;
  estimated_cost: number | null;
  location_id: string;
  asset_id: string | null;
}

/** Each of these work orders at the site with the places it is in now. */
export async function asReadAll<W extends RuledWork>(
  db: Db,
  site: string,
  works: readonly W[],
): Promise<(W & ApprovalWork)[]> {
  const { rows } = await db.query<{ at: number; within: string[] }>(
    `WITH RECURSIVE works AS (
       SELECT * FROM unnest($2::uuid[], $3::uuid[]) WITH ORDINALITY AS w (asset_id, location_id, at)
     ), assets AS (
       SELECT w.at, a.id, a.parent_id FROM works w JOIN asset a ON a.id = w.asset_id AND a.site_id = $1
       UNION SELECT c.at, a.id, a.parent_id FROM asset a JOIN assets c ON a.id = c.parent_id
     ), locations AS (
       SELECT w.at, l.id, l.parent_id FROM works w JOIN location l ON l.id = w.location_id AND l.site_id = $1
       UNION SELECT c.at, l.id, l.parent_id FROM location l JOIN locations c ON l.id = c.parent_id
     )
     SELECT at::int, array_agg(id) AS within
     FROM (SELECT at, id FROM assets UNION ALL SELECT at, id FROM locations) placed
     GROUP BY at`,
    [site, works.map((w) => w.asset_id), works.map((w) => w.location_id)],
  );
  const within = new Map(rows.map((row) => [row.at, new Set(row.within)]));
  return works.map((work, i) => ({
    ...work,
    within: within.get(i + 1) ?? new Set<string>(),
  }));
}

async function asRead(
  db: Db,
  site: string,
  work: RuledWork,
): Promise<ApprovalWork> {
  const [read] = await asReadAll(db, site, [work]);
  return read ?? { ...work, within: new Set() };
}

/**
 * The first rule in the site's list that matches this work (rule 3), or null
 * when none does or the site has approval rules off. `edit` is the work as it
 * was and which edits ask about it, or nothing for new work. `crossed` is what
 * that edit changed to cross a rule, whether or not one had to be crossed.
 */
export async function firstApprovalRule(
  db: Db,
  site: string,
  work: RuledWork,
  edit?: { before: RuledWork; asks_on: ApprovalAsksOn },
): Promise<{ rule: ApprovalRule; crossed: ApprovalFactRead[] } | null> {
  const rules = await rulesNow(db, site);
  if (rules.length === 0) return null;
  const now = await asRead(db, site, work);
  const before = edit && (await asRead(db, site, edit.before));
  const rule = approvalRuleAsked(
    rules,
    now,
    edit && before && { before, asks_on: edit.asks_on },
  );
  return (
    rule && {
      rule,
      crossed: before ? approvalFactsCrossed(rules, now, before) : [],
    }
  );
}

/**
 * Orders a work order being asked about or started against its rule ending,
 * so no approval waits under a rule that is off. The work order side holds it
 * shared, from under the work order's row. The rule side takes it alone and
 * last, after every row it needs, so the two can't wait on each other. Not
 * the site's row: other settings lock that first, then work orders.
 */
export async function lockApprovals(
  tx: ActorTx,
  site: string,
  side: "work_order" | "rule",
): Promise<void> {
  await tx.client.query(
    `SELECT pg_advisory_xact_lock${side === "work_order" ? "_shared" : ""}(
       hashtextextended('approvals:' || $1::uuid::text, 0))`,
    [site],
  );
}

/** Ends the approvals still waiting at the site, or under one rule (rule 1). */
async function endApprovals(
  tx: ActorTx,
  site: string,
  cause: "rule_off" | "rule_removed" | "site_off",
  rule: string | null = null,
): Promise<void> {
  await lockApprovals(tx, site, "rule");
  const { rows } = await tx.client.query<{ id: string }>(
    `SELECT id FROM work_order_approval
     WHERE site_id = $1 AND state = 'waiting' AND ($2::uuid IS NULL OR rule_id = $2)
     ORDER BY id`,
    [site, rule],
  );
  for (const { id } of rows)
    await updateRecord(tx, "work_order_approval", id, {
      state: "ended",
      end_cause: cause,
    });
}

export type ApprovalRulesService = ReturnType<
  typeof createApprovalRulesService
>;

/**
 * A site's approval rules (#1476): read by anyone who reads the site, set up
 * by its Admin. No write here touches a work order, so a rule reaches one only
 * when it is next created or edited (rule 1). Switching off or removing ends
 * the approvals that wait (`endApprovals`).
 */
export function createApprovalRulesService({ pool }: { pool: Pool }) {
  /** One change at a time per site: the site's row is held until it commits. */
  const change = (
    actor: string,
    site: string,
    apply: (
      tx: ActorTx,
      rules: Row[],
    ) => Promise<ApprovalRulesError | undefined>,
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
      const held = await rolesAt(tx.client, actor, site);
      if (!mayDo(held, "setUpApprovalRules")) return ROLE_REFUSED;
      await actAs(tx, held, "setUpApprovalRules");
      const refused = await apply(tx, await rowsOf(tx.client, site));
      return refused ?? viewOf(tx.client, site, held);
    }).catch((err: unknown): Answer => {
      // An import undo took the place away after the check above it.
      if (
        err instanceof pg.DatabaseError &&
        err.message === "approval_rule_place_missing"
      )
        return { error: "invalid", field: "place" };
      throw err;
    });

  const changeRule = (
    actor: string,
    site: string,
    id: string,
    apply: (
      tx: ActorTx,
      rule: Row,
      rules: Row[],
    ) => Promise<ApprovalRulesError | undefined>,
  ) =>
    change(actor, site, async (tx, rules) => {
      const rule = rules.find((r) => r.id === id);
      return rule ? apply(tx, rule, rules) : NOT_FOUND;
    });

  return {
    read: (site: string, held: HeldRoles): Promise<Answer> =>
      viewOf(pool, site, held),

    async setOn(actor: string, site: string, body: unknown): Promise<Answer> {
      const on = (body as { on?: unknown } | null)?.on;
      if (typeof on !== "boolean") return BAD_REQUEST;
      return change(actor, site, async (tx) => {
        const { rows } = await tx.client.query(
          "SELECT 1 FROM site WHERE id = $1 AND approval_rules_on <> $2",
          [site, on],
        );
        if (rows.length > 0)
          await updateRecord(tx, "site", site, { approval_rules_on: on });
        if (!on) await endApprovals(tx, site, "site_off");
        return undefined;
      });
    },

    /**
     * Adds a rule, switched on, at the end of the list or above the rule named.
     * The same add sent again with its `id`, after a lost answer, adds nothing.
     */
    async add(actor: string, site: string, body: unknown): Promise<Answer> {
      const above = aboveIn(body);
      const sent = (body as { id?: unknown } | null)?.id ?? null;
      const newId =
        typeof sent === "string" && UUID.test(sent) ? sent.toLowerCase() : null;
      if (above === undefined || (sent !== null && !newId)) return BAD_REQUEST;
      const read = readApprovalRuleInput(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      return change(actor, site, async (tx, rules) => {
        const earlier =
          newId && (await earlierAdd(tx.client, actor, site, newId));
        if (earlier) {
          if ("error" in earlier) return ID_TAKEN;
          const at = rules.findIndex((r) => r.id === newId);
          if (at < 0) return NOT_FOUND;
          const target = rules.findIndex((r) => r.id === above);
          const same =
            FIELDS.every((field) => earlier[field] === read.rule[field]) &&
            (target < 0 || at < target);
          return same ? undefined : ID_TAKEN;
        }
        const field = await refusedField(tx.client, site, read.rule);
        if (field) return { error: "invalid", field };
        if (above && !rules.some((r) => r.id === above)) return ORDER_CHANGED;
        const { id } = await createRecord<RecordFields>(tx, "approval_rule", {
          ...(newId ? { id: newId } : {}),
          ...read.rule,
          site_id: site,
          position: rules.length + 1,
        });
        if (above) await placeAbove(tx, site, id, above);
        return undefined;
      });
    },

    /**
     * Saves the whole rule over the `version` the person was shown, and moves
     * it above the rule named, if any: both happen or neither does.
     */
    async save(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = (body as { version?: unknown } | null)?.version;
      const above = aboveIn(body);
      if (!Number.isInteger(version) || above === undefined) return BAD_REQUEST;
      const read = readApprovalRuleInput(body);
      if ("field" in read) return { error: "invalid", field: read.field };
      return changeRule(actor, site, id, async (tx, rule, rules) => {
        const changes = Object.fromEntries(
          FIELDS.filter((field) => read.rule[field] !== rule[field]).map(
            (field) => [field, read.rule[field]],
          ),
        );
        const edited = Object.keys(changes).length > 0;
        if (edited) {
          const clash = await overwritten(tx.client, rule, version as number);
          if (clash) return clash;
          const field = await refusedField(tx.client, site, read.rule);
          if (field) return { error: "invalid", field };
        }
        if (above && !rules.some((r) => r.id === above)) return ORDER_CHANGED;
        if (edited) await updateRecord(tx, "approval_rule", id, changes);
        if (above) await placeAbove(tx, site, id, above);
        return undefined;
      });
    },

    async setEnabled(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const enabled = (body as { enabled?: unknown } | null)?.enabled;
      if (typeof enabled !== "boolean") return BAD_REQUEST;
      return changeRule(actor, site, id, async (tx, rule) => {
        if (rule.enabled !== enabled)
          await updateRecord(tx, "approval_rule", id, { enabled });
        if (!enabled) await endApprovals(tx, site, "rule_off", id);
        return undefined;
      });
    },

    /** Soft-deleted, so a decision made under it can always name it. */
    remove: (actor: string, site: string, id: string): Promise<Answer> =>
      changeRule(actor, site, id, async (tx, rule, rules) => {
        await removeRecord(tx, "approval_rule", id);
        await place(
          tx,
          rules.filter((r) => r !== rule),
        );
        await endApprovals(tx, site, "rule_removed", id);
        return undefined;
      }),

    /** Puts the list in the order `to`, if it is still in the order `from`. */
    async reorder(actor: string, site: string, body: unknown): Promise<Answer> {
      const { from, to } = (body ?? {}) as { from?: unknown; to?: unknown };
      const ids = (value: unknown): value is string[] =>
        Array.isArray(value) && value.every((id) => typeof id === "string");
      if (!ids(from) || !ids(to) || !sameIds([...from].sort(), [...to].sort()))
        return BAD_REQUEST;
      return change(actor, site, async (tx, rules) => {
        const now = rules.map((r) => r.id);
        if (!sameIds(now, from)) return ORDER_CHANGED;
        await place(
          tx,
          to.flatMap((id) => rules.filter((r) => r.id === id)),
        );
        return undefined;
      });
    },
  };
}
