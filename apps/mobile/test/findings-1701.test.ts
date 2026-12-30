import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { type FindingResponseInput, findingLines } from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { notAppliedReason, notAppliedTitle } from "../src/inbox/copy.ts";
import {
  type InboxItem,
  inboxOf,
  notAppliedChoices,
} from "../src/inbox/model.ts";
import {
  answerFinding,
  checklistOf,
  followUpProblem,
  recordResult,
  stepAnswers,
} from "../src/work-orders/checklist.ts";
import { workOrdersOf } from "../src/work-orders/store.ts";

// Findings on this phone with no signal (#1701). Sample: WO-1056 Inspect
// drive motor M-304, led by Dana Reyes; WO-1060 Repack gland is Marco Velez's.

const site = "0a000000-0000-4000-8000-000000000001";
const guard = "0a000000-0000-4000-8000-000000000011";
const pressure = "0a000000-0000-4000-8000-000000000012";
const inspection = "0a000000-0000-4000-8000-000000000021";
const repair = "0a000000-0000-4000-8000-000000000022";
const other = "0a000000-0000-4000-8000-000000000023";
const spare = "0a000000-0000-4000-8000-000000000024";
const dana = {
  id: "0a000000-0000-4000-8000-000000000031",
  name: "Dana Reyes",
  role: "Technician" as const,
};
const marco = "0a000000-0000-4000-8000-000000000032";
const at = "2026-12-07T15:52:00.000Z";
const order = { id: inspection, site_id: site, status: "in_progress" };

const row = (table: string, data: Record<string, unknown>): SyncedRow =>
  ({
    table,
    row: {
      site_id: site,
      version: 1,
      field_versions: {},
      deleted_at: null,
      ...data,
    },
  }) as unknown as SyncedRow;

const work = (id: string, more: Record<string, unknown> = {}) =>
  row("work_order", {
    id,
    code: `WO-10${id.slice(-2)}`,
    title: "Repack gland",
    location_id: "0a000000-0000-4000-8000-000000000041",
    work_type: "corrective",
    status: "approved",
    urgency: "normal",
    priority: 3,
    target_from: at,
    finish_by: at,
    status_since: at,
    created_at: at,
    created_by: dana.id,
    lead_id: marco,
    assignee_ids: [],
    ...more,
  });

function pull(store: DeviceStore, rows: SyncedRow[]) {
  store.applyPull({
    sites: [site],
    pages: [{ site_id: site, cursor: "next", more: false, rows }],
  });
}

const open = (name = ":memory:") =>
  DeviceStore.open(nodeSqliteDriver(name), () => true);

/** A phone where the guard failed and the pressure read high. */
function inspected(name?: string) {
  const store = open(name);
  const step = { work_order_id: inspection, section: "", required: true };
  pull(store, [
    work(inspection, { work_type: "inspection", lead_id: dana.id }),
    work(repair),
    work(other, { status: "cancelled" }),
    row("checklist_step", {
      ...step,
      id: guard,
      position: 1,
      kind: "pass_fail",
      title: "Guard in place",
    }),
    row("checklist_step", {
      ...step,
      id: pressure,
      position: 2,
      kind: "reading",
      title: "Discharge pressure",
      reading_min: 2,
      reading_max: 6,
      reading_unit: "bar",
    }),
  ]);
  const record = (
    id: string,
    kind: "pass_fail" | "reading",
    value: { outcome: "fail" } | { reading: number },
  ) => {
    const made = recordResult(store, order, { id, kind }, value, at);
    assert.ok(made.ok);
    return made.id;
  };
  return {
    store,
    failed: record(guard, "pass_fail", { outcome: "fail" }),
    high: record(pressure, "reading", { reading: 7.4 }),
  };
}

const ordersOf = (store: DeviceStore) =>
  workOrdersOf(store, site, dana, []).orders;
const read = (store: DeviceStore) =>
  stepAnswers(checklistOf(store, order, dana), ordersOf(store), inspection);
const answer = (
  store: DeviceStore,
  result: string,
  input: FindingResponseInput,
) => answerFinding(store, order, result, input, ordersOf(store), at);

it("shows both findings and answers them with no signal, across a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "hum-findings-"));
  const db = join(dir, "phone.sqlite");
  const phone = inspected(db);
  let { store } = phone;
  try {
    assert.deepEqual(
      [...read(store).findings.values()].map((f) => [f.id, f.kind, f.status]),
      [
        [phone.failed, "failed_step", "needs_action"],
        [phone.high, "reading", "needs_action"],
      ],
    );
    const link = { kind: "link", linked_work_order_id: repair } as const;
    const linked = answer(store, phone.high, link);
    assert.ok(linked.ok);
    assert.ok(
      answer(store, phone.failed, {
        kind: "no_action",
        reason: "  Guard is back on ",
      }).ok,
    );
    store.close();
    store = open(db);
    // Pressed again, the link is the one already there.
    assert.deepEqual(answer(store, phone.high, link), linked);
    const { findings, work: linkedWork } = read(store);
    const high = findings.get(pressure);
    assert.deepEqual(
      [high?.status, high?.open, high?.responsible_id],
      ["linked", true, marco],
    );
    assert.deepEqual(
      linkedWork.get(pressure)?.map((w) => w.id),
      [repair],
    );
    const failed = findings.get(guard);
    assert.ok(failed && high);
    const words = {
      finished: true,
      timeZone: "America/Chicago",
      nameOf: (id: string) => (id === marco ? "Marco Velez" : null),
    };
    assert.deepEqual(findingLines(high, words), ["Responsible: Marco Velez"]);
    assert.deepEqual(findingLines(failed, words), [
      "No action needed · Guard is back on",
      "Dana Reyes · Mon 7 Dec, 09:52",
    ]);
    assert.deepEqual(
      store
        .outbox()
        .filter((e) => e.change.table === "checklist_finding_response")
        .map((e) => [e.change.op, e.change.made_offline]),
      [
        ["create", true],
        ["create", true],
      ],
    );
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("refuses what Hum would, before it is queued", () => {
  const { store, failed, high } = inspected();
  try {
    const none = { kind: "no_action", reason: "Fine" } as const;
    const link = (id: string) =>
      ({ kind: "link", linked_work_order_id: id }) as const;
    const problem = (result: string, input: FindingResponseInput) => {
      const made = answer(store, result, input);
      return made.ok ? null : made.problem;
    };
    assert.equal(problem(high, none), "needs_recheck");
    assert.equal(problem(failed, { ...none, reason: "  " }), "invalid");
    assert.equal(problem(guard, none), "invalid");
    for (const id of [inspection, other, marco])
      assert.equal(problem(high, link(id)), "work_missing");
    for (const status of ["closed", "cancelled"]) {
      pull(store, [work(spare, { status, version: 2 })]);
      assert.equal(problem(high, link(spare)), "work_missing", status);
    }
    assert.equal(problem(failed, none), null);
    assert.equal(problem(failed, none), "decided");
    assert.equal(problem(failed, link(repair)), "decided");
    assert.equal(read(store).findings.get(guard)?.decision?.reason, "Fine");
    // Neither does the follow-up form, opened before the reason arrived.
    const follow = (step: string) =>
      followUpProblem(checklistOf(store, order, dana), ordersOf(store), {
        follow_up_of: inspection,
        follow_up_step_id: step,
      });
    assert.equal(follow(guard), "stepDecided");
    assert.equal(follow(pressure), null);
    assert.equal(problem(high, link(repair)), null);
    assert.equal(follow(pressure), "stepLinked");
  } finally {
    store.close();
  }
});

it("needs action again when the linked work is cancelled, and says Unassigned", () => {
  const { store, high } = inspected();
  try {
    assert.ok(
      answer(store, high, { kind: "link", linked_work_order_id: repair }).ok,
    );
    pull(store, [work(repair, { status: "cancelled", version: 2 })]);
    const { findings, work: linked } = read(store);
    const finding = findings.get(pressure);
    assert.equal(finding?.status, "needs_action");
    assert.equal(linked.get(pressure)?.length, 1, "the old link still shows");
    assert.ok(finding);
    assert.deepEqual(
      findingLines(finding, {
        finished: true,
        timeZone: "UTC",
        nameOf: () => null,
      }),
      ["Unassigned"],
    );
  } finally {
    store.close();
  }
});

it("drops an answer Hum refused and says why, with only Discard left", () => {
  const { store, high } = inspected();
  try {
    assert.ok(
      answer(store, high, { kind: "link", linked_work_order_id: repair }).ok,
    );
    const sent = store.outbox().at(-1);
    assert.ok(sent);
    store.applyReceipts([
      {
        change_id: sent.change.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "checklist_finding_linked",
      },
    ]);
    assert.equal(read(store).findings.get(pressure)?.status, "needs_action");
    const [refusal] = store.notApplied();
    assert.ok(refusal);
    assert.equal(
      notAppliedReason(refusal),
      "Another work order answered this step first.",
    );
    assert.deepEqual(notAppliedChoices(refusal), { correct: false });
    // Someone taken off the work hears who may answer, not who completes it.
    for (const [reason, detail] of [
      ["invalid", "work_order_not_assigned"],
      ["not_allowed", undefined],
    ] as const)
      assert.equal(
        notAppliedReason({ ...refusal, reason, detail }),
        "Only a Planner, or someone who may record on this work order, can answer this step.",
      );
    assert.equal(
      notAppliedReason({
        ...refusal,
        reason: "invalid",
        detail: "checklist_finding_work_missing",
      }),
      "That work order was closed, cancelled or removed, or isn’t at this site.",
    );
  } finally {
    store.close();
  }
});

it("keeps every refused answer at its step, whoever's result the finding is", () => {
  const { store, failed } = inspected();
  const refuse = () =>
    store.applyReceipts(
      store
        .outbox()
        .filter((e) => !e.receipt)
        .map(({ change: { change_id, table } }) =>
          table === "checklist_finding_response"
            ? {
                change_id,
                outcome: "refused",
                reason: "invalid",
                detail: "checklist_finding_decided",
              }
            : {
                change_id,
                outcome: "applied",
                record_version: 1,
                field_versions: {},
                conflicts: [],
              },
        ),
    );
  const refusedAt = (step: string) =>
    (checklistOf(store, order, dana).refusedAnswers.get(step) ?? []).map(
      (r) => r.kind,
    );
  try {
    const link = { kind: "link", linked_work_order_id: repair } as const;
    assert.ok(answer(store, failed, link).ok);
    refuse();
    // Marco failed the step too, and that reached Hum first with a reason.
    const theirs = "0a000000-0000-4000-8000-000000000051";
    const result = (id: string, sync_seq: number, created_by: string) =>
      row("checklist_result", {
        id,
        work_order_id: inspection,
        step_id: guard,
        outcome: "fail",
        reading: null,
        note: null,
        recorded_at: at,
        recorded_by_name: "Marco Velez",
        made_offline: false,
        created_by,
        sync_seq,
      });
    pull(store, [
      result(theirs, 5, marco),
      result(failed, 8, dana.id),
      row("checklist_finding_response", {
        id: "0a000000-0000-4000-8000-000000000052",
        work_order_id: inspection,
        result_id: theirs,
        step_id: guard,
        kind: "no_action",
        linked_work_order_id: null,
        reason: "Guard is out of use",
        decided_at: at,
        decided_by_name: "Marco Velez",
        created_by: marco,
        created_at: at,
        sync_seq: 6,
      }),
    ]);
    const stands = () => read(store).findings.get(guard);
    assert.equal(stands()?.id, theirs);
    assert.equal(stands()?.status, "no_action");
    assert.deepEqual(refusedAt(guard), ["link"]);
    assert.deepEqual(refusedAt(pressure), []);
    // A second one, sent from an older screen, stays beside it.
    store.create("checklist_finding_response", site, {
      work_order_id: inspection,
      result_id: theirs,
      kind: "no_action",
      reason: "Fine",
      decided_at: at,
    });
    refuse();
    assert.deepEqual(refusedAt(guard), ["link", "no_action"]);
    const [first] = store.notApplied();
    assert.ok(first);
    store.discard(first.change.change_id);
    assert.deepEqual(refusedAt(guard), ["no_action"], "only that one goes");
    assert.equal(stands()?.status, "no_action");
  } finally {
    store.close();
  }
});

it("orders a reason and a cancelled follow-up by Hum's whole time", () => {
  const { store, failed } = inspected();
  try {
    pull(store, [
      row("checklist_finding_response", {
        id: "0a000000-0000-4000-8000-000000000052",
        work_order_id: inspection,
        result_id: failed,
        step_id: guard,
        kind: "no_action",
        linked_work_order_id: null,
        reason: "Guard is out of use",
        decided_at: at,
        decided_by_name: "Marco Velez",
        created_by: marco,
        created_at: "2026-12-07T15:52:00.123456+00:00",
        sync_seq: 6,
      }),
    ]);
    for (const [created_at, status] of [
      ["2026-12-07T15:52:00.1239+00:00", "needs_action"],
      ["2026-12-07T15:52:00.1231+00:00", "no_action"],
    ] as const) {
      pull(store, [
        work(spare, {
          status: "cancelled",
          follow_up_of: inspection,
          follow_up_step_id: guard,
          created_at,
          version: status === "no_action" ? 3 : 2,
        }),
      ]);
      assert.equal(read(store).findings.get(guard)?.status, status);
    }
  } finally {
    store.close();
  }
});

it("names the step of a refused answer and what was answered, only while the inspection is readable", () => {
  const { store, failed, high } = inspected();
  try {
    assert.ok(
      answer(store, failed, { kind: "no_action", reason: "Refitted" }).ok,
    );
    assert.ok(
      answer(store, high, { kind: "link", linked_work_order_id: repair }).ok,
    );
    store.applyReceipts(
      store.outbox().map(({ change }) =>
        change.table === "checklist_finding_response"
          ? {
              change_id: change.change_id,
              outcome: "refused",
              reason: "invalid",
              detail: "checklist_finding_linked",
            }
          : {
              change_id: change.change_id,
              outcome: "applied",
              record_version: 1,
              field_versions: {},
              conflicts: [],
            },
      ),
    );
    const items = () =>
      inboxOf(store, site, ["Technician"], new Map(), dana.id).items as Extract<
        InboxItem,
        { kind: "not_applied" }
      >[];
    const shown = () =>
      items().map((i) => [
        notAppliedTitle(i.refusal),
        (i.lines ?? []).map((l) => `${l.field}: ${l.now}`),
      ]);
    const repairName = String(store.record("work_order", repair)?.data.title);
    const repairCode = String(store.record("work_order", repair)?.data.code);
    assert.deepEqual(shown(), [
      [
        "This reason wasn’t added",
        ["Step: Guard in place", "Why no action is needed: Refitted"],
      ],
      [
        "This link to a work order wasn’t added",
        [
          "Step: Discharge pressure",
          `Work order: ${repairCode} · ${repairName}`,
        ],
      ],
    ]);
    for (const { refusal } of items())
      assert.equal(
        notAppliedReason(refusal),
        "Another work order answered this step first.",
      );
    // The site was taken away: what they typed stays, and nothing else shows.
    store.applyPull({ sites: [], pages: [] });
    assert.deepEqual(
      items().flatMap((i) => (i.lines ?? []).map((l) => l.now)),
      items().length > 0 ? ["Refitted"] : [],
    );
  } finally {
    store.close();
  }
});

/** What Hum said of a reason saved before this phone's follow-up reached it. */
const reasonFirst = (failed: string) =>
  row("checklist_finding_response", {
    id: "0a000000-0000-4000-8000-000000000052",
    work_order_id: inspection,
    result_id: failed,
    step_id: guard,
    kind: "no_action",
    linked_work_order_id: null,
    reason: "Guard is out of use",
    decided_at: at,
    decided_by_name: "Marco Velez",
    created_by: marco,
    created_at: "2026-12-07T15:52:00.123456+00:00",
    sync_seq: 6,
  });

/** A follow-up raised from the guard step, with an hour logged on it. */
function raised(store: DeviceStore) {
  const draft = store.create("work_order", site, {
    title: "Refit guard",
    location_id: "0a000000-0000-4000-8000-000000000041",
    work_type: "corrective",
    urgency: "normal",
    follow_up_of: inspection,
    follow_up_step_id: guard,
  });
  const hour = store.create("work_order_time", site, {
    work_order_id: draft.record_id,
    person_id: dana.id,
    kind: "manual",
    started_at: "2026-12-07T14:00:00.000Z",
    ended_at: "2026-12-07T15:00:00.000Z",
  });
  return { draft, hour };
}
const refuse = (store: DeviceStore, change_id: string, detail?: string) =>
  store.applyReceipts([
    {
      change_id,
      outcome: "refused",
      reason: detail ? "invalid" : "not_allowed",
      ...(detail && { detail }),
    },
  ]);
const standing = (store: DeviceStore) => {
  const f = read(store).findings.get(guard);
  return [f?.status, f?.work_order_id, f?.responsible_id, f?.decision?.reason];
};
const mayFollowUp = (store: DeviceStore) =>
  followUpProblem(checklistOf(store, order, dana), ordersOf(store), {
    follow_up_of: inspection,
    follow_up_step_id: guard,
  });

it("a refused follow-up never displaces the reason that stands, moved, discarded or restarted", () => {
  const dir = mkdtempSync(join(tmpdir(), "hum-findings-"));
  const db = join(dir, "phone.sqlite");
  const phone = inspected(db);
  let { store } = phone;
  try {
    const { draft, hour } = raised(store);
    assert.deepEqual(
      standing(store).slice(0, 2),
      ["linked", draft.record_id],
      "waiting for Hum, it is this phone's answer",
    );
    assert.equal(mayFollowUp(store), "stepLinked");
    refuse(store, draft.change_id, "checklist_finding_decided");
    refuse(store, hour.change_id);
    pull(store, [reasonFirst(phone.failed)]);
    const stands = (when: string) => {
      assert.deepEqual(
        standing(store),
        ["no_action", null, null, "Guard is out of use"],
        when,
      );
      assert.equal(mayFollowUp(store), "stepDecided", when);
      const again = answer(store, phone.failed, {
        kind: "link",
        linked_work_order_id: repair,
      });
      assert.deepEqual(again, { ok: false, problem: "decided" }, when);
    };
    stands("refused");
    const shown = () => read(store).work.get(guard) ?? [];
    assert.deepEqual(
      shown().map((w) => [w.id, w.refusal?.detail]),
      [[draft.record_id, "checklist_finding_decided"]],
      "still at its step",
    );
    store.moveEntries([hour.change_id], repair);
    stands("moving");
    const moved = store.outbox().at(-1)?.change.change_id as string;
    store.applyReceipts([
      {
        change_id: moved,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      },
    ]);
    assert.equal(store.followUpMovedTo(draft.record_id), repair);
    stands("moved");
    assert.ok(!shown().some((w) => w.id === repair), "not the step's work");
    store.close();
    store = open(db);
    stands("restarted");
    store.discard(draft.change_id);
    stands("discarded");
    assert.deepEqual(shown(), []);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("a refused follow-up leaves the job Hum kept standing, whatever else was refused on it", () => {
  const { store } = inspected();
  try {
    const { draft } = raised(store);
    const plan = store.command("work_order", draft.record_id, {
      kind: "plan",
      from: "approved",
    });
    refuse(store, draft.change_id, "checklist_finding_linked");
    refuse(store, plan as string);
    pull(store, [
      work(spare, {
        status: "complete",
        follow_up_of: inspection,
        follow_up_step_id: guard,
      }),
    ]);
    assert.deepEqual(standing(store), ["work_done", spare, marco, undefined]);
    assert.deepEqual(
      read(store)
        .work.get(guard)
        ?.map((w) => w.id),
      [spare, draft.record_id],
      "the job that stands comes first",
    );
    assert.equal(mayFollowUp(store), "stepLinked");
  } finally {
    store.close();
  }
});

it("needs action again when a follow-up was refused and nobody else answered", () => {
  const { store, failed } = inspected();
  try {
    const { draft } = raised(store);
    refuse(store, draft.change_id);
    assert.deepEqual(standing(store), ["needs_action", null, null, undefined]);
    assert.equal(mayFollowUp(store), null);
    // Corrected and sent again, it is this phone's answer once more.
    store.resend(draft.change_id, { title: "Refit the guard" });
    assert.deepEqual(standing(store).slice(0, 2), ["linked", draft.record_id]);
    refuse(store, store.outbox().at(-1)?.change.change_id as string);
    assert.ok(
      answer(store, failed, { kind: "link", linked_work_order_id: repair }).ok,
    );
    assert.deepEqual(standing(store).slice(0, 2), ["linked", repair]);
  } finally {
    store.close();
  }
});
