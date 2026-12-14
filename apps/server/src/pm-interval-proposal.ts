import { type ActorTx, updateRecord, withActor } from "@hum/db";
import {
  type IntervalDirection,
  type IntervalEvidence,
  type IntervalProposalView,
  moveReasonProblem,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import type { AiGateway } from "./ai.ts";
import type { createPmsService, PmError } from "./pms.ts";

const FEATURE = "pm_interval_proposals";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Db = Pool | PoolClient;

export type IntervalProposalError =
  | PmError
  | {
      error: "pm_changed";
      /** The version now current, who made it and when. */
      current_version: {
        number: number;
        created_by_name: string | null;
        created_at: Date;
      };
    }
  | {
      error: "pm_interval_proposal_decided";
      state: "approved" | "dismissed";
      decided_by_name: string | null;
      decided_at: Date | null;
      current_version: number;
    };

class Refused extends Error {
  answer: IntervalProposalError;
  constructor(answer: IntervalProposalError) {
    super(answer.error);
    this.answer = answer;
  }
}

interface ProposalRow {
  id: string;
  site_id: string;
  pm_id: string;
  pm_version_id: string;
  from_interval_days: number | null;
  to_interval_days: number | null;
  from_meter_interval: number | null;
  to_meter_interval: number | null;
  evidence: IntervalEvidence;
  evidence_count: number;
  visits_saved: number | null;
  state: "ready" | "approved" | "dismissed";
  decided_by_name: string | null;
  decided_at: Date | null;
  created_at: Date;
  number: number;
  time_zone: string;
}

const PROPOSAL_SELECT = `SELECT x.id, x.site_id, x.pm_id, x.pm_version_id,
    x.from_interval_days, x.to_interval_days, x.from_meter_interval,
    x.to_meter_interval, x.evidence, x.evidence_count, x.visits_saved, x.state,
    x.decided_by_name, x.decided_at, x.created_at, v.number, s.time_zone
  FROM pm_interval_proposal x
  JOIN pm_version v ON v.id = x.pm_version_id
  JOIN site s ON s.id = x.site_id`;

/**
 * The approval a PM version came from, for the version list: from and to,
 * who approved it and when, and how many records it rested on.
 */
export const INTERVAL_APPROVAL_SQL = `(SELECT jsonb_build_object(
    'id', x.id, 'from_interval_days', x.from_interval_days,
    'to_interval_days', x.to_interval_days,
    'from_meter_interval', x.from_meter_interval,
    'to_meter_interval', x.to_meter_interval, 'meter', x.evidence->'meter',
    'approved_by_name', x.decided_by_name, 'approved_at', x.decided_at,
    'evidence_count', x.evidence_count)
  FROM pm_interval_proposal x WHERE x.result_version_id = v.id)`;

async function latestVersion(db: Db, pmId: string) {
  const result = await db.query<{
    id: string;
    number: number;
    created_by_name: string | null;
    created_at: Date;
  }>(
    `SELECT id, number, created_by_name, created_at FROM pm_version
      WHERE pm_id = $1 ORDER BY number DESC LIMIT 1`,
    [pmId],
  );
  const latest = result.rows[0];
  if (!latest) throw new Error("pm_version_missing");
  return latest;
}

const directionOf = (row: ProposalRow): IntervalDirection => {
  const [from, to] =
    row.to_interval_days !== null
      ? [row.from_interval_days ?? 0, row.to_interval_days]
      : [row.from_meter_interval ?? 0, row.to_meter_interval ?? 0];
  return to < from ? "shorter" : "longer";
};

function view(row: ProposalRow, held: HeldRoles): IntervalProposalView {
  return {
    id: row.id,
    pm_id: row.pm_id,
    from_interval_days: row.from_interval_days,
    to_interval_days: row.to_interval_days,
    from_meter_interval: row.from_meter_interval,
    to_meter_interval: row.to_meter_interval,
    direction: directionOf(row),
    evidence: row.evidence,
    evidence_count: row.evidence_count,
    visits_saved: row.visits_saved,
    proposed_at: row.created_at.toISOString(),
    time_zone: row.time_zone,
    version: row.number,
    next_version: row.number + 1,
    may_decide: mayDo(held, "buildPms"),
  };
}

export type PmIntervalProposalsService = ReturnType<
  typeof createPmIntervalProposalsService
>;

/**
 * Hum's proposals to change a PM's interval (#526; PM rule 14, AI rules 1 to
 * 11). Every reader of the PM sees the waiting one while its version is
 * current and the feature is on; a person with the build row approves it,
 * saved by the normal PM save in their name, or dismisses it with a reason.
 */
export function createPmIntervalProposalsService({
  pool,
  gateway,
  pms,
}: {
  pool: Pool;
  gateway: AiGateway;
  pms: ReturnType<typeof createPmsService>;
}) {
  async function reader(db: Db, person: string, site: string) {
    const visible = await db.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return null;
    const held = await rolesAt(db, person, site);
    return mayDo(held, "readSiteRecords") ? held : null;
  }

  async function builder(
    db: Db,
    person: string,
    site: string,
  ): Promise<{ held: HeldRoles } | IntervalProposalError> {
    const held = await reader(db, person, site);
    if (!held) return { error: "not_found" };
    return mayDo(held, "buildPms") ? { held } : { error: "role_refused" };
  }

  /**
   * Locks the PM and its proposal as a decision finds them: the meter first
   * and then the PM, as a reading and the PM save lock them, then the version
   * lock, so no new version slips in. Refuses a proposal decided already or
   * no longer on the current version.
   */
  async function lockWaiting(
    tx: ActorTx,
    site: string,
    pmId: string,
    proposalId: string,
  ): Promise<{ version: number; row: ProposalRow; base: string }> {
    const { client } = tx;
    if (!UUID.test(proposalId)) throw new Refused({ error: "not_found" });
    await client.query(
      `SELECT m.id FROM pm p JOIN meter m ON m.id = p.meter_id
        WHERE p.site_id = $1 AND p.id = $2 ORDER BY m.id FOR SHARE OF m`,
      [site, pmId],
    );
    const pm = await client.query<{ version: number }>(
      `SELECT version FROM pm WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL
        FOR NO KEY UPDATE`,
      [site, pmId],
    );
    const found = pm.rows[0];
    if (!found) throw new Refused({ error: "not_found" });
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('pm_version:' || $1, 0))",
      [pmId],
    );
    const proposal = await client.query<ProposalRow>(
      `${PROPOSAL_SELECT} WHERE x.id = $1 AND x.site_id = $2 AND x.pm_id = $3
        FOR UPDATE OF x`,
      [proposalId, site, pmId],
    );
    const row = proposal.rows[0];
    if (!row) throw new Refused({ error: "not_found" });
    const latest = await latestVersion(client, pmId);
    if (row.state !== "ready")
      throw new Refused({
        error: "pm_interval_proposal_decided",
        state: row.state,
        decided_by_name: row.decided_by_name,
        decided_at: row.decided_at,
        current_version: latest.number,
      });
    if (row.pm_version_id !== latest.id)
      throw new Refused({
        error: "pm_changed",
        current_version: {
          number: latest.number,
          created_by_name: latest.created_by_name,
          created_at: latest.created_at,
        },
      });
    if (!(await gateway.ready(site, FEATURE, client)))
      throw new Refused({ error: "not_found" });
    return { version: found.version, row, base: latest.id };
  }

  async function deciding<T extends object>(
    person: string,
    work: (tx: ActorTx) => Promise<T>,
  ): Promise<T | IntervalProposalError> {
    try {
      return await withActor(pool, person, work);
    } catch (err) {
      if (err instanceof Refused) return err.answer;
      throw err;
    }
  }

  return {
    /** The proposal waiting on the PM's current version, if any. */
    async waiting(person: string, site: string, pmId: string) {
      const held = await reader(pool, person, site);
      if (!held) return { error: "not_found" as const };
      const pm = await pool.query(
        "SELECT 1 FROM pm WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL",
        [site, pmId],
      );
      if (!pm.rowCount) return { error: "not_found" as const };
      if (!(await gateway.ready(site, FEATURE))) return { proposal: null };
      const found = await pool.query<ProposalRow>(
        `${PROPOSAL_SELECT}
          WHERE x.site_id = $1 AND x.pm_id = $2 AND x.state = 'ready'
            AND x.pm_version_id = (SELECT l.id FROM pm_version l
              WHERE l.pm_id = $2 ORDER BY l.number DESC LIMIT 1)`,
        [site, pmId],
      );
      const row = found.rows[0];
      return { proposal: row ? view(row, held) : null };
    },

    /**
     * Saves the proposed interval through the PM save path, in this person's
     * name, and marks the proposal approved with the version it made. All of
     * it or nothing; a save refusal passes through and the proposal waits.
     */
    async approve(
      person: string,
      site: string,
      pmId: string,
      proposalId: string,
    ) {
      return deciding(person, async (tx) => {
        const who = await builder(tx.client, person, site);
        if ("error" in who) throw new Refused(who);
        const { version, row, base } = await lockWaiting(
          tx,
          site,
          pmId,
          proposalId,
        );
        await actAs(tx, who.held, "buildPms");
        const saved = await pms.save(
          person,
          site,
          pmId,
          {
            version,
            ...(row.to_interval_days !== null && {
              interval_days: row.to_interval_days,
            }),
            ...(row.to_meter_interval !== null && {
              meter_interval: row.to_meter_interval,
            }),
          },
          { tx, id: pmId },
        );
        if ("error" in saved) throw new Refused(saved as IntervalProposalError);
        const made = await latestVersion(tx.client, pmId);
        if (made.id === base) throw new Error("pm_interval_not_saved");
        await updateRecord(tx, "pm_interval_proposal", row.id, {
          state: "approved",
          result_version_id: made.id,
        });
        return saved;
      });
    },

    /** Ends the proposal with no change to the PM, and why. */
    async dismiss(
      person: string,
      site: string,
      pmId: string,
      proposalId: string,
      raw: unknown,
    ) {
      return deciding(person, async (tx) => {
        const who = await builder(tx.client, person, site);
        if ("error" in who) throw new Refused(who);
        const reason =
          raw !== null &&
          typeof raw === "object" &&
          "reason" in raw &&
          typeof raw.reason === "string"
            ? raw.reason
            : "";
        const problem = moveReasonProblem(reason);
        if (problem)
          throw new Refused({ error: "bad_request", field: "reason", problem });
        const { row } = await lockWaiting(tx, site, pmId, proposalId);
        await actAs(tx, who.held, "buildPms");
        await updateRecord(tx, "pm_interval_proposal", row.id, {
          state: "dismissed",
          dismiss_reason: reason.trim(),
        });
        return { proposal: null };
      });
    },
  };
}
