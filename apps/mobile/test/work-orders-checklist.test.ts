import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { followUpFor } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  correctedChecklistValue,
  inboxOf,
  notAppliedChoices,
} from "../src/inbox/model.ts";
import {
  checklistLoadOf,
  checklistOf,
  followUpsByStep,
  readingInputOf,
  recordResult,
  signedOffTextOf,
  signOffChecklist,
  stepLineOf,
} from "../src/work-orders/checklist.ts";
import {
  closeOutStateOf,
  createWorkOrder,
  workOrdersOf,
} from "../src/work-orders/store.ts";

const site = "00000000-0000-4000-8000-000000000002";
const location = "00000000-0000-4000-8000-000000000003";
const asset = "00000000-0000-4000-8000-000000000004";
const order = {
  id: "00000000-0000-4000-8000-000000001039",
  site_id: site,
  location_id: location,
  asset_id: asset,
  status: "in_progress",
  code: "WO-1039",
  work_type: "corrective",
};
const person = {
  id: "00000000-0000-4000-8000-000000000005",
  name: "Dana Reyes",
  role: "Technician" as const,
};
const at = "2026-12-06T16:52:00.000Z";
const signAt = "2026-12-06T16:53:00.000Z";
const names = ["Check the filter seal", "Measure vibration", "Leave a note"];
const kinds = ["pass_fail", "reading", "note"];
const ids = kinds.map(
  (_, index) => `00000000-0000-4000-8000-00000000001${index}`,
);

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    site_id: site,
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...data,
  },
});

function pull(store: DeviceStore, rows: SyncedRow[]) {
  store.applyPull({
    sites: [site],
    pages: [{ site_id: site, cursor: "next", more: false, rows }],
  });
}

function seed(store: DeviceStore) {
  pull(store, [
    row("work_order", {
      ...order,
      title: "Replace inlet filter on AC-02",
      urgency: "normal",
      priority: 3,
      target_from: at,
      finish_by: signAt,
      status_since: at,
      created_at: at,
      created_by: person.id,
      lead_id: person.id,
    }),
    ...kinds.map((kind, index) =>
      row("checklist_step", {
        id: ids[index] as string,
        work_order_id: order.id,
        position: index + 1,
        section: index === 2 ? "After the run" : "At the compressor",
        title: names[index] as string,
        kind,
        required: index < 2,
        ...(kind === "reading" && {
          reading_min: 2,
          reading_max: 11,
          reading_unit: "mm/s",
        }),
      }),
    ),
  ]);
}

const read = (store: DeviceStore) => checklistOf(store, order, person);
const stepsOf = (store: DeviceStore) =>
  read(store).state.sections.flatMap((section) => section.steps);
const gateOf = (store: DeviceStore) => {
  const gate = closeOutStateOf(store, order, [], at).checklist;
  assert.ok(gate?.attached);
  return gate;
};
const open = (name = ":memory:") =>
  DeviceStore.open(nodeSqliteDriver(name), () => true);

it("keeps WO-1039 results, sign-off and a linked Corrective follow-up across an offline restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "hum-checklist-"));
  const db = join(dir, "phone.sqlite");
  let store = open(db);
  try {
    seed(store);
    const [pad, reading, note] = stepsOf(store);
    assert.ok(pad && reading && note);
    assert.equal(read(store).state.required_left, 2);
    assert.deepEqual(signOffChecklist(store, order, at, person), {
      ok: false,
      problem: "incomplete",
    });
    assert.equal(gateOf(store).first_missing_step_id, pad.step.id);
    assert.ok(recordResult(store, order, pad.step, { outcome: "pass" }, at).ok);
    assert.ok(recordResult(store, order, pad.step, { outcome: "fail" }, at).ok);
    assert.ok(
      recordResult(store, order, reading.step, { reading: 12.4 }, at).ok,
    );
    assert.ok(
      recordResult(
        store,
        order,
        note.step,
        { note: "  Guard reinstalled.  " },
        at,
      ).ok,
    );
    assert.equal(gateOf(store).required_left, 0);

    const shown = stepsOf(store)[1];
    assert.ok(shown);
    assert.deepEqual(stepLineOf(shown, false), {
      icon: "warning",
      tone: "amber",
      text: "Outside limits · 12.4 mm/s · 1.4 over the 11.0 limit",
    });
    const followUp = followUpFor(order, "AC-02", shown);
    assert.ok(followUp);
    const { line, ...fields } = followUp;
    assert.equal(line, "Prefilled with AC-02, WO-1039 and step 2");
    const child = createWorkOrder(store, site, {
      ...fields,
      urgency: "normal",
      sub_type_id: null,
      estimated_hours: null,
    });
    assert.ok(child.ok);
    assert.ok(signOffChecklist(store, order, signAt, person).ok);
    assert.deepEqual(
      recordResult(store, order, pad.step, { outcome: "pass" }, signAt),
      { ok: false, problem: "signed_off" },
    );

    store.close();
    store = open(db);
    const check = read(store);
    assert.equal(check.state.done, 3);
    assert.equal(check.pending.size, 4);
    assert.ok(check.state.signoff);
    assert.equal(
      signedOffTextOf(check.state.signoff, "America/Chicago"),
      "Signed off by Dana Reyes · 10:53",
    );
    assert.deepEqual(
      store
        .outbox()
        .map(({ change, state }) => [change.table, change.made_offline, state]),
      [
        ["checklist_result", true, "saved_on_device"],
        ["checklist_result", true, "saved_on_device"],
        ["checklist_result", true, "saved_on_device"],
        ["work_order", true, "saved_on_device"],
        ["checklist_signoff", true, "saved_on_device"],
      ],
    );
    const children = workOrdersOf(store, site, person, []).orders;
    const linked = followUpsByStep(children, order.id).get(
      reading.step.id,
    )?.[0];
    assert.equal(linked?.id, child.id);
    assert.equal(linked?.code, null);
    assert.equal(linked?.status, "approved");
    assert.equal(linked?.asset_id, order.asset_id);
    const queued = store.outbox();
    store.applyReceipts(
      queued.map(({ change }) => ({
        change_id: change.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      })),
    );
    assert.equal(read(store).pending.get(check.state.signoff.id), "uploading");

    pull(
      store,
      queued.map(({ change }, index) =>
        row(change.table, {
          id: change.record_id,
          ...change.fields,
          ...(change.table === "work_order"
            ? {
                code: "WO-1040",
                priority: 3,
                target_from: at,
                finish_by: signAt,
                status_since: at,
                created_at: at,
                created_by: person.id,
              }
            : {
                sync_seq: 500 + index,
                created_by: person.id,
                ...(change.table === "checklist_signoff"
                  ? { signed_by_name: person.name }
                  : { recorded_by_name: person.name }),
              }),
        }),
      ),
    );
    assert.equal(store.outbox().length, 0);
    assert.equal(read(store).pending.size, 0);
    assert.equal(
      followUpsByStep(
        workOrdersOf(store, site, person, []).orders,
        order.id,
      ).get(reading.step.id)?.[0]?.code,
      "WO-1040",
    );
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps a refusal for Inbox correction and excludes late results from completion", () => {
  const store = open();
  try {
    seed(store);
    const [pad, reading] = stepsOf(store);
    assert.ok(pad && reading);
    assert.ok(recordResult(store, order, pad.step, { outcome: "fail" }, at).ok);
    assert.ok(
      recordResult(store, order, reading.step, { reading: 12.4 }, at).ok,
    );
    const [first, second] = store.outbox();
    assert.ok(first && second);
    store.applyReceipts([
      {
        change_id: first.change.change_id,
        outcome: "late",
        review_id: "review-1",
        record_version: 0,
        field_versions: {},
        conflicts: [],
      },
      {
        change_id: second.change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "checklist_result_invalid",
      },
    ]);
    pull(store, [
      row("checklist_signoff", {
        id: "signed-1",
        work_order_id: order.id,
        signed_at: at,
        created_by: person.id,
        signed_by_name: person.name,
        sync_seq: 500,
      }),
    ]);
    const check = read(store);
    assert.equal(check.state.required_left, 2);
    assert.equal(check.late[0]?.late_reason, "signed_off");
    assert.deepEqual(check.refused.get(reading.step.id)?.result.value, {
      kind: "reading",
      reading: 12.4,
    });
    const item = inboxOf(
      store,
      site,
      ["Technician"],
      new Map(),
      person.id,
    ).items.find((item) => item.kind === "not_applied");
    assert.equal(item?.record?.code, "WO-1039");
    assert.ok(item);
    assert.deepEqual(notAppliedChoices(item.refusal), {
      correct: true,
      fields: ["reading"],
    });
    assert.deepEqual(correctedChecklistValue("reading", " 12,1 "), {
      value: 12.1,
    });
    store.resend(item.id, { reading: 12.1 });
    assert.equal(read(store).refused.size, 0);
    assert.equal(
      store.outbox().at(-1)?.change.record_id,
      item.refusal.change.record_id,
    );
  } finally {
    store.close();
  }
});

it("distinguishes an uncached checklist from an empty one and rejects invalid readings", () => {
  const store = open();
  try {
    const load = (connection: "offline" | "online", syncFailed = false) =>
      checklistLoadOf({ known: read(store).known, connection, syncFailed });
    assert.equal(load("offline"), "unavailable");
    assert.equal(load("online"), "loading");
    assert.equal(load("online", true), "error");
    pull(store, []);
    assert.equal(load("offline"), "ready");
    assert.equal(read(store).state.total, 0);
    assert.deepEqual(readingInputOf("-12,4"), { ok: true, reading: -12.4 });
    assert.deepEqual(readingInputOf("1 2"), {
      ok: false,
      problem: "not_number",
    });
    assert.deepEqual(readingInputOf("1000000000001"), {
      ok: false,
      problem: "too_big",
    });
  } finally {
    store.close();
  }
});
