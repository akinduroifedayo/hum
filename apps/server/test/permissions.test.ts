import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { isRole, permissions, type Role } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import { Hono } from "hono";
import { agentCall } from "../src/agent-policy.ts";
import { createApp } from "../src/app.ts";
import { MCP_READS } from "../src/mcp-reads.ts";
import { ROUTE_RULES } from "../src/permissions.ts";
import { createRouteGate } from "../src/route-gate.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Services = NonNullable<Parameters<typeof createApp>[0]["services"]>;

const unused = {} as never;

/**
 * Every service the app takes, the optional ones too: the app leaves out the
 * routes of a service it isn't given, and a route left out is one this file
 * can't check. `Record` over the keys makes typecheck fail on a new service
 * missing here.
 */
const everyService: Record<keyof Services, never> = {
  access: unused,
  auth: unused,
  sync: unused,
  sites: unused,
  locations: unused,
  people: unused,
  assetTypes: unused,
  assets: unused,
  parts: unused,
  partMovements: unused,
  serialSpareInspection: unused,
  vendors: unused,
  purchasing: unused,
  openingBalances: unused,
  partTransfers: unused,
  meters: unused,
  pms: unused,
  routes: unused,
  audit: unused,
  labels: unused,
  conflicts: unused,
  ai: unused,
  flags: unused,
  workOrders: unused,
  similarFixSummaries: unused,
  approvalBriefs: unused,
  media: unused,
  documents: unused,
  requests: unused,
  comments: unused,
  requestSuggestions: unused,
  weekDrafts: unused,
  weekPms: unused,
  weekConflicts: unused,
  readyAlternatives: unused,
  backlog: unused,
  workMovement: unused,
  backlogViews: unused,
  homePins: unused,
  homeReportPins: unused,
  homeFilters: unused,
  homeWidgets: unused,
  homeLayouts: unused,
  homeDefaults: unused,
  automationRules: unused,
  ruleDrafts: unused,
  ask: unused,
  reportBuilder: unused,
  reportDraftAsks: unused,
  reportFormulas: unused,
  reportLibrary: unused,
  reportOverviewViews: unused,
  reportOwnership: unused,
  reportRelationships: unused,
  reportRuns: unused,
  chartInsights: unused,
  sitePerformance: unused,
  reportHandovers: unused,
  reportExports: unused,
  fullExports: unused,
  reportSchedules: unused,
  reportSharing: unused,
  reportSnapshots: unused,
  reportTrash: unused,
  reportVersions: unused,
  pmCompliance: unused,
  pmComplianceViews: unused,
  pmCoverage: unused,
  repeatBreakdowns: unused,
  pmDrafts: unused,
  pmIntervalProposals: unused,
  aiAcceptance: unused,
  labour: unused,
  timeSheetExports: unused,
  nameplate: unused,
  closeOutDrafts: unused,
  notifications: unused,
  notificationSettings: unused,
  deliveryLog: unused,
  mailSetup: unused,
  machineFeeds: unused,
  machineIngest: unused,
  webhookSetup: unused,
  push: unused,
  agents: unused,
  firstWeek: unused,
  firstWeekSuggestions: unused,
  imports: unused,
  agentProposals: unused,
  outsideWritePreview: unused,
  fixedReadings: unused,
  restoreSetup: unused,
};

/** Writes that need no role, each by name with the rule that allows it. */
const WRITES_WITHOUT_A_ROLE = new Set([
  // Anyone reports by the label's link, and follows that one request by its
  // own link: its photos and its email updates (Roles rule 7).
  "POST /api/public/requests",
  "PUT /api/public/requests/:token/photos/:id/parts/:index",
  "POST /api/public/requests/:token/stop-emails",
  // Each person's own read marks, choices and phone (Notifications rules 1,
  // 4 and 11: read marks are not changes to a record).
  "POST /api/notifications/read",
  "PUT /api/notification-settings",
  // The first Admin's own list; the service checks they are still that Admin.
  "PUT /api/first-week/steps/:step",
  "PUT /api/first-week/visibility",
  "PUT /api/first-week/completion-seen",
  "POST /api/first-week/report-opened",
  "POST /api/first-week/suggestion",
  "POST /api/push/device",
  "DELETE /api/push/device",
  // First run, before anyone has a role: refused once Hum is set up, and held
  // to the one upload the browser's restore cookie names (#1487).
  "POST /api/setup/restore/prepare",
  "POST /api/setup/restore/start",
  "PUT /api/setup/restore/part",
  "POST /api/setup/restore/stop",
  "POST /api/setup/restore/check",
  "POST /api/setup/restore/confirm",
  "POST /api/setup/restore/finish",
]);

const FILE = "a file, which a key downloads over the API";

/** Protected reads with no MCP tool, each with the reason. Any other needs one. */
const NOT_FOR_KEYS: readonly (readonly [RegExp, string])[] = [
  [
    /^\/api\/(?:session|notifications|notification-settings|push\/wakes)(?:\/|$)/,
    "a person's own sign-in, inbox and phone",
  ],
  [
    /^\/api\/(?:guest|requester)\/|\/my-requests(?:\/|$)|\/refusals$/,
    "a guest's or requester's own view",
  ],
  [
    /^\/api\/sites\/:siteId\/agent-proposals$/,
    "the queue a person decides; an agent reads its own and each record's",
  ],
  [
    /\/(?:backlog|pm-compliance|report-overview)-views$/,
    "a person's own saved views",
  ],
  [
    /\/home-(?:pins|report-pins|filters|widgets|layout-names|layouts|start)(?:\/|$)|\/monitor\//,
    "a person's own Home and Monitor; the records behind them have their reads",
  ],
  [
    /\/report-(?:drafts|templates|formulas|combinations|runs|handovers|library|folders|transfers|activity|trash|snapshots)(?:\/|$)/,
    "a person's own report work; a key reads the published report and its numbers",
  ],
  [
    /\/reports\/:id\/(?:views|grants|sharing|versions|dependents|schedules|snapshots)(?:\/|$)/,
    "how a report's owner edits, shares and sends it",
  ],
  [
    /\/pm-compliance\/explanation$/,
    "chart Insights, with a person's dismissals",
  ],
  [/^\/api\/first-week$/, "the first Admin's own setup list"],
  [
    /^\/api\/sites\/:siteId\/import(?:s|-matches)(?:\/|$)/,
    "imports and saved matches contain the Admin's file values",
  ],
  [
    /^\/api\/sites\/:siteId\/webhooks(?:\/|$)/,
    "an Admin's own setup, and an address can hold a token; an agent never chooses where Hum sends",
  ],
  [
    /^\/api\/sites\/:siteId\/machine-feeds(?:\/|$)/,
    "an Admin's own setup, with what a gateway sent that Hum didn't accept",
  ],
  [
    /^\/api\/sites\/:siteId\/assets\/:id\/machine-signals$/,
    "what machines sent goes to people only, until an agent's use of it is decided",
  ],
  [
    /^\/api\/full-exports(?:\/|$)/,
    "every site and every person's history in one file, which only a company-level Admin makes and downloads; a key reads the records themselves",
  ],
  [
    /^\/api\/sites\/:siteId\/off-since-restore$/,
    "what an Admin has to switch on again after a restore",
  ],
  [
    /^\/api\/sites\/:siteId\/outside-write-preview$/,
    "which outside programs' writes would move to review, for the Admin who decides it",
  ],
  [
    /^\/api\/assets\/:id\/downtime$/,
    "who recorded each stop, for a person correcting or linking one; a key reads the asset's current stop and the downtime numbers",
  ],
  [
    /^\/api\/sites\/:siteId\/stop-impact$/,
    "who recorded and answered each stop, and who disagreed; a key reads the asset's current stop and the downtime numbers",
  ],
  [
    /^\/api\/work-orders\/:id\/estimated-cost-suggestion$/,
    "helps a person type an estimate; a key reads the stored estimated cost",
  ],
  [
    /^\/api\/work-orders\/:id\/part-shortage-fills$/,
    "helps a Planner pick who gives up a part; a key reads the reservations and the week's conflicts",
  ],
  [
    /^\/api\/sites\/:siteId\/weeks\/:weekStart\/ready-alternatives$/,
    "helps a Planner pick what fills an opening; a key reads the work orders, the crews and the week's conflicts",
  ],
  [
    /^\/api\/sites\/:siteId\/work-order-approvals$|^\/api\/work-order-approvals\//,
    "who an approval waits for, who decided and why; only a person decides, and a key hears just that a start is refused",
  ],
  [
    /\/(?:content|main-photo\/:photoId)$|^\/api\/flag-photos\/|\/audit\/exports\/:id$|\/time-sheet(?:\/exports\/:pressId)?$/,
    FILE,
  ],
];

/** Every route the full app serves, as `METHOD /path`. Building it calls no service. */
function servedRoutes(): string[] {
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: everyService,
  });
  return [
    ...new Set(
      app.routes
        .filter((r) => r.method !== "ALL")
        .map((r) => `${r.method} ${r.path}`),
    ),
  ];
}

describe("every server action has an explicit permission rule (#67)", () => {
  it("offers a key every protected read, over MCP too, or says why not (#1467)", () => {
    const reads = Object.entries(ROUTE_RULES).flatMap(([route, rule]) =>
      route.startsWith("GET ") && rule.kind !== "public"
        ? [route.slice(4)]
        : [],
    );
    const why = (path: string) =>
      NOT_FOR_KEYS.filter(([route]) => route.test(path)).map(([, why]) => why);
    const offered = [...MCP_READS.map((tool) => tool.path), "/api/comments"];
    assert.deepEqual(
      reads.filter((path) => why(path).length === 0).sort(),
      [...offered].sort(),
      "Give a new record read an MCP tool in mcp-reads.ts and a case in key-reads.test.ts, or say in NOT_FOR_KEYS why no key gets it.",
    );
    for (const path of offered)
      assert.equal(agentCall("GET", path), "read", path);
    for (const [route, reason] of NOT_FOR_KEYS) {
      const paths = reads.filter((path) => route.test(path));
      assert.ok(paths.length > 0, `${route} is stale`);
      for (const path of paths)
        assert.equal(
          agentCall("GET", path),
          reason === FILE ? "read" : "person_only",
          path,
        );
    }
  });

  it("lists a rule for each route the app serves", () => {
    const unclassified = servedRoutes().filter((r) => !(r in ROUTE_RULES));
    assert.deepEqual(
      unclassified,
      [],
      "add each route to ROUTE_RULES in src/permissions.ts",
    );
  });

  it("lists no rule for a route that no longer exists", () => {
    const served = new Set(servedRoutes());
    assert.deepEqual(
      Object.keys(ROUTE_RULES).filter((r) => !served.has(r)),
      [],
    );
  });

  it("names a row of the role table for each action rule", () => {
    for (const [route, rule] of Object.entries(ROUTE_RULES)) {
      if (rule.kind === "action")
        assert.ok(rule.action in permissions, `${route}: ${rule.action}`);
      if (rule.kind === "anyOf")
        for (const action of rule.actions)
          assert.ok(action in permissions, `${route}: ${action}`);
      if (rule.kind === "roles")
        for (const role of rule.roles)
          assert.ok(isRole(role), `${route}: ${role}`);
    }
  });

  it("keeps every change that writes records behind a role, never a public or identity rule", () => {
    for (const [route, rule] of Object.entries(ROUTE_RULES)) {
      if (rule.kind !== "public" && rule.kind !== "identity") continue;
      const [method, path] = route.split(" ");
      const exempt =
        method === "GET" ||
        path === "/api/setup" ||
        path?.startsWith("/api/auth/") ||
        path === "/api/links/:token" ||
        WRITES_WITHOUT_A_ROLE.has(route) ||
        // A read sent as POST (#177, #304). It writes nothing the caller
        // asks for: before reading it finishes Review choices whose undo
        // window has passed (Conflict Inbox "Undo"; the server timer does the
        // same, and the reviewer already made the choice), and it refreshes
        // the session's last-seen time as every signed-in route does.
        route === "POST /api/sync/pull" ||
        // Writes nothing itself: each tool call is its own /api call (#574).
        route === "POST /api/mcp";
      assert.ok(exempt, `${route} writes with no role rule`);
    }
  });

  it("has each table a device may write name a role table row, not just membership", () => {
    for (const entry of SYNC_REGISTRY) {
      if (entry.ops.length === 0) continue;
      assert.ok(
        "needs" in entry &&
          (typeof entry.needs === "string" ? [entry.needs] : entry.needs).every(
            (action) => action in permissions,
          ),
        `${entry.table} syncs writes with no role rule`,
      );
    }
  });
});

describe("the route gate enforces ROUTE_RULES where a request enters", () => {
  let h: SyncHarness;
  let viewer: string;
  let site: string;
  let elsewhere: string;
  let token: string;
  let requesterToken: string;

  before(async () => {
    h = await startSyncHarness();
    viewer = await h.person("Val Viewer");
    const requester = await h.person("Rae Requester");
    site = (await h.createSite("Example Parts Plant", [viewer])).id;
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: requester,
        roles: ["Requester"],
      }),
    );
    elsewhere = (await h.createSite("Other Plant", [])).id;
    token = (await h.signIn(viewer)).token;
    requesterToken = (await h.signIn(requester)).token;
  });
  after(() => h?.close());

  const send = (path: string, init: { method?: string; token?: string } = {}) =>
    h.app.request(`http://hum.test${path}`, {
      method: init.method ?? "GET",
      headers: {
        "content-type": "application/json",
        ...(init.token ? h.bearer(init.token) : {}),
      },
      ...(init.method && init.method !== "GET" ? { body: "{}" } : {}),
    });

  // Read by any reader, written by a narrower row: one route module on the
  // typed gate (part transfers) and one still inline in app.ts (storerooms),
  // whose handler still answers role refusals by its own contract.
  const paths = (siteId: string) => [
    `/api/sites/${siteId}/part-transfers`,
    `/api/sites/${siteId}/storerooms`,
  ];

  it("answers 401 without a session, before any role is read", async () => {
    for (const path of paths(site))
      assert.equal((await send(path)).status, 401, path);
    // An identity rule needs a session too; a public one doesn't.
    assert.equal((await send("/api/sites")).status, 401);
    assert.equal((await send("/api/health")).status, 200);
  });

  it("answers 404 for a site the person can't see or a malformed site id", async () => {
    for (const path of [...paths(elsewhere), ...paths("not-a-site")]) {
      const res = await send(path, { token });
      assert.equal(res.status, 404, path);
      assert.deepEqual(await res.json(), { error: "not_found" });
    }
  });

  it("refuses a typed route's role rule: 403 for a reader, not found for anyone who can't read the site", async () => {
    const path = `/api/sites/${site}/part-transfers`;
    const reader = await send(path, { method: "POST", token });
    assert.equal(reader.status, 403);
    assert.deepEqual(await reader.json(), { error: "role_refused" });
    for (const method of ["GET", "POST"]) {
      const res = await send(path, { method, token: requesterToken });
      assert.equal(res.status, 404, method);
      assert.deepEqual(await res.json(), { error: "not_found" });
    }
  });

  it("lets an allowed call through to its handler", async () => {
    for (const path of paths(site))
      assert.equal((await send(path, { token })).status, 200, path);
  });

  it("settles a record rule with the handler's target", async () => {
    const app = new Hono();
    const gate = createRouteGate(app, {
      pool: h.appPool,
      identify: async () => ({
        identity: { person_id: viewer, device_id: viewer, client: "web" },
        agent: false,
      }),
      endedGuest: async (c) => c.json({ error: "signed_out" }, 401),
    });
    const held = (...roles: Role[]) => ({
      siteId: site,
      heldRoles: { company: null, site: roles },
    });
    const targets = new Map([
      ["planner", held("Planner")],
      ["viewer", held("Viewer")],
      ["none", held()],
    ]);
    gate.routes.post("/api/work-orders/:id/plan", (c, auth) => c.json(auth), {
      resolveTarget: async (c) => targets.get(c.req.param("id") ?? "") ?? null,
    });
    const status = async (id: string) =>
      (
        await app.request(`http://hum.test/api/work-orders/${id}/plan`, {
          method: "POST",
        })
      ).status;
    assert.equal(await status("planner"), 200);
    assert.equal(await status("viewer"), 403);
    assert.equal(await status("none"), 404);
    assert.equal(await status("missing"), 404);
  });

  it("keeps every agent off a gate that forbids them, and only their writes off a record's (#1467)", async () => {
    const statuses = async (agent: boolean, writesOnly: boolean) => {
      const app = new Hono();
      const { middleware, routes } = createRouteGate(app, {
        pool: h.appPool,
        identify: async () => ({
          identity: { person_id: h.admin, device_id: h.admin, client: "web" },
          agent,
        }),
        endedGuest: async (c) => c.json({ error: "signed_out" }, 401),
      });
      app.use("/api/*", middleware);
      const gate = writesOnly
        ? routes.forbidAgentWrites()
        : routes.forbidAgents();
      gate.get("/api/sites/:siteId/storerooms", (c) => c.json({}));
      gate.put("/api/sites/:siteId/hold-reasons", (c) => c.json({}));
      const seen = [];
      for (const [method, path] of [
        ["GET", "storerooms"],
        ["HEAD", "storerooms"],
        ["PUT", "hold-reasons"],
      ]) {
        const url = `http://hum.test/api/sites/${site}/${path}`;
        seen.push((await app.request(url, { method })).status);
      }
      return seen;
    };
    assert.deepEqual(await statuses(false, false), [200, 200, 200]);
    assert.deepEqual(await statuses(true, false), [403, 403, 403]);
    assert.deepEqual(await statuses(true, true), [200, 200, 403]);
  });
});
