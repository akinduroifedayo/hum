import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { WaitingApproval, WorkOrderApproval } from "@hum/session";
import { approvalStopsStart, moveFrom } from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  type ApprovalMoment,
  approvalCheckOf,
  approvalLeadNoteOf,
  approvalNote,
  approvalSpoken,
  approvalStateOf,
  approvalStopOf,
  recordApprovalCheckOf,
} from "../src/work-orders/approval.ts";
import {
  type ApprovalRead,
  type ApprovalsReader,
  approvalsApi,
  approvalsRead,
  approvalsReader,
  approvalsShelf,
  withRead,
} from "../src/work-orders/approvals-saved.ts";
import { phoneTimeStripOf } from "../src/work-orders/hold-model.ts";
import { rowStateOf, thirdLineOf } from "../src/work-orders/list.ts";
import { refusalWhy } from "../src/work-orders/model.ts";
import { readinessHeading } from "../src/work-orders/readiness-lines.ts";
import {
  leadStateOf,
  nextStepSentence,
  pageOrder,
  recordBarOf,
} from "../src/work-orders/record-page.ts";
import {
  changeReadiness,
  type KnownApprovals,
  moveWorkOrder,
  putOnHold,
  resumeWork,
  startCommands,
  timeSheetOf,
  type WorkOrderNode,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import {
  createAndStartFromToday,
  startFromToday,
  type TodayInput,
  todayOf,
} from "../src/work-orders/today.ts";

// Approvals on the phone (#1521; Approval rules 4 to 7), on a real device
// store with no transport. Sample: Dallas Plant 02, Dana Reyes on the work,
// Grace Mensah approving, Sam Kim her backup.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const PRESS = "a55e0000-0000-4000-8000-000000000001";
const DANA = "da0a0000-0000-4000-8000-000000000001";
const JOB = "0d000000-0000-4000-8000-000000001067";
const OTHER = "0d000000-0000-4000-8000-000000001068";
const TZ = "America/Chicago";
const NOW = new Date("2026-12-23T18:00:00.000Z");
const READ_AT = "2026-12-23T13:50:00.000Z";
const SERVER = "https://hum.example.test";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const waiting = (over: Partial<WaitingApproval> = {}): WaitingApproval => ({
  version: 1,
  id: "ap000000-0000-4000-8000-000000000001",
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: "2026-12-22T15:00:00.000Z",
  waits_for: { kind: "person", id: "p-grace", name: "Grace Mensah" },
  backup: { id: "p-sam", name: "Sam Kim" },
  ...over,
});

function decision(
  state: "approved" | "rejected",
  started_before = false,
): WorkOrderApproval {
  const { id, rule } = waiting();
  return {
    id,
    state,
    started_before,
    rule,
    submit_again: null,
    decided: {
      approval_id: id,
      work_order_id: JOB,
      decision: state,
      rule,
      estimated_cost: 0,
      own_request: false,
      by: { id: "reviewer", name: "Sky Reed" },
      at: READ_AT,
      decided_as: "approver",
      started_before,
      reason: state === "rejected" ? "Replace seal" : null,
    },
  };
}
const states: WorkOrderApproval[] = [
  waiting(),
  decision("approved"),
  decision("rejected"),
  decision("rejected", true),
  { state: "held" },
];
const known = (over?: Partial<WaitingApproval>): KnownApprovals =>
  new Map([[JOB, { approval: waiting(over), read_at: READ_AT }]]);

const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: { version: 1, field_versions: {}, deleted_at: null, ...data },
});

const jobRow = (id: string, over: Record<string, Json> = {}): SyncedRow =>
  row("work_order", {
    id,
    site_id: SITE,
    code: id === JOB ? "WO-1067" : "WO-1068",
    asset_id: null,
    location_id: LINE,
    title: "Replace the infeed gearbox",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    status: "scheduled",
    status_since: "2026-12-22T12:00:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-22T12:00:00.000Z",
    finish_by: "2027-01-08T14:00:00.000Z",
    created_by: DANA,
    created_at: "2026-12-22T12:00:00.000Z",
    lead_id: DANA,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: "2026-12-23",
    scheduled_shift_id: null,
    scheduled_start_time: null,
    readiness: {},
    ...over,
  });

function phone(...rows: SyncedRow[]): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-approval-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [{ site_id: SITE, cursor: "c1", more: false, rows }],
  });
  return store;
}

const actor = {
  id: DANA,
  name: "Dana Reyes",
  role: "Technician",
} as const;
const today = (approvals?: KnownApprovals): TodayInput => ({
  siteId: SITE,
  actor,
  roles: ["Technician"],
  assets: [{ id: PRESS, criticality: null }],
  timeZone: TZ,
  now: NOW,
  approvals,
});
function shown(
  store: DeviceStore,
  approvals?: KnownApprovals,
  id = JOB,
): WorkOrderNode {
  const order = workOrdersOf(store, SITE, actor, [], approvals).orders.find(
    (o) => o.id === id,
  );
  assert.ok(order);
  return order;
}
function startedBefore(order: WorkOrderNode) {
  const a = order.approval;
  assert.ok(a && a.state === "waiting");
  return a.started_before;
}
const queued = (store: DeviceStore) =>
  store.outbox().map(({ change }) => `${change.table} ${change.op}`);

const online: ApprovalMoment = { timeZone: TZ, now: NOW, offline: false };
const offline: ApprovalMoment = { ...online, offline: true };

/** Approvals `workOrderApprovalOf` takes, that the phone can't show or trust. */
const malformed: [string, object][] = [
  ...["", "soon", "5", "2026-12-22", "2026-13-45T15:00:00.000Z"].map(
    (asked_at): [string, object] => [`asked_at "${asked_at}"`, { asked_at }],
  ),
  ...[undefined, null, "crew"].map((kind): [string, object] => [
    `waits_for.kind ${kind}`,
    { waits_for: { kind, id: "p-grace", name: "Grace Mensah" } },
  ]),
];

describe("reading the site's approvals (#1521)", () => {
  const body = (...work_orders: unknown[]) => ({ work_orders });

  it("clears on Hum's own null, and on nothing else", () => {
    const held = known();
    const after = (approval: object) =>
      withRead(
        held,
        approvalsRead(body({ id: JOB, ...approval })),
        "2026-12-23T17:00:00.000Z",
      );
    assert.equal(after({ approval: null }).size, 0);
    // An old server, a state this version can't read, and a damaged answer.
    for (const answer of [
      {},
      { approval: undefined },
      { approval: { ...waiting(), state: "parked" } },
      { approval: { ...waiting(), emergency: "no" } },
      { approval: "waiting" },
      { approval: {} },
      { approval: false },
    ])
      assert.deepEqual(after(answer), held, JSON.stringify(answer));
  });

  for (const [name, part] of malformed)
    it(`doesn't take ${name}, an emergency's either`, () => {
      const held = known();
      for (const emergency of [false, true]) {
        const read = approvalsRead(
          body({ id: JOB, approval: { ...waiting({ emergency }), ...part } }),
        );
        assert.equal(read.size, 0);
        assert.deepEqual(withRead(held, read, NOW.toISOString()), held);
        const store = phone(jobRow(JOB));
        const after = withRead(held, read, NOW.toISOString());
        assert.equal(startFromToday(store, today(after), JOB).ok, false);
        assert.deepEqual(queued(store), []);
      }
    });

  it("refuses an answer that isn't the site's work orders", () => {
    for (const answer of [null, [], {}, { work_orders: null }])
      assert.throws(() => approvalsRead(answer));
  });

  it("takes the newer approval, with when it was read", () => {
    const next = withRead(
      known(),
      approvalsRead(body({ id: JOB, approval: waiting({ emergency: true }) })),
      "2026-12-23T17:00:00.000Z",
    );
    assert.deepEqual(next.get(JOB)?.approval, waiting({ emergency: true }));
    assert.equal(next.get(JOB)?.read_at, "2026-12-23T17:00:00.000Z");
  });

  it("asks for the site's work orders with the session's token", async () => {
    const asked: string[] = [];
    const answer = await approvalsApi(SERVER, "token-1", SITE, {
      fetch: async (url, init) => {
        asked.push(
          String(url),
          new Headers(init?.headers).get("authorization") ?? "",
        );
        return Response.json(body({ id: JOB, approval: waiting() }));
      },
    })();
    assert.deepEqual(asked, [
      `${SERVER}/api/sites/${SITE}/work-orders`,
      "Bearer token-1",
    ]);
    assert.ok(answer.kind === "ok");
    assert.deepEqual(answer.value.get(JOB), waiting());
  });
});

describe("approvals kept on the phone (#1521)", () => {
  const me = { server: SERVER, personId: DANA, siteId: SITE };
  function files() {
    const all = new Map<string, Map<string, string>>();
    const shelf = () =>
      approvalsShelf((name) => {
        const data = all.get(name) ?? new Map<string, string>();
        all.set(name, data);
        return {
          get: (key) => data.get(key) ?? null,
          set: (key, value) => void data.set(key, value),
          clear: () => data.clear(),
        };
      });
    return { all, shelf };
  }
  it("keeps all states including nobody across restart", () => {
    const { shelf } = files();
    for (const approval of [
      ...states,
      waiting({ waits_for: { kind: "nobody" }, backup: null }),
    ]) {
      shelf()
        .cache(me)
        .save(new Map([[JOB, { approval, read_at: READ_AT }]]));
      assert.deepEqual(shelf().cache(me).read().get(JOB)?.approval, approval);
    }
  });
  const settle = () => new Promise((done) => setImmediate(done));

  it("are there after a restart, only for that server, person and site", () => {
    const { all, shelf } = files();
    shelf().cache(me).save(known());
    const again = shelf();
    assert.deepEqual(again.cache(me).read(), known());
    for (const other of [
      { ...me, siteId: "site-2" },
      { ...me, personId: "p-2" },
      { ...me, server: "https://other.example.test" },
    ])
      assert.equal(again.cache(other).read().size, 0);
    const [[name, file] = []] = all;
    assert.match(name ?? "", /^hum-approvals-/);
    assert.doesNotMatch([...(file?.values() ?? [])].join(), /token|Bearer/);
  });

  it("go on sign-out, and a late answer doesn't bring them back", () => {
    const { shelf } = files();
    const phones = shelf();
    const before = phones.cache(me);
    before.save(known());
    phones.clear(SERVER, DANA);
    before.save(known());
    assert.equal(phones.cache(me).read().size, 0);
    phones.cache(me).save(known());
    assert.equal(phones.cache(me).read().size, 1);
  });

  it("read as nothing from a damaged file", () => {
    for (const text of ["{", "[]", '{"approvals":7}'])
      assert.equal(
        approvalsShelf(() => ({ get: () => text, set() {}, clear() {} }))
          .cache(me)
          .read().size,
        0,
      );
  });

  const saved = (row: object) =>
    approvalsShelf(() => ({
      get: () => JSON.stringify({ ...me, approvals: [{ id: JOB, ...row }] }),
      set() {},
      clear() {},
    }))
      .cache(me)
      .read();

  for (const [name, part] of malformed)
    it(`don't come back from the file with ${name}`, () => {
      const approval = { ...waiting({ emergency: true }), ...part };
      assert.equal(saved({ approval, read_at: READ_AT }).size, 0);
    });

  it("keep the hold when only its saved time is damaged, and say no time", () => {
    for (const read_at of [
      undefined,
      null,
      7,
      "",
      "soon",
      "2026-99-99T00:00:00Z",
    ]) {
      const approvals = saved({ approval: waiting(), read_at });
      assert.deepEqual(approvals.get(JOB), {
        approval: waiting(),
        read_at: null,
      });
      const store = phone(jobRow(JOB));
      const order = shown(store, approvals);
      assert.equal(approvalNote(order, offline), undefined);
      assert.equal(
        approvalStopOf(order, offline),
        "Can’t start yet. This is waiting for approval from Grace Mensah.",
      );
      assert.ok(approvalCheckOf(order, offline));
      assert.equal(startFromToday(store, today(approvals), JOB).ok, false);
    }
  });

  function reading() {
    const { shelf } = files();
    const answers: ((read: ApprovalRead | null) => void)[] = [];
    let changes = 0;
    const open = (scope = me): ApprovalsReader =>
      approvalsReader({
        read: () =>
          new Promise((done) =>
            answers.push((value) =>
              done(value ? { kind: "ok", value } : { kind: "unreachable" }),
            ),
          ),
        cache: phones.cache(scope),
        now: () => NOW,
        onChange: () => {
          changes += 1;
        },
      });
    const phones = shelf();
    return { answers, open, changes: () => changes, phones };
  }

  it("a failed read keeps the hold, and the next one can end it", async () => {
    const { answers, open, phones } = reading();
    phones.cache(me).save(known());
    const reader = open();
    reader.load();
    answers.shift()?.(null);
    await settle();
    assert.deepEqual(reader.known(), known());
    reader.load();
    answers.shift()?.(new Map([[JOB, null]]));
    await settle();
    assert.equal(reader.known().size, 0);
    assert.equal(phones.cache(me).read().size, 0);
  });

  it("asks once more when a sync ends during a read, never side by side", async () => {
    const { answers, open } = reading();
    const reader = open();
    reader.load();
    reader.load();
    reader.load();
    assert.equal(answers.length, 1);
    answers.shift()?.(new Map([[JOB, waiting()]]));
    await settle();
    assert.equal(answers.length, 1);
    answers.shift()?.(new Map([[JOB, null]]));
    await settle();
    assert.equal(answers.length, 0);
    assert.equal(reader.known().size, 0);
  });

  it("an answer for the site just left changes nothing", async () => {
    const { answers, open, changes, phones } = reading();
    const left = open();
    left.load();
    left.close();
    const here = open({ ...me, siteId: "site-2" });
    answers.shift()?.(new Map([[JOB, waiting()]]));
    await settle();
    assert.equal(changes(), 0);
    assert.equal(here.known().size, 0);
    assert.equal(phones.cache(me).read().size, 0);
  });
});

describe("a start the approval holds (#1521)", () => {
  it("isn't queued from today's list, with or without signal", () => {
    const store = phone(jobRow(JOB));
    assert.deepEqual(startFromToday(store, today(known()), JOB), {
      ok: false,
      problem: "approval",
    });
    assert.deepEqual(queued(store), []);
    assert.equal(shown(store, known()).status, "scheduled");
  });

  it("isn't queued from the work order, whoever asks", () => {
    const store = phone(jobRow(JOB));
    const { approval } = shown(store, known());
    assert.deepEqual(
      moveWorkOrder(store, JOB, moveFrom("scheduled", "start"), approval),
      { ok: false, approval: "waiting" },
    );
    assert.deepEqual(queued(store), []);
    // The other moves still go.
    assert.equal(
      moveWorkOrder(
        store,
        JOB,
        { kind: "back", from: "scheduled", reason: "Waiting on a crane" },
        approval,
      ).ok,
      true,
    );
  });

  it("offers no timer before the start either", () => {
    const store = phone(jobRow(JOB));
    const strip = (approvals?: KnownApprovals) => {
      const order = shown(store, approvals);
      const viewer = { id: DANA, name: "Dana Reyes", roles: ["Technician"] };
      return phoneTimeStripOf(
        order,
        [],
        timeSheetOf(store, JOB, [], NOW.toISOString()),
        viewer as Parameters<typeof phoneTimeStripOf>[3],
        [],
        [],
        TZ,
      ).myTimer;
    };
    assert.equal(strip(known()).canStart, false);
    assert.equal(strip(known()).canLog, true);
    for (const approval of states) {
      const mine = strip(new Map([[JOB, { approval, read_at: READ_AT }]]));
      assert.equal(mine.canLog, true);
      assert.equal(mine.canStart, !approvalStopsStart(approval));
    }
    assert.equal(strip(known({ emergency: true })).canStart, true);
    assert.equal(strip().canStart, true);
  });

  it("starts as before with no approval, as on an old server", () => {
    const store = phone(jobRow(JOB));
    assert.equal(startFromToday(store, today(), JOB).ok, true);
    assert.equal(approvalStateOf(shown(store)), null);
    assert.equal(shown(store).status, "in_progress");
  });

  it("holds only its own work order", () => {
    const store = phone(jobRow(JOB), jobRow(OTHER));
    assert.equal(startFromToday(store, today(known()), OTHER).ok, true);
    assert.equal(startFromToday(store, today(known()), JOB).ok, false);
  });

  it("keeps unsent work on the waiting work order when it refuses the start", () => {
    const store = phone(jobRow(JOB, { status: "approved", readiness: {} }));
    changeReadiness(store, JOB, {
      kind: "readiness_applies",
      check: "parts_kitted",
      applies: true,
    });
    const before = queued(store);
    assert.equal(before.length, 1);
    assert.equal(startFromToday(store, today(known()), JOB).ok, false);
    assert.deepEqual(queued(store), before);
  });
});

describe("a tap on a screen drawn before the hold (#1521)", () => {
  const at = NOW.toISOString();
  const start = moveFrom("scheduled", "start");

  /** The commands a drawn screen keeps, over a reader that hears more later. */
  async function drawn(store: DeviceStore) {
    const answers: ((read: ApprovalRead) => void)[] = [];
    const reader = approvalsReader({
      read: () =>
        new Promise((done) =>
          answers.push((value) => done({ kind: "ok", value })),
        ),
      cache: { read: () => new Map(), save() {} },
      now: () => NOW,
      onChange() {},
    });
    const commands = startCommands(store, {
      siteId: SITE,
      actor,
      assets: [],
      approvals: reader.known,
    });
    const order = shown(store, reader.known());
    assert.equal(approvalStateOf(order), null);
    const hear = async (approval: WorkOrderApproval | null) => {
      reader.load();
      answers.shift()?.(new Map([[JOB, approval]]));
      await new Promise((done) => setImmediate(done));
    };
    return { commands, order, hear };
  }

  for (const approval of states) {
    it(
      "checks " +
        approval.state +
        " at each start, including stale taps " +
        ("started_before" in approval && approval.started_before),
      async () => {
        const stops =
          approval.state === "held" ||
          (approval.state !== "approved" && !approval.started_before);
        const store = phone(jobRow(JOB));
        const { commands, order, hear } = await drawn(store);
        await hear(approval);
        assert.equal(commands.logTime(order, { kind: "start", at }).ok, !stops);
        assert.equal(commands.move(JOB, start).ok, !stops);
        if (stops) assert.deepEqual(queued(store), []);
        const other = phone(jobRow(JOB));
        assert.equal(
          startFromToday(
            other,
            today(new Map([[JOB, { approval, read_at: READ_AT }]])),
            JOB,
          ).ok,
          !stops,
        );
      },
    );
  }
  for (const approval of states)
    it(`keeps manual time on ${approval.state} work, where a stopped start stays stopped ${"started_before" in approval && approval.started_before}`, async () => {
      const store = phone(jobRow(JOB));
      const { commands, order, hear } = await drawn(store);
      await hear(approval);
      if (approvalStopsStart(approval)) {
        assert.equal(commands.logTime(order, { kind: "start", at }).ok, false);
        assert.equal(commands.resume(JOB, "hold"), null);
      }
      assert.deepEqual(queued(store), []);
      assert.equal(
        commands.logTime(order, {
          kind: "manual",
          started_at: READ_AT,
          ended_at: at,
        }).ok,
        true,
      );
      assert.equal(queued(store).length, 1);
    });
  it("queues no start and no timer", async () => {
    const store = phone(jobRow(JOB));
    const { commands, order, hear } = await drawn(store);
    await hear(waiting());
    assert.deepEqual(commands.move(JOB, start), {
      ok: false,
      approval: "waiting",
    });
    assert.deepEqual(commands.logTime(order, { kind: "start", at }), {
      ok: false,
      problem: "approval",
    });
    assert.deepEqual(queued(store), []);
  });

  it("starts once Hum says none waits, and for an emergency", async () => {
    for (const next of [null, waiting({ emergency: true })]) {
      const store = phone(jobRow(JOB));
      const { commands, order, hear } = await drawn(store);
      await hear(waiting());
      await hear(next);
      assert.equal(commands.move(JOB, start).ok, true);
      assert.equal(commands.logTime(order, { kind: "start", at }).ok, true);
    }
  });

  it("carries on work this phone started before the hold came", async () => {
    const store = phone(jobRow(JOB));
    const { commands, order, hear } = await drawn(store);
    assert.equal(commands.move(JOB, start).ok, true);
    await hear(waiting());
    assert.equal(commands.logTime(order, { kind: "start", at }).ok, true);
    assert.equal(queued(store).length, 2);
  });

  it("still stops a timer and adds time by hand", async () => {
    const store = phone(jobRow(JOB));
    const { commands, order, hear } = await drawn(store);
    assert.equal(commands.logTime(order, { kind: "start", at }).ok, true);
    await hear(waiting());
    assert.equal(
      commands.logTime(order, { kind: "stop", at, reason: "stopped_by_me" }).ok,
      true,
    );
    assert.equal(
      commands.logTime(order, {
        kind: "manual",
        started_at: READ_AT,
        ended_at: at,
      }).ok,
      true,
    );
  });
});

describe("a hold when the site is downloaded again (#1521)", () => {
  const pull = (
    store: DeviceStore,
    rows: SyncedRow[],
    { more = false, access }: { more?: boolean; access?: number } = {},
  ) =>
    store.applyPull({
      sites: [SITE],
      access,
      pages: [{ site_id: SITE, cursor: more ? "n1" : "n2", more, rows }],
    });

  it("stands before, during and after, until a read clears it", () => {
    const store = phone(jobRow(JOB));
    const holds = () => startFromToday(store, today(known()), JOB);
    store.startRedownload(SITE);
    assert.equal(holds().ok, false);
    pull(store, [jobRow(OTHER)], { more: true });
    assert.equal(holds().ok, false);
    pull(store, [jobRow(JOB)]);
    assert.equal(holds().ok, false);
    const cleared = withRead(known(), new Map([[JOB, null]]), READ_AT);
    assert.equal(startFromToday(store, today(cleared), JOB).ok, true);
  });

  it("comes back when the restored copy is from before the start", () => {
    const store = phone(jobRow(JOB, { status: "in_progress" }));
    assert.equal(startedBefore(shown(store, known())), true);
    store.startRedownload(SITE);
    pull(store, [jobRow(JOB)]);
    assert.equal(startedBefore(shown(store, known())), false);
    assert.equal(startFromToday(store, today(known()), JOB).ok, false);
  });

  it("keeps a start this phone hasn't sent", () => {
    const store = phone(jobRow(JOB));
    assert.equal(startFromToday(store, today(), JOB).ok, true);
    store.startRedownload(SITE);
    pull(store, [jobRow(JOB)]);
    assert.equal(shown(store, known()).status, "in_progress");
    assert.equal(startedBefore(shown(store, known())), true);
    assert.equal(queued(store).length, 2);
  });

  it("isn't changed by a new access generation alone", () => {
    const store = phone(jobRow(JOB));
    pull(store, [], { access: 4 });
    assert.deepEqual(store.access(), { access: 4 });
    assert.equal(startFromToday(store, today(known()), JOB).ok, false);
  });
});

describe("work an approval doesn't stop (#1521)", () => {
  it("emergency work starts, and reads Started before approval at once", () => {
    const store = phone(jobRow(JOB));
    const approvals = known({ emergency: true });
    assert.deepEqual(approvalStateOf(shown(store, approvals)), {
      icon: "approval",
      label: "Waiting for approval",
      tone: "quiet",
    });
    const input = today(approvals);
    assert.equal(startFromToday(store, input, JOB).ok, true);
    const order = shown(store, approvals);
    assert.equal(order.status, "in_progress");
    assert.equal(approvalStateOf(order)?.label, "Started before approval");
    assert.equal(approvalStateOf(order)?.tone, "quiet");
    assert.equal(todayOf(store, input).sections.active[0]?.order.id, JOB);
  });

  it("an on-the-spot job starts while another waits", () => {
    const store = phone(jobRow(JOB));
    const made = createAndStartFromToday(store, today(known()), {
      asset_id: PRESS,
      location_id: LINE,
      title: "Belt jammed",
      work_type: "breakdown",
      urgency: "emergency",
      machine_stopped: true,
    } as Parameters<typeof createAndStartFromToday>[2]);
    assert.ok(made.ok);
    assert.equal(shown(store, known(), made.id).status, "in_progress");
  });

  it("an offline start made before the phone knew stands", () => {
    const store = phone(jobRow(JOB));
    assert.equal(startFromToday(store, today(), JOB).ok, true);
    const order = shown(store, known());
    assert.equal(order.status, "in_progress");
    assert.equal(approvalStateOf(order)?.label, "Started before approval");
    assert.equal(approvalStopOf(order, offline), null);
    assert.equal(queued(store).length, 2);
  });

  it("started work is held, resumed and moved back from Complete", () => {
    const store = phone(jobRow(JOB, { status: "in_progress" }));
    const held = putOnHold(store, shown(store, known()), "parts", null);
    assert.ok(held.ok);
    const onHold = shown(store, known());
    assert.equal(onHold.status, "on_hold");
    assert.equal(approvalStopOf(onHold, online), null);
    resumeWork(store, JOB, held.hold_id);
    assert.equal(shown(store, known()).status, "in_progress");

    for (const [status, kind] of [
      ["complete", "back"],
      ["closed", "reopen"],
    ] as const) {
      const done = phone(jobRow(JOB, { status }));
      const move = { kind, from: status, reason: "The leak came back" };
      const result = moveWorkOrder(
        done,
        JOB,
        move as Parameters<typeof moveWorkOrder>[2],
        shown(done, known()).approval,
      );
      assert.equal(result.ok, true, status);
    }
  });

  it("work held before it ever started still waits", () => {
    const store = phone(jobRow(JOB));
    assert.ok(putOnHold(store, shown(store, known()), "parts", null).ok);
    const order = shown(store, known());
    assert.equal(order.status, "on_hold");
    assert.ok(approvalStopOf(order, online));
    const bar = (approvalStops: boolean) =>
      recordBarOf(
        { kind: "onHold" },
        {
          myTimer: { canStart: false, running: false },
          hasStatusMoves: true,
          reopenable: false,
          mayResume: true,
          approvalStops,
          showActivity: true,
        },
      ).primary;
    assert.equal(bar(true), "resumeBlocked");
    assert.equal(bar(false), "resume");
  });

  it("a cancelled work order shows none", () => {
    const store = phone(jobRow(JOB, { status: "cancelled" }));
    assert.equal(shown(store, known()).approval, undefined);
  });
});

describe("the approval in words (#1521)", () => {
  const order = (
    over: Partial<WaitingApproval> = {},
    more: Partial<WorkOrderNode> = {},
  ) =>
    ({
      status: "scheduled",
      readiness: [],
      approval: waiting(over),
      approval_read_at: READ_AT,
      sync: "synced",
      media: null,
      unplanned: false,
      ...more,
    }) as unknown as WorkOrderNode;
  const role = { waits_for: { kind: "role", role: "Supervisor" } } as const;
  const permit = {
    check: "permit_or_lockout",
    met: false,
  } as WorkOrderNode["readiness"][number];

  it("shows the right stop and row for a decision, a hidden hold or nobody", () => {
    const rejected = order({}, { approval: decision("rejected") });
    assert.equal(rowStateOf(rejected).label, "Rejected");
    assert.equal(approvalStateOf(rejected)?.tone, "amber");
    assert.equal(
      approvalCheckOf(rejected, online)?.reason,
      "Rejected. A planner has to submit it again.",
    );
    assert.equal(
      approvalStopOf(rejected, online),
      "Can’t start. Sky Reed rejected this.",
    );
    for (const approval of [decision("rejected", true), decision("approved")]) {
      const quiet = order({}, { approval });
      assert.equal(approvalStateOf(quiet)?.tone, "quiet");
      assert.equal(approvalCheckOf(quiet, online), null);
    }
    assert.match(
      approvalStopOf(order({}, { approval: { state: "held" } }), online) ?? "",
      /Can’t start/,
    );
    assert.match(
      approvalCheckOf(
        order({ waits_for: { kind: "nobody" }, backup: null }),
        online,
      )?.reason ?? "",
      /Admin has to reassign/,
    );
  });
  it("says who a stopped start waits for", () => {
    assert.equal(
      approvalStopOf(order(), online),
      "Can’t start yet. This is waiting for approval from Grace Mensah.",
    );
    assert.equal(
      approvalStopOf(order(role, { readiness: [permit] }), online),
      "Can’t start yet. This is waiting for approval from any Supervisor. 1 more check stops it too.",
    );
    assert.equal(
      approvalStopOf(order(), offline),
      "Can’t start yet. Waiting for approval from Grace Mensah, as of 07:50.",
    );
    assert.equal(
      approvalNote(order(), {
        ...offline,
        now: new Date("2026-12-24T18:00:00.000Z"),
      }),
      "as of Wed 23 Dec, 07:50",
    );
    assert.equal(approvalNote(order(), online), undefined);
    assert.equal(
      approvalSpoken(order()),
      "Waiting for approval from Grace Mensah",
    );
  });

  it("says under the check why an edit asked again, and keeps it with no signal", () => {
    const checkOf = (work: WorkOrderNode, moment: ApprovalMoment) =>
      recordApprovalCheckOf(work, moment, "USD");
    const asked_again = {
      estimated_cost: { from: 2400, to: 4850 },
      work_type: { from: "corrective", to: "safety" },
    } as const;
    const why =
      "Asked again because the estimated cost went from $2,400 to $4,850 and the work type changed from Corrective to Safety.";
    const check = checkOf(order({ asked_again }), online);
    assert.equal(check?.note, why);
    assert.equal(
      check?.spoken,
      `Approval. Waiting for Grace Mensah since Tue 22 Dec. Sam Kim is the backup. ${why}`,
    );
    const read = approvalsRead({
      work_orders: [{ id: JOB, approval: waiting({ asked_again }) }],
    });
    const kept = withRead(new Map(), read, READ_AT).get(JOB)?.approval;
    assert.ok(kept);
    assert.equal(checkOf(order({}, { approval: kept }), offline)?.note, why);
    assert.equal(checkOf(order(), online)?.note, null, "a first ask");
    assert.equal(
      checkOf(order({}, { approval: decision("rejected") }), online)?.note,
      null,
    );
    // Started work isn't stopped, so it has no check to say why under.
    assert.equal(
      checkOf(order({ asked_again, started_before: true }), online),
      null,
    );
  });

  it("leads the checks while it stops the start, and counts with them", () => {
    assert.equal(
      approvalCheckOf(order(), online)?.reason,
      "Waiting for Grace Mensah since Tue 22 Dec. Sam Kim is the backup.",
    );
    assert.equal(
      approvalCheckOf(order({ ...role, backup: null }), offline)?.reason,
      "Waiting for any Supervisor since Tue 22 Dec, as of 07:50.",
    );
    assert.equal(approvalCheckOf(order({ emergency: true }), online), null);
    assert.equal(
      readinessHeading([permit], false, true),
      "2 checks before this can start",
    );
    assert.equal(
      readinessHeading([], false, true),
      "1 check before this can start",
    );
    const parts = pageOrder({ status: "scheduled", unmet: 1 });
    assert.ok(parts.indexOf("readiness") < parts.indexOf("facts"));
    assert.equal(parts.includes("nextStep"), false);
  });

  it("locks Start work with the approval's reason before a permit's", () => {
    const lead = leadStateOf({
      status: "scheduled",
      readiness: [permit],
      approval: "Can’t start yet.",
      moveKinds: ["start"],
      mayClose: false,
      myTimer: { canStart: false, running: false },
      hasStatusMoves: true,
      checklist: null,
    });
    assert.equal(nextStepSentence(lead), "Can’t start yet.");
  });

  it("puts one state on a list row, in the design's order", () => {
    const flags = { stopped: false, needsDayAndShift: false, breakIn: false };
    const rowOf = (o: WorkOrderNode) => [
      rowStateOf(o).label,
      ...thirdLineOf(o, flags).map(({ label, tone }) => `${label}/${tone}`),
    ];
    assert.deepEqual(rowOf(order({}, { readiness: [permit] })), [
      "Waiting for approval",
    ]);
    assert.equal(rowStateOf(order()).tone, "amber");
    assert.deepEqual(rowOf(order({}, { status: "on_hold" })), ["On hold"]);
    assert.deepEqual(rowOf(order({ emergency: true })), [
      "Scheduled",
      "Waiting for approval/quiet",
    ]);
    const started = { started_before: true };
    assert.deepEqual(rowOf(order(started, { status: "in_progress" })), [
      "In progress",
      "Started before approval/quiet",
    ]);
    for (const status of ["on_hold", "complete"] as const)
      assert.equal(rowOf(order(started, { status })).length, 1);
  });

  it("tells what goes on after the lead", () => {
    assert.equal(
      approvalLeadNoteOf(order(), true),
      "You can still read this, comment and add photos. They go when you’re back.",
    );
    assert.equal(approvalLeadNoteOf(order(), false), null);
    assert.match(
      approvalLeadNoteOf(order({ emergency: true }), false) ?? "",
      /Grace Mensah is asked/,
    );
    assert.match(
      approvalLeadNoteOf(
        order({ emergency: true, started_before: true }),
        false,
      ) ?? "",
      /Work carries on\.$/,
    );
  });

  it("explains a start Hum refused, for a guest too", () => {
    assert.equal(
      refusalWhy(
        { reason: "invalid", detail: "work_order_waiting_approval" },
        [],
      ),
      "approval",
    );
  });
});
