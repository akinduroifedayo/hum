import assert from "node:assert/strict";
import { it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import {
  createSiteHome,
  siteHomeScope,
  siteHomeView,
} from "@hum/session/site-home";
import {
  SITE_FIGURE_IDS,
  SITE_FIGURES,
  type SiteFigureId,
} from "@hum/session/site-performance";
import { siteHomeReads } from "../src/home/performance-api.ts";
import { type LiftKind, liftOf } from "../src/home/role-today.ts";

const SERVER = "https://hum.example.test";
const answer = (missed: SiteFigureId | null) => ({
  site_id: "s 1",
  as_of: "2026-12-22T12:00:00.000Z",
  range: { from: "2026-11-23", to: "2026-12-22" },
  comparison: { from: "2026-10-24", to: "2026-11-22" },
  figures: SITE_FIGURE_IDS.map((id) => ({
    id,
    state: "read",
    value: 2,
    target:
      id === missed
        ? { state: "off_target", applied: 1, entered: 1 }
        : { state: "no_target_set" },
    change: { state: "missing_history", recorded_from: null },
    left_out: 0,
    definition: [],
    money:
      SITE_FIGURES[id].unit === "money"
        ? { currency: "EUR", excludes_labour: false }
        : null,
  })),
});
const request = {
  id: "r1",
  site_id: "s 1",
  version: 1,
  status: "pending",
  terms: { total_cost: "10.00", stock_units: 1, currency: "EUR" },
  part_name: "Example Seal",
  vendor_name: "Example Supplies",
  part_bin_id: "bin",
  jobs: [],
  order: null,
  available_actions: ["approve", "reject"],
};

function phone(reply: (path: string) => [status: number, body: unknown]) {
  const calls: string[] = [];
  const reads = siteHomeReads(SERVER, "token", "s 1", {
    fetch: async (url, init) => {
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer token",
      );
      const path = url.slice(SERVER.length);
      calls.push(`${init.method} ${path}`);
      const [status, body] = reply(path);
      return new Response(JSON.stringify(body), { status });
    },
  });
  return { reads, calls };
}
async function home(
  role: "Manager" | "Viewer",
  reply: Parameters<typeof phone>[0],
) {
  const { reads, calls } = phone(reply);
  const made = createSiteHome();
  await made.open(
    siteHomeScope(withRole(sampleSession, role), "person", reads),
  );
  return { made, calls, view: siteHomeView(made.state()) };
}
const live: Parameters<typeof phone>[0] = (path) =>
  path.includes("purchase-requests")
    ? [200, { requests: [request], next: null }]
    : [200, answer("downtime")];

it("puts a Manager's measures before approvals and names what the review opens", async () => {
  const { view, calls } = await home("Manager", live);
  assert.deepEqual(view.sections, ["measures", "approvals"]);
  assert.equal(view.lead?.measure, "downtime");
  assert.partialDeepStrictEqual(view.approvals?.rows, [
    { kind: "request", id: "r1" },
  ]);
  assert.deepEqual(calls.sort(), [
    "GET /api/sites/s%201/performance",
    "GET /api/sites/s%201/purchase-requests",
  ]);
});

it("gives Home's one lift to running work, then the miss, then an approval", async () => {
  const lift = (own: readonly LiftKind[], view: { lifts: LiftKind[] }) =>
    liftOf([...own, ...view.lifts]);
  const { view } = await home("Manager", live);
  assert.equal(lift(["personalWork"], view), "personalWork");
  assert.equal(lift([], view), "offTarget");
  const calm = await home("Manager", (path) =>
    path.includes("purchase-requests") ? live(path) : [200, answer(null)],
  );
  assert.equal(lift([], calm.view), "approval");
});

it("asks for a Viewer's measures alone", async () => {
  const { view, calls } = await home("Viewer", live);
  assert.deepEqual(calls, ["GET /api/sites/s%201/performance"]);
  assert.equal(view.measures.length, 6);
  assert.equal(view.approvals, null);
});

it("clears on lost access, and keeps no value from an answer it can't read", async () => {
  const lost = await home("Viewer", () => [404, { error: "not_found" }]);
  assert.equal(lost.view.status, "lost");
  const unread = await home("Viewer", () => [200, { figures: [] }]);
  assert.equal(unread.view.status, "failed");
  assert.deepEqual(unread.view.measures, []);
  const elsewhere = await home("Viewer", () => [
    200,
    { ...answer("downtime"), site_id: "elsewhere" },
  ]);
  assert.equal(elsewhere.view.status, "failed");
  assert.deepEqual(elsewhere.view.measures, []);
});
