import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { WaitingApproval, WorkOrderApproval } from "@hum/session";
import { moveFrom, WORK_ORDER_REFUSALS } from "@hum/session";
import type { Json, PushRequest, SyncedRow } from "@hum/sync";
import { DeviceStore, httpTransport, SyncEngine } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { notAppliedReason } from "../src/inbox/copy.ts";
import { inboxOf, settleFields } from "../src/inbox/model.ts";
import { refusedCardOf } from "../src/work-orders/model.ts";
import {
  discardRefusal,
  type KnownApprovals,
  moveWorkOrder,
  putOnHold,
  resumeWork,
  startCommands,
  type WorkOrderNode,
  workOrdersOf,
} from "../src/work-orders/store.ts";

// What the phone says when Hum refuses a start for its approval (#1523,
// Approval rules 5 to 7): Hum's receipts over the real transport, on a real
// device store. Sample: Dana Reyes on WO-1067, Grace Mensah approving.

const SERVER = "https://hum.example.test";
const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const JOB = "0d000000-0000-4000-8000-000000001067";
const HOLD = "401d0000-0000-4000-8000-000000000001";
const CLASH = "c0ffee00-0000-4000-8000-000000000001";
const TZ = "America/Chicago";
const AT = "2026-12-22T12:00:00.000Z";

const WAITING = "work_order_waiting_approval";
const REJECTED = "work_order_approval_rejected";
const PERMIT = "work_order_permit_not_met";
const MOVED = "work_order_status_changed";
const WORDS = {
  [WAITING]:
    "It was waiting for approval when it reached Hum. Someone must approve it before work starts.",
  [REJECTED]:
    "This work order was rejected. A planner has to submit it again before work can start.",
};
const MOVED_WORDS = "Someone had already moved it, so the move no longer fits.";
const CODES = [WAITING, REJECTED] as const;

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    version: 1,
    field_versions: {},
    deleted_at: null,
    site_id: SITE,
    ...data,
  },
});
const job = (over: Record<string, Json> = {}) =>
  row("work_order", {
    id: JOB,
    code: "WO-1067",
    asset_id: null,
    location_id: LINE,
    title: "Replace the infeed gearbox",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "scheduled",
    status_since: AT,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: AT,
    finish_by: "2027-01-08T14:00:00.000Z",
    created_by: DANA,
    created_at: AT,
    lead_id: DANA,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: "2026-12-23",
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: {},
    ...over,
  });
/** On hold as Hum has it: from Scheduled, unless it had started. */
const onHold = (from: "scheduled" | "in_progress" = "scheduled") => [
  job({ status: "on_hold" }),
  row("work_order_hold", {
    id: HOLD,
    work_order_id: JOB,
    reason_key: "parts",
    reason: "Waiting for parts",
    note: null,
    from_status: from,
    started_at: AT,
    created_at: AT,
    created_by: DANA,
    held_by_name: "Dana Reyes",
    ended_at: null,
    end_kind: null,
  }),
];

/** A phone that holds these rows, and a Hum that refuses each change for the next detail given, as `invalid` unless told. */
async function phone(...rows: SyncedRow[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-refused-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  const answers: string[] = [];
  let reason = "invalid";
  const engine = new SyncEngine(
    store,
    httpTransport({
      baseUrl: SERVER,
      token: () => "token-dana",
      fetch: async (url, init) => {
        if (url.endsWith("/api/sync/pull"))
          return Response.json({
            sites: [SITE],
            pages: [{ site_id: SITE, cursor: "c", more: false, rows }],
          });
        assert.ok(url.endsWith("/api/sync/push"), url);
        const { changes }: PushRequest = JSON.parse(String(init.body));
        return Response.json({
          receipts: changes.map((change) => {
            const { change_id } = change;
            if (change.op === "discard")
              return {
                change_id,
                outcome: "applied",
                record_version: 1,
                field_versions: {},
                conflicts: [],
              };
            const detail = answers.shift();
            assert.ok(detail, `nothing to answer ${change.table} with`);
            return { change_id, outcome: "refused", reason, detail };
          }),
        });
      },
    }),
  );
  await engine.syncUntilDrained();
  const refuse = async (...details: string[]) => {
    answers.push(...details);
    store.queueSaved();
    await engine.syncUntilDrained();
    assert.deepEqual(answers, []);
  };
  return {
    store,
    refuseAs(given: string, detail: string): Promise<void> {
      reason = given;
      return refuse(detail);
    },
    refuse,
  };
}

const actor = { id: DANA, name: "Dana Reyes", role: "Technician" } as const;
function shown(store: DeviceStore): WorkOrderNode {
  const order = workOrdersOf(store, SITE, actor, []).orders[0];
  assert.ok(order);
  return order;
}
/** The record's card in words, its time left out; null for none. */
const card = (store: DeviceStore) =>
  refusedCardOf(shown(store), [], null, TZ).card?.body.replace(
    /at \S+( [AP]M)?\. /,
    "at TIME. ",
  ) ?? null;
/** Each Not applied reason in the Inbox, in its order. */
const inbox = (store: DeviceStore) =>
  inboxOf(store, SITE, ["Technician"]).items.flatMap((item) =>
    item.kind === "not_applied" ? [notAppliedReason(item.refusal)] : [],
  );
const discardShown = (store: DeviceStore) => {
  const { refusal } = shown(store);
  assert.ok(refusal);
  discardRefusal(store, refusal);
};
const start = moveFrom("scheduled", "start");
const complete = moveFrom("in_progress", "complete");
const movedTo = (status: string, why: string) =>
  `You moved WO-1067 to ${status} on this phone at TIME. ${why} Nothing else changed.`;
const changed = (why: string) =>
  `You changed WO-1067 on this phone at TIME. ${why} Nothing else changed.`;

describe("the reason a start was refused for its approval (#1523)", () => {
  for (const code of CODES) {
    it(`is the same on the card and in the Inbox for Start work: ${code}`, async () => {
      const { store, refuse } = await phone(job());
      assert.ok(moveWorkOrder(store, JOB, start).ok);
      await refuse(code);
      assert.equal(card(store), movedTo("In progress", WORDS[code]));
      assert.deepEqual(inbox(store), [WORDS[code]]);
      assert.equal(shown(store).status, "scheduled");
    });

    it(`is the same for resuming work held before any start: ${code}`, async () => {
      const { store, refuse } = await phone(...onHold());
      resumeWork(store, JOB, HOLD);
      await refuse(code);
      assert.equal(shown(store).refusal?.move, null);
      assert.equal(card(store), changed(WORDS[code]));
      assert.deepEqual(inbox(store), [WORDS[code]]);
      assert.equal(shown(store).status, "on_hold");
    });

    it(`is the same for a choice on a clash: ${code}`, async () => {
      const { store, refuse } = await phone(
        job(),
        row("sync_conflict", {
          id: CLASH,
          table_name: "work_order",
          record_id: JOB,
          field: "title",
          status: "open",
          detail: true,
          base_value: "Replace gearbox",
          server_value: "Replace the infeed gearbox",
          client_value: "Replace the gearbox",
          base_field_version: 0,
          server_field_version: 1,
          client_person_id: DANA,
          client_device_id: "phone-1",
          client_name: "Dana Reyes",
          client_device: "phone",
          client_made_at: AT,
          client_made_offline: true,
          client_received_at: AT,
          created_at: AT,
          server_steps: [],
          resolution: null,
          resolved_value: null,
          resolved_name: null,
        }),
      );
      const [clash] = inboxOf(store, SITE, ["Technician"]).items;
      assert.ok(clash?.kind === "clash");
      const choose = () =>
        store.command("sync_conflict", CLASH, settleFields(clash, "device"));
      choose();
      await refuse(code);
      assert.deepEqual(inbox(store), [WORDS[code]]);
      // Any other reason keeps today's words.
      choose();
      await refuse("conflict_value_invalid");
      assert.deepEqual(inbox(store), [
        WORDS[code],
        "Hum couldn’t apply this choice.",
      ]);
    });
  }

  it("has the approved words for that one reason and detail only", async () => {
    // The sync reasons are a type, so its source is the only list of them.
    const protocol = fs.readFileSync(
      new URL("../../../packages/sync/src/protocol.ts", import.meta.url),
      "utf8",
    );
    const union = /export type RefusalReason =([^;]+);/.exec(protocol)?.[1];
    const reasons = [...(union ?? "").matchAll(/^ {2}\| "(\w+)"/gm)].map(
      ([, reason = ""]) => reason,
    );
    assert.ok(reasons.includes("invalid") && reasons.length > 1);
    assert.ok(WORK_ORDER_REFUSALS.some((code) => code === REJECTED));
    const pairs = [
      ...WORK_ORDER_REFUSALS.map((code) => ["invalid", code] as const),
      ...reasons
        .filter((reason) => reason !== "invalid")
        .map((reason) => [reason, REJECTED] as const),
    ];
    const { store, refuse, refuseAs } = await phone(job());
    const told: string[] = [];
    for (const [reason, code] of pairs) {
      assert.ok(moveWorkOrder(store, JOB, start).ok);
      await refuseAs(reason, code);
      const { refusal } = shown(store);
      assert.deepEqual([refusal?.reason, refusal?.detail], [reason, code]);
      const [said, ...more] = inbox(store);
      assert.ok(said && more.length === 0, `${reason} ${code}`);
      const onCard = card(store)?.includes(WORDS[REJECTED]);
      assert.equal(said === WORDS[REJECTED], onCard, `${reason} ${code}`);
      if (onCard) told.push(`${reason} ${code}`);
      discardShown(store);
      await refuse();
    }
    assert.deepEqual(told, [`invalid ${REJECTED}`]);
  });

  it("leaves other refusals of a work order in today's words", async () => {
    const { store, refuse } = await phone(job());
    assert.ok(moveWorkOrder(store, JOB, start).ok);
    await refuse(PERMIT);
    assert.deepEqual(inbox(store), [
      "Hum couldn’t save this change as it was entered.",
    ]);
  });
});

describe("which refusal the card shows (#1523)", () => {
  /** Start work, a hold and Complete, all made before Hum answered the first. */
  async function threeRefused(first: string) {
    const made = await phone(job());
    const { store, refuse } = made;
    assert.ok(moveWorkOrder(store, JOB, start).ok);
    assert.ok(putOnHold(store, shown(store), "parts", null).ok);
    assert.ok(moveWorkOrder(store, JOB, complete).ok);
    await refuse(first, MOVED, MOVED);
    return made;
  }

  for (const code of CODES)
    it(`is the start's first, and discarding it shows the next: ${code}`, async () => {
      const { store, refuse } = await threeRefused(code);
      const generic = "Hum couldn’t save this change as it was entered.";
      assert.deepEqual(inbox(store), [WORDS[code], generic, generic]);
      const [first] = inboxOf(store, SITE, ["Technician"]).items;
      assert.equal(shown(store).refusal?.change_id, first?.id);
      assert.equal(card(store), movedTo("In progress", WORDS[code]));

      discardShown(store);
      assert.equal(card(store), movedTo("Complete", MOVED_WORDS));
      assert.deepEqual(inbox(store), [generic, generic]);
      // Hum's answer to the discard changes nothing the person sees.
      await refuse();
      assert.equal(card(store), movedTo("Complete", MOVED_WORDS));
      discardShown(store);
      assert.equal(card(store), changed(MOVED_WORDS));
      discardShown(store);
      assert.equal(card(store), null);
      assert.deepEqual(inbox(store), []);
    });

  it("is still the latest when the start was refused for its permit", async () => {
    const { store } = await threeRefused(PERMIT);
    assert.equal(card(store), movedTo("Complete", MOVED_WORDS));
    assert.equal(inbox(store).length, 3);
  });

  it("leaves a settled refusal out before Hum answers the discard", async () => {
    const { store, refuse } = await phone(job());
    assert.ok(moveWorkOrder(store, JOB, start).ok);
    await refuse(WAITING);
    discardShown(store);
    assert.equal(card(store), null);
    assert.ok(moveWorkOrder(store, JOB, start).ok);
    await refuse(REJECTED);
    assert.equal(card(store), movedTo("In progress", WORDS[REJECTED]));
    assert.deepEqual(inbox(store), [WORDS[REJECTED]]);
  });

  it("reads no refusals for a work order that has none", async () => {
    const { store, refuse } = await phone(job());
    const read = store.refusedChanges.bind(store);
    const asked: string[] = [];
    store.refusedChanges = (table, id) => {
      asked.push(id);
      return read(table, id);
    };
    shown(store);
    assert.deepEqual(asked, []);
    assert.ok(moveWorkOrder(store, JOB, start).ok);
    await refuse(WAITING);
    shown(store);
    assert.deepEqual(asked, [JOB]);
  });
});

describe("the phone's own guard on a start (#1523)", () => {
  const rule = { id: "r1", name: "Big jobs" };
  const waiting = (emergency: boolean): WaitingApproval => ({
    version: 1,
    id: "ap000000-0000-4000-8000-000000000001",
    state: "waiting",
    started_before: false,
    emergency,
    rule,
    asked_at: AT,
    waits_for: { kind: "person", id: "p-grace", name: "Grace Mensah" },
    backup: { id: "p-sam", name: "Sam Kim" },
  });
  const rejected: WorkOrderApproval = {
    id: waiting(false).id,
    state: "rejected",
    started_before: false,
    rule,
    submit_again: null,
    decided: {
      approval_id: waiting(false).id,
      work_order_id: JOB,
      decision: "rejected",
      rule,
      estimated_cost: 5200,
      own_request: false,
      by: { id: "p-grace", name: "Grace Mensah" },
      at: AT,
      decided_as: "approver",
      started_before: false,
      reason: "Replace the seal",
    },
  };
  const stops: [string, WorkOrderApproval][] = [
    ["waiting", waiting(false)],
    ["held", { state: "held" }],
    ["rejected", rejected],
  ];

  /** What each way to start says, and how many changes it queued. */
  async function tries(
    approvals: readonly WorkOrderApproval[],
    rows: { scheduled: SyncedRow[]; held: SyncedRow[] } = {
      scheduled: [job()],
      held: onHold(),
    },
  ) {
    const began = async (
      using: SyncedRow[],
      act: (c: ReturnType<typeof startCommands>) => unknown,
    ) => {
      const { store } = await phone(...using);
      let heard: KnownApprovals = new Map();
      // The screen keeps the commands it was drawn with while Hum's answer changes.
      const commands = startCommands(store, {
        siteId: SITE,
        actor,
        assets: [],
        approvals: () => heard,
      });
      for (const approval of approvals)
        heard = new Map([[JOB, { approval, read_at: AT }]]);
      act(commands);
      return store.outbox().length;
    };
    return {
      start: await began(rows.scheduled, (c) => c.move(JOB, start)),
      timer: await began(rows.scheduled, (c) =>
        c.logTime({ id: JOB, site_id: SITE }, { kind: "start", at: AT }),
      ),
      resume: await began(rows.held, (c) => c.resume(JOB, HOLD)),
    };
  }
  const NONE = { start: 0, timer: 0, resume: 0 };
  const ALL = { start: 1, timer: 1, resume: 1 };

  for (const [name, approval] of stops)
    it(`queues no start, timer or resume while it is ${name}`, async () => {
      assert.deepEqual(await tries([approval]), NONE);
    });

  it("lets a waiting emergency go, and not once it is rejected before the start", async () => {
    assert.deepEqual(await tries([waiting(true)]), ALL);
    assert.deepEqual(await tries([waiting(true), rejected]), NONE);
  });

  it("goes by Hum's emergency, never by the urgency", async () => {
    const urgent = { urgency: "emergency" };
    const [held, ...rest] = onHold();
    assert.ok(held);
    assert.deepEqual(
      await tries([waiting(false)], {
        scheduled: [job(urgent)],
        held: [job({ ...urgent, status: "on_hold" }), ...rest],
      }),
      NONE,
    );
  });

  it("resumes work that has started, whatever its approval", async () => {
    // Its own start, as Hum recorded it, or only the hold that came after.
    const event = row("work_order_event", {
      id: "e0000000-0000-4000-8000-000000000001",
      work_order_id: JOB,
      kind: "started",
      from_status: "scheduled",
      to_status: "in_progress",
    });
    for (const [name, approval] of [
      ...stops,
      ["emergency", waiting(true)] as const,
    ])
      for (const rows of [onHold("in_progress"), [...onHold(), event]]) {
        const { store } = await phone(...rows);
        const commands = startCommands(store, {
          siteId: SITE,
          actor,
          assets: [],
          approvals: () => new Map([[JOB, { approval, read_at: AT }]]),
        });
        assert.ok(commands.resume(JOB, HOLD), name);
      }
  });
});
