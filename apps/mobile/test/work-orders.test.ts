import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  type Action,
  can,
  defaultPrioritySetting,
  emptyDraft,
  moveFrom,
  type Role,
  sampleSession,
  workOrderLists,
} from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { assetsOf, commandAsset } from "../src/assets/store.ts";
import { localEditsFor } from "../src/audit/local.ts";
import { partsApi } from "../src/parts/api.ts";
import { sheetLayout } from "../src/shell/layout.ts";
import { workOrderCopy } from "../src/work-orders/copy.ts";
import {
  estimateSource,
  sameEstimateEditor,
  suggestionLines,
  typedEstimate,
} from "../src/work-orders/estimated-cost.ts";
import {
  activityNote,
  barCodeOf,
  changePriorityOf,
  codeOf,
  humGave,
  mayReopen,
  metaLine,
  moveRows,
  newPriorityOf,
  newWorkOrderOf,
  noWorkOrdersOf,
  pageActions,
  placeOf,
  placeParts,
  priorityMeta,
  priorityParts,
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
  overridePriority,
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

function phone(isOffline?: () => boolean): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-work-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
    isOffline,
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
  it("makes one with no signal: To plan, no code yet, saved on device, with its created date", () => {
    const store = phone();
    const made = createWorkOrder(store, SITE, input);
    assert.ok(made.ok);
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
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
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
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
      const order = workOrdersOf(
        store,
        SITE,
        ME,
        assetsOf(store, SITE),
      ).orders.find((w) => w.id === PULLED);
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
    const refused = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    ).orders.find((w) => w.id === PULLED);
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
      workOrdersOf(store, SITE, ME, assetsOf(store, SITE)).orders.find(
        (w) => w.id === PULLED,
      )?.refusal,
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
    const { orders } = workOrdersOf(store, SITE, ME, assetsOf(store, SITE));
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
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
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
        ["To plan", "done", false],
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
    const { orders } = workOrdersOf(store, SITE, ME, assetsOf(store, SITE));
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

  it("puts each meta item on its own line at accessibility sizes, with no separator (#372)", () => {
    const parts = [
      ...placeParts(
        { asset_id: FAN, location_id: "line-3" },
        [{ id: FAN, name: "Cooling Fan F-304", code: "AST-0001" }],
        [],
      ),
      ...priorityParts(
        { priority: 3, finish_by: "2026-12-08T08:00:00Z" },
        "America/Chicago",
      ),
    ];
    assert.deepEqual(parts, [
      "AST-0001",
      "Cooling Fan F-304",
      "Priority 3",
      "Finish by Tue 8 Dec, 02:00",
    ]);
    assert.equal(
      metaLine(parts, false),
      "AST-0001 · Cooling Fan F-304 · Priority 3 · Finish by Tue 8 Dec, 02:00",
    );
    const large = metaLine(parts, true);
    assert.deepEqual(large.split("\n"), parts);
    assert.ok(!large.includes("·"), "no separator at accessibility sizes");
    assert.deepEqual(
      placeParts(
        { asset_id: null, location_id: "line-3" },
        [],
        [{ id: "line-3", name: "Line 3" }],
      ),
      ["Line 3"],
    );
    assert.equal(
      priorityMeta(
        { priority: 3, finish_by: "2026-12-08T08:00:00Z" },
        "America/Chicago",
      ),
      "Priority 3 · Finish by Tue 8 Dec, 02:00",
    );
  });
});

describe("priority on the phone (#156)", () => {
  const CHICAGO = "America/Chicago";
  const critA = { safety: 5, production: 2, quality: 1, repairCost: 1 };
  const may =
    (...actions: Action[]) =>
    (a: Action) =>
      actions.includes(a);

  it("shows the priority Hum will give a new work order, from the criticality and the urgency picked", () => {
    const setting = defaultPrioritySetting;
    assert.equal(newPriorityOf(setting, critA, null, null), null);
    const normal = newPriorityOf(setting, critA, "normal", null);
    assert.equal(normal?.given, 2);
    assert.deepEqual(normal?.card, {
      priority: 2,
      title: "Priority 2",
      within: "Finish within 24 hours",
      rule: "Crit A with Normal urgency gives Priority 2.",
      changed: null,
      use: null,
    });
    assert.equal(
      newPriorityOf(setting, null, "low", null)?.card.rule,
      "Crit C with Low urgency gives Priority 4.",
    );
  });

  it("reads the site's own table and targets", () => {
    const setting = {
      ...defaultPrioritySetting,
      priority_table: {
        ...defaultPrioritySetting.priority_table,
        normal: { A: 1, B: 3, C: 3, D: 4 },
      },
      targets: { ...defaultPrioritySetting.targets, 1: 6 * 60 },
      version: 2,
    } as const;
    const card = newPriorityOf(setting, critA, "normal", null)?.card;
    assert.equal(card?.title, "Priority 1");
    assert.equal(card?.within, "Finish within 6 hours");
  });

  it("names a Planner's override of a new work order and offers Hum's level back", () => {
    const picked = newPriorityOf(defaultPrioritySetting, critA, "normal", 3);
    assert.equal(picked?.given, 2);
    assert.equal(picked?.card.title, "Priority 3");
    assert.equal(picked?.card.within, "Finish within 7 days");
    assert.equal(picked?.card.changed, "Priority changed from 2 to 3");
    assert.deepEqual(picked?.card.use, {
      priority: 2,
      label: "Use Priority 2",
    });
  });

  it("queues a new work order with an override after it, both made offline", () => {
    const store = phone();
    const made = createWorkOrder(
      store,
      SITE,
      { ...input, urgency: "low" },
      { from: 4, to: 2, reason: "  Line 3 restarts Monday " },
    );
    assert.ok(made.ok);
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const order = orders.find((w) => w.id === made.id);
    assert.equal(order?.priority, 2);
    assert.equal(order?.priority_overridden, true);
    assert.equal(
      new Date(order?.finish_by ?? 0).getTime() -
        new Date(order?.target_from ?? 0).getTime(),
      24 * 3_600_000,
    );
    const events = eventsOf(store, made.id, pending);
    assert.deepEqual(
      events.map((e) => [e.kind, e.to_priority, e.reason, e.made_offline]),
      [
        ["created", 4, null, true],
        ["priority_changed", 2, "Line 3 restarts Monday", true],
      ],
    );
    store.close();
  });

  it("gives a new work order the priority the form showed, from an asset scored on this phone and not yet sent", () => {
    const store = phone();
    const critD = { safety: 1, production: 1, quality: 1, repairCost: 1 };
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            row("asset", {
              id: MOTOR,
              site_id: SITE,
              location_id: LINE,
              parent_id: null,
              name: "Drive Motor M-304",
              code: "AST-0304",
              state: "in_service",
              asset_type_id: null,
              field_values: {},
              criticality: critD,
              criticality_source: null,
              criticality_by: {},
            }),
          ],
        },
      ],
    });
    assert.ok(
      commandAsset(store, SITE, MOTOR, {
        kind: "score",
        from: critD,
        to: critA,
      }).ok,
    );
    const motor = assetsOf(store, SITE).find((a) => a.id === MOTOR);
    const form = newPriorityOf(
      defaultPrioritySetting,
      motor?.criticality ?? null,
      "normal",
      3,
    );
    assert.equal(form?.given, 2);
    const made = createWorkOrder(store, SITE, input, {
      from: 2,
      to: 3,
      reason: "Spare motor on the shelf",
    });
    assert.ok(made.ok);
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const order = orders.find((w) => w.id === made.id);
    assert.equal(order?.priority, 3);
    assert.equal(order?.priority_overridden, true);
    assert.deepEqual(
      eventsOf(store, made.id, pending).map((e) => [e.kind, e.to_priority]),
      [
        ["created", 2],
        ["priority_changed", 3],
      ],
    );
    store.close();
  });

  it("asks for a reason before an override, and queues nothing without one", () => {
    const store = phone();
    const made = createWorkOrder(store, SITE, input, {
      from: 3,
      to: 1,
      reason: "  ",
    });
    assert.deepEqual(made, { ok: false, field: "reason", problem: "blank" });
    assert.equal(store.outbox().length, 0);
    store.close();
  });

  it("changes an existing work order's priority with no signal: the line and Finish by move at once, from when it was created", () => {
    const store = phone();
    const before = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    ).orders.find((w) => w.id === PULLED);
    assert.ok(before);
    assert.equal(
      priorityMeta(before, CHICAGO),
      "Priority 3 · Finish by Tue 8 Dec, 02:00",
    );
    assert.ok(
      overridePriority(store, PULLED, {
        kind: "priority",
        from: 3,
        to: 1,
        reason: "Fan is overheating",
      }).ok,
    );
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const after = orders.find((w) => w.id === PULLED);
    assert.ok(after);
    assert.equal(after.sync, "saved_on_device");
    assert.equal(
      priorityMeta(after, CHICAGO),
      "Priority 1 · Finish by Tue 1 Dec, 06:00",
    );
    const last = eventsOf(store, PULLED, pending).at(-1);
    assert.deepEqual(
      [last?.kind, last?.from_priority, last?.to_priority, last?.made_offline],
      ["priority_changed", 3, 1, true],
    );
    store.close();
  });

  it("shows a queued priority change in Activity until Hum has it", () => {
    const store = phone();
    overridePriority(store, PULLED, {
      kind: "priority",
      from: 3,
      to: 1,
      reason: " Fan is overheating ",
    });
    const edits = localEditsFor(
      store.outbox(),
      { table: "work_order", id: PULLED, siteId: SITE },
      { nameOf: () => null, refusal: () => "" },
    );
    assert.deepEqual(
      edits.map((e) => [e.title, e.state, e.fields]),
      [
        [
          "Priority changed",
          "saved_on_device",
          [
            { label: "Priority", now: "Priority 1" },
            { label: "Reason", now: "Fan is overheating" },
          ],
        ],
      ],
    );
    store.close();
  });

  it("lists open work by priority, most urgent first", () => {
    const store = phone();
    const low = createWorkOrder(store, SITE, { ...input, urgency: "low" });
    const now = createWorkOrder(store, SITE, {
      ...input,
      urgency: "emergency",
    });
    assert.ok(low.ok && now.ok);
    const { open } = workOrderLists(
      workOrdersOf(store, SITE, ME, assetsOf(store, SITE)).orders,
    );
    assert.deepEqual(
      open.map((w) => w.id),
      [now.id, PULLED, low.id],
    );
    store.close();
  });

  it("builds the Change priority screen: Hum's own level to go back to, Finish by from the start, and a note once it's past", () => {
    const store = phone();
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const order = orders.find((w) => w.id === PULLED);
    assert.ok(order);
    const events = eventsOf(store, PULLED, pending);
    const targets = defaultPrioritySetting.targets;
    const early = new Date("2026-12-01T09:00:00.000Z");
    const same = changePriorityOf(order, events, targets, 3, early, CHICAGO);
    assert.equal(same.title, "Change priority of WO-0041?");
    assert.equal(same.keep, "Keep Priority 3");
    assert.equal(same.card.changed, null);
    assert.equal(same.card.use, null);
    const up = changePriorityOf(order, events, targets, 2, early, CHICAGO);
    assert.equal(up.card.changed, "Priority changed from 3 to 2");
    assert.deepEqual(up.card.use, { priority: 3, label: "Use Priority 3" });
    assert.equal(
      up.finish,
      "Finish by Wed 2 Dec, 02:00 · 24 hours from when it was created.",
    );
    assert.equal(up.past, null);
    const late = new Date("2026-12-05T09:00:00.000Z");
    assert.equal(
      changePriorityOf(order, events, targets, 2, late, CHICAGO).past,
      "That’s already past.",
    );
  });

  it("offers Hum's level back even after an earlier override", () => {
    const store = phone();
    overridePriority(store, PULLED, {
      kind: "priority",
      from: 3,
      to: 1,
      reason: "Fan is overheating",
    });
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const order = orders.find((w) => w.id === PULLED);
    assert.ok(order);
    const text = changePriorityOf(
      order,
      eventsOf(store, PULLED, pending),
      defaultPrioritySetting.targets,
      2,
      new Date("2026-12-01T09:00:00.000Z"),
      CHICAGO,
    );
    assert.equal(text.keep, "Keep Priority 1");
    assert.equal(text.card.changed, "Priority changed from 1 to 2");
    assert.equal(text.card.use?.label, "Use Priority 3");
    store.close();
  });

  it("notes the priority Hum gave under a Priority changed Activity entry, even after an override", () => {
    const store = phone();
    overridePriority(store, PULLED, {
      kind: "priority",
      from: 3,
      to: 1,
      reason: "Fan is overheating",
    });
    const { orders, pending } = workOrdersOf(
      store,
      SITE,
      ME,
      assetsOf(store, SITE),
    );
    const order = orders.find((w) => w.id === PULLED);
    assert.ok(order);
    const given = humGave(order, eventsOf(store, PULLED, pending));
    assert.equal(
      activityNote("Priority changed", given),
      "Hum gave Priority 3",
    );
    assert.equal(activityNote("Status changed", given), null);
    store.close();
  });

  it("puts Change priority in the page's ⋯ for a Planner only, and nothing on locked work", () => {
    const planner = may("editWorkOrders", "overridePriority");
    assert.deepEqual(
      pageActions("scheduled", planner).map((a) => a.label),
      ["Edit", "Change priority…"],
    );
    assert.deepEqual(pageActions("scheduled", may("readSiteRecords")), []);
    assert.deepEqual(pageActions("closed", planner), []);
    assert.deepEqual(pageActions("cancelled", planner), []);
  });

  it("says a refused priority change met one someone had already changed", () => {
    const refusal = {
      change_id: "c1",
      reason: "invalid" as const,
      detail: "work_order_priority_changed",
      move: null,
      priority: {
        kind: "priority" as const,
        from: 3 as const,
        to: 1 as const,
        reason: "Fan is overheating",
      },
      readiness: null,
      made_at: "2026-12-03T10:52:00.000Z",
    };
    assert.equal(
      refusedCardOf({ code: "WO-0041", refusal }, [], null, CHICAGO).card?.body,
      "You changed WO-0041 to Priority 1 on this phone at 04:52. Someone had already changed its priority. Nothing else changed.",
    );
  });
});

it("reopens only its assigned guest count after a cold offline launch", async () => {
  let store = phone();
  pullAgain(store, 2, { assignee_ids: [ME.id] });
  const bin = "eac42b30-6777-4a47-a227-6227c562cf6b";
  const input = {
    id: "159e9f18-20c1-4b69-8c2e-ba0979ce909c",
    balance_version: 4,
    counted_at: new Date().toISOString(),
    quantity: "8",
    reason: "Counted assigned bin",
  };
  const assignment = {
    id: input.id,
    bin_id: bin,
    balance_version: input.balance_version,
    part_name: "Seal",
    storeroom_name: "Store",
    bin_name: "Shelf",
    state: "ready",
  };
  let writes = 0;
  let response: object | null = { assigned_bin_count: assignment };
  const client = (person = ME.id, endsOn = "2099-12-31") =>
    partsApi("https://hum.example", "fixture", {
      fetch: async () => {
        if (response === null) throw new TypeError("offline");
        return Response.json({
          work_order: PULLED_ORDER,
          events: [],
          ...response,
        });
      },
      guestCountScope: {
        store: () => store,
        person,
        site: SITE,
        endsOn,
        timeZone: "America/Chicago",
      },
      movementDevice: {
        store: () => store,
        onWrite: () => {
          writes += 1;
        },
      },
    });
  const order = PULLED_ORDER.id;
  const online = client();
  assert.equal(online.cachedAssignedBinCount?.(order), null);
  assert.equal(online.queueBinCount?.(SITE, bin, input, order), false);
  assert.deepEqual(await online.assignedBinCount?.(order), {
    kind: "ok",
    value: assignment,
  });
  store.close();
  response = null;
  store = DeviceStore.open(
    nodeSqliteDriver(path.join(dirs.at(-1) ?? "", "phone.sqlite")),
    () => true,
  );
  const api = client();
  assert.deepEqual(api.cachedAssignedBinCount?.(order), assignment);
  assert.equal(client("another-person").cachedAssignedBinCount?.(order), null);
  assert.equal(
    client(ME.id, "2000-01-01").cachedAssignedBinCount?.(order),
    null,
  );
  assert.equal((await api.assignedBinCount?.(order))?.kind, "unreachable");
  assert.deepEqual(api.cachedAssignedBinCount?.(order), assignment);
  assert.equal(store.record("part_bin", bin), undefined);
  assert.equal(api.queueBinCount?.(SITE, bin, input), false);
  assert.equal(api.queueBinCount?.(SITE, bin, input, bin), false);
  assert.equal(api.queueBinCount?.(SITE, order, input, order), false);
  assert.equal(
    api.queueBinCount?.(SITE, bin, { ...input, balance_version: 3 }, order),
    false,
  );
  assert.equal(
    api.queueBinCount?.(SITE, bin, { ...input, id: order }, order),
    false,
  );
  assert.equal(api.queueBinCount?.(SITE, bin, input, order), true);
  assert.equal(api.queueBinCount?.(SITE, bin, input, order), false);
  assert.equal(api.assignedCountPending?.(input.id), true);
  assert.equal(writes, 1);
  const queued = store.outbox().map(({ change }) => ({
    id: change.record_id,
    table: change.table,
    offline: change.made_offline,
    fields: change.fields,
  }));
  assert.deepEqual(queued, [
    {
      id: input.id,
      table: "part_bin_count",
      offline: true,
      fields: {
        part_bin_id: bin,
        balance_version: 4,
        quantity: "8",
        reason: input.reason,
      },
    },
  ]);
  const [sent] = store.outbox();
  assert.ok(sent);
  store.applyReceipts([
    {
      change_id: sent.change.change_id,
      outcome: "late",
      review_id: "review-1",
      record_version: 0,
      field_versions: {},
      conflicts: [],
    },
  ]);
  assert.equal(api.cachedAssignedBinCount?.(order)?.state, "review");
  assert.equal(api.queueBinCount?.(SITE, bin, input, order), false);

  pullAgain(store, 3, { assignee_ids: [] });
  assert.equal(api.cachedAssignedBinCount?.(order), null);
  assert.equal(api.queueBinCount?.(SITE, bin, input, order), false);
  pullAgain(store, 4, { assignee_ids: [ME.id] });
  assert.equal(api.cachedAssignedBinCount?.(order), null);
  response = { assigned_bin_count: assignment };
  assert.equal((await api.assignedBinCount?.(order))?.kind, "ok");
  assert.deepEqual(api.cachedAssignedBinCount?.(order), assignment);
  response = {};
  assert.deepEqual(await api.assignedBinCount?.(order), {
    kind: "ok",
    value: null,
  });
  assert.equal(client().cachedAssignedBinCount?.(order), null);
  store.close();
});

it("keeps the original staff count after a lost POST reply while still online", async () => {
  const bin = "eac42b30-6777-4a47-a227-6227c562cf6b";
  const input = {
    id: "159e9f18-20c1-4b69-8c2e-ba0979ce909c",
    balance_version: 4,
    counted_at: new Date(Date.now() - 1000).toISOString(),
    quantity: "8",
    reason: "Read shelf count",
  };
  const store = phone(() => false);
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "count",
        more: false,
        rows: [row("part_bin", { id: bin, site_id: SITE })],
      },
    ],
  });
  let submitted: unknown;
  const api = partsApi("https://hum.example", "fixture", {
    fetch: async (_url, request) => {
      submitted = JSON.parse(String(request?.body));
      throw new TypeError("The connection dropped before the reply");
    },
    movementDevice: { store: () => store, onWrite: () => {} },
  });

  assert.deepEqual(await api.submitBinCount?.(SITE, bin, input), {
    kind: "ok",
    value: "pending",
  });
  assert.deepEqual(submitted, input);
  assert.equal(api.queueBinCount?.(SITE, bin, input), false);
  const [entry] = store.outbox();
  assert.equal(store.outbox().length, 1);
  assert.equal(entry?.change.record_id, input.id);
  assert.equal(entry?.change.made_at, input.counted_at);
  assert.equal(entry?.change.made_offline, true);
  assert.deepEqual(entry?.change.fields, {
    part_bin_id: bin,
    balance_version: input.balance_version,
    quantity: input.quantity,
    reason: input.reason,
  });
  store.close();
});

it("reloads due count bins only for the cached site after reopening the store", () => {
  let store = phone();
  const client = () =>
    partsApi("https://hum.example", "fixture", {
      movementDevice: { store: () => store, onWrite: () => {} },
    });
  const totals = { on_hand: 10, reserved: 0, available: 10, on_order: 0 };
  const part = {
    id: LINE,
    scope: "local" as const,
    site_id: SITE,
    code: "PRT-001",
    qr_token: "seal",
    name: "Seal",
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    stock_unit: "each",
    totals,
    storerooms: [
      {
        id: "store",
        name: "Store",
        totals,
        bins: [
          {
            ...totals,
            id: "bin-record",
            bin_id: "bin",
            bin_name: "Shelf",
            storeroom_id: "store",
            storeroom_name: "Store",
            balance_version: 4,
            needs_count: true,
          },
        ],
      },
    ],
  };
  client().saveStockCounts?.(SITE, [
    part,
    { ...part, id: "not-due", storerooms: [] },
  ]);
  store.close();
  store = DeviceStore.open(
    nodeSqliteDriver(path.join(dirs.at(-1) ?? "", "phone.sqlite")),
    () => true,
  );
  assert.deepEqual(client().cachedStockCounts?.(SITE), [part]);
  assert.equal(client().cachedStockCounts?.("another-site"), null);
  store.applyPull({ sites: [], pages: [] });
  assert.equal(client().cachedStockCounts?.(SITE), null);
  store.close();
});

describe("estimated cost on phones (#1515)", () => {
  it("distinguishes no amount, zero and exact cents in either decimal style", () => {
    assert.equal(typedEstimate(" "), null);
    assert.equal(typedEstimate("0"), 0);
    assert.equal(typedEstimate(",09"), 0.09);
    assert.equal(typedEstimate(" 438,27 "), 438.27);
    assert.equal(typedEstimate("9999999999.99"), 9999999999.99);
    for (const text of [
      "1,234.56",
      "-1",
      "1e2",
      "1.001",
      "10000000000",
      "NaN",
      ".",
    ])
      assert.equal(typedEstimate(text), undefined);
  });

  it("keeps the typed amount and base through a restart and a newer pull", () => {
    let store = phone(() => true);
    pullAgain(store, 2, {
      estimated_cost: 19.33,
      field_versions: { estimated_cost: 2 },
    });
    const read = () => workOrdersOf(store, SITE, ME, []).orders[0];
    assert.equal(
      editWorkOrder(store, PULLED, { estimated_cost: 0.009 }).ok,
      false,
    );
    assert.ok(editWorkOrder(store, PULLED, { estimated_cost: 0 }).ok);
    assert.equal(read()?.estimated_cost, 0);
    assert.equal(read()?.sync, "saved_on_device");
    store.close();
    store = DeviceStore.open(
      nodeSqliteDriver(path.join(dirs.at(-1) ?? "", "phone.sqlite")),
    );
    assert.equal(read()?.estimated_cost, 0);
    pullAgain(store, 3, {
      estimated_cost: 91.02,
      field_versions: { estimated_cost: 3 },
    });
    assert.equal(read()?.estimated_cost, 0);
    assert.equal(store.outbox().length, 1);
    const sent = store.outbox()[0]?.change;
    assert.deepEqual(sent?.fields, { estimated_cost: 0 });
    assert.deepEqual(sent?.base, { estimated_cost: 2 });
    assert.ok(sent?.made_offline);
    store.close();
  });

  it("closes a draft when access ends, the person switches or another order opens", () => {
    const source = estimateSource("https://hum.test", "sample", SITE);
    const opened = { id: PULLED, source };
    assert.ok(sameEstimateEditor(opened, PULLED, source));
    assert.ok(!sameEstimateEditor(opened, PULLED, undefined));
    assert.ok(
      !sameEstimateEditor(
        opened,
        PULLED,
        estimateSource("https://hum.test", "other", SITE),
      ),
    );
    assert.ok(!sameEstimateEditor(opened, "another", source));
  });

  it("refreshes the total and time, keeps both without signal and clears them on refusal", async (t) => {
    let now = 1000;
    t.mock.method(Date, "now", () => now);
    const first = { amount: 14.01, reserved_parts: 2, unpriced_parts: 0 };
    const second = { ...first, amount: 23.19 };
    const replies = [
      Response.json(first),
      Response.json(second),
      null,
      Response.json({ error: "role_refused" }, { status: 403 }),
    ];
    const source = estimateSource("https://hum.test", "sample", SITE, {
      fetch: async () => {
        const reply = replies.shift();
        if (!reply) throw new TypeError("offline");
        return reply;
      },
    });
    const refresh = () => source.load(PULLED, new AbortController().signal);
    await refresh();
    assert.deepEqual(source.read(PULLED), { value: first, at: 1000 });
    now = 2000;
    await refresh();
    assert.deepEqual(source.read(PULLED), { value: second, at: 2000 });
    now = 3000;
    // The phone can lose signal before Hum's own check notices.
    assert.deepEqual(await refresh(), { value: second, at: 2000, kept: true });
    assert.deepEqual(source.read(PULLED), { value: second, at: 2000 });
    assert.equal(await refresh(), null);
    assert.equal(source.read(PULLED), null);
  });

  it("offers Hum’s total only by choice, with labour hours separate and missing prices called out", async () => {
    const plan = { estimated_hours: 2.5, planned_headcount: 4 };
    const value = { amount: 14.01, reserved_parts: 3, unpriced_parts: 1 };
    const api = estimateSource("https://hum.test", "sample", SITE, {
      fetch: async (url) => {
        assert.equal(
          url,
          `https://hum.test/api/work-orders/${PULLED}/estimated-cost-suggestion`,
        );
        return Response.json({
          ...value,
          labour_rate: 37,
          labour_cost: 370,
          unit_price: 7,
        });
      },
    });
    assert.equal(api.read(PULLED), null);
    await api.load(PULLED, new AbortController().signal);
    assert.deepEqual(api.read(PULLED)?.value, value);
    assert.equal(api.read("another"), null);
    const offered = suggestionLines(value, "EUR", plan);
    assert.equal(offered.use, "14.01");
    assert.match(
      offered.lines.join(" "),
      /€14\.01.*10 h.*1 reserved part has no price/,
    );
    assert.equal(
      suggestionLines(
        { ...value, amount: null, unpriced_parts: 3 },
        "EUR",
        plan,
      ).use,
      null,
    );
    assert.deepEqual(
      suggestionLines(
        { amount: null, reserved_parts: 0, unpriced_parts: 0 },
        "EUR",
        plan,
      ),
      { lines: ["No parts reserved yet"], use: null },
    );
  });
});
