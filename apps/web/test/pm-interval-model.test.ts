import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  IntervalDecisionRefusal,
  IntervalProposalView,
} from "@hum/session";
import {
  type IntervalDecided,
  type IntervalDecision,
  intervalCard,
  intervalNextDueAt,
  intervalNotice,
  intervalRefusedText,
  runIntervalDecision,
} from "../src/pm-interval-model.ts";
import { createPmsApi, type PmDetail, type PmResult } from "../src/pms-api.ts";
import {
  ORDER,
  openOrder,
  PM_ID,
  pmBody,
  pmDetail,
  pmRow,
  SITE,
} from "./pm-state-samples.ts";

const PROPOSAL_ID = "55555555-5555-4555-8555-555555555555";
const CHICAGO = "America/Chicago";
const result = (value: number) => ({
  work_order_id: ORDER,
  code: "WO-0003",
  on: "2026-11-14",
  value,
  outside: true,
});
const proposalBody = (extra: Record<string, unknown> = {}) => ({
  id: PROPOSAL_ID,
  pm_id: PM_ID,
  from_interval_days: 30,
  to_interval_days: 20,
  from_meter_interval: null,
  to_meter_interval: null,
  direction: "shorter",
  evidence: {
    cycles: 3,
    since: "2026-09-14",
    until: "2026-11-14",
    asset: {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Drive Motor M-304",
      code: "AST-0001",
    },
    meter: null,
    check: null,
    reading: {
      title: "Filter pressure drop",
      unit: "mbar",
      min: null,
      max: 50,
      bad: 3,
      results: [result(62), result(58), result(55)],
    },
    work_orders: [],
    breakdowns: 0,
  },
  evidence_count: 3,
  visits_saved: null,
  proposed_at: "2026-12-12T10:34:22.003Z",
  time_zone: CHICAGO,
  version: 2,
  next_version: 3,
  may_decide: true,
  ...extra,
});

function api(...answers: [number, unknown][]) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const calls = createPmsApi((async (input, init) => {
    sent.push({
      method: init?.method ?? "GET",
      path: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = answers.shift();
    if (!next) throw new TypeError("dropped");
    return Response.json(next[1], { status: next[0] });
  }) as typeof fetch);
  return { calls, sent };
}

async function readProposal(extra: Record<string, unknown> = {}) {
  const { calls } = api([200, { proposal: proposalBody(extra) }]);
  const read = await calls.intervalProposal(SITE, PM_ID);
  assert.ok(read.ok && read.value);
  return read.value;
}
const PROPOSAL = await readProposal();
const PATH = `/api/sites/${SITE}/pms/${PM_ID}/interval-proposal`;

describe("the proposal's calls", () => {
  it("reads a waiting proposal, and null when none waits", async () => {
    const { calls, sent } = api([200, { proposal: null }], [200, {}]);
    assert.deepEqual(await calls.intervalProposal(SITE, PM_ID), {
      ok: true,
      value: null,
    });
    assert.equal(sent[0]?.path, PATH);
    assert.equal((await calls.intervalProposal(SITE, PM_ID)).ok, false);
  });
  it("sends an approval and a dismissal with its reason", async () => {
    const { calls, sent } = api(
      [200, { pm: pmBody({ version: 3, interval_days: 20 }) }],
      [200, { proposal: null }],
    );
    await calls.approveInterval(SITE, PM_ID, PROPOSAL_ID);
    assert.deepEqual(
      await calls.dismissInterval(SITE, PM_ID, PROPOSAL_ID, "Filter changed"),
      { ok: true, value: null },
    );
    assert.deepEqual(
      sent.map(({ method, path }) => [method, path]),
      [
        ["POST", `${PATH}/${PROPOSAL_ID}/approve`],
        ["POST", `${PATH}/${PROPOSAL_ID}/dismiss`],
      ],
    );
    assert.deepEqual(sent[1]?.body, { reason: "Filter changed" });
  });
  it("names each refusal from its status and body", async () => {
    const at = "2026-12-14T15:05:00.000Z";
    const cases: [number, unknown, IntervalDecisionRefusal][] = [
      [403, { error: "role_refused" }, { kind: "not_allowed" }],
      [404, { error: "not_found" }, { kind: "gone" }],
      [
        409,
        {
          error: "pm_changed",
          current_version: {
            number: 3,
            created_by_name: "Sam Rivera",
            created_at: at,
          },
        },
        { kind: "pm_changed", number: 3, by: "Sam Rivera", at },
      ],
      [
        409,
        {
          error: "pm_interval_proposal_decided",
          state: "dismissed",
          decided_by_name: "Sam Rivera",
          decided_at: at,
        },
        { kind: "decided", state: "dismissed", by: "Sam Rivera", at },
      ],
      [
        400,
        { error: "bad_request", field: "reason", problem: "too_long" },
        { kind: "reason", problem: "too_long" },
      ],
      [
        409,
        { error: "pm_asset_retired" },
        { kind: "pm_refused", error: "pm_asset_retired" },
      ],
    ];
    for (const [status, body, refusal] of cases) {
      const { calls } = api([status, body]);
      assert.deepEqual(await calls.approveInterval(SITE, PM_ID, PROPOSAL_ID), {
        ok: false,
        error: { error: "refused", refusal },
      });
    }
    const { calls } = api([401, { error: "session_ended" }]);
    assert.deepEqual(await calls.approveInterval(SITE, PM_ID, PROPOSAL_ID), {
      ok: false,
      error: { error: "signed_out" },
    });
  });
});

describe("what the PM page shows", () => {
  const at = {
    saved: PROPOSAL as IntervalProposalView | null | undefined,
    failed: null as string | null,
    retrying: false,
    online: true,
    mayBuild: true,
    deniedId: null as string | null,
  };
  const card = (extra: Partial<typeof at> = {}) => {
    const shown = intervalCard({ ...at, ...extra });
    return "mayDecide" in shown ? [shown.kind, shown.mayDecide] : [shown.kind];
  };
  it("shows nothing for no proposal, or before the first read answers", () => {
    assert.deepEqual(card({ saved: null }), ["none"]);
    assert.deepEqual(card({ saved: null, online: false }), ["none"]);
    assert.deepEqual(card({ saved: undefined }), ["none"]);
    assert.deepEqual(card({ saved: undefined, online: false }), ["none"]);
  });
  it("offers the decision only to someone who may make it", async () => {
    assert.deepEqual(card(), ["card", true]);
    assert.deepEqual(card({ mayBuild: false }), ["card", false]);
    assert.deepEqual(card({ deniedId: PROPOSAL_ID }), ["card", false]);
    assert.deepEqual(card({ deniedId: "another" }), ["card", true]);
    const saved = await readProposal({ may_decide: false });
    assert.deepEqual(card({ saved }), ["card", false]);
    assert.deepEqual(card({ saved, online: false }), ["offline", false]);
  });
  it("keeps a read proposal offline and after a failed refresh", () => {
    assert.deepEqual(card({ online: false }), ["offline", true]);
    assert.deepEqual(card({ failed: "server_error" }), ["card", true]);
  });
  it("says a first read failed, and stays while it is tried again", () => {
    const saved = undefined;
    assert.deepEqual(card({ saved, failed: "server_error" }), ["failed"]);
    assert.deepEqual(card({ saved, retrying: true }), ["failed"]);
    for (const failed of ["not_found", "role_refused", "session_ended"])
      assert.deepEqual(card({ saved, failed }), ["none"]);
  });
});

describe("the next due change", () => {
  const at = (day: string) => ({
    now: new Date(`${day}T18:00:00Z`),
    timeZone: CHICAGO,
    siteShare: 0.1,
  });
  it("moves with the proposed interval", () => {
    assert.deepEqual(
      intervalNextDueAt(PROPOSAL, pmDetail(), at("2026-11-20")),
      {
        kind: "points",
        from: { due_on: "2026-12-14", due_reading: null },
        to: { due_on: "2026-12-04", due_reading: null },
        opens: false,
      },
    );
  });
  it("ignores an old open-due hint when detail has no open order", () => {
    const detail = pmDetail({
      interval_days: 10,
      start_on: "2026-11-06",
      lead_days: 2,
      next_due_on: "2026-12-26",
      open_due_on: "2026-12-16",
    });
    const proposal = {
      ...PROPOSAL,
      from_interval_days: 10,
      to_interval_days: 7,
    };
    assert.deepEqual(intervalNextDueAt(proposal, detail, at("2026-12-15")), {
      kind: "points",
      from: { due_on: "2026-12-26", due_reading: null },
      to: { due_on: "2026-12-18", due_reading: null },
      opens: false,
    });
  });
  it("moves a meter PM's due reading from its last confirmed reading", () => {
    const meter = (value: number) => ({
      interval_days: null,
      start_on: null,
      lead_days: null,
      next_due_on: null,
      meter_id: "66666666-6666-4666-8666-666666666666",
      meter_interval: 500,
      start_reading: 1000,
      next_due_reading: 3000,
      meter: {
        id: "66666666-6666-4666-8666-666666666666",
        name: "Run hours",
        unit: "hr",
        kind: "hours",
        last_confirmed: { value, at: "2026-12-10T09:00:00.000Z" },
        average_per_day: null,
        no_forecast: "few_readings",
        readings_to_check: 0,
      } as const,
    });
    const due = (value: number) =>
      intervalNextDueAt(
        {
          ...PROPOSAL,
          from_interval_days: null,
          to_interval_days: null,
          from_meter_interval: 500,
          to_meter_interval: 333,
        },
        { ...pmDetail(), pm: { ...pmRow(), ...meter(value) } },
        at("2026-12-10"),
      );
    const moved = {
      kind: "points",
      from: { due_on: null, due_reading: 3000 },
      to: { due_on: null, due_reading: 2833 },
      opens: false,
    };
    assert.deepEqual(due(2510), moved);
    assert.deepEqual(due(2810), { ...moved, opens: true });
  });
  it("is worked out again for the day the dialog opens", () => {
    const due = (day: string) =>
      intervalNextDueAt(PROPOSAL, pmDetail(), at(day));
    assert.notDeepEqual(due("2026-11-20"), due("2026-12-10"));
  });
  it("has no line while the PM is off or for another interval", () => {
    const off = pmDetail({ switched_off: true, state: "switched_off" });
    assert.equal(intervalNextDueAt(PROPOSAL, off, at("2026-11-20")), null);
    const other = pmDetail({ interval_days: 45 });
    assert.equal(intervalNextDueAt(PROPOSAL, other, at("2026-11-20")), null);
  });
  it("names the open work order it follows", () => {
    const next = intervalNextDueAt(
      PROPOSAL,
      pmDetail({}, openOrder),
      at("2026-12-10"),
    );
    assert.ok(next?.kind === "open_order");
    assert.equal(next.code, "WO-1130");
  });
});

describe("deciding", () => {
  type Sent = Parameters<typeof runIntervalDecision>[0]["send"];
  // `pm.version` counts every write to the record, so it runs ahead.
  const at = (number: number, extra: Record<string, unknown> = {}) => ({
    ...pmDetail({ version: 9, ...extra }),
    version: { id: null, number, created_at: null, created_by_name: null },
  });
  const WAITING = at(2);
  const SAVED = at(3, { interval_days: 20 });
  const LOST: Sent = async () => ({
    ok: false,
    error: { error: "no_connection" },
  });
  const status =
    (code: number): Sent =>
    async () => ({ ok: false, error: { error: "server_error", status: code } });
  const refused = (error: string) =>
    ({ ok: false, error: { error } }) as PmResult<never>;

  async function decide(
    send: Sent,
    {
      decision = "approve" as IntervalDecision,
      unread = false,
      detail = { ok: true, value: WAITING } as PmResult<PmDetail>,
      proposal = { ok: true, value: PROPOSAL } as PmResult<
        typeof PROPOSAL | null
      >,
    } = {},
  ): Promise<[IntervalDecided, string[]]> {
    const order: string[] = [];
    const answer = await runIntervalDecision({
      decision,
      proposal: PROPOSAL,
      unread,
      send: () => {
        order.push("send");
        return send();
      },
      reads: {
        detail: async () => {
          order.push("pm");
          return detail;
        },
        proposal: async () => {
          order.push("proposal");
          return proposal;
        },
      },
    });
    return [answer, order];
  }
  const GONE = { ok: true, value: null } as const;

  it("is done on an answer, with no extra read", async () => {
    assert.deepEqual(await decide(async () => ({ ok: true, value: SAVED })), [
      { kind: "done", detail: SAVED },
      ["send"],
    ]);
  });
  it("hands back a refusal, a sign out and a plain failure", async () => {
    const refusal = { kind: "not_allowed" } as const;
    assert.deepEqual(
      await decide(async () => ({
        ok: false,
        error: { error: "refused", refusal },
      })),
      [{ kind: "refused", refusal }, ["send"]],
    );
    const [out] = await decide(async () => ({
      ok: false,
      error: { error: "signed_out" },
    }));
    assert.equal(out.kind, "signed_out");
    assert.deepEqual(await decide(status(500)), [{ kind: "failed" }, ["send"]]);
  });
  it("reads the PM and proposal after a lost answer, and never resends", async () => {
    for (const send of [LOST, status(504), status(200)])
      assert.deepEqual(await decide(send), [
        { kind: "lost", read: true },
        ["send", "pm", "proposal"],
      ]);
  });
  it("counts a lost approval as done when its version is there", async () => {
    const [answer] = await decide(LOST, {
      detail: { ok: true, value: SAVED },
      proposal: GONE,
    });
    assert.deepEqual(answer, { kind: "done", detail: SAVED });
  });
  it("counts a lost dismissal as done when only the proposal went", async () => {
    const decision = "dismiss";
    const [done] = await decide(LOST, { decision, proposal: GONE });
    assert.equal(done.kind, "done");
    const [changed] = await decide(LOST, {
      decision,
      detail: { ok: true, value: SAVED },
      proposal: GONE,
    });
    assert.deepEqual(changed, { kind: "refused", refusal: { kind: "gone" } });
  });
  it("says the proposal went when someone else decided it meanwhile", async () => {
    const [answer] = await decide(LOST, { proposal: GONE });
    assert.deepEqual(answer, { kind: "refused", refusal: { kind: "gone" } });
  });
  it("reads before the next try when the read failed too", async () => {
    const down = refused("no_connection");
    assert.deepEqual((await decide(LOST, { proposal: down }))[0], {
      kind: "lost",
      read: false,
    });
    const ok: Sent = async () => ({ ok: true, value: SAVED });
    assert.deepEqual(await decide(ok, { unread: true, proposal: down }), [
      { kind: "lost", read: false },
      ["pm", "proposal"],
    ]);
    assert.deepEqual((await decide(ok, { unread: true }))[1], [
      "pm",
      "proposal",
      "send",
    ]);
    const [answer, order] = await decide(ok, {
      unread: true,
      detail: { ok: true, value: SAVED },
      proposal: GONE,
    });
    assert.equal(answer.kind, "done");
    assert.deepEqual(order, ["pm", "proposal"]);
  });
  it("notices lost access and a sign out while it reads", async () => {
    const [gone] = await decide(LOST, { detail: refused("not_found") });
    assert.deepEqual(gone, { kind: "refused", refusal: { kind: "gone" } });
    const [out] = await decide(LOST, { detail: refused("session_ended") });
    assert.equal(out.kind, "signed_out");
  });
});

describe("refusal words", () => {
  it("says who changed or decided it, and when", () => {
    const at = "2026-12-14T15:05:00.000Z";
    const changed = intervalNotice(
      { kind: "pm_changed", number: 3, by: "Sam Rivera", at },
      CHICAGO,
    );
    assert.equal(changed.title, "This proposal no longer applies.");
    assert.match(changed.body ?? "", /Sam Rivera.*14 Dec 2026.*09:05/);
    const decided = intervalNotice(
      { kind: "decided", state: "approved", by: "Sam Rivera", at },
      CHICAGO,
    );
    assert.match(decided.body ?? "", /Sam Rivera/);
    assert.deepEqual(intervalNotice({ kind: "gone" }, CHICAGO), {
      title: "This proposal no longer applies.",
      body: null,
    });
  });
  it("gives a refused save the PM form's words", () => {
    const text = (error: string) =>
      intervalRefusedText({ kind: "pm_refused", error });
    assert.notEqual(text("pm_asset_retired"), text("bad_request"));
    assert.equal(text("bad_request"), "PM didn’t save");
  });
});
