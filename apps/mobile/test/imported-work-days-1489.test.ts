import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assetWork,
  type ImportedWork,
  importedWorkOf,
  type WorkOrderEvent,
} from "@hum/session";
import { lockedWhen } from "../src/work-orders/imported-days.ts";
import {
  historyLine,
  moveMetaOf,
  statusLine,
  stepRows,
} from "../src/work-orders/model.ts";
import { recordFactsOf } from "../src/work-orders/record-view.ts";
import type { WorkOrderNode } from "../src/work-orders/store.ts";

// Work an import brought in, as a phone at D02 dates it (#1489). Hum got all
// three at 09:00 there on 26 December, which no page may give as their day.

const ZONE = "America/Chicago";
const GOT = "2026-12-26T15:00:00.000Z";

const order = (
  id: string,
  title: string,
  more: Partial<WorkOrderNode> = {},
): WorkOrderNode =>
  ({
    id,
    code: `WO-${id}`,
    title,
    asset_id: "m-304",
    status: "closed",
    status_since: GOT,
    created_at: GOT,
    finish_by: "2026-12-30T15:00:00.000Z",
    priority: 3,
    work_type: "corrective",
    lead_id: null,
    crew_id: null,
    assignee_ids: [],
    unplanned: false,
    ...more,
  }) as unknown as WorkOrderNode;
const old = (days: Partial<ImportedWork> = {}) =>
  importedWorkOf({ closed_there: true, ...days }) as ImportedWork;
const event = (
  to_status: WorkOrderEvent["to_status"],
  kind: WorkOrderEvent["kind"] = "created",
  at = GOT,
) =>
  ({
    id: `${kind}-${at}`,
    kind,
    from_status: kind === "cancelled" ? "approved" : null,
    to_status,
    made_at: at,
    created_at: at,
    made_offline: false,
    actor_name: "Priya Nair",
    role: "Planner",
  }) as unknown as WorkOrderEvent;

const H1 = order("1", "Replace coupling", {
  // Hum sorts it by the file's day, from midnight at the site.
  status_since: "2024-05-03T05:00:00.000Z",
  imported: old({ completed_on: "2024-05-02", closed_on: "2024-05-03" }),
});
const H2 = order("2", "Inspect coupling", {
  status_since: "2024-05-04T05:00:00.000Z",
  imported: old({ completed_on: "2024-05-04" }),
});
const H3 = order("3", "Adjust coupling", { imported: old() });
const native = order("4", "Grease bearing", {
  status_since: "2026-12-05T13:51:00.000Z",
});
const got = [event("closed")];

const fact = (id: string, o: WorkOrderNode, events = got) =>
  recordFactsOf({
    order: o,
    events,
    timeZone: ZONE,
    now: Date.parse(GOT),
    where: null,
    plan: {} as Parameters<typeof recordFactsOf>[0]["plan"],
    route: true,
    typeLine: "Corrective",
    breakIn: false,
    actions: [],
    currency: "USD",
  }).find((f) => f.id === id)?.text;

describe("imported work's days on the phone (#1489)", () => {
  it("dates the status by the file's closing day, and never says it closed the day it was completed", () => {
    assert.deepEqual(
      [H1, H2, H3, native].map((o) => fact("since", o)),
      [
        "Closed since Fri 3 May 2024 · locked",
        "Closed · Completed Sat 4 May 2024 · locked",
        "Closed · No closing date · locked",
        "Closed since Sat 5 Dec, 07:51 · locked",
      ],
    );
  });

  it("dates each step by the file, and says which it lacks", () => {
    const none = "Not in the file";
    const dates = (o: WorkOrderNode) =>
      stepRows(o.status, got, ZONE, o.imported).map((s) => s.date);
    assert.deepEqual(dates(H1), [
      none,
      none,
      none,
      none,
      "Thu 2 May 2024",
      "Fri 3 May 2024",
    ]);
    assert.deepEqual(dates(H2).slice(4), ["Sat 4 May 2024", none]);
    assert.deepEqual(dates(H3), Array(6).fill(none));
    assert.deepEqual(dates(native).slice(4), ["–", "26 Dec 09:00"]);
  });

  it("dates an asset's history the same way, with work of no known day last", () => {
    const { history } = assetWork([H3, H2, native, H1], new Set(["m-304"]));
    assert.deepEqual(
      history.map((o) => [o.title, lockedWhen(o, ZONE)]),
      [
        ["Grease bearing", "5 Dec 2026, 07:51"],
        ["Inspect coupling", "Completed Sat 4 May 2024"],
        ["Replace coupling", "Fri 3 May 2024"],
        ["Adjust coupling", "No closing date"],
      ],
    );
  });

  it("gives no time of day over the sheet that reopens it", () => {
    assert.deepEqual(
      [H1, H2, H3, native].map((o) => moveMetaOf(o, ZONE)),
      [
        "WO-1 · Closed since Fri 3 May 2024",
        "WO-2 · Closed · Completed Sat 4 May 2024",
        "WO-3 · Closed · No closing date",
        "WO-4 · Closed since 07:51",
      ],
    );
  });

  it("shows only the file's own due day once the work is finished", () => {
    assert.equal(fact("finish", H3), undefined);
    const due = order("5", "Swap guard", {
      imported: old({ due: "2024-05-01" }),
    });
    assert.equal(fact("finish", due), "Finish by Wed 1 May 2024");
    assert.equal(fact("finish", native), "Finish by Wed 30 Dec, 09:00");
  });

  it("goes by Hum's own moment once cancelled or reopened there", () => {
    const at = "2026-12-28T16:30:00.000Z";
    const open = importedWorkOf({ created_on: "2024-11-04" }) ?? undefined;
    const cancelled = order("6", "Replace cable", {
      status: "cancelled",
      status_since: at,
      imported: open,
    });
    const events = [event("approved"), event("cancelled", "cancelled", at)];
    assert.equal(lockedWhen(cancelled, ZONE), "28 Dec 2026, 10:30");
    assert.equal(
      statusLine(cancelled, events, ZONE),
      "Mon 28 Dec, 10:30 by Priya Nair, Planner",
    );
    assert.equal(
      historyLine(events, ZONE, open),
      "To plan Mon 4 Nov 2024 · Cancelled 28 Dec 10:30",
    );
    assert.equal(
      historyLine(events, ZONE),
      "To plan 26 Dec 09:00 · Cancelled 28 Dec 10:30",
    );
    const reopened = order("7", "Replace coupling", {
      status: "in_progress",
      status_since: at,
      imported: old({ closed_on: "2024-05-03", closed_there: false }),
    });
    assert.equal(
      fact("since", reopened, [...got, event("in_progress", "reopened", at)]),
      "In progress since Mon 28 Dec, 10:30",
    );
  });
});
