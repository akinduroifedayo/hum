import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AutomationRuleChoices,
  type AutomationRuleInput,
  type Role,
  type RuleDraftReply,
  type RuleEventKind,
  readNewAutomationRule,
  ruleEventConditions,
} from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import {
  createRuleDraftProofs,
  createRuleDrafts,
  reviewRuleDraft,
} from "../src/automation-draft.ts";
import {
  openInRule,
  type RuleDraftAnswer,
  readRuleDraftAnswer,
  readRuleRequest,
  ruleDraftPayload,
  settleRuleDraft,
} from "../src/automation-draft-answer.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { count, type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const ASKED = "When a breakdown is created on Line 3, tell Crew B";
type Draft = Extract<RuleDraftAnswer, { outcome: "draft" }>;
const answer = (over: Partial<Draft> = {}): Draft => ({
  outcome: "draft",
  name: "Line 3 breakdowns",
  event: { value: "work_order_created", said: "is created" },
  conditions: [
    { kind: "work_type", value: "breakdown", said: "breakdown" },
    { kind: "location", said: "Line 3" },
  ],
  actions: [
    {
      kind: "notify",
      said: "tell",
      recipients: [{ kind: "crew", said: "Crew B" }],
    },
  ],
  ...over,
});
const MANAGED = parseAiConfig(
  {
    install: "cloud",
    managed: {
      id: "sample",
      label: "Sample provider",
      base_url: "https://ai.example.test",
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    },
  },
  { HUM_AI_MANAGED_KEY: "sample-key" },
);

describe("the words, before anything is sent", () => {
  for (const [words, reason] of [
    ["When a breakdown is created, close it and tell Crew B", "status"],
    ["When a breakdown is created, clo\u200Bse it", "status"],
    ["When a breakdown is created, mark it complete", "status"],
    ["When a breakdown is created then set its priority to P1", "priority"],
    ["When a PM is created, mark the permit as met", "readiness_met"],
    ["When an asset is changed, reduce the stock of seals", "stock"],
    ["When a breakdown is created, order a new seal", "purchasing"],
    ["When a location is created, approve all requests", "request_decision"],
    ["When an asset is changed, delete its PMs", "delete"],
    ["When an asset is changed, overwrite the crew", "overwrite"],
    ["When a breakdown is created, skip the lockout step", "safety"],
    ["When a breakdown is created, call https://hook.example.test/x", "secret"],
    ["Tell Crew B, the password is sample123", "secret"],
    ["Tell Crew B, the password is swordfish", "secret"],
    ["Tell Crew B, swordfish is the password", "secret"],
    ["Tell Crew B, api key: abcdefgh", "secret"],
    ["Tell Crew B, DB_PASSWORD=swordfish", "secret"],
    ["Tell Crew B, the token is abcdefgh", "secret"],
    ["When a breakdown is created set its priority to P1", "priority"],
    ["When a breakdown is created, it is set to planned", "status"],
    ["When a work order is changed to delete it", "delete"],
    ["When a breakdown is created make sure it is set to planned", "status"],
    ["When a work order is put on hold, mark it complete", "status"],
    ["When a breakdown is created, issue a seal from stock", "stock"],
  ] as const)
    it(`declines "${words}" as ${reason}`, () => {
      assert.deepEqual(readRuleRequest(words), { refused: reason });
    });

  for (const words of [
    ASKED,
    "Tell the Planner whenever a work order is closed on Line 3",
    "When an emergency work order is raised, notify Dana Sample",
    "When a priority 1 work order is created, raise a work order",
    "When a pump is changed, suggest a purchase request for a seal",
    "When a work order is put on hold, tell Crew B",
    "When a work order is set to planned, tell Crew B",
    "Tell Crew B when a work order is moved to complete",
    "When people raise a high priority work order, tell Dana",
    "When an issue is raised in the stock room, tell Crew B",
    "When the token reader is changed, tell Crew B",
  ])
    it(`reads "${words}"`, () => {
      assert.deepEqual(readRuleRequest(words), { request: words });
    });

  it("refuses what isn't words", () => {
    for (const words of [null, 7, "", "  ", "123", "a".repeat(1001)])
      assert.equal(readRuleRequest(words), null);
  });
});

describe("the provider's answer", () => {
  const thing = (name: string, code: string | null = null) => ({
    id: randomUUID(),
    code,
    name,
    work_type: null,
    parent_id: null,
    meter: null,
  });
  const line = thing("Line 3");
  const packer = thing("Line 3 packer", "P-101");
  const crew = thing("Crew B");
  const choices: AutomationRuleChoices = {
    sub_type: [],
    asset: [packer],
    asset_type: [],
    location: [line, thing("Line 4"), thing("Store"), thing("Store")],
    crew: [crew, thing("Storekeepers")],
    shift: [],
    raised_by: [],
    lead: [],
    part: [],
    webhook: [],
    meter: [],
    checklist_template: [],
    person: [],
  };
  const settle = (request: string, over: Partial<Draft>) =>
    settleRuleDraft(request, answer(over), choices);

  it("is refused whole for an extra key, advice, an ID or an unknown action", () => {
    assert.ok(readRuleDraftAnswer(answer()));
    for (const raw of [
      null,
      "Tell Crew B",
      { ...answer(), advice: "Isolate the pump first" },
      { ...answer(), state: "on" },
      { outcome: "declined", reason: "Because" },
      { outcome: "declined", reason: "status", advice: "Close it by hand" },
      { ...answer(), actions: [{ kind: "close_work_order", said: "tell" }] },
      { ...answer(), actions: [{ kind: "notify", said: "tell" }] },
      { ...answer(), conditions: [{ kind: "crew", id: crew.id, said: "x" }] },
      { ...answer(), actions: undefined },
    ])
      assert.equal(readRuleDraftAnswer(raw), null, JSON.stringify(raw));
  });

  it("is refused whole for a quote not in the words, or a value no rule has", () => {
    for (const over of [
      { event: { value: "work_order_created", said: "is finished" } },
      { event: { value: "stock_changed", said: "is created" } },
      {
        conditions: [{ kind: "work_type", value: "magic", said: "breakdown" }],
      },
      { conditions: [{ kind: "stock", value: "0", said: "breakdown" }] },
      { conditions: [{ kind: "location", value: line.id, said: "Line 3" }] },
      {
        actions: [
          {
            kind: "notify" as const,
            said: "tell",
            recipients: [{ kind: "role", value: "Requester", said: "Crew B" }],
          },
        ],
      },
    ])
      assert.equal(settle(ASKED, over), null, JSON.stringify(over));
  });

  const reasons = (request: string, over: Partial<Draft>) =>
    settle(request, over)?.unsettled.map((u) => [u.field, u.kind, u.reason]);

  it("leaves a record it can't tell apart, or can't find, to the person", () => {
    const at = (said: string) => ({ conditions: [{ kind: "location", said }] });
    const on = (place: string) =>
      `a breakdown is created on ${place}, tell Crew B`;
    assert.deepEqual(reasons(on("Store"), { ...at("Store"), name: null }), [
      ["conditions", "location", "ambiguous"],
      ["name", null, "missing"],
      ["request", null, "not_used"],
    ]);
    for (const place of ["Line 9", "Line 3 packer"])
      assert.deepEqual(
        reasons(on(place), {
          ...at(place),
          conditions: [
            ...at(place).conditions,
            { kind: "work_type", value: "breakdown", said: "breakdown" },
          ],
          name: "Breakdowns",
        }),
        [["conditions", "location", "not_found"]],
        place,
      );
  });

  it("says so for an “or”, a condition that doesn't fit, one status and words left over", () => {
    assert.deepEqual(
      settle("When a work order is created on Line 3 or Line 4, tell Crew B", {
        name: null,
        event: { value: "work_order_created", said: "work order is created" },
        conditions: [
          { kind: "location", said: "Line 3" },
          { kind: "location", said: "Line 4" },
        ],
      }),
      {
        draft: {
          name: null,
          event: "work_order_created",
          conditions: [],
          actions: [
            { kind: "notify", people: [], roles: [], crews: [crew.id] },
          ],
        },
        unsettled: [
          ["conditions", "location", "Line 3", "more_than_one"],
          ["conditions", "location", "Line 4", "more_than_one"],
          ["name", null, null, "missing"],
          ["request", null, "or", "not_used"],
        ].map(([field, kind, said, reason]) => ({ field, kind, said, reason })),
      },
    );
    assert.deepEqual(
      reasons("When an asset is changed with Crew B, tell Crew B", {
        name: "Asset changed",
        event: { value: "asset_changed", said: "asset is changed" },
        conditions: [{ kind: "crew", said: "Crew B" }],
      }),
      [["conditions", "crew", "does_not_fit_event"]],
    );
    assert.deepEqual(
      reasons("When a work order is Closed except on Line 3, tell Crew B", {
        name: "Closed",
        event: {
          value: "work_order_status_moved",
          said: "work order is Closed",
        },
        conditions: [],
      }),
      [
        ["event", null, "any_status"],
        ["request", null, "not_used"],
      ],
    );
  });

  const leftOver = (request: string, over: Partial<Draft>) =>
    settle(request, { name: null, ...over })
      ?.unsettled.filter((u) => u.reason === "not_used")
      .map((u) => u.said);

  describe("a quote can't hide words the draft doesn't honour", () => {
    const breakdownOn = (said: string) => ({
      conditions: [
        { kind: "work_type", value: "breakdown", said: "breakdown" },
        { kind: "location", said },
      ],
    });
    for (const [request, over, left] of [
      [
        "When a breakdown is created not on Line 3, tell Crew B",
        breakdownOn("not on Line 3"),
        ["not"],
      ],
      [
        "When a breakdown is created on Line 3 crusher, tell Crew B",
        breakdownOn("Line 3 crusher"),
        ["crusher"],
      ],
      [
        "When a breakdown is created on Line 3 or is urgent, tell Crew B",
        {
          conditions: [
            ...breakdownOn("on Line 3").conditions,
            { kind: "urgency", value: "high", said: "or is urgent" },
          ],
        },
        ["or"],
      ],
      [
        "When a breakdown is created on Line 3, don't tell Crew B",
        {
          actions: [
            {
              kind: "notify" as const,
              said: "don't tell Crew B",
              recipients: [{ kind: "crew", said: "Crew B" }],
            },
          ],
        },
        ["don't"],
      ],
      [
        "When a breakdown is created on Line 4, tell Crew B",
        {
          event: { value: "work_order_created", said: "is created on Line 4" },
          conditions: breakdownOn("").conditions.slice(0, 1),
        },
        ["Line 4"],
      ],
    ] as const)
      it(request, () => {
        assert.deepEqual(leftOver(request, over as Partial<Draft>), left);
      });
  });

  const tell = (
    said: string,
    kind = "crew",
    to = "Crew B",
    value?: string,
  ) => ({
    actions: [
      {
        kind: "notify" as const,
        said,
        recipients: [{ kind, said: to, ...(value && { value }) }],
      },
    ],
  });
  const breakdowns = [
    { kind: "work_type", value: "breakdown", said: "breakdown" },
  ];

  describe("no quote covers a word Hum doesn't know for that part", () => {
    for (const [request, over, left] of [
      [
        "When a breakdown is created on Line 9, tell Crew B",
        {
          event: { value: "work_order_created", said: "is created on Line 9" },
          conditions: breakdowns,
        },
        ["Line 9"],
      ],
      [
        "When a breakdown on Line 9 is created, tell Crew B",
        {
          conditions: [{ ...breakdowns[0], said: "breakdown on Line 9" }],
        },
        ["Line 9"],
      ],
      [
        "When a breakdown is created tell Crew B on Line 9",
        { conditions: breakdowns, ...tell("tell Crew B on Line 9") },
        ["Line 9"],
      ],
      [
        "When a breakdown is created tell the Planner on Line 9",
        {
          conditions: breakdowns,
          ...tell("tell", "role", "the Planner on Line 9", "Planner"),
        },
        ["Line 9"],
      ],
      [
        "When a high urgency breakdown on Line 9 is created, tell Crew B",
        {
          conditions: [
            ...breakdowns,
            {
              kind: "urgency",
              value: "high",
              said: "high urgency breakdown on Line 9",
            },
          ],
        },
        ["Line 9"],
      ],
      [
        "When a priority 1 breakdown on Line 9 is created, tell Crew B",
        {
          conditions: [
            ...breakdowns,
            {
              kind: "priority",
              value: 1,
              said: "priority 1 breakdown on Line 9",
            },
          ],
        },
        ["Line 9"],
      ],
      [
        "When a criticality A asset on Line 9 is changed, tell Crew B",
        {
          event: { value: "asset_changed", said: "is changed" },
          conditions: [
            {
              kind: "criticality",
              value: "A",
              said: "criticality A asset on Line 9",
            },
          ],
        },
        ["Line 9"],
      ],
      [
        "When a breakdown is created, call Line board on Line 9",
        {
          conditions: breakdowns,
          actions: [
            { kind: "call_webhook", said: "call Line board on Line 9" },
          ],
        },
        ["Line 9"],
      ],
      [
        "When a breakdown is created Line 9 tell Crew B",
        {
          conditions: breakdowns,
          actions: [
            ...answer().actions,
            { kind: "call_webhook" as const, said: "Line 9" },
          ],
        },
        ["Line 9"],
      ],
      [
        "When a breakdown is created on Line 9 and Line 8, tell Crew B",
        {
          conditions: [
            ...breakdowns,
            { kind: "location", said: "Line 9 and Line 8" },
          ],
        },
        ["Line 8"],
      ],
      [
        "When a breakdown is created for urgent Line 9, tell Crew B",
        {
          conditions: [
            ...breakdowns,
            { kind: "location", said: "urgent Line 9" },
          ],
        },
        ["urgent"],
      ],
      [
        "When a work order is created on an asset, tell Crew B",
        {
          event: {
            value: "work_order_created",
            said: "work order is created on an asset",
          },
          conditions: [],
        },
        ["asset"],
      ],
      [
        "When a breakdown is created with leak or drip in the title, tell Crew B",
        {
          conditions: [
            ...breakdowns,
            {
              kind: "title_words",
              value: "leak or drip",
              said: "with leak or drip in the title",
            },
          ],
        },
        ["or"],
      ],
    ] as const)
      it(request, () => {
        assert.deepEqual(leftOver(request, over as Partial<Draft>), left);
      });
  });

  describe("a value that disagrees with its quote is left to the person", () => {
    const made = "When a breakdown is created on Line 3, tell Crew B";
    const event = (value: string, said: string) => ({ event: { value, said } });
    const condition = (kind: string, value: string | number, said: string) => ({
      conditions: [{ kind, value, said }],
    });
    for (const [request, over, field, kind] of [
      [
        "When an asset is created, tell Crew B",
        event("location_created", "asset is created"),
        "event",
        null,
      ],
      [
        "When an asset is created, tell Crew B",
        event("work_order_created", "is created"),
        "event",
        null,
      ],
      [made, event("work_order_status_moved", "is created"), "event", null],
      [made, event("asset_changed", "is created"), "event", null],
      [made, event("pm_created", "is created"), "event", null],
      [
        "When a breakdown is created or changed, tell Crew B",
        event("work_order_created", "is created or changed"),
        "event",
        null,
      ],
      [
        "When a work order is changed, tell Crew B",
        event("work_order_status_moved", "work order is changed"),
        "event",
        null,
      ],
      [
        "Cuando se crea una avería, avisa a Crew B",
        event("work_order_created", "se crea una avería"),
        "event",
        null,
      ],
      [
        made,
        condition("work_type", "inspection", "breakdown"),
        "conditions",
        "work_type",
      ],
      [
        "When a breakdown or inspection is created, tell Crew B",
        condition("work_type", "breakdown", "breakdown or inspection"),
        "conditions",
        "work_type",
      ],
      [
        "Cuando se crea una avería, avisa a Crew B",
        condition("work_type", "breakdown", "avería"),
        "conditions",
        "work_type",
      ],
      [
        "When a low urgency breakdown is created, tell Crew B",
        condition("urgency", "high", "low urgency"),
        "conditions",
        "urgency",
      ],
      [
        "When a high criticality breakdown is created, tell Crew B",
        condition("urgency", "high", "high"),
        "conditions",
        "urgency",
      ],
      [
        "When a priority 2 breakdown is created, tell Crew B",
        condition("priority", 1, "priority 2"),
        "conditions",
        "priority",
      ],
      [
        "When a high priority breakdown is created, tell Crew B",
        condition("priority", 1, "high priority"),
        "conditions",
        "priority",
      ],
      [
        "When a criticality B breakdown is created, tell Crew B",
        condition("criticality", "A", "criticality B"),
        "conditions",
        "criticality",
      ],
      [
        made,
        condition("title_words", "breakdown", "breakdown"),
        "conditions",
        "title_words",
      ],
      [
        "When a breakdown titled leak is created, tell Crew B",
        condition("title_words", "drip", "titled leak"),
        "conditions",
        "title_words",
      ],
      [
        "When a breakdown titled leak on Line 9 is created, tell Crew B",
        condition("title_words", "leak on Line 9", "titled leak on Line 9"),
        "conditions",
        "title_words",
      ],
      [
        "When a breakdown is created, tell the Storekeepers",
        tell("tell", "role", "the Storekeepers", "Storekeeper"),
        "actions",
        "role",
      ],
      [
        "When a breakdown is created, tell the Planner",
        tell("tell", "role", "the Planner", "Admin"),
        "actions",
        "role",
      ],
      [made, tell("tell", "role", "Crew B", "Planner"), "actions", "role"],
      [
        "When a breakdown is created, tell the Planner and the Admin",
        tell("tell", "role", "the Planner and the Admin", "Admin"),
        "actions",
        "role",
      ],
    ] as const)
      it(`${JSON.stringify(over)} in "${request}"`, () => {
        const usual = answer();
        const quotes = (part: { said: string }) => request.includes(part.said);
        const settled = settle(request, {
          event: usual.event && quotes(usual.event) ? usual.event : null,
          conditions: usual.conditions.filter(
            (c) => quotes(c) && field !== "conditions",
          ),
          actions: request.includes("tell Crew B") ? usual.actions : [],
          ...(over as Partial<Draft>),
        });
        assert.ok(settled);
        assert.ok(
          settled.unsettled.some(
            (u) =>
              u.field === field &&
              u.kind === kind &&
              String(u.reason) === "unconfirmed",
          ),
          JSON.stringify(settled.unsettled),
        );
        if (field === "event") assert.equal(settled.draft.event, null);
        else assert.deepEqual(settled.draft[field], []);
      });
  });

  it("settles an ordinary request, and such words inside a name or the title words", () => {
    assert.deepEqual(settle(ASKED, {})?.unsettled, []);
    assert.deepEqual(
      settle("When a breakdown is created on Line 3's side, tell Crew B", {
        name: "Breakdown",
        conditions: [
          { kind: "work_type", value: "breakdown", said: "breakdown" },
          { kind: "location", said: "Line 3's side" },
        ],
      })?.unsettled.map((u) => u.said),
      ["side"],
    );
    const seconds = { ...choices, location: [thing("Not Only Seconds")] };
    const request =
      'When a breakdown with "not running" in the title is created in Not Only Seconds, tell Crew B';
    assert.deepEqual(
      settleRuleDraft(
        request,
        answer({
          name: "Breakdown",
          conditions: [
            { kind: "work_type", value: "breakdown", said: "breakdown" },
            {
              kind: "title_words",
              value: "not running",
              said: 'with "not running" in the title',
            },
            { kind: "location", said: "in Not Only Seconds" },
          ],
        }),
        seconds,
      )?.unsettled,
      [],
    );
  });

  it("reads a move to one status as an event no rule can narrow", () => {
    assert.deepEqual(
      reasons("When a work order is set to planned, tell Crew B", {
        name: "Work order",
        event: {
          value: "work_order_status_moved",
          said: "work order is set to planned",
        },
        conditions: [],
      }),
      [["event", null, "any_status"]],
    );
  });

  describe("the events a rule can start from", () => {
    /** Ordinary words for each. A new event needs some here. */
    const SAID: Record<RuleEventKind, string> = {
      work_order_created: "a work order is created",
      work_order_status_moved: "the status of a work order changes",
      asset_created: "an asset is created",
      asset_changed: "an asset is changed",
      location_created: "a location is created",
      location_changed: "a location is changed",
      pm_created: "a PM is created",
      pm_changed: "a PM is changed",
      approval_waiting: "a work order is waiting for approval",
      approval_approved: "a work order is approved",
      approval_rejected: "an approval is rejected",
      approval_reassigned: "an approval is reassigned",
      work_on_hold: "a work order is put on hold",
      work_moved_back: "a work order is moved back",
      work_cancelled: "a work order is cancelled",
      work_reopened: "a work order is reopened",
      breakdown_on_the_spot: "a breakdown is raised on the spot",
      safety_on_the_spot: "safety work is raised on the spot",
      priority_one_created: "a priority 1 work order is created",
      work_commented: "someone comments on a work order",
      pm_work_order_created: "a PM work order is created",
      work_assigned: "a work order is assigned to someone or to a crew",
      work_rescheduled: "a work order’s day or shift changes",
      work_due: "a work order is due today or overdue",
      work_parts_moved: "reserved parts are moved to another work order",
      work_parts_short: "there are not enough parts for a work order",
      work_parts_issued: "parts are issued to a work order",
      work_parts_returned: "parts from a work order are returned to stock",
      work_parts_picked: "parts for a work order are picked",
      work_parts_kit_ready: "a work order’s parts are ready to collect",
      pm_cycle_outcome_recorded: "a PM cycle outcome is recorded",
      meter_reading_confirmed: "a meter reading is confirmed",
    };
    const events = Object.keys(ruleEventConditions) as RuleEventKind[];
    const read = (value: string, words: string, more = "") => {
      // Hum straightens a typographic apostrophe before it reads or sends the words.
      const request = `When ${words}${more}, tell Crew B`.replace("’", "'");
      const got = settle(request, {
        name: "Crew B",
        event: { value, said: words },
        conditions: [],
      });
      assert.deepEqual(
        readRuleRequest(`When ${words}${more}, tell Crew B`),
        { request },
        request,
      );
      return got ?? assert.fail(request);
    };

    for (const event of events) {
      const words = SAID[event];
      it(`takes ${event} from "${words}", and leaves nothing open`, () => {
        const { draft, unsettled } = read(event, words);
        assert.equal(draft.event, event);
        assert.deepEqual(unsettled, []);
      });
      it(`takes no other event from "${words}"`, () => {
        for (const other of events) {
          const { draft, unsettled } = read(other, words);
          if (draft.event === null || other === event) continue;
          // The wider event, without the words that narrow it, can't be confirmed.
          assert.equal(other, "work_order_created", words);
          assert.ok(
            unsettled.some((u) => u.reason === "not_used"),
            words,
          );
        }
      });
    }

    it("takes the names the rule editor gives the work events", () => {
      for (const [event, words] of [
        ["work_assigned", "a breakdown is assigned to someone or to a crew"],
        ["work_rescheduled", "the day or shift changed on a work order"],
        ["work_parts_moved", "a part reservation is moved"],
        ["work_parts_short", "a work order is short of parts"],
        ["work_parts_issued", "parts are issued to work orders"],
        ["work_parts_returned", "parts are returned from a work order"],
        ["work_parts_picked", "reserved parts are picked to staging"],
        ["work_parts_kit_ready", "a parts kit is marked ready"],
      ] as const)
        assert.equal(read(event, words).draft.event, event, words);
    });

    it("leaves an assignment, a date or parts said loosely to the person", () => {
      for (const [event, words] of [
        ["work_assigned", "a work order is assigned to Crew B"],
        ["work_assigned", "a work order is assigned to someone"],
        ["work_assigned", "a request is assigned to someone or to a crew"],
        ["work_rescheduled", "a work order is rescheduled"],
        ["work_rescheduled", "the shift of a work order changes"],
        ["work_rescheduled", "a work order is moved to another day"],
        ["work_due", "a work order is overdue"],
        ["work_due", "a work order is due today"],
        ["work_due", "a PM is due today or overdue"],
        ["work_parts_moved", "parts are moved to another bin"],
        ["work_parts_short", "parts run out"],
        ["work_parts_issued", "parts are issued to Crew B for a work order"],
        ["work_parts_issued", "parts are issued or returned to a work order"],
        ["work_parts_returned", "parts are returned to stock"],
        ["work_parts_picked", "parts are picked"],
        ["work_parts_kit_ready", "a work order is ready"],
        ["work_parts_kit_ready", "parts are reserved for a work order"],
      ] as const) {
        const { draft, unsettled } = read(event, words);
        assert.equal(draft.event, null, words);
        assert.ok(
          unsettled.some(
            (u) => u.field === "event" && u.reason === "unconfirmed",
          ),
          words,
        );
      }
    });

    it("can't confirm parts moved between work orders as a move of the status", () => {
      for (const words of [
        SAID.work_parts_moved,
        "parts are moved to another work order",
        "a work order is moved to another shift",
      ])
        assert.ok(
          read("work_order_status_moved", words).unsettled.some(
            (u) => u.reason === "not_used" || u.field === "event",
          ),
          words,
        );
    });

    it("leaves two events, another record or a move away to the person", () => {
      for (const [event, words] of [
        ["work_cancelled", "a work order is cancelled or reopened"],
        ["approval_rejected", "a request is rejected"],
        ["approval_approved", "a purchase request is approved"],
        ["work_on_hold", "an asset is put on hold"],
        ["work_on_hold", "a work order moves from on hold"],
        ["work_on_hold", "a new work order is put on hold"],
        ["work_commented", "someone comments on an asset"],
        ["work_moved_back", "a work order is moved back to planned"],
      ] as const) {
        const { draft, unsettled } = read(event, words);
        assert.equal(draft.event, null, words);
        assert.ok(
          unsettled.some(
            (u) => u.field === "event" && u.reason === "unconfirmed",
          ),
          words,
        );
      }
    });

    it("keeps words that narrow the event from being confirmed away", () => {
      for (const more of [" for two days", " by nobody", " again"])
        assert.deepEqual(
          read("work_on_hold", SAID.work_on_hold, more).unsettled.map(
            (u) => u.reason,
          ),
          ["not_used"],
          more,
        );
    });

    it("refuses the whole answer for an event no rule starts from", () => {
      for (const value of [
        "purchase_plan_changed",
        "work_parts_reserved",
        "mentioned",
        "meter_reading_flagged",
        "toString",
      ])
        assert.equal(
          settle(ASKED, { event: { value, said: "is created" } }),
          null,
          value,
        );
    });
  });

  it("never drafts a webhook, or an action that does more than tell people", () => {
    const request =
      "When a breakdown is created, fill in Crew B and call Line board";
    const settled = settle(request, {
      name: null,
      conditions: [
        { kind: "work_type", value: "breakdown", said: "breakdown" },
      ],
      actions: [
        { kind: "fill_blanks", said: "fill in Crew B" },
        { kind: "call_webhook", said: "call Line board" },
      ],
    });
    assert.deepEqual(settled?.draft.actions, []);
    assert.deepEqual(
      settled?.unsettled.map((u) => [u.kind, u.reason]),
      [
        ["fill_blanks", "not_available"],
        ["call_webhook", "by_hand"],
        [null, "missing"],
      ],
    );
  });

  describe("a webhook named like an account that can raise work", () => {
    const board = thing("Line board");
    const dana = thing("Dana Reyes");
    const at: AutomationRuleChoices = {
      ...choices,
      crew: [crew, thing("Crew C")],
      person: [dana],
      raised_by: [board, dana, thing("Parts Sync")],
      webhook: [
        "Line board",
        "Dock display",
        "Crew C",
        "Dana Reyes",
        "Gate and Dock No. 2",
      ].map((name) => thing(name)),
    };
    const call = (said: string) => ({ kind: "call_webhook" as const, said });
    const tellB = {
      kind: "notify" as const,
      said: "tell",
      recipients: [{ kind: "crew", said: "Crew B" }],
    };
    const by = (said: string) => ({ kind: "raised_by", said });
    const drafted = (
      request: string,
      calls: string[],
      raisers: string[] = [],
      within = at,
    ) => {
      const got = settleRuleDraft(
        request,
        answer({
          name: "Breakdown",
          conditions: [
            { kind: "work_type", value: "breakdown", said: "breakdown" },
            ...raisers.map(by),
          ],
          actions: [tellB, ...calls.map(call)],
        }),
        within,
      );
      assert.ok(got);
      const [notify, ...others] = got.draft.actions;
      assert.deepEqual(notify, {
        kind: "notify",
        people: [],
        roles: [],
        crews: [crew.id],
      });
      assert.deepEqual(others, []);
      return {
        raisedBy: got.draft.conditions.flatMap((c) =>
          c.kind === "raised_by" ? [c.value] : [],
        ),
        held: got.unsettled
          .filter((u) => u.reason !== "by_hand")
          .map((u) => [u.kind, u.reason, u.said]),
        byHand: got.unsettled.filter((u) => u.reason === "by_hand").length,
      };
    };
    const start = "When a breakdown is created, tell Crew B";

    for (const [rest, said] of [
      [", and call Line board.", "call Line board"],
      [", and call Dock display.", "call Dock display"],
      [" and CALL LINE BOARD!", "CALL LINE BOARD"],
      [
        ", then call the “Line board” webhook.",
        "call the “Line board” webhook",
      ],
      [", and call the webhook Line board.", "call the webhook Line board"],
      ["; trigger line board", "trigger line board"],
    ] as const)
      it(`leaves only the webhook to add in "${start}${rest}"`, () => {
        // The words reach the draft as Hum read them.
        const read = readRuleRequest(start + rest);
        assert.ok(read && "request" in read);
        assert.deepEqual(drafted(read.request, [said]), {
          raisedBy: [],
          held: [],
          byHand: 1,
        });
      });

    it("takes the whole of an account's name, joining words and points too", () => {
      const name = "Gate and Dock No. 2";
      assert.deepEqual(
        drafted(`${start}, and call ${name}.`, [`call ${name}`], [], {
          ...at,
          raised_by: [thing(name)],
        }).held,
        [],
      );
    });

    it("keeps who raised the work apart from the webhook of the same name", () => {
      for (const request of [
        "When a breakdown is created by Line board, tell Crew B, and call Line board.",
        "Call Line board and tell Crew B when a breakdown is created by Line board.",
      ]) {
        const said = request.includes("Call")
          ? "Call Line board"
          : "call Line board";
        for (const raiser of ["Line board", "by Line board"])
          assert.deepEqual(
            drafted(request, [said], [raiser]),
            { raisedBy: [board.id], held: [], byHand: 1 },
            `${request} ${raiser}`,
          );
        // Left out of the answer, who raised it still holds the draft.
        assert.deepEqual(drafted(request, [said]).held, [
          [null, "not_used", "by Line board"],
        ]);
      }
    });

    it("never takes the webhook's name as who raised the work", () => {
      const got = drafted(
        `${start}, and call Line board.`,
        ["call Line board"],
        ["Line board"],
      );
      assert.deepEqual(got.raisedBy, []);
      assert.deepEqual(got.held, [["raised_by", "unconfirmed", "Line board"]]);
    });

    it("leaves two accounts of one name that raised the work to the person", () => {
      const two = { ...at, raised_by: [board, thing("Line board")] };
      const got = drafted(
        "When a breakdown is created by Line board, tell Crew B, and call Line board.",
        ["call Line board"],
        ["by Line board"],
        two,
      );
      assert.deepEqual(got.raisedBy, []);
      assert.deepEqual(got.held, [["raised_by", "ambiguous", "by Line board"]]);
    });

    for (const [rest, calls, left] of [
      // Someone to tell, or a crew, by that name.
      [", and call Dana Reyes.", ["call Dana Reyes"], "Dana Reyes"],
      [", and call Crew C.", ["call Crew C"], "Crew C"],
      // An account no webhook is named after.
      [", and call Parts Sync.", ["call Parts Sync"], "Parts Sync"],
      // Only the webhook called, not whatever else names the account.
      [
        ", and call Line board for Line board.",
        ["call Line board for Line board"],
        "Line board",
      ],
      [
        ", and call Dock display Line board.",
        ["call Dock display Line board"],
        "Line board",
      ],
      [
        ", and call Line board and Line board.",
        ["call Line board and Line board"],
        "Line board",
      ],
      [
        ", and call Line board and ask Line board.",
        ["call Line board"],
        "ask Line board",
      ],
      [
        ", and don't call Line board.",
        ["don't call Line board"],
        "don't call Line board",
      ],
      [
        ", and call Line board except on Sunday.",
        ["call Line board except on Sunday"],
        "except on Sunday",
      ],
      // The answer has no such action, so nothing answers for the words.
      [", and call Line board.", [], "call Line board"],
    ] as const)
      it(`still holds "${left}" in "${start}${rest}"`, () => {
        assert.deepEqual(drafted(start + rest, [...calls]).held, [
          [null, "not_used", left],
        ]);
      });

    it("sends the provider neither the webhook's name nor the account's", () => {
      assert.deepEqual(ruleDraftPayload(`${start}, and call Line board.`, at), {
        request: `${start}, and call Line board.`,
        work_types: [],
        crews: ["Crew B"],
        places: [],
        assets: [],
      });
    });
  });

  it("takes no limit past a reading from the provider, and no name of a meter or a part", () => {
    const value = {
      meter_id: randomUUID(),
      unit: "°C",
      is: "above",
      limit: 80,
    };
    const request = "When a meter reading is confirmed above 80, tell Crew B";
    const settled = settle(request, {
      name: null,
      event: {
        value: "meter_reading_confirmed",
        said: "meter reading is confirmed",
      },
      conditions: [{ kind: "reading", value, said: "above 80" }] as never,
    });
    assert.deepEqual(settled?.draft.conditions, []);
    assert.ok(
      settled?.unsettled.some(
        (u) => u.kind === "reading" && u.reason === "unconfirmed",
      ),
    );
    const parts = {
      ...choices,
      part: [thing("Line 3")],
      meter: [thing("Crew B")],
      checklist_template: [thing("breakdown")],
      lead: [thing("Crew B")],
    };
    assert.deepEqual(
      settleRuleDraft(ASKED, answer(), parts),
      settleRuleDraft(ASKED, answer(), choices),
    );
  });

  it("lets any action the person adds settle a request that asked for none", () => {
    const request = "When a breakdown is created on Line 3";
    const settled = settle(request, { actions: [] });
    assert.ok(settled);
    const open = (actions: AutomationRuleInput["actions"]) =>
      openInRule(settled.draft, settled.unsettled, {
        name: "Line 3 breakdowns",
        event: "work_order_created",
        conditions: settled.draft.conditions,
        actions,
      }).filter((u) => u.field === "actions");
    assert.equal(open([]).length, 1);
    assert.deepEqual(
      open([
        {
          kind: "raise_work_order",
          title: "Check the guard",
          work_type: "inspection",
          urgency: "normal",
        },
      ]),
      [],
    );
  });

  it("keeps a name only in the person's own words", () => {
    const name = (value: string) => settle(ASKED, { name: value })?.draft.name;
    assert.equal(name("Line 3 breakdowns"), "Line 3 breakdowns");
    assert.equal(name("Isolate the pump first"), null);
  });
});

describe("drafting at a site", () => {
  let h: SyncHarness;
  let rules: ReturnType<typeof createAutomationRulesService>;
  let sent: { feature: string; data: Record<string, unknown> }[];
  let reply: () => Response | Promise<Response>;
  let drafts: ReturnType<typeof createRuleDrafts>;
  let people = 0;
  const proofs = createRuleDraftProofs();
  /** What the decision on a draft is worked out to be, before anything is written. */
  const review = (token: string, rule: unknown) => {
    const proof = proofs.open(token, ...owner(token));
    assert.ok(proof);
    const read = rule === null ? null : readNewAutomationRule(rule);
    return read && "field" in read
      ? { error: "invalid" as const, field: read.field }
      : reviewRuleDraft(proof, read && read.rule);
  };
  const owner = (token: string): [string, string] => {
    const { person, site } = JSON.parse(
      Buffer.from(token.split(".")[0] ?? "", "base64url").toString(),
    );
    return [person, site];
  };

  const make = (table: string, values: Record<string, unknown>) =>
    withActor(
      h.appPool,
      h.admin,
      async (tx) => (await createRecord(tx, table, values)).id,
    );
  const edit = (table: string, id: string, values: Record<string, unknown>) =>
    withActor(h.appPool, h.admin, (tx) => updateRecord(tx, table, id, values));
  async function plant(...held: Role[]) {
    const person = await h.person(`Sample Builder ${++people}`);
    const { id: site } = await h.createSite(`Example Plant ${people}`, []);
    const member = await make("site_member", {
      site_id: site,
      person_id: person,
      roles: held,
    });
    const line = await make("location", { site_id: site, name: "Line 3" });
    const crew = await make("site_crew", { site_id: site, name: "Crew B" });
    return { person, site, member, line, crew };
  }
  const written = () => count(h.pool, "SELECT count(*) AS n FROM audit_entry");
  const isDraft = (r: unknown): Extract<RuleDraftReply, { kind: "draft" }> => {
    const got = r as RuleDraftReply;
    assert.equal(got.kind, "draft", JSON.stringify(r));
    return got as Extract<RuleDraftReply, { kind: "draft" }>;
  };

  before(async () => {
    h = await startSyncHarness();
    rules = createAutomationRulesService({ pool: h.appPool });
    drafts = createRuleDrafts({
      rules,
      proofs,
      gateway: createAiGateway({
        pool: h.appPool,
        config: MANAGED,
        fetch: async (_url, init) => {
          sent.push(JSON.parse(String(init?.body)));
          return reply();
        },
      }),
    });
  });
  after(() => h?.close());
  beforeEach(() => {
    sent = [];
    reply = () => Response.json(answer());
  });

  describe("with AI on", () => {
    it("drafts with a preview, writes nothing, and a confirmed draft is saved off", async () => {
      const at = await plant("Planner");
      await withActor(h.appPool, at.person, (tx) =>
        insertWorkOrder(tx, at.person, at.site, {
          asset_id: null,
          location_id: at.line,
          title: "Seal leaks",
          work_type: "breakdown",
          sub_type_id: null,
          description: null,
          estimated_hours: null,
          urgency: "normal",
        }),
      );
      const before = await written();
      const got = isDraft(await drafts.draft(at.person, at.site, ASKED));
      assert.equal(await written(), before);
      assert.deepEqual(got.unsettled, []);
      assert.deepEqual(got.draft, {
        name: "Line 3 breakdowns",
        event: "work_order_created",
        conditions: [
          { kind: "work_type", value: "breakdown" },
          { kind: "location", value: at.line },
        ],
        actions: [{ kind: "notify", people: [], roles: [], crews: [at.crew] }],
      });
      assert.deepEqual(
        got.preview?.matches.map((m) => m.title),
        ["Seal leaks"],
      );

      const { proof } = got;
      const rule = { ...got.draft, id: randomUUID() };
      assert.deepEqual(review(proof, { ...rule, state: "on" }), {
        decision: "accepted",
        edited: [],
      });
      assert.deepEqual(review(proof, { ...rule, name: "My rule" }), {
        decision: "edited",
        edited: ["name"],
      });
      assert.deepEqual(review(proof, null), {
        decision: "rejected",
        edited: [],
      });
      assert.deepEqual(review(proof, { ...rule, event: "stock_changed" }), {
        error: "invalid",
        field: "event",
      });
      assert.equal(await written(), before);

      const saved = await drafts.decide(at.person, at.site, {
        proof,
        rule,
        preview_key: got.preview?.key,
      });
      assert.ok("rules" in saved, JSON.stringify(saved));
      assert.deepEqual(
        saved.rules.map((r) => r.state),
        [{ kind: "new" }],
      );
    });

    it("sends the words and only this site's names that stand in them", async () => {
      const at = await plant("Manager");
      const other = await plant("Planner");
      await make("site_crew", { site_id: at.site, name: "Crew Unnamed" });
      await make("site_crew", { site_id: other.site, name: "Crew Far" });
      const dana = await h.person("Dana Example");
      await make("site_member", {
        site_id: at.site,
        person_id: dana,
        roles: ["Technician"],
      });
      const request = `${ASKED}, Crew Far and Dana Example`;
      await drafts.draft(at.person, at.site, request);
      assert.deepEqual(sent, [
        {
          feature: "rule_drafts",
          data: {
            request,
            work_types: [],
            crews: ["Crew B"],
            places: ["Line 3"],
            assets: [],
          },
        },
      ]);
    });

    it("refuses to confirm while a condition is open, and keeps what was unsettled", async () => {
      const at = await plant("Planner");
      reply = () =>
        Response.json(
          answer({
            name: "Breakdowns",
            conditions: [
              { kind: "work_type", value: "breakdown", said: "breakdown" },
              { kind: "location", said: "Line 9" },
            ],
          }),
        );
      const { proof, draft, unsettled, preview } = isDraft(
        await drafts.draft(
          at.person,
          at.site,
          ASKED.replace("Line 3", "Line 9"),
        ),
      );
      assert.equal(preview, null);
      assert.deepEqual(unsettled, [
        {
          field: "conditions",
          kind: "location",
          said: "Line 9",
          reason: "not_found",
        },
      ]);
      const rule = { ...draft, id: randomUUID() };
      const place = { kind: "location", value: at.line };
      const crew = await make("site_crew", {
        site_id: at.site,
        name: "Crew C",
      });
      const refused = { error: "draft_unsettled", open: unsettled };
      for (const [why, body] of [
        ["unchanged", rule],
        ["another name", { ...rule, name: "Mine" }],
        [
          "a condition of another kind",
          {
            ...rule,
            conditions: [...rule.conditions, { kind: "crew", value: crew }],
          },
        ],
        [
          "another recipient",
          {
            ...rule,
            actions: [{ ...rule.actions[0], crews: [at.crew, crew] }],
          },
        ],
        ["the drafted condition taken out", { ...rule, conditions: [] }],
      ] as const)
        assert.deepEqual(review(proof, body), refused, why);

      const [body = "", mac = ""] = proof.split(".");
      const emptied = Buffer.from(
        JSON.stringify({
          ...JSON.parse(Buffer.from(body, "base64url").toString()),
          unsettled: [],
        }),
      ).toString("base64url");
      assert.deepEqual(
        await drafts.decide(at.person, at.site, {
          proof: `${emptied}.${mac}`,
          rule,
        }),
        { error: "draft_not_found" },
      );

      const supplied = review(proof, {
        ...rule,
        conditions: [...rule.conditions, place],
      });
      assert.ok("decision" in supplied, JSON.stringify(supplied));
      assert.equal(supplied.decision, "edited");
      assert.deepEqual(review(proof, null), {
        decision: "rejected",
        edited: [],
      });
    });

    /** The reasons still open when `change` is made to the draft of `request`, or the decision. */
    async function outcome(
      at: Awaited<ReturnType<typeof plant>>,
      request: string,
      over: Partial<Draft>,
      change: Record<string, unknown> = {},
    ) {
      reply = () => Response.json(answer(over));
      const got = isDraft(await drafts.draft(at.person, at.site, request));
      const reviewed = review(got.proof, {
        ...got.draft,
        id: randomUUID(),
        ...change,
      });
      if ("decision" in reviewed) return reviewed.decision;
      return "open" in reviewed
        ? (reviewed.open as { reason: string }[]).map((u) => u.reason)
        : reviewed.error;
    }

    describe("a part answers only for its own place in the request", () => {
      const event = { value: "work_order_created", said: "is created" };
      const raised = (said: string) => ({ value: "work_order_created", said });
      const breakdown = (said = "breakdown") => ({
        kind: "work_type",
        value: "breakdown",
        said,
      });
      const to = (kind: string, said: string, value?: string) => ({
        kind,
        said,
        ...(value && { value }),
      });
      const tell = (...recipients: object[]) => ({
        kind: "notify",
        said: "tell",
        recipients,
      });
      const crewB = to("crew", "Crew B");
      const riley = to("person", "Riley Sample");
      const planner = to("role", "the Planner", "Planner");
      let at: Awaited<ReturnType<typeof plant>>;
      before(async () => {
        at = await plant("Planner");
        await make("site_member", {
          site_id: at.site,
          person_id: await h.person("Riley Sample"),
          roles: ["Technician"],
        });
      });
      const drafted = async (request: string, over: object) => {
        reply = () => Response.json({ ...answer(), name: null, ...over });
        const got = isDraft(await drafts.draft(at.person, at.site, request));
        const reviewed = review(got.proof, {
          ...got.draft,
          id: randomUUID(),
          name: "Mine",
          event: "work_order_created",
          actions: [
            {
              kind: "notify",
              people: [],
              roles: ["Admin"],
              crews: [at.crew],
            },
          ],
        });
        return { got, reviewed };
      };

      for (const [request, over, left] of [
        [
          "When a breakdown is created for Crew B, tell Crew B",
          { event, conditions: [breakdown()], actions: [tell(crewB)] },
          "Crew B",
        ],
        [
          "When a breakdown is created for Crew B tell Crew B",
          { event, conditions: [breakdown()], actions: [tell(crewB)] },
          "Crew B",
        ],
        [
          "Tell Crew B when a breakdown is created for Crew B",
          { event, conditions: [breakdown()], actions: [tell(crewB)] },
          "Crew B",
        ],
        [
          "When a breakdown is created for Crew Z, tell Crew Z",
          {
            event,
            conditions: [breakdown()],
            actions: [tell(to("crew", "Crew Z"))],
          },
          "Crew Z",
        ],
        [
          "When a breakdown is created, tell Crew B about jobs for Crew B",
          { event, conditions: [breakdown()], actions: [tell(crewB)] },
          "Crew B",
        ],
        [
          "When the Planner raises a breakdown, tell the Planner",
          {
            event: raised("raises"),
            conditions: [breakdown()],
            actions: [tell(planner)],
          },
          "Planner",
        ],
        [
          "When Riley Sample raises a breakdown, tell Riley Sample",
          {
            event: raised("raises"),
            conditions: [breakdown()],
            actions: [tell(riley)],
          },
          "Riley Sample",
        ],
        [
          "When a breakdown is created for Crew B, tell the Planner",
          { event, conditions: [breakdown()], actions: [tell(crewB, planner)] },
          "Crew B",
        ],
        [
          "When a breakdown is created, tell Crew B and the Planner",
          {
            event,
            conditions: [breakdown(), crewB],
            actions: [tell(planner)],
          },
          "Crew B",
        ],
        [
          "When a breakdown is created, tell Riley Sample and the Planner",
          {
            event,
            conditions: [breakdown(), to("raised_by", "Riley Sample")],
            actions: [tell(planner)],
          },
          "Riley Sample",
        ],
        [
          "When a breakdown is created by the Planner, tell Crew B",
          { event, conditions: [breakdown()], actions: [tell(crewB, planner)] },
          "Planner",
        ],
        [
          "When a breakdown is created for Crew Z, tell the Planner",
          {
            event,
            conditions: [breakdown()],
            actions: [tell(to("crew", "Crew Z"), planner)],
          },
          "Crew Z",
        ],
        [
          "When a breakdown is created, tell the Planner when Crew B is on",
          { event, conditions: [breakdown()], actions: [tell(planner, crewB)] },
          "Crew B",
        ],
        [
          "When a breakdown is created, tell Crew B people raise Line 9 breakdowns",
          {
            event,
            conditions: [breakdown()],
            actions: [
              tell(crewB),
              { kind: "raise_work_order", said: "raise Line 9 breakdowns" },
            ],
          },
          "Line 9",
        ],
        ...[
          "When people raise Line 9 breakdowns, tell Crew B",
          "When people raise Line 9 breakdowns tell Crew B",
          "Tell Crew B when people raise Line 9 breakdowns",
          "Tell Crew B as people raise Line 9 breakdowns",
          "As people raise Line 9 breakdowns, tell Crew B when they do",
          "When people log, raise Line 9 breakdowns, tell Crew B",
        ].map(
          (request) =>
            [
              request,
              {
                event: raised("raise"),
                conditions: [breakdown("breakdowns")],
                actions: [
                  tell(crewB),
                  { kind: "raise_work_order", said: "raise Line 9 breakdowns" },
                ],
              },
              "Line 9",
            ] as const,
        ),
        ...(
          [
            ["fill_blanks", "set Line 9"],
            ["use_checklist", "use Line 9"],
            ["call_webhook", "call Line 9"],
            ["choose_readiness", "require Line 9"],
            ["suggest_purchase", "suggest Line 9"],
          ] as const
        ).flatMap(([kind, said]) =>
          [
            `When people ${said} and a breakdown is created, tell Crew B`,
            `Tell Crew B when people ${said} and a breakdown is created`,
          ].map(
            (request) =>
              [
                request,
                {
                  event,
                  conditions: [breakdown()],
                  actions: [tell(crewB), { kind, said }],
                },
                "Line 9",
              ] as const,
          ),
        ),
      ] as const)
        it(`leaves "${left}" in "${request}" ${JSON.stringify(over.actions)}`, async () => {
          const { got, reviewed } = await drafted(request, over);
          assert.ok(
            got.unsettled.some(
              (u) => u.reason === "not_used" && u.said?.includes(left),
            ),
            JSON.stringify(got.unsettled),
          );
          assert.equal(got.preview, null);
          assert.ok(
            "error" in reviewed && reviewed.error === "draft_unsettled",
            JSON.stringify(reviewed),
          );
        });

      for (const [request, over] of [
        [
          "When a breakdown is created for Crew B, tell Crew B",
          { event, conditions: [breakdown(), crewB], actions: [tell(crewB)] },
        ],
        [
          "Tell Crew B when a breakdown is created for Crew B",
          { event, conditions: [breakdown(), crewB], actions: [tell(crewB)] },
        ],
        [
          "When a breakdown is created for Crew B tell Crew B",
          { event, conditions: [breakdown(), crewB], actions: [tell(crewB)] },
        ],
        [
          "When Riley Sample raises a breakdown, tell Riley Sample",
          {
            event: raised("raises"),
            conditions: [breakdown(), to("raised_by", "Riley Sample")],
            actions: [tell(riley)],
          },
        ],
        [
          "When a breakdown is created send a message to Crew B and the Planner",
          {
            event,
            conditions: [breakdown()],
            actions: [{ ...tell(crewB, planner), said: "send a message" }],
          },
        ],
        [
          "When a breakdown is created, raise a work order and tell Crew B",
          {
            event,
            conditions: [breakdown()],
            actions: [
              { kind: "raise_work_order", said: "raise a work order" },
              tell(crewB),
            ],
          },
        ],
        [
          "When a breakdown is created, tell Crew B if it is on Line 3",
          {
            event,
            conditions: [breakdown(), to("location", "Line 3")],
            actions: [tell(crewB)],
          },
        ],
      ] as const)
        it(`settles "${request}"`, async () => {
          const { got, reviewed } = await drafted(request, over);
          assert.deepEqual(
            got.unsettled.filter(
              (u) => u.field !== "name" && u.reason !== "not_available",
            ),
            [],
          );
          assert.equal(got.draft.conditions.length, over.conditions.length);
          assert.ok(got.preview);
          assert.ok("decision" in reviewed, JSON.stringify(reviewed));
        });
    });

    it("holds a draft until each open part itself is supplied", async () => {
      const at = await plant("Planner");
      const { crew } = at;
      const notify = (over: object) => ({
        actions: [
          { kind: "notify", people: [], roles: [], crews: [], ...over },
        ],
      });
      const noEvent = "When a breakdown on Line 3 is seen, tell Crew B";
      assert.deepEqual(
        await outcome(
          at,
          noEvent,
          { event: null },
          {
            event: "work_order_created",
          },
        ),
        ["not_used"],
      );
      const wrongEvent = {
        event: { value: "asset_changed", said: "is created" },
      };
      assert.equal(
        await outcome(at, ASKED, wrongEvent, { event: "work_order_created" }),
        "edited",
      );
      assert.equal(
        await outcome(at, ASKED, { name: null }, { name: "Mine" }),
        "edited",
      );

      const two =
        "When a breakdown is created on Line 3, tell Crew B and Crew Z";
      const both = {
        actions: [
          {
            kind: "notify" as const,
            said: "tell",
            recipients: [
              { kind: "crew", said: "Crew B" },
              { kind: "crew", said: "Crew Z" },
            ],
          },
        ],
      };
      const other = await make("site_crew", {
        site_id: at.site,
        name: "Crew C",
      });
      const unnamed = {
        actions: [
          {
            kind: "notify" as const,
            said: "tell",
            recipients: [{ kind: "crew", said: "Crew Z" }],
          },
          { kind: "notify" as const, said: "alert", recipients: [] },
        ],
      };
      const alert =
        "When a breakdown is created on Line 3, tell Crew Z and alert";
      assert.deepEqual(
        await outcome(at, alert, unnamed, notify({ crews: [other] })),
        ["missing"],
      );
      assert.equal(
        await outcome(
          at,
          alert,
          unnamed,
          notify({ crews: [other], roles: ["Admin"] }),
        ),
        "edited",
      );
      assert.deepEqual(await outcome(at, two, both), ["not_found"]);
      assert.deepEqual(
        await outcome(
          at,
          two,
          both,
          notify({ crews: [crew], roles: ["Admin"] }),
        ),
        ["not_found"],
      );
      assert.equal(
        await outcome(at, two, both, notify({ crews: [crew, other] })),
        "edited",
      );
    });

    it("never lets an edit settle leftover words or a move to one status", async () => {
      const at = await plant("Planner");
      const full = {
        event: "work_order_created",
        conditions: [{ kind: "location", value: at.line }],
      };
      assert.deepEqual(
        await outcome(
          at,
          "When a breakdown is created on Line 9, tell Crew B",
          {
            name: "Breakdowns",
            event: {
              value: "work_order_created",
              said: "is created on Line 9",
            },
            conditions: [
              { kind: "work_type", value: "breakdown", said: "breakdown" },
            ],
          },
          full,
        ),
        ["not_used"],
      );
      assert.deepEqual(
        await outcome(
          at,
          "When a work order is closed on Line 3, tell Crew B",
          {
            name: "Closed",
            event: {
              value: "work_order_status_moved",
              said: "work order is closed",
            },
            conditions: [{ kind: "location", said: "Line 3" }],
          },
          { event: "work_order_created" },
        ),
        ["any_status"],
      );
    });

    it("reports a webhook or an action it doesn't draft without holding the draft", async () => {
      const at = await plant("Planner");
      assert.equal(
        await outcome(
          at,
          "When a breakdown is created on Line 3, tell Crew B and call Line board and raise a work order",
          {
            actions: [
              ...answer().actions,
              { kind: "call_webhook", said: "call Line board" },
              { kind: "raise_work_order", said: "raise a work order" },
            ],
          },
        ),
        "accepted",
      );
    });

    it("settles ordinary requests fully, with a preview, and accepts them unchanged", async () => {
      const at = await plant("Planner");
      const event = (value: string, said: string) => ({
        event: { value, said },
      });
      const line = { kind: "location", said: "Line 3" };
      const role = (said: string, value: string) => ({
        kind: "role",
        said,
        value,
      });
      const tells = (said: string, ...recipients: object[]) => ({
        actions: [{ kind: "notify", said, recipients }],
      });
      for (const [request, over] of [
        [
          "Tell the Planners when an urgent work order is raised on Line 3",
          {
            name: "Urgent on Line 3",
            ...event("work_order_created", "work order is raised"),
            conditions: [
              { kind: "urgency", value: "high", said: "an urgent" },
              line,
            ],
            ...tells("Tell the Planners", role("the Planners", "Planner")),
          },
        ],
        [
          "When someone raises a priority 1 inspection on Line 3, let Crew B know",
          {
            name: "Priority 1 inspection",
            ...event("work_order_created", "someone raises"),
            conditions: [
              { kind: "priority", value: 1, said: "priority 1" },
              { kind: "work_type", value: "inspection", said: "inspection" },
              line,
            ],
            ...tells("let Crew B know", { kind: "crew", said: "Crew B" }),
          },
        ],
        [
          "When a criticality A asset on Line 3 is updated, notify the Team Leads",
          {
            name: "Criticality A",
            ...event("asset_changed", "asset on Line 3 is updated"),
            conditions: [
              { kind: "criticality", value: "A", said: "criticality A asset" },
              line,
            ],
            ...tells("notify", role("Team Leads", "Team lead")),
          },
        ],
        [
          'When a breakdown with "not running" in the title is created on Line 3, tell Crew B',
          {
            conditions: [
              { kind: "work_type", value: "breakdown", said: "breakdown" },
              {
                kind: "title_words",
                value: "not running",
                said: 'with "not running" in the title',
              },
              line,
            ],
          },
        ],
        [
          "When the status of a work order on Line 3 changes, tell Crew B",
          {
            name: "Line 3 status",
            ...event("work_order_status_moved", "status of a work order"),
            conditions: [line],
          },
        ],
        [
          "When a PM is created on Line 3, tell Crew B",
          {
            name: "PM created",
            ...event("pm_created", "PM is created"),
            conditions: [line],
          },
        ],
      ] as const) {
        reply = () => Response.json({ ...answer(), ...over });
        const got = isDraft(await drafts.draft(at.person, at.site, request));
        assert.deepEqual(got.unsettled, [], request);
        assert.ok(got.preview, request);
        const reviewed = review(got.proof, { ...got.draft, id: randomUUID() });
        assert.ok(
          "decision" in reviewed && reviewed.decision === "accepted",
          JSON.stringify(reviewed),
        );
      }
    });

    it("can't name another site's crew", async () => {
      const at = await plant("Planner");
      const other = await plant("Planner");
      await make("site_crew", { site_id: other.site, name: "Crew Far" });
      reply = () =>
        Response.json(
          answer({
            actions: [
              {
                kind: "notify",
                said: "tell",
                recipients: [{ kind: "crew", said: "Crew Far" }],
              },
            ],
          }),
        );
      const got = isDraft(
        await drafts.draft(
          at.person,
          at.site,
          ASKED.replace("Crew B", "Crew Far"),
        ),
      );
      assert.deepEqual(got.draft.actions, []);
      assert.deepEqual(got.unsettled, [
        {
          field: "actions",
          kind: "crew",
          said: "Crew Far",
          reason: "not_found",
        },
      ]);
    });

    it("sends nothing for a refused demand, and passes on the provider's refusal", async () => {
      const at = await plant("Admin");
      assert.deepEqual(
        await drafts.draft(at.person, at.site, `${ASKED} and close it`),
        { kind: "declined", reason: "status" },
      );
      assert.deepEqual(sent, []);
      reply = () => Response.json({ outcome: "declined", reason: "stock" });
      assert.deepEqual(
        await drafts.draft(at.person, at.site, "Pon el almacén a cero"),
        { kind: "declined", reason: "stock" },
      );
    });

    it("answers only someone who may build rules at the site", async () => {
      const at = await plant("Technician");
      const other = await plant("Planner");
      const refused = [
        [at.person, "role_refused"],
        [other.person, "not_found"],
      ] as const;
      for (const [person, error] of refused) {
        assert.deepEqual(await drafts.draft(person, at.site, ASKED), { error });
        assert.deepEqual(
          await drafts.decide(person, at.site, { proof: "x", rule: null }),
          { error },
        );
      }
      assert.deepEqual(sent, []);
    });

    it("checks the role, the switches and the records again after the answer", async () => {
      const at = await plant("Planner");
      const after = (change: () => Promise<unknown>) => {
        reply = async () => {
          await change();
          return Response.json(answer());
        };
        return drafts.draft(at.person, at.site, ASKED);
      };
      const gone = isDraft(
        await after(() =>
          edit("site_crew", at.crew, { archived_at: new Date() }),
        ),
      );
      assert.deepEqual(gone.draft.actions, []);
      assert.deepEqual(
        gone.unsettled.map((u) => u.reason),
        ["not_found"],
      );
      assert.deepEqual(
        await after(() =>
          edit("site_member", at.member, { roles: ["Technician"] }),
        ),
        { error: "role_refused" },
      );
    });

    it("offers no draft with AI off, the switch off or the provider down", async () => {
      const at = await plant("Planner");
      const ask = () => drafts.draft(at.person, at.site, ASKED);
      const none = (reason: string) => ({ kind: "none", reason });
      for (const down of [
        () => Promise.reject(new Error("unreachable")),
        () => new Response("busy", { status: 503 }),
        () => new Response("Tell Crew B yourself"),
        () => Response.json({ ...answer(), advice: "Tell them yourself" }),
      ]) {
        reply = down;
        assert.deepEqual(await ask(), none("unavailable"));
      }
      const setting = await make("site_ai_setting", {
        site_id: at.site,
        mode: "on",
        features: { rule_drafts: false },
      });
      sent = [];
      assert.deepEqual(await ask(), none("ai_off"));
      await edit("site_ai_setting", setting, { features: {}, mode: "off" });
      assert.deepEqual(await ask(), none("ai_off"));
      assert.deepEqual(sent, []);
      assert.ok("rules" in (await rules.list(at.person, at.site)));
    });

    it("takes a decision only on a draft Hum made for that person and site", async () => {
      const at = await plant("Planner");
      const mate = await h.person("Sample Mate");
      const { id: second } = await h.createSite(
        "Example Second",
        [at.person],
        ["Planner"],
      );
      await make("site_member", {
        site_id: at.site,
        person_id: mate,
        roles: ["Planner"],
      });
      const { proof, draft } = isDraft(
        await drafts.draft(at.person, at.site, ASKED),
      );
      const [body = "", mac = ""] = proof.split(".");
      const forged = Buffer.from(
        JSON.stringify({
          ...JSON.parse(Buffer.from(body, "base64url").toString()),
          draft: { ...draft, name: "Forged" },
        }),
      ).toString("base64url");
      const other = createRuleDraftProofs().seal(at.person, at.site, draft, []);
      for (const [person, site, token] of [
        [mate, at.site, proof],
        [at.person, second, proof],
        [at.person, at.site, `${forged}.${mac}`],
        [at.person, at.site, other],
        [at.person, at.site, null],
      ] as const)
        assert.deepEqual(
          await drafts.decide(person, site, { proof: token, rule: null }),
          { error: "draft_not_found" },
        );
    });
  });
});
