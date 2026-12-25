import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultPrioritySetting,
  emptyPlan,
  rejectStarters,
  type SiteRequest,
  type WorkOrder,
} from "@hum/session";
import {
  createTriageApi,
  parseTriageError,
  type TriageResult,
} from "../src/triage-api.ts";
import { triageCopy } from "../src/triage-copy.ts";
import {
  ago,
  approveErrors,
  decidedFirstText,
  decisionToast,
  failureReloads,
  failureText,
  historyOn,
  keyAction,
  mergeTargets,
  openForm,
  openWorkOn,
  placeLine,
  placeName,
  priorityLines,
  rejectError,
  searchRequests,
  type TriageAsset,
  type TriagePlace,
  waitingOn,
  withStarter,
} from "../src/triage-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const TZ = "Europe/London";
const MOTOR = "00000000-0000-4000-8000-0000000000a1";
const PUMP = "00000000-0000-4000-8000-0000000000a2";
const HALL = "00000000-0000-4000-8000-0000000000b1";

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function order(over: Partial<WorkOrder> = {}): WorkOrder {
  const at = id();
  return {
    id: at,
    site_id: "00000000-0000-4000-8000-000000000d02",
    code: `WO-${1040 + n}`,
    asset_id: MOTOR,
    location_id: HALL,
    title: `Work ${n}`,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    status: "approved",
    status_since: "2026-12-03T15:12:00.000Z",
    urgency: "normal",
    priority: 3,
    priority_overridden: false,
    target_from: "2026-12-01T15:12:00.000Z",
    finish_by: "2026-12-08T15:12:00.000Z",
    created_by: "planner",
    created_at: "2026-12-01T15:12:00.000Z",
    version: 1,
    readiness: [],
    ...emptyPlan,
    ...over,
  };
}

function request(over: Partial<SiteRequest> = {}): SiteRequest {
  return {
    id: id(),
    site_id: null,
    asset_id: MOTOR,
    location_id: HALL,
    description: "Grinding noise from the drive end.",
    state: "sent",
    work_order_id: null,
    reject_reason: null,
    decided_at: null,
    decided_by: null,
    decided_by_name: null,
    created_at: "2026-12-03T07:38:00.000Z",
    created_by: null,
    photos: [],
    ...over,
  };
}

const assets = new Map<string, TriageAsset>([
  [
    MOTOR,
    {
      id: MOTOR,
      name: "Drive Motor",
      code: "M-304",
      location_id: HALL,
      criticality: null,
    },
  ],
]);
const places = new Map<string, TriagePlace>([
  [HALL, { id: HALL, name: "Press Hall" }],
]);

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

describe("triage copy", () => {
  it("keeps banned words out, starters included", () => {
    assertNoBannedTerms([...strings(triageCopy), ...rejectStarters]);
  });

  it("uses the design's required-reason error", () => {
    assert.equal(
      rejectError("   "),
      "Write a reason to reject. The requester sees it on their link.",
    );
    assert.equal(rejectError("x".repeat(501)), triageCopy.reasonTooLong);
    assert.equal(rejectError("Already fixed"), null);
  });
});

describe("triage rows", () => {
  it("names a request by its asset, or its place", () => {
    const onAsset = request();
    const onPlace = request({ asset_id: null });
    assert.equal(placeName(onAsset, assets, places), "M-304");
    assert.equal(placeLine(onAsset, assets, places), "Drive Motor · M-304");
    assert.equal(placeName(onPlace, assets, places), "Press Hall");
  });

  it("reads ages in minutes, hours and days", () => {
    const now = new Date("2026-12-03T08:00:00Z");
    assert.equal(ago("2026-12-03T07:52:00Z", now), "8 min ago");
    assert.equal(ago("2026-12-03T05:00:00Z", now), "3 h ago");
    assert.equal(ago("2026-11-30T08:00:00Z", now), "3 d ago");
    assert.equal(ago("2026-12-03T08:00:20Z", now), "just now");
  });

  it("finds by place or words", () => {
    const a = request({ description: "Leak under the pump" });
    const b = request({ asset_id: null, description: "Door sticks" });
    assert.deepEqual(searchRequests([a, b], "m-304", assets, places), [a]);
    assert.deepEqual(searchRequests([a, b], "press", assets, places), [b]);
    assert.deepEqual(searchRequests([a, b], " ", assets, places), [a, b]);
  });
});

describe("the rail", () => {
  const now = new Date("2026-12-03T08:00:00Z");
  it("lists open work on the asset, most urgent first", () => {
    const low = order({ priority: 4 });
    const high = order({ priority: 1 });
    const closed = order({ status: "closed", priority: 1 });
    const elsewhere = order({ asset_id: PUMP });
    assert.deepEqual(openWorkOn([low, high, closed, elsewhere], MOTOR), [
      high,
      low,
    ]);
    assert.deepEqual(openWorkOn([low], null), []);
  });

  it("keeps 90 days of history, newest first", () => {
    const old = order({ created_at: "2026-08-01T00:00:00Z" });
    const recent = order({
      created_at: "2026-11-20T00:00:00Z",
      status: "closed",
    });
    const newer = order({ created_at: "2026-12-01T00:00:00Z" });
    assert.deepEqual(historyOn([old, recent, newer], MOTOR, now), [
      newer,
      recent,
    ]);
  });

  it("lists other waiting requests on the same asset", () => {
    const one = request();
    const two = request();
    const place = request({ asset_id: null });
    assert.deepEqual(waitingOn([one, two, place], one), [two]);
    assert.deepEqual(waitingOn([one, two, place], place), []);
  });
});

describe("merge targets", () => {
  it("offers open work, the asset's first, and finds by code or title", () => {
    const mine = order({ title: "Bearing" });
    const other = order({ asset_id: PUMP, title: "Seal" });
    const done = order({ status: "cancelled" });
    const all = mergeTargets([mine, other, done], request(), "");
    assert.deepEqual(all.onAsset, [mine]);
    assert.deepEqual(all.others, [other]);
    const found = mergeTargets([mine, other], request(), "seal");
    assert.deepEqual(found, { onAsset: [], others: [other] });
    const byCode = mergeTargets([mine, other], request(), mine.code ?? "");
    assert.deepEqual(byCode.onAsset, [mine]);
  });
});

describe("approve", () => {
  it("needs a title and an urgency (AI off)", () => {
    assert.deepEqual(
      approveErrors({ title: " ", work_type: "corrective", urgency: null }),
      {
        title: triageCopy.titleBlank,
        urgency: "Pick an urgency to approve.",
      },
    );
    assert.deepEqual(
      approveErrors({
        title: "Bearing",
        work_type: "corrective",
        urgency: "high",
      }),
      {},
    );
  });

  it("previews the priority from criticality and urgency (#156)", () => {
    const lines = priorityLines(
      defaultPrioritySetting,
      null,
      "high",
      new Date("2026-12-03T08:00:00Z"),
      TZ,
    );
    assert.match(lines.rule, /^Priority \d · Crit C with High urgency\.$/);
    // The day too: a target can be weeks away.
    assert.match(
      lines.finish,
      /^Finish within .+, by [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, \d\d:\d\d\.$/,
    );
  });
});

describe("reject starters", () => {
  it("fill an empty box, or add to what is typed", () => {
    assert.equal(withStarter("", "Already fixed"), "Already fixed");
    assert.equal(
      withStarter("Seen today. ", "Already fixed"),
      "Seen today. Already fixed",
    );
  });
});

describe("after a decision", () => {
  const decided = (over: Partial<SiteRequest>): TriageResult => ({
    request: request({
      decided_by_name: "Lena Okafor",
      decided_at: "2026-12-03T07:44:00.000Z",
      ...over,
    }),
    work_order: over.work_order_id
      ? {
          id: over.work_order_id,
          code: "WO-1050",
          title: "Bearing",
          status: "approved",
          priority: 2,
        }
      : null,
  });

  it("toasts what happened and the record it touched", () => {
    const wo = id();
    assert.equal(
      decisionToast(decided({ state: "approved", work_order_id: wo }), "M-304"),
      "Approved. WO-1050 made from the M-304 request, Priority 2.",
    );
    assert.equal(
      decisionToast(decided({ state: "merged", work_order_id: wo }), "M-304"),
      "Merged. The M-304 request is now on WO-1050.",
    );
    assert.equal(
      decisionToast(decided({ state: "rejected" }), "M-304"),
      "Rejected. The M-304 request shows your reason on its link.",
    );
  });

  it("says who decided first, and when", () => {
    assert.equal(
      decidedFirstText(
        decided({ state: "merged", work_order_id: id() }),
        "UTC",
      ),
      "Lena Okafor merged this request into WO-1050 at 07:44.",
    );
    assert.equal(
      decidedFirstText(decided({ state: "rejected" }), "UTC"),
      "Lena Okafor rejected this request at 07:44.",
    );
  });

  it("explains each refusal, and reloads on the stale ones", () => {
    assert.equal(
      failureText({ error: "no_connection" }),
      triageCopy.noConnection,
    );
    assert.equal(
      failureText({ error: "role_refused" }),
      triageCopy.roleChanged,
    );
    assert.equal(
      failureText({ error: "request_decided", current: null }),
      null,
    );
    assert.equal(
      failureText({ error: "work_order_asset_retired" }),
      triageCopy.retired,
    );
    assert.equal(
      failureReloads({ error: "request_decided", current: null }),
      true,
    );
    assert.equal(failureReloads({ error: "request_work_order_locked" }), true);
    assert.equal(failureReloads({ error: "no_connection" }), false);
  });
});

describe("keys", () => {
  it("move with J/K, decide with A/M/R online only, find with /", () => {
    assert.equal(keyAction("j", false, true, false), "next");
    assert.equal(keyAction("K", false, true, false), "previous");
    assert.equal(keyAction("/", false, false, false), "search");
    assert.equal(keyAction("a", false, true, false), "approve");
    assert.equal(keyAction("a", false, false, false), null);
    assert.equal(keyAction("r", true, true, false), null);
    assert.equal(keyAction("m", false, true, true), null);
  });
});

describe("triage api", () => {
  it("reads the decided-first refusal with who decided", () => {
    const wo = id();
    const body = {
      error: "request_decided",
      current: {
        request: request({
          state: "merged",
          work_order_id: wo,
          decided_by: "p",
          decided_by_name: "Lena Okafor",
          decided_at: "2026-12-03T07:44:00.000Z",
        }),
        work_order: {
          id: wo,
          code: "WO-1050",
          title: "Bearing",
          status: "in_progress",
          priority: 2,
        },
      },
    };
    const parsed = parseTriageError(body);
    assert.equal(parsed?.error, "request_decided");
    assert.equal(
      parsed && "current" in parsed
        ? parsed.current?.request.decided_by_name
        : null,
      "Lena Okafor",
    );
    assert.deepEqual(parseTriageError({ error: "request_work_order_locked" }), {
      error: "request_work_order_locked",
    });
    assert.deepEqual(
      parseTriageError({ error: "invalid", field: "reason", problem: "blank" }),
      { error: "invalid", field: "reason", problem: "blank" },
    );
    assert.equal(parseTriageError({ error: "nonsense" }), null);
  });

  it("posts one decision and never queues without a connection", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const wo = id();
    const ok = createTriageApi((async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(
        JSON.stringify({
          request: request({ state: "merged", work_order_id: wo }),
          work_order: {
            id: wo,
            code: "WO-1050",
            title: "Bearing",
            status: "approved",
            priority: 3,
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch);
    const req = id();
    const result = await ok.decide(req, { kind: "merge", work_order_id: wo });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [
      {
        url: `/api/requests/${req}/decision`,
        body: { kind: "merge", work_order_id: wo },
      },
    ]);

    const offline = createTriageApi((async () => {
      throw new TypeError("offline");
    }) as typeof fetch);
    const failed = await offline.decide(req, { kind: "reject", reason: "x" });
    assert.deepEqual(failed, { ok: false, error: { error: "no_connection" } });
  });

  it("shows a form only on the waiting request it was opened for", () => {
    const asked = request();
    const opened = { form: "merge", request: asked.id } as const;
    assert.equal(openForm(opened, asked), "merge");
    assert.equal(openForm(null, asked), null);
    // A list read again: decided by someone else, gone, or another in its place.
    assert.equal(openForm(opened, { ...asked, state: "approved" }), null);
    assert.equal(openForm(opened, null), null);
    assert.equal(openForm(opened, request()), null);
  });

  it("lists the site's requests", async () => {
    const api = createTriageApi(
      (async () =>
        new Response(JSON.stringify({ requests: [request(), { id: "bad" }] }), {
          status: 200,
        })) as typeof fetch,
    );
    const result = await api.list("00000000-0000-4000-8000-000000000d02");
    assert.equal(result.ok && result.value.length, 1);
  });
});
