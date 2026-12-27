import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  sampleSession,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderHold,
  type WorkOrderTime,
} from "@hum/session";
import { layoutFor } from "../src/shell-model.ts";
import { shownDetail } from "../src/work-orders-model.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { order, PERMIT_UNMET } from "./week-fixtures.ts";

// An answer from the server belongs to the work order it was asked for (#1345),
// also when the person has another one open by the time it comes.

const { WorkOrdersPage } = await import(
  "../src/work-orders/WorkOrdersPage.tsx"
);

const site = sampleSession.sites[0];
const job = (id: string, over: Partial<WorkOrder> = {}): WorkOrder =>
  order({
    id,
    code: `WO-${id}`,
    title: `Job ${id}`,
    site_id: site?.id,
    status: "scheduled",
    ...over,
  });
const working = {
  status: "in_progress",
  assignee_ids: ["p-1"],
} satisfies Partial<WorkOrder>;
const heldSince: WorkOrderHold = {
  id: "h-1",
  site_id: site?.id ?? "",
  work_order_id: "A",
  reason_key: "waiting_for_parts",
  reason: "Waiting for parts",
  note: null,
  from_status: "in_progress",
  started_at: "2026-12-07T10:00:00.000Z",
  held_by_name: "Priya Nair",
  ended_at: null,
  end_kind: null,
  ended_by: null,
  ended_by_name: null,
  created_by: "p-2",
  created_at: "2026-12-07T10:00:00.000Z",
  version: 1,
};
const timerOn: WorkOrderTime = {
  id: "t-1",
  site_id: site?.id ?? "",
  work_order_id: "A",
  person_id: "p-1",
  kind: "start",
  started_at: "2026-12-07T09:00:00.000Z",
  ended_at: null,
  hold_id: null,
  stop_reason: null,
  created_by: "p-1",
  created_at: "2026-12-07T09:00:00.000Z",
};
const nothing = () => {};
const land = () => new Promise((done) => setImmediate(done));

const names = [
  "window",
  "document",
  "HTMLElement",
  "requestAnimationFrame",
  "CSS",
] as const;
const had = names.map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);

describe("an answer that comes after the person moved on", () => {
  /** Answers one request by hand, by the name of the call. */
  let answer: Map<string, (result: unknown) => void>;
  let told: string[];

  beforeEach(() => {
    answer = new Map();
    told = [];
    const listens = {
      addEventListener: nothing,
      removeEventListener: nothing,
    };
    const stand: Record<(typeof names)[number], unknown> = {
      window: {
        ...listens,
        innerWidth: 1440,
        location: new URL("https://hum.test/"),
        matchMedia: () => ({ ...listens, matches: false }),
        setInterval: () => 0,
        clearInterval: nothing,
        setTimeout: () => 0,
        clearTimeout: nothing,
      },
      document: {
        ...listens,
        hidden: false,
        activeElement: null,
        documentElement: {},
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
      },
      HTMLElement: class {},
      requestAnimationFrame: () => 0,
      CSS: { escape: (text: string) => text },
    };
    for (const name of names)
      Object.defineProperty(globalThis, name, {
        value: stand[name],
        configurable: true,
        writable: true,
      });
  });
  afterEach(() => {
    unmountAll();
    for (const [name, was] of had)
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
  });

  const later = (name: string) => () =>
    new Promise((done) => answer.set(name, done));
  /** Opens job A, both jobs as given; `more` is what A's record adds. */
  const open = async (
    over: Partial<WorkOrder> = {},
    more: Partial<WorkOrderDetail> = {},
  ) => {
    const jobs = [job("A", over), job("B", over)];
    const api = {
      list: async () => ({
        ok: true,
        value: {
          work_orders: jobs,
          sub_types: [],
          shifts: [],
          crews: [],
          people: [],
          break_in_work_order_ids: [],
        },
      }),
      detail: async (id: string) => ({
        ok: true,
        value: {
          ...shownDetail(
            undefined,
            jobs.find((each) => each.id === id),
          ),
          ...(id === "A" && more),
        },
      }),
      checklist: async () => ({ ok: false, error: "offline" }),
      closeOutSetting: async () => ({ ok: false, error: "offline" }),
      holdReasons: async () => ({ ok: false, error: "offline" }),
      move: later("move"),
      markReadiness: later("markReadiness"),
      hold: later("hold"),
      resume: later("resume"),
      logTime: later("logTime"),
    };
    const props: Props = {
      session: sampleSession,
      personId: "p-1",
      api,
      assets: [],
      assetTypes: new Map(),
      places: [],
      online: true,
      layout: layoutFor(1440),
      filterRef: { current: null },
      drawer: { open: false, onOpen: nothing, onClose: nothing },
      notify: (text: string) => told.push(text),
      onRefused: nothing,
      opening: "A",
      onOpened: nothing,
      kept: {
        ref: {
          current: {
            siteId: site?.id ?? "",
            replays: 0,
            choices: {
              board: "work_orders",
              shown: "open",
              query: "",
              chosen: [],
              filters: {
                mine: false,
                statuses: [],
                notReady: false,
                unplanned: false,
                sort: null,
              },
              dense: false,
              display: { hidden: [], group: null, folded: [] },
              kind: null,
              scroll: { list: 0, queue: 0 },
            },
          },
        },
        replays: 1,
      },
      onHome: nothing,
      onOpenAsset: nothing,
      onDowntimeChanged: nothing,
    };
    const { tree, update } = mount(WorkOrdersPage as Drawn["type"], props);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        tree();
        await land();
      }
      return tree();
    };
    await settle();
    return {
      settle,
      /** Opens another job, or with null the list. */
      goTo: async (id: string | null) => {
        update({ ...props, opening: id, workOrdersOpening: id === null });
        return settle();
      },
    };
  };
  const problems = (tree: unknown) =>
    elements(tree)
      .filter(({ props }) => props.className === "wo-note is-redline")
      .flatMap((note) => elements(note.props.children))
      .filter(({ type }) => type === "p")
      .map(({ props }) => props.children);

  /** What the record draws under its cost section, where most actions are. */
  const sheet = (tree: unknown) =>
    one(one(tree, "CostSection").props.children(null), "WorkOrderSheet").props;
  const startHold = async (settle: () => Promise<unknown>) => {
    one(await settle(), "StatusPopover").props.onPutOnHold();
    return one(await settle(), "PutOnHoldDialog").props;
  };

  /** Each thing a person can ask of the open job that the server may refuse. */
  const asked: {
    name: string;
    call: string;
    over?: Partial<WorkOrder>;
    more?: Partial<WorkOrderDetail>;
    ask: (settle: () => Promise<unknown>) => Promise<void>;
  }[] = [
    {
      name: "a move",
      call: "move",
      ask: async (settle) => {
        const menu = one(await settle(), "StatusPopover").props;
        assert.equal(menu.order.id, "A");
        menu.onPick(menu.options.find(({ kind }: Props) => kind !== "hold"));
      },
    },
    {
      name: "a check marked met",
      call: "markReadiness",
      over: { readiness: PERMIT_UNMET },
      ask: async (settle) =>
        sheet(await settle()).onMarkMet("permit_or_lockout"),
    },
    {
      name: "a resume",
      call: "resume",
      over: { ...working, status: "on_hold" },
      more: { holds: [heldSince] },
      ask: async (settle) =>
        button(await settle(), "Resume work").props.onClick(),
    },
    {
      name: "a started timer",
      call: "logTime",
      over: working,
      ask: async (settle) => sheet(await settle()).onStartTimer(),
    },
  ];
  const refusal = { ok: false, error: { error: "role_refused" } };

  for (const { name, call, over, more, ask } of asked) {
    it(`says ${name} was refused on the job it was asked for`, async () => {
      const { settle } = await open(over, more);
      await ask(settle);
      answer.get(call)?.(refusal);
      assert.equal(problems(await settle()).length, 1);
      assert.deepEqual(told, []);
    });

    it(`doesn't say ${name} was refused on the job open by then`, async () => {
      const { settle, goTo } = await open(over, more);
      await ask(settle);
      await goTo("B");
      answer.get(call)?.(refusal);
      assert.deepEqual(problems(await settle()), []);
      assert.equal(told.length, 1, "the job that was left isn't in silence");
      assert.match(told[0] ?? "", /^WO-A: ./);
      assert.deepEqual(problems(await goTo("A")), [], "old news on return");
    });
  }

  it("says a start waits for approval in the plain notice, and any other refusal in red (#1481)", async () => {
    for (const [error, className, icon] of [
      ["work_order_waiting_approval", "wo-note", "approval"],
      ["work_order_permit_not_met", "wo-note is-redline", "alert"],
      ["work_order_status_changed", "wo-note is-redline", "alert"],
      ["role_refused", "wo-note is-redline", "alert"],
    ] as const) {
      const { settle } = await open();
      const alerts = (tree: unknown) =>
        elements(tree).filter(({ props }) => props.role === "alert");
      const menu = one(await settle(), "StatusPopover").props;
      menu.onPick(menu.options.find(({ kind }: Props) => kind === "start"));
      assert.deepEqual(alerts(await settle()), []);
      answer.get("move")?.({ ok: false, error: { error } });
      const said = alerts(await settle());
      assert.equal(said.length, 1, error);
      assert.equal(said[0]?.props.className, className, error);
      const inside = elements(said[0]?.props.children);
      assert.equal(inside.find(({ props }) => props.id)?.props.id, icon, error);
      const words = inside.find(({ type }) => type === "p")?.props.children;
      assert.ok(words, error);
      if (error === "work_order_waiting_approval")
        assert.equal(words, "This work order is waiting for approval.");
      unmountAll();
    }
  });

  it("starts a job another screen opened at its title (#1360)", async () => {
    let focused = 0;
    const title = { isConnected: true, focus: () => (focused += 1) };
    const page = document as unknown as Props;
    page.querySelector = (selector: string) =>
      selector === ".wo-record-sheet .wo-title" ? title : null;
    const { settle } = await open();
    assert.equal(focused, 1);
    await settle();
    assert.equal(focused, 1, "once, not on each later read");
  });

  it("says a refused hold in its own dialog", async () => {
    const { settle } = await open(working);
    (await startHold(settle)).onSubmit("waiting_for_parts", null);
    answer.get("hold")?.(refusal);
    assert.ok(one(await settle(), "PutOnHoldDialog").props.error);
    assert.deepEqual(told, []);
  });

  it("doesn't say a refused hold in the next job's dialog", async () => {
    const { settle, goTo } = await open(working);
    (await startHold(settle)).onSubmit("waiting_for_parts", null);
    await goTo("B");
    await startHold(settle);
    answer.get("hold")?.(refusal);
    const dialog = one(await settle(), "PutOnHoldDialog").props;
    assert.equal(dialog.order.id, "B");
    assert.equal(dialog.error, null);
    assert.equal(told.length, 1);
    assert.match(told[0] ?? "", /^WO-A: ./);
  });

  it("names the job once when the reason names it already", async () => {
    const { settle, goTo } = await open();
    await asked[0]?.ask(settle);
    await goTo("B");
    answer.get("move")?.({ ok: false, error: { error: "work_order_locked" } });
    await settle();
    assert.equal(told.length, 1);
    assert.equal(told[0]?.match(/WO-A/g)?.length, 1);
  });

  it("tells a person who went back to the list", async () => {
    const { settle, goTo } = await open();
    await asked[0]?.ask(settle);
    await goTo(null);
    answer.get("move")?.(refusal);
    await settle();
    assert.match(told[0] ?? "", /^WO-A: ./);
  });

  /** What a screen reader is told as it happens. */
  const spoken = (tree: unknown) =>
    elements(tree).find(({ props }) => props["aria-live"] === "polite")?.props
      .children;
  const done = (status: WorkOrder["status"]) => ({
    ok: true,
    value: shownDetail(undefined, job("A", { ...working, status })),
  });

  it("speaks a hold, and that it stopped the person's own timer", async () => {
    for (const [time, words] of [
      [[], "Work order put on hold."],
      [[timerOn], "On hold. Your timer stopped."],
    ] as const) {
      const { settle } = await open(working, { time: [...time] });
      (await startHold(settle)).onSubmit("waiting_for_parts", null);
      assert.equal(spoken(await settle()), "");
      answer.get("hold")?.(done("on_hold"));
      assert.equal(spoken(await settle()), words);
    }
  });

  it("speaks a resume, with the status it went back to", async () => {
    const { settle } = await open(
      { ...working, status: "on_hold" },
      { holds: [heldSince] },
    );
    button(await settle(), "Resume work").props.onClick();
    answer.get("resume")?.(done("in_progress"));
    assert.equal(
      spoken(await settle()),
      "Resumed. In progress. Timers stay stopped until each person starts their own.",
    );
  });

  it("speaks a timer that starts and one that stops", async () => {
    const first = await open(working);
    sheet(await first.settle()).onStartTimer();
    answer.get("logTime")?.(done("in_progress"));
    assert.equal(spoken(await first.settle()), "Your timer is running.");

    const { settle } = await open(working, { time: [timerOn] });
    sheet(await settle()).onStopTimer();
    void one(await settle(), "TimeEntryDialog").props.onSave({ kind: "stop" });
    answer.get("logTime")?.(done("in_progress"));
    assert.equal(spoken(await settle()), "Your timer stopped.");
  });

  it("speaks the next step of the open job, not the first one of another", async () => {
    const { settle, goTo } = await open();
    const watch = one(await settle(), "RecordWatch");
    const step = mount(watch.type, watch.props);
    const follow = async (tree: unknown) => {
      const { props } = one(tree, "RecordWatch");
      step.update(props);
      step.tree();
      return props.sentence;
    };
    step.tree();
    assert.equal(spoken(await settle()), "");
    await asked[0]?.ask(settle);
    answer.get("move")?.(done("in_progress"));
    const next = await follow(await settle());
    assert.notEqual(next, watch.props.sentence);
    assert.equal(spoken(await settle()), next);
    await follow(await goTo("B"));
    assert.equal(spoken(await settle()), next, "another job isn't a step");
  });
});
