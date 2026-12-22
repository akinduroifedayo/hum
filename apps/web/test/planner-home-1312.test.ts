import assert from "node:assert/strict";
import { it } from "node:test";
import { defaultPrioritySetting, sampleSession, withRole } from "@hum/session";
import type { CommandId } from "../src/command-menu-model.ts";
import {
  type WebDestinations,
  webHomeDestinations,
} from "../src/home-shortcuts.ts";
import { createPlannerHomeRead } from "../src/planner-home-api.ts";
import { CREW_A, DAY_SHIFT, order, SITE } from "./week-fixtures.ts";

const signal = () => new AbortController().signal;
const body = {
  work_orders: [order({})],
  sub_types: [],
  priority_setting: defaultPrioritySetting,
  shifts: [DAY_SHIFT],
  crews: [CREW_A],
  people: [],
};

const read = (status: number, answer: unknown, asked: string[] = []) =>
  createPlannerHomeRead(SITE, async (path, init) => {
    asked.push(`${init?.method} ${path}`);
    return new Response(JSON.stringify(answer), { status });
  })(signal());

it("reads the week from the site's existing work orders", async () => {
  const asked: string[] = [];
  const answer = await read(200, body, asked);
  assert.deepEqual(asked, [`GET /api/sites/${SITE}/work-orders`]);
  assert.ok(answer.kind === "ok");
  assert.equal(answer.value.site_id, SITE);
  assert.ok(!Number.isNaN(Date.parse(answer.value.as_of)));
  const { work_orders, crews, shifts } = answer.value.data;
  assert.deepEqual(
    [work_orders, crews, shifts].map(([first]) => first?.id),
    [order({}).id, CREW_A.id, DAY_SHIFT.id],
  );
});

it("tells lost access, an ended session, a failure and no connection apart", async () => {
  assert.deepEqual(await read(404, { error: "not_found" }), {
    kind: "lost",
    loss: "access",
  });
  assert.deepEqual(await read(401, { error: "session_ended" }), {
    kind: "lost",
    loss: "session",
  });
  const elsewhere = order({ site_id: CREW_A.id });
  for (const [status, answer] of [
    [500, null],
    [200, { ...body, crews: [{ id: "unreadable" }] }],
    [200, { ...body, work_orders: [elsewhere] }],
  ] as const)
    assert.deepEqual(await read(status, answer), {
      kind: "failed",
      reason: "failed",
    });
  const offline = createPlannerHomeRead(SITE, async () => {
    throw new TypeError("offline");
  });
  assert.deepEqual(await offline(signal()), {
    kind: "failed",
    reason: "no_connection",
  });
});

function destinations(workOrders: boolean) {
  const opened: unknown[] = [];
  const shell: WebDestinations = {
    session: withRole(sampleSession, "Planner"),
    online: true,
    gates: {
      workOrders,
      triage: true,
      notifications: true,
      conflictInbox: true,
      notificationSettings: true,
    },
    runs: {} as Record<CommandId, () => void>,
    openBoard: (board) => opened.push(board),
    settings: {},
    unread: { count: 0, more: false },
  };
  return { opened, ...webHomeDestinations(shell) };
}

it("opens a chosen day on the Planner's Week board, only where the board exists", () => {
  const { opened, assign_work } = destinations(true);
  assign_work?.openDay?.("2026-12-23");
  assert.deepEqual(opened, [{ weekDay: "2026-12-23" }]);
  assert.equal(destinations(false).assign_work, undefined);
});
