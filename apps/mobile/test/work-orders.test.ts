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
  sampleSession,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { sheetLayout } from "../src/shell/layout.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import {
  barCodeOf,
  codeOf,
  mayReopen,
  moveRows,
  newWorkOrderOf,
  noWorkOrdersOf,
  placeOf,
  reasonScreenOf,
  refusalWhy,
  refusedCardOf,
  statusLine,
  stepDots,
  stepName,
  stepRows,
  unbroken,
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

const PULLED_ORDER = {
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
  urgency: "normal",
  priority: 3,
  priority_overridden: false,
  target_from: "2026-12-01T08:00:00.000Z",
  finish_by: "2026-12-08T08:00:00.000Z",
  created_by: "someone",
  created_at: "2026-12-01T08:00:00.000Z",
};

/** A later pull: the work order at `version` with `changes`, and any new events. */
function pullAgain(
  store: DeviceStore,
  version: number,
  changes: Record<string, Json>,
  events: SyncedRow[] = [],
) {
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: `c${version}`,
        more: false,
        rows: [
          {
            table: "work_order",
            row: {
              field_versions: {},
              deleted_at: null,
              ...PULLED_ORDER,
              ...changes,
              version,
            },
          },
          ...events,
        ],
      },
    ],
  });
}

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
          row("work_order", PULLED_ORDER),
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
              from_priority: null,
              to_priority: kind === "created" ? 3 : null,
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
  urgency: "normal" as const,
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

  it("reads Uploading once Hum applies a move, and Synced only when the pulled copy holds it (#263)", () => {
    const store = phone();
    moveWorkOrder(store, PULLED, moveFrom("scheduled", "start"));
    const shown = () => {
      const order = workOrdersOf(store, SITE, ME).orders.find(
        (w) => w.id === PULLED,
      );
      return [order?.sync, order?.status];
    };
    const [sent] = store.outbox();
    assert.ok(sent);
    store.markUploading([sent.change.change_id]);
    store.applyReceipts([
      {
        change_id: sent.change.change_id,
        outcome: "applied",
        record_version: 2,
        field_versions: { status: 2 },
        conflicts: [],
      },
    ]);
    assert.deepEqual(shown(), ["uploading", "in_progress"]);
    pullAgain(store, 2, {
      status: "in_progress",
      status_since: "2026-12-03T08:00:00.000Z",
    });
    assert.deepEqual(shown(), ["synced", "in_progress"]);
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
    assert.equal(
      refusalWhy(refused.refusal, eventsOf(store, PULLED, [])),
      "locked",
      "nothing pulled yet says what locked it",
    );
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

describe("Today for a role that can't read work orders", () => {
  it("shows a Requester a plain note naming the site, not a load error", () => {
    const as = (role: Role) => ({ ...sampleSession, rolesAt: { D02: [role] } });
    assert.deepEqual(noWorkOrdersOf(as("Requester")), {
      title: "No work orders to show",
      body: "Your role at Dallas Plant 02 doesn’t include work orders.",
    });
    for (const role of ["Viewer", "Technician", "Planner"] as const)
      assert.equal(noWorkOrdersOf(as(role)), null, role);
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

  it("opens Change status tall at accessibility sizes, with Cancel in the iOS top bar", () => {
    assert.deepEqual(sheetLayout("ios", 1), {
      detent: "fit",
      cancel: "bottom",
    });
    assert.deepEqual(sheetLayout("ios", 1.786), {
      detent: "large",
      cancel: "top",
    });
    assert.deepEqual(sheetLayout("ios", 3.571), {
      detent: "large",
      cancel: "top",
    });
    assert.deepEqual(sheetLayout("android", 1.3), {
      detent: "fit",
      cancel: null,
    });
    assert.deepEqual(sheetLayout("android", 2), {
      detent: "large",
      cancel: null,
    });
  });

  it("names who closes after Complete", () => {
    assert.equal(
      moveRows("in_progress", as("Technician"))[0]?.effect,
      "The work is done. A supervisor, manager or admin closes it next.",
    );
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
        emptyDraft({
          on: "asset",
          asset_id: MOTOR,
          title: "x",
          urgency: "normal",
        }),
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

describe("the work order page on the phone (144-20 to 144-32)", () => {
  const LONDON = "Europe/London";
  const pulled = (store: DeviceStore) => {
    const { orders, pending } = workOrdersOf(store, SITE, ME);
    const order = orders.find((w) => w.id === PULLED);
    assert.ok(order);
    return { order, events: eventsOf(store, PULLED, pending) };
  };

  function refusedMove(store: DeviceStore) {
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
  }

  it("dates the status and each step with the time, even where formatToParts drops it as Hermes on iOS does", () => {
    const real = Intl.DateTimeFormat.prototype.formatToParts;
    Intl.DateTimeFormat.prototype.formatToParts = function (date) {
      return real
        .call(this, date)
        .filter((p) => p.type !== "hour" && p.type !== "minute");
    };
    const store = phone();
    try {
      const { order, events } = pulled(store);
      assert.equal(statusLine(order, events, LONDON), "since Wed 2 Dec, 08:00");
      assert.deepEqual(
        stepRows(order.status, events, LONDON).map((s) => s.date),
        ["1 Dec 08:00", "1 Dec 09:00", "2 Dec 08:00", "–", "–", "–"],
      );
    } finally {
      Intl.DateTimeFormat.prototype.formatToParts = real;
      store.close();
    }
  });

  it("draws done steps as filled dots, the current one as a 2px ring and future ones hollow with a dash", () => {
    const store = phone();
    moveWorkOrder(store, PULLED, moveFrom("scheduled", "start"));
    const { order, events } = pulled(store);
    const rows = stepRows(order.status, events, LONDON);
    assert.deepEqual(
      rows.map((s) => [s.label, s.state, s.offline]),
      [
        ["Approved", "done", false],
        ["Planned", "done", false],
        ["Scheduled", "done", false],
        ["In progress", "current", true],
        ["Complete", "future", false],
        ["Closed", "future", false],
      ],
    );
    assert.deepEqual(stepDots.done, { size: 8, filled: true, ring: 0 });
    assert.equal(stepDots.current.ring, 2);
    assert.equal(stepDots.current.filled, false);
    assert.equal(stepDots.future.filled, false);
    assert.ok(stepDots.current.ring > stepDots.future.ring);
    assert.equal(rows.at(-1)?.date, "–");
    store.close();
  });

  it("keeps a step's name on one line, so it never breaks mid-word", () => {
    assert.equal(stepName.lines, 1);
  });

  it("shows a refused change as one card with Discard and Settle in Conflict Inbox", () => {
    const store = phone();
    refusedMove(store);
    const { order } = pulled(store);
    const review = { fields: [], itemId: "item-1" };
    const { card, banner } = refusedCardOf(order, [], review, LONDON);
    assert.equal(banner, null, "no second card");
    assert.equal(card?.title, "Your change wasn’t applied");
    assert.match(
      card?.body ?? "",
      /^You moved WO-0041 to In progress on this phone at \d\d:\d\d\. It was already locked when it reached Hum\. Nothing else changed\.$/,
    );
    assert.deepEqual(
      card?.actions.map((a) => a.label),
      ["Discard", "Settle in Conflict Inbox"],
    );
    assert.equal(card?.settleId, "item-1");
    const clash = { fields: ["title"], itemId: "item-2" };
    assert.equal(refusedCardOf(order, [], clash, LONDON).banner, clash);
    store.close();
  });

  const lockEvent = (kind: "cancelled" | "closed", reason: string | null) =>
    row("work_order_event", {
      id: "6f607182-93a4-4b52-c6d7-e8f901234599",
      site_id: SITE,
      work_order_id: PULLED,
      kind,
      from_status: "scheduled",
      to_status: kind,
      reason,
      role: "Supervisor",
      company_role: false,
      actor_name: "Sam Kim",
      made_at: null,
      made_offline: false,
      created_at: "2026-12-03T08:00:00.000Z",
    });

  it("says a refused move met a work order that had already been cancelled", () => {
    const store = phone();
    refusedMove(store);
    pullAgain(store, 2, { status: "cancelled" }, [
      lockEvent("cancelled", "Duplicate of WO-0040"),
    ]);
    const { order, events } = pulled(store);
    assert.match(
      refusedCardOf(order, events, null, LONDON).card?.body ?? "",
      /\. It had already been cancelled, and it’s locked\. Nothing else changed\.$/,
    );
    store.close();
  });

  it("says a refused move met a work order that had already been closed", () => {
    const store = phone();
    refusedMove(store);
    pullAgain(store, 2, { status: "closed" }, [lockEvent("closed", null)]);
    const { order, events } = pulled(store);
    assert.match(
      refusedCardOf(order, events, null, LONDON).card?.body ?? "",
      /\. It had already been closed, and it’s locked\. Nothing else changed\.$/,
    );
    store.close();
  });

  it("makes Cancel work order the destructive action and Keep work order the plain one", () => {
    const cancel = reasonScreenOf("cancel", "WO-0041", "cancelled");
    assert.equal(cancel.act, "Cancel work order");
    assert.equal(cancel.tone, "destructive");
    assert.equal(cancel.keep, "Keep work order");
    assert.equal(reasonScreenOf("back", "WO-0041", "planned").tone, "primary");
    assert.equal(
      reasonScreenOf("reopen", "WO-0041", "in_progress").tone,
      "primary",
    );
  });

  it("puts No code yet in a narrow bar until the code arrives, and the full words elsewhere (#68)", () => {
    const store = phone();
    const made = createWorkOrder(store, SITE, input);
    assert.ok(made.ok);
    const { orders } = workOrdersOf(store, SITE, ME);
    const fresh = orders.find((w) => w.id === made.id);
    assert.ok(fresh);
    assert.equal(barCodeOf(fresh), "No code yet");
    assert.equal(codeOf(fresh), "Code given when it uploads");
    const coded = orders.find((w) => w.id === PULLED);
    assert.ok(coded);
    assert.equal(barCodeOf(coded), "WO-0041");
    store.close();
  });

  it("keeps codes whole, so a line wraps only at a space", () => {
    const store = phone();
    const { order } = pulled(store);
    const place = unbroken(
      placeOf(
        order,
        [{ id: FAN, name: "Cooling Fan F-304", code: "AST-0001" }],
        [],
      ),
    );
    assert.equal(place, "AST\u20110001 · Cooling Fan F\u2011304");
    assert.equal(unbroken(codeOf(order)), "WO\u20110041");
    for (const word of place.split(" "))
      assert.ok(!word.includes("-"), `${word} has a breaking hyphen`);
    store.close();
  });
});
