import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  can,
  mayHere,
  newAssetDowntimeOf,
  openRoleEdit,
  openStopDraft,
  parseDowntimeCommand,
  readStopDraft,
  restartedAt,
  roleEditChange,
  type Session,
  stopGrantOffered,
  stopLasted,
  stopLine,
  stopRecordTime,
  stopSpan,
  stopStart,
} from "../src/index.ts";

const ZONE = "America/Chicago";
const stop = {
  stopped_at: "2026-12-03T14:05:20.000Z",
  restarted_at: "2026-12-03T14:25:40.000Z",
};
const unsure = { ...stop, start_uncertain: true };

describe("how a stop reads", () => {
  it("gives the day, both times and how long it lasted", () => {
    assert.equal(stopStart(stop, ZONE), "Thu 3 Dec, 08:05");
    assert.equal(stopSpan(stop, ZONE), "Thu 3 Dec, 08:05 to 08:25");
    assert.equal(stopLasted(stop, 0), "20 min");
    assert.equal(
      stopSpan({ ...stop, restarted_at: "2026-12-04T15:25:40.000Z" }, ZONE),
      "Thu 3 Dec, 08:05 to Fri 4 Dec, 09:25",
    );
    const running = { ...stop, restarted_at: null };
    assert.equal(
      stopLasted(running, Date.parse("2026-12-03T15:25:20.000Z")),
      "1 h 20 min so far",
    );
    assert.deepEqual(stopLine(running, ZONE), {
      shown: "Stopped 3 Dec 08:05 · Restarted –",
      spoken: "Stopped 3 Dec 08:05 · Restarted not yet",
    });
  });

  it("never gives a start nobody was sure of as exact", () => {
    const at = "3 Dec 2026, 08:05";
    for (const said of [
      stopStart(unsure, ZONE),
      stopSpan(unsure, ZONE),
      stopSpan({ ...unsure, restarted_at: null }, ZONE),
      stopLine(unsure, ZONE).shown,
      stopRecordTime([unsure], unsure.stopped_at, at),
    ])
      assert.match(said, /before/i);
    assert.equal(stopLasted(unsure, 0), "At least 20 min");
    // The restart, or a period's own edge, is as exact as ever.
    assert.equal(stopRecordTime([unsure], stop.restarted_at, at), at);
    assert.equal(stopRecordTime([stop], stop.stopped_at, at), at);
  });
});

describe("the form", () => {
  it("keeps the exact moment behind a clock nobody changed", () => {
    const now = "2026-12-03T14:05:20.000Z";
    const draft = openStopDraft({ stopped_at: now, restarted_at: null }, ZONE);
    assert.deepEqual(draft, {
      stopDay: "2026-12-03",
      stopTime: "08:05",
      uncertain: false,
      restartDay: "",
      restartTime: "",
      planned: "unknown",
    });
    assert.deepEqual(
      readStopDraft(draft, ZONE, {
        stopped_at: now,
        restarted_at: null,
      }),
      {
        stopped_at: now,
        restarted_at: null,
        planned: "unknown",
        start_uncertain: false,
      },
    );
    const later = "2026-12-03T14:05:50.000Z";
    assert.equal(
      readStopDraft(restartedAt(draft, later, ZONE), ZONE, {
        stopped_at: now,
        restarted_at: later,
      })?.restarted_at,
      later,
    );
  });

  it("puts a restart with no day on the day it stopped, and refuses an earlier one", () => {
    const draft = {
      ...openStopDraft({ ...stop, restarted_at: null }, ZONE),
      restartTime: "9:10",
      planned: "planned" as const,
      uncertain: true,
    };
    assert.deepEqual(
      readStopDraft(draft, ZONE, { ...stop, restarted_at: null }),
      {
        stopped_at: stop.stopped_at,
        restarted_at: "2026-12-03T15:10:00.000Z",
        planned: "planned",
        start_uncertain: true,
      },
    );
    for (const wrong of [
      { restartTime: "07:00" },
      { restartTime: "soon" },
      { restartTime: "", restartDay: "2026-12-03" },
      { stopTime: "" },
    ])
      assert.equal(readStopDraft({ ...draft, ...wrong }, ZONE, stop), null);
  });
});

describe("who may record a stop without a work order", () => {
  const session = (over: Partial<Session>): Session => ({
    person: { name: "Owen Price", initials: "OP" },
    sites: [],
    rolesAt: { "02": ["Viewer"], "03": ["Viewer"] },
    currentSiteCode: "02",
    companyRole: null,
    ...over,
  });
  const may = (over: Partial<Session> = {}) =>
    mayHere(session(over), "recordStopWithoutWorkOrder");

  it("is off until given, and holds at one site for a role that reads it", () => {
    assert.equal(may(), false);
    assert.equal(may({ recordsStopsAt: ["02"] }), true);
    assert.equal(may({ recordsStopsAt: ["03"] }), false);
    assert.equal(
      may({ recordsStopsAt: ["02"], rolesAt: { "02": ["Requester"] } }),
      false,
    );
    assert.equal(may({ recordsStopsAt: ["02"], rolesAt: { "02": [] } }), false);
    assert.equal(can("Admin", "recordStopWithoutWorkOrder"), false);
  });

  it("is offered beside a role, and sent only when it changed", () => {
    assert.equal(stopGrantOffered(["Viewer"], null), true);
    assert.equal(stopGrantOffered([], "Manager"), true);
    assert.equal(stopGrantOffered(["Requester"], null), false);
    assert.equal(stopGrantOffered([], null), false);
    const edit = openRoleEdit(
      {
        company_role: null,
        sites: [
          { id: "s", code: "02", name: "P", roles: ["Viewer"], may_edit: true },
        ],
      } as never,
      { scope: "site", site_id: "s" },
    );
    assert.ok(edit.scope === "site");
    assert.ok(!("may_record_stops" in roleEditChange(edit)));
    assert.equal(
      (
        roleEditChange({ ...edit, may_record_stops: true }) as {
          may_record_stops?: boolean;
        }
      ).may_record_stops,
      true,
    );
  });
});

describe("what a phone sends", () => {
  const asset_id = "6b5dfc33-3f84-4c4a-8f62-0a3c5a2f7a01";
  it("reads an older phone's stop as unknown and as entered", () => {
    assert.deepEqual(
      newAssetDowntimeOf({ asset_id, work_order_id: asset_id, ...stop }),
      {
        asset_id,
        work_order_id: asset_id,
        ...stop,
        planned: "unknown",
        start_uncertain: false,
      },
    );
    assert.equal(
      newAssetDowntimeOf({ asset_id, ...stop })?.work_order_id,
      null,
    );
    assert.equal(
      newAssetDowntimeOf({ asset_id, ...stop, planned: "maybe" }),
      null,
    );
    assert.equal(
      newAssetDowntimeOf({ asset_id, ...stop, work_order_id: "WO-1" }),
      null,
    );
  });

  it("unlinks only with a reason", () => {
    const unlink = { kind: "downtime_unlink", from_version: 2 };
    assert.equal(parseDowntimeCommand({ ...unlink, reason: " " }), null);
    assert.deepEqual(parseDowntimeCommand({ ...unlink, reason: " Wrong " }), {
      ...unlink,
      reason: "Wrong",
    });
  });
});
