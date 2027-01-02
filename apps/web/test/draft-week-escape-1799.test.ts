import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { DraftPlacement } from "@hum/session";
import {
  type DraftAction,
  type DraftState,
  draftReducer,
  idleDraft,
} from "../src/week-draft-model.ts";
import {
  type Drawn,
  elements,
  mount,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { CREW_A, DAY_SHIFT, order, uuid, WEEK } from "./week-fixtures.ts";

// Draft week and the browser's own Escape (#1799). Chrome closes a dialog on a
// repeated Escape even when `cancel` was refused. React then still drew the
// closed sheet, the draft stayed open, and Draft week did nothing. This suite
// has no browser: FakeDialog closes on any Escape the page leaves to it.
const { DraftWeekSheet } = await import("../src/planner/DraftWeek.tsx");
const { WeekSheet } = await import("../src/planner/WeekSheet.tsx");

type Node = { name: string; isConnected: boolean; focus: () => void };

class FakeDialog extends EventTarget {
  open = false;
  isConnected = true;
  inside = new Set<unknown>();
  contains(node: unknown) {
    return node === this || this.inside.has(node);
  }
  showModal() {
    assert.equal(this.open, false, "opened twice");
    this.open = true;
    this.close.focus();
  }
  close = this.control("close");
  control(name: string): Node {
    const node: Node = {
      name,
      isConnected: true,
      focus: () => {
        page.activeElement = node;
        const event = new Event("focusin");
        Object.defineProperty(event, "target", { value: node });
        this.dispatchEvent(event);
      },
    };
    this.inside.add(node);
    return node;
  }
  /** What Chrome does with a close request it no longer lets a page refuse. */
  closeNatively() {
    this.open = false;
    page.activeElement = page.body;
    this.dispatchEvent(new Event("close"));
  }
}

const page = Object.assign(new EventTarget(), {
  querySelector: () => null,
  querySelectorAll: () => [],
  body: { nodeType: 1, isConnected: true },
  activeElement: null as unknown,
});

const BELT = order({ id: uuid(101), code: "WO-1001", estimated_hours: 2 });
const MONDAY = WEEK;
const TUESDAY = "2026-12-08";
const ctx = {
  weekStart: WEEK,
  orders: [BELT],
  shifts: [DAY_SHIFT],
  crews: [CREW_A],
};
const placed: DraftPlacement = {
  work_order_id: BELT.id,
  day: MONDAY,
  shift_id: DAY_SHIFT.id,
  crew_id: CREW_A.id,
  reason: null,
};
const drafted: DraftAction[] = [
  { type: "start" },
  { type: "drafted", placements: [placed], held: [], ctx },
];
const movedToTuesday: DraftAction[] = [
  {
    type: "edit",
    editor: {
      workOrderId: BELT.id,
      day: TUESDAY,
      shiftId: DAY_SHIFT.id,
      crewId: CREW_A.id,
      leadId: null,
      startTime: null,
    },
  },
  { type: "update", ctx },
];

/** The real reducer, sheet and shell, with a dialog that closes as Chrome's does. */
function draftWeek(actions: DraftAction[]) {
  Object.assign(globalThis, { document: page });
  let state: DraftState = idleDraft;
  const dialog = new FakeDialog();
  const placement = dialog.control("edit placement");
  const nodes: Record<string, Node> = {};
  const nodeOf = ({ props }: Drawn) => {
    const name = String(props.children);
    nodes[name] ??= dialog.control(name);
    return nodes[name];
  };
  const dispatch = (action: DraftAction) => {
    state = draftReducer(state, action);
  };
  for (const action of actions) dispatch(action);
  const props = () => ({
    state,
    ctx,
    people: [],
    workers: [],
    pms: null,
    needsReason: false,
    dispatch,
    onConfirm: () => assert.fail("Escape must not confirm"),
  });
  const sheet = mount(DraftWeekSheet as Drawn["type"], props(), nodeOf);
  const shellProps = () => one(sheet.tree(), "WeekSheet").props;
  const shell = mount(WeekSheet as Drawn["type"], shellProps(), (element) =>
    element.type === "dialog" ? dialog : null,
  );
  const draw = () => {
    if (state.kind !== "open") {
      // React takes the dialog away with the draft.
      dialog.isConnected = false;
      dialog.open = false;
      shell.unmount();
      sheet.unmount();
      return;
    }
    sheet.update(props());
    shell.update(shellProps());
    shell.tree();
  };
  draw();
  placement.focus();
  const question = () =>
    elements(shell.tree()).find((e) => e.props.role === "alertdialog");
  return {
    dialog,
    dispatch: (action: DraftAction) => {
      dispatch(action);
      draw();
    },
    asks: () => state.kind === "open" && question() !== undefined,
    focus: () => (page.activeElement as Node | null)?.name,
    day: () =>
      state.kind === "open" ? state.proposal.rows[0]?.day : state.kind,
    /** One keydown: the focused control, then the page, then the browser. */
    escape(repeat = false, from: unknown = page.activeElement) {
      let stopped = false;
      const key = Object.assign(new Event("keydown", { cancelable: true }), {
        key: "Escape",
        repeat,
        isComposing: false,
      });
      Object.defineProperty(key, "target", { value: from });
      const stop = () => {
        stopped = true;
      };
      const asking = state.kind === "open" ? question() : undefined;
      if (asking && from === nodes["Keep editing"])
        asking.props.onKeyDown({
          key: "Escape",
          repeat,
          preventDefault: () => key.preventDefault(),
          stopPropagation: stop,
        } satisfies Props);
      if (!stopped) page.dispatchEvent(key);
      draw();
      if (!key.defaultPrevented && dialog.open) {
        dialog.closeNatively();
        draw();
      }
    },
  };
}

afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "document");
});

describe("Escape on an edited draft (#1799)", () => {
  it("asks again each time, keeps the edit and never closes the sheet", () => {
    const week = draftWeek([...drafted, ...movedToTuesday]);
    for (let round = 0; round < 5; round++) {
      week.escape();
      assert.equal(week.asks(), true, `round ${round} asks`);
      assert.equal(week.focus(), "Keep editing");
      week.escape();
      assert.equal(week.asks(), false, `round ${round} goes back`);
      assert.equal(week.focus(), "edit placement");
      assert.equal(week.dialog.open, true);
      assert.equal(week.day(), TUESDAY);
    }
  });

  it("takes a held key as one step, from the draft and from the question", () => {
    const week = draftWeek([...drafted, ...movedToTuesday]);
    for (const asks of [true, false]) {
      week.escape();
      for (let i = 0; i < 20; i++) week.escape(true);
      assert.equal(week.asks(), asks);
      assert.equal(week.dialog.open, true);
    }
    assert.equal(week.day(), TUESDAY);
  });

  it("opens again, with focus where it was, when the browser closes it without a key", () => {
    const week = draftWeek([...drafted, ...movedToTuesday]);
    week.dialog.closeNatively();
    assert.equal(week.dialog.open, true);
    assert.equal(week.focus(), "edit placement");
    week.escape();
    week.dialog.closeNatively();
    assert.equal(week.dialog.open, true);
    assert.equal(week.focus(), "Keep editing");
    assert.equal(week.day(), TUESDAY);
  });

  it("does nothing while confirming, when focus fell to the page", () => {
    const week = draftWeek([...drafted, ...movedToTuesday]);
    week.dispatch({ type: "confirming" });
    page.activeElement = page.body;
    for (let i = 0; i < 6; i++) week.escape();
    assert.equal(week.dialog.open, true);
    assert.equal(week.asks(), false);
    week.dispatch({ type: "confirmFailed" });
    week.escape();
    assert.equal(week.asks(), true);
    week.escape();
    assert.equal(week.focus(), "Cancel");
  });

  it("leaves an Escape that a list used, or that another window has", () => {
    const week = draftWeek([...drafted, ...movedToTuesday]);
    const used = Object.assign(new Event("keydown", { cancelable: true }), {
      key: "Escape",
    });
    Object.defineProperty(used, "target", { value: page.activeElement });
    used.preventDefault();
    page.dispatchEvent(used);
    const other = Object.assign(new Event("keydown", { cancelable: true }), {
      key: "Escape",
    });
    Object.defineProperty(other, "target", { value: { name: "elsewhere" } });
    page.dispatchEvent(other);
    assert.equal(other.defaultPrevented, false);
    assert.equal(week.asks(), false);
  });
});

it("closes an unedited draft on one Escape, and Draft week starts again", () => {
  const week = draftWeek(drafted);
  week.escape();
  assert.equal(week.day(), "idle");
  week.escape(true, page.body);
  assert.deepEqual(draftReducer(idleDraft, { type: "start" }), {
    kind: "preparing",
  });
});

it("leaves every other week sheet's Escape to the browser", () => {
  Object.assign(globalThis, { document: page });
  const dialog = new FakeDialog();
  let closed = 0;
  mount(
    WeekSheet as Drawn["type"],
    { labelledBy: "t", title: "T", onClose: () => closed++, children: null },
    (element) => (element.type === "dialog" ? dialog : null),
  ).tree();
  const key = Object.assign(new Event("keydown", { cancelable: true }), {
    key: "Escape",
  });
  Object.defineProperty(key, "target", { value: page.body });
  page.dispatchEvent(key);
  assert.equal(key.defaultPrevented, false);
  dialog.closeNatively();
  assert.equal(dialog.open, false);
  assert.equal(closed, 0);
});
