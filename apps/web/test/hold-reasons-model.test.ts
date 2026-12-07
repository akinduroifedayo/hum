import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultHoldReasons } from "@hum/session";
import {
  addHoldReasonRow,
  draftOfHoldReasons,
  holdReasonsDraftError,
  holdReasonsFailureMessage,
  isHoldReasonsDirty,
  moveHoldReasonRow,
  renameHoldReasonRow,
  toggleHoldReasonRetired,
  toHoldReasonsInput,
} from "../src/hold-reasons-model.ts";

describe("hold-reasons-model", () => {
  const view = {
    ...defaultHoldReasons,
    used: { parts: 4, vendor: 1 },
  };

  it("tracks dirty state across add, rename, retire, and reorder", () => {
    const initial = draftOfHoldReasons(view);
    assert.equal(initial.length, 5);
    assert.equal(initial[0]?.used, 4);
    assert.equal(isHoldReasonsDirty(view.reasons, initial), false);

    const added = addHoldReasonRow(initial, "Waiting for crane", "new-1");
    assert.equal(added.length, 6);
    assert.equal(isHoldReasonsDirty(view.reasons, added), true);

    const renamed = renameHoldReasonRow(
      initial,
      "parts",
      "Waiting for spare parts",
    );
    assert.equal(isHoldReasonsDirty(view.reasons, renamed), true);

    const retired = toggleHoldReasonRetired(initial, "vendor");
    assert.equal(retired.find((r) => r.id === "vendor")?.retired, true);
    assert.equal(isHoldReasonsDirty(view.reasons, retired), true);

    const moved = moveHoldReasonRow(initial, "vendor", -1);
    assert.equal(moved[1]?.id, "vendor");
    assert.equal(isHoldReasonsDirty(view.reasons, moved), true);
  });

  it("validates blank, duplicate, and all-retired drafts", () => {
    const initial = draftOfHoldReasons(view);
    assert.equal(holdReasonsDraftError(initial), null);

    const blank = renameHoldReasonRow(initial, "parts", "   ");
    assert.ok(holdReasonsDraftError(blank)?.includes("Enter a name"));

    const dup = addHoldReasonRow(initial, "Waiting for parts", "new-1");
    assert.ok(holdReasonsDraftError(dup)?.includes("same name"));

    const allRetired = initial.map((r) => ({ ...r, retired: true }));
    assert.ok(holdReasonsDraftError(allRetired)?.includes("at least one"));
  });

  it("serializes payload and formats API failures", () => {
    const initial = draftOfHoldReasons(view);
    const added = addHoldReasonRow(initial, "  Crane  ", "new-1");
    const payload = toHoldReasonsInput(0, added);
    assert.equal(payload.version, 0);
    assert.equal(payload.reasons.at(-1)?.key, null);
    assert.equal(payload.reasons.at(-1)?.name, "Crane");

    assert.ok(holdReasonsFailureMessage("offline").includes("No connection"));
    assert.ok(
      holdReasonsFailureMessage({ error: "hold_reasons_changed" }).includes(
        "Reload",
      ),
    );
  });
});
