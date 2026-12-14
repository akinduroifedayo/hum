import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type IntervalProposalView,
  intervalNextDueLines,
  intervalShortRows,
  type Pm,
  type PmVersionEntry,
  type WorkOrder,
} from "@hum/session";
import { type PmIntervalWaiting, pmsApi } from "../src/pms/api.ts";
import {
  type Loaded,
  pmReadCache,
  type RemoteStatus,
  remoteView,
  versionRowLines,
} from "../src/pms/contents.ts";
import { pmCopy } from "../src/pms/copy.ts";
import {
  decideInterval,
  type IntervalMove,
  intervalCardView,
  intervalFoot,
  intervalKey,
  intervalNextDue,
  intervalRecordOptions,
  intervalRowLabel,
  keepDecided,
  rereadPm,
} from "../src/pms/interval-proposal.ts";
import { type PmAsset, pmEntries } from "../src/pms/model.ts";
import * as meter519 from "./pm-meter-519-samples.ts";

const SERVER = "https://hum.example.test";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const ASSET = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const PM_ID = "2c3d4e5f-6071-4829-93a4-b5c6d7e8f901";
const PROPOSAL = "4e5f6071-8293-4a41-b5c6-d7e8f9011223";
const ORDER = "3d4e5f60-7182-4930-a4b5-c6d7e8f90112";
const BASE = `/api/sites/${SITE}/pms/${PM_ID}`;

const pm = (extra: Partial<Pm> = {}): Pm => ({
  id: PM_ID,
  site_id: SITE,
  code: "PM-0042",
  asset_id: ASSET,
  title: "Inspect inlet filter",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 90,
  start_on: "2026-11-03",
  lead_days: 7,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2027-02-01",
  cycle_index: 1,
  version: 3,
  group_key: null,
  ...extra,
});

const result = (n: number) => ({
  work_order_id: `order-${n}`,
  code: `WO-${n}`,
  on: "2026-11-03",
});

const proposal: IntervalProposalView = {
  id: PROPOSAL,
  pm_id: PM_ID,
  from_interval_days: 90,
  to_interval_days: 60,
  from_meter_interval: null,
  to_meter_interval: null,
  direction: "shorter",
  evidence: {
    cycles: 4,
    since: "2026-02-06",
    until: "2026-11-03",
    asset: { id: ASSET, name: "Air Compressor AC-2", code: "AST-0001" },
    meter: null,
    check: {
      title: "Inlet filter condition",
      section: null,
      bad: 3,
      total: 4,
      results: [1, 2, 3, 4].map((n) => ({
        ...result(n),
        outcome: n < 4 ? "fail" : "pass",
      })),
    },
    reading: null,
    work_orders: [
      {
        id: ORDER,
        code: "WO-2311",
        title: "High discharge temperature",
        reported_on: "2026-11-12",
        problem: null,
      },
      {
        id: "order-9",
        code: null,
        title: "Compressor tripped",
        reported_on: "2026-08-02",
        problem: null,
      },
    ],
    breakdowns: 2,
  },
  evidence_count: 6,
  visits_saved: null,
  proposed_at: "2026-12-12T10:34:22.003Z",
  time_zone: "Europe/Berlin",
  version: 3,
  next_version: 4,
  may_decide: true,
};

const version = (
  number: number,
  approved: boolean,
): Omit<PmVersionEntry, "interval_proposal"> & {
  interval_proposal: unknown;
} => ({
  id: `version-${number}`,
  number,
  created_at: "2026-12-14T09:00:00.000Z",
  created_by: "user-1",
  created_by_name: "Sample Planner",
  interval_proposal: approved
    ? {
        id: PROPOSAL,
        from_interval_days: 90,
        to_interval_days: 60,
        from_meter_interval: null,
        to_meter_interval: null,
        meter: null,
        approved_by_name: "Sample Planner",
        evidence_count: 6,
      }
    : null,
});

type Reply = { status?: number; body?: unknown } | "lost";

function server(replies: Record<string, Reply>) {
  const sent: { call: string; body: unknown }[] = [];
  const api = pmsApi(SERVER, "token", SITE, {
    fetch: async (url: string, init: RequestInit) => {
      const call = `${init.method} ${url.replace(SERVER + BASE, "")}`;
      sent.push({
        call,
        body: init.body == null ? undefined : JSON.parse(String(init.body)),
      });
      // As the real server does: a write that isn't JSON never reaches its route.
      const type = new Headers(init.headers).get("content-type");
      if (init.method !== "GET" && type !== "application/json")
        return new Response("Forbidden", { status: 403 });
      const reply = replies[call] ?? "lost";
      if (reply === "lost") throw new Error("no answer");
      return new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  return { api, sent };
}

const approveCall = `POST /interval-proposal/${PROPOSAL}/approve`;
const dismissCall = `POST /interval-proposal/${PROPOSAL}/dismiss`;
const dismiss: IntervalMove = { kind: "dismiss", reason: "Filter was faulty" };

const decide = (
  replies: Record<string, Reply>,
  move: IntervalMove = { kind: "approve" },
) => {
  const { api, sent } = server(replies);
  return decideInterval({ api, proposal, move, timeZone: "UTC" }).then(
    (decided) => ({ decided, sent }),
  );
};

describe("the interval proposal card (#526)", () => {
  const kept = (
    found: IntervalProposalView | null,
  ): Loaded<PmIntervalWaiting> => ({
    value: { proposal: found },
    at: "2026-12-14T08:00:00.000Z",
  });
  const kind = (
    copy: Loaded<PmIntervalWaiting> | null,
    status: RemoteStatus,
    online = true,
  ) => intervalCardView(remoteView(copy, status, online), online).kind;

  it("shows a waiting proposal, and nothing without one", () => {
    assert.equal(kind(kept(proposal), "ok"), "waiting");
    assert.equal(kind(kept(proposal), "loading"), "waiting");
    assert.equal(kind(kept(null), "ok"), "none");
    assert.equal(kind(null, "loading"), "none");
    assert.equal(kind(kept(proposal), "gone"), "none");
  });

  it("offline shows the kept copy only, and a failed read asks for a retry", () => {
    assert.equal(kind(kept(proposal), "loading", false), "offline");
    assert.equal(kind(kept(proposal), "ok", false), "offline");
    assert.equal(kind(kept(null), "loading", false), "none");
    assert.equal(kind(null, "loading", false), "none");
    assert.equal(kind(null, "failed"), "failed");
    assert.equal(kind(kept(proposal), "failed"), "failed");
  });

  it("keeps a copy for one version of the PM", () => {
    assert.notEqual(intervalKey(pm()), intervalKey(pm({ version: 4 })));
  });

  it("gives each row its count, and no count with nothing to open", () => {
    const rows = intervalShortRows(proposal.evidence);
    assert.deepEqual(rows.map(intervalRowLabel), [
      "Checklist results · 4",
      "Work orders · 2",
    ]);
    const [, none] = intervalShortRows({
      ...proposal.evidence,
      work_orders: [],
      breakdowns: 0,
    });
    assert.ok(none);
    assert.equal(intervalRowLabel(none), "Work orders");
  });

  it("lists a row's records to pick from, a work order with its title", () => {
    const [checks, orders] = intervalShortRows(proposal.evidence);
    assert.ok(checks && orders);
    assert.deepEqual(intervalRecordOptions(checks, proposal.evidence)[0], {
      id: "order-1",
      label: "WO-1",
    });
    assert.deepEqual(intervalRecordOptions(orders, proposal.evidence), [
      { id: ORDER, label: "WO-2311", detail: "High discharge temperature" },
      {
        id: "order-9",
        label: pmCopy.openWorkOrder,
        detail: "Compressor tripped",
      },
    ]);
  });

  it("names the version approving makes", () => {
    assert.equal(
      intervalFoot(proposal),
      "Nothing changes until you approve. Approve saves Version 4 in your name.",
    );
  });
});

describe("the next due line from the phone's PM (#526)", () => {
  const order = {
    id: ORDER,
    code: "WO-2412",
    status: "scheduled",
    pm: { id: PM_ID, cycle_index: 1, due_on: "2027-02-01", version: 3 },
  } as WorkOrder;
  const lines = (
    p: Pm,
    state: PmAsset["state"] = "in_service",
    orders: WorkOrder[] = [],
  ) => {
    const [entry] = pmEntries({
      nodes: [{ pm: p, sync: "synced", skip: null, refusal: null }],
      outcomes: [],
      orders,
      assets: [
        { id: ASSET, name: "Compressor", code: null, location: null, state },
      ],
      siteShare: null,
    });
    assert.ok(entry);
    const next = intervalNextDue(proposal, entry, {
      today: "2026-12-14",
      facts: { siteShare: null },
    });
    return next && intervalNextDueLines(next, null);
  };

  it("moves the date, or keeps an open order's", () => {
    assert.deepEqual(lines(pm()), [
      "Next due moves from Mon 1 Feb 2027 to Sat 2 Jan 2027",
    ]);
    assert.match(
      lines(pm(), "in_service", [order])?.[0] ?? "",
      /^WO-2412 stays open and keeps its due date, 1 Feb 2027\./,
    );
  });

  it("moves a combined PM's due reading, from the readings the phone holds", () => {
    const {
      meter: _meter,
      triggers: _triggers,
      opens_at: _opens,
      ...synced
    } = meter519.pmRow();
    const due = (
      last: number,
      orders: WorkOrder[] = [],
      known = meter519.info(last, 11.3),
    ) => {
      const [entry] = pmEntries({
        nodes: [{ pm: synced, sync: "synced", skip: null, refusal: null }],
        outcomes: [],
        orders,
        assets: [
          {
            id: meter519.ASSET,
            name: "Air Compressor AC-2",
            code: null,
            location: null,
            state: "in_service",
          },
        ],
        siteShare: null,
        meters: new Map([[known.id, known]]),
        today: meter519.today,
      });
      assert.ok(entry);
      const next = intervalNextDue(
        {
          ...proposal,
          from_interval_days: null,
          to_interval_days: null,
          from_meter_interval: 500,
          to_meter_interval: 400,
        },
        entry,
        { today: meter519.today, facts: { siteShare: null } },
      );
      return next && intervalNextDueLines(next, known);
    };
    assert.deepEqual(due(14_280), [
      "Next due moves from 14,520 hr to 14,420 hr",
    ]);
    assert.deepEqual(due(14_400), [
      "Next due moves from 14,520 hr to 14,420 hr. Approving opens its work order right away.",
    ]);
    const open = {
      id: ORDER,
      code: "WO-2412",
      status: "scheduled",
      pm: {
        id: meter519.PM,
        cycle_index: 1,
        due_on: "2027-02-12",
        version: 1,
      },
      pm_meter: { due_reading: 14_520 },
    } as WorkOrder;
    assert.deepEqual(due(14_480, [open]), [
      "WO-2412 stays open and keeps its due point, 14,520 hr or 12 Feb 2027. The new interval applies after it.",
    ]);
  });

  it("says nothing for a PM switched off or paused", () => {
    assert.equal(lines(pm({ switched_off: true, next_due_on: null })), null);
    assert.equal(lines(pm(), "in_storage"), null);
  });
});

describe("deciding an interval proposal (#526)", () => {
  it("approves with an empty body and dismisses with the reason", async () => {
    const approved = await decide({
      [approveCall]: {
        body: { pm: pm({ version: 4 }), version: version(4, true) },
      },
    });
    assert.equal(approved.decided.kind, "approved");
    assert.deepEqual(approved.sent, [{ call: approveCall, body: {} }]);
    const dismissed = await decide(
      { [dismissCall]: { body: { proposal: null } } },
      dismiss,
    );
    assert.deepEqual(dismissed.decided, { kind: "dismissed" });
    assert.deepEqual(dismissed.sent, [
      { call: dismissCall, body: { reason: "Filter was faulty" } },
    ]);
  });

  it("closes with who changed the PM or decided first", async () => {
    const changed = await decide({
      [approveCall]: {
        status: 409,
        body: {
          error: "pm_changed",
          current_version: {
            number: 4,
            created_by_name: "Sample Planner",
            created_at: "2026-12-14T09:00:00.000Z",
          },
        },
      },
    });
    assert.ok(changed.decided.kind === "no_longer");
    assert.equal(changed.decided.title, "This proposal no longer applies.");
    assert.match(changed.decided.body ?? "", /Sample Planner/);
    const decided = await decide(
      {
        [dismissCall]: {
          status: 409,
          body: {
            error: "pm_interval_proposal_decided",
            state: "approved",
            decided_by_name: "Another Planner",
            decided_at: "2026-12-14T09:00:00.000Z",
          },
        },
      },
      dismiss,
    );
    assert.ok(decided.decided.kind === "no_longer");
    assert.match(decided.decided.body ?? "", /Another Planner/);
  });

  it("tells a lost role from a proposal that is gone", async () => {
    const refused = (status: number, error: string) =>
      decide({ [approveCall]: { status, body: { error } } });
    assert.deepEqual((await refused(403, "role_refused")).decided, {
      kind: "not_allowed",
    });
    assert.deepEqual((await refused(404, "not_found")).decided, {
      kind: "no_longer",
      title: "This proposal no longer applies.",
      body: null,
    });
    assert.deepEqual((await refused(401, "session_ended")).decided, {
      kind: "signed_out",
      error: "session_ended",
    });
  });

  it("keeps the sheet for a reason or a PM save refusal", async () => {
    const tooLong = await decide(
      {
        [dismissCall]: {
          status: 400,
          body: { error: "bad_request", field: "reason", problem: "too_long" },
        },
      },
      dismiss,
    );
    assert.deepEqual(tooLong.decided, { kind: "reason", problem: "too_long" });
    const text = async (body: Record<string, unknown>) => {
      const { decided } = await decide({
        [approveCall]: { status: 409, body },
      });
      return decided.kind === "note" ? decided.text : decided.kind;
    };
    assert.equal(await text({ error: "pm_asset_retired" }), pmCopy.retired);
    assert.equal(
      await text({ error: "bad_request", field: "interval_days" }),
      pmCopy.fieldRefused,
    );
    assert.equal(
      await text({ error: "bad_request", field: "parts", problem: "quantity" }),
      pmCopy.partsProblem,
    );
    assert.equal(
      await text({ error: "something_new" }),
      "That didn’t save. Try again.",
    );
  });

  it("never resends a lost answer: it reads what happened", async () => {
    const after = (number: number, approved: boolean, waiting: boolean) => ({
      "GET ": {
        body: {
          pm: pm({ version: number }),
          version: version(number, approved),
        },
      },
      "GET /interval-proposal": {
        body: { proposal: waiting ? proposal : null },
      },
    });
    const saved = await decide(after(4, true, false));
    assert.equal(saved.decided.kind, "approved");
    assert.equal(
      saved.sent.filter(({ call }) => call === approveCall).length,
      1,
    );
    assert.equal(
      (await decide(after(3, false, true))).decided.kind,
      "note",
      "still waiting, so it didn't save",
    );
    assert.equal(
      (await decide(after(4, false, false))).decided.kind,
      "no_longer",
      "someone edited the PM",
    );
    assert.equal(
      (await decide(after(3, false, false), dismiss)).decided.kind,
      "dismissed",
    );
    assert.equal(
      (await decide(after(4, true, false), dismiss)).decided.kind,
      "no_longer",
      "someone approved it",
    );
    assert.deepEqual((await decide({})).decided, {
      kind: "note",
      text: pmCopy.uncertainUnread,
    });
  });

  it("takes the card away once decided, and only its buttons with the role", () => {
    const reads = pmReadCache();
    const key = intervalKey(pm());
    const now = () => reads.get<PmIntervalWaiting>(key)?.value.proposal;
    keepDecided(reads, key, { kind: "note", text: "x" }, proposal);
    assert.equal(now(), undefined);
    keepDecided(reads, key, { kind: "not_allowed" }, proposal);
    assert.equal(now()?.may_decide, false);
    keepDecided(reads, key, { kind: "dismissed" }, proposal);
    assert.equal(now(), null);
  });

  it("reads the PM and its versions again, and notes the approval", async () => {
    const reads = pmReadCache();
    const { api } = server({
      "GET ": { body: { pm: pm({ version: 4 }) } },
      "GET /versions": { body: { versions: [version(4, true)] } },
    });
    assert.equal((await rereadPm({ api, reads }, PM_ID))?.pm.version, 4);
    const [newest] =
      reads.get<PmVersionEntry[]>(`versions:${PM_ID}`)?.value ?? [];
    assert.ok(newest);
    const [by, note] = versionRowLines(newest, "UTC").split("\n");
    assert.match(by ?? "", /^Sample Planner/);
    assert.match(note ?? "", /Proposal from Hum, approved by Sample Planner/);
    assert.doesNotMatch(
      versionRowLines({ ...newest, interval_proposal: null }, "UTC"),
      /\n/,
    );
  });

  it("fails the load on an answer it can't read", async () => {
    const { api } = server({ "GET /interval-proposal": { body: {} } });
    assert.equal((await api.intervalProposal(PM_ID)).kind, "unreachable");
  });
});
