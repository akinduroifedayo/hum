import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  approvePreview,
  can,
  defaultPrioritySetting,
  nextRequest,
  parseTriageDecision,
  requestCommandAction,
  roles,
  type SiteRequest,
  siteRequestOf,
  titleFromRequest,
  triageFields,
  triageProblem,
  triageQueue,
} from "../src/index.ts";

const WO = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const LOC = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

function request(
  id: string,
  created_at: string,
  extra: Partial<SiteRequest> = {},
): SiteRequest {
  return {
    id,
    site_id: null,
    asset_id: null,
    location_id: LOC,
    description: "Squealing",
    state: "sent",
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: null,
    decided_by_name: null,
    created_at,
    created_by: null,
    photos: [],
    ...extra,
  };
}

describe("triage decisions (#168)", () => {
  it("only a Planner triages", () => {
    for (const kind of ["approve", "merge", "reject"] as const)
      assert.deepEqual(
        roles.filter((r) => can(r, requestCommandAction[kind])),
        ["Planner"],
      );
  });

  it("reads exactly one decision from the wire", () => {
    assert.deepEqual(
      parseTriageDecision({
        kind: "approve",
        work_order_id: WO.toUpperCase(),
        title: "Bearing",
        work_type: "corrective",
        urgency: "high",
      }),
      {
        kind: "approve",
        work_order_id: WO,
        title: "Bearing",
        work_type: "corrective",
        urgency: "high",
      },
    );
    assert.deepEqual(
      parseTriageDecision({ kind: "merge", work_order_id: WO }),
      {
        kind: "merge",
        work_order_id: WO,
      },
    );
    assert.deepEqual(parseTriageDecision({ kind: "reject", reason: " x " }), {
      kind: "reject",
      reason: " x ",
    });
    for (const bad of [
      null,
      {
        kind: "approve",
        work_order_id: WO,
        title: "T",
        work_type: "x",
        urgency: "high",
      },
      {
        kind: "approve",
        work_order_id: WO,
        title: "T",
        work_type: "corrective",
      },
      { kind: "merge", work_order_id: "nope" },
      { kind: "merge", work_order_id: WO, extra: 1 },
      { kind: "reject" },
      { kind: "settle", reason: "x" },
    ])
      assert.equal(parseTriageDecision(bad), null, JSON.stringify(bad));
  });

  it("names the text a decision is missing, and sends it trimmed", () => {
    assert.deepEqual(triageProblem({ kind: "reject", reason: "  " }), {
      field: "reason",
      problem: "blank",
    });
    assert.deepEqual(
      triageProblem({ kind: "reject", reason: "x".repeat(501) }),
      { field: "reason", problem: "too_long" },
    );
    assert.deepEqual(
      triageProblem({
        kind: "approve",
        work_order_id: WO,
        title: " ",
        work_type: "corrective",
        urgency: "low",
      }),
      { field: "title", problem: "blank" },
    );
    assert.equal(triageProblem({ kind: "merge", work_order_id: WO }), null);
    assert.deepEqual(
      triageFields({ kind: "reject", reason: " Already fixed " }),
      {
        kind: "reject",
        reason: "Already fixed",
      },
    );
  });
});

describe("the triage queue", () => {
  const now = new Date("2026-12-03T07:46:00Z");
  const requests = [
    request("c", "2026-12-03T07:38:00Z"),
    request("a", "2026-12-02T09:00:00Z"),
    request("b", "2026-12-03T07:30:00Z"),
    request("d", "2026-12-03T06:00:00Z", {
      state: "approved",
      work_order_id: WO,
      decided_at: "2026-12-03T06:10:00Z",
    }),
    request("e", "2026-12-02T06:00:00Z", {
      state: "rejected",
      reject_reason: "Already fixed",
      decided_at: "2026-12-02T06:10:00Z",
    }),
  ];

  it("holds waiting requests oldest first, before today and today by the site's day", () => {
    const queue = triageQueue(requests, now, "UTC");
    assert.deepEqual(
      queue.waiting.map((r) => r.id),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      queue.before.map((r) => r.id),
      ["a"],
    );
    assert.deepEqual(
      queue.today.map((r) => r.id),
      ["b", "c"],
    );
    assert.deepEqual(queue.decidedToday, {
      approved: 1,
      merged: 0,
      rejected: 0,
    });
    // In Los Angeles it is still 2 Dec, so every waiting request is today's.
    assert.deepEqual(
      triageQueue(requests, now, "America/Los_Angeles").before,
      [],
    );
  });

  it("opens the next request in the same order after a decision", () => {
    const waiting = triageQueue(requests, now, "UTC").waiting;
    assert.equal(nextRequest(waiting, "a")?.id, "b");
    assert.equal(nextRequest(waiting, "c")?.id, "b");
    assert.equal(nextRequest([waiting[0] as SiteRequest], "a"), null);
  });
});

describe("approving", () => {
  it("previews the priority and finish by Hum will give", () => {
    const crit = { safety: 5, production: 5, quality: 1, repairCost: 1 };
    const preview = approvePreview(
      defaultPrioritySetting,
      crit,
      "high",
      new Date("2026-12-03T07:46:00Z"),
    );
    assert.equal(preview.priority, 1);
    assert.equal(preview.finish_by, "2026-12-03T11:46:00.000Z");
    assert.equal(
      approvePreview(defaultPrioritySetting, null, "normal", new Date()).level,
      "C",
    );
  });

  it("prefills the title from the request's first sentence", () => {
    assert.equal(
      titleFromRequest(
        "Squealing from the drive end since the changeover. Housing is hot.",
      ),
      "Squealing from the drive end since the changeover.",
    );
    assert.equal([...titleFromRequest("x".repeat(300))].length, 80);
  });

  it("reads a pulled request row and the API's", () => {
    const row = siteRequestOf({
      id: "6F1C2D3E-4A5B-4C6D-8E7F-0A1B2C3D4E50",
      site_id: LOC,
      asset_id: null,
      location_id: LOC,
      description: "Leak",
      state: "merged",
      work_order_id: WO,
      decided_at: "2026-12-03T07:44:00Z",
      decided_by: "p1",
      decided_by_name: "Lena Okafor",
      created_at: "2026-12-03T07:30:00Z",
      created_by: "request:abc",
    });
    assert.equal(row?.id, "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e50");
    assert.equal(row?.decided_by_name, "Lena Okafor");
    assert.equal(row?.created_by, null);
    assert.deepEqual(row?.photos, []);
    assert.equal(siteRequestOf({ id: "x" }), null);
  });

  it("keeps a request's email state and nothing that looks like an address (#288)", () => {
    const base = {
      id: "6F1C2D3E-4A5B-4C6D-8E7F-0A1B2C3D4E50",
      location_id: LOC,
      description: "Leak",
      state: "sent",
      created_at: "2026-12-03T07:30:00Z",
    };
    assert.equal(
      siteRequestOf({ ...base, email_updates: "stopped" })?.email_updates,
      "stopped",
    );
    const odd = siteRequestOf({
      ...base,
      email_updates: "ana@example.com",
      address: "ana@example.com",
    });
    assert.equal(odd && "email_updates" in odd, false);
    assert.equal(odd && "address" in odd, false);
  });
});
