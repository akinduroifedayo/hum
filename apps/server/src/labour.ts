import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { currentLocale } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type CategoryCorrection,
  dayIn,
  defaultLabourSetting,
  type LabourRateInput,
  type LabourSetting,
  type LabourSettingError,
  type LabourSettingInput,
  labourAccess,
  parseLabourSetting,
  type RateSource,
  savedTimeCategories,
  type TimeCostRow,
  timeSheet,
  type WorkOrderLabour,
  workOrderLabour,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  rolesOnWorkOrder,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import {
  holdsOf,
  restoreUneditedNames,
  setEditedStarterNames,
  timeOf,
} from "./work-order-time.ts";

// Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8): the
// site's rates and time categories, a work order's labour, and a
// Supervisor's category correction. Every read that carries labour money
// goes through `labourAccess` (rule 7).

type Db = Pool | PoolClient;

/** Refusals the database names (0053). */
const LABOUR_REFUSALS = [
  "labour_rate_backdated",
  "labour_rate_person_invalid",
  "labour_rate_role_refused",
  "time_category_kept",
  "time_category_changed",
  "time_category_unchanged",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
] as const;
type LabourRefusal = (typeof LABOUR_REFUSALS)[number];

export type LabourError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "labour_changed" }
  | { error: LabourRefusal }
  | LabourSettingError;

function refusalOf(err: unknown): { error: LabourRefusal } | null {
  if (!(err instanceof Error)) return null;
  const name = err.message as LabourRefusal;
  return LABOUR_REFUSALS.includes(name) ? { error: name } : null;
}

/** A site's labour setting now: its row, or the defaults. */
export async function readLabourSetting(
  db: Db,
  siteId: string,
): Promise<LabourSetting> {
  const res = await db.query(
    `SELECT labour_cost_open, categories, name_keys, version
     FROM site_labour_setting WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return { ...defaultLabourSetting };
  const setting = parseLabourSetting(res.rows[0]);
  if (!setting) throw new Error("site_labour_setting row does not read");
  return setting;
}

export interface LabourRate {
  id: string;
  kind: "person" | "site_default" | "guest_default";
  person_id: string | null;
  /** Null ends an earlier rate from that day. */
  rate: string | null;
  from: string;
  set_by_name: string;
  set_at: string;
}

export interface LabourPerson {
  person_id: string;
  name: string;
  guest: boolean;
  /** The rate their time costs today and where it comes from. */
  rate: string;
  source: RateSource;
}

/** What an Admin's (or a Manager's) labour page reads. */
export interface SiteLabour {
  currency: string;
  time_zone: string;
  setting: LabourSetting;
  people: LabourPerson[];
  /** Every rate set at the site, newest first, the future ones included. */
  rates: LabourRate[];
  /** Admins only: whether they may change rates and categories. */
  may_edit: boolean;
}

export interface LabourService {
  /** The categories a person picks from when they stop or add time. */
  categories(
    personId: string,
    siteId: string,
  ): Promise<LabourSetting | LabourError>;
  site(personId: string, siteId: string): Promise<SiteLabour | LabourError>;
  saveSetting(
    personId: string,
    siteId: string,
    input: LabourSettingInput,
  ): Promise<SiteLabour | LabourError>;
  setRate(
    personId: string,
    siteId: string,
    input: LabourRateInput,
  ): Promise<SiteLabour | LabourError>;
  workOrder(
    personId: string,
    workOrderId: string,
  ): Promise<WorkOrderLabour | LabourError>;
  correct(
    personId: string,
    timeId: string,
    input: CategoryCorrection,
  ): Promise<WorkOrderLabour | LabourError>;
}

interface SiteRow {
  currency: string;
  time_zone: string;
}

async function visibleSite(
  db: Db,
  personId: string,
  siteId: string,
): Promise<SiteRow | null> {
  const res = await db.query<SiteRow>(
    `SELECT s.currency, s.time_zone FROM site s
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0] ?? null;
}

async function siteLabour(
  db: Db,
  siteId: string,
  site: SiteRow,
  held: HeldRoles,
): Promise<SiteLabour> {
  const people = await db.query<{
    person_id: string;
    name: string;
    guest: boolean;
    rate: string;
    source: RateSource;
  }>(
    `SELECT p.id AS person_id, p.name, w.guest, r.rate::text AS rate, r.source
     FROM (SELECT m.person_id::uuid AS id, false AS guest FROM site_member m
           WHERE m.site_id = $1 AND m.deleted_at IS NULL AND cardinality(m.roles) > 0
           UNION
           SELECT g.person_id, true FROM site_guest g
           WHERE g.site_id = $1 AND g.deleted_at IS NULL) w
     JOIN person p ON p.id = w.id AND p.deleted_at IS NULL
     CROSS JOIN LATERAL hum_labour_rate_at($1, p.id, clock_timestamp()) r
     ORDER BY p.name, p.id`,
    [siteId],
  );
  const rates = await db.query<{
    id: string;
    kind: LabourRate["kind"];
    person_id: string | null;
    rate: string | null;
    from: string;
    set_by_name: string;
    set_at: Date;
  }>(
    `SELECT id, kind, person_id, rate::text AS rate,
            effective_from::text AS "from", set_by_name, created_at AS set_at
     FROM labour_rate WHERE site_id = $1
     ORDER BY effective_from DESC, sync_seq DESC`,
    [siteId],
  );
  return {
    currency: site.currency,
    time_zone: site.time_zone,
    setting: await readLabourSetting(db, siteId),
    people: people.rows,
    rates: rates.rows.map((r) => ({ ...r, set_at: r.set_at.toISOString() })),
    may_edit: mayDo(held, "setLabourRates"),
  };
}

async function costRows(db: Db, workOrderId: string): Promise<TimeCostRow[]> {
  const res = await db.query<
    Omit<TimeCostRow, "worked_at" | "created_at"> & {
      worked_at: Date;
      created_at: Date;
    }
  >(
    `SELECT id, time_id, kind, worked_at, rate::text AS rate, rate_source,
            category_key, multiplier::text AS multiplier, replaces_id, reason,
            actor_name, created_by, created_at
     FROM work_order_time_cost WHERE work_order_id = $1
     ORDER BY created_at, id`,
    [workOrderId],
  );
  return res.rows.map((r) => ({
    ...r,
    worked_at: r.worked_at.toISOString(),
    created_at: r.created_at.toISOString(),
  }));
}

/** A work order's labour as `personId` may see it (rule 7), or null when they can't. */
async function labourOf(
  db: Db,
  personId: string,
  workOrderId: string,
): Promise<WorkOrderLabour | null> {
  const found = await db.query<{ site_id: string; currency: string }>(
    `SELECT w.site_id, s.currency FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}`,
    [personId, workOrderId],
  );
  const order = found.rows[0];
  if (!order) return null;
  const held = await rolesOnWorkOrder(db, personId, {
    id: workOrderId,
    site_id: order.site_id,
  });
  if (!mayDo(held, "readSiteRecords")) return null;
  const setting = await readLabourSetting(db, order.site_id);
  const access = labourAccess(
    { roles: heldList(held), guest: held.guest },
    setting.labour_cost_open,
  );
  const sheet = timeSheet(
    await timeOf(db, workOrderId),
    await holdsOf(db, workOrderId),
    new Date().toISOString(),
  );
  // A guest sees no other people on the work (#176).
  if (held.guest)
    sheet.people = sheet.people.filter((p) => p.person_id === personId);
  const names = await db.query<{ id: string; name: string }>(
    "SELECT id, name FROM person WHERE id = ANY($1::uuid[])",
    [sheet.people.map((p) => p.person_id)],
  );
  return workOrderLabour({
    sheet,
    costs: await costRows(db, workOrderId),
    names: new Map(names.rows.map((p) => [p.id, p.name])),
    categories: setting.categories,
    currency: order.currency,
    access,
  });
}

export function createLabourService({ pool }: { pool: Pool }): LabourService {
  /** The site and the person's roles there, when they read it. */
  async function at(personId: string, siteId: string) {
    const site = await visibleSite(pool, personId, siteId);
    if (!site) return null;
    const held = await rolesAt(pool, personId, siteId);
    if (!mayDo(held, "readSiteRecords")) return null;
    return { site, held };
  }

  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T | LabourError>,
  ): Promise<T | LabourError> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refused = refusalOf(err);
      if (refused) return refused;
      // Two saves at once: the first to reach Hum stands.
      const { code, constraint } = err as {
        code?: string;
        constraint?: string;
      };
      if (code === "23505" && constraint === "work_order_time_cost_replaces")
        return { error: "time_category_changed" };
      if (code === "23505" && constraint === "site_labour_setting_once")
        return { error: "labour_changed" };
      throw err;
    }
  }

  return {
    async categories(personId, siteId) {
      if (!(await at(personId, siteId))) return { error: "not_found" };
      return readLabourSetting(pool, siteId);
    },

    async site(personId, siteId) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, ["seeLabourCost", "setLabourRates"]))
        return { error: "role_refused" };
      return siteLabour(pool, siteId, found.site, found.held);
    },

    async saveSetting(personId, siteId, input) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, "setLabourRates"))
        return { error: "role_refused" };
      return write(personId, async (tx) => {
        const row = await tx.client.query<{ id: string; version: number }>(
          `SELECT id, version FROM site_labour_setting
           WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [siteId],
        );
        const existing = row.rows[0];
        if ((existing?.version ?? 0) !== input.version)
          return { error: "labour_changed" };
        const before = await readLabourSetting(tx.client, siteId);
        const saved = savedTimeCategories(before.categories, input.categories, {
          by: tx.actor,
          at: new Date().toISOString(),
          newKey: () => `c-${randomUUID().slice(0, 8)}`,
        });
        if ("error" in saved) return saved;
        if (currentLocale() !== "en") {
          await forReader("en", async () => {
            const canonical = await readLabourSetting(tx.client, siteId);
            await setEditedStarterNames(
              tx,
              restoreUneditedNames(
                saved,
                before.categories,
                canonical.categories,
              ),
            );
          });
        }
        await actAs(tx, found.held, "setLabourRates");
        const fields = {
          labour_cost_open: input.labour_cost_open,
          categories: JSON.stringify(saved),
        };
        if (existing)
          await updateRecord(tx, "site_labour_setting", existing.id, fields);
        else
          await createRecord(tx, "site_labour_setting", {
            site_id: siteId,
            ...fields,
          });
        return siteLabour(tx.client, siteId, found.site, found.held);
      });
    },

    async setRate(personId, siteId, input) {
      const found = await at(personId, siteId);
      if (!found) return { error: "not_found" };
      if (!mayDo(found.held, "setLabourRates"))
        return { error: "role_refused" };
      // Rule 1: from today in the site's time zone, never earlier.
      if (input.from < dayIn(found.site.time_zone, new Date()))
        return { error: "labour_rate_backdated" };
      return write(personId, async (tx) => {
        await actAs(tx, found.held, "setLabourRates");
        await tx.client.query(
          `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            siteId,
            input.target.kind,
            input.target.kind === "person" ? input.target.person_id : null,
            input.rate,
            input.from,
          ],
        );
        return siteLabour(tx.client, siteId, found.site, found.held);
      });
    },

    async workOrder(personId, workOrderId) {
      return (
        (await labourOf(pool, personId, workOrderId)) ?? { error: "not_found" }
      );
    },

    async correct(personId, timeId, input) {
      const found = await pool.query<{
        site_id: string;
        work_order_id: string;
        time_id: string;
      }>(
        `SELECT c.site_id, c.work_order_id, c.time_id
         FROM work_order_time_cost c JOIN site s ON s.id = c.site_id
         WHERE c.id = $2 AND ${siteVisibleTo("$1")}`,
        [personId, input.replaces],
      );
      const cost = found.rows[0];
      if (!cost || cost.time_id !== timeId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, cost.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      if (!mayDo(held, "correctTimeCategory")) return { error: "role_refused" };
      return write(personId, async (tx) => {
        // The work order's lock keeps a correction apart from new time on it.
        await tx.client.query(
          "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
          [cost.work_order_id],
        );
        await actAs(tx, held, "correctTimeCategory");
        await tx.client.query(
          `INSERT INTO work_order_time_cost (time_id, kind, replaces_id, category_key, reason)
           VALUES ($1, 'corrected', $2, $3, $4)`,
          [timeId, input.replaces, input.category, input.reason],
        );
        const labour = await labourOf(tx.client, personId, cost.work_order_id);
        if (!labour) throw new Error("corrected work order does not read");
        return labour;
      });
    },
  };
}
