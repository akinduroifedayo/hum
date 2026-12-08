import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultHoldReasons, holdReasonIconOf } from "@hum/session";
import {
  addHoldReasonRow,
  draftOfHoldReasons,
  draftRowReason,
  holdReasonIconChoices,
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

    const added = addHoldReasonRow(
      initial,
      "Waiting for crane",
      "new-1",
      "hold",
    );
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

    const dup = addHoldReasonRow(initial, "Waiting for parts", "new-1", "hold");
    assert.ok(holdReasonsDraftError(dup)?.includes("same name"));

    const allRetired = initial.map((r) => ({ ...r, retired: true }));
    assert.ok(holdReasonsDraftError(allRetired)?.includes("at least one"));
  });

  it("serializes payload and formats API failures", () => {
    const initial = draftOfHoldReasons(view);
    const added = addHoldReasonRow(initial, "  Crane  ", "new-1", "vendor");
    const payload = toHoldReasonsInput(0, added);
    assert.equal(payload.version, 0);
    assert.equal(payload.reasons.at(-1)?.key, null);
    assert.equal(payload.reasons.at(-1)?.name, "Crane");
    assert.equal(payload.reasons.at(-1)?.icon_key, "vendor");
    assert.equal(payload.reasons[0]?.icon_key, null);

    assert.ok(holdReasonsFailureMessage("offline").includes("No connection"));
    assert.ok(
      holdReasonsFailureMessage({ error: "hold_reasons_changed" }).includes(
        "Reload",
      ),
    );
  });

  it("keeps the icon picked when adding a reason (#356)", () => {
    const picked = draftOfHoldReasons({
      reasons: [
        ...view.reasons,
        {
          key: "r-crane",
          name: "Waiting for crane",
          retired_at: null,
          retired_by: null,
          icon_key: "machine-access",
        },
      ],
      version: 2,
      used: {},
    });
    assert.equal(picked.at(-1)?.icon_key, "machine-access");
    assert.equal(picked[0]?.icon_key, null);
    // Rows without a picked icon show their starter key's.
    const first = picked[0];
    assert.ok(first);
    assert.equal(holdReasonIconOf(draftRowReason(first)), "part");

    const added = addHoldReasonRow(
      picked,
      "Waiting for scaffold",
      "new-1",
      "approval",
    );
    const row = added.at(-1);
    assert.ok(row);
    assert.equal(row.icon_key, "approval");
    assert.equal(row.key, null);
    // A new row shows its picked icon before it is saved.
    assert.equal(holdReasonIconOf(draftRowReason(row)), "approval");
    // Renaming keeps it.
    const renamed = renameHoldReasonRow(added, "new-1", "Scaffold");
    assert.equal(renamed.at(-1)?.icon_key, "approval");
  });

  it("offers the six icons, hold first, each with its meaning", () => {
    assert.deepEqual(holdReasonIconChoices(), [
      { icon: "hold", label: "Hold" },
      { icon: "part", label: "Parts" },
      { icon: "machine-access", label: "Machine access" },
      { icon: "vendor", label: "Vendor" },
      { icon: "approval", label: "Approval" },
      { icon: "information", label: "Information" },
    ]);
  });
});
