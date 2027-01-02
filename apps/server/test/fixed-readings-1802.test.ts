import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { serve } from "@hono/node-server";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { parseAgentWithKey, roles } from "@hum/session";
import { createAiService, loadAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import {
  type FixedReadingContext,
  fixedReadingMessage,
} from "../src/fixed-reading-proof.ts";
import { createFixedReadings } from "../src/fixed-readings.ts";
import { callHeaders, services, startSyncHarness } from "./sync-harness.ts";

test("a site Admin approves a signed reading over HTTP and MCP with AI off", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const { relay: _, ...rest } = services(h.appPool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...rest,
      fixedReadings: createFixedReadings({ pool: h.appPool }),
      ai: createAiService({
        pool: h.appPool,
        config: loadAiConfig({}),
        fetch: async () => {
          throw new Error("AI must stay off");
        },
      }),
    },
  });
  const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((done) => server.once("listening", done));
  t.after(() => new Promise<void>((done) => server.close(() => done())));
  const addr = server.address() as AddressInfo;
  async function call(
    method: string,
    path: string,
    who: Record<string, string>,
    body?: object,
  ) {
    const response = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
      method,
      headers: callHeaders(who),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: the fixture inspects several route-specific JSON bodies.
    return { status: response.status, body: (await response.json()) as any };
  }
  async function ok(
    method: string,
    path: string,
    who: Record<string, string>,
    body?: object,
  ) {
    const response = await call(method, path, who, body);
    assert.ok(
      response.status < 300,
      `${method} ${path} returned ${response.status}`,
    );
    return response.body;
  }

  const admin = h.bearer((await h.signIn(h.admin)).token);
  const site = (await h.createSite("Test Works", [])).id;
  const otherSite = (await h.createSite("Other Works", [])).id;
  const asset = await withActor(h.pool, h.admin, async (tx) => {
    const loc = await createRecord(tx, "location", {
      site_id: site,
      name: "Test Bay",
    });
    return createRecord(tx, "asset", {
      site_id: site,
      name: "Test meter rig",
      location_id: loc.id,
    });
  });
  async function meter(name: string) {
    const made = await ok(
      "POST",
      `/api/sites/${site}/assets/${asset.id}/meters`,
      admin,
      {
        name,
        kind: "hours",
        unit: "hr",
        flag_multiple: 2,
      },
    );
    return String(made.meter.id);
  }
  const meterId = await meter("Run time");
  const spareId = await meter("Spare meter");
  const path = (target: string, siteId = site) =>
    `/api/sites/${siteId}/meters/${target}/readings`;
  const approvals = `/api/sites/${site}/fixed-reading-approvals`;
  async function program(kind: "agent" | "integration", name: string) {
    return parseAgentWithKey(
      await ok("POST", "/api/agents", admin, {
        name,
        kind,
        acts_for_id: null,
        company_role: null,
        sites: [{ site_id: site, roles: ["Technician"] }],
      }),
    );
  }
  const integration = await program("integration", "Test Logger");
  const agent = await program("agent", "Test Assistant");
  const legacy = h.bearer(integration.key.key);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const approvalInput = {
    agent_id: integration.agent.id,
    meter_id: meterId,
    source_revision: "test-logger/1",
    mapping_revision: "hours/2",
    public_key: publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64url"),
    minimum: 0,
    maximum: 100,
  };
  const technician = await h.person("Test Technician");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: technician,
      roles: ["Technician"],
    }),
  );
  const tech = h.bearer((await h.signIn(technician)).token);

  assert.equal(
    (await call("POST", approvals, tech, approvalInput)).status,
    403,
  );
  assert.equal(
    (await call("POST", approvals, legacy, approvalInput)).status,
    403,
  );
  assert.equal(
    (
      await call("POST", approvals, admin, {
        ...approvalInput,
        agent_id: agent.agent.id,
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("POST", approvals, admin, { ...approvalInput, meter_id: "*" }))
      .status,
    400,
  );

  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "agent_grant", {
      agent_id: integration.agent.id,
      site_id: site,
      action: "recordMeterReading",
    }),
  );
  function ordinaryReading(value: number) {
    return {
      value,
      recorded_at: new Date().toISOString(),
      reason: "Shift log",
    };
  }
  async function assertLegacyGrant(phase: string, value: number) {
    for (const target of [spareId, meterId]) {
      const written = await call(
        "POST",
        path(target),
        legacy,
        ordinaryReading(value),
      );
      assert.equal(written.status, 200, `${phase}: ${target}`);
      assert.equal(written.body.written.reading.meter_id, target);
    }
  }
  await assertLegacyGrant("before approval", 15);

  const siteAdmin = await h.person("Test Site Admin");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: siteAdmin,
      roles: ["Admin"],
    }),
  );
  const siteAdminHeaders = h.bearer((await h.signIn(siteAdmin)).token);
  const approved = await ok("POST", approvals, siteAdminHeaders, approvalInput);
  const context: FixedReadingContext = {
    approvalId: approved.approval_id,
    siteId: site,
    agentId: integration.agent.id,
    keyId: approved.key.id,
    meterId,
    sourceRevision: approvalInput.source_revision,
    mappingRevision: approvalInput.mapping_revision,
    minimum: 0,
    maximum: 100,
  };
  const dedicated = h.bearer(approved.key.key);
  await assert.rejects(
    withActor(h.pool, siteAdmin, (tx) =>
      updateRecord(tx, "fixed_reading_approval", approved.approval_id, {
        mapping_revision: "hours/3",
      }),
    ),
    /fixed_reading_approval_is_immutable/,
  );
  const signed = (value: number, eventId = randomUUID(), scope = context) => {
    const recordedAt = new Date().toISOString();
    return {
      approval_id: scope.approvalId,
      event_id: eventId,
      value,
      recorded_at: recordedAt,
      signature: sign(
        null,
        fixedReadingMessage(scope, { eventId, value, recordedAt }),
        privateKey,
      ).toString("base64url"),
    };
  };
  function submit(
    body: ReturnType<typeof signed>,
    target = meterId,
    who = dedicated,
    siteId = site,
  ) {
    return call(
      "POST",
      path(target, siteId),
      { ...who, "x-hum-request-id": body.event_id },
      body,
    );
  }
  await assertLegacyGrant("during approval", 17);
  assert.equal((await call("GET", "/api/sites", dedicated)).status, 403);
  assert.equal(
    (await call("POST", path(meterId), dedicated, ordinaryReading(18))).status,
    400,
  );
  assert.equal(
    (
      await submit(
        { ...signed(18), ...{ reason: "Relabelled reading" } },
        meterId,
        legacy,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call("POST", path(meterId), legacy, {
        ...ordinaryReading(18),
        source: "ai",
      })
    ).status,
    400,
  );
  assert.equal((await submit(signed(18), meterId, legacy)).status, 400);
  assert.equal((await submit(signed(18), spareId)).status, 403);
  assert.ok(
    (await submit(signed(18), meterId, dedicated, otherSite)).status >= 400,
  );
  assert.equal((await submit(signed(101))).status, 403);
  assert.equal((await submit({ ...signed(18), value: 22 })).status, 403);
  assert.equal(
    (
      await submit(
        signed(18, randomUUID(), { ...context, mappingRevision: "hours/3" }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await submit(
        signed(18, randomUUID(), { ...context, sourceRevision: "unknown" }),
      )
    ).status,
    403,
  );
  assert.equal(
    (await submit({ ...signed(18), ...{ source: "ai" } })).status,
    400,
  );

  const sample = signed(20);
  const [first, replay] = await Promise.all([submit(sample), submit(sample)]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(replay, first);
  assert.equal((await submit(signed(21, sample.event_id))).status, 409);
  const saved = first.body.written.reading.id;
  const audit = await h.pool.query(
    `SELECT created_by AS actor FROM audit_entry WHERE table_name = 'meter_reading' AND record_id = $1`,
    [saved],
  );
  assert.deepEqual(audit.rows, [{ actor: integration.agent.id }]);
  const approvalAudit = await h.pool.query(
    "SELECT created_by AS actor FROM audit_entry WHERE table_name = 'fixed_reading_approval' AND record_id = $1",
    [approved.approval_id],
  );
  assert.deepEqual(approvalAudit.rows, [{ actor: siteAdmin }]);

  const submitMcp = (event: ReturnType<typeof signed>) =>
    call(
      "POST",
      "/api/mcp",
      {
        ...dedicated,
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/call",
        "mcp-name": "submit_fixed_meter_reading",
      },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "submit_fixed_meter_reading",
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
          },
          arguments: {
            ...event,
            site_id: site,
            meter_id: meterId,
            call_id: event.event_id,
          },
        },
      },
    );
  const next = signed(23);
  const mcp = await submitMcp(next);
  assert.equal(mcp.status, 200);
  assert.equal(mcp.body.result.isError, false, JSON.stringify(mcp.body));
  const throughApi = await submit(next);
  assert.equal(throughApi.status, 200);
  assert.deepEqual(
    JSON.parse(mcp.body.result.content[0].text),
    throughApi.body,
  );

  const tampered = { ...signed(23), value: 24 };
  const refusedApi = await submit(tampered);
  const refusedMcp = await submitMcp(tampered);
  assert.equal(refusedApi.status, 403);
  assert.equal(refusedMcp.status, 200);
  assert.equal(refusedMcp.body.result.isError, true);
  assert.deepEqual(
    JSON.parse(refusedMcp.body.result.content[0].text),
    refusedApi.body,
  );

  const manual = await call("POST", path(meterId), tech, {
    id: randomUUID(),
    source: "typed",
    value: 24,
    recorded_at: new Date().toISOString(),
  });
  assert.equal(manual.status, 200);
  const revokePath = `${approvals}/${approved.approval_id}`;
  assert.equal((await call("DELETE", revokePath, tech)).status, 403);
  for (const role of roles.filter(
    (role) => role !== "Admin" && role !== "Technician",
  )) {
    const person = await h.person(`Test ${role}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      }),
    );
    const who = h.bearer((await h.signIn(person)).token);
    const denied = role === "Requester" ? 404 : 403;
    assert.equal(
      (await call("POST", approvals, who, approvalInput)).status,
      denied,
      role,
    );
    assert.equal((await call("DELETE", revokePath, who)).status, denied, role);
  }
  await ok("DELETE", revokePath, siteAdminHeaders);
  assert.equal((await submit(sample)).status, 403);
  assert.equal((await submit(signed(25))).status, 403);
  await assertLegacyGrant("after revocation", 25);
  assert.equal(
    (await call("POST", path(meterId), dedicated, ordinaryReading(25))).status,
    400,
  );
  t.diagnostic(
    "Before, during and after approval: existing grants wrote both meters (HTTP 200). Signed API/MCP paths wrote and replayed independently. Manual reading with AI off returned HTTP 200.",
  );

  const replacement = await ok("POST", approvals, admin, approvalInput);
  const replacementContext = {
    ...context,
    approvalId: replacement.approval_id,
    keyId: replacement.key.id,
  };
  const replacementKey = h.bearer(replacement.key.key);
  assert.equal(
    (
      await submit(
        signed(27, sample.event_id, replacementContext),
        meterId,
        replacementKey,
      )
    ).status,
    409,
  );
  await ok(
    "POST",
    `/api/agents/${integration.agent.id}/keys/${replacement.key.id}/revoke`,
    admin,
  );
  assert.equal(
    (
      await submit(
        signed(27, randomUUID(), replacementContext),
        meterId,
        replacementKey,
      )
    ).status,
    401,
  );
  await ok("DELETE", `${approvals}/${replacement.approval_id}`, admin);

  const revised = await ok("POST", approvals, admin, approvalInput);
  const revisedContext = {
    ...context,
    approvalId: revised.approval_id,
    keyId: revised.key.id,
  };
  const revisedKey = h.bearer(revised.key.key);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "meter", meterId, { flag_multiple: 3 }),
  );
  assert.equal(
    (
      await submit(
        signed(28, randomUUID(), revisedContext),
        meterId,
        revisedKey,
      )
    ).status,
    403,
  );
  await ok("DELETE", `${approvals}/${revised.approval_id}`, admin);

  const permission = await ok("POST", approvals, admin, approvalInput);
  const permissionContext = {
    ...context,
    approvalId: permission.approval_id,
    keyId: permission.key.id,
  };
  const permissionKey = h.bearer(permission.key.key);
  const membership = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, integration.agent.id],
  );
  const [member] = membership.rows;
  assert.ok(member);
  const memberId = member.id;
  async function setIntegrationRoles(roles: string[]) {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", memberId, { roles }),
    );
  }
  await setIntegrationRoles(["Viewer"]);
  assert.ok(
    (
      await submit(
        signed(29, randomUUID(), permissionContext),
        meterId,
        permissionKey,
      )
    ).status >= 400,
  );
  await setIntegrationRoles(["Technician"]);
  assert.equal(
    (
      await submit(
        signed(29, randomUUID(), permissionContext),
        meterId,
        permissionKey,
      )
    ).status,
    403,
  );
  await ok("DELETE", `${approvals}/${permission.approval_id}`, admin);

  const racing = await ok("POST", approvals, admin, approvalInput);
  const racingContext = {
    ...context,
    approvalId: racing.approval_id,
    keyId: racing.key.id,
  };
  const racingKey = h.bearer(racing.key.key);
  let inFlight: ReturnType<typeof submit> | undefined;
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "fixed_reading_approval", racing.approval_id, {
      revoked_at: new Date(),
      revoked_by: h.admin,
    });
    inFlight = submit(
      signed(30, randomUUID(), racingContext),
      meterId,
      racingKey,
    );
    const waitUntil = Date.now() + 3000;
    for (;;) {
      const waiting = await h.pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FROM fixed_reading_approval v%'",
      );
      if (waiting.rowCount) break;
      assert.ok(
        Date.now() < waitUntil,
        "the reading waited on the in-flight revocation",
      );
      await new Promise((done) => setTimeout(done, 10));
    }
  });
  assert.equal((await inFlight)?.status, 403);
});
