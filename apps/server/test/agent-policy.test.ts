import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  AGENT_KEY_PREFIX,
  agentCallReason,
  parseAgentCallError,
} from "@hum/session";
import { agentCall } from "../src/agent-policy.ts";
import type { AgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";

const SERVICES = [
  "auth",
  "sync",
  "sites",
  "locations",
  "people",
  "assetTypes",
  "assets",
  "meters",
  "pms",
  "routes",
  "audit",
  "labels",
  "conflicts",
  "ai",
  "flags",
  "workOrders",
  "similarFixSummaries",
  "approvalBriefs",
  "media",
  "documents",
  "requests",
  "comments",
  "requestSuggestions",
  "weekDrafts",
  "readyAlternatives",
  "weekPms",
  "backlog",
  "backlogViews",
  "imports",
  "firstWeek",
  "firstWeekSuggestions",
  "homePins",
  "homeReportPins",
  "homeFilters",
  "homeWidgets",
  "homeLayouts",
  "homeDefaults",
  "ask",
  "reportBuilder",
  "reportDraftAsks",
  "reportFormulas",
  "reportLibrary",
  "reportOverviewViews",
  "reportOwnership",
  "reportRelationships",
  "reportRuns",
  "chartInsights",
  "sitePerformance",
  "reportHandovers",
  "reportExports",
  "reportSchedules",
  "reportSharing",
  "reportSnapshots",
  "reportTrash",
  "reportVersions",
  "pmCompliance",
  "pmComplianceViews",
  "pmDrafts",
  "pmIntervalProposals",
  "aiAcceptance",
  "nameplate",
  "labour",
  "timeSheetExports",
  "notifications",
  "notificationSettings",
  "deliveryLog",
  "mailSetup",
  "webhookSetup",
  "push",
  "agentProposals",
  "outsideWritePreview",
] as const;

/** Fails the test if a refused call reaches any service but the key check. */
function untouched(name: string): never {
  return new Proxy(
    {},
    {
      get: (_, method) => () => {
        throw new Error(`${name}.${String(method)} ran for a refused call`);
      },
    },
  ) as never;
}

const sampleKey = `${AGENT_KEY_PREFIX}${"S".repeat(43)}`;
const authenticate: AgentsService["authenticate"] = async (key) =>
  key === sampleKey ? { agentId: randomUUID(), keyId: randomUUID() } : null;

function fullApp() {
  return createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...Object.fromEntries(SERVICES.map((n) => [n, untouched(n)])),
      agents: {
        authenticate,
        rowsAt: untouched("agents"),
        detail: untouched("agents"),
        add: untouched("agents"),
        changeRoles: untouched("agents"),
        issueKey: untouched("agents"),
        revokeKey: untouched("agents"),
      },
    } as never,
  });
}

/** Every route the full app serves, once each. */
function servedRoutes(app: ReturnType<typeof createApp>) {
  const seen = new Map<string, { method: string; path: string }>();
  for (const r of app.routes)
    if (r.method !== "ALL") seen.set(`${r.method} ${r.path}`, r);
  return [...seen.values()];
}

const concrete = (pattern: string) =>
  pattern.replace(/:[A-Za-z]+/g, () => randomUUID());

// Most of these answer an agent with a proposal for a person (#572, #575,
// #1472, #1473), and a program withdraws only its own comment;
// the MCP endpoint judges each tool call inside it as its own call (#574).
const ALLOWED = [
  "POST /api/sites/:siteId/audit/exports",
  "POST /api/sites/:siteId/labels",
  "POST /api/sync/pull",
  "POST /api/sites/:siteId/work-orders",
  "PATCH /api/work-orders/:id",
  "POST /api/work-orders/:id/priority",
  ...[
    "plan",
    "schedule",
    "start",
    "complete",
    "close",
    "back",
    "reopen",
    "cancel",
    "hold",
    "resume",
  ].map((kind) => `POST /api/work-orders/:id/${kind}`),
  "POST /api/sites/:siteId/assets",
  "PATCH /api/assets/:id",
  "POST /api/sites/:siteId/locations",
  "PATCH /api/locations/:id",
  "POST /api/requests/:id/decision",
  "POST /api/sites/:siteId/meters/:id/readings",
  "POST /api/work-orders/:id/comments",
  "PATCH /api/work-orders/:id/comments/:commentId",
  "POST /api/work-orders/:id/comments/:commentId/withdraw",
  "POST /api/sites/:siteId/requests",
  "POST /api/mcp",
];

describe("what a call made with an agent's key may do (#571, AI rule 7)", () => {
  it("refuses every registered write outside the allowlist through the app, before any service runs", async () => {
    const app = fullApp();
    const writes = servedRoutes(app).filter((r) => r.method !== "GET");
    assert.ok(writes.length > 100, "the walk saw the whole app");
    const refused: Record<string, string> = {};
    for (const { method, path } of writes) {
      const name = `${method} ${path}`;
      if (ALLOWED.includes(name)) {
        assert.equal(agentCall(method, path), "write_allowed", name);
        continue;
      }
      const res = await app.request(`http://hum.test${concrete(path)}`, {
        method,
        headers: {
          authorization: `Bearer ${sampleKey}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      assert.equal(res.status, 403, name);
      const body = parseAgentCallError(await res.json());
      assert.ok(body, name);
      assert.equal(body.reason, agentCallReason(body.error));
      refused[name] = body.error;
    }
    assert.deepEqual(
      Object.entries(refused)
        .filter(([, code]) => code === "person_only")
        .map(([name]) => name)
        .sort(),
      [
        "DELETE /api/push/device",
        "DELETE /api/sites/:siteId/backlog-views/:id",
        "DELETE /api/sites/:siteId/home-layout-names/:id",
        "DELETE /api/sites/:siteId/home-layouts/:surface/draft",
        "DELETE /api/sites/:siteId/home-pins/:id",
        "DELETE /api/sites/:siteId/pm-compliance-views/:id",
        "DELETE /api/sites/:siteId/report-drafts/:id",
        "DELETE /api/sites/:siteId/report-folders/:id",
        "DELETE /api/sites/:siteId/report-folders/:id/people/:personId",
        "DELETE /api/sites/:siteId/report-handovers/:id",
        "DELETE /api/sites/:siteId/report-overview-views/:id",
        "DELETE /api/sites/:siteId/report-snapshots/:id/readers/:personId",
        "DELETE /api/sites/:siteId/reports/:id/blocks/:personId",
        "DELETE /api/sites/:siteId/reports/:id/grants/:personId",
        "DELETE /api/sites/:siteId/webhooks/:id",
        "PATCH /api/agents/:id/roles",
        "PATCH /api/sites/:siteId/home-filters",
        "PATCH /api/sites/:siteId/home-pins/:id/filters",
        "PATCH /api/sites/:siteId/home-report-pins/:id/filters",
        "PATCH /api/sites/:siteId/report-library/:id",
        "POST /api/agent-proposals/:id/confirm",
        "POST /api/agent-proposals/:id/reject",
        "POST /api/agent-proposals/:id/undo",
        "POST /api/agent-proposals/:id/undo-hold",
        "POST /api/agents",
        "POST /api/agents/:id/keys",
        "POST /api/agents/:id/keys/:keyId/revoke",
        "POST /api/auth/sign-in",
        "POST /api/auth/sign-out",
        "POST /api/comments",
        "POST /api/comments/:id/versions",
        "POST /api/document-versions/:id/approve",
        "POST /api/first-week/report-opened",
        "POST /api/first-week/suggestion",
        "POST /api/links/:token",
        "POST /api/notifications/read",
        "POST /api/people",
        "POST /api/people/:id/end-access",
        "POST /api/people/:id/link",
        "POST /api/people/:id/restore",
        "POST /api/people/:id/unlock",
        "POST /api/push/device",
        "POST /api/requester/labels/:token/matches",
        "POST /api/requester/requests",
        "POST /api/setup",
        "POST /api/setup/restore/check",
        "POST /api/setup/restore/confirm",
        "POST /api/setup/restore/finish",
        "POST /api/setup/restore/prepare",
        "POST /api/setup/restore/start",
        "POST /api/setup/restore/stop",
        "POST /api/sites/:siteId/guests",
        "POST /api/sites/:siteId/import-matches",
        "POST /api/sites/:siteId/imports",
        "POST /api/sites/:siteId/imports/:id/summary",
        "POST /api/sites/:siteId/imports/:id/undo",
        "POST /api/sites/:siteId/imports/ask",
        "POST /api/sites/:siteId/imports/attachments/:id/cancel",
        "POST /api/sites/:siteId/imports/preview",
        "POST /api/sites/:siteId/imports/proposals",
        "POST /api/sites/:siteId/imports/read",
        "POST /api/sites/:siteId/people/invite",
        "POST /api/sites/:siteId/report-combinations",
        "POST /api/sites/:siteId/report-drafts/:id/publish",
        "POST /api/sites/:siteId/report-drafts/ask",
        "POST /api/sites/:siteId/report-handovers/:id/summary",
        "POST /api/sites/:siteId/report-runs",
        "POST /api/sites/:siteId/report-runs/:id/cancel",
        "POST /api/sites/:siteId/report-runs/:id/exports",
        "POST /api/sites/:siteId/report-runs/:id/exports/:exportId/cancel",
        "POST /api/sites/:siteId/report-trash/:id/restore",
        "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries/:deliveryId/retry",
        "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/pause",
        "POST /api/sites/:siteId/reports/:id/schedules/:scheduleId/resume",
        "POST /api/sites/:siteId/reports/:id/schedules/preview",
        "POST /api/sites/:siteId/reports/:id/trash",
        "POST /api/sites/:siteId/reports/:id/versions/:revision/restore",
        "POST /api/sites/:siteId/webhooks",
        "POST /api/sites/:siteId/webhooks/:id/new-secret",
        "POST /api/sites/:siteId/webhooks/:id/pause",
        "POST /api/sites/:siteId/webhooks/:id/resume",
        "POST /api/sites/:siteId/webhooks/:id/switch-on",
        "POST /api/sites/:siteId/webhooks/:id/test",
        "POST /api/sites/:siteId/webhooks/deliveries/resend",
        "POST /api/sync/ended-guest",
        "POST /api/work-order-approvals/:id/brief",
        "POST /api/work-order-approvals/:id/decision",
        "POST /api/work-order-approvals/:id/reassign",
        "POST /api/work-order-approvals/:id/seen",
        "POST /api/work-orders/:id/readiness/:check/mark",
        "POST /api/work-orders/:id/submit-approval",
        "PUT /api/agents/:id/grants",
        "PUT /api/agents/:id/read-only",
        "PUT /api/first-week/completion-seen",
        "PUT /api/first-week/steps/:step",
        "PUT /api/first-week/visibility",
        "PUT /api/notification-settings",
        "PUT /api/setup/restore/part",
        "PUT /api/sites/:siteId/backlog-views/:id",
        "PUT /api/sites/:siteId/home-layout-names/:id",
        "PUT /api/sites/:siteId/home-layouts/:surface",
        "PUT /api/sites/:siteId/home-layouts/:surface/draft",
        "PUT /api/sites/:siteId/home-pins/:id",
        "PUT /api/sites/:siteId/home-report-pins/:id",
        "PUT /api/sites/:siteId/home-start",
        "PUT /api/sites/:siteId/home-starting-layout",
        "PUT /api/sites/:siteId/home-starting-layout/phone",
        "PUT /api/sites/:siteId/home-widgets/:id",
        "PUT /api/sites/:siteId/imports/attachments/:id",
        "PUT /api/sites/:siteId/people/:id/email",
        "PUT /api/sites/:siteId/pm-compliance-views/:id",
        "PUT /api/sites/:siteId/pm-compliance/dismissal",
        "PUT /api/sites/:siteId/report-drafts/:id",
        "PUT /api/sites/:siteId/report-folders/:id",
        "PUT /api/sites/:siteId/report-folders/:id/people/:personId",
        "PUT /api/sites/:siteId/report-formulas/:id",
        "PUT /api/sites/:siteId/report-handovers/:id",
        "PUT /api/sites/:siteId/report-overview-views/:id",
        "PUT /api/sites/:siteId/report-runs/:id/dismissal",
        "PUT /api/sites/:siteId/report-snapshots/:id",
        "PUT /api/sites/:siteId/report-snapshots/:id/readers/:personId",
        "PUT /api/sites/:siteId/report-templates/:id",
        "PUT /api/sites/:siteId/report-transfers/:id",
        "PUT /api/sites/:siteId/reports/:id",
        "PUT /api/sites/:siteId/reports/:id/audiences",
        "PUT /api/sites/:siteId/reports/:id/blocks/:personId",
        "PUT /api/sites/:siteId/reports/:id/grants/:personId",
        "PUT /api/sites/:siteId/reports/:id/schedules/:scheduleId",
        "PUT /api/sites/:siteId/reports/:id/views/:viewId",
        "PUT /api/sites/:siteId/webhooks/:id",
        "PUT /api/sites/:siteId/webhooks/private-addresses",
        "PUT /api/work-orders/:id/readiness/:check",
      ],
    );
    assert.ok(
      Object.values(refused).every(
        (code) => code === "person_only" || code === "not_yet_for_agents",
      ),
    );
    for (const name of [
      "POST /api/sites/:siteId/ask",
      // Only a person settles a flag, voids a reading or records a rollover (#1472).
      "POST /api/sites/:siteId/meters/:id/decisions",
      "POST /api/sites/:siteId/assets/:id/meters",
      "POST /api/sites/:siteId/pm-compliance/recovery/review",
      "POST /api/sites/:siteId/pm-compliance/recovery/confirm",
      "POST /api/sites/:siteId/weeks/:weekStart/recovery-plan/confirm",
    ])
      assert.equal(refused[name], "not_yet_for_agents", name);
    // Deciding Hum's interval proposal edits the PM (#526).
    for (const verb of ["approve", "dismiss"])
      assert.equal(
        refused[
          `POST /api/sites/:siteId/pms/:id/interval-proposal/:proposalId/${verb}`
        ],
        "not_yet_for_agents",
      );
  });

  it("reads every GET but a person's own account", () => {
    const reads = servedRoutes(fullApp()).filter((r) => r.method === "GET");
    const notRead = Object.fromEntries(
      reads
        .map(({ path }) => [path, agentCall("GET", path)] as const)
        .filter(([, call]) => call !== "read"),
    );
    assert.deepEqual(notRead, {
      "/api/setup": "person_only",
      "/api/setup/restore/upload": "person_only",
      "/api/setup/restore/progress": "person_only",
      "/api/session": "person_only",
      "/api/session/status": "person_only",
      "/api/links/:token": "person_only",
      "/api/guest/work-orders": "person_only",
      "/api/requester/labels/:token": "person_only",
      "/api/public/requests/:token/refusals": "person_only",
      "/api/sites/:siteId/my-requests": "person_only",
      "/api/sites/:siteId/my-requests/labels": "person_only",
      "/api/first-week": "person_only",
      // Who recorded each stop. An agent reads the asset's current stop (#1734).
      "/api/assets/:id/downtime": "person_only",
      // Who recorded and answered each stop, and who disagreed (#1736).
      "/api/sites/:siteId/stop-impact": "person_only",
      "/api/notifications": "person_only",
      "/api/notifications/waiting": "person_only",
      "/api/notifications/:id": "person_only",
      "/api/notifications/:id/work-orders": "person_only",
      "/api/notification-settings": "person_only",
      "/api/push/wakes/:wakeId": "person_only",
      "/api/sites/:siteId/agent-proposals": "person_only",
      // Where an agent's own writes would go (#1801): the site's Admin decides that.
      "/api/sites/:siteId/outside-write-preview": "person_only",
      "/api/sites/:siteId/backlog-views": "person_only",
      "/api/sites/:siteId/import-matches": "person_only",
      "/api/sites/:siteId/imports": "person_only",
      "/api/sites/:siteId/imports/:id": "person_only",
      "/api/sites/:siteId/webhooks": "person_only",
      "/api/sites/:siteId/webhooks/deliveries": "person_only",
      "/api/sites/:siteId/webhooks/deliveries/:deliveryId": "person_only",
      "/api/sites/:siteId/webhooks/accounts": "person_only",
      "/api/sites/:siteId/webhooks/private-addresses": "person_only",
      "/api/sites/:siteId/webhooks/:id": "person_only",
      "/api/sites/:siteId/imports/:id/undo": "person_only",
      "/api/sites/:siteId/home-pins": "person_only",
      "/api/sites/:siteId/home-report-pins": "person_only",
      "/api/sites/:siteId/home-filters": "person_only",
      "/api/sites/:siteId/home-widgets": "person_only",
      "/api/sites/:siteId/pm-compliance-views": "person_only",
      "/api/sites/:siteId/report-overview-views": "person_only",
      "/api/sites/:siteId/home-layout-names": "person_only",
      "/api/sites/:siteId/home-layouts/:surface": "person_only",
      "/api/sites/:siteId/home-layouts/:surface/draft": "person_only",
      "/api/sites/:siteId/monitor/shortages": "person_only",
      "/api/sites/:siteId/monitor/:widget": "person_only",
      "/api/sites/:siteId/monitor/pins/:id": "person_only",
      "/api/sites/:siteId/home-start": "person_only",
      "/api/sites/:siteId/reports/:id/views": "person_only",
      "/api/sites/:siteId/reports/:id/grants": "person_only",
      "/api/sites/:siteId/reports/:id/sharing": "person_only",
      "/api/sites/:siteId/reports/:id/versions": "person_only",
      "/api/sites/:siteId/reports/:id/versions/:revision": "person_only",
      "/api/sites/:siteId/reports/:id/dependents": "person_only",
      "/api/sites/:siteId/report-trash": "person_only",
      "/api/sites/:siteId/reports/:id/schedules": "person_only",
      "/api/sites/:siteId/reports/:id/schedules/:scheduleId/deliveries":
        "person_only",
      "/api/sites/:siteId/report-drafts": "person_only",
      "/api/sites/:siteId/report-handovers": "person_only",
      "/api/sites/:siteId/report-handovers/:id": "person_only",
      "/api/sites/:siteId/report-formulas": "person_only",
      "/api/sites/:siteId/report-combinations/fields": "person_only",
      "/api/sites/:siteId/report-library": "person_only",
      "/api/sites/:siteId/report-folders/:id/people": "person_only",
      "/api/sites/:siteId/report-folders/:id/reports/:reportId/rights":
        "person_only",
      "/api/sites/:siteId/report-transfers": "person_only",
      "/api/sites/:siteId/report-activity": "person_only",
      "/api/sites/:siteId/report-templates": "person_only",
      "/api/sites/:siteId/report-runs/:id": "person_only",
      "/api/sites/:siteId/report-runs/:id/opened": "person_only",
      "/api/sites/:siteId/report-runs/:id/evidence": "person_only",
      "/api/sites/:siteId/report-runs/:id/exports": "person_only",
      "/api/sites/:siteId/report-runs/:id/exports/:exportId": "person_only",
      "/api/sites/:siteId/report-runs/:id/exports/:exportId/file":
        "person_only",
      "/api/sites/:siteId/reports/:id/snapshots": "person_only",
      "/api/sites/:siteId/report-snapshots/:id": "person_only",
      "/api/sites/:siteId/report-snapshots/:id/evidence": "person_only",
      "/api/sites/:siteId/report-snapshots/:id/readers": "person_only",
      "/api/sites/:siteId/report-runs/:id/explanation": "person_only",
      "/api/sites/:siteId/pm-compliance/explanation": "person_only",
      "/api/work-orders/:id/estimated-cost-suggestion": "person_only",
      "/api/work-orders/:id/part-shortage-fills": "person_only",
      "/api/sites/:siteId/weeks/:weekStart/ready-alternatives": "person_only",
      "/api/sites/:siteId/work-order-approvals": "person_only",
      "/api/work-order-approvals/:id": "person_only",
      "/api/work-order-approvals/:id/brief": "person_only",
      "/api/work-order-approvals/:id/similar-fixes": "person_only",
    });
    // Neither a part change nor asking what came of one is an agent's (#1766).
    for (const path of ["part-reservations", "part-shortage-fills"])
      for (const step of ["", "/preview", "/resolve"])
        assert.equal(
          agentCall("POST", `/api/work-orders/:id/${path}${step}`),
          "not_yet",
        );
    // The work order itself, its estimated cost included, stays readable (#1469).
    assert.equal(agentCall("GET", "/api/work-orders/:id"), "read");
    for (const path of [
      "/api/sites/:siteId/pms/:id/interval-proposal",
      "/api/sites/:siteId/ai-acceptance",
      // A record's proposals read as the work order's do (#575).
      "/api/work-orders/:id/agent-proposals",
      "/api/assets/:id/agent-proposals",
      "/api/locations/:id/agent-proposals",
      "/api/requests/:id/agent-proposals",
    ])
      assert.ok(
        reads.some((r) => r.path === path),
        path,
      );
    assert.equal(agentCall("HEAD", "/api/sites"), "read");
    assert.equal(agentCall("HEAD", "/api/session"), "person_only");
    assert.equal(
      agentCall("HEAD", "/api/work-orders/:id/estimated-cost-suggestion"),
      "person_only",
    );
    // A key reads the AI's lines over similar fixes; a person has them written (#1477).
    const lines = "/api/work-orders/:id/similar-fixes/summary";
    assert.deepEqual(
      ["GET", "HEAD", "POST"].map((method) => agentCall(method, lines)),
      ["read", "read", "not_yet"],
    );
    assert.equal(
      agentCall("HEAD", "/api/sites/:siteId/my-requests"),
      "person_only",
    );
  });

  it("refuses a person's own requests and Monitor to an agent's key, through the app, before any service runs", async () => {
    const app = fullApp();
    const own = servedRoutes(app).filter(({ path }) =>
      /^\/api\/sites\/:siteId\/(?:my-requests|monitor)(?:\/|$)/.test(path),
    );
    const names = own.map(({ method, path }) => `${method} ${path}`);
    assert.deepEqual(names.sort(), [
      "GET /api/sites/:siteId/monitor/:widget",
      "GET /api/sites/:siteId/monitor/pins/:id",
      "GET /api/sites/:siteId/monitor/shortages",
      "GET /api/sites/:siteId/my-requests",
      "GET /api/sites/:siteId/my-requests/labels",
    ]);
    for (const { path } of own) {
      const res = await app.request(`http://hum.test${concrete(path)}`, {
        headers: { authorization: `Bearer ${sampleKey}` },
      });
      assert.equal(res.status, 403, path);
      assert.equal(
        parseAgentCallError(await res.json())?.error,
        "person_only",
        path,
      );
      assert.equal(agentCall("HEAD", path), "person_only", path);
    }
  });

  it("refuses every import call to an agent's key, HEAD included, before any service runs (#1471)", async () => {
    const app = fullApp();
    const own = servedRoutes(app).filter(({ path }) =>
      path.startsWith("/api/sites/:siteId/import"),
    );
    assert.deepEqual(
      own.map(({ method, path }) => `${method} ${path}`).sort(),
      [
        "GET /api/sites/:siteId/import-matches",
        "GET /api/sites/:siteId/imports",
        "GET /api/sites/:siteId/imports/:id",
        "GET /api/sites/:siteId/imports/:id/undo",
        "POST /api/sites/:siteId/import-matches",
        "POST /api/sites/:siteId/imports",
        "POST /api/sites/:siteId/imports/:id/summary",
        "POST /api/sites/:siteId/imports/:id/undo",
        "POST /api/sites/:siteId/imports/ask",
        "POST /api/sites/:siteId/imports/attachments/:id/cancel",
        "POST /api/sites/:siteId/imports/preview",
        "POST /api/sites/:siteId/imports/proposals",
        "POST /api/sites/:siteId/imports/read",
        "PUT /api/sites/:siteId/imports/attachments/:id",
      ],
    );
    for (const { method, path } of own)
      for (const verb of method === "GET" ? ["GET", "HEAD"] : [method]) {
        const res = await app.request(`http://hum.test${concrete(path)}`, {
          method: verb,
          headers: {
            authorization: `Bearer ${sampleKey}`,
            "content-type": "application/json",
          },
          ...(verb === "POST" && { body: "{}" }),
        });
        assert.equal(res.status, 403, `${verb} ${path}`);
        assert.equal(agentCall(verb, path), "person_only", `${verb} ${path}`);
        if (verb !== "HEAD")
          assert.equal(
            parseAgentCallError(await res.json())?.error,
            "person_only",
            `${verb} ${path}`,
          );
      }
  });

  it("judges a path by the route Hono matched: one no route answers is refused as a write", async () => {
    const app = fullApp();
    for (const path of [
      "/api/sync/pull/",
      "/api/sync//pull",
      "/api/sync/pull%2F",
      "/api/sites/x/labels/extra",
    ]) {
      const res = await app.request(`http://hum.test${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${sampleKey}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      assert.equal(res.status, 403, path);
      assert.equal(
        ((await res.json()) as { error: string }).error,
        "not_yet_for_agents",
      );
    }
    assert.equal(agentCall("POST", null), "not_yet");
    assert.equal(agentCall("GET", null), "read");
    assert.equal(agentCall("post", "/api/sync/pull"), "write_allowed");
  });

  it("refuses a key it can't read, however sent, without trying a session", async () => {
    const app = fullApp();
    for (const authorization of [
      `Bearer ${AGENT_KEY_PREFIX}short`,
      `bearer ${sampleKey}`,
      `Bearer  ${sampleKey}`,
      `Bearer ${sampleKey} extra`,
      `Basic ${sampleKey}`,
      `Bearer ${AGENT_KEY_PREFIX}${"T".repeat(43)}`,
    ]) {
      const res = await app.request("http://hum.test/api/sites", {
        headers: { authorization, cookie: "hum_session=sample-cookie" },
      });
      assert.equal(res.status, 401, authorization);
      assert.equal(
        ((await res.json()) as { error: string }).error,
        "key_refused",
      );
    }
  });

  it("refuses every key when the server runs without agents", async () => {
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: Object.fromEntries(
        SERVICES.map((n) => [n, untouched(n)]),
      ) as never,
    });
    const res = await app.request("http://hum.test/api/sites", {
      headers: { authorization: `Bearer ${sampleKey}` },
    });
    assert.equal(res.status, 401);
  });
});
