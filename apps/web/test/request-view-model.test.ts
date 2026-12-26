import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CommentView,
  type Session,
  type SitePerson,
  type SiteRequest,
  sampleSession,
  type WorkOrder,
  withRole,
} from "@hum/session";
import {
  carryOver,
  crewsWith,
  crumbLabel,
  emailOpenState,
  headNote,
  mentionTarget,
  photoCaption,
  placeLine,
  plannersHere,
  raisedLine,
  requestCard,
  requestHelper,
  requestRoute,
  requestViewState,
  sourceLine,
  stateLine,
  stillFailingLine,
} from "../src/request-view-model.ts";
import type { TriageAsset, TriagePlace } from "../src/triage-model.ts";

// DESIGN.md "Read-only request view (#706)": who reaches the page, what its
// sheet says, and which state it shows.

const ZONE = "America/Chicago";
const motor: TriageAsset = {
  id: "a1",
  name: "Drive Motor M-304",
  code: "M-304",
  location_id: "l1",
  criticality: null,
};
const line3: TriagePlace = { id: "l1", name: "Line 3", path: "Packaging Hall" };

function request(over: Partial<SiteRequest> = {}): SiteRequest {
  return {
    id: "r1",
    site_id: "s1",
    asset_id: "a1",
    location_id: "l1",
    description: "Motor is humming loudly and smells hot",
    state: "sent",
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: null,
    decided_by_name: null,
    created_at: "2026-12-03T13:38:00.000Z",
    created_by: null,
    photos: [],
    ...over,
  };
}

function order(over: Partial<WorkOrder>): WorkOrder {
  return {
    id: "w1",
    code: "WO-1053",
    title: "Replace motor bearings",
    status: "approved",
    asset_id: "a1",
    location_id: "l1",
    priority: 2,
    created_at: "2026-12-01T10:00:00.000Z",
    ...over,
  } as WorkOrder;
}

function person(over: Partial<SitePerson>): SitePerson {
  return { id: "p", name: "Someone", roles: [], active: true, ...over };
}

const guest: Session = {
  ...sampleSession,
  rolesAt: { ...sampleSession.rolesAt, D02: [] },
  guest: { ends_on: "2026-12-31" },
};

describe("who reaches the read-only request page", () => {
  it("a Technician, a Viewer and an Admin read it", () => {
    for (const role of ["Technician", "Viewer", "Admin"] as const)
      assert.equal(requestRoute(withRole(sampleSession, role), true), "view");
  });

  it("a Planner keeps Request Triage for a site they triage", () => {
    assert.equal(
      requestRoute(withRole(sampleSession, "Planner"), true),
      "triage",
    );
  });

  it("a Planner reads it when the shell has no triage workbench", () => {
    assert.equal(
      requestRoute(withRole(sampleSession, "Planner"), false),
      "view",
    );
  });

  it("a Guest and a Requester are refused", () => {
    assert.equal(requestRoute(guest, true), "refused");
    assert.equal(
      requestRoute(withRole(sampleSession, "Requester"), true),
      "refused",
    );
  });

  it("a Viewer's head note says read only; a commenter's names who decides", () => {
    assert.equal(
      headNote(withRole(sampleSession, "Viewer")),
      "You can read this request.",
    );
    assert.equal(
      headNote(withRole(sampleSession, "Technician")),
      "You can read and comment. Planners decide requests.",
    );
  });
});

describe("the request sheet's lines", () => {
  const assets = new Map([[motor.id, motor]]);
  const places = new Map([[line3.id, line3]]);

  it("names the crumb by the asset, or by the place", () => {
    assert.equal(
      crumbLabel(request(), assets, places, ZONE),
      "Request · Drive Motor M-304 · 07:38",
    );
    assert.equal(
      crumbLabel(request({ asset_id: null }), assets, places, ZONE),
      "Request · Line 3 · 07:38",
    );
  });

  it("says where it came from and whether the sender was signed in", () => {
    assert.equal(
      sourceLine(request(), assets, places),
      "From the QR label on M-304 · no account",
    );
    assert.equal(
      sourceLine(request({ created_by: "p9" }), assets, places),
      "From the QR label on M-304 · signed in",
    );
    assert.equal(
      sourceLine(
        request({ asset_id: null, created_by: "request:r1" }),
        assets,
        places,
      ),
      "From the QR label on Line 3 · no account",
    );
  });

  it("says when an agent or integration raised it, and who confirmed it (#1475)", () => {
    const by = {
      agent_id: "g1",
      agent_name: "Line Watch",
      kind: "integration" as const,
      confirmed_by_name: "Lena Okafor",
      edited: false,
    };
    const line = (over: Partial<typeof by> | { confirmed_by_name: null }) =>
      raisedLine({ ...by, ...over }, "2026-12-03T13:38:00.000Z", ZONE);
    assert.equal(line({}), "Thu 3 Dec, 07:38 · confirmed by Lena Okafor");
    assert.equal(
      line({ edited: true }),
      "Thu 3 Dec, 07:38 · edited and confirmed by Lena Okafor",
    );
    assert.equal(line({ confirmed_by_name: null }), "Thu 3 Dec, 07:38");
  });

  it("says how old a request shown offline is, decided or not, and how long one has waited", () => {
    const now = new Date("2026-12-03T13:46:00.000Z");
    const at = "2026-12-03T13:44:00.000Z";
    const line = (
      state: SiteRequest["state"],
      staleSince: string | null = null,
    ) => stateLine(request({ state }), staleSince, now, ZONE);
    for (const state of ["sent", "approved", "merged", "rejected"] as const)
      assert.equal(line(state, at), "Last updated 07:44", state);
    assert.match(line("sent") ?? "", /07:38.*8 min ago/);
    assert.equal(line("approved"), null);
  });

  it("captions photos only when one can open, click or tap", () => {
    const waiting = { id: "m1", verified_at: null };
    const ready = { id: "m2", verified_at: "2026-12-03T13:39:00.000Z" };
    assert.equal(photoCaption([], false), null);
    assert.equal(photoCaption([waiting], false), null);
    assert.equal(
      photoCaption([ready], false),
      "1 photo · click to open full size",
    );
    assert.equal(
      photoCaption([ready, waiting], true),
      "2 photos · tap to open full size",
    );
  });

  it("lists the site's active planners, never guests or ended access", () => {
    assert.deepEqual(
      plannersHere([
        person({ id: "1", name: "Priya Nair", roles: ["Planner"] }),
        person({ id: "2", name: "Marco Vélez", roles: ["Technician"] }),
        person({
          id: "3",
          name: "Ended Planner",
          roles: ["Planner"],
          active: false,
        }),
        person({ id: "4", name: "Contractor", guest: true }),
        person({
          id: "5",
          name: "Oluwaseun Adeyemi-Whitaker",
          roles: ["Planner", "Admin"],
        }),
      ]),
      ["Priya Nair", "Oluwaseun Adeyemi-Whitaker"],
    );
  });
});

describe("Where it stands and Where it went", () => {
  const assets = new Map([[motor.id, motor]]);
  const places = new Map([[line3.id, line3]]);
  const openOnMotor = order({ id: "w2", code: "WO-1042", priority: 1 });
  const closedOnMotor = order({ id: "w3", code: "WO-0900", status: "closed" });
  const onPlace = order({ id: "w4", code: "WO-1100", asset_id: null });
  const orders = [openOnMotor, closedOnMotor, onPlace];

  it("a sent request names the next step and the asset's open work", () => {
    const card = requestCard(request(), orders, assets, places);
    assert.equal(card.kind, "stands");
    if (card.kind !== "stands") return;
    assert.equal(card.place, "Drive Motor M-304");
    assert.deepEqual(
      card.open.map((w) => w.code),
      ["WO-1042"],
    );
  });

  it("a place request's open work is the place's own, not its assets'", () => {
    const card = requestCard(
      request({ asset_id: null }),
      orders,
      assets,
      places,
    );
    assert.equal(card.kind, "stands");
    if (card.kind !== "stands") return;
    assert.equal(card.place, "Line 3");
    assert.deepEqual(
      card.open.map((w) => w.code),
      ["WO-1100"],
    );
  });

  it("an approved request points at its work order and the rest of the open work", () => {
    const into = order({ id: "w1", code: "WO-1053" });
    const card = requestCard(
      request({ state: "approved", work_order_id: "w1" }),
      [into, ...orders],
      assets,
      places,
    );
    assert.equal(card.kind, "went");
    if (card.kind !== "went") return;
    assert.equal(card.order?.id, "w1");
    assert.equal(card.code, "WO-1053");
    assert.deepEqual(
      card.also.map((w) => w.code),
      ["WO-1042"],
    );
  });

  it("a work order the reader can't see stays as its id's text and opens nothing", () => {
    const card = requestCard(
      request({ state: "merged", work_order_id: "gone" }),
      orders,
      assets,
      places,
    );
    assert.equal(card.kind, "went");
    if (card.kind !== "went") return;
    assert.equal(card.order, null);
  });

  it("a rejected request shows the reason the requester sees", () => {
    const card = requestCard(
      request({ state: "rejected", reject_reason: "Already fixed on WO-1042" }),
      orders,
      assets,
      places,
    );
    assert.deepEqual(card, {
      kind: "rejected",
      reason: "Already fixed on WO-1042",
    });
  });

  it("the carry-over sentence names only what the work order shows", () => {
    const one = [{ id: "m1", verified_at: null }];
    const two = [...one, { id: "m2", verified_at: null }];
    assert.equal(
      carryOver(one, true),
      "The request’s photo and comments are on it too.",
    );
    assert.equal(
      carryOver(two, true),
      "The request’s photos and comments are on it too.",
    );
    assert.equal(carryOver([], true), "The request’s comments are on it too.");
    assert.equal(carryOver(one, false), "The request’s photo is on it too.");
    assert.equal(carryOver(two, false), "The request’s photos are on it too.");
    assert.equal(carryOver([], false), null);
  });

  it("the composer helper names the receiving work order once decided into one", () => {
    assert.equal(
      requestHelper(request(), null, "M-304"),
      "Everyone who can read this request sees it. The requester doesn’t.",
    );
    assert.equal(
      requestHelper(request({ state: "approved" }), "WO-1053", "M-304"),
      "Comments here also show on WO-1053, under From request · M-304. The requester doesn’t see them.",
    );
    assert.equal(
      requestHelper(request({ state: "rejected" }), null, "M-304"),
      "Everyone who can read this request sees it. The requester doesn’t.",
    );
  });
});

describe("landing on a mention", () => {
  const comment = (over: Partial<CommentView>): CommentView =>
    ({
      id: "c1",
      author: { id: "dana", name: "Dana Reyes", role: "Supervisor" },
      body: "@Marco Vélez can you look?",
      mentions: [{ kind: "person", id: "marco", label: "Marco Vélez", at: 0 }],
      withdrawn: null,
      ...over,
    }) as CommentView;

  it("lands on a live comment that mentions the reader or their crew", () => {
    assert.equal(mentionTarget([comment({})], "c1", "marco", [])?.id, "c1");
    assert.equal(
      mentionTarget(
        [
          comment({
            mentions: [{ kind: "crew", id: "crew-a", label: "Crew A", at: 0 }],
          }),
        ],
        "c1",
        "marco",
        ["crew-a"],
      )?.id,
      "c1",
    );
  });

  it("never lands on a withdrawn comment, one that no longer mentions them, or none", () => {
    assert.equal(
      mentionTarget(
        [comment({ withdrawn: { name: "Dana Reyes", at: "x" } } as never)],
        "c1",
        "marco",
        [],
      ),
      null,
    );
    assert.equal(
      mentionTarget([comment({ mentions: [] })], "c1", "marco", []),
      null,
    );
    assert.equal(mentionTarget([comment({})], "c2", "marco", []), null);
    assert.equal(mentionTarget([comment({})], null, "marco", []), null);
  });
});

describe("which state the page shows", () => {
  const shown = request();

  it("loads, then shows the request", () => {
    assert.deepEqual(
      requestViewState({
        list: null,
        failure: null,
        online: true,
        requestId: "r1",
      }),
      { kind: "loading" },
    );
    assert.deepEqual(
      requestViewState({
        list: { requests: [shown], at: "t" },
        failure: null,
        online: true,
        requestId: "r1",
      }),
      { kind: "shown", request: shown, at: "t", stale: false },
    );
  });

  it("an unknown request, another site's and a refused list all look the same", () => {
    for (const input of [
      { list: { requests: [shown], at: "t" }, failure: null, requestId: "r9" },
      { list: null, failure: { error: "not_found" }, requestId: "r1" },
      { list: null, failure: { error: "role_refused" }, requestId: "r1" },
      { list: { requests: [shown], at: "t" }, failure: null, requestId: null },
    ] as const)
      assert.deepEqual(requestViewState({ ...input, online: true }), {
        kind: "refused",
      });
  });

  it("no connection with nothing loaded waits for it; with the request shown, keeps it", () => {
    assert.deepEqual(
      requestViewState({
        list: null,
        failure: { error: "no_connection" },
        online: false,
        requestId: "r1",
      }),
      { kind: "offline" },
    );
    assert.deepEqual(
      requestViewState({
        list: { requests: [shown], at: "t" },
        failure: { error: "no_connection" },
        online: false,
        requestId: "r1",
      }),
      { kind: "shown", request: shown, at: "t", stale: true },
    );
  });

  it("any other failure online is the load error", () => {
    assert.deepEqual(
      requestViewState({
        list: null,
        failure: { error: "server_error", status: 500 },
        online: true,
        requestId: "r1",
      }),
      { kind: "failed", kept: null },
    );
  });

  it("a failed refresh online shows only the load error; the request is kept for its draft", () => {
    assert.deepEqual(
      requestViewState({
        list: { requests: [shown], at: "t" },
        failure: { error: "server_error", status: 500 },
        online: true,
        requestId: "r1",
      }),
      { kind: "failed", kept: { request: shown, at: "t" } },
    );
  });
});

describe("an email link's notification that didn't come back", () => {
  it("points to nothing, or to what the person may not read: S5", () => {
    assert.equal(emailOpenState({ error: "not_found" }), "refused");
    assert.equal(emailOpenState({ error: "no_inbox" }), "refused");
  });

  it("no connection waits for it; anything else offers Try again", () => {
    assert.equal(emailOpenState({ error: "no_connection" }), "offline");
    assert.equal(emailOpenState({ error: "server_error" }), "failed");
    assert.equal(emailOpenState({ error: "bad_request" }), "failed");
  });
});

describe("the place line", () => {
  const deep: TriagePlace = {
    id: "l9",
    name: "Filler 2",
    path: "North Plant › Packaging Hall › Line 3 › Packing",
  };
  const places = new Map([
    [line3.id, line3],
    [deep.id, deep],
  ]);

  it("names the place, then the places it sits in", () => {
    assert.equal(placeLine("l1", places), "Line 3 · Packaging Hall");
  });

  it("cuts a deep path in the middle and keeps the top", () => {
    assert.equal(
      placeLine("l9", places),
      "Filler 2 · Packing · … · North Plant",
    );
  });

  it("shows a dash for a place Hum doesn't know", () => {
    assert.equal(placeLine("nope", places), "—");
  });
});

describe("loads that keep failing", () => {
  it("adds #147's line from the third failure in a row", () => {
    assert.equal(stillFailingLine(2, false), null);
    assert.match(stillFailingLine(3, false) ?? "", /status bar/);
  });

  it("names no status bar in the narrow layout, which has none", () => {
    assert.equal(
      stillFailingLine(4, true),
      "Still not loading. Tell your admin.",
    );
  });
});

describe("the crews a mention can name", () => {
  it("lists the crews the reader is in", () => {
    assert.deepEqual(
      crewsWith(
        [
          { id: "c1", member_ids: ["p1", "p2"] },
          { id: "c2", member_ids: ["p3"] },
        ],
        "p1",
      ),
      ["c1"],
    );
  });
});
