import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ImportedWork,
  knownSince,
  oldClosedDay,
  siteDayTime,
  type WorkOrder,
  type WorkOrderDetail,
} from "@hum/session";
import {
  closedText,
  finishText,
  hasFinish,
  importedView,
  raisedText,
} from "../src/imported-work-model.ts";
import { lastOrderOn } from "../src/record-page-model.ts";
import { historyOn } from "../src/triage-model.ts";

const ZONE = "America/Chicago";
const GOT = "2026-12-20T15:00:00.000Z";
const old = (over: Partial<ImportedWork> = {}): ImportedWork => ({
  source_id: "OLD-778",
  created_on: null,
  due: null,
  started_on: null,
  completed_on: null,
  closed_on: null,
  closed_there: true,
  ...over,
});
const order = (id: string, imported?: ImportedWork, since = GOT) =>
  ({
    id,
    asset_id: "fan",
    status: "closed",
    status_since: since,
    created_at: GOT,
    ...(imported && { imported }),
  }) as WorkOrder;

describe("imported work on the web (#1489)", () => {
  it("gives the old system's days, and never the time Hum got it", () => {
    const dated = order("a", old({ closed_on: "2024-05-03" }));
    const bare = order("b", old());
    const back = order("c", old({ closed_there: false }));
    const own = order("d");
    const closed = (w: WorkOrder) => closedText(w, ZONE, siteDayTime);
    const raised = (w: WorkOrder) => raisedText(w, ZONE, siteDayTime);
    assert.equal(closed(dated), "Fri 3 May 2024");
    assert.equal(closed(bare), "No closing date");
    assert.equal(closed(back), "Sun 20 Dec, 09:00");
    assert.equal(closed(own), "Sun 20 Dec, 09:00");
    assert.equal(raised(bare), "Not in the file");
    assert.equal(raised(own), "Sun 20 Dec, 09:00");
    assert.deepEqual([dated, own].map(hasFinish), [false, true]);
    const due = order("e", old({ due: "2024-05-01" }));
    assert.equal(finishText(due, ZONE, siteDayTime), "Wed 1 May 2024");
    assert.equal(finishText(bare, ZONE, siteDayTime), "Not in the file");
    assert.ok(hasFinish({ ...due, status: "approved" }));
  });

  it("keeps completion separate from closure without losing its place in history", () => {
    const completed = order(
      "H2",
      old({ completed_on: "2024-05-04" }),
      "2024-05-04T05:00:00Z",
    );
    const both = order(
      "H1",
      old({ completed_on: "2024-05-02", closed_on: "2024-05-03" }),
    );
    assert.equal(closedText(both, ZONE), "Fri 3 May 2024");
    assert.equal(closedText(completed, ZONE), "Completed Sat 4 May 2024");
    assert.equal(oldClosedDay(completed), null);
    assert.equal(knownSince(completed), completed.status_since);
    assert.equal(knownSince(order("H3", old())), "");
    assert.deepEqual(importedView({ work_order: completed })?.rows.slice(-2), [
      { label: "Completed", value: "Sat 4 May 2024" },
      { label: "Closed", value: "Not in the file" },
    ]);
    const reopened = order(
      "back",
      old({ completed_on: "2024-05-04", closed_there: false }),
    );
    assert.equal(closedText(reopened, ZONE, siteDayTime), "Sun 20 Dec, 09:00");
  });

  it("counts it as recent, or as the machine's last work, only on a day it has", () => {
    const now = new Date("2026-12-26T12:00:00Z");
    const rows = [
      order("bare", old()),
      order("long ago", old({ created_on: "2024-05-01" })),
      order("lately", old({ created_on: "2026-12-01" })),
      order("own"),
    ];
    assert.deepEqual(
      historyOn(rows, "fan", now).map((w) => w.id),
      ["own", "lately"],
    );
    const earlier = order("earlier", undefined, "2023-01-01T00:00:00.000Z");
    const here = { id: "this", asset_id: "fan" };
    assert.equal(
      lastOrderOn([order("bare", old()), earlier], here)?.id,
      "earlier",
    );
  });

  it("lists what the file gave, says a missing closing day, and titles several lines", () => {
    const line = {
      problem: "Noise",
      cause: null,
      remedy: null,
      time_taken: "2 hrs approx",
      parts_used: null,
    };
    const detail = (lines: (typeof line)[]) =>
      ({
        work_order: order("a", old({ created_on: "2024-05-01" })),
        imported_history: {
          people: [
            { field: "assigned_to", name: "Sam Sample" },
            { field: "assigned_to", name: "Ada Example" },
          ],
          lines,
        },
      }) as unknown as WorkOrderDetail;
    const view = importedView(detail([line, line]));
    assert.deepEqual(
      view?.rows.map((row) => [row.label, row.value]),
      [
        ["Old number", "OLD-778"],
        ["Created", "Wed 1 May 2024"],
        ["Closed", "Not in the file"],
        ["Assigned to", "Sam Sample, Ada Example"],
      ],
    );
    assert.deepEqual(
      view?.lines.map((l) => [l.title, l.rows.map((r) => r.value)]),
      [
        ["Line 1 of 2", ["Noise", "2 hrs approx"]],
        ["Line 2 of 2", ["Noise", "2 hrs approx"]],
      ],
    );
    assert.equal(importedView(detail([line]))?.lines[0]?.title, null);
    assert.equal(
      importedView({ work_order: order("b") } as WorkOrderDetail),
      null,
    );
  });
});
