import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterRequests,
  parseMyRequests,
  type Role,
  requesterOnly,
  requestReadMarks,
  type Session,
} from "../src/index.ts";

const SITE = "10000000-0000-4000-8000-000000000001";
const AT = "2026-12-22T15:00:00.000Z";

const row = {
  id: "20000000-0000-4000-8000-000000000001",
  place: { kind: "asset", name: "Case Packer", code: "AST-0004" },
  label: "aAAAAAAAAAAAAAAAAAAAAAA",
  description: "Belt slipping",
  sent_at: AT,
  photos: [{ id: "30000000-0000-4000-8000-000000000001", verified: true }],
  messages: [
    { id: "message", body: "We look today", sent_at: AT, edited: false },
  ],
  decision: { state: "approved", decided_at: AT, work_order_status: "planned" },
  updates: ["decision", "message"],
};
const answer = (over: object = {}) => ({
  site_id: SITE,
  may_report: true,
  requests: [{ ...row, ...over }],
});

describe("a Requester's own requests (#1309)", () => {
  it("reads the conversation, decision and linked status, and drops anything internal", () => {
    const internal = {
      work_order_id: "40000000-0000-4000-8000-000000000001",
      decided_by_name: "Sam Quill",
    };
    assert.deepEqual(parseMyRequests(answer(internal), SITE), answer());
  });

  it("reads a decision whose work order is missing without inventing a status", () => {
    for (const state of ["approved", "merged"]) {
      const decision = { state, decided_at: AT, work_order_status: null };
      assert.deepEqual(
        parseMyRequests(answer({ decision }), SITE).requests[0]?.decision,
        decision,
      );
    }
    assert.throws(() =>
      parseMyRequests(
        answer({
          decision: {
            state: "approved",
            decided_at: AT,
            work_order_status: "lost",
          },
        }),
        SITE,
      ),
    );
  });

  it("refuses another site's answer", () => {
    assert.throws(() => parseMyRequests(answer(), "another-site"));
  });
});

describe("the unread filter", () => {
  const rows = ["c", "b", "a"].map((id) => ({ id }));
  const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id);

  it("keeps date order, and the request being read", () => {
    const unread = new Set(["a", "c"]);
    assert.deepEqual(ids(filterRequests(rows, "all", unread)), ["c", "b", "a"]);
    assert.deepEqual(ids(filterRequests(rows, "unread", unread)), ["c", "a"]);
    assert.deepEqual(ids(filterRequests(rows, "unread", new Set(["a"]), "b")), [
      "b",
      "a",
    ]);
    assert.deepEqual(filterRequests(rows, "unread", new Set()), []);
  });
});

describe("read marks", () => {
  it("belong to one account on one server, and a new update is unread", () => {
    const saved = new Map<string, string>();
    const marks = (server: string, person: string) =>
      requestReadMarks(
        {
          get: (key) => saved.get(key) ?? null,
          set: (key, value) => {
            saved.set(key, value);
          },
        },
        server,
        person,
      );
    const mine = marks("server", "person");
    assert.equal(mine.unread("request", []), false);
    assert.equal(mine.unread("request", ["decision"]), true);
    mine.markRead("request", ["decision"]);
    assert.equal(
      marks("server", "person").unread("request", ["decision"]),
      false,
    );
    assert.equal(mine.unread("request", ["decision", "message"]), true);
    assert.equal(
      marks("other-server", "person").unread("request", ["decision"]),
      true,
    );
    assert.equal(
      marks("server", "other-person").unread("request", ["decision"]),
      true,
    );
  });

  it("stay unread, without stopping the request from opening, when the device can't save", () => {
    const marks = requestReadMarks(
      {
        get: () => null,
        set: () => {
          throw new Error("disk full");
        },
      },
      "server",
      "person",
    );
    assert.doesNotThrow(() => marks.markRead("request", ["decision"]));
    assert.equal(marks.unread("request", ["decision"]), true);
  });
});

describe("who has My requests as their whole Home", () => {
  const session = (roles: Role[], guest?: Session["guest"]): Session => ({
    person: { name: "Rowan Pike", initials: "RP" },
    sites: [
      {
        id: SITE,
        code: "F01",
        name: "Sample Plant",
        time_zone: "America/Chicago",
        currency: "USD",
      },
    ],
    rolesAt: { F01: roles, F02: ["Requester"] },
    currentSiteCode: "F01",
    companyRole: null,
    ...(guest ? { guest } : {}),
  });

  it("is a Requester alone at the current site", () => {
    assert.equal(requesterOnly(session(["Requester"])), true);
    assert.equal(requesterOnly(session(["Requester", "Planner"])), false);
    assert.equal(requesterOnly(session(["Viewer"])), false);
    assert.equal(requesterOnly(session([])), false);
    assert.equal(
      requesterOnly(session(["Requester"], { ends_on: "2026-12-31" })),
      false,
    );
  });
});
