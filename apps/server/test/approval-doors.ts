import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  parseAgentProposalDetail,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import {
  as,
  call,
  detailOf,
  errorOf,
  h,
  move,
  objectAt,
  ok,
  send,
  site,
  textAt,
  type Who,
} from "./approval-harness.ts";

/** The ways a program, or a person confirming for one, moves a work order (#1474, #1481). */

export interface Program {
  id: string;
  key: Record<string, string>;
}

export const why = { reason: "The seal kit arrived" };
export const GRANT = "moveWorkOrderStatus";

let programs = 0;
export async function program(
  roles: Role[],
  ...grants: string[]
): Promise<Program> {
  programs += 1;
  const added = parseAgentWithKey(
    await ok(
      call("Admin", "POST", "/api/agents", {
        name: `Example Program ${programs}`,
        acts_for_id: null,
        sites: [{ site_id: site, roles }],
        company_role: null,
      }),
    ),
  );
  for (const action of grants)
    await ok(
      call("Admin", "PUT", `/api/agents/${added.agent.id}/grants`, {
        site_id: site,
        action,
        on: true,
      }),
    );
  return {
    id: added.agent.id,
    key: { authorization: `Bearer ${added.key.key}` },
  };
}

export type Move = { kind: string } & Record<string, unknown>;
type Answer = { status: number; body: unknown };

/** The same move over the API and as the MCP tool, each under the request ID given. */
export const byApi = (
  by: Program,
  order: string,
  { kind, ...fields }: Move,
  request: string = randomUUID(),
): Promise<Answer> =>
  send(
    { ...by.key, "x-hum-request-id": request },
    "POST",
    `/api/work-orders/${order}/${kind}`,
    { ...fields, ...why },
  );
export async function byMcp(
  by: Program,
  order: string,
  { kind, ...fields }: Move,
  request: string = randomUUID(),
): Promise<Answer> {
  const res = await h.app.request("http://hum.test/api/mcp", {
    method: "POST",
    headers: {
      ...by.key,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "propose_work_order_status",
        arguments: {
          work_order_id: order,
          move: kind,
          ...fields,
          ...why,
          call_id: request,
        },
      },
    }),
  });
  const line = (await res.text())
    .split("\n")
    .find((sent) => sent.startsWith("data: {"));
  assert.ok(line, `no MCP answer, status ${res.status}`);
  const result = objectAt(JSON.parse(line.slice(6)), "result");
  const body: unknown = JSON.parse(textAt(result, "content", 0, "text"));
  // The tool's result has no HTTP status: only whether it was refused.
  return { status: result.isError ? 409 : 200, body };
}
export const DOORS = [byApi, byMcp];

export const refusalIn = ({ status, body }: Answer) => [status, errorOf(body)];
export const proposed = async (sent: Promise<Answer>) => {
  const { status, body } = await sent;
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return textAt(body, "proposal", "id");
};

const reading = (who: Who) => ({
  ...as(who),
  [AGENT_WRITES_HEADER]: agentWrites.join(","),
});
export const shown = async (proposal: string, who: Who) =>
  parseAgentProposalDetail(
    await ok(send(reading(who), "GET", `/api/agent-proposals/${proposal}`)),
  ).proposal;
export const confirm = async (proposal: string, who: Who, body: object = {}) =>
  send(reading(who), "POST", `/api/agent-proposals/${proposal}/confirm`, {
    seen: (await shown(proposal, who)).seen,
    ...body,
  });

/** All that a move could leave behind, its proposals included; a phone's own receipt is kept. */
async function traces(order: string) {
  const { rows } = await h.pool.query(
    `SELECT 'work_order' AS part, to_jsonb(w) AS row FROM work_order w WHERE id = $1
     UNION ALL SELECT 'event', to_jsonb(e) FROM work_order_event e WHERE work_order_id = $1
     UNION ALL SELECT 'hold', to_jsonb(x) FROM work_order_hold x WHERE work_order_id = $1
     UNION ALL SELECT 'time', to_jsonb(t) FROM work_order_time t WHERE work_order_id = $1
     UNION ALL SELECT 'approval', to_jsonb(a) FROM work_order_approval a WHERE work_order_id = $1
     UNION ALL SELECT 'proposal', to_jsonb(p) FROM agent_proposal p WHERE work_order_id = $1
     UNION ALL SELECT 'told', to_jsonb(n) FROM hum_event n WHERE record_id = $1
        OR payload ->> 'approval_id' IN (SELECT id::text FROM work_order_approval WHERE work_order_id = $1)
     UNION ALL SELECT 'audit', to_jsonb(l) FROM audit_entry l WHERE record_id = $1
        AND table_name <> 'sync_change' OR after_value ->> 'work_order_id' = $1::text
     ORDER BY 1, 2`,
    [order],
  );
  return rows;
}
/** Sends it, and holds that it changed nothing. */
export async function leaves<T>(
  order: string,
  sent: () => Promise<T>,
): Promise<T> {
  const was = await traces(order);
  const answer = await sent();
  assert.deepEqual(await traces(order), was);
  return answer;
}

export const START: Move = { kind: "start", from: "scheduled" };
/** Puts it on hold before any start, and gives the move that resumes it. */
export async function held(order: string): Promise<Move> {
  const { holds } = detailOf(
    await ok(
      move("Technician", order, "hold", {
        from: "scheduled",
        reason_key: "parts",
      }),
    ),
  );
  return { kind: "resume", hold_id: holds.at(-1)?.id };
}
