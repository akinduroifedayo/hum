import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  type Action,
  can,
  mayMarkCheckOn,
  moveFrom,
  type ReadinessCheck,
  type Role,
} from "@hum/session";
import type { Json } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { assetsOf } from "../src/assets/store.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import { refusalWhy, refusedCardOf } from "../src/work-orders/model.ts";
import {
  checkChoicesOf,
  choiceCommandsOf,
  mayChooseChecksOf,
  readinessLineOf,
  readinessRowsOf,
  startAlertOf,
} from "../src/work-orders/readiness.ts";
import {
  changeReadiness,
  moveWorkOrder,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const LINE = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";
const TECH = {
  id: "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a",
  name: "Tomás Reyes",
  role: "Technician" as const,
};
const CHICAGO = "America/Chicago";
const as =
  (...roles: Role[]) =>
  (a: Action) =>
    roles.some((r) => can(r, a));

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function check(
  name: ReadinessCheck["check"],
  over: Partial<ReadinessCheck> = {},
): ReadinessCheck {
  return {
    check: name,
    met: false,
    note: null,
    applied_by_name: "Priya Nair",
    applied_by_role: "Planner",
    applied_at: "2026-12-06T14:00:00.000Z",
    marked_by: null,
    marked_by_name: null,
    marked_by_role: null,
    marked_at: null,
    ...over,
  };
}

const stored = (checks: ReadinessCheck[]): Json =>
  Object.fromEntries(
    checks.map(({ check: name, ...rest }) => [name, rest as Json]),
  );

function phone(readiness: ReadinessCheck[]): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-ready-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          {
            table: "location",
            row: {
              id: LINE,
              site_id: SITE,
              name: "Line 3",
              version: 1,
              field_versions: {},
              deleted_at: null,
            },
          },
          {
            table: "work_order",
            row: {
              id: ORDER,
              site_id: SITE,
              code: "WO-0041",
              asset_id: null,
              location_id: LINE,
              title: "Fan bearing noise",
              work_type: "corrective",
              sub_type_id: null,
              description: null,
              estimated_hours: null,
              status: "scheduled",
              status_since: "2026-12-06T15:00:00.000Z",
              urgency: "normal",
              priority: 3,
              priority_overridden: false,
              target_from: "2026-12-06T08:00:00.000Z",
              finish_by: "2026-12-13T08:00:00.000Z",
              readiness: stored(readiness),
              created_by: "someone",
              created_at: "2026-12-06T08:00:00.000Z",
              version: 4,
              field_versions: {},
              deleted_at: null,
            },
          },
        ],
      },
    ],
  });
  return store;
}

const shown = (store: DeviceStore) => {
  const order = workOrdersOf(store, SITE, TECH, assetsOf(store, SITE))
    .orders[0];
  assert.ok(order);
  return order;
};

describe("readiness on the phone (#159)", () => {
  it("reads Ready with no checks, Not ready naming the unmet ones, and nothing once Complete or locked", () => {
    assert.equal(
      readinessLineOf({ readiness: [], status: "approved" }),
      "Ready",
    );
    assert.equal(
      readinessLineOf({
        readiness: [check("parts_kitted"), check("permit_or_lockout")],
        status: "scheduled",
      }),
      "Not ready: Parts kitted, Permit or lockout",
    );
    for (const status of ["complete", "closed", "cancelled"] as const) {
      assert.equal(
        readinessLineOf({ readiness: [check("parts_kitted")], status }),
        null,
      );
    }
  });

  it("lists each check with who and when, and gives Mark met only to its roles", () => {
    const order = {
      status: "scheduled" as const,
      readiness: [
        check("machine_available"),
        check("permit_or_lockout", {
          marked_by: "p-1",
          marked_by_name: "Priya Nair",
          marked_by_role: "Planner",
          marked_at: "2026-12-06T16:20:00.000Z",
          note: "Isolator tag missing",
        }),
      ],
    };
    const rows = readinessRowsOf(order, as("Technician"), CHICAGO);
    assert.deepEqual(
      rows.map((r) => [
        r.label,
        r.state,
        r.by,
        r.note,
        r.action?.label ?? null,
      ]),
      [
        [
          "Machine available",
          "Not met",
          "Added by Priya Nair, Planner · 08:00",
          null,
          null,
        ],
        [
          "Permit or lockout",
          "Not met",
          "Set back to not met by Priya Nair, Planner · 10:20",
          "“Isolator tag missing”",
          "Mark met",
        ],
      ],
    );
    for (const role of ["Manager", "Admin", "Viewer"] as const)
      assert.ok(
        readinessRowsOf(order, as(role), CHICAGO).every((r) => !r.action),
        role,
      );
    assert.equal(mayChooseChecksOf(order, as("Supervisor")), true);
    assert.equal(mayChooseChecksOf(order, as("Technician")), false);
    assert.equal(
      mayChooseChecksOf({ status: "in_progress" }, as("Planner")),
      false,
    );
  });

  it("leaves Parts kitted to kit actions and keeps other check controls", () => {
    const order = {
      status: "scheduled" as const,
      readiness: [
        check("parts_kitted"),
        check("parts_kitted", { met: true }),
        check("permit_or_lockout"),
      ],
    };
    assert.deepEqual(
      readinessRowsOf(order, () => true, CHICAGO).map(
        (row) => row.action?.kind ?? null,
      ),
      [null, null, "mark"],
    );
  });

  it("warns on a Not ready start and holds it while permit or lockout isn't met", () => {
    assert.equal(startAlertOf({ readiness: [] }, "WO-0041"), null);
    assert.deepEqual(
      startAlertOf({ readiness: [check("machine_available")] }, "WO-0041"),
      {
        kind: "warn",
        title: "Start WO-0041 while not ready?",
        body: "These checks aren’t met: Machine available. You can still start it.",
      },
    );
    assert.deepEqual(
      startAlertOf({ readiness: [check("permit_or_lockout")] }, "WO-0041"),
      {
        kind: "held",
        title: "WO-0041 can’t start yet",
        body: "Permit or lockout isn’t met. A person must meet it before work starts.",
      },
    );
  });

  it("meets permit or lockout with no signal and starts: both queued in order, shown at once", () => {
    const store = phone([check("permit_or_lockout")]);
    assert.ok(
      changeReadiness(store, ORDER, {
        kind: "readiness_mark",
        check: "permit_or_lockout",
        met: true,
        note: "  ",
      }).ok,
    );
    const met = shown(store);
    assert.equal(met.sync, "saved_on_device");
    assert.equal(met.readiness[0]?.met, true);
    assert.equal(met.readiness[0]?.marked_by_name, "Tomás Reyes");
    assert.equal(readinessLineOf(met), "Ready");
    assert.equal(startAlertOf(met, "WO-0041"), null);
    moveWorkOrder(store, ORDER, moveFrom("scheduled", "start"));
    assert.equal(shown(store).status, "in_progress");
    assert.deepEqual(
      store.outbox().map((e) => e.change.fields),
      [
        {
          kind: "readiness_mark",
          check: "permit_or_lockout",
          met: true,
          note: null,
        },
        { kind: "start", from: "scheduled" },
      ],
    );
    store.close();
  });

  it("never shows a queued start the permit or lockout check holds", () => {
    const store = phone([check("permit_or_lockout")]);
    moveWorkOrder(store, ORDER, moveFrom("scheduled", "start"));
    assert.equal(shown(store).status, "scheduled");
    store.close();
  });

  it("refuses a long note before queueing, and queues the checks a Planner ticked", () => {
    const store = phone([]);
    const long = changeReadiness(store, ORDER, {
      kind: "readiness_mark",
      check: "parts_kitted",
      met: false,
      note: "x".repeat(501),
    });
    assert.deepEqual(long, { ok: false, field: "note", problem: "too_long" });
    const order = shown(store);
    assert.deepEqual(
      checkChoicesOf(order).map((c) => c.applies),
      [false, false, false, false],
    );
    const commands = choiceCommandsOf(
      order,
      new Set(["permit_or_lockout", "machine_available"] as const),
    );
    assert.deepEqual(
      commands.map((c) => c.check),
      ["machine_available", "permit_or_lockout"],
    );
    store.close();
  });

  it("explains a start Hum refused for permit or lockout, and a refused readiness change", () => {
    const store = phone([check("permit_or_lockout")]);
    moveWorkOrder(store, ORDER, moveFrom("scheduled", "start"));
    const [sent] = store.outbox();
    assert.ok(sent);
    store.markUploading([sent.change.change_id]);
    store.applyReceipts([
      {
        change_id: sent.change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "work_order_permit_not_met",
      },
    ]);
    const refused = shown(store);
    assert.equal(refused.sync, "needs_review");
    assert.ok(refused.refusal);
    assert.equal(refusalWhy(refused.refusal, []), "permit");
    const body = refusedCardOf(refused, [], null, CHICAGO).card?.body ?? "";
    assert.match(body, /^You moved WO-0041 to In progress on this phone at /);
    assert.match(
      body,
      /Permit or lockout wasn’t met when it reached Hum\. A person must meet it before work starts\. Nothing else changed\.$/,
    );
    const mark = {
      change_id: "c1",
      reason: "invalid" as const,
      detail: "work_order_readiness_not_applicable",
      move: null,
      priority: null,
      readiness: {
        kind: "readiness_mark" as const,
        check: "parts_kitted" as const,
        met: true,
        note: null,
      },
      made_at: "2026-12-06T16:52:00.000Z",
    };
    assert.equal(
      refusedCardOf({ code: "WO-0041", refusal: mark }, [], null, CHICAGO).card
        ?.body,
      "You marked Parts kitted met on WO-0041 on this phone at 10:52. The readiness checks had already changed, so the change no longer fits. Nothing else changed.",
    );
    store.close();
  });

  it("on assigned work, gives a Technician Mark met on Permit or lockout only when it's theirs (WO rule 8)", () => {
    const plan = { lead_id: "lead", assignee_ids: [], crew_id: "c1" };
    const crews = [{ id: "c1", member_ids: ["crewie"] }];
    const order = {
      status: "scheduled" as const,
      readiness: [check("permit_or_lockout")],
    };
    const label = (who: string, role: Role) => {
      const marks = mayMarkCheckOn(plan, "permit_or_lockout", who, crews, [
        role,
      ]);
      const may = (a: Action) =>
        as(role)(a) && (a !== "markPermitOrLockoutCheck" || marks);
      return readinessRowsOf(order, may, CHICAGO)[0]?.action?.label ?? null;
    };
    assert.equal(label("someone", "Technician"), null);
    assert.equal(label("lead", "Technician"), "Mark met");
    assert.equal(label("crewie", "Technician"), "Mark met");
    assert.equal(label("someone", "Team lead"), "Mark met");
    assert.equal(
      refusalWhy(
        {
          change_id: "c1",
          reason: "invalid",
          detail: "work_order_readiness_not_assigned",
          move: null,
          priority: null,
          readiness: null,
          made_at: "2026-12-06T16:52:00.000Z",
        },
        [],
      ),
      "readinessNotAssigned",
    );
  });

  it("keeps readiness words out of the glossary's banned list: never Blocked or Gated", () => {
    const texts = [
      workOrderCopy.readiness,
      workOrderCopy.readinessNone,
      workOrderCopy.startHeld("Machine available"),
      workOrderCopy.startWarn("Parts kitted"),
      workOrderCopy.startTitle("WO-1"),
      workOrderCopy.startHeldTitle("WO-1"),
      workOrderCopy.chooseIntro,
      workOrderCopy.setBackIntro("WO-1"),
      workOrderCopy.why.permit,
      workOrderCopy.why.readiness,
    ];
    assertNoBannedTerms(texts);
  });
});
