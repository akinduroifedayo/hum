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
  type CriticalityAnswers,
  moveReasonProblem,
  type PmAssetState,
  type PmCoverageAnswer,
  type PmCoverageAsset,
  type PmCoverageAssetFacts,
  type PmCoverageError,
  type PmCoverageExceptionFacts,
  type PmCoveragePlanFacts,
  type PmKind,
  pmCoverage,
  pmCoverageExceptionRole,
  siteToday,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { type HeldRoles, heldList, holdRoles } from "./access.ts";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { error: "not_found" } as const;
const ROLE_REFUSED = { error: "role_refused" } as const;
const BAD_REQUEST = { error: "bad_request" } as const;
const ID_TAKEN = { error: "id_taken" } as const;

type Db = Pool | PoolClient;
type Answer = PmCoverageAnswer | PmCoverageError;

interface AssetRow extends PmCoverageAsset {
  state: PmAssetState;
  criticality: CriticalityAnswers | null;
}

interface PlanRow {
  id: string;
  number: string;
  name: string;
  kind: PmKind;
  asset_ids: string[];
  switched_off: boolean;
  by_import: boolean;
  copy_waiting: boolean;
  ended: boolean;
}

interface ExceptionRow {
  id: string;
  asset_id: string;
  version: number;
  reason: string;
  reason_by_name: string;
  reason_at: Date;
}

const EXCEPTION_COLUMNS =
  // i18n-ignore: column names
  "id, asset_id, version, reason, reason_by_name, reason_at";

/** The coverage facts of a site, or of one asset at it. */
async function factsOf(db: Db, site: string, asset: string | null = null) {
  // One query at a time: inside a transaction they share a connection.
  const assets = await db.query<AssetRow>(
    `SELECT a.id, a.name, a.code, a.state, a.criticality,
       CASE WHEN l.id IS NOT NULL THEN jsonb_build_object(
         'id', l.id, 'name', hum_location_name(l, $2), 'code', l.code)
       END AS location
     FROM asset a
     LEFT JOIN location l ON l.id = a.location_id AND l.site_id = a.site_id
     WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
       AND ($3::uuid IS NULL OR a.id = $3)`,
    [site, sessionText("session.records.unplacedAssets"), asset],
  );
  const plans = await db.query<PlanRow>(
    `SELECT p.id, p.code AS number, p.title AS name, p.kind, p.switched_off,
       p.switched_off_by_import AS by_import, p.not_switched_on_yet AS copy_waiting,
       coalesce((p.schedule ->> 'ended')::boolean, false) AS ended,
       CASE p.kind WHEN 'route'
         THEN ARRAY(SELECT c ->> 'asset_id' FROM jsonb_array_elements(p.checkpoints) c)
         ELSE ARRAY[p.asset_id::text] END AS asset_ids
     FROM pm p WHERE p.site_id = $1 AND p.deleted_at IS NULL
       AND ($2::uuid IS NULL OR p.asset_id = $2
         OR p.checkpoints @> jsonb_build_array(jsonb_build_object('asset_id', $2::text)))`,
    [site, asset],
  );
  const exceptions = await db.query<ExceptionRow>(
    `SELECT ${EXCEPTION_COLUMNS} FROM pm_coverage_exception
     WHERE site_id = $1 AND deleted_at IS NULL AND ($2::uuid IS NULL OR asset_id = $2)`,
    [site, asset],
  );
  return {
    assets: assets.rows satisfies PmCoverageAssetFacts[],
    plans: plans.rows.map(
      ({ by_import, copy_waiting, ...plan }): PmCoveragePlanFacts => ({
        ...plan,
        switched_off_because: !plan.switched_off
          ? null
          : copy_waiting
            ? "type_default"
            : by_import
              ? "import"
              : "person",
      }),
    ),
    exceptions: exceptions.rows.map(
      (e): PmCoverageExceptionFacts => ({
        id: e.id,
        asset_id: e.asset_id,
        version: e.version,
        reason: e.reason,
        by_name: e.reason_by_name,
        at: e.reason_at.toISOString(),
      }),
    ),
  };
}

const field = (body: unknown, name: string): unknown =>
  typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[name]
    : undefined;
const uuid = (value: unknown): string | null =>
  typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;

function reasonIn(body: unknown): { reason: string } | PmCoverageError {
  const reason = field(body, "reason") ?? "";
  if (typeof reason !== "string") return BAD_REQUEST;
  const problem = moveReasonProblem(reason);
  return problem
    ? { error: "invalid", field: "reason", problem }
    : { reason: reason.trim() };
}

/**
 * Adds the exception, or answers false when its id was used first. The same
 * add waits its turn on the machine, so the id can only be taken here by an
 * add for another machine, saved since this one looked. The savepoint takes
 * back all this insert wrote and leaves the transaction usable.
 */
async function insertOnce(
  tx: ActorTx,
  values: Record<string, unknown>,
): Promise<boolean> {
  await tx.client.query("SAVEPOINT exception_add");
  try {
    await createRecord<RecordFields>(tx, "pm_coverage_exception", values);
    return true;
  } catch (err) {
    if (
      !(err instanceof pg.DatabaseError) ||
      err.code !== "23505" ||
      err.constraint !== "pm_coverage_exception_pkey"
    )
      throw err;
    await tx.client.query("ROLLBACK TO SAVEPOINT exception_add");
    return false;
  }
}

const changedBy = (row: ExceptionRow): PmCoverageError => ({
  error: "pm_exception_changed",
  by_name: row.reason_by_name,
  at: row.reason_at.toISOString(),
});

export type PmCoverageService = ReturnType<typeof createPmCoverageService>;

/**
 * A site's preventive coverage now, and the exceptions to it (#1709). Nothing
 * here writes a PM: a gap is closed on the PM or route itself.
 */
export function createPmCoverageService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  async function viewOf(
    db: PoolClient,
    site: string,
    held: HeldRoles,
  ): Promise<Answer> {
    const found = await db.query<{ time_zone: string }>(
      "SELECT time_zone FROM site WHERE id = $1 AND deleted_at IS NULL",
      [site],
    );
    const zone = found.rows[0]?.time_zone;
    if (!zone) return NOT_FOUND;
    const at = new Date(now());
    return {
      as_of: {
        day: siteToday(at, zone),
        at: at.toISOString(),
        time_zone: zone,
      },
      may_except: pmCoverageExceptionRole(heldList(held)) !== null,
      ...pmCoverage(await factsOf(db, site)),
    };
  }

  /** Runs `apply` as the person's role stands now, then answers the whole view. */
  const change = (
    actor: string,
    site: string,
    apply: (tx: ActorTx) => Promise<PmCoverageError | undefined>,
  ): Promise<Answer> =>
    withActor(pool, actor, async (tx): Promise<Answer> => {
      await holdRoles(tx.client, actor);
      const held = await readablePmSite(tx.client, actor, site);
      if (!held) return NOT_FOUND;
      const role = pmCoverageExceptionRole(heldList(held));
      if (!role) return ROLE_REFUSED;
      await setAuditContext(tx, {
        role: { role, company: !held.site.includes(role) },
      });
      return (await apply(tx)) ?? viewOf(tx.client, site, held);
    });

  /** Who gives a reason, by their name now, and when. */
  const givenBy = async (tx: ActorTx) => {
    const { rows } = await tx.client.query<{ name: string }>(
      "SELECT name FROM person WHERE id = $1::uuid",
      [tx.actor],
    );
    return { reason_by_name: rows[0]?.name ?? "", reason_at: new Date(now()) };
  };

  const locked = async (
    tx: ActorTx,
    site: string,
    id: string,
  ): Promise<(ExceptionRow & { withdrawn: boolean }) | undefined> =>
    (
      await tx.client.query<ExceptionRow & { withdrawn: boolean }>(
        `SELECT ${EXCEPTION_COLUMNS}, deleted_at IS NOT NULL AS withdrawn
         FROM pm_coverage_exception WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE`,
        [id, site],
      )
    ).rows[0];

  /** The add already made with `id`, as it was sent then. */
  const earlierAdd = async (tx: ActorTx, id: string) =>
    (
      await tx.client.query<{
        created_by: string;
        site_id: string;
        asset_id: string;
        reason: string;
      }>(
        `SELECT created_by, after_value ->> 'site_id' AS site_id,
           after_value ->> 'asset_id' AS asset_id, after_value ->> 'reason' AS reason
         FROM audit_entry
         WHERE table_name = 'pm_coverage_exception' AND record_id = $1 AND action = 'create'`,
        [id],
      )
    ).rows[0];

  return {
    async read(person: string, site: string): Promise<Answer> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const held = await readablePmSite(client, person, site);
        return held ? await viewOf(client, site, held) : NOT_FOUND;
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },

    /**
     * Documents an exception on an in-service machine that nothing covers. The
     * same add sent again with its `id`, after a lost answer, adds nothing.
     */
    async add(actor: string, site: string, body: unknown): Promise<Answer> {
      const id = uuid(field(body, "id"));
      const asset = uuid(field(body, "asset_id"));
      if (!id || !asset) return BAD_REQUEST;
      const read = reasonIn(body);
      if ("error" in read) return read;
      return change(actor, site, async (tx) => {
        // One change at a time for a machine; its state holds until this commits.
        const found = await tx.client.query(
          `SELECT 1 FROM asset WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
             AND undone_at IS NULL FOR NO KEY UPDATE`,
          [asset, site],
        );
        const earlier = await earlierAdd(tx, id);
        if (earlier)
          return earlier.created_by === actor &&
            earlier.site_id === site &&
            earlier.asset_id === asset &&
            earlier.reason === read.reason
            ? undefined
            : ID_TAKEN;
        if (!found.rowCount) return NOT_FOUND;
        const standing = await tx.client.query<ExceptionRow>(
          `SELECT ${EXCEPTION_COLUMNS} FROM pm_coverage_exception
           WHERE asset_id = $1 AND deleted_at IS NULL`,
          [asset],
        );
        if (standing.rows[0]) return changedBy(standing.rows[0]);
        const [machine] = pmCoverage(
          await factsOf(tx.client, site, asset),
        ).machines;
        if (!machine) return { error: "asset_not_in_service" };
        if (machine.cover === "covered") return { error: "asset_covered" };
        const made = await insertOnce(tx, {
          id,
          site_id: site,
          asset_id: asset,
          reason: read.reason,
          ...(await givenBy(tx)),
        });
        return made ? undefined : ID_TAKEN;
      });
    },

    /** Changes the reason over the `version` the person was shown. The same reason again changes nothing. */
    async save(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = field(body, "version");
      if (!UUID.test(id) || !Number.isInteger(version)) return BAD_REQUEST;
      const read = reasonIn(body);
      if ("error" in read) return read;
      return change(actor, site, async (tx) => {
        const row = await locked(tx, site, id);
        if (!row || row.withdrawn) return NOT_FOUND;
        if (row.reason === read.reason) return undefined;
        if (row.version !== version) return changedBy(row);
        await updateRecord(tx, "pm_coverage_exception", id, {
          reason: read.reason,
          ...(await givenBy(tx)),
        });
        return undefined;
      });
    },

    /** Withdraws it over the `version` the person was shown. One already withdrawn stays so. */
    async withdraw(
      actor: string,
      site: string,
      id: string,
      body: unknown,
    ): Promise<Answer> {
      const version = field(body, "version");
      if (!UUID.test(id) || !Number.isInteger(version)) return BAD_REQUEST;
      return change(actor, site, async (tx) => {
        const row = await locked(tx, site, id);
        if (!row) return NOT_FOUND;
        if (row.withdrawn) return undefined;
        if (row.version !== version) return changedBy(row);
        await removeRecord(tx, "pm_coverage_exception", id);
        return undefined;
      });
    },
  };
}
