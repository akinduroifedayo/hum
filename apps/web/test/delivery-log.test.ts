import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deliveryDays,
  eventText,
  initialLog,
  logFooter,
  logReducer,
  logView,
  monoSegments,
  outcomeView,
  personChipLabel,
  recipientView,
  recordView,
  sameRecipient,
  showsChannelFilter,
  toggleOutcome,
} from "../src/delivery-log/model.ts";
import {
  createDeliveryLogApi,
  type DeliveryEntry,
  type DeliveryLogPage,
  deliveryLogQuery,
  type EmailDeliveryEntry,
  NO_DELIVERY_FILTERS,
  type PushDeliveryEntry,
  parseDeliveryLogPage,
  parseRecipients,
} from "../src/delivery-log-api.ts";

const TZ = "America/Chicago";
// 15:00 in Chicago on Tuesday 8 December 2026.
const NOW = new Date("2026-12-08T21:00:00Z");
const PERSON = "7c4d2f1e-0b3a-4c5d-8e9f-0a1b2c3d4e5f";

function push(over: Partial<PushDeliveryEntry> = {}): PushDeliveryEntry {
  return {
    id: "p1",
    created_at: "2026-12-08T16:12:00.000000Z",
    channel: "push",
    event: "work_assigned",
    recipient: { id: PERSON, name: "Dana Reyes" },
    outcome: "delivered",
    failure: null,
    attempt_count: 1,
    record: null,
    sealed: false,
    sealed_key_missing: null,
    ...over,
  };
}

function email(over: Partial<EmailDeliveryEntry> = {}): EmailDeliveryEntry {
  return {
    id: "e1",
    created_at: "2026-12-08T16:12:00.000000Z",
    channel: "email",
    event: "work_assigned",
    recipient: { id: PERSON, name: "Dana Reyes", address: "dana@example.com" },
    outcome: "delivered",
    failure: null,
    stopped: false,
    attempt_count: 1,
    record: null,
    ...over,
  };
}

function page(entries: DeliveryEntry[], next: string | null = null) {
  return { entries, total: 40, matched: 12, next } satisfies DeliveryLogPage;
}

describe("delivery log query", () => {
  it("sends only the filters that are set, outcomes in a fixed order", () => {
    assert.equal(deliveryLogQuery(NO_DELIVERY_FILTERS, null).toString(), "");
    const query = deliveryLogQuery(
      {
        channel: "email",
        outcomes: ["not_sent", "failed"],
        recipient: { kind: "person", id: PERSON, name: "Dana", address: null },
      },
      "cursor-1",
    );
    assert.equal(query.get("channel"), "email");
    assert.equal(query.get("outcome"), "failed,not_sent");
    assert.equal(query.get("person_id"), PERSON);
    assert.equal(query.get("recipient"), null);
    assert.equal(query.get("before"), "cursor-1");
  });

  it("filters every requester outside Hum, never by an address (#288)", () => {
    const query = deliveryLogQuery(
      { ...NO_DELIVERY_FILTERS, recipient: { kind: "outside" } },
      null,
    );
    assert.equal(query.toString(), "recipient=outside");
  });

  it("calls the site's log and recipients with q", async () => {
    const asked: string[] = [];
    const api = createDeliveryLogApi(async (input) => {
      asked.push(String(input));
      return new Response(
        JSON.stringify(
          String(input).includes("/recipients")
            ? { recipients: [] }
            : { entries: [], total: 0, matched: 0, next: null },
        ),
        { status: 200 },
      );
    });
    await api.list("site-1", { ...NO_DELIVERY_FILTERS, channel: "push" }, null);
    await api.recipients("site-1", "dana r");
    assert.deepEqual(asked, [
      "/api/sites/site-1/delivery-log?channel=push",
      "/api/sites/site-1/delivery-log/recipients?q=dana+r",
    ]);
  });
});

describe("delivery log parsing", () => {
  it("reads push and email rows from one page", () => {
    const parsed = parseDeliveryLogPage({
      entries: [
        { ...push(), failure: "relay_unreachable", outcome: "failed" },
        {
          ...email(),
          outcome: "failed",
          failure: {
            reason: "sign_in",
            code: "535",
            server: "smtp.example.com:587",
          },
          recipient: { id: null, name: null, address: null },
        },
      ],
      total: 2,
      matched: 2,
      next: null,
    });
    const [p, e] = parsed.entries;
    assert.equal(p?.channel, "push");
    assert.equal(p?.failure, "relay_unreachable");
    assert.equal(e?.channel, "email");
    assert.deepEqual(e?.channel === "email" && e.failure, {
      reason: "auth",
      code: "535",
      server: "smtp.example.com:587",
    });
  });

  it("never keeps a raw reply: only a 3-digit code survives", () => {
    const parsed = parseDeliveryLogPage({
      entries: [
        {
          ...email(),
          outcome: "failed",
          failure: "something_new",
          code: "550 5.7.1 relay denied for dana@example.com",
        },
      ],
      total: 1,
      matched: 1,
      next: null,
    });
    const row = parsed.entries[0];
    assert.ok(row?.channel === "email");
    assert.deepEqual(row.failure, {
      reason: "unknown",
      code: null,
      server: null,
    });
  });

  it("reads an unknown reason with a code as a refusal", () => {
    const parsed = parseDeliveryLogPage({
      entries: [
        { ...email(), outcome: "failed", failure: "new_kind", code: 554 },
      ],
      total: 1,
      matched: 1,
      next: null,
    });
    const row = parsed.entries[0];
    assert.ok(row?.channel === "email");
    assert.equal(row.failure?.reason, "refused");
    assert.equal(row.failure?.code, "554");
  });

  it("refuses a page whose counts are missing", () => {
    assert.throws(() => parseDeliveryLogPage({ entries: [], next: null }));
  });

  it("types people and the requesters outside Hum apart, keeping no address for them (#288)", () => {
    assert.deepEqual(
      parseRecipients({
        recipients: [
          { id: PERSON, name: "Dana Reyes" },
          { id: null, name: null, address: "sam@example.com" },
          { outside: true, address: "sam@example.com" },
        ],
      }),
      [
        { kind: "person", id: PERSON, name: "Dana Reyes", address: null },
        { kind: "outside" },
      ],
    );
  });

  it("drops an address a requester's row should never carry (#288)", () => {
    const parsed = parseDeliveryLogPage({
      entries: [
        email({
          recipient: { id: null, name: null, address: "sam@example.com" },
        }),
      ],
      total: 1,
      matched: 1,
      next: null,
    });
    const [row] = parsed.entries;
    assert.equal(row?.channel === "email" && row.recipient.address, null);
  });
});

describe("delivery log days", () => {
  it("groups by the site's calendar day, today labelled", () => {
    const days = deliveryDays(
      [
        push({ id: "a", created_at: "2026-12-08T16:00:00Z" }),
        // 23:30 on 7 Dec in Chicago, already 8 Dec in UTC.
        push({ id: "b", created_at: "2026-12-08T05:30:00Z" }),
        push({ id: "c", created_at: "2026-12-07T15:00:00Z" }),
      ],
      TZ,
      NOW,
    );
    assert.deepEqual(
      days.map((d) => [d.key, d.label, d.entries.map((e) => e.id)]),
      [
        ["2026-12-08", "Today · Tue 8 Dec", ["a"]],
        ["2026-12-07", "Mon 7 Dec", ["b", "c"]],
      ],
    );
  });
});

describe("delivery log rows", () => {
  it("names the requester email's event and recipient", () => {
    const row = email({
      event: "request_decided",
      recipient: { id: null, name: null, address: null },
    });
    assert.equal(eventText(row), "My request decided, or a message on it");
    assert.deepEqual(recipientView(row), {
      name: "Requester (outside Hum)",
      address: null,
      outside: true,
    });
    assert.equal(eventText(email({ event: "invite" })), "Invite");
  });

  it("names the requesters outside Hum on the Person chip, with no address (#288)", () => {
    const outside = { kind: "outside" } as const;
    assert.equal(personChipLabel(outside), "Person: Requester (outside Hum)");
    assert.equal(sameRecipient(outside, { kind: "outside" }), true);
  });

  it("names a request by its place and shows a dash with no record", () => {
    assert.equal(recordView(null), null);
    const view = recordView({
      kind: "request",
      code: null,
      title: "Warehouse aisle 12",
      target: null,
    });
    assert.equal(view?.label, "Request · Warehouse aisle 12");
    assert.equal(view?.target, null);
  });

  it("says why every failure and drop happened, in the source's words", () => {
    assert.equal(
      outcomeView(push({ outcome: "failed", failure: "relay_rate_limited" }))
        .detail,
      "Held by Hum’s push relay (rate limit). The inbox has it.",
    );
    const auth = outcomeView(
      email({
        outcome: "failed",
        failure: { reason: "auth", code: "535", server: null },
      }),
    );
    assert.equal(
      auth.detail,
      "The server refused the username or password (535). Check the sign-in, or replace the password.",
    );
    assert.deepEqual(auth.mono, ["535"]);
    assert.equal(
      outcomeView(email({ outcome: "not_sent" })).detail,
      "mail service turned off",
    );
    const parsed = parseDeliveryLogPage({
      entries: [{ ...email(), outcome: "failed", failure: "interrupted" }],
      total: 1,
      matched: 1,
      next: null,
    }).entries[0];
    assert.ok(parsed);
    assert.equal(
      outcomeView(parsed).detail,
      "Hum stopped before the server answered. Hum didn’t hear whether it left, and tries again while mail service is on.",
    );
  });

  it("names a scheduled report, and never blames the mail service for one Hum stopped (#1300)", () => {
    const [row] = parseDeliveryLogPage({
      entries: [
        {
          ...email(),
          event: "report_schedule",
          outcome: "not_sent",
          attempt_count: 0,
          stopped: true,
        },
      ],
      total: 1,
      matched: 1,
      next: null,
    }).entries;
    assert.ok(row);
    assert.equal(eventText(row), "Scheduled report");
    const { word, detail } = outcomeView(row);
    assert.deepEqual([word, detail], ["Not sent", null]);
  });

  it("marks retries, placeholders and Sealed text", () => {
    const view = outcomeView(
      push({ attempt_count: 3, sealed: true, sealed_key_missing: true }),
    );
    assert.equal(view.tried, "Tried 3 times");
    assert.equal(
      view.detail,
      "placeholder (this phone had no Sealed text key yet)",
    );
    assert.equal(view.sealed, true);
    assert.equal(outcomeView(push()).tried, null);
  });

  it("splits the server code out for mono", () => {
    assert.deepEqual(monoSegments("Refused (535). Check it.", ["535"]), [
      { text: "Refused (", mono: false },
      { text: "535", mono: true },
      { text: "). Check it.", mono: false },
    ]);
  });
});

describe("delivery log filters", () => {
  it("treats every outcome picked as all of them", () => {
    assert.deepEqual(toggleOutcome(["failed"], "not_sent"), [
      "failed",
      "not_sent",
    ]);
    assert.deepEqual(
      toggleOutcome(["sent", "delivered", "failed"], "not_sent"),
      [],
    );
  });

  it("keeps the Channel chip for kept email rows and an Email filter", () => {
    assert.equal(
      showsChannelFilter(false, NO_DELIVERY_FILTERS, [push()]),
      false,
    );
    assert.equal(
      showsChannelFilter(false, NO_DELIVERY_FILTERS, [email()]),
      true,
    );
    assert.equal(
      showsChannelFilter(
        false,
        { ...NO_DELIVERY_FILTERS, channel: "email" },
        [],
      ),
      true,
    );
  });
});

describe("delivery log state", () => {
  it("drops an answer to an older filter", () => {
    let state = initialLog();
    state = logReducer(state, { type: "reload" });
    const old = state.seq;
    state = logReducer(state, {
      type: "filters",
      filters: { ...NO_DELIVERY_FILTERS, outcomes: ["failed"] },
    });
    state = logReducer(state, {
      type: "loaded",
      seq: old,
      page: page([push({ id: "stale" })]),
      at: NOW.toISOString(),
    });
    assert.equal(state.status, "loading");
    state = logReducer(state, {
      type: "loaded",
      seq: state.seq,
      page: page([push({ id: "fresh" })], "c1"),
      at: NOW.toISOString(),
    });
    assert.deepEqual(
      state.entries.map((e) => e.id),
      ["fresh"],
    );
    assert.equal(logView(state, true), "list");
  });

  it("appends older pages once, for the cursor that asked", () => {
    let state = logReducer(initialLog(), {
      type: "loaded",
      seq: 0,
      page: page([push({ id: "a" })], "c1"),
      at: NOW.toISOString(),
    });
    state = logReducer(state, { type: "more" });
    state = logReducer(state, {
      type: "moreLoaded",
      seq: 0,
      before: "elsewhere",
      page: page([push({ id: "x" })]),
    });
    assert.equal(state.entries.length, 1);
    state = logReducer(state, {
      type: "moreLoaded",
      seq: 0,
      before: "c1",
      page: page([push({ id: "a" }), email({ id: "a" }), push({ id: "b" })]),
    });
    assert.deepEqual(
      state.entries.map((e) => [e.channel, e.id]),
      [
        ["push", "a"],
        ["email", "a"],
        ["push", "b"],
      ],
    );
    assert.equal(logFooter(state).kind, "end");
  });

  it("keeps loaded rows when older entries fail", () => {
    let state = logReducer(initialLog(), {
      type: "loaded",
      seq: 0,
      page: page([push()], "c1"),
      at: NOW.toISOString(),
    });
    state = logReducer(state, { type: "more" });
    state = logReducer(state, { type: "moreFailed", seq: 0, before: "c1" });
    assert.equal(state.more, "failed");
    assert.equal(state.entries.length, 1);
    assert.equal(logFooter(state).kind, "more");
  });

  it("tells empty from no matches, and offline before any load", () => {
    const loaded = (total: number) =>
      logReducer(initialLog(), {
        type: "loaded",
        seq: 0,
        page: { entries: [], total, matched: 0, next: null },
        at: NOW.toISOString(),
      });
    assert.equal(logView(loaded(0), true), "empty");
    assert.equal(logView(loaded(5), true), "noMatches");
    assert.equal(logView(initialLog(), false), "offline");
  });

  it("drops a person picked at another site", () => {
    const state = logReducer(
      initialLog({
        channel: "email",
        outcomes: [],
        recipient: { kind: "outside" },
      }),
      { type: "site" },
    );
    assert.equal(state.filters.recipient, null);
    assert.equal(state.filters.channel, "email");
    assert.equal(state.seq, 1);
  });
});
