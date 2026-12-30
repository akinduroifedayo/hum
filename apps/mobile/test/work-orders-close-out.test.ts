import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { DEFAULT_CLOSE_OUT_RULES } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { routineCloseOutNoteOf } from "../src/work-orders/close-out-model.ts";
import { closeOutCopy } from "../src/work-orders/copy.ts";
import { refusalWhy, whyText } from "../src/work-orders/model.ts";
import {
  closeOutSettingOf,
  closeOutShown,
  closeOutStateOf,
  confirmCloseOut,
  confirmCloseOutFor,
  logTime,
  moveWithCloseOut,
  partSuggestionsOf,
  saveCloseOut,
  workOrdersOf,
} from "../src/work-orders/store.ts";

// Close-out by hand on the phone, with no signal (#162; WO rules 11 and
// 21). Sample: WO-1048 Pneumatic gripper air leak at manifold, Case Packer
// CP-04, Dana Reyes leading.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const ORDER = "5a1e0000-0000-4000-8000-000000001048";
const OLDER = "5a1e0000-0000-4000-8000-000000001031";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const MARCO = "aa0c0000-0000-4000-8000-000000000002";
const ME = { id: DANA, name: "Dana Reyes", role: "Technician" as const };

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

const DAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

const order = (id: string, code: string): SyncedRow =>
  row("work_order", {
    id,
    site_id: SITE,
    code,
    asset_id: null,
    location_id: LINE,
    title: "Pneumatic gripper air leak at manifold",
    work_type: "breakdown",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "in_progress",
    status_since: at("08:00"),
    urgency: "high",
    priority: 1,
    priority_overridden: false,
    target_from: at("07:00"),
    finish_by: "2026-12-16T07:00:00.000Z",
    created_by: MARCO,
    created_at: at("07:00"),
    lead_id: DANA,
    assignee_ids: [MARCO],
    crew_id: null,
    scheduled_day: DAY,
    scheduled_shift_id: null,
    scheduled_start_time: null,
  });

function phone(extra: SyncedRow[] = []): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-closeout-"));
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
        rows: [order(ORDER, "WO-1048"), ...extra],
      },
    ],
  });
  return store;
}

const WO = { id: ORDER, site_id: SITE, work_type: "breakdown" };
const holds = (store: DeviceStore) => workOrdersOf(store, SITE, ME, []).holds;
const state = (store: DeviceStore) =>
  closeOutStateOf(store, WO, holds(store), new Date().toISOString());

const filled = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "other", text: " Hose rubbed on the guard " },
  remedy: { key: "replaced", text: "anything" },
  parts_used: [{ name: " 6 mm push-in fitting ", quantity: 2 }],
};

describe("close-out on the phone, with no signal (#162)", () => {
  it("uses the site's pulled setting, else WO rule 11's", () => {
    assert.deepEqual(
      closeOutSettingOf(phone(), SITE).rules.breakdown.required,
      ["problem", "cause", "remedy", "time", "parts"],
    );
  });

  it("queues the close-out under the work order's id: one create, then edits", () => {
    const store = phone();
    const first = saveCloseOut(store, WO, { problem: filled.problem });
    assert.equal(first.ok, true);
    const second = saveCloseOut(store, WO, filled);
    assert.equal(second.ok, true);
    const queued = store
      .outbox()
      .filter((e) => e.change.table === "work_order_closeout");
    assert.deepEqual(
      queued.map((e) => [e.change.op, e.change.record_id]),
      [
        ["create", ORDER],
        ["update", ORDER],
      ],
    );
    const shown = closeOutShown(store, ORDER);
    assert.deepEqual(shown?.cause, {
      key: "other",
      text: "Hose rubbed on the guard",
    });
    assert.deepEqual(shown?.remedy, { key: "replaced", text: "Replaced part" });
    assert.deepEqual(shown?.parts_used, [
      { name: "6 mm push-in fitting", quantity: 2 },
    ]);
  });

  it("refuses a pick the list doesn't have, a blank Other, and a bad quantity, queueing nothing", () => {
    const store = phone();
    assert.deepEqual(
      saveCloseOut(store, WO, { problem: { key: "melted", text: "Melted" } }),
      { ok: false, field: "problem", problem: "entry_unknown" },
    );
    assert.deepEqual(
      saveCloseOut(store, WO, { cause: { key: "other", text: "  " } }),
      { ok: false, field: "cause", problem: "blank" },
    );
    assert.deepEqual(
      saveCloseOut(store, WO, {
        parts_used: [{ name: "Fitting", quantity: 0 }],
      }),
      { ok: false, field: "parts_used", problem: "quantity" },
    );
    assert.equal(store.outbox().length, 0);
  });

  it("holds Complete back until the required fields, logged time and the confirm are there; then queues it", () => {
    const store = phone();
    const complete = { kind: "complete", from: "in_progress" } as const;
    const now = () => new Date().toISOString();
    const early = moveWithCloseOut(store, WO, complete, holds(store), now());
    assert.equal(early.ok, false);
    assert.deepEqual("closeout" in early && early.closeout.missing, [
      "problem",
      "cause",
      "remedy",
      "time",
      "parts",
    ]);
    saveCloseOut(store, WO, filled);
    logTime(store, WO, DANA, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:00"),
    });
    assert.deepEqual(state(store), {
      missing: [],
      unconfirmed: true,
      ready: false,
      complete: {
        missing: [],
        unconfirmed: true,
        ready: false,
        humDecides: false,
      },
      draftOpen: false,
      draftPending: false,
      checklist: { attached: false },
      checklistGap: null,
    });
    const confirmed = confirmCloseOut(
      store,
      ORDER,
      closeOutShown(store, ORDER),
    );
    assert.equal(confirmed.ok, true);
    const command = store
      .outbox()
      .find(
        (e) =>
          e.change.table === "work_order_closeout" && e.change.op === "command",
      );
    assert.ok(command);
    assert.equal(command.change.fields.kind, "confirm");
    assert.deepEqual((command.change.fields.seen as { cause: unknown }).cause, {
      key: "other",
      text: "Hose rubbed on the guard",
    });
    // A queued confirm counts until an edit changes what it saw.
    assert.equal(state(store).ready, true);
    saveCloseOut(store, WO, { note: "Fitting was cracked" });
    assert.equal(state(store).unconfirmed, true);
    confirmCloseOut(store, ORDER, closeOutShown(store, ORDER));
    assert.deepEqual(
      moveWithCloseOut(store, WO, complete, holds(store), now()),
      { ok: true, id: ORDER },
    );
  });

  it("holds Preventive Complete for a checklist the work type requires, unless the phone can't know (#400)", () => {
    const PM = "5a1e0000-0000-4000-8000-000000001052";
    const base = order(PM, "WO-1052");
    const routine = {
      ...base,
      row: {
        ...base.row,
        work_type: "preventive",
        title: "Monthly lube route, Line 3",
      },
    };
    const pm = { id: PM, site_id: SITE, work_type: "preventive" };
    const complete = { kind: "complete", from: "in_progress" } as const;
    const now = () => new Date().toISOString();
    const timed = (store: DeviceStore) =>
      logTime(store, pm, DANA, {
        kind: "manual",
        started_at: at("08:00"),
        ended_at: at("09:00"),
      });
    const stateOf = (store: DeviceStore) =>
      closeOutStateOf(store, pm, holds(store), now());
    const instructionsOf = (store: DeviceStore) =>
      routineCloseOutNoteOf({
        workType: pm.work_type,
        rule: DEFAULT_CLOSE_OUT_RULES.preventive,
        state: stateOf(store),
      });

    // Pulled with no steps: no checklist, and Preventive requires one.
    const bare = phone([routine]);
    timed(bare);
    assert.deepEqual(stateOf(bare).missing, ["checklist"]);
    assert.equal(stateOf(bare).checklistGap, "none");
    assert.equal(
      instructionsOf(bare),
      "Preventive work needs the checklist and your time. No failure fields.",
    );
    const held = moveWithCloseOut(bare, pm, complete, holds(bare), now());
    assert.equal(held.ok, false);
    assert.ok("closeout" in held && held.closeout.checklistGap === "none");

    // While the site downloads again the phone can't tell: Hum decides.
    bare.startRedownload(SITE);
    assert.equal(stateOf(bare).checklistGap, null);
    assert.deepEqual(moveWithCloseOut(bare, pm, complete, holds(bare), now()), {
      ok: true,
      id: PM,
    });

    // An optional step pulled with it is a checklist: ready.
    const listed = phone([
      routine,
      row("checklist_step", {
        id: "5a1e0000-0000-4000-8000-000000000101",
        site_id: SITE,
        work_order_id: PM,
        position: 1,
        section: "",
        title: "Grease points done",
        kind: "note",
        required: false,
      }),
    ]);
    timed(listed);
    assert.equal(stateOf(listed).ready, true);
    assert.equal(stateOf(listed).checklistGap, null);

    // Made from a PM, date or meter: time is all it needs (WO rule 11).
    const made = { pm_id: "5a1e0000-0000-4000-8000-000000000501" };
    const triggers: Record<string, string | number>[] = [
      { pm_due_on: DAY, pm_tolerance_days: 2 },
      { pm_due_reading: 500, pm_tolerance_reading: 50 },
    ];
    for (const trigger of triggers) {
      const fromPm = phone([
        {
          ...routine,
          row: {
            ...routine.row,
            ...made,
            pm_cycle_index: 1,
            pm_version: 1,
            ...trigger,
          },
        },
      ]);
      assert.deepEqual(stateOf(fromPm).missing, ["time"]);
      assert.equal(
        instructionsOf(fromPm),
        "Log time on this work order before completing it.",
      );
      timed(fromPm);
      assert.equal(stateOf(fromPm).ready, true);
      assert.deepEqual(
        moveWithCloseOut(fromPm, pm, complete, holds(fromPm), now()),
        { ok: true, id: PM },
      );
    }

    // With a blank required step it waits, as any work order does.
    const blank = phone([
      { ...routine, row: { ...routine.row, ...made } },
      row("checklist_step", {
        id: "5a1e0000-0000-4000-8000-000000000102",
        site_id: SITE,
        work_order_id: PM,
        position: 1,
        section: "",
        title: "Guard in place",
        kind: "pass_fail",
        required: true,
      }),
    ]);
    timed(blank);
    assert.equal(stateOf(blank).checklistGap, "blank_required");
    assert.equal(
      moveWithCloseOut(blank, pm, complete, holds(blank), now()).ok,
      false,
    );

    // Hum's refusal of a queued Complete reads the same as the phone's own.
    const why = refusalWhy(
      { reason: "invalid", detail: "work_order_closeout_no_checklist" },
      [],
    );
    assert.equal(
      whyText(why, "preventive"),
      closeOutCopy.needsChecklist("Preventive"),
    );
    assert.equal(
      whyText(why, "inspection"),
      "Inspection work needs a checklist first. Ask a planner to add one.",
    );
  });

  it("confirms for a technician who can't, with a reason; Other needs it in words (Q8)", () => {
    const store = phone();
    saveCloseOut(store, WO, filled);
    assert.deepEqual(
      confirmCloseOutFor(
        store,
        ORDER,
        {
          for: DANA,
          reason: "other",
          note: " ",
        },
        closeOutShown(store, ORDER),
      ),
      { ok: false, field: "note", problem: "blank" },
    );
    const done = confirmCloseOutFor(
      store,
      ORDER,
      {
        for: DANA,
        reason: "has_left",
        note: null,
      },
      closeOutShown(store, ORDER),
    );
    assert.equal(done.ok, true);
    assert.deepEqual(confirmCloseOut(phone(), ORDER, null), {
      ok: false,
      problem: "nothing_to_confirm",
    });
  });

  it("suggests parts typed earlier at the site, the most used first", () => {
    const parts = (id: string, names: string[]) =>
      row("work_order_closeout", {
        id,
        site_id: SITE,
        problem: null,
        cause: null,
        remedy: null,
        parts_used: names.map((name) => ({ name, quantity: 1 })),
        note: null,
      });
    const store = phone([
      order(OLDER, "WO-1031"),
      parts(OLDER, ["6 mm push-in fitting", "Air hose 6 mm"]),
    ]);
    saveCloseOut(store, WO, {
      parts_used: [{ name: "Air hose 6 mm", quantity: 1 }],
    });
    assert.deepEqual(partSuggestionsOf(store, SITE, "6 mm"), [
      "6 mm push-in fitting",
      "Air hose 6 mm",
    ]);
    assert.deepEqual(partSuggestionsOf(store, SITE, "air"), ["Air hose 6 mm"]);
  });

  it("editing a pulled confirmed close-out offline clears its confirm until re-confirmed", () => {
    const complete = { kind: "complete", from: "in_progress" } as const;
    const now = () => new Date().toISOString();
    const store = phone([
      order(ORDER, "WO-1048"),
      row("work_order_closeout", {
        id: ORDER,
        site_id: SITE,
        ...filled,
        confirmed_at: "2026-12-01T08:05:00Z",
        confirmed_by: DANA,
        confirmed_by_name: "Dana Reyes",
      }),
    ]);
    logTime(store, WO, DANA, {
      kind: "manual",
      started_at: at("08:00"),
      ended_at: at("09:00"),
    });
    assert.equal(state(store).ready, true);
    saveCloseOut(store, WO, { note: "Updated after pull" });
    assert.equal(closeOutShown(store, ORDER)?.confirmed_at, null);
    assert.equal(state(store).ready, false);
    assert.equal(state(store).unconfirmed, true);
    const blocked = moveWithCloseOut(store, WO, complete, holds(store), now());
    assert.equal(blocked.ok, false);
    confirmCloseOut(store, ORDER, closeOutShown(store, ORDER));
    assert.equal(state(store).ready, true);
    assert.deepEqual(
      moveWithCloseOut(store, WO, complete, holds(store), now()),
      { ok: true, id: ORDER },
    );
  });
});
