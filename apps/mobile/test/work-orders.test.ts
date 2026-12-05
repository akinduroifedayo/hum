import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  type Action,
  can,
  emptyDraft,
  moveFrom,
  type Role,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import {
  mayReopen,
  moveRows,
  newWorkOrderOf,
  refusalWhy,
} from "../src/work-orders/model.ts";
import {
  assetWorkOf,
  createWorkOrder,
  discardRefusal,
  editWorkOrder,
  eventsOf,
  moveWorkOrder,
  subTypesOf,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const ORG = "0b7e2f4a-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const LINE = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const MOTOR = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const FAN = "3d4e5f60-7182-4930-a4b5-c6d7e8f90123";
const PULLED = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";
const ME = {
  id: "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a",
  name: "Priya Nair",
  role: "Planner" as const,
};

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

function phone(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-work-"));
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
          row("location", { id: LINE, site_id: SITE, name: "Line 3" }),
          row("work_sub_type", {
            id: "5b1e0c2d-3f4a-4b5c-8d6e-7f8091a2b3c4",
            organisation_id: ORG,
            work_type: "corrective",
            name: "Belts and drives",
          }),
          row("work_order", {
            id: PULLED,
            site_id: SITE,
            code: "WO-0041",
            asset_id: FAN,
            location_id: LINE,
            title: "Fan bearing noise",
            work_type: "corrective",
            sub_type_id: null,
            description: null,
            estimated_hours: 1.5,
            status: "scheduled",
            status_since: "2026-12-02T08:00:00.000Z",
            created_by: "someone",
            created_at: "2026-12-01T08:00:00.000Z",
          }),
          ...(
            [
              ["created", null, "approved", "2026-12-01T08:00:00.000Z"],
              ["moved", "approved", "planned", "2026-12-01T09:00:00.000Z"],
              ["moved", "planned", "scheduled", "2026-12-02T08:00:00.000Z"],
            ] as const
          ).map(([kind, from, to, at], i) =>
            row("work_order_event", {
              id: `6f607182-93a4-4b52-c6d7-e8f9012345${String(i).padStart(2, "0")}`,
              site_id: SITE,
              work_order_id: PULLED,
              kind,
              from_status: from,
              to_status: to,
              reason: null,
              role: "Planner",
              company_role: false,
              actor_name: "Priya Nair",
              made_at: null,
              made_offline: false,
              created_at: at,
            }),
          ),
        ],
      },
    ],
  });
  return store;
}

const input = {
  asset_id: MOTOR,
  location_id: LINE,
  title: " Replace drive belt ",
  work_type: "corrective" as const,
  sub_type_id: null,
  description: "  ",
  estimated_hours: 2.5,
};

describe("work orders on the phone (#155)", () => {
  it("makes one with no signal: Approved, no code yet, saved on device, with its created date", () => {
    const store = phone();
    const made = createWorkOrder(store, SITE, input);
    assert.ok(made.ok);
    const { orders, pending } = workOrdersOf(store, SITE, ME);
    const order = orders.find((w) => w.id === made.id);
    assert.equal(order?.status, "approved");
    assert.equal(order?.code, null);
    assert.equal(order?.title, "Replace drive belt");
    assert.equal(order?.description, null);
    assert.equal(order?.sync, "saved_on_device");
    assert.deepEqual(
      eventsOf(store, made.id, pending).map((e) => [e.kind, e.made_offline]),
      [["created", true]],
    );
    const sent = store.outbox()[0]?.change;
    assert.equal(sent?.op, "create");
    assert.equal(sent?.fields.status, "approved");
    store.close();
  });

  it("shows queued moves the way Hum will, each dated on the phone and made offline", () => {
    const store = phone();
    assert.ok(moveWorkOrder(store, PULLED, moveFrom("scheduled", "start")).ok);
    assert.ok(
      moveWorkOrder(store, PULLED, moveFrom("in_progress", "complete")).ok,
    );
    const { orders, pending } = workOrdersOf(store, SITE, ME);
    assert.equal(orders.find((w) => w.id === PULLED)?.status, "complete");
    assert.deepEqual(
      eventsOf(store, PULLED, pending).map((e) => [
        e.to_status,
        e.made_offline,
      ]),
      [
        ["approved", false],
        ["planned", false],
        ["scheduled", false],
        ["in_progress", true],
        ["complete", true],
      ],
    );
    store.close();
  });

  it("asks for a reason before moving back or cancelling, and for a title before saving an edit", () => {
    const store = phone();
    assert.deepEqual(
      moveWorkOrder(store, PULLED, moveFrom("scheduled", "back", "  ")),
      { ok: false, field: "reason", problem: "blank" },
    );
    assert.deepEqual(editWorkOrder(store, PULLED, { title: "" }), {
      ok: false,
      field: "title",
      problem: "blank",
    });
    assert.equal(store.outbox().length, 0, "nothing queued");
    assert.ok(editWorkOrder(store, PULLED, { estimated_hours: 3 }).ok);
    assert.deepEqual(store.outbox()[0]?.change.base, { estimated_hours: 0 });
    store.close();
  });

  it("keeps a refused move on the work order as Needs review with the plain reason, until it is discarded", () => {
    const store = phone();
    moveWorkOrder(store, PULLED, moveFrom("scheduled", "start"));
    const [sent] = store.outbox();
    assert.ok(sent);
    store.markUploading([sent.change.change_id]);
    store.applyReceipts([
      {
        change_id: sent.change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "work_order_locked",
      },
    ]);
    const refused = workOrdersOf(store, SITE, ME).orders.find(
      (w) => w.id === PULLED,
    );
    assert.equal(refused?.sync, "needs_review");
    assert.equal(refused?.status, "scheduled", "the move isn't shown");
    assert.ok(refused?.refusal);
    assert.equal(refusalWhy(refused.refusal), "locked");
    assert.deepEqual(refused.refusal.move, moveFrom("scheduled", "start"));
    discardRefusal(store, refused.refusal);
    assert.equal(
      workOrdersOf(store, SITE, ME).orders.find((w) => w.id === PULLED)
        ?.refusal,
      null,
    );
    store.close();
  });

  it("reads the company's sub-types, kept beside every site", () => {
    const store = phone();
    assert.deepEqual(
      subTypesOf(store).map((s) => s.name),
      ["Belts and drives"],
    );
    store.close();
  });

  it("lists an asset's open work and history, its child assets included", () => {
    const store = phone();
    const made = createWorkOrder(store, SITE, input);
    assert.ok(made.ok);
    const { orders } = workOrdersOf(store, SITE, ME);
    const work = assetWorkOf(orders, MOTOR, [
      { id: MOTOR, parent_id: null },
      { id: FAN, parent_id: MOTOR },
    ]);
    assert.equal(work.childAssets, 1);
    assert.deepEqual(work.open.map((w) => w.title).sort(), [
      "Fan bearing noise",
      "Replace drive belt",
    ]);
    assert.deepEqual(work.history, []);
    store.close();
  });
});

describe("Change status on the phone (144-21, 144-37)", () => {
  const as = (role: Role) => (a: Action) => can(role, a);
  it("shows only the moves a role may make, and asks before the ones that need it", () => {
    assert.deepEqual(
      moveRows("scheduled", as("Technician")).map((r) => r.label),
      ["In progress"],
    );
    assert.deepEqual(
      moveRows("scheduled", as("Supervisor")).map((r) => [r.label, r.asks]),
      [
        ["In progress", false],
        ["Back to Planned…", true],
        ["Cancel work order…", true],
      ],
    );
    assert.deepEqual(
      moveRows("complete", as("Supervisor")).map((r) => [r.label, r.asks]),
      [
        ["Closed", true],
        ["Back to In progress…", true],
      ],
    );
    assert.deepEqual(moveRows("closed", as("Supervisor")), []);
    assert.ok(mayReopen("closed", as("Supervisor")));
    assert.ok(!mayReopen("closed", as("Planner")));
    assert.deepEqual(moveRows("approved", as("Viewer")), []);
  });

  it("says who can reopen in the Close alert", () => {
    assert.equal(
      workOrderCopy.closeBody,
      "Closing locks the work order. If something comes up later, a supervisor, manager or admin can reopen it with a reason.",
    );
  });

  it("puts a new work order on an asset in that asset's location", () => {
    const assets = [{ id: MOTOR, location_id: LINE }];
    assert.equal(
      newWorkOrderOf(
        emptyDraft({ on: "asset", asset_id: MOTOR, title: "x" }),
        assets,
      )?.location_id,
      LINE,
    );
    assert.equal(newWorkOrderOf(emptyDraft({ on: "asset" }), assets), null);
  });

  it("keeps out the words the glossary bans", () => {
    const texts = Object.values(workOrderCopy).flatMap((v) =>
      typeof v === "string"
        ? [v]
        : typeof v === "function"
          ? [(v as (...a: unknown[]) => string)("WO-1042", "planned", "x", "y")]
          : Object.values(v).map(String),
    );
    assertNoBannedTerms(texts);
  });
});
