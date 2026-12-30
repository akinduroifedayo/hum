import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WebhookInstall, WebhookLogRow } from "@hum/session";
import { webhookEventGroups } from "../src/webhook-events.ts";
import {
  createWebhookLogApi,
  type WebhookLogFilters,
  type WebhookState,
} from "../src/webhooks/delivery/api.ts";
import {
  allSkipped,
  emptyTriesText,
  eventText,
  happenedText,
  initialWebhookLog,
  NO_WEBHOOK_FILTERS,
  recordOf,
  resendNotice,
  resultChip,
  resultView,
  toggleResult,
  waitReason,
  webhookChoices,
  webhookLogReducer,
  webhookLogView,
  webhookName,
} from "../src/webhooks/delivery/model.ts";

const zone = "America/Chicago";
const row = (over: Partial<WebhookLogRow> = {}): WebhookLogRow => ({
  id: "d1",
  webhook_id: "w1",
  name: "Line board",
  removed: false,
  event: "work_reopened",
  record_table: "work_order",
  record_id: "r1",
  created_at: "2026-12-24T15:20:00.000Z",
  made_at: null,
  reached_at: "2026-12-24T15:20:00.000Z",
  result: "accepted",
  skipped: null,
  attempts: 1,
  next_try: null,
  outcome: "accepted",
  status: 200,
  refusal: null,
  ...over,
});
const answers = (body: unknown, status = 200) => {
  const asked: string[] = [];
  const api = createWebhookLogApi(async (input, init) => {
    asked.push(`${init?.method} ${input}`);
    return Response.json(body, { status });
  });
  return { api, asked };
};

describe("webhook delivery log API", () => {
  it("asks for the results, one webhook and the next page", async () => {
    const page = {
      deliveries: [row()],
      total: 9,
      skipped_count: 2,
      off_since: null,
      next: "c",
    };
    const { api, asked } = answers(page);
    const result = await api.list(
      "s 1",
      {
        results: ["failed", "skipped"],
        webhookId: "w1",
      },
      "a+b",
    );
    assert.deepEqual(result, { ok: true, value: page });
    await api.list("s", NO_WEBHOOK_FILTERS, null);
    assert.deepEqual(asked, [
      "GET /api/sites/s%201/webhooks/deliveries?webhook_id=w1&result=failed%2Cskipped&before=a%2Bb",
      "GET /api/sites/s/webhooks/deliveries",
    ]);
  });

  it("drops an address, a payload and a secret it was never meant to get", async () => {
    const list = answers({
      webhooks: [
        {
          id: "w1",
          name: "Line board",
          address: "https://canary.test/path",
          off: { reason: "paused", since: "x" },
        },
      ],
    });
    assert.deepEqual(await list.api.webhooks("s"), {
      ok: true,
      value: [{ id: "w1", name: "Line board", off: "paused", off_since: "x" }],
    });
    const detail = await answers({
      delivery: { ...row(), payload: "canary", secret: "canary" },
      tries: [
        {
          at: "t",
          outcome: "no_answer",
          manual: true,
          by_name: "Ada",
          body: "canary",
        },
      ],
    }).api.detail("s", "d1");
    assert.doesNotMatch(JSON.stringify(detail), /canary/);
  });

  it("reads which deliveries Hum didn't get to", async () => {
    const answer = {
      sent: ["d1"],
      skipped: [],
      unreached: ["d2"],
      replayed: false,
    };
    assert.deepEqual(
      await answers(answer).api.resend("s", { intent: "i", ids: ["d1", "d2"] }),
      { ok: true, value: answer },
    );
  });

  it("keeps a named refusal, and reads a strange answer as a failure", async () => {
    assert.deepEqual(
      await answers({ error: "webhook_off" }, 409).api.resend("s", {
        intent: "i",
        ids: ["d1"],
      }),
      { ok: false, error: { error: "webhook_off" } },
    );
    assert.deepEqual(
      await answers({ deliveries: [{}] }).api.list(
        "s",
        NO_WEBHOOK_FILTERS,
        null,
      ),
      {
        ok: false,
        error: { error: "server_error", status: 200 },
      },
    );
  });
});

describe("webhook delivery log rows", () => {
  const said = (
    over: Partial<WebhookLogRow>,
    install: WebhookInstall = "self_host",
  ) => {
    const view = resultView(row(over), install);
    return [view.word, view.detail, view.tried].filter(Boolean).join(" | ");
  };
  it("distinguishes missing answers from deliveries that never started", async () => {
    const waiting = row({
      result: "retry",
      attempts: 0,
      status: null,
      outcome: null,
    });
    assert.equal(emptyTriesText(waiting), "Not tried yet.");
    for (const result of ["retry", "skipped"] as const) {
      const delivery = {
        ...waiting,
        result,
        possible_dispatch: true,
        next_try: result === "retry" ? waiting.created_at : null,
        skipped: result === "skipped" ? "paused" : null,
      };
      const detail = await answers({ delivery, tries: [] }).api.detail(
        "s",
        "d1",
      );
      assert.ok(detail.ok);
      assert.equal(emptyTriesText(detail.value.delivery), "Not recorded");
      assert.equal(
        said(detail.value.delivery),
        result === "retry" ? "No outcome yet" : "Skipped | Webhook was paused",
      );
    }
  });
  it("words each result", () => {
    assert.equal(said({}), "Accepted | 200");
    assert.equal(said({ attempts: 3 }), "Accepted | 200 | Tried 3 times.");
    assert.equal(
      said({
        result: "retry",
        outcome: "not_accepted",
        status: 503,
        attempts: 4,
      }),
      "Trying again | Answered 503. | Tried 4 times.",
    );
    assert.equal(
      said({ result: "retry", outcome: null, status: null, attempts: 0 }),
      "Waiting to be sent",
    );
    assert.equal(
      said({
        result: "failed",
        outcome: "no_answer",
        status: null,
        attempts: 10,
      }),
      "Failed | No answer. | Tried 10 times.",
    );
    // A skipped row says why, not how an earlier try went.
    assert.equal(
      said({
        result: "skipped",
        skipped: "paused",
        outcome: "not_accepted",
        status: 503,
      }),
      "Skipped | Webhook was paused",
    );
    assert.equal(
      said({ result: "skipped", skipped: "workspace", outcome: null }),
      "Skipped | Workspace was read-only",
    );
    assert.equal(
      said({ result: "skipped", skipped: "a_new_reason", outcome: null }),
      "Skipped | Hum didn’t send it",
    );
  });

  it("says a private address by what the install can do about it", () => {
    const refused = {
      result: "failed",
      outcome: "refused",
      status: null,
      refusal: "private_address",
    } as const;
    assert.match(said(refused), /your own network/);
    assert.match(
      said(refused, "cloud"),
      /Hum Cloud can only reach public ones/,
    );
    assert.equal(
      said(refused, "unstated"),
      "Failed | This address is inside a private network.",
    );
  });

  it("links only the records Hum's logs can open, and gives a test none", () => {
    assert.deepEqual(recordOf(row()), {
      label: "Work order",
      target: { kind: "work_order", id: "r1" },
    });
    assert.deepEqual(recordOf(row({ record_table: "vendor" })), {
      label: "Vendor",
      target: null,
    });
    assert.equal(
      recordOf(row({ event: "test", record_table: null, record_id: null })),
      null,
    );
    assert.equal(webhookName(row({ removed: true })), "Line board, removed");
  });

  it("shows both times only for an event made with no signal", () => {
    const now = new Date("2026-12-24T18:00:00Z");
    assert.equal(happenedText(row(), zone, now), null);
    assert.equal(
      happenedText(row({ made_at: "2026-12-24T14:05:00Z" }), zone, now),
      "Happened Today 08:05. Reached Hum Today 09:20.",
    );
  });
});

describe("when sending again waits", () => {
  const ask = {
    rows: [row()],
    webhooks: [
      { id: "w1", name: "Line board", off: null, off_since: null },
    ] as WebhookState[],
    online: true,
    readOnly: false,
    resend: { kind: "idle" } as const,
  };
  const off = (reason: WebhookState["off"]) =>
    waitReason({
      ...ask,
      webhooks: [{ id: "w1", name: "Line board", off: reason, off_since: "x" }],
    });
  it("gives the reason", () => {
    assert.equal(waitReason(ask), null);
    assert.equal(off("paused"), "Line board is paused. Resume it first.");
    assert.equal(
      off("failures"),
      "Line board is switched off. Switch it on first.",
    );
    assert.equal(
      off("restore"),
      "Switch Line board on with its new signing secret first.",
    );
    assert.match(waitReason({ ...ask, online: false }) ?? "", /connection/);
    assert.match(waitReason({ ...ask, readOnly: true }) ?? "", /read-only/);
    assert.match(
      waitReason({ ...ask, rows: Array(101).fill(row()) }) ?? "",
      /100 at a time/,
    );
    assert.match(
      waitReason({
        ...ask,
        resend: { kind: "unknown", ids: ["d9"], why: "no_reply" },
      }) ?? "",
      /hasn’t settled/,
    );
  });
});

describe("what a send came to", () => {
  const detail = (id: string, outcome: WebhookLogRow["outcome"]) => ({
    delivery: row({ id, outcome }),
    tries: [],
  });
  it("counts by delivery, and points at the ones to look at", () => {
    const notice = resendNotice({
      kind: "done",
      ids: ["a", "b", "c", "d"],
      answer: { sent: ["a", "b", "c"], skipped: ["d"], replayed: false },
      details: [detail("a", "accepted"), detail("b", "not_accepted")],
    });
    assert.deepEqual(notice?.ids, ["b", "d"]);
    assert.equal(notice?.tone, "warning");
    assert.equal(
      notice?.text,
      "3 deliveries were sent again. 1 was accepted. 1 wasn’t accepted. 1 result couldn’t be loaded. Refresh to see it. 1 wasn’t sent. What its webhook runs as may not see it, the webhook may have changed, or a try was already on its way.",
    );
  });
  it("names the ones Hum didn't get to, as not sent", () => {
    const notice = resendNotice({
      kind: "done",
      ids: ["a", "b", "c"],
      answer: {
        sent: ["a"],
        skipped: [],
        unreached: ["b", "c"],
        replayed: false,
      },
      details: [detail("a", "accepted")],
    });
    assert.deepEqual(notice?.ids, ["b", "c"]);
    assert.equal(notice?.tone, "warning");
    assert.match(
      notice?.text ?? "",
      /1 was accepted\. Hum couldn’t send 2 this time\. You can send them again\.$/,
    );
  });
  it("says why nothing was sent", () => {
    const refused = (error: "workspace_read_only" | "delivery_unavailable") =>
      resendNotice({ kind: "refused", ids: ["a"], error })?.text;
    assert.equal(
      refused("workspace_read_only"),
      "Nothing was sent. This workspace is read-only, so webhooks send nothing.",
    );
    assert.equal(
      refused("delivery_unavailable"),
      "Nothing was sent. This version of Hum can’t send it yet.",
    );
  });
  it("says a repeated request sent nothing twice", () => {
    assert.match(
      resendNotice({
        kind: "done",
        ids: ["a"],
        answer: { sent: ["a"], skipped: [], replayed: true },
        details: [detail("a", "accepted")],
      })?.text ?? "",
      /already been sent again. Hum didn’t send it twice/,
    );
  });
});

describe("webhook delivery log state", () => {
  const page = (rows: WebhookLogRow[], next: string | null = null) => ({
    deliveries: rows,
    total: rows.length,
    skipped_count: 0,
    off_since: null,
    next,
  });
  const at = "2026-12-24T18:00:00Z";
  const loaded = (rows: WebhookLogRow[], next: string | null = null) =>
    webhookLogReducer(initialWebhookLog(NO_WEBHOOK_FILTERS), {
      type: "loaded",
      seq: 0,
      page: page(rows, next),
      at,
    });

  it("picks several results, and every one is the same as none", () => {
    assert.deepEqual(toggleResult(["skipped"], "failed"), [
      "failed",
      "skipped",
    ]);
    assert.deepEqual(toggleResult(["failed", "skipped"], "failed"), [
      "skipped",
    ]);
    assert.deepEqual(
      toggleResult(["accepted", "retry", "skipped"], "failed"),
      [],
    );
  });

  it("asks again when only the webhook or one of the results changes", () => {
    const first = initialWebhookLog({
      results: ["failed", "skipped"],
      webhookId: "w1",
    });
    const to = (filters: Partial<typeof first.filters>) =>
      webhookLogReducer(first, {
        type: "filters",
        filters: { ...first.filters, ...filters },
      });
    assert.equal(to({}), first);
    assert.equal(to({ webhookId: "w2" }).seq, 1);
    assert.equal(to({ results: ["skipped"] }).seq, 1);
  });

  it("drops an answer to an older filter, and the ticks with it", () => {
    let state = loaded([row()]);
    state = webhookLogReducer(state, { type: "choose", ids: ["d1"], on: true });
    state = webhookLogReducer(state, {
      type: "filters",
      filters: { ...NO_WEBHOOK_FILTERS, results: ["failed"] },
    });
    assert.equal(state.chosen.size, 0);
    assert.equal(
      webhookLogReducer(state, {
        type: "loaded",
        seq: 0,
        page: page([row()]),
        at,
      }),
      state,
    );
    state = webhookLogReducer(state, {
      type: "loaded",
      seq: 1,
      page: page([]),
      at,
    });
    assert.equal(webhookLogView(state, true), "noMatches");
  });

  it("adds an older page without repeating a row, and keeps a resent row's place", () => {
    let state = loaded([row({ id: "a" }), row({ id: "b" })], "next");
    state = webhookLogReducer(state, { type: "more" });
    state = webhookLogReducer(state, {
      type: "moreLoaded",
      seq: 0,
      page: page([row({ id: "b" }), row({ id: "c" })]),
    });
    state = webhookLogReducer(state, {
      type: "rows",
      rows: [row({ id: "b", result: "failed" }), row({ id: "elsewhere" })],
    });
    assert.deepEqual(
      state.rows.map(({ id, result }) => [id, result]),
      [
        ["a", "accepted"],
        ["b", "failed"],
        ["c", "accepted"],
      ],
    );
  });

  it("shows nothing it loaded once the role is gone, even if an answer is late", () => {
    let state = webhookLogReducer(loaded([row()]), { type: "refused" });
    state = webhookLogReducer(state, {
      type: "loaded",
      seq: 0,
      page: page([row()]),
      at,
    });
    state = webhookLogReducer(state, {
      type: "webhooks",
      webhooks: [{ id: "w1", name: "Line board", off: null, off_since: null }],
    });
    assert.equal(state.rows.length, 0);
    assert.equal(state.webhooks.length, 0);
    assert.equal(webhookLogView(state, true), "refused");
  });

  it("offers the site's webhooks, then removed ones that still have rows", () => {
    assert.deepEqual(
      webhookChoices({
        webhooks: [
          { id: "w1", name: "Line board", off: null, off_since: null },
        ],
        rows: [
          row(),
          row({ webhook_id: "w2", name: "Old feed", removed: true }),
        ],
      }),
      [
        { id: "w1", name: "Line board" },
        { id: "w2", name: "Old feed, removed" },
      ],
    );
  });
});

describe("a delivery's event", () => {
  it("reads as the event picked for the webhook, not as the reader's own notice", () => {
    for (const { kind, label } of webhookEventGroups().flatMap(
      ({ events }) => events,
    ))
      assert.equal(eventText(kind), label, kind);
  });

  it("tells the approval events apart", () => {
    assert.deepEqual(
      [
        "approval_waiting",
        "approval_approved",
        "approval_rejected",
        "approval_reassigned",
        "work_commented",
      ].map(eventText),
      [
        "Work order waiting for approval",
        "Work order approved",
        "Work order approval rejected",
        "Work order approval reassigned",
        "Comment added to a work order",
      ],
    );
  });

  it("still names a test, a known event no longer offered and an unknown one", () => {
    assert.deepEqual(
      ["test", "approval_upgrade_summary", "from_a_newer_hum"].map(eventText),
      ["Test", "Approvals waiting for me", "Event"],
    );
  });
});

describe("the log opened from `2 events skipped`", () => {
  const since = "2026-12-24T09:00:00.000Z";
  const opened: WebhookLogFilters = {
    webhookId: "w1",
    results: [],
    skippedSinceOff: 2,
  };
  const plain: WebhookLogFilters = { webhookId: "w1", results: ["skipped"] };
  const skipped = (id: string) => row({ id, result: "skipped" });
  const page = (
    ids: string[],
    { off_since = since as string | null, total = ids.length, next = "" } = {},
  ) => ({
    deliveries: ids.map(skipped),
    total,
    skipped_count: total,
    off_since,
    next: next || null,
  });
  const at = "2026-12-24T18:00:00Z";
  const loaded = (answer = page(["a", "b"])) =>
    webhookLogReducer(initialWebhookLog(opened), {
      type: "loaded",
      seq: 0,
      page: answer,
      at,
    });
  const hook = (off_since: string | null): WebhookState => ({
    id: "w1",
    name: "Line board",
    off: off_since ? "paused" : null,
    off_since,
  });

  it("asks the server which those are, and sends it no time", async () => {
    const { api, asked } = answers(page(["a", "b"]));
    await api.list("s", opened, null);
    await api.list("s", opened, "c");
    assert.deepEqual(asked, [
      "GET /api/sites/s/webhooks/deliveries?webhook_id=w1&skipped_since_off=true",
      "GET /api/sites/s/webhooks/deliveries?webhook_id=w1&skipped_since_off=true&before=c",
    ]);
  });

  it("says so in the Result chip, with nothing ticked in its menu", () => {
    assert.deepEqual(resultChip(opened), {
      value: "2 events skipped",
      ticked: [],
    });
    assert.equal(
      resultChip({ ...opened, skippedSinceOff: 1 }).value,
      "1 event skipped",
    );
    assert.deepEqual(resultChip(plain), {
      value: "Skipped",
      ticked: ["skipped"],
    });
    assert.deepEqual(resultChip(NO_WEBHOOK_FILTERS), {
      value: null,
      ticked: ["any"],
    });
  });

  it("takes its number from each answer", () => {
    let state = loaded(page(["b"], { total: 3, next: "c" }));
    assert.equal(state.filters.skippedSinceOff, 3);
    state = webhookLogReducer(state, { type: "more" });
    state = webhookLogReducer(state, {
      type: "moreLoaded",
      seq: 0,
      page: page(["a"], { total: 4 }),
    });
    assert.equal(state.filters.skippedSinceOff, 4);
    assert.deepEqual(
      state.rows.map(({ id }) => id),
      ["b", "a"],
    );
  });

  it("keeps it through Refresh, a tick and a resend", () => {
    let state = loaded();
    state = webhookLogReducer(state, { type: "choose", ids: ["a"], on: true });
    state = webhookLogReducer(state, {
      type: "rows",
      rows: [row({ id: "a" })],
    });
    state = webhookLogReducer(state, {
      type: "webhooks",
      webhooks: [hook(since)],
    });
    assert.equal(state.seq, 0);
    assert.deepEqual(state.filters, opened);
    state = webhookLogReducer(state, { type: "reload" });
    assert.equal(state.status, "loading");
    assert.deepEqual(state.filters, opened);
  });

  it("ends with the chip's ×, a choice in either chip, and Clear filters", () => {
    const after = (patch: Partial<WebhookLogFilters>) => {
      const state = webhookLogReducer(loaded(), {
        type: "filters",
        filters: { ...allSkipped(opened), ...patch },
      });
      assert.equal(state.seq, 1);
      return state.filters;
    };
    assert.deepEqual(after({ results: [] }), { webhookId: "w1", results: [] });
    assert.deepEqual(
      after({ results: toggleResult(opened.results, "skipped") }),
      plain,
    );
    assert.deepEqual(
      after({ results: toggleResult(opened.results, "failed") }),
      { webhookId: "w1", results: ["failed"] },
    );
    for (const webhookId of ["w1", "w2", null])
      assert.deepEqual(after({ webhookId }), {
        webhookId,
        results: ["skipped"],
      });
    assert.deepEqual(after(NO_WEBHOOK_FILTERS), NO_WEBHOOK_FILTERS);
  });

  it("is plain Skipped when the webhook is on by the time the log answers", () => {
    const state = loaded(page(["a", "b", "c"], { off_since: null }));
    assert.deepEqual(state.filters, plain);
    assert.equal(state.rows.length, 3);
    assert.equal(state.status, "loaded");
  });

  it("starts again, rather than mix two pauses, when an older page is from another", () => {
    for (const off_since of ["2026-12-24T17:00:00.000Z", null]) {
      let state = loaded(page(["b"], { total: 2, next: "c" }));
      state = webhookLogReducer(state, { type: "more" });
      state = webhookLogReducer(state, {
        type: "moreLoaded",
        seq: 0,
        page: page(["z"], { off_since }),
      });
      assert.equal(state.status, "loading");
      assert.equal(state.seq, 1);
      assert.deepEqual(state.rows, []);
    }
  });

  it("starts again when the webhook is found on, off again or gone", () => {
    for (const webhooks of [
      [hook(null)],
      [hook("2026-12-24T17:00:00.000Z")],
      [],
    ]) {
      const state = webhookLogReducer(loaded(), { type: "webhooks", webhooks });
      assert.equal(state.status, "loading");
      assert.equal(state.seq, 1);
      assert.equal(state.webhooks, webhooks);
    }
    const other = webhookLogReducer(
      { ...loaded(), filters: plain, offSince: null },
      { type: "webhooks", webhooks: [hook(since)] },
    );
    assert.equal(other.status, "loaded");
  });
});
