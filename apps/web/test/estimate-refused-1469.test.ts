/**
 * Someone else closes or cancels the work order while Edit estimate is open
 * (#1469). The refusal reloads the record, which ends the right to edit it.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import type { WorkOrderStatus } from "@hum/session";
import { asksNobody } from "./approval-asker.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";
import { field, send, settle, type } from "./drive-form.ts";
import { order } from "./week-fixtures.ts";

const { WorkOrderDialogs } = await import(
  "../src/work-orders/WorkOrderDialogs.tsx"
);
const { workOrdersCopy: words } = await import("../src/work-orders-copy.ts");
const { codeOf } = await import("../src/work-orders-model.ts");

afterEach(unmountAll);

const COST = t("web.estimatedCost.optionalLabel");
const work = order({ status: "planned" });

/** Edit estimate as the page draws it, for a viewer who may or may not edit. */
function editEstimate(
  mayEditEstimate = true,
  refusal = { ok: false, error: { error: "work_order_locked" } },
) {
  const calls = { saves: 0, suggestions: 0, reloads: 0 };
  let props = {
    dialog: { kind: "estimate", id: work.id },
    detail: { work_order: work, events: [] },
    viewerId: "planner-a",
    mayEditEstimate,
    currency: "USD",
    asker: asksNobody,
    readCostSuggestion: async () => {
      calls.suggestions++;
      return {
        ok: true,
        value: { amount: 438.27, reserved_parts: 1, unpriced_parts: 0 },
      };
    },
    plan: { shifts: [], crews: [], people: [] },
    works: {
      update: async () => {
        calls.saves++;
        return refusal;
      },
    },
    online: true,
    notify: () => {},
    onClose: () => {},
    onRefused: () => calls.reloads++,
  };
  const page = mount(WorkOrderDialogs as unknown as Drawn["type"], props);
  const drawn = () =>
    elements(page.tree()).find((e) => nameOf(e) === "EstimateSheet");
  const keyOf = (part: Drawn) => (part as Drawn & { key: string }).key;
  const open = () => {
    const part = drawn();
    return part && { key: keyOf(part), sheet: mount(part.type, part.props) };
  };
  let now = open();
  return {
    calls,
    /** The sheet on screen; React makes a new one when its key changes. */
    sheet() {
      assert.ok(now, "Edit estimate is not on screen");
      return now.sheet;
    },
    shows: () => Boolean(now?.sheet.tree()),
    /** What the page draws once the record or the viewer changed. */
    redraw(over: object) {
      props = { ...props, ...over };
      page.update(props);
      const part = drawn();
      if (part && now && keyOf(part) === now.key) now.sheet.update(part.props);
      else now = open();
    },
  };
}

const alert = (tree: unknown) =>
  elements(tree).find((e) => e.props.role === "alert")?.props.children;
const saveButton = (tree: unknown) => button(tree, words.saveChanges);
const suggests = (tree: unknown) =>
  elements(tree).some((e) => nameOf(e) === "Suggestion");
const reread = (status: WorkOrderStatus) => ({
  detail: { work_order: { ...work, status }, events: [] },
  mayEditEstimate: false,
});

describe("Edit estimate on a work order someone else finished", () => {
  for (const status of ["closed", "cancelled"] as const)
    it(`keeps the refusal and what was typed once the record reads ${status}`, async () => {
      const page = editEstimate();
      page.sheet().tree();
      await settle();
      assert.ok(suggests(page.sheet().tree()));
      type(page.sheet(), COST, "125.50");
      send(page.sheet());
      await settle();
      const refused = words.refused.work_order_locked(codeOf(work));
      assert.equal(alert(page.sheet().tree()), refused);
      assert.equal(page.calls.reloads, 1);

      page.redraw(reread(status));
      await settle();
      const tree = page.sheet().tree();
      assert.equal(alert(tree), refused);
      assert.equal(field(tree, COST).props.value, "125.50");
      assert.equal(saveButton(tree).props.disabled, true);
      assert.equal(suggests(tree), false);

      send(page.sheet());
      await settle();
      assert.deepEqual(page.calls, { saves: 1, suggestions: 1, reloads: 1 });
    });

  it("says why when the record is reread before anything is saved", async () => {
    const page = editEstimate();
    assert.equal(alert(page.sheet().tree()), undefined);
    page.redraw(reread("closed"));
    assert.equal(
      alert(page.sheet().tree()),
      words.refused.work_order_locked(codeOf(work)),
    );
  });

  it("says a lost role, and reads no suggestion again under a new session", async () => {
    const page = editEstimate(true, {
      ok: false,
      error: { error: "role_refused" },
    });
    page.sheet().tree();
    type(page.sheet(), COST, "10");
    send(page.sheet());
    await settle();
    page.redraw({
      mayEditEstimate: false,
      readCostSuggestion: async () => assert.fail("read a suggestion"),
    });
    assert.equal(alert(page.sheet().tree()), words.refused.role_refused);
    await settle();
  });

  it("shows nothing to a viewer who may not edit, also after one who could", () => {
    assert.equal(editEstimate(false).shows(), false);
    const page = editEstimate();
    assert.equal(page.shows(), true);
    page.redraw({ viewerId: "manager-b", mayEditEstimate: false });
    assert.equal(page.shows(), false);
  });
});
