import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  pmComplianceListKey,
  pmComplianceScopeKey,
} from "../src/pm-compliance-model.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { CyclesSheet } = await import("../src/reports/CyclesSheet.tsx");

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const crew = { id: uuid(1), name: "Days" };
const group = { kind: "crew", crew };
const scope = { number: "due", group } as never;
const due = pmComplianceScopeKey(scope);
const listed = pmComplianceListKey(group as never);
const cycle = {
  pm: { id: uuid(5), number: "PM-5", name: "Grease bearings", kind: "asset" },
  asset: { id: uuid(2), name: "Sealer", code: "CS-3" },
  crew,
  cycle: 1,
  due_date: "2026-12-01",
  done_on: "2026-12-01",
  outcome: "on_time",
  work_order: { id: uuid(9), number: 41 },
};
const totals = {
  due: 1,
  left_out: 0,
  rate: 100,
  counts: {
    on_time: 1,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
  },
  shares: { on_time: 100, early: 0, late: 0, overdue: 0, skipped: 0 },
};
const value = {
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  crews: [{ ...totals, crew }],
  definition: { metric: "Metric words.", target: null, route: "Route words." },
};

/** As much of a page as the sheet reads: buttons 40px apart that scroll. */
function drawnPage(opens: string[]) {
  const page = {
    scrollTop: 0,
    scrollHeight: 900,
    clientHeight: 300,
    parentElement: null,
    scrollBy: ({ top }: { top: number }) => {
      page.scrollTop += top;
    },
    querySelectorAll: (selector: string) =>
      buttons.filter(({ key }) => selector === `[data-opens="${key}"]`),
  };
  const control = (key: string, at: number) => {
    const made = {
      key,
      isConnected: true,
      closest: () => null,
      getClientRects: () => [1],
      getBoundingClientRect: () => ({ top: at * 40 - page.scrollTop }),
      focus: (options?: object) => {
        doc.activeElement = made;
        doc.asked = options;
      },
    };
    return made;
  };
  const body = {};
  const heading = { ...control("heading", 0), hasAttribute: () => true };
  heading.focus = (options?: object) => {
    doc.activeElement = heading;
    doc.asked = options;
  };
  const buttons = opens.map(control);
  const doc = {
    body,
    activeElement: body as object,
    asked: undefined as object | undefined,
    querySelectorAll: () => [heading],
  };
  const dialog = {
    open: false,
    contains: () => false,
    closest: () => page,
    querySelector: () => null,
    showModal: () => {
      dialog.open = true;
    },
    close: () => {
      dialog.open = false;
      doc.activeElement = body;
    },
  };
  Object.assign(globalThis, { document: doc });
  return { page, doc, buttons, heading, dialog };
}

/** The sheet over one page, as the report draws it. */
function sheetOver(opens: string[], place: Props) {
  const on = drawnPage(opens);
  const props = (sheet: Props | null) => ({
    sheet,
    value,
    online: true,
    timeZone: "UTC",
    onCycles: () => {},
    onBack: () => {},
    onClose: () => {},
    onOpenPm: () => {},
    onOpenOrder: () => {},
    place,
  });
  const drawn = mount(CyclesSheet as Drawn["type"], props(null), (element) =>
    element.type === "dialog" ? on.dialog : { focus: () => {} },
  );
  drawn.tree();
  const show = (sheet: Props | null) => {
    drawn.update(props(sheet));
    return drawn.tree();
  };
  return {
    ...on,
    /** Opens a list from `buttons[at]`, or the kept one with no button. */
    open(sheet: Props, at?: number) {
      if (at !== undefined) on.doc.activeElement = on.buttons[at] as object;
      show(sheet);
    },
    record(way: "onOpenPm" | "onOpenOrder") {
      const row = elements(drawn.tree()).find(
        (element) => nameOf(element) === "CycleRow",
      );
      row?.props[way]("id", "cycle");
    },
    close: () => show(null),
  };
}

const loaded = (list: object | null = null): Props => ({
  list,
  cycles: { scope, count: 1, saved: { value: { cycles: [cycle] } } },
});
const freshPlace = (): Props => ({ current: { sheet: null } });

describe("closing the cycle list after a record (#1350)", () => {
  // Node has neither of these.
  beforeEach(() => {
    Object.assign(globalThis, {
      CSS: { escape: (text: string) => text },
      getComputedStyle: () => ({ overflowY: "auto" }),
    });
  });
  afterEach(() => {
    unmountAll();
    for (const name of ["CSS", "getComputedStyle", "document"])
      Reflect.deleteProperty(globalThis, name);
  });

  for (const way of ["onOpenPm", "onOpenOrder"] as const)
    it(`goes back to the count that opened it (${way})`, () => {
      const place = freshPlace();
      const left = sheetOver(["late", due, due], place);
      left.page.scrollTop = 60;
      left.open(loaded(), 2);
      left.record(way);

      const back = sheetOver(["late", due, due], place);
      back.open(place.current.sheet.state);
      back.open(loaded());
      back.close();
      assert.equal(back.doc.activeElement, back.buttons[2]);
      assert.equal(back.page.scrollTop, 60);
      assert.equal(place.current.sheet, null);
    });

  it("still does after a second record from the same list", () => {
    const place = freshPlace();
    const left = sheetOver([due, due], place);
    left.open(loaded(), 1);
    left.record("onOpenPm");
    const again = sheetOver([due, due], place);
    again.open(loaded());
    again.record("onOpenOrder");
    const back = sheetOver([due, due], place);
    back.open(loaded());
    back.close();
    assert.equal(back.doc.activeElement, back.buttons[1]);
  });

  it("goes back to the group's row on a phone, through its list", () => {
    const place = freshPlace();
    const left = sheetOver([due, listed], place);
    left.open(loaded(group), 1);
    left.record("onOpenPm");
    assert.deepEqual(place.current.sheet.state, {
      list: group,
      cycles: { scope, count: 1 },
    });
    const back = sheetOver([due, listed], place);
    back.open(loaded(group));
    back.open({ list: group, cycles: null });
    back.close();
    assert.equal(back.doc.activeElement, back.buttons[1]);
  });

  it("stays in place, on the heading, when that count is gone", () => {
    const place = freshPlace();
    const left = sheetOver(["late", due], place);
    left.open(loaded(), 1);
    left.record("onOpenPm");
    const back = sheetOver(["late"], place);
    back.page.scrollTop = 200;
    back.open(loaded());
    back.close();
    assert.equal(back.doc.activeElement, back.heading);
    assert.deepEqual(back.doc.asked, { preventScroll: true });
    assert.equal(back.page.scrollTop, 200);
  });

  it("gives focus straight back when no record was opened", () => {
    const { page, buttons, doc, open, close } = sheetOver(
      [due, due],
      freshPlace(),
    );
    page.scrollTop = 30;
    open(loaded(), 1);
    close();
    assert.equal(doc.activeElement, buttons[1]);
    assert.equal(page.scrollTop, 30);
  });
});
