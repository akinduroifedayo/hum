import { randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { MeterFlag } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldList, holdRoles, mayDo, rolesAt } from "./access.ts";
import { lockedReadingContext, recordReading } from "./agent-readings.ts";
import { type AgentCaller, createKey } from "./agents.ts";
import {
  type FixedReadingContext,
  fixedReadingPublicKey,
  verifyFixedReading,
} from "./fixed-reading-proof.ts";
import { parseProgramReading } from "./meters.ts";
import type { RouteGate } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const APPROVALS = "/api/sites/:siteId/fixed-reading-approvals";
const invalid = { error: "meter_input_invalid" } as const;
const refused = { error: "role_refused" } as const;
const missing = { error: "not_found" } as const;
const conflict = { error: "id_taken" } as const;

const isObject = (body: unknown): body is Record<string, unknown> =>
  body !== null && typeof body === "object" && !Array.isArray(body);
const isId = (id: unknown): id is string =>
  typeof id === "string" && UUID.test(id);
const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_.:/-]{1,120}$/.test(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function approvalInput(body: unknown) {
  if (!isObject(body)) return null;
  const {
    agent_id,
    meter_id,
    source_revision,
    mapping_revision,
    public_key,
    minimum,
    maximum,
    ...extra
  } = body;
  if (
    Object.keys(extra).length ||
    !isId(agent_id) ||
    !isId(meter_id) ||
    !isRevision(source_revision) ||
    !isRevision(mapping_revision) ||
    typeof public_key !== "string" ||
    !fixedReadingPublicKey(public_key) ||
    !isNumber(minimum) ||
    !isNumber(maximum) ||
    minimum > maximum
  )
    return null;
  return {
    agent_id,
    meter_id,
    source_revision,
    mapping_revision,
    public_key,
    minimum,
    maximum,
  };
}

async function holdAdmin(db: PoolClient, actor: string, siteId: string) {
  await holdRoles(db, actor);
  const person = await db.query(
    `SELECT 1 FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.id = $1 AND s.id = $2 AND s.deleted_at IS NULL AND NOT hum_is_agent(p.id::text)`,
    [actor, siteId],
  );
  return (
    Boolean(person.rowCount) &&
    heldList(await rolesAt(db, actor, siteId)).includes("Admin")
  );
}

export async function hasFixedReadingApproval(
  db: PoolClient,
  agentId: string,
  siteId: string,
) {
  const found = await db.query(
    "SELECT 1 FROM fixed_reading_approval WHERE agent_id = $1 AND site_id = $2 LIMIT 1",
    [agentId, siteId],
  );
  return Boolean(found.rowCount);
}

type Approval = {
  id: string;
  source_revision: string;
  mapping_revision: string;
  public_key: string;
  meter_version: number;
  minimum: number;
  maximum: number;
};

export function createFixedReadings({ pool }: { pool: Pool }) {
  return {
    async approve(actor: string, siteId: string, body: unknown) {
      const input = approvalInput(body);
      if (!input) return invalid;
      return withActor(pool, actor, async (tx) => {
        if (!(await holdAdmin(tx.client, actor, siteId))) return refused;
        await holdRoles(tx.client, input.agent_id);
        const {
          rows: [agent],
        } = await tx.client.query<{
          organisation_id: string;
          agent_version: number;
          person_version: number;
          site_member_id: string | null;
          site_member_version: number | null;
        }>(
          `SELECT a.organisation_id, a.version AS agent_version, p.version AS person_version,
                  m.id AS site_member_id, m.version AS site_member_version
           FROM agent a JOIN site s ON s.organisation_id = a.organisation_id
           JOIN person p ON p.id = a.id
           LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = p.id::text AND m.deleted_at IS NULL
           WHERE a.id = $1 AND s.id = $2 AND s.deleted_at IS NULL AND a.kind = 'integration'
             AND a.acts_for_id IS NULL AND a.deleted_at IS NULL AND a.read_only_at IS NULL
           FOR UPDATE OF a`,
          [input.agent_id, siteId],
        );
        if (
          !agent ||
          !mayDo(
            await rolesAt(tx.client, input.agent_id, siteId),
            "recordMeterReading",
          )
        )
          return refused;
        const {
          rows: [meter],
        } = await tx.client.query<{ version: number }>(
          "SELECT version FROM meter WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL FOR SHARE",
          [input.meter_id, siteId],
        );
        if (!meter) return missing;
        const active = await tx.client.query(
          "SELECT 1 FROM fixed_reading_approval WHERE agent_id = $1 AND site_id = $2 AND revoked_at IS NULL",
          [input.agent_id, siteId],
        );
        if (active.rowCount) return conflict;
        const key = await createKey(
          tx,
          agent.organisation_id,
          input.agent_id,
          true,
        );
        const approval = await createRecord(tx, "fixed_reading_approval", {
          ...input,
          site_id: siteId,
          key_id: key.id,
          meter_version: meter.version,
          agent_version: agent.agent_version,
          person_version: agent.person_version,
          site_member_id: agent.site_member_id,
          site_member_version: agent.site_member_version,
        });
        return { approval_id: approval.id, key };
      });
    },

    async revoke(actor: string, siteId: string, approvalId: string) {
      if (!isId(approvalId)) return missing;
      return withActor(pool, actor, async (tx) => {
        if (!(await holdAdmin(tx.client, actor, siteId))) return refused;
        const {
          rows: [approval],
        } = await tx.client.query<{ revoked_at: Date | null }>(
          "SELECT revoked_at FROM fixed_reading_approval WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE",
          [approvalId, siteId],
        );
        if (!approval) return missing;
        if (approval.revoked_at === null)
          await updateRecord(tx, "fixed_reading_approval", approvalId, {
            revoked_at: new Date(),
            revoked_by: actor,
          });
        return { approval_id: approvalId };
      });
    },

    async record(
      caller: AgentCaller,
      siteId: string,
      meterId: string,
      body: unknown,
      requestId: string | undefined,
    ) {
      if (!isId(siteId) || !isId(meterId) || !isObject(body)) return invalid;
      const { approval_id, event_id, signature, ...fields } = body;
      const reading = parseProgramReading(meterId, fields);
      if (
        !reading ||
        !isId(approval_id) ||
        !isId(event_id) ||
        requestId !== event_id ||
        typeof signature !== "string"
      )
        return invalid;
      const { agentId, keyId } = caller;
      return withActor(pool, agentId, async (tx) => {
        await holdRoles(tx.client, agentId);
        const {
          rows: [approval],
        } = await tx.client.query<Approval>(
          `SELECT v.id, v.source_revision, v.mapping_revision, v.public_key, v.minimum, v.maximum, v.meter_version
             FROM fixed_reading_approval v
             JOIN agent_key k ON k.id = v.key_id AND k.agent_id = v.agent_id
             JOIN agent a ON a.id = v.agent_id
             JOIN site s ON s.id = v.site_id AND s.organisation_id = a.organisation_id
             JOIN person p ON p.id = a.id
             LEFT JOIN site_member m ON m.site_id = s.id AND m.person_id = p.id::text AND m.deleted_at IS NULL
             WHERE v.id = $1 AND v.key_id = $2 AND v.agent_id = $3 AND v.site_id = $4 AND v.meter_id = $5
               AND v.revoked_at IS NULL AND v.deleted_at IS NULL AND s.deleted_at IS NULL
               AND v.agent_version = a.version AND v.person_version = p.version
               AND (v.site_member_id, v.site_member_version) IS NOT DISTINCT FROM (m.id, m.version)
               AND k.fixed_reading_only AND k.revoked_at IS NULL AND k.deleted_at IS NULL
               AND a.kind = 'integration' AND a.acts_for_id IS NULL AND a.deleted_at IS NULL AND a.read_only_at IS NULL
             FOR SHARE OF v, k, a, s`,
          [approval_id, keyId, agentId, siteId, meterId],
        );
        if (
          !approval ||
          !mayDo(
            await rolesAt(tx.client, agentId, siteId),
            "recordMeterReading",
          )
        )
          return refused;
        const context: FixedReadingContext = {
          approvalId: approval.id,
          siteId,
          agentId,
          keyId,
          meterId,
          sourceRevision: approval.source_revision,
          mappingRevision: approval.mapping_revision,
          minimum: approval.minimum,
          maximum: approval.maximum,
        };
        const event = {
          eventId: event_id,
          value: reading.value,
          recordedAt: reading.recorded_at.toISOString(),
        };
        if (!verifyFixedReading(approval.public_key, context, event, signature))
          return refused;

        const at = await lockedReadingContext(tx, siteId, reading);
        if (!at || at.asset.state === "retired") return missing;
        const meter = await tx.client.query(
          "SELECT 1 FROM meter WHERE id = $1 AND site_id = $2 AND version = $3 AND deleted_at IS NULL",
          [meterId, siteId, approval.meter_version],
        );
        if (!meter.rowCount) return refused;

        const readingId = randomUUID();
        const inserted = await tx.client.query(
          `INSERT INTO fixed_reading_event(agent_id, event_id, approval_id, reading_id, signature)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT (agent_id, event_id) DO NOTHING`,
          [agentId, event_id, approval_id, readingId, signature],
        );
        let saved: { id: string; flag: MeterFlag | null };
        if (inserted.rowCount) {
          const result = await recordReading(
            tx,
            siteId,
            readingId,
            reading,
            new Date(),
          );
          if ("error" in result) {
            await tx.client.query(
              "DELETE FROM fixed_reading_event WHERE reading_id = $1",
              [readingId],
            );
            return result;
          }
          saved = result;
          await tx.client.query(
            "UPDATE fixed_reading_event SET flag = $2 WHERE reading_id = $1",
            [readingId, saved.flag],
          );
        } else {
          const {
            rows: [prior],
          } = await tx.client.query<typeof saved>(
            `SELECT reading_id AS id, flag FROM fixed_reading_event
               WHERE agent_id = $1 AND event_id = $2 AND approval_id = $3 AND signature = $4`,
            [agentId, event_id, approval_id, signature],
          );
          if (!prior) return conflict;
          saved = prior;
        }

        return {
          written: {
            target: "asset",
            record_id: at.asset.id,
            work_order_id: null,
            code: at.asset.code,
            fields: ["meter_id", "recorded_at", "value"],
            under_grants: [],
            reading: { id: saved.id, meter_id: meterId, flag: saved.flag },
          },
        };
      });
    },
  };
}

export function mountFixedReadingApprovals(
  gate: RouteGate,
  fixed: ReturnType<typeof createFixedReadings>,
) {
  gate.post(APPROVALS, async (c, { actor, siteId }) => {
    c.header("Cache-Control", "no-store");
    const result = await fixed.approve(
      actor,
      siteId,
      await c.req.json().catch(() => null),
    );
    if (!("error" in result)) return c.json(result, 201);
    return c.json(
      result,
      result.error === "role_refused"
        ? 403
        : result.error === "not_found"
          ? 404
          : result.error === "id_taken"
            ? 409
            : 400,
    );
  });
  gate.delete(`${APPROVALS}/:id`, async (c, { actor, siteId }) => {
    const result = await fixed.revoke(actor, siteId, c.req.param("id") ?? "");
    if (!("error" in result)) return c.json(result);
    return c.json(result, result.error === "role_refused" ? 403 : 404);
  });
}
