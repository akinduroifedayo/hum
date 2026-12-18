import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parsePurchaseApprovalSettings,
  purchaseApprovalDraft,
  purchaseApprovalInput,
} from "../src/purchase-approval-settings.ts";

const view = parsePurchaseApprovalSettings({
  currency: "EUR",
  version: 4,
  managers: [{ id: "manager", name: "Example Manager" }],
  escalation_person_id: null,
  limits: null,
});

test("authority drafts keep limits off until enabled and submit a versioned pair", () => {
  const draft = purchaseApprovalDraft(view);
  assert.equal(draft.enabled, false);
  assert.equal(purchaseApprovalInput(view, draft)?.limits, null);
  draft.enabled = true;
  draft.escalation = "manager";
  draft.limits.manager = { request: "125.50", order: "" };
  assert.equal(purchaseApprovalInput(view, draft), null);
  draft.limits.manager.order = "250";
  assert.deepEqual(purchaseApprovalInput(view, draft), {
    currency: "EUR",
    version: 4,
    escalation_person_id: "manager",
    limits: { manager: { request: "12550", order: "25000" } },
  });
  draft.escalation = "former-manager";
  assert.equal(purchaseApprovalInput(view, draft), null);
});

test("accepted wide amounts load and save without losing precision", () => {
  const limits = {
    manager: { request: "999999999999999999999999", order: "0" },
  };
  const saved = parsePurchaseApprovalSettings({ ...view, limits });
  assert.deepEqual(
    purchaseApprovalInput(saved, purchaseApprovalDraft(saved))?.limits,
    limits,
  );
  assert.throws(() =>
    parsePurchaseApprovalSettings({
      ...view,
      limits: { manager: { request: "-1", order: "0" } },
    }),
  );
});
