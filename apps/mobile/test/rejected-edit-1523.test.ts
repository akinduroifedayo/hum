import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { t as panelText } from "@hum/i18n/session";
import type { WorkOrderApproval } from "@hum/session";
import * as panel from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import { reservationFixture } from "../../../packages/session/test/reservation-fixture.ts";
import { correctsWork } from "../src/work-orders/approval.ts";
import {
  changeReadiness,
  createWorkOrder,
  type KnownApprovals,
  overridePriority,
  planWorkOrder,
  startCommands,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { workForms } from "./form-cases-1363-work.ts";
import { openForm } from "./form-exits-1363.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import { change, proposalPage, withLost } from "./proposals-1352.ts";
import { h, mount } from "./render-bar.ts";

// Rejected work that never started is changed on the web, not on a phone
// (#1523; DESIGN.md, *Work order approvals (#1460)*, Rejected). A real device
// store with no transport, and the page drawn from its source. Sample: Priya
// Nair plans WO-1067, Grace Mensah rejected it.

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const LINE = "5a1e0000-0000-4000-8000-000000000002";
const PRIYA = "da0a0000-0000-4000-8000-000000000001";
const JOB = "0d000000-0000-4000-8000-000000001067";
const AT = "2026-12-23T13:50:00.000Z";
const ON_WEB = t("mobile.approvals.planner");

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function decision(
  state: "approved" | "rejected",
  started_before = false,
): WorkOrderApproval {
  const id = "ab000000-0000-4000-8000-000000000001";
  const rule = { id: "r1", name: "Big jobs" };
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
      estimated_cost: 4850,
      own_request: false,
      by: { id: "p-grace", name: "Grace Mensah" },
      at: AT,
      decided_as: "approver",
      started_before,
      reason: state === "rejected" ? "Get a second quote" : null,
    },
  };
}
const waiting: WorkOrderApproval = {
  id: "ab000000-0000-4000-8000-000000000001",
  version: 1,
  state: "waiting",
  started_before: false,
  emergency: false,
  rule: { id: "r1", name: "Big jobs" },
  asked_at: AT,
  waits_for: { kind: "person", id: "p-grace", name: "Grace Mensah" },
  backup: null,
};

const row = (status: string): SyncedRow => ({
  table: "work_order",
  row: {
    version: 1,
    field_versions: {},
    deleted_at: null,
    id: JOB,
    site_id: SITE,
    code: "WO-1067",
    asset_id: null,
    location_id: LINE,
    title: "Replace the infeed gearbox",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 1,
    estimated_cost: 4850,
    status,
    status_since: AT,
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: AT,
    finish_by: "2027-01-08T14:00:00.000Z",
    created_by: PRIYA,
    created_at: AT,
    lead_id: PRIYA,
    assignee_ids: [],
    crew_id: null,
    scheduled_day: "2026-12-24",
    scheduled_shift_id: "5f000000-0000-4000-8000-000000000001",
    scheduled_start_time: null,
    readiness: {},
  },
});

/** A planner's phone, whose approvals arrive while a screen is open. */
function phone(status = "scheduled") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-rejected-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [{ site_id: SITE, cursor: "c1", more: false, rows: [row(status)] }],
  });
  let known: KnownApprovals = new Map();
  const actor = { id: PRIYA, name: "Priya Nair", role: "Planner" } as const;
  const commands = startCommands(store, {
    siteId: SITE,
    actor,
    assets: [],
    approvals: () => known,
  });
  return {
    store,
    commands,
    hear: (approval: WorkOrderApproval | null) => {
      known = new Map(approval && [[JOB, { approval, read_at: AT }]]);
    },
    order() {
      const [order] = workOrdersOf(store, SITE, actor, [], known).orders;
      assert.ok(order);
      return order;
    },
    queued: () =>
      store.outbox().map(({ change }) => [change.op, change.fields] as const),
  };
}

describe("the phone's queue for rejected work", () => {
  it("takes no title, details or estimated cost, and keeps what was queued before", () => {
    const { commands, hear, queued, order } = phone();
    assert.ok(commands.edit(JOB, { title: "Swap the gearbox" }).ok);
    const before = queued();
    assert.equal(before.length, 1);
    hear(decision("rejected"));
    for (const changes of [
      { title: "Repair the gearbox" },
      { description: "Second quote attached", work_type: "safety" as const },
      { estimated_cost: 900 },
      { estimated_cost: null },
    ])
      assert.deepEqual(commands.edit(JOB, changes), {
        ok: false,
        approval: "rejected",
      });
    assert.deepEqual(queued(), before);
    assert.equal(order().title, "Swap the gearbox");
    // Submitted again on the web, it is this phone's to change once more.
    hear(waiting);
    assert.ok(commands.edit(JOB, { estimated_cost: 900 }).ok);
  });

  for (const [name, approval] of [
    ["no approval", null],
    ["waiting work", waiting],
    ["approved work", decision("approved")],
    ["work rejected after it started", decision("rejected", true)],
    ["a guest's hidden hold", { state: "held" }],
  ] as const)
    it(`still takes an edit of ${name}`, () => {
      const { commands, hear, queued } = phone();
      hear(approval);
      assert.equal(commands.correctedOnWeb(JOB), false);
      assert.ok(commands.edit(JOB, { title: "Repair the gearbox" }).ok);
      assert.equal(queued().length, 1);
    });

  it("still takes an edit of work this phone started before it heard", () => {
    const { commands, hear } = phone();
    const start = { kind: "start", from: "scheduled" } as const;
    assert.ok(commands.move(JOB, start).ok);
    hear(decision("rejected"));
    assert.ok(commands.edit(JOB, { title: "Repair the gearbox" }).ok);
  });

  it("takes no edit and no resume of work held before it ever started", () => {
    const { commands, hear, queued } = phone("on_hold");
    hear(decision("rejected"));
    assert.equal(commands.edit(JOB, { title: "Repair it" }).ok, false);
    assert.equal(commands.resume(JOB, "h1"), null);
    assert.deepEqual(queued(), []);
  });

  it("still takes its plan, priority, checks, time by hand and a new work order", () => {
    const { store, commands, hear, queued, order } = phone();
    hear(decision("rejected"));
    assert.ok(
      planWorkOrder(store, JOB, {
        assignee_ids: ["da0a0000-0000-4000-8000-000000000002"],
      }).ok,
    );
    assert.ok(
      overridePriority(store, JOB, {
        kind: "priority",
        from: 3,
        to: 2,
        reason: "The line is short",
      }).ok,
    );
    assert.ok(
      changeReadiness(store, JOB, {
        kind: "readiness_applies",
        check: "machine_available",
        applies: true,
      } as unknown as Parameters<typeof changeReadiness>[2]).ok,
    );
    assert.ok(
      commands.logTime(order(), {
        kind: "manual",
        started_at: "2026-12-23T10:00:00.000Z",
        ended_at: "2026-12-23T11:00:00.000Z",
      }).ok,
    );
    assert.ok(
      createWorkOrder(store, SITE, {
        asset_id: null,
        location_id: LINE,
        title: "Clean the guard",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      }).ok,
    );
    assert.equal(queued().length, 5);
  });
});

it("tells a correction of the work from its plan and priority", () => {
  for (const field of ["title", "description", "work_type", "estimated_cost"])
    assert.ok(correctsWork(["scheduled_day", field]), field);
  assert.ok(!correctsWork(["scheduled_day", "lead_id", "crew_id", "priority"]));
});

/** WO-1067's page over that phone; `redraw` is what a sync does to it. */
async function page(platform: "ios" | "android", approval: WorkOrderApproval) {
  const form = workForms["Cancel a work order"];
  assert.ok(form);
  const held = phone();
  const base = form.props(() => {}).data as Record<string, unknown>;
  const source = { siteId: SITE, read: () => null, load: async () => null };
  const given = () => ({
    order: held.order(),
    data: {
      ...base,
      orders: [held.order()],
      estimate: { source, syncedAt: null },
      edit: held.commands.edit,
      correctedOnWeb: held.commands.correctedOnWeb,
    },
  });
  const { screen } = await openForm(
    {
      ...form,
      start: undefined,
      given: given(),
      names: {
        ...form.names,
        draftOf: panel.draftOf,
        formFields: ["title"],
        draftChanges: panel.draftChanges,
        showMenu: () => false,
      },
    },
    { platform },
  );
  const reject = async () => {
    held.hear(approval);
    await screen.with(given());
  };
  return { ...held, screen, reject, says: () => heard(screen.drawn()) };
}
const starting = (lines: string[], start: string) =>
  lines.filter((line) => line.startsWith(start));

for (const platform of ["ios", "android"] as const)
  describe(`the work order page, ${platform}`, () => {
    it("offers neither Edit nor the cost sheet once it is rejected", async () => {
      const { screen, reject, says, queued } = await page(
        platform,
        decision("rejected"),
      );
      await screen.tap("More");
      assert.ok(says().includes("[Edit]"));
      await screen.tap("Edit", platform === "ios" ? "Cancel" : "Close");
      assert.equal(starting(says(), "[Estimated cost").length, 1);
      await reject();
      assert.equal(starting(says(), "[Estimated cost").length, 0);
      assert.equal(starting(says(), "Estimated cost").length, 1);
      assert.ok(says().includes(ON_WEB));
      await screen.tap("More");
      assert.ok(!says().includes("[Edit]"));
      assert.ok(starting(says(), "[Change priority").length > 0);
      assert.deepEqual(queued(), []);
    });

    it("keeps both for work rejected after it started", async () => {
      const { screen, reject, says } = await page(
        platform,
        decision("rejected", true),
      );
      await reject();
      assert.equal(starting(says(), "[Estimated cost").length, 1);
      await screen.tap("More");
      assert.ok(says().includes("[Edit]"));
    });

    it("saves nothing from a form opened before, and keeps what was typed", async () => {
      const { screen, reject, says, queued } = await page(
        platform,
        decision("rejected"),
      );
      await screen.tap("More", "Edit");
      await screen.type("Title", "Repair the gearbox");
      const save = screen
        .drawn()
        .parts.find((p) => p.props.label === "Save" && p.props.onPress);
      assert.ok(save);
      await reject();
      assert.equal(starting(says(), ON_WEB).length, 1);
      const field = screen
        .drawn()
        .parts.find((p) => p.props.value === "Repair the gearbox");
      assert.ok(field, "the draft stays");
      assert.ok(says().includes("[Save] dimmed"));
      // The tap that was already on its way.
      (save.props.onPress as () => void)();
      assert.deepEqual(queued(), []);
    });

    it("saves no cost from a sheet opened before, and keeps what was typed", async () => {
      const { screen, reject, says, queued } = await page(
        platform,
        decision("rejected"),
      );
      const [row = ""] = starting(says(), "[Estimated cost");
      await screen.tap(row.slice(1, -1));
      await screen.type("Amount (USD)", "900");
      const save = screen
        .drawn()
        .parts.find((p) => p.props.label === "Save" && p.props.onPress);
      assert.ok(save);
      await reject();
      assert.equal(starting(says(), ON_WEB).length, 1);
      assert.ok(screen.drawn().parts.some((p) => p.props.value === "900"));
      (save.props.onPress as () => void)();
      assert.deepEqual(queued(), []);
    });
  });

it("a proposal that corrects rejected work isn't confirmed, and one that plans it is", async () => {
  const day = change().rows.slice(0, 1);
  for (const [rows, rejected, sent] of [
    [change().rows, true, 0],
    [change().rows, false, 1],
    [day, true, 1],
  ] as const) {
    let confirms = 0;
    const view = change({ rows: [...rows] });
    const shown = proposalPage(
      "agent-proposals/WorkOrderProposals.tsx",
      "RecordProposals",
      {
        confirm: async () => {
          confirms += 1;
          return { kind: "unreachable" };
        },
      },
      {
        state: withLost({
          views: [view],
          failed: false,
          reload() {},
          setViews() {},
        }),
        code: "WO-1042",
        correctedOnWeb: () => rejected,
      },
    );
    const label = String(
      shown
        .show()
        .parts.find((p) => /^(Confirm|Approve)/.test(String(p.props.label)))
        ?.props.label,
    );
    shown.press(label);
    await shown.settle();
    assert.equal(confirms, sent);
    assert.equal(heard(shown.show()).includes(ON_WEB), sent === 0);
    shown.leave();
  }
});

it("a correction turned away leaves nothing on its way, so the next one keeps its Undo", async () => {
  const view = change();
  type View = typeof view;
  const sent: unknown[] = [];
  const done = {
    ...view,
    state: "confirmed" as const,
    decided: { by_name: "Priya Nair", at: AT },
    undo_until: "2026-12-23T13:50:10.000Z",
    undo_remaining_ms: 60_000,
  };
  const api = {
    confirm: async (_: string, body: unknown) => {
      sent.push(body);
      return { kind: "ok", value: { proposal: done } };
    },
  };
  const record = `work_order:${view.record?.id}`;
  const state = withLost({
    record,
    views: [view],
    failed: false,
    reload() {},
    setViews(update: (views: View[]) => View[]) {
      state.views = update(state.views);
    },
  });
  // An earlier confirm got no answer: it isn't settled, or sent again, here.
  const lost = [{ view, stay: { api, record }, now: "waiting" }];
  state.lost = lost;
  let rejected = true;
  const shown = proposalPage(
    "agent-proposals/WorkOrderProposals.tsx",
    "RecordProposals",
    api,
    {
      state,
      code: "WO-1042",
      // The work order's page is a sheet over the toasts, so Undo is in it.
      toast: undefined,
      correctedOnWeb: () => rejected,
    },
  );
  for (const _ of [1, 2]) {
    shown.press("Confirm");
    await shown.settle();
  }
  const says = () => heard(shown.show());
  assert.deepEqual(sent, []);
  assert.equal(state.lost, lost);
  assert.ok(says().includes(ON_WEB));
  assert.ok(!says().includes("[Undo]"));

  rejected = false;
  shown.press("Confirm");
  await shown.settle();
  assert.equal(sent.length, 1);
  assert.deepEqual(state.lost, []);
  assert.ok(!says().includes(ON_WEB));
  assert.ok(says().includes("[Undo]"));
  shown.leave();
});

describe("a proposal that corrects rejected work and plans it too", () => {
  const TITLE = "Filler 2 seal leak";
  const NOTE = "Check the guard first";
  type Row = ReturnType<typeof change>["rows"][number];
  const [day] = change().rows;
  assert.ok(day);
  const text = (
    field: "title" | "description",
    now: string | null,
    proposed: string,
    over: Partial<Row> = {},
  ): Row => ({
    ...day,
    field,
    base: { value: now, names: [] },
    now: { value: now, names: [] },
    proposed: { value: proposed, names: [] },
    ...over,
  });
  const moved = {
    base: { value: "Seal leak", names: [] },
    changed_since: { by_name: "Lena Okafor", at: AT },
  };
  const title = text("title", TITLE, "Swap the seal");
  const details = text("description", NOTE, "Swap both seals");

  /** Presses the block's own buttons; `typed` and `keep` answer a field. */
  async function confirm(
    rows: Row[],
    {
      typed,
      keep,
      rejected = true,
    }: {
      typed?: Record<string, string>;
      keep?: "now" | "proposed";
      rejected?: boolean;
    } = {},
  ) {
    const sent: unknown[] = [];
    const view = change({ rows, seen: { scheduled_day: 3 } });
    const shown = proposalPage(
      "agent-proposals/WorkOrderProposals.tsx",
      "RecordProposals",
      {
        confirm: async (_: string, body: unknown) => {
          sent.push(body);
          return { kind: "unreachable" };
        },
      },
      {
        state: withLost({
          views: [view],
          failed: false,
          reload() {},
          setViews() {},
        }),
        code: "WO-1042",
        correctedOnWeb: () => rejected,
      },
    );
    if (typed) shown.press("Edit");
    for (const [was, now] of Object.entries(typed ?? {})) {
      const field = shown
        .show()
        .parts.find((p) => p.props.value === was && p.props.onChangeText);
      assert.ok(field, was);
      (field.props.onChangeText as (v: string) => void)(now);
    }
    if (keep) {
      const choice = shown
        .show()
        .parts.find((p) => Array.isArray(p.props.choices) && p.props.onChange);
      assert.ok(choice);
      (choice.props.onChange as (v: string) => void)(keep);
    }
    const act = shown
      .show()
      .parts.find((p) =>
        /^(Confirm|Save and confirm)/.test(String(p.props.label)),
      );
    assert.ok(act?.props.onPress);
    (act.props.onPress as () => void)();
    await shown.settle();
    const told = heard(shown.show()).includes(ON_WEB);
    shown.leave();
    return { sent, told };
  }

  it("sends the plan once the title and details are kept as they are now", async () => {
    assert.deepEqual(
      await confirm([day, title], { typed: { "Swap the seal": TITLE } }),
      {
        sent: [{ seen: { scheduled_day: 3 }, edits: { title: TITLE } }],
        told: false,
      },
    );
    assert.deepEqual(
      await confirm([day, title, details], {
        typed: { "Swap the seal": TITLE, "Swap both seals": NOTE },
      }),
      {
        sent: [
          {
            seen: { scheduled_day: 3 },
            edits: { title: TITLE, description: NOTE },
          },
        ],
        told: false,
      },
    );
    // No details now, and none kept.
    const first = text("description", null, "Swap both seals");
    const none = await confirm([day, first], {
      typed: { "Swap both seals": "" },
    });
    assert.equal(none.sent.length, 1);
  });

  it("sends the plan when the title someone changed since is kept", async () => {
    const rows = [day, { ...title, ...moved }];
    assert.deepEqual(await confirm(rows, { keep: "now" }), {
      sent: [{ seen: { scheduled_day: 3 }, choices: { title: "now" } }],
      told: false,
    });
    assert.deepEqual(await confirm(rows, { keep: "proposed" }), {
      sent: [],
      told: true,
    });
  });

  it("sends the plan when the title already matches", async () => {
    const same = text("title", TITLE, TITLE);
    assert.equal((await confirm([day, same])).sent.length, 1);
  });

  it("sends nothing, and says why, while either is still changed", async () => {
    const stopped = { sent: [], told: true };
    assert.deepEqual(await confirm([day, title]), stopped);
    assert.deepEqual(await confirm([day, details]), stopped);
    for (const typed of [
      { "Swap the seal": TITLE },
      { "Swap both seals": NOTE },
      { "Swap the seal": "My own title", "Swap both seals": NOTE },
      // What the agent's proposal was based on isn't what it says now.
      { "Swap the seal": "Seal leak", "Swap both seals": NOTE },
    ] as Record<string, string>[])
      assert.deepEqual(
        await confirm([day, title, details], { typed }),
        stopped,
      );
    // An unchanged title someone then types over is a correction too.
    assert.deepEqual(
      await confirm([day, text("title", TITLE, TITLE)], {
        typed: { [TITLE]: "My own title" },
      }),
      stopped,
    );
  });

  it("still sends the lot for work that isn't rejected", async () => {
    const { sent } = await confirm([day, title], { rejected: false });
    assert.deepEqual(sent, [{ seen: { scheduled_day: 3 } }]);
  });
});

type Move = Extract<
  panel.PartReservationCommand,
  { kind: "move_part_reservation" }
>;

describe("the parts of rejected work", () => {
  let clock: ReturnType<typeof heldClock>;
  before(() => {
    clock = heldClock();
  });
  after(() => clock.restore());
  function parts() {
    const host = reservationFixture();
    const rejected = new Set<string>();
    let commits = 0;
    const sent: string[] = [];
    host.source.commit = async (command) => {
      commits += 1;
      if (command.kind === "move_part_reservation")
        sent.push(command.destination_work_order_id);
      return "unknown";
    };
    host.source.outcome = async () => "saved";
    const tree = mount(
      {
        platform: "android",
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "work-orders/PartsRequired.tsx",
      "PartsRequired",
      {
        ...panel,
        t: panelText,
        mobileText: t,
        TextButton: "Press",
        PrimaryButton: "Press",
        Choice: "Press",
        StepInput: "Press",
        Modal: "View",
        KeyboardRoom: "View",
        SheetHeader: "View",
        ScrollView: "View",
        PinnedActionBar: "View",
        PinnedBarScope: (p: { bar: unknown; children: () => unknown }) =>
          h("View", { children: [p.bar, p.children()] }),
      },
    );
    const draw = () =>
      tree
        .show(() => ({
          ...host,
          // A sync hands the page new orders; what a sheet opened with stays.
          source: {
            ...host.source,
            preview: (command: Move) => host.source.preview(command),
            outcome: (command: panel.PartReservationCommand) =>
              host.source.outcome(command),
          },
          webOnly: new Set(rejected),
          correctedOnWeb: (id: string) => rejected.has(id),
        }))
        .at(-1)
        ?.parts.map((p) => p.props) ?? [];
    const find = (label: string) => {
      // A review can't be confirmed until it has been up for 600 ms.
      draw();
      clock.pass(panel.REVIEW_HOLD_MS);
      return draw().find((p) => p.label === label && p.onPress);
    };
    const note = () => draw().some((p) => p.children === ON_WEB);
    return {
      host,
      rejected,
      draw,
      find,
      note,
      commits: () => commits,
      sent,
      tree,
    };
  }
  const reserve = panelText("session.reservations.reserve");
  const save = panelText("session.reservations.save");
  const run = async (prop: unknown) => {
    (prop as () => void)();
    await new Promise((done) => setImmediate(done));
  };
  const choose = async (at: ReturnType<typeof parts>) => {
    await run(at.find(reserve)?.onPress);
    const set = (name: string, value: string) => {
      const part = at.draw().find((p) => p.onChange && p[name]);
      assert.ok(part);
      (part.onChange as (v: string) => void)(value);
    };
    set("options", at.host.source.catalog[0]?.storerooms[0]?.bins[0]?.id ?? "");
    set("keyboard", "1");
  };

  it("offers no Reserve and no Move", () => {
    const at = parts();
    assert.ok(at.find(reserve));
    at.rejected.add(at.host.order.id);
    assert.equal(at.find(reserve), undefined);
    assert.ok(
      !at.draw().some((p) => String(p.label).startsWith("Actions for")),
    );
    at.tree.unmount();
  });

  it("sends nothing from a sheet opened before, and keeps what was typed", async () => {
    const at = parts();
    await choose(at);
    const pressed = at.find(save)?.onPress;
    assert.ok(pressed && !at.find(save)?.disabled);
    at.rejected.add(at.host.order.id);
    await run(pressed);
    assert.equal(at.commits(), 0);
    assert.ok(at.find(save)?.disabled);
    assert.ok(at.note());
    assert.ok(at.draw().some((p) => p.value === "1"));
    at.tree.unmount();
  });

  it("still checks a reservation whose answer was lost", async () => {
    const at = parts();
    await choose(at);
    await run(at.find(save)?.onPress);
    assert.equal(at.commits(), 1);
    at.rejected.add(at.host.order.id);
    const check = at.find(panelText("session.reservations.check"));
    assert.ok(check && !check.disabled);
    await run(check.onPress);
    assert.equal(at.commits(), 1);
    assert.equal(at.find(save), undefined);
    at.tree.unmount();
  });

  const move = panelText("session.reservations.move");
  const review = panelText("session.reservations.review");
  const none = panelText("session.reservations.none");
  const cancel = panelText("session.reservations.cancel");
  const FIRST = "00000000-0000-4000-8000-000000000003";
  const OTHER = "00000000-0000-4000-8000-000000000013";

  /** Move, open over two jobs it could go to. */
  async function moving() {
    const at = parts();
    const { source } = at.host;
    const first = source.accessibleOrders.find(({ id }) => id === FIRST);
    assert.ok(first);
    source.accessibleOrders = [
      ...source.accessibleOrders,
      { ...first, id: OTHER, code: "WO-3", title: "Grease the chain" },
    ];
    const previews: string[] = [];
    const answer = source.preview;
    source.preview = async (command) => {
      const to = command.destination_work_order_id;
      previews.push(to);
      const seen = await answer(command);
      // The fixture answers for its first job; the same figures, for this one.
      return JSON.parse(JSON.stringify(seen).replaceAll(FIRST, to));
    };
    const menu = at
      .draw()
      .find((p) => String(p.label).startsWith("Actions for"));
    await run(menu?.onPress);
    const row = at
      .draw()
      .find((p) => String(p.label).startsWith(move) && p.onPress);
    await run(row?.onPress);
    const picker = () => at.draw().find((p) => p.options && p.onChange);
    return {
      ...at,
      previews,
      pick: (id: string) => {
        const part = picker();
        assert.ok(part);
        (part.onChange as (v: string) => void)(id);
      },
      offered: () =>
        ((picker()?.options ?? []) as { value: string }[]).map((o) => o.value),
      said: () => JSON.stringify(at.draw().map((p) => [p.children, p.lines])),
      change: (id: string, over: object | null) => {
        source.accessibleOrders = source.accessibleOrders.flatMap((job) =>
          job.id !== id ? [job] : over ? [{ ...job, ...over }] : [],
        );
      },
    };
  }

  it("moves nothing to a job picked after the button was drawn, once that job is rejected", async () => {
    const at = await moving();
    at.pick(FIRST);
    await run(at.find(review)?.onPress);
    const drawn = at.find(move)?.onPress;
    assert.ok(drawn);
    at.pick(OTHER);
    at.rejected.add(OTHER);
    // The tap on the button as it was drawn for the first job, twice.
    await run(drawn);
    await run(drawn);
    assert.deepEqual(at.previews, [FIRST]);
    assert.deepEqual(at.sent, []);
    // The first job can still take it.
    at.pick(FIRST);
    await run(at.find(review)?.onPress);
    await run(at.find(move)?.onPress);
    assert.deepEqual(at.sent, [FIRST]);
    at.tree.unmount();
  });

  it("moves nothing when the job is rejected while its review is on the way", async () => {
    for (const late of [FIRST, "source"]) {
      const at = await moving();
      at.pick(FIRST);
      const gate = Promise.withResolvers<void>();
      const answer = at.host.source.preview;
      at.host.source.preview = async (command) => {
        await gate.promise;
        return answer(command);
      };
      await run(at.find(review)?.onPress);
      at.rejected.add(late === "source" ? at.host.order.id : late);
      gate.resolve();
      await run(() => {});
      assert.ok(at.find(move)?.disabled);
      await run(at.find(move)?.onPress);
      assert.deepEqual(at.sent, [], late);
      assert.ok(at.note());
      at.tree.unmount();
    }
  });

  for (const [name, over] of [
    [
      "moved to another site",
      { site_id: "00000000-0000-4000-8000-00000000000b" },
    ],
    ["closed", { status: "closed" }],
    ["out of this person's reach", null],
  ] as const)
    it(`moves nothing to a job that is now ${name}`, async () => {
      const at = await moving();
      at.pick(FIRST);
      await run(at.find(review)?.onPress);
      const drawn = at.find(move)?.onPress;
      at.change(FIRST, over);
      assert.deepEqual(at.offered(), [OTHER]);
      assert.ok(at.find(move)?.disabled);
      await run(drawn);
      assert.deepEqual(at.sent, []);
      at.tree.unmount();
    });

  it("explains a Move with nowhere to go, and leaves Cancel", async () => {
    const at = await moving();
    assert.deepEqual(at.offered(), [FIRST, OTHER]);
    assert.ok(!at.said().includes(none));
    at.rejected.add(FIRST);
    assert.deepEqual(at.offered(), [OTHER]);
    at.rejected.add(OTHER);
    assert.deepEqual(at.offered(), []);
    assert.ok(at.said().includes(none));
    assert.ok(at.find(review)?.disabled);
    const head = at.draw().find((p) => p.cancel === cancel && p.onClose);
    assert.ok(head);
    await run(head.onClose);
    assert.ok(!at.said().includes(none));
    at.tree.unmount();
  });

  it("still checks a move whose answer was lost, after its job is rejected", async () => {
    const at = await moving();
    const asked: string[] = [];
    at.host.source.outcome = async (command) => {
      if (command.kind === "move_part_reservation")
        asked.push(command.destination_work_order_id);
      return "saved";
    };
    at.pick(FIRST);
    await run(at.find(review)?.onPress);
    await run(at.find(move)?.onPress);
    assert.deepEqual(at.sent, [FIRST]);
    at.rejected.add(FIRST);
    const check = at.find(panelText("session.reservations.check"));
    assert.ok(check && !check.disabled);
    await run(check.onPress);
    assert.deepEqual(asked, [FIRST]);
    assert.deepEqual(at.sent, [FIRST]);
    at.tree.unmount();
  });
});
