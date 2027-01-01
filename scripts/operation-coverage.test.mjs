import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BASELINE,
  checkCoverage,
  csvLine,
  declarationsOf,
  parseCsv,
  readMaps,
  readPlatforms,
  readSources,
  say,
  tokensOf,
} from "./operation-coverage.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const maps = readMaps();
const sources = await readSources();

/** One map with its rows changed. */
function edit(name, change) {
  const rows = parseCsv(maps[name]);
  const head = Object.keys(rows[0]);
  const changed = change(rows) ?? rows;
  return {
    ...maps,
    [name]: `${[head, ...changed.map((row) => head.map((h) => row[h]))]
      .map(csvLine)
      .join("\n")}\n`,
  };
}
const set = (name, find, values) =>
  edit(name, (rows) => {
    const row = rows.find(find);
    assert.ok(row, "the row to change exists");
    Object.assign(row, values);
  });
const add = (name, row) => edit(name, (rows) => [...rows, row]);
const withClient = (file, text) => ({
  ...sources,
  client: new Map([...sources.client, [file, text]]),
});
const said = (m, s) => checkCoverage(m, s).problems.map(say);

/** The only problem there is, as printed. */
function only(m, s) {
  const problems = said(m, s);
  assert.equal(problems.length, 1, problems.join("\n"));
  return problems[0];
}
function has(text, ...parts) {
  for (const part of parts)
    assert.ok(text.includes(part), `"${part}" is missing from:\n${text}`);
}

const PMS = "/api/sites/:siteId/pms";
const newRoute = {
  method: "POST",
  path: "/api/sites/:siteId/pumps",
  code: '{ kind: "action", action: "buildPms" }',
  line: 999,
  roles: "buildPms",
  agent: "not_yet",
};
const newRouteRow = {
  method: "POST",
  "registered path": newRoute.path,
  "permission rule expression": newRoute.code,
  "operation IDs": "OP-671",
  "agent policy": "not_yet",
  "target paths in ID order": "Propose",
  behavior: "untested",
  roles: "buildPms",
  platforms:
    "web unverified | ios excluded: pumps are set up on the web | android excluded: pumps are set up on the web",
};
const newOperation = {
  operation: "OP-671",
  "target path": "Propose",
  task: "add pump",
  basis: "route",
  behavior: "untested",
};
const withRoute = { ...sources, routes: [...sources.routes, newRoute] };
const isPms = (row) => row.method === "GET" && row["registered path"] === PMS;

test("the inventory matches the code, entry for entry", () => {
  const { problems, counts } = checkCoverage(maps, sources);
  assert.deepEqual(problems.map(say), []);
  assert.deepEqual(
    { ...counts, controls: undefined, unknown: undefined },
    {
      operations: 670,
      baseline: 670,
      basis: {
        route: 572,
        "client or sync": 27,
        "derived or manual": 31,
        "target only": 40,
      },
      behavior: { untested: 670 },
      routes: 633,
      routesExcluded: 23,
      agents: { read: 166, person_only: 237, not_yet: 201, write_allowed: 29 },
      sync: 75,
      syncTables: 26,
      clientRows: 42,
      tools: 163,
      moves: 10,
      unreconciled: { web: 873, mobile: 619 },
      controls: undefined,
      unknown: undefined,
    },
  );
});

test("the command passes with no AI key, database or network setting", () => {
  const run = spawnSync(process.execPath, ["scripts/operation-coverage.mjs"], {
    cwd: root,
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  assert.equal(run.status, 0, run.stderr);
  has(run.stdout, "670 operations", "No behavior is checked here");
});

test("a new route fails, naming its role, its platforms and the row to add", () => {
  has(
    only(maps, withRoute),
    "route POST /api/sites/:siteId/pumps isn't mapped",
    "apps/server/src/permissions.ts:999",
    "operation ID, or a reason to exclude it",
    "role: buildPms (buildPms: Planner",
    "platform: web, ios and android",
    "Add a row to specs/hum-ai-routes.csv",
  );
});

test("a new web control fails", () => {
  has(
    only(
      maps,
      withClient(
        "apps/web/src/pumps/PrimePump.tsx",
        "export function PrimePump() {\n  return <button onClick={go} />;\n}\n",
      ),
    ),
    "web control PrimePump isn't mapped",
    "apps/web/src/pumps/PrimePump.tsx:1",
    "operation ID, or a reason to exclude it",
    "role: who may use it",
    "platform: web",
    "specs/hum-ai-surfaces.csv: web,pumps/PrimePump.tsx",
  );
});

test("a new phone control fails and asks for iOS and Android apart", () => {
  const source = "const PrimePump = () => <Press onPress={go} />;\n";
  has(
    only(maps, withClient("apps/mobile/src/pumps/PrimePump.tsx", source)),
    "mobile control PrimePump isn't mapped",
    "platform: ios and android, each on its own",
  );
  const ios = only(
    maps,
    withClient("apps/mobile/src/pumps/PrimePump.ios.tsx", source),
  );
  has(ios, "platform: ios");
  assert.ok(!ios.includes("android"));
});

test("a new control in a file that is already mapped fails too", () => {
  const file = "apps/mobile/src/labels/ScanScreen.tsx";
  has(
    only(
      maps,
      withClient(
        file,
        `${sources.client.get(file)}\nexport const Torch = () => <Press onPress={go} />;\n`,
      ),
    ),
    "mobile control Torch isn't mapped",
  );
});

test("a new sync command fails", () => {
  has(
    only(maps, {
      ...sources,
      sync: [
        ...sources.sync,
        { table: "pm", action: "prime", roles: "skipPmCycle" },
      ],
    }),
    "sync pm prime isn't mapped. (packages/sync/src/registry.ts)",
    "role: skipPmCycle (skipPmCycle: ",
    "platform: web, ios and android",
    "specs/hum-ai-surfaces.csv: sync,pm,prime",
  );
});

test("a new MCP tool fails, whether or not its route is mapped", () => {
  const tool = (route) => ({
    ...sources,
    mcp: [...sources.mcp, { tool: "prime_pump", route }],
  });
  has(
    only(maps, tool(`POST ${PMS}`)),
    "MCP tool prime_pump isn't mapped. (apps/server/src/mcp.ts)",
    `its name beside POST ${PMS}`,
    "role: buildPms",
    "platform: none of its own",
    "specs/hum-ai-routes.csv",
  );
  has(only(maps, tool(null)), "role: unknown, no route rule answers it");
});

test("a new status move fails", () => {
  has(
    only(maps, {
      ...sources,
      mcp: [
        ...sources.mcp,
        { tool: "propose_work_order_status", move: "archive", route: null },
      ],
    }),
    "MCP move propose_work_order_status archive isn't mapped",
    "operation ID: the call it makes has no row",
  );
});

test("a missing role fails with the role the code asks for", () => {
  has(
    only(set("routes", isPms, { roles: "" }), sources),
    `route GET ${PMS} has an incomplete mapping`,
    "role: readSiteRecords (readSiteRecords: Viewer, Technician",
  );
});

test("a missing platform fails, and mobile stands for neither phone", () => {
  has(
    only(
      set("routes", isPms, { platforms: "web unverified | ios unknown" }),
      sources,
    ),
    "platform: android (unverified, unknown or excluded: why)",
  );
  has(
    only(
      set("surfaces", (row) => row.surface === "mobile", {
        platforms: "mobile unverified",
      }),
      sources,
    ),
    "ios and android each on their own, not mobile",
    "platform: ios (",
    "platform: android (",
  );
});

test("an exclusion needs a reason that says something", () => {
  const health = (row) => row["registered path"] === "/health";
  const column = "excluded transport or infrastructure";
  has(
    only(set("routes", health, { [column]: "" }), sources),
    "operation ID, or a reason to exclude it",
  );
  for (const reason of ["n/a", "internal", "no literal match"])
    has(
      only(set("routes", health, { [column]: reason }), sources),
      "exclusion reason that says what it is",
    );
  for (const reason of ["", "no literal match"])
    assert.deepEqual(readPlatforms(`ios excluded: ${reason}`).wrong, [
      "exclusion reason for ios",
    ]);
});

test("a changed rule, agent policy or role is caught; its line isn't", () => {
  const change = (values) => ({
    ...sources,
    routes: sources.routes.map((route) =>
      route.method === "GET" && route.path === PMS
        ? { ...route, ...values }
        : route,
    ),
  });
  has(
    only(maps, change({ code: "buildPms", roles: "buildPms" })),
    `route GET ${PMS} changed since it was mapped`,
    "permission rule expression: was read, now buildPms",
    "role: was readSiteRecords, now buildPms",
  );
  // A named rule that now means something else, though the entry reads the same.
  has(only(maps, change({ roles: "buildPms" })), "role: was readSiteRecords");
  has(
    only(maps, change({ agent: "person_only" })),
    "agent policy: was read, now person_only (apps/server/src/agent-policy.ts)",
  );
  has(
    only(maps, {
      ...sources,
      roles: {
        ...sources.roles,
        skipPmCycle: { allowed: ["Viewer"] },
      },
    }),
    "action skipPmCycle lets other roles through",
    "now Viewer",
    "specs/hum-ai-roles.csv",
  );
  has(
    only(maps, {
      ...sources,
      sync: sources.sync.map((s) =>
        s.table === "pm" ? { ...s, roles: "buildPms" } : s,
      ),
    }),
    "sync pm skip changed since it was mapped",
  );
  assert.deepEqual(said(maps, change({ line: 1 })), []);
});

test("a mapping whose source is gone fails", () => {
  const without = (values) => ({ ...sources, ...values });
  const routes = said(
    maps,
    without({
      routes: sources.routes.filter((r) => r.path !== `${PMS}/:id/raise`),
    }),
  );
  has(routes.join("\n"), `route POST ${PMS}/:id/raise is mapped, but`);
  has(
    only(
      maps,
      without({ sync: sources.sync.filter((s) => s.action !== "skip") }),
    ),
    "sync pm skip is mapped, but packages/sync/src/registry.ts no longer has it",
  );
  has(
    only(
      maps,
      without({ mcp: sources.mcp.filter((m) => m.tool !== "list_pms") }),
    ),
    "MCP tool list_pms is mapped to",
  );
});

test("a mapped client file that is renamed, or loses what it maps, fails", () => {
  const file = "apps/mobile/src/parts/transfer-queue.ts";
  const client = new Map(sources.client);
  const text = client.get(file);
  client.delete(file);
  client.set("apps/mobile/src/parts/moved-queue.ts", text);
  has(
    only(maps, { ...sources, client }),
    `names ${file}, which was deleted or renamed`,
    "specs/hum-ai-surfaces.csv",
  );
  has(
    only(maps, withClient(file, text.replaceAll("transferQueue", "sendQueue"))),
    "transferQueue, which the file no longer declares",
  );
});

test("the list of unreconciled controls only shrinks", () => {
  const file = "apps/web/src/pumps/PrimePump.tsx";
  const primed = withClient(
    file,
    "export const PrimePump = () => <button onClick={go} />;\n",
  );
  has(
    only(
      add("unreconciled", {
        surface: "web",
        source: "pumps/PrimePump.tsx",
        controls: "PrimePump",
      }),
      primed,
    ),
    "web controls lists 874, more than the 873 it began with",
  );
  const gone = new Map(sources.client);
  gone.delete("apps/web/src/LiveAllocatedOrder.tsx");
  has(
    only(maps, { ...sources, client: gone }),
    "web control LiveAllocatedOrder is no longer a control",
    "specs/hum-ai-unreconciled-controls.csv",
  );
});

test("an operation ID the register lacks fails", () => {
  has(
    only(set("routes", isPms, { "operation IDs": "OP-055 OP-999" }), sources),
    "operation OP-999 in specs/hum-ai-register.csv",
  );
});

test("every baseline ID stays, exactly once", () => {
  const at = (rows, id) => rows.findIndex((row) => row.operation === id);
  const gone = said(
    edit("register", (rows) => {
      rows.splice(at(rows, "OP-300"), 1);
    }),
    sources,
  ).join("\n");
  has(gone, "operation OP-300 is gone or was renumbered", "exactly once");

  const twice = said(
    edit("register", (rows) => [...rows, rows[at(rows, "OP-300")]]),
    sources,
  ).join("\n");
  has(twice, "operation OP-300 is there 2 times");

  const moved = said(
    edit("register", (rows) => {
      rows[at(rows, "OP-300")].operation = "OP-671";
    }),
    sources,
  ).join("\n");
  has(moved, "operation OP-300 is gone or was renumbered", "OP-671 is new");

  const swapped = said(
    edit("register", (rows) => {
      rows[0].operation = "OP-002";
      rows[1].operation = "OP-001";
    }),
    sources,
  ).join("\n");
  has(swapped, 'operation OP-001 reads "Read · check masked samples"');
});

test("an operation can't be marked as passed", () => {
  has(
    only(
      set("register", () => true, { behavior: "passed" }),
      sources,
    ),
    "operation OP-001 is incomplete",
    "this map can't hold proof of a pass",
  );
  const pending = checkCoverage(
    set("register", () => true, { behavior: "unsupported" }),
    sources,
  );
  assert.deepEqual(pending.problems, []);
  assert.equal(pending.counts.operations, BASELINE);
});

test("a new operation with a complete mapping passes and keeps the baseline", () => {
  const both = {
    ...add("routes", newRouteRow),
    register: add("register", newOperation).register,
  };
  const { problems, counts } = checkCoverage(both, withRoute);
  assert.deepEqual(problems.map(say), []);
  assert.equal(counts.operations, 671);
  assert.equal(counts.baseline, 670);
});

test("a new operation can't leave a platform unknown", () => {
  const both = {
    ...add("routes", {
      ...newRouteRow,
      platforms: "web unverified | ios unknown | android unknown",
    }),
    register: add("register", newOperation).register,
  };
  has(
    only(both, withRoute),
    "operation OP-671 is new and its mapping isn't settled",
    "platform: ios is unknown",
    "platform: android is unknown",
  );
});

test("an excluded route or control with a specific reason passes", () => {
  assert.deepEqual(
    said(
      add("routes", {
        ...newRouteRow,
        "operation IDs": "",
        "target paths in ID order": "",
        "excluded transport or infrastructure": "pump upload cursor",
        behavior: "internal",
        platforms: "",
      }),
      withRoute,
    ),
    [],
  );
  assert.deepEqual(
    said(
      add("surfaces", {
        surface: "web",
        "source or table": "pumps/PrimePump.tsx",
        action: "close panel",
        excluded: "closes a panel and changes nothing",
        controls: "PrimePump",
        roles: "unknown",
      }),
      withClient(
        "apps/web/src/pumps/PrimePump.tsx",
        "export const PrimePump = () => <button onClick={go} />;\n",
      ),
    ),
    [],
  );
});

test("a control is a declaration whose own JSX takes a gesture", () => {
  const { names, controls } = declarationsOf(
    "a.tsx",
    `// <b onClick={x} />
const text = "onClick={x}";
const Row = memo(function Row() { return <li><b onClick={x} /></li>; });
function Plain() { return <Row onLayout={x} />; }
export default () => <i onPress={x} />;
`,
  );
  assert.deepEqual([...names], ["text", "Row", "Plain", "default"]);
  assert.deepEqual(
    [...controls],
    [
      ["Row", 3],
      ["default", 5],
    ],
  );
});

test("code is compared by its tokens, not its layout", () => {
  assert.equal(
    tokensOf('{\n  kind: "action", // why\n  action: "buildPms",\n},'),
    tokensOf('{ kind: "action", action: "buildPms" }'),
  );
  assert.notEqual(tokensOf("read"), tokensOf("readAssigned"));
});
