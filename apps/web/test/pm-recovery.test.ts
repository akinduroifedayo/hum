import assert from "node:assert/strict";
import { it } from "node:test";
import type { PmRecoveryRow, PmRecoveryWindow } from "@hum/session";
import { createPmComplianceApi } from "../src/pm-compliance-api.ts";
import { pmRecoveryIcons } from "../src/pm-compliance-model.ts";
import {
  pmRecoveryMeta,
  pmRecoveryMissingText,
  pmRecoveryStatusText,
} from "../src/pm-recovery-copy.ts";

const dated: PmRecoveryWindow = {
  kind: "time",
  due_on: "2026-12-03",
  from: "2026-12-02",
  through: "2026-12-04",
};
const metered: PmRecoveryWindow = {
  kind: "meter",
  due: 1500,
  from: 1450,
  through: 1550,
  reading: 1460,
  unit: "hr",
};
const row = (over: Partial<PmRecoveryRow> = {}): PmRecoveryRow => ({
  pm: { id: "pm1", number: "PM-0121", name: "Inspect seals" },
  work_order: { id: "wo1", number: "WO-2391" },
  window: dated,
  status: "late",
  missing_reading: false,
  ...over,
});

it("says the state with the window edge that matters, as a date or a reading", () => {
  assert.deepEqual(
    (["late", "at_risk", "upcoming"] as const).map((status) =>
      pmRecoveryStatusText(row({ status })),
    ),
    [
      "Late · window closed 4 Dec 2026",
      "At risk · window closes 4 Dec 2026",
      "Upcoming · window opens 2 Dec 2026",
    ],
  );
  assert.deepEqual(
    (["late", "at_risk", "upcoming"] as const).map((status) =>
      pmRecoveryStatusText(row({ status, window: metered })),
    ),
    [
      "Late · window closed at 1,550 hr",
      "At risk · window closes at 1,550 hr",
      "Upcoming · window opens at 1,450 hr",
    ],
  );
});

it("shows the due date, or the due reading beside the last confirmed one", () => {
  assert.equal(pmRecoveryMeta(row()), "due 3 Dec 2026");
  assert.equal(
    pmRecoveryMeta(row({ window: metered })),
    "due at 1,500 hr · last confirmed 1,460 hr",
  );
});

it("flags a missing reading and never makes up a state or a date for it", () => {
  const unread = row({
    window: { ...metered, reading: null, unit: null },
    status: null,
    missing_reading: true,
  });
  assert.equal(
    pmRecoveryStatusText(unread),
    "Reading needed · window is 1,450 to 1,550",
  );
  assert.equal(pmRecoveryMeta(unread), "due at 1,500");
  assert.equal(
    pmRecoveryMissingText(unread),
    "This meter has no confirmed reading, so Hum can’t tell if the work is late.",
  );
  assert.equal(
    pmRecoveryMissingText(row({ missing_reading: true })),
    "The meter has no confirmed reading. This goes by the date alone.",
  );
  assert.equal(pmRecoveryMissingText(row()), null);
});

it("gives each state its own icon", () => {
  assert.equal(new Set(Object.values(pmRecoveryIcons)).size, 4);
});

it("asks for the open site's current list, with no range, and checks what comes back", async () => {
  const asked: string[] = [];
  let body: unknown = { today: "2026-12-12", rows: [row()] };
  const api = createPmComplianceApi(async (input) => {
    asked.push(String(input));
    return Response.json(body);
  });
  assert.deepEqual(await api.recovery("s1"), { ok: true, value: body });
  assert.deepEqual(asked, ["/api/sites/s1/pm-compliance/recovery"]);
  body = { today: "2026-12-12", rows: [{ ...row(), status: "overdue" }] };
  assert.equal((await api.recovery("s1")).ok, false);
});
