import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, beforeEach } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AiFeature,
  type ApprovalBrief,
  type ApprovalEvidence,
  approvalPaths,
  DEFAULT_TIME_CATEGORIES,
  dayIn,
  parseApprovalBrief,
  parseApprovalChanges,
  parseApprovalEvidence,
  type Role,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createApprovalBriefs } from "../src/approval-brief.ts";
import { createApprovalEvidence } from "../src/approval-evidence.ts";
import { errorIn, fieldIn, read } from "./approval-answers.ts";
import {
  type Answer,
  ask,
  type Caller,
  good,
  item,
  latest,
} from "./approval-calls.ts";
import {
  h,
  id,
  line,
  make,
  press,
  setRoles,
  site,
  type Who,
} from "./approval-harness.ts";
import { noonZone, services } from "./sync-harness.ts";

/**
 * The approval harness with the evidence and brief routes on it (#1492): the
 * real AI gateway, and a provider on this machine's loopback address.
 */

export const CHOICE = { show: ["work_type", "rule_asked"] };
export const OFF = { ai_on: false, ready: false, brief: null };
export const NOT_WAITING = { ai_on: true, ready: false, brief: null };
export const UNWRITTEN = { ai_on: true, ready: true, brief: null };

/** A promise, and what settles it. */
export function signal() {
  let fire = () => {};
  const fired = new Promise<void>((done) => {
    fire = done;
  });
  return { fired, fire };
}

interface Reply {
  status?: number;
  body: string;
}
/** What the provider was sent, as the bytes it received. */
export const received: { path: string; body: string }[] = [];
let reply: () => Promise<Reply>;
export const provider = {
  answers(body: unknown, status = 200) {
    reply = async () => ({ status, body: JSON.stringify(body) });
  },
  says(body: string) {
    reply = async () => ({ body });
  },
  /** Answers nothing until `release`; `arrived` once a request is in. */
  hangs(body: unknown = CHOICE) {
    const arrived = signal();
    const gate = signal();
    reply = async () => {
      arrived.fire();
      await gate.fired;
      return { body: JSON.stringify(body) };
    };
    return { arrived: arrived.fired, release: gate.fire };
  },
};

let stub: Server | null = null;
let port = 0;
export let twin = "";
export const zone = noonZone();
export const clock = { now: () => Date.parse("2026-12-26T09:15:00.000Z") };

export function freshApp(waitMs?: number) {
  const config = parseAiConfig(
    {
      local_servers: [
        {
          id: "stub",
          label: "Loopback stub",
          base_url: `http://127.0.0.1:${port}`,
          check_path: "/check",
          request_path: "/hum",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
  );
  const { relay: _, ...all } = services(h.appPool);
  const gateway = createAiGateway({ pool: h.appPool, config });
  const evidence = createApprovalEvidence({
    pool: h.appPool,
    gateway,
    similarFixes: all.workOrders.similarFixes,
    labour: all.labour,
  });
  h.app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      approvalEvidence: evidence,
      approvalBriefs: createApprovalBriefs({
        gateway,
        evidence,
        now: () => clock.now(),
        waitMs,
      }),
    },
  });
}

/** Rows a test needs in a state their own rules would take many steps to reach. */
export const direct = (sql: string, values: unknown[] = []) =>
  withActor(h.pool, h.admin, async ({ client }) => {
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
  });

export async function setAi(mode: "local" | "off", off: AiFeature[] = []) {
  await direct("DELETE FROM site_ai_setting");
  await direct(
    `INSERT INTO site_ai_setting (site_id, mode, slot_mode, profile_id, profile_label, features)
     VALUES ($1, $2, 'local', 'stub', 'Loopback stub', $3)`,
    [
      site,
      mode,
      JSON.stringify(Object.fromEntries(off.map((f) => [f, false]))),
    ],
  );
}

export const setRate = (rate: string | null) =>
  good(
    ask("Admin", "POST", `/api/sites/${site}/labour-rates`, {
      target: { kind: "site_default" },
      rate,
      from: dayIn(zone, new Date()),
    }),
  );
export async function openLabour(open: boolean) {
  await direct("DELETE FROM site_labour_setting WHERE site_id = $1", [site]);
  await direct(
    `INSERT INTO site_labour_setting (site_id, labour_cost_open, categories)
     VALUES ($1, $2, $3)`,
    [site, open, JSON.stringify(DEFAULT_TIME_CATEGORIES)],
  );
}

let codes = 0;
interface Past {
  asset?: string;
  day?: number;
  title?: string;
  problem?: string;
  cause?: string;
  remedy?: string;
  parts?: { name: string; quantity: number }[];
}
/** A finished work order, with only what its close-out says. */
export async function past({
  asset = press,
  day = 1,
  title = "Press leaks",
  problem,
  cause,
  remedy,
  parts,
}: Past = {}) {
  const order = randomUUID();
  const code = `EX-${++codes}`;
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, lead_id)
     VALUES ($1, $2, $3, $4, $5, $6, 'corrective', 'complete', $7, 'normal', 3, $7, $7, $8)`,
    [
      order,
      site,
      code,
      asset,
      line,
      title,
      `2026-08-0${day}T10:00:00.000Z`,
      id("Technician"),
    ],
  );
  const pick = (text?: string) =>
    text ? JSON.stringify({ key: "other", text }) : null;
  if (problem || cause || remedy || parts)
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, problem, cause, remedy, parts_used)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        order,
        site,
        pick(problem),
        pick(cause),
        pick(remedy),
        JSON.stringify(parts ?? []),
      ],
    );
  return { id: order, code };
}

const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString();
/** Time as Hum takes it, so the database records its cost. */
export const time = (order: string, minutes: number, from = 200) =>
  withActor(h.pool, id("Technician"), ({ client }) =>
    client.query(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', $4, $5)`,
      [
        site,
        order,
        id("Technician"),
        minutesAgo(from),
        minutesAgo(from - minutes),
      ],
    ),
  );

export async function partNamed(name: string) {
  const part = randomUUID();
  await direct(
    `INSERT INTO part (id, organisation_id, code, name, stock_unit)
     SELECT $1::uuid, organisation_id, $3, $4, 'each' FROM site WHERE id = $2`,
    [part, site, `P-${++codes}`, name],
  );
  return part;
}
/** A part issued from stock, or given back when `issue` names what it came from. */
export async function stock(
  order: string,
  part: string,
  unitCost: number,
  {
    quantity = 1,
    noCost = false,
    issue = null,
  }: { quantity?: number; noCost?: boolean; issue?: string | null } = {},
) {
  const movement = randomUUID();
  await direct(
    `INSERT INTO part_movement (id, site_id, part_id, part_bin_id, work_order_id, quantity,
       unit_cost, amount, currency, no_cost, issue_id, receipt_unit_cost, made_at)
     VALUES ($1, $2, $3, $3, $4, $5, $6, $7, 'EUR', $8, $9::uuid,
             CASE WHEN $9::uuid IS NOT NULL THEN $6::numeric END, now())`,
    [
      movement,
      site,
      part,
      order,
      quantity,
      unitCost,
      unitCost * quantity,
      noCost,
      issue,
    ],
  );
  return movement;
}
/** A part bought for the work order itself and received. */
export async function bought(
  order: string,
  part: string,
  value: number,
  units = 1,
) {
  const request = randomUUID();
  await direct(
    `INSERT INTO purchase_request (id, site_id, code, part_id, terms_id, requested_units, status,
       line_kind, destination_work_order_id)
     VALUES ($1, $2, $6, $3, $1, $4, 'approved', 'item', $5)`,
    [request, site, part, units, order, `PR-${++codes}`],
  );
  await direct(
    `INSERT INTO purchase_receipt (site_id, operation_id, order_id, request_id, packs, loose_units,
       damaged_units, delivered_units, accepted_units, excess_units, remaining_units, receipt_value, variance)
     VALUES ($1, $2, $2, $2, 0, $3, 0, $3, $3, 0, 0, $4, 0)`,
    [site, request, units, value],
  );
}

/** Work that waits for approval, and its approval's id. */
export async function waiting(over: object = {}) {
  const order = await make({ urgency: "high", ...over });
  return { order, approval: (await latest(order)).id };
}
/** The approved request this work order came from, which `sender` sent. */
export async function fromRequest(order: string, sender: string) {
  const request = randomUUID();
  await direct(
    `INSERT INTO request (id, site_id, asset_id, location_id, description, state,
       work_order_id, decided_at, decided_by, token_hash, device_hash, ip_hash, created_by)
     VALUES ($1, $2, $3, $4, 'Oil under the press', 'approved', $5, now(), $6, $7, $7, $7, $8)`,
    [
      request,
      site,
      press,
      line,
      order,
      id("Manager"),
      `${request}${request}`.replaceAll("-", ""),
      sender,
    ],
  );
  return request;
}

export const getEvidence = (who: Caller, approval: string) =>
  ask(who, "GET", approvalPaths.evidence(approval));
export const evidenceIn = ({ what, body }: Answer): ApprovalEvidence =>
  read(what, body, parseApprovalEvidence);
export const evidenceFor = async (who: Caller, approval: string) =>
  evidenceIn(await good(getEvidence(who, approval)));

/** Asks for a brief on the facts as they are now, unless `body` says otherwise. */
export async function postBrief(who: Caller, order: string, body?: unknown) {
  const { approval_id, facts_version } = await item(order);
  return ask(
    who,
    "POST",
    approvalPaths.brief(approval_id),
    body ?? { facts_version },
  );
}
export const briefIn = ({ what, body }: Answer): ApprovalBrief =>
  read(what, body, parseApprovalBrief);
export const briefFor = async (who: Caller, order: string, body?: unknown) =>
  briefIn(await good(postBrief(who, order, body)));

/** The fields an `approval_work_changed` answer names. */
export function movedIn({ what, status, body }: Answer) {
  assert.deepEqual(
    [status, errorIn(what, body)],
    [409, "approval_work_changed"],
    JSON.stringify(body),
  );
  return read(what, fieldIn(what, body, "changes"), parseApprovalChanges).map(
    (change) => change.field,
  );
}

export async function resetPeople() {
  for (const who of ["Manager", "Supervisor", "Planner", "Technician"] as const)
    await setRoles(id(who), who satisfies Role & Who);
}

let prepared: Promise<void> | null = null;
/** Once, after the approval harness is up: Node starts root `before` hooks side by side. */
async function prepare() {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", async () => {
      received.push({ path: req.url ?? "", body });
      const answer = await reply();
      res.writeHead(answer.status ?? 200, {
        "content-type": "application/json",
      });
      res.end(answer.body);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  port = address.port;
  stub = server;
  await direct("UPDATE site SET time_zone = $2 WHERE id = $1", [site, zone]);
  twin = await withActor(h.pool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM asset_type WHERE deleted_at IS NULL ORDER BY name LIMIT 1",
    );
    const type = rows[0]?.id;
    await tx.client.query("UPDATE asset SET asset_type_id = $2 WHERE id = $1", [
      press,
      type,
    ]);
    const made = await createRecord(tx, "asset", {
      site_id: site,
      name: "Example Press 2",
      location_id: line,
      asset_type_id: type,
    });
    return made.id;
  });
}
after(() => {
  stub?.close();
  stub?.closeAllConnections();
});
beforeEach(async () => {
  prepared ??= prepare();
  await prepared;
  await direct(
    "UPDATE work_order SET deleted_at = now() WHERE deleted_at IS NULL",
  );
  await resetPeople();
  await openLabour(false);
  received.length = 0;
  provider.answers(CHOICE);
  freshApp();
  await setAi("local");
  await setRate("60");
});
