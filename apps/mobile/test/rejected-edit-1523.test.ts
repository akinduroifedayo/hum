import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { t as panelText } from "@hum/i18n/session";
import type { WorkOrderApproval } from "@hum/session";
import * as panel from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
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
import { change, proposalPage } from "./proposals-1352.ts";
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
        state: { views: [view], failed: false, reload() {}, setViews() {} },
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

describe("the parts of rejected work", () => {
  function parts() {
    const host = reservationFixture();
    const rejected = new Set<string>();
    let commits = 0;
    host.source.commit = async () => {
      commits += 1;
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
          webOnly: new Set(rejected),
          correctedOnWeb: (id: string) => rejected.has(id),
        }))
        .at(-1)
        ?.parts.map((p) => p.props) ?? [];
    const find = (label: string) =>
      draw().find((p) => p.label === label && p.onPress);
    const note = () => draw().some((p) => p.children === ON_WEB);
    return { host, rejected, draw, find, note, commits: () => commits, tree };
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
});
