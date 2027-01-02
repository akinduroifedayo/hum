import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type ChecklistFinding,
  parseNotification,
  recheckDraft,
  recheckReview,
  recheckView,
  recheckWords,
} from "@hum/session";
import { recordTarget } from "../src/notifications-model.ts";

it("validates readings including zero, decimal comma and a nonblank waiver", () => {
  assert.equal(recheckDraft(false, " "), recheckWords.empty);
  assert.equal(recheckDraft(true, "  "), recheckWords.blank);
  assert.deepEqual(recheckDraft(false, "0"), { kind: "reading", reading: 0 });
  assert.deepEqual(recheckDraft(false, "2,4"), {
    kind: "reading",
    reading: 2.4,
  });
  assert.equal(recheckDraft(false, "3mm"), recheckWords.invalid);
  assert.deepEqual(recheckDraft(true, " New gauge "), {
    kind: "waiver",
    reason: "New gauge",
  });
});
it("keeps a cancelled repair distinct from no previous work and hides terminal actions", () => {
  const view = (f: Partial<ChecklistFinding>) =>
    recheckView(
      {
        status: "needs_action",
        open: true,
        rechecks: [],
        ...f,
      } as ChecklistFinding,
      { reading_min: null, reading_max: 11, reading_unit: "mm/s" },
      "UTC",
      () => null,
    );
  assert.equal(view({}).canRead, true);
  assert.equal(
    view({
      repairs: [
        {
          id: null,
          at: null,
          by: "",
          offline: false,
          finished: null,
          cancelled: null,
        },
      ],
    }).canRead,
    false,
  );
  assert.equal(
    view({ status: "linked", work_order_id: "work" }).canRead,
    false,
  );
  for (const status of ["verified", "waived"] as const)
    assert.equal(view({ status, open: false }).canRead, false);
});
it("points the alert and held reading at the original step", () => {
  const detail = recheckReview(
    { kind: "reading", reading: 6 },
    { step: "step", number: 3, unit: "bar" },
  );
  assert.equal(detail?.step, "step");
  assert.match(detail?.title ?? "", /6 bar/);
  const target = recordTarget(
    parseNotification({
      kind: "recheck_reopened",
      record_table: "work_order",
      record_id: "inspection",
      id: "event",
      site_id: "site",
      unread: true,
      update_count: 1,
      at: "2027-01-01T00:00:00Z",
      first_at: "2027-01-01T00:00:00Z",
      code: "WO-101",
      title: "Pump",
      what: {
        kind: "recheck_reopened",
        key: "session.notifications.what.recheckReopened",
        params: { step_id: "step" },
      },
    }),
  );
  assert.deepEqual(target, {
    kind: "work_order",
    id: "inspection",
    step: "step",
  });
});
