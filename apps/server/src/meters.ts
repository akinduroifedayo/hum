import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  type Action,
  type LateReason,
  type LaterWrite,
  type MeterCheck,
  type MeterFlag,
  type MeterPmPlan,
  meterCheck,
  type PmAssetState,
  pmShownState,
  type ReadingProgram,
  type ReadingSource,
  type Role,
  recentConfirmed,
} from "@hum/session";
import type { Pool } from "pg";
import { actAs, heldList, mayDo, rolesAt, rolesOnWorkOrder } from "./access.ts";
import { asSystem } from "./close-out.ts";
import { emitEvent } from "./events.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";
import { lockMeterForPms, lockPmOrdersOnMeter, settleMeterPms } from "./pms.ts";
import { checkpointAssetsOf } from "./route-checkpoints.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(x: unknown): x is string {
  return typeof x === "string" && UUID.test(x);
}
function object(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}
function number(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}
function validText(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    value.trim().length > 0 &&
    value.trim().length <= max
  );
}
function date(x: unknown) {
  return typeof x === "string" &&
    /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(x) &&
    Number.isFinite(Date.parse(x))
    ? new Date(x)
    : null;
}
const invalid = { error: "meter_input_invalid" } as const;
const denied = { error: "role_refused" } as const;
const missing = { error: "not_found" } as const;

interface RecordReading {
  kind: "record";
  id: string;
  meter_id: string;
  work_order_id: string | null;
  source: ReadingSource;
  value: number;
  recorded_at: Date;
}

/** The value and time an agent or integration sends (#1472). Hum sets the source and the author. */
export function parseProgramReading(
  meterId: string,
  fields: Record<string, unknown>,
): Pick<RecordReading, "meter_id" | "value" | "recorded_at"> | null {
  const { value, recorded_at, ...rest } = fields;
  const at = date(recorded_at);
  if (!id(meterId) || !number(value) || !at || Object.keys(rest).length > 0)
    return null;
  return { meter_id: meterId.toLowerCase(), value, recorded_at: at };
}

/** The agent or integration whose reading a person confirmed (#1472). */
export interface ReadingAuthor {
  id: string;
  role: Role;
  company: boolean;
}

export function parseMeterReading(
  readingId: unknown,
  fields: unknown,
  madeAt: Date | null,
): RecordReading | null {
  if (
    !object(fields) ||
    !id(readingId) ||
    !id(fields.meter_id) ||
    !number(fields.value)
  )
    return null;
  const { source, work_order_id } = fields;
  if (
    source !== "typed" &&
    source !== "scanned" &&
    source !== "route_checkpoint" &&
    source !== "sensor"
  )
    return null;
  if (work_order_id != null && !id(work_order_id)) return null;
  const at =
    fields.recorded_at === undefined ? madeAt : date(fields.recorded_at);
  return (
    at && {
      kind: "record",
      id: readingId.toLowerCase(),
      meter_id: fields.meter_id.toLowerCase(),
      work_order_id: work_order_id?.toLowerCase() ?? null,
      source,
      value: fields.value,
      recorded_at: at,
    }
  );
}

type Decision =
  | { kind: "confirm"; reading_id: string }
  | { kind: "void"; reading_id: string; reason: string }
  | {
      kind: "rollover" | "replacement";
      old_final: number;
      new_start: number;
      effective_at: Date;
      reading_id: string | null;
    };

function parseDecision(fields: unknown): Decision | null {
  if (!object(fields)) return null;
  const { kind, reading_id, reason, old_final, new_start, effective_at } =
    fields;
  if (kind === "confirm" && id(reading_id))
    return { kind, reading_id: reading_id.toLowerCase() };
  if (kind === "void" && id(reading_id) && validText(reason, 500))
    return {
      kind,
      reading_id: reading_id.toLowerCase(),
      reason: reason.trim(),
    };
  const at = date(effective_at);
  if (
    (kind === "rollover" || kind === "replacement") &&
    number(old_final) &&
    old_final >= 0 &&
    number(new_start) &&
    new_start >= 0 &&
    at &&
    (reading_id == null || id(reading_id))
  )
    return {
      kind,
      old_final,
      new_start,
      effective_at: at,
      reading_id: reading_id?.toLowerCase() ?? null,
    };
  return null;
}

async function lockMeter(
  tx: ActorTx,
  site: string,
  meterId: string,
  shared = false,
) {
  // i18n-ignore: PostgreSQL row lock modes
  const lock = shared ? "SHARE" : "NO KEY UPDATE";
  const { rows } = await tx.client.query<Meter>(
    `SELECT m.id,m.site_id,m.asset_id,m.name,m.unit,m.kind,m.flag_multiple,m.created_at
     FROM meter m JOIN site s ON s.id=m.site_id JOIN person p ON p.organisation_id=s.organisation_id
     WHERE p.id=$1 AND m.site_id=$2 AND m.id=$3 AND m.deleted_at IS NULL AND s.deleted_at IS NULL
     FOR ${lock} OF m`,
    [tx.actor, site, meterId],
  );
  return rows[0];
}

/**
 * Only the ended-session intake calls the held path, after validating the
 * token and change generation. With an `author`, `tx.actor` is the person
 * confirming a program's proposal: their role is the one checked, and the
 * reading and all it causes are the program's.
 */
export async function recordMeterReading(
  tx: ActorTx,
  site: string,
  given: RecordReading,
  heldForReview = false,
  assetId?: string,
  now = new Date(),
  author?: ReadingAuthor,
): Promise<
  | { id: string; created: boolean; flag: MeterFlag | null }
  | { error: "role_refused" | "not_found" | "id_taken" }
> {
  let input = given;
  // A counted reading can move a PM work order: those orders before the meter.
  if (!heldForReview) await lockPmOrdersOnMeter(tx, site, given.meter_id);
  let held = await rolesAt(tx.client, tx.actor, site);
  let orderAssets: string[] | null = null;
  // Sync checks lateness under the order lock. HTTP takes the locks in the same order.
  const workOrderId = input.work_order_id;
  if (workOrderId) {
    const { rows } = await tx.client.query<{
      work_type: string;
      asset_id: string | null;
      assigned: boolean;
    }>(
      `SELECT w.work_type,w.asset_id,w.assignee_ids ? $3::text AS assigned
       FROM work_order w JOIN site s ON s.id=w.site_id JOIN person p ON p.organisation_id=s.organisation_id
       WHERE w.site_id=$1 AND w.id=$2 AND p.id::text=$3 AND w.deleted_at IS NULL AND s.deleted_at IS NULL FOR SHARE OF w`,
      [site, workOrderId, tx.actor],
    );
    const order = rows[0];
    if (!order) return missing;
    orderAssets = order.asset_id
      ? [order.asset_id]
      : await checkpointAssetsOf(tx, workOrderId);
    if (orderAssets.length === 0) return missing;
    // A reading on a route's work order is taken at one of its checkpoints (#522).
    if (!order.asset_id) input = { ...input, source: "route_checkpoint" };
    if (heldForReview) {
      if (order.work_type !== "preventive" || !order.assigned) return denied;
      const guest = await tx.client.query(
        "SELECT 1 FROM site_guest g JOIN login l ON l.person_id=g.person_id WHERE g.site_id=$1 AND g.person_id=$2 AND l.kind='guest' AND g.deleted_at IS NULL AND l.deleted_at IS NULL",
        [site, tx.actor],
      );
      if (!guest.rowCount) return denied;
    } else {
      held = await rolesOnWorkOrder(tx.client, tx.actor, {
        site_id: site,
        id: workOrderId,
      });
      if (held.guest && order.work_type !== "preventive") return denied;
    }
  } else if (heldForReview) return denied;
  if (!heldForReview && !held.guest && !mayDo(held, "recordMeterReading"))
    return denied;
  const meter = heldForReview
    ? await lockMeter(tx, site, input.meter_id)
    : await lockMeterForPms(tx, site, input.meter_id, () =>
        lockMeter(tx, site, input.meter_id),
      );
  if (
    !meter ||
    (orderAssets && !orderAssets.includes(meter.asset_id)) ||
    (assetId && assetId !== meter.asset_id)
  )
    return missing;
  if (!author)
    await actAs(tx, held, "recordMeterReading", {
      siteId: site,
      madeAt: input.recorded_at,
    });
  const history = await readMeterHistory(tx.client, meter, input.recorded_at);
  const previous = history.readings.find((r) => r.id === input.id);
  if (previous) {
    if (
      previous.created_by !== (author?.id ?? tx.actor) ||
      previous.work_order_id !== input.work_order_id ||
      previous.source !== input.source ||
      previous.value !== input.value ||
      +previous.recorded_at !== +input.recorded_at
    )
      return { error: "id_taken" } as const;
    return { id: input.id, created: false, flag: previous.flag };
  }
  const check = heldForReview
    ? null
    : meterCheck(meter, history.confirmed, input.value, input.recorded_at);
  const flag = check?.flag ?? null;
  const save = async (by: ActorTx) => {
    const saved = await insertReading(by, site, meter, input, {
      check,
      held: heldForReview,
    });
    if (saved && !flag && !heldForReview)
      await settleMeterPms(by, site, meter.id, now);
    return saved;
  };
  const saved = author
    ? await asSystem(
        tx,
        "program_reading",
        [author.id, author.role, String(author.company)],
        save,
      )
    : await save(tx);
  if (!saved) return { error: "id_taken" } as const;
  return { id: input.id, created: true, flag };
}

/**
 * Saves a reading and its events; false when its id is taken. A held one tells
 * nothing until `appendDecision` releases it (Event rule 2), and keeps in
 * `recorded_owed` that it is still to be told of, unless the change is quiet.
 */
async function insertReading(
  tx: ActorTx,
  site: string,
  meter: Meter,
  input: RecordReading,
  { check, held }: { check: MeterCheck | null; held: boolean },
): Promise<boolean> {
  const flag = check?.flag ?? null;
  const result = await tx.client.query(
    `INSERT INTO meter_reading(id,site_id,meter_id,work_order_id,value,source,recorded_at,flag,held,flag_multiple,flag_rate,recorded_owed)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CASE WHEN $9 AND NOT hum_is_quiet() THEN true END) ON CONFLICT(id) DO NOTHING`,
    [
      input.id,
      site,
      meter.id,
      input.work_order_id,
      input.value,
      input.source,
      input.recorded_at,
      flag,
      held,
      ...flagBasis(meter, check),
    ],
  );
  if (!result.rowCount) return false;
  if (held) return true;
  for (const kind of [
    "meter_reading_recorded",
    // A reading Hum doesn't flag is confirmed as it is saved.
    flag ? "meter_reading_flagged" : "meter_reading_confirmed",
  ] as const)
    await emitEvent(tx, { kind, siteId: site, recordId: input.id });
  return true;
}

/**
 * Tells that a held reading is recorded, now that it is accepted, when its row
 * says that is owed. One held before 0232 doesn't say, and may have been told
 * of by an older Hum, so it isn't told of here. The caller holds the meter's
 * lock and has just written the reading's only release, which settles it.
 */
async function tellReleased(tx: ActorTx, site: string, readingId: string) {
  const owed = await tx.client.query(
    "SELECT 1 FROM meter_reading WHERE site_id = $1 AND id = $2 AND recorded_owed",
    [site, readingId],
  );
  if (!owed.rowCount) return;
  await emitEvent(tx, {
    kind: "meter_reading_recorded",
    siteId: site,
    recordId: readingId,
    only: true,
    changed: [
      {
        table: "meter_reading",
        id: readingId,
        whole: true,
        omit: ["held", "recorded_owed"],
      },
    ],
  });
}

/** The agent or integration each API reading came from, and who confirmed it (#1472). */
async function readingPrograms(
  tx: ActorTx,
  readings: readonly { id: string; source: string }[],
): Promise<Map<string, ReadingProgram>> {
  const { rows } = await tx.client.query<
    Omit<ReadingProgram, "accepted"> & {
      reading_id: string;
      accepted: ReadingProgram["accepted"];
    }
  >(
    `SELECT r.id AS reading_id, a.id, n.name, a.kind,
       CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('by_name', d.name, 'edited', EXISTS (
         SELECT 1 FROM jsonb_each_text(p.decision -> 'outcomes') o WHERE o.value <> 'unchanged')) END AS accepted
     FROM meter_reading r
     JOIN agent a ON a.id::text = r.created_by
     JOIN person n ON n.id = a.id
     LEFT JOIN agent_proposal p ON p.id = r.id AND p.status = 'confirmed'
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE r.id = ANY($1::uuid[])`,
    [readings.filter((r) => r.source === "api").map((r) => r.id)],
  );
  return new Map(
    rows.map(({ reading_id, ...program }) => [reading_id, program]),
  );
}

function flagBasis(meter: Meter, check: MeterCheck | null) {
  return check ? [meter.flag_multiple, check.rate] : [null, null];
}

async function appendDecision(
  tx: ActorTx,
  meter: Meter,
  d:
    | Decision
    | { kind: "release"; reading_id: string; check: MeterCheck | null },
) {
  const reset = "old_final" in d;
  const check = d.kind === "release" ? d.check : null;
  const decision = await tx.client.query<{ id: string }>(
    `INSERT INTO meter_decision(site_id,meter_id,kind,reading_id,reason,effective_at,old_final,new_start,flag,flag_multiple,flag_rate)
     VALUES($1,$2,$3,$4,$5,coalesce($6::timestamptz,clock_timestamp()),$7,$8,$9,$10,$11) RETURNING id`,
    [
      meter.site_id,
      meter.id,
      d.kind,
      d.reading_id,
      d.kind === "void" ? d.reason : null,
      reset ? d.effective_at : null,
      reset ? d.old_final : null,
      reset ? d.new_start : null,
      check?.flag ?? null,
      ...flagBasis(meter, check),
    ],
  );
  if (d.kind === "release") await tellReleased(tx, meter.site_id, d.reading_id);
  if (d.reading_id)
    await emitEvent(tx, {
      siteId: meter.site_id,
      recordId: d.reading_id,
      kind:
        d.kind === "void"
          ? "meter_reading_voided"
          : check
            ? "meter_reading_flagged"
            : "meter_reading_confirmed",
      changed: decision.rows.map(({ id }) => ({ table: "meter_decision", id })),
    });
}

/** Finalize the original Supervisor review after its Undo period, in that same transaction. */
export async function settleLateReading(
  tx: ActorTx,
  site: string,
  readingId: string,
  reason: string | null,
  now = new Date(),
) {
  const { rows } = await tx.client.query<{ meter_id: string }>(
    "SELECT meter_id FROM meter_reading WHERE site_id=$1 AND id=$2",
    [site, readingId],
  );
  const meterId = rows[0]?.meter_id;
  const meter =
    meterId &&
    (await lockMeterForPms(tx, site, meterId, () =>
      lockMeter(tx, site, meterId),
    ));
  if (!meter) return false;
  const h = await readMeterHistory(tx.client, meter, now);
  const r = h.readings.find((r) => r.id === readingId);
  if (!r) return false;
  if (reason) {
    if (r.status !== "void")
      await appendDecision(tx, meter, {
        kind: "void",
        reading_id: r.id,
        reason,
      });
  } else if (r.status === "held") {
    await appendDecision(tx, meter, {
      kind: "release",
      reading_id: r.id,
      check: meterCheck(meter, h.confirmed, r.value, r.recorded_at),
    });
  }
  await settleMeterPms(tx, site, meter.id, now);
  return true;
}

async function pmPlansOn(
  tx: ActorTx,
  site: string,
  meterIds: readonly string[],
): Promise<Map<string, MeterPmPlan[]>> {
  const byMeter = new Map<string, MeterPmPlan[]>();
  if (!meterIds.length) return byMeter;
  const { rows } = await tx.client.query<
    Omit<MeterPmPlan, "state"> & {
      meter_id: string;
      switched_off: boolean;
      asset_state: PmAssetState;
      ended: boolean;
    }
  >(
    `SELECT p.meter_id,p.id,p.code,p.title,p.mode,p.meter_interval,p.next_due_reading,
       p.next_due_on::text,p.switched_off,a.state AS asset_state,
       coalesce((p.schedule->>'ended')::boolean,false) AS ended
     FROM pm p JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id
     WHERE p.site_id=$1 AND p.meter_id=ANY($2::uuid[]) AND p.deleted_at IS NULL
     ORDER BY p.title,p.id`,
    [site, meterIds],
  );
  for (const { meter_id, switched_off, asset_state, ended, ...plan } of rows) {
    const plans = byMeter.get(meter_id) ?? [];
    plans.push({
      ...plan,
      state: pmShownState(switched_off, asset_state, ended),
    });
    byMeter.set(meter_id, plans);
  }
  return byMeter;
}

export function createMetersService(pool: Pool, now = Date.now) {
  async function assetAccess(
    tx: ActorTx,
    site: string,
    asset: string,
    action: Action,
    /** Holds the asset, so an import undo can't take it away before a new meter is saved. */
    hold = false,
  ) {
    // i18n-ignore: PostgreSQL row lock mode
    const lock = hold ? "FOR KEY SHARE OF a" : "";
    const { rowCount } = await tx.client.query(
      `SELECT 1 FROM asset a JOIN site s ON s.id=a.site_id JOIN person p ON p.organisation_id=s.organisation_id
       WHERE a.site_id=$1 AND a.id=$2 AND p.id=$3 AND a.deleted_at IS NULL AND a.undone_at IS NULL AND s.deleted_at IS NULL
       ${lock}`,
      [site, asset, tx.actor],
    );
    if (!rowCount) return missing;
    const held = await rolesAt(tx.client, tx.actor, site);
    return mayDo(held, action) ? { held } : denied;
  }
  return {
    list: (person: string, site: string, asset: string) =>
      withActor(pool, person, async (tx) => {
        const access = await assetAccess(tx, site, asset, "readSiteRecords");
        if ("error" in access) return access;
        const { rows } = await tx.client.query<Meter>(
          `SELECT id,site_id,asset_id,name,unit,kind,flag_multiple,created_at FROM meter WHERE site_id=$1 AND asset_id=$2 AND deleted_at IS NULL ORDER BY id FOR SHARE`,
          [site, asset],
        );
        const byMeter = await pmPlansOn(
          tx,
          site,
          rows.map((meter) => meter.id),
        );
        const meters = [];
        for (const meter of rows) {
          const at = new Date();
          const h = await readMeterHistory(tx.client, meter, at);
          meters.push({
            ...meter,
            last_confirmed: h.last_confirmed,
            recent_confirmed: recentConfirmed(h.confirmed, at),
            average_per_day: h.average_per_day,
            no_forecast: h.no_forecast,
            flagged: h.readings.filter((r) => r.status === "flagged").length,
            has_readings: h.readings.length > 0,
            pm_plans: byMeter.get(meter.id) ?? [],
          });
        }
        return { meters };
      }),
    /** `reads`: the later kinds of write the client can read (`AGENT_WRITES_HEADER`). */
    detail: (
      person: string,
      site: string,
      meterId: string,
      reads: readonly LaterWrite[] = [],
    ) =>
      withActor(pool, person, async (tx) => {
        const meter = await lockMeter(tx, site, meterId, true);
        if (!meter) return missing;
        if (!mayDo(await rolesAt(tx.client, person, site), "readSiteRecords"))
          return denied;
        const history = {
          ...(await readMeterHistory(tx.client, meter, new Date(now()))),
          pm_plans: (await pmPlansOn(tx, site, [meter.id])).get(meter.id) ?? [],
        };
        if (!history.readings.length) return { ...history, readings: [] };
        const { rows } = await tx.client.query<{
          record_id: string;
          late_reason: LateReason;
        }>(
          `SELECT DISTINCT ON (record_id) record_id,late_reason FROM sync_conflict
           WHERE site_id=$1 AND table_name='meter_reading' AND route='review_queue'
             AND deleted_at IS NULL AND record_id=ANY($2::uuid[])
           ORDER BY record_id,sync_seq DESC`,
          [site, history.readings.map((reading) => reading.id)],
        );
        const late = new Map(
          rows.map((row) => [row.record_id, row.late_reason]),
        );
        const programs = await readingPrograms(tx, history.readings);
        // A client that can't read the source `api` shows nothing at all, so it gets the nearest it can.
        const api = reads.includes("meter_reading") ? "api" : "sensor";
        return {
          ...history,
          readings: history.readings.map((reading) => ({
            ...reading,
            source: reading.source === "api" ? api : reading.source,
            program: programs.get(reading.id) ?? null,
            late_reason: late.get(reading.id) ?? null,
          })),
        };
      }),
    save: (
      person: string,
      site: string,
      target: string,
      create: boolean,
      body: unknown,
    ) =>
      withActor(pool, person, async (tx) => {
        if (
          !object(body) ||
          Object.keys(body).some(
            (k) =>
              !["name", "unit", "kind", "flag_multiple"].includes(k) &&
              !(create && k === "starting_reading"),
          )
        )
          return invalid;
        const meter = create ? undefined : await lockMeter(tx, site, target);
        if (!create && !meter) return missing;
        const asset = meter?.asset_id ?? target;
        const access = await assetAccess(
          tx,
          site,
          asset,
          "editAssetsAndLocations",
          create,
        );
        if ("error" in access) return access;
        if ("flag_multiple" in body && !heldList(access.held).includes("Admin"))
          return denied;
        const name = body.name === undefined ? meter?.name : body.name;
        const kind = body.kind === undefined ? meter?.kind : body.kind;
        const unit =
          body.unit === undefined
            ? kind === "hours"
              ? "hr"
              : meter?.unit
            : body.unit;
        const multiple =
          body.flag_multiple === undefined
            ? (meter?.flag_multiple ?? 3)
            : body.flag_multiple;
        if (
          !validText(name, 160) ||
          (kind !== "hours" && kind !== "counter") ||
          !validText(unit, 32) ||
          (kind === "hours" && unit.trim() !== "hr") ||
          !number(multiple) ||
          multiple <= 0
        )
          return invalid;
        if (meter && (meter.kind !== kind || meter.unit !== unit.trim())) {
          const any = await tx.client.query(
            "SELECT 1 FROM meter_reading WHERE site_id=$1 AND meter_id=$2 UNION ALL SELECT 1 FROM meter_decision WHERE site_id=$1 AND meter_id=$2 LIMIT 1",
            [site, meter.id],
          );
          if (any.rowCount) return { error: "meter_unit_locked" } as const;
        }
        const acting =
          "flag_multiple" in body
            ? {
                site: access.held.site.filter((r) => r === "Admin"),
                company:
                  access.held.company === "Admin" ? access.held.company : null,
              }
            : access.held;
        await actAs(tx, acting, "editAssetsAndLocations");
        // A starting value is a reading too. It carries its own actor, source, time and role check.
        const meterId = meter?.id ?? randomUUID();
        let start: RecordReading | null = null;
        if ("starting_reading" in body) {
          const raw = body.starting_reading;
          if (!object(raw) || raw.work_order_id != null) return invalid;
          start = parseMeterReading(
            raw.id,
            { ...raw, meter_id: meterId },
            null,
          );
          if (!start) return invalid;
          if (!mayDo(access.held, "recordMeterReading")) return denied;
          await tx.client.query("SAVEPOINT add_meter");
        }
        const changes = {
          name: name.trim(),
          kind,
          unit: unit.trim(),
          flag_multiple: multiple,
        };
        const row = meter
          ? await updateRecord(tx, "meter", meter.id, changes)
          : await createRecord(tx, "meter", {
              site_id: site,
              asset_id: asset,
              id: meterId,
              ...changes,
            });
        if (start) {
          const result = await recordMeterReading(
            tx,
            site,
            start,
            false,
            undefined,
            new Date(now()),
          );
          if ("error" in result) {
            await tx.client.query("ROLLBACK TO SAVEPOINT add_meter");
            return result;
          }
        }
        return { meter: row };
      }),
    record: (person: string, site: string, meterId: string, body: unknown) =>
      withActor(pool, person, async (tx) => {
        if (!object(body)) return invalid;
        const input = parseMeterReading(
          body.id,
          { ...body, meter_id: meterId },
          null,
        );
        return input
          ? recordMeterReading(
              tx,
              site,
              input,
              false,
              undefined,
              new Date(now()),
            )
          : invalid;
      }),
    recordAsset: (person: string, site: string, asset: string, body: unknown) =>
      withActor(pool, person, async (tx) => {
        if (
          !object(body) ||
          !Array.isArray(body.readings) ||
          !body.readings.length
        )
          return invalid;
        const access = await assetAccess(tx, site, asset, "recordMeterReading");
        if ("error" in access) return access;
        const inputs: RecordReading[] = [];
        for (const fields of body.readings) {
          const input =
            object(fields) && parseMeterReading(fields.id, fields, null);
          if (!input || input.work_order_id) return invalid;
          inputs.push(input);
        }
        if (
          new Set(inputs.map((input) => input.meter_id)).size !== inputs.length
        )
          return invalid;
        // All dials on the form save together. Concurrent forms take meter locks in the same order.
        inputs.sort((a, b) => a.meter_id.localeCompare(b.meter_id));
        // Every meter's PM work orders before the first meter lock.
        for (const input of inputs)
          await lockPmOrdersOnMeter(tx, site, input.meter_id);
        await tx.client.query("SAVEPOINT record_meters");
        for (const input of inputs) {
          const result = await recordMeterReading(
            tx,
            site,
            input,
            false,
            asset,
            new Date(now()),
          );
          if ("error" in result) {
            await tx.client.query("ROLLBACK TO SAVEPOINT record_meters");
            return result;
          }
        }
        return { reading_ids: inputs.map((input) => input.id) };
      }),
    decide: (person: string, site: string, meterId: string, body: unknown) =>
      withActor(pool, person, async (tx) => {
        const d = parseDecision(body);
        if (!d) return invalid;
        const meter = await lockMeterForPms(tx, site, meterId, () =>
          lockMeter(tx, site, meterId),
        );
        if (!meter) return missing;
        const held = await rolesAt(tx.client, person, site);
        if (!mayDo(held, "manageMeterReadings")) return denied;
        const clock = new Date(now());
        const h = await readMeterHistory(tx.client, meter, clock);
        const r = h.readings.find((r) => r.id === d.reading_id);
        if (d.reading_id && !r) return missing;
        if (
          r &&
          (r.status === "held" ||
            r.status === "void" ||
            (d.kind !== "void" && r.status !== "flagged"))
        )
          return { error: "meter_reading_changed" } as const;
        if ("old_final" in d) {
          const last = h.last_confirmed;
          if (
            (last &&
              (+d.effective_at < +last.at || d.old_final < last.value)) ||
            (r && (+r.recorded_at < +d.effective_at || r.value < d.new_start))
          )
            return invalid;
          if (
            h.decisions.some(
              (previous) =>
                (previous.kind === "rollover" ||
                  previous.kind === "replacement") &&
                +previous.effective_at === +d.effective_at,
            )
          )
            return { error: "meter_reading_changed" } as const;
        }
        await actAs(tx, held, "manageMeterReadings");
        await appendDecision(tx, meter, d);
        await settleMeterPms(tx, site, meter.id, clock);
        return { meter_id: meter.id };
      }),
  };
}
