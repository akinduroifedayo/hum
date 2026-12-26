/**
 * Edit estimate's two buttons fire no input event: one takes a suggested cost,
 * the other goes back to calculated labour. So the sheet itself says it holds
 * something the browser's Back would lose (#1469).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { estimatedCostText, labourCopy, type WorkOrder } from "@hum/session";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";
import { field, mountPart, pressed, send, settle, type } from "./drive-form.ts";
import { order } from "./week-fixtures.ts";

const { EstimateSheet } = await import("../src/work-orders/EstimateSheet.tsx");
const { unsavedDraft } = await import("../src/unsaved-draft.ts");

afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "requestAnimationFrame");
});

const COST = t("web.estimatedCost.optionalLabel");

/** Edit estimate on an order saved at `saved`, once its suggestion is read. */
async function editEstimate({
  saved = 123.45,
  suggested = 34,
  labour = {},
}: {
  saved?: number | null;
  suggested?: number;
  labour?: Partial<WorkOrder>;
} = {}) {
  const calls = { saves: 0, sent: [] as unknown[] };
  const work = order({ status: "planned", estimated_cost: saved, ...labour });
  const sheet = mount(EstimateSheet as unknown as Drawn["type"], {
    order: work,
    mayEdit: true,
    currency: "USD",
    readSuggestion: async () => ({
      ok: true,
      value: { amount: suggested, reserved_parts: 1, unpriced_parts: 0 },
    }),
    works: {
      update: async (_id: string, changes: unknown) => {
        calls.saves++;
        calls.sent.push(changes);
        return { ok: true, value: { work_order: work } };
      },
    },
    online: true,
    notify: () => {},
    onClose: () => {},
    onRefused: () => {},
    mayBuildChecklists: false,
  });
  sheet.tree();
  await settle();
  const amount = () => field(sheet.tree(), COST).props.value;
  const labourFields = () => mountPart(sheet, "LabourFields");
  return {
    calls,
    amount,
    type: (value: string) => type(sheet, COST, value),
    /** Presses the drawn "Use $…" button. */
    use() {
      const label = t("web.estimatedCost.use", {
        amount: estimatedCostText("USD", suggested),
      });
      const suggestion = mountPart(sheet, "Suggestion");
      const drawn = elements(suggestion.tree()).find(
        (e) => nameOf(e) === "Secondary" && e.props.label === label,
      );
      assert.ok(drawn, `no "${label}" button`);
      button(mount(drawn.type, drawn.props).tree(), label).props.onClick(
        pressed(),
      );
    },
    /** Presses the drawn "Use calculated hours" button. */
    useCalculated() {
      button(labourFields().tree(), labourCopy.useCalculated).props.onClick(
        pressed(),
      );
    },
    override: () =>
      field(labourFields().tree(), labourCopy.overrideLabel).props.value,
    typeOverride: (value: string) =>
      type(labourFields(), labourCopy.overrideLabel, value),
    async save() {
      // A refused Save moves the focus in the next frame.
      Object.assign(globalThis, { requestAnimationFrame: () => 0 });
      send(sheet);
      await settle();
    },
    /** What leaving would lose, once the sheet has drawn its last change. */
    held() {
      sheet.tree();
      return unsavedDraft();
    },
  };
}

describe("a suggested cost not saved yet", () => {
  it("is held once it is used, and saves nothing", async () => {
    const sheet = await editEstimate();
    assert.equal(sheet.held(), null);
    sheet.use();
    assert.equal(sheet.amount(), "34");
    assert.equal(sheet.held(), "record");
    assert.equal(sheet.calls.saves, 0);
  });

  it("is held on an order with no saved cost", async () => {
    const sheet = await editEstimate({ saved: null });
    assert.equal(sheet.held(), null);
    sheet.use();
    assert.equal(sheet.held(), "record");
  });

  it("is not held when it equals the saved cost", async () => {
    const sheet = await editEstimate({ saved: 34 });
    sheet.use();
    assert.equal(sheet.amount(), "34");
    assert.equal(sheet.held(), null);
  });

  it("is let go once the saved cost is back, but not for an unreadable one", async () => {
    const sheet = await editEstimate();
    sheet.use();
    assert.equal(sheet.held(), "record");
    sheet.type("12x");
    assert.equal(sheet.held(), "record");
    sheet.type("123.45");
    assert.equal(sheet.held(), null);
    assert.equal(sheet.calls.saves, 0);
  });

  it("is let go when the sheet closes", async () => {
    const sheet = await editEstimate();
    sheet.use();
    assert.equal(sheet.held(), "record");
    unmountAll();
    assert.equal(unsavedDraft(), null);
    assert.equal(sheet.calls.saves, 0);
  });
});

describe("saved labour hours put back to calculated, not saved yet", () => {
  const labour = {
    estimated_hours: 3,
    planned_headcount: 2,
    labour_hours_override: 9.5,
  };

  it("are held once the button is pressed, and save nothing", async () => {
    const sheet = await editEstimate({ labour });
    sheet.useCalculated();
    assert.equal(sheet.override(), "");
    assert.equal(sheet.held(), "record");
    assert.equal(sheet.calls.saves, 0);
  });

  it("are not held on opening", async () => {
    const sheet = await editEstimate({ labour });
    assert.equal(sheet.override(), "9.5");
    assert.equal(sheet.held(), null);
  });

  it("are let go once the same hours are back, but not for unreadable ones", async () => {
    const sheet = await editEstimate({ labour });
    sheet.useCalculated();
    assert.equal(sheet.held(), "record");
    sheet.typeOverride("9x");
    assert.equal(sheet.held(), "record");
    await sheet.save();
    sheet.typeOverride("9.5");
    assert.equal(sheet.held(), null);
    assert.equal(sheet.calls.saves, 0);
  });

  it("send only the cleared hours on Save changes", async () => {
    const sheet = await editEstimate({ labour });
    sheet.useCalculated();
    await sheet.save();
    assert.deepEqual(sheet.calls.sent, [{ labour_hours_override: null }]);
  });
});
