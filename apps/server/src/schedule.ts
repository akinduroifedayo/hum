import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  addDays,
  type CrewInput,
  crewProblem,
  isScheduleRefusal,
  normaliseShift,
  type OtherWork,
  type ScheduleError,
  type ScheduleSetup,
  type ShiftInput,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  shiftProblem,
  siteCrewOf,
  sitePersonOf,
  siteShiftOf,
  type TimeConflict,
  timeConflicts,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";

/**
 * A site's crews and shifts (#157, Sites rule 10). Anyone who reads the
 * site's records reads them; a Planner, Supervisor, Manager or Admin
 * (`editCrewsAndShifts`) adds, changes, archives and restores them. Nothing
 * is removed.
 */
export interface ScheduleService {
  setup(
    personId: string,
    siteId: string,
  ): Promise<ScheduleSetup | ScheduleError>;
  createShift(
    personId: string,
    siteId: string,
    input: ShiftInput,
  ): Promise<SiteShift | ScheduleError>;
  updateShift(
    personId: string,
    siteId: string,
    id: string,
    change: ShiftChange,
  ): Promise<SiteShift | ScheduleError>;
  createCrew(
    personId: string,
    siteId: string,
    input: CrewInput,
  ): Promise<SiteCrew | ScheduleError>;
  updateCrew(
    personId: string,
    siteId: string,
    id: string,
    change: CrewChange,
  ): Promise<SiteCrew | ScheduleError>;
}

interface Versioned {
  version: number;
  archived?: boolean;
}
export type ShiftChange = Partial<ShiftInput> & Versioned;
export type CrewChange = Partial<CrewInput> & Versioned;

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSON_LISTS = ["member_ids", "lead_ids"];
const NAME_TAKEN = new Set(["site_shift_name_idx", "site_crew_name_idx"]);

async function siteRoles(
  db: Db,
  personId: string,
  siteId: string,
): Promise<HeldRoles | null> {
  const res = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (res.rowCount === 0) return null;
  const held = await rolesAt(db, personId, siteId);
  return mayDo(held, "readSiteRecords") ? held : null;
}

/** The site's crews, archived ones too: work keeps the crew it was given. */
export async function crewsOf(db: Db, siteId: string): Promise<SiteCrew[]> {
  const res = await db.query(
    "SELECT * FROM site_crew WHERE site_id = $1 AND deleted_at IS NULL ORDER BY name",
    [siteId],
  );
  return res.rows.map(siteCrewOf).filter((c): c is SiteCrew => c !== null);
}

export async function shiftsOf(db: Db, siteId: string): Promise<SiteShift[]> {
  const res = await db.query(
    `SELECT t.*, t.effective_on::text AS effective_on FROM site_shift t
     WHERE t.site_id = $1 AND t.deleted_at IS NULL ORDER BY t.start_time, t.name`,
    [siteId],
  );
  return res.rows.map(siteShiftOf).filter((x): x is SiteShift => x !== null);
}

/**
 * Everyone who belongs to the site, with their roles there, and its
 * contractor guests (#176) with none; no emails. A guest is active while
 * they may be given work.
 */
export async function peopleOf(db: Db, siteId: string): Promise<SitePerson[]> {
  const res = await db.query(
    `SELECT * FROM (
       SELECT p.id::text AS id, p.name, m.roles,
              p.access_ended_at IS NULL AND p.deleted_at IS NULL AS active,
              false AS guest
       FROM site_member m JOIN person p ON p.id::text = m.person_id
       WHERE m.site_id = $1 AND m.deleted_at IS NULL
         -- An outside agent is never given work (issue 571).
         AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
       UNION ALL
       SELECT p.id::text, p.name, '{}'::text[],
              hum_site_guest(g.site_id, p.id::text), true
       FROM site_guest g JOIN person p ON p.id = g.person_id
       WHERE g.site_id = $1) people
     ORDER BY name, id`,
    [siteId],
  );
  return res.rows.map(sitePersonOf).filter((x): x is SitePerson => x !== null);
}

/** Unfinished work planned for these days, with the crew it is given to. */
export async function plannedWorkAt(
  db: Db,
  siteId: string,
  from: string,
  to: string,
): Promise<(OtherWork & { scheduled_day: string })[]> {
  const jobs = await db.query<OtherWork & { scheduled_day: string }>(
    `SELECT id, status, lead_id, assignee_ids, crew_id, planned_headcount,
            scheduled_day::text AS scheduled_day, scheduled_shift_id,
            scheduled_start_time, estimated_hours::float8 AS estimated_hours
     FROM work_order
     WHERE site_id = $1 AND deleted_at IS NULL AND undone_at IS NULL
       AND status NOT IN ('complete', 'closed', 'cancelled')
       AND scheduled_day BETWEEN $2 AND $3 ORDER BY id`,
    [siteId, from, to],
  );
  return jobs.rows;
}

/**
 * People on two jobs at once where a job is planned for `from` to `to`
 * (#1704). Work from the days around them counts, since a night shift or a
 * long job runs over.
 */
export async function timeConflictsAt(
  db: Db,
  siteId: string,
  from: string,
  to: string,
): Promise<TimeConflict[]> {
  const site = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [siteId],
  );
  const jobs = await plannedWorkAt(
    db,
    siteId,
    addDays(from, -7),
    addDays(to, 1),
  );
  const within = new Set(
    jobs
      .filter((job) => job.scheduled_day >= from && job.scheduled_day <= to)
      .map((job) => job.id),
  );
  return timeConflicts(
    jobs,
    await shiftsOf(db, siteId),
    site.rows[0]?.time_zone ?? "UTC",
  ).filter((conflict) => conflict.work_order_ids.some((id) => within.has(id)));
}

async function readShift(db: Db, id: string): Promise<SiteShift> {
  const res = await db.query(
    `SELECT t.*, t.effective_on::text AS effective_on FROM site_shift t WHERE t.id = $1`,
    [id],
  );
  const shift = siteShiftOf(res.rows[0]);
  if (!shift) throw new Error("site_shift row does not read as a shift");
  return shift;
}

async function readCrew(db: Db, id: string): Promise<SiteCrew> {
  const res = await db.query("SELECT * FROM site_crew WHERE id = $1", [id]);
  const crew = siteCrewOf(res.rows[0]);
  if (!crew) throw new Error("site_crew row does not read as a crew");
  return crew;
}

function stored(
  fields: Partial<ShiftInput> | Partial<CrewInput>,
  archived: boolean | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...fields };
  if (typeof out.name === "string") out.name = out.name.trim();
  for (const key of PERSON_LISTS)
    if (Array.isArray(out[key])) out[key] = JSON.stringify(out[key]);
  if (archived !== undefined) out.archived_at = archived ? new Date() : null;
  return out;
}

export function createScheduleService({
  pool,
}: {
  pool: Pool;
}): ScheduleService {
  async function write<T>(
    personId: string,
    siteId: string,
    fn: (tx: ActorTx, held: HeldRoles) => Promise<T | ScheduleError>,
  ): Promise<T | ScheduleError> {
    const held = await siteRoles(pool, personId, siteId);
    if (!held) return { error: "not_found" };
    if (!mayDo(held, "editCrewsAndShifts")) return { error: "role_refused" };
    try {
      return await withActor(pool, personId, async (tx) => {
        await actAs(tx, held, "editCrewsAndShifts");
        return fn(tx, held);
      });
    } catch (err) {
      if (!(err instanceof pg.DatabaseError)) throw err;
      if (err.constraint && NAME_TAKEN.has(err.constraint))
        return { error: "name_taken" };
      if (err.code === "P0001" && isScheduleRefusal(err.message))
        return { error: err.message };
      throw err;
    }
  }

  /** Locks the row and checks it is this site's and the version the person saw. */
  async function current(
    tx: ActorTx,
    table: "site_shift" | "site_crew",
    siteId: string,
    id: string,
    version: number,
  ): Promise<ScheduleError | null> {
    const res = await tx.client.query<{ version: number }>(
      `SELECT version FROM ${table} WHERE id = $1 AND site_id = $2
         AND deleted_at IS NULL FOR UPDATE`,
      [id, siteId],
    );
    const row = res.rows[0];
    if (!row) return { error: "not_found" };
    return row.version === version ? null : { error: "version_changed" };
  }

  return {
    async setup(personId, siteId) {
      if (!(await siteRoles(pool, personId, siteId)))
        return { error: "not_found" };
      const site = await pool.query<{ time_zone: string }>(
        "SELECT time_zone FROM site WHERE id = $1",
        [siteId],
      );
      return {
        time_zone: site.rows[0]?.time_zone ?? "UTC",
        shifts: await shiftsOf(pool, siteId),
        crews: await crewsOf(pool, siteId),
        people: await peopleOf(pool, siteId),
      };
    },

    async createShift(personId, siteId, input) {
      const shift = normaliseShift(input);
      const problem = shiftProblem(shift);
      if (problem) return { error: "invalid", ...problem };
      return write(personId, siteId, async (tx) => {
        const made = await createRecord(tx, "site_shift", {
          site_id: siteId,
          ...stored(shift, undefined),
        });
        return readShift(tx.client, made.id);
      });
    },

    async updateShift(personId, siteId, id, { version, archived, ...fields }) {
      return write(personId, siteId, async (tx) => {
        const refused = await current(tx, "site_shift", siteId, id, version);
        if (refused) return refused;
        const was = await readShift(tx.client, id);
        const whole = normaliseShift({
          name: was.name,
          start_time: was.start_time,
          end_time: was.end_time,
          rotation_kind: was.rotation_kind,
          days_of_week: was.days_of_week,
          cycle_pattern: was.cycle_pattern,
          effective_on: was.effective_on,
          ...fields,
        });
        const problem = shiftProblem(whole);
        if (problem) return { error: "invalid", ...problem };
        const changes = Object.fromEntries(
          Object.entries(whole).filter(
            ([k, v]) =>
              JSON.stringify(was[k as keyof SiteShift]) !== JSON.stringify(v),
          ),
        );
        const archiving =
          archived === undefined || archived === (was.archived_at !== null)
            ? undefined
            : archived;
        if (Object.keys(changes).length > 0 || archiving !== undefined)
          await updateRecord(tx, "site_shift", id, stored(changes, archiving));
        return readShift(tx.client, id);
      });
    },

    async createCrew(personId, siteId, input) {
      const problem = crewProblem(input);
      if (problem) return { error: "invalid", ...problem };
      return write(personId, siteId, async (tx) => {
        const made = await createRecord(tx, "site_crew", {
          site_id: siteId,
          ...stored(input, undefined),
        });
        return readCrew(tx.client, made.id);
      });
    },

    async updateCrew(personId, siteId, id, { version, archived, ...fields }) {
      const problem = crewProblem(fields);
      if (problem) return { error: "invalid", ...problem };
      return write(personId, siteId, async (tx) => {
        const refused = await current(tx, "site_crew", siteId, id, version);
        if (refused) return refused;
        const was = await readCrew(tx.client, id);
        const changes = Object.fromEntries(
          Object.entries(fields).filter(
            ([k, v]) =>
              JSON.stringify(was[k as keyof SiteCrew]) !==
              JSON.stringify(k === "name" ? String(v).trim() : v),
          ),
        );
        const archiving =
          archived === undefined || archived === (was.archived_at !== null)
            ? undefined
            : archived;
        if (Object.keys(changes).length > 0 || archiving !== undefined)
          await updateRecord(tx, "site_crew", id, stored(changes, archiving));
        return readCrew(tx.client, id);
      });
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const SHIFT_KEYS = [
  "name",
  "start_time",
  "end_time",
  "rotation_kind",
  "days_of_week",
  "cycle_pattern",
  "effective_on",
];
const CREW_KEYS = ["name", "shift_id", ...PERSON_LISTS];

function readFields(
  body: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (!(key in body)) continue;
    const v = body[key];
    const ok =
      key === "name" || key === "start_time" || key === "end_time"
        ? typeof v === "string" && !v.includes("\0")
        : key === "effective_on"
          ? typeof v === "string"
          : key === "rotation_kind"
            ? v === "weekly" || v === "cycle"
            : key === "days_of_week"
              ? v === null ||
                (Array.isArray(v) && v.every((d) => Number.isInteger(d)))
              : key === "cycle_pattern"
                ? v === null ||
                  (Array.isArray(v) && v.every((d) => typeof d === "boolean"))
                : key === "shift_id"
                  ? v === null || (typeof v === "string" && UUID.test(v))
                  : Array.isArray(v) &&
                    v.every((d) => typeof d === "string" && UUID.test(d));
    if (!ok) return null;
    out[key] =
      key === "shift_id" && typeof v === "string"
        ? v.toLowerCase()
        : PERSON_LISTS.includes(key)
          ? (v as string[]).map((d) => d.toLowerCase())
          : v;
  }
  return out;
}

function readChange(
  body: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  if (!isObject(body)) return null;
  const allowed = [...keys, "version", "archived"];
  if (Object.keys(body).some((k) => !allowed.includes(k))) return null;
  if (!Number.isInteger(body.version)) return null;
  if (body.archived !== undefined && typeof body.archived !== "boolean")
    return null;
  const fields = readFields(body, keys);
  if (!fields) return null;
  return {
    ...fields,
    version: body.version,
    ...(body.archived === undefined ? {} : { archived: body.archived }),
  };
}

export function readNewShift(body: unknown): ShiftInput | ScheduleError {
  if (!isObject(body) || Object.keys(body).some((k) => !SHIFT_KEYS.includes(k)))
    return { error: "bad_request" };
  const fields = readFields(body, SHIFT_KEYS);
  if (
    !fields ||
    typeof fields.name !== "string" ||
    typeof fields.start_time !== "string" ||
    typeof fields.end_time !== "string" ||
    typeof fields.rotation_kind !== "string" ||
    typeof fields.effective_on !== "string"
  )
    return { error: "bad_request" };
  return {
    days_of_week: null,
    cycle_pattern: null,
    ...fields,
  } as ShiftInput;
}

export function readShiftChange(body: unknown): ShiftChange | ScheduleError {
  return (
    (readChange(body, SHIFT_KEYS) as ShiftChange | null) ?? {
      error: "bad_request",
    }
  );
}

export function readNewCrew(body: unknown): CrewInput | ScheduleError {
  if (!isObject(body) || Object.keys(body).some((k) => !CREW_KEYS.includes(k)))
    return { error: "bad_request" };
  const fields = readFields(body, CREW_KEYS);
  if (!fields || typeof fields.name !== "string")
    return { error: "bad_request" };
  return { shift_id: null, member_ids: [], ...fields, name: fields.name };
}

export function readCrewChange(body: unknown): CrewChange | ScheduleError {
  return (
    (readChange(body, CREW_KEYS) as CrewChange | null) ?? {
      error: "bad_request",
    }
  );
}
