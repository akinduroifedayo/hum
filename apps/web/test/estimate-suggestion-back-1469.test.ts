/**
 * A suggested cost taken with its button fires no input event, so the sheet
 * itself says it holds something the browser's Back would lose (#1469).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import { estimatedCostText } from "@hum/session";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  unmountAll,
} from "./drive-component.ts";
import { field, mountPart, pressed, settle, type } from "./drive-form.ts";
import { order } from "./week-fixtures.ts";

const { EstimateSheet } = await import("../src/work-orders/EstimateSheet.tsx");
const { unsavedDraft } = await import("../src/unsaved-draft.ts");

afterEach(unmountAll);

const COST = t("web.estimatedCost.optionalLabel");

/** Edit estimate on an order saved at `saved`, once its suggestion is read. */
async function editEstimate({
  saved = 123.45,
  suggested = 34,
}: {
  saved?: number | null;
  suggested?: number;
} = {}) {
  const calls = { saves: 0 };
  const work = order({ status: "planned", estimated_cost: saved });
  const sheet = mount(EstimateSheet as unknown as Drawn["type"], {
    order: work,
    mayEdit: true,
    currency: "USD",
    readSuggestion: async () => ({
      ok: true,
      value: { amount: suggested, reserved_parts: 1, unpriced_parts: 0 },
    }),
    works: {
      update: async () => {
        calls.saves++;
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
