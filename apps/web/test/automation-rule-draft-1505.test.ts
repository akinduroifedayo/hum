import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  type AutomationRule,
  type AutomationRuleChoices,
  parseRuleDraftReply,
  type RuleChoice,
  type RuleDraftReply,
  type RuleDraftUnsettled,
  ruleDraftReasons,
  ruleDraftRefusals,
} from "@hum/session";
import { openInRule } from "../../server/src/automation-draft-answer.ts";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import {
  confirmBody,
  type Drafted,
  draftedFrom,
  draftMarks,
  draftMissing,
  draftNotes,
  madeBy,
  openInDraft,
  replacesTyped,
  replyText,
  ruleDraftSends,
  wordsProblem,
} from "../src/automation-rule-draft-model.ts";
import { createAutomationRulesApi } from "../src/automation-rules-api.ts";
import {
  draftOfRule,
  latestView,
  previewAsk,
  type RuleDraft,
  ruleInput,
} from "../src/automation-rules-model.ts";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE_3 = id(1);
const LINE_4 = id(2);
const CREW_A = id(3);
const CREW_B = id(4);
const MEMBER = id(5);
const RULE = id(9);

const choice = (at: string, name: string): RuleChoice => ({
  id: at,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
});
const CHOICES: AutomationRuleChoices = {
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [choice(LINE_3, "Line 3"), choice(LINE_4, "Line 4")],
  crew: [choice(CREW_A, "Crew A"), choice(CREW_B, "Crew B")],
  shift: [],
  raised_by: [],
  lead: [],
  part: [],
  meter: [],
  checklist_template: [],
  person: [choice(MEMBER, "Morgan Sample")],
};
type Draft = Extract<RuleDraftReply, { kind: "draft" }>;
const reply = (
  over: Partial<Draft["draft"]> = {},
  unsettled: RuleDraftUnsettled[] = [],
): Draft => ({
  kind: "draft",
  proof: "proof.one",
  draft: {
    name: "Line 3 breakdowns",
    event: "work_order_created",
    conditions: [
      { kind: "location", value: LINE_3 },
      { kind: "work_type", value: "breakdown" },
    ],
    actions: [{ kind: "notify", people: [], roles: [], crews: [CREW_B] }],
    ...over,
  },
  unsettled,
  preview: null,
});
const left = (
  field: RuleDraftUnsettled["field"],
  kind: RuleDraftUnsettled["kind"],
  reason: RuleDraftUnsettled["reason"],
  said: string | null = "these words",
): RuleDraftUnsettled => ({ field, kind, said, reason });
const start = (got: Draft, choices = CHOICES) =>
  draftedFrom(got, choices, RULE);
/** The filled fields, with `over` changed by the person. */
const with_ = (drafted: Drafted, over: Partial<RuleDraft>): RuleDraft => ({
  ...drafted.filled,
  ...over,
});
const rule = (over: Partial<AutomationRule> = {}): AutomationRule => ({
  id: RULE,
  version: 1,
  ...reply().draft,
  name: "Line 3 breakdowns",
  event: "work_order_created",
  author: { id: MEMBER, name: "Morgan Sample" },
  state: { kind: "new" },
  needs_preview: true,
  refs: [
    { kind: "location", id: LINE_3, code: null, name: "Line 3", gone: false },
    { kind: "crew", id: CREW_B, code: null, name: "Crew B", gone: false },
  ],
  runs: { week: 0, last: null },
  ...over,
});

describe("the list says who may describe a rule", () => {
  it("keeps it across a change, and drops it when a fresh list does", () => {
    const fresh = { rules: [], choices: CHOICES, can_describe: true as const };
    const changed = latestView(fresh, { rules: [rule()] });
    assert.equal(changed.can_describe, true);
    assert.equal(changed.rules.length, 1);
    const off = latestView(changed, { rules: [], choices: CHOICES });
    assert.ok(!off.can_describe);
    assert.ok(!latestView(off, { rules: [] }).can_describe);
  });
});

describe("the words", () => {
  it("are counted as Hum counts them, and never cut", () => {
    assert.equal(wordsProblem(""), null);
    assert.equal(wordsProblem("a".repeat(1000)), null);
    assert.equal(
      wordsProblem("a".repeat(1001)),
      "Use 1,000 characters or fewer.",
    );
  });
  it("say what is sent from the shared list alone, with no meters", () => {
    const said = ruleDraftSends();
    for (const { label } of AI_FEATURES.rule_drafts.sends)
      assert.ok(said.includes(label), label);
    assert.doesNotMatch(said, /meter/i);
  });
});

describe("a draft in the fields", () => {
  it("fills the name and the three groups, with names, and reads back as drafted", () => {
    const got = reply();
    const { filled, id: made } = start(got);
    assert.equal(made, RULE);
    assert.equal(filled.name, "Line 3 breakdowns");
    assert.deepEqual(
      filled.conditions.map((c) => [c.kind, c.value, c.name]),
      [
        ["location", LINE_3, "Line 3"],
        ["work_type", "breakdown", ""],
      ],
    );
    assert.deepEqual(filled.notify, {
      people: [],
      roles: [],
      crews: [{ id: CREW_B, name: "Crew B" }],
    });
    assert.deepEqual(ruleInput(filled), got.draft);
  });
  it("leaves an empty field for each part it couldn't settle", () => {
    const { filled } = start(
      reply({ name: null, event: null, conditions: [], actions: [] }, [
        left("name", null, "missing", null),
        left("event", null, "missing", null),
        left("conditions", "location", "not_found", "Line 9"),
        left("actions", "crew", "ambiguous", "Crew"),
      ]),
    );
    assert.equal(filled.name, "");
    assert.equal(filled.event, "");
    assert.deepEqual(
      filled.conditions.map((c) => [c.kind, c.value]),
      [["location", ""]],
    );
    assert.deepEqual(filled.notify, { people: [], roles: [], crews: [] });
  });
  it("leaves one empty condition between values that clash", () => {
    const { filled } = start(
      reply({ conditions: [] }, [
        left("conditions", "work_type", "more_than_one", "breakdown"),
        left("conditions", "work_type", "more_than_one", "inspection"),
      ]),
    );
    assert.equal(filled.conditions.length, 1);
  });
  it("adds no action for one a rule can't take", () => {
    for (const [kind, reason] of [
      ["fill_blanks", "not_available"],
      ["call_webhook", "by_hand"],
    ] as const)
      assert.equal(
        start(reply({ actions: [] }, [left("actions", kind, reason)])).filled
          .notify,
        null,
      );
  });
});

describe("what is marked as Hum's", () => {
  it("is every field it filled, until the person changes that one", () => {
    const drafted = start(reply());
    const [line, type] = drafted.filled.conditions;
    assert.ok(line && type);
    assert.deepEqual(draftMarks(drafted, drafted.filled), {
      name: true,
      event: true,
      conditions: [line.key, type.key],
      people: false,
      roles: false,
      crews: true,
    });
    const changed = draftMarks(
      drafted,
      with_(drafted, {
        name: "Mine",
        conditions: [{ ...line, value: LINE_4, name: "Line 4" }, type],
        notify: {
          people: [],
          roles: [],
          crews: [
            { id: CREW_A, name: "Crew A" },
            { id: CREW_B, name: "Crew B" },
          ],
        },
      }),
    );
    assert.deepEqual(changed, {
      name: false,
      event: true,
      conditions: [type.key],
      people: false,
      roles: false,
      crews: false,
    });
  });
  it("is nothing where Hum left the field empty, or with no draft", () => {
    const drafted = start(
      reply({ name: null, event: null, conditions: [], actions: [] }, [
        left("conditions", "location", "not_found"),
      ]),
    );
    const none = {
      name: false,
      event: false,
      conditions: [],
      people: false,
      roles: false,
      crews: false,
    };
    assert.deepEqual(draftMarks(drafted, drafted.filled), none);
    assert.deepEqual(draftMarks(null, drafted.filled), none);
  });
});

describe("what is still open", () => {
  const reasons = (drafted: Drafted, draft: RuleDraft) =>
    openInDraft(drafted, draft).map((u) => u.reason);
  it("waits until that part is supplied, and an unrelated edit supplies nothing", () => {
    const drafted = start(
      reply({ actions: [] }, [left("actions", "crew", "not_found", "Crew Z")]),
    );
    assert.deepEqual(reasons(drafted, drafted.filled), ["not_found"]);
    assert.deepEqual(reasons(drafted, with_(drafted, { name: "Other" })), [
      "not_found",
    ]);
    const roles = { people: [], roles: ["Planner" as const], crews: [] };
    assert.deepEqual(reasons(drafted, with_(drafted, { notify: roles })), [
      "not_found",
    ]);
    const crews = {
      people: [],
      roles: [],
      crews: [{ id: CREW_A, name: "Crew A" }],
    };
    assert.deepEqual(reasons(drafted, with_(drafted, { notify: crews })), []);
  });
  it("isn't settled by removing the empty field, or by what Hum had drafted", () => {
    const drafted = start(
      reply({}, [left("conditions", "location", "not_found", "Line 9")]),
    );
    const [, type, blank] = drafted.filled.conditions;
    assert.ok(type && blank);
    assert.equal(blank.value, "");
    assert.deepEqual(reasons(drafted, with_(drafted, { conditions: [type] })), [
      "not_found",
    ]);
    const again = { ...blank, value: LINE_3, name: "Line 3" };
    assert.deepEqual(
      reasons(drafted, with_(drafted, { conditions: [type, again] })),
      ["not_found"],
    );
    const other = { ...blank, value: LINE_4, name: "Line 4" };
    assert.deepEqual(
      reasons(drafted, with_(drafted, { conditions: [type, other] })),
      [],
    );
  });
  it("is never settled by an edit when the words have to change, and never held by what is only reported", () => {
    const drafted = start(
      reply({}, [
        left("request", null, "not_used", "at night"),
        left("event", null, "any_status", "on hold"),
        left("actions", "fill_blanks", "not_available"),
        left("actions", "call_webhook", "by_hand"),
      ]),
    );
    const edited = with_(drafted, {
      name: "Mine",
      event: "work_order_status_moved",
      conditions: [],
    });
    assert.deepEqual(reasons(drafted, edited), ["not_used", "any_status"]);
  });
  it("follows the server's own answer until the rule changes", () => {
    const drafted = start(reply());
    const open = [left("actions", "person", "not_found", "Alex")];
    const told = { ...drafted, refused: { rule: drafted.filled, open } };
    assert.deepEqual(openInDraft(told, drafted.filled), open);
    assert.deepEqual(openInDraft(told, with_(drafted, { name: "Mine" })), []);
  });
});

describe("what a person reads about it", () => {
  const notes = (
    over: Partial<Draft["draft"]>,
    unsettled: RuleDraftUnsettled[],
    choices = CHOICES,
  ) => {
    const drafted = start(reply(over, unsettled), choices);
    return {
      drafted,
      notes: draftNotes(drafted, drafted.filled, choices),
      waits: draftMissing(drafted, drafted.filled, choices)[0] ?? null,
    };
  };
  it("stands under the field it is about, and holds Confirm with its ask", () => {
    const {
      drafted,
      notes: said,
      waits,
    } = notes({ actions: [] }, [
      left("conditions", "location", "ambiguous", "Line"),
      left("actions", "crew", "not_found", "Crew Z"),
    ]);
    const blank = drafted.filled.conditions.at(-1);
    assert.ok(blank);
    assert.deepEqual(said.rows, {
      [blank.key]: "“Line” could be more than one. Choose a location.",
    });
    assert.deepEqual(said.conditions, []);
    assert.deepEqual(said.crews, [
      "Hum found no match for “Crew Z”. Choose a crew.",
    ]);
    assert.equal(waits, "Choose a location.");
  });
  it("goes to the group when its field was removed", () => {
    const { drafted } = notes({ conditions: [] }, [
      left("conditions", "location", "not_found", "Line 9"),
    ]);
    const bare = with_(drafted, { conditions: [] });
    assert.deepEqual(draftNotes(drafted, bare, CHOICES).conditions, [
      "Hum found no match for “Line 9”. Choose a location.",
    ]);
  });
  it("asks for the missing name, event, action and recipients in the page's own words", () => {
    const {
      notes: said,
      waits,
      drafted,
    } = notes({ name: null, event: null, conditions: [], actions: [] }, [
      left("event", null, "missing", null),
      left("actions", null, "missing", null),
      left("name", null, "missing", null),
    ]);
    assert.equal(said.name, "Give the rule a name.");
    assert.equal(said.event, "Choose an event.");
    assert.deepEqual(said.actions, ["Add at least one action."]);
    assert.equal(waits, "Choose an event.");
    assert.equal(drafted.filled.notify, null);
    assert.deepEqual(
      notes({ actions: [] }, [left("actions", "notify", "missing", "tell")])
        .notes.actions,
      ["Choose who to tell."],
    );
  });
  it("says the words need changing for what no edit clears", () => {
    const redo = "Reject this draft, change your words, then draft it again.";
    const { notes: said, waits } = notes({}, [
      left("request", null, "not_used", "at night"),
      left("event", null, "any_status", "put on hold"),
    ]);
    assert.deepEqual(said.request, [
      `The draft leaves out “at night”. ${redo}`,
    ]);
    assert.equal(
      said.event,
      `A rule starts on any change of status, not on “put on hold” alone. ${redo}`,
    );
    assert.equal(waits, redo);
  });
  it("says so too when there is nothing here to choose", () => {
    const { notes: said } = notes(
      { conditions: [] },
      [left("conditions", "shift", "not_found", "nights")],
      CHOICES,
    );
    assert.match(Object.values(said.rows)[0] ?? "", /change your words/);
  });
  it("reports a webhook and an action to come without holding anything", () => {
    const { notes: said, waits } = notes({}, [
      left("actions", "call_webhook", "by_hand", "call Line board"),
      left("actions", "raise_work_order", "not_available", "raise a job"),
    ]);
    assert.equal(waits, null);
    assert.deepEqual(said.actions, []);
    // DESIGN's own line waits for a rule that can call one.
    assert.deepEqual(said.left, [
      "“call Line board” is left out. Hum never drafts a webhook, and rules can’t call one yet.",
      "The draft leaves out “raise a job”.",
    ]);
  });
  it("has words for every reason, and offers only what a rule can do", () => {
    for (const reason of ruleDraftReasons)
      for (const field of [
        "name",
        "event",
        "conditions",
        "actions",
        "request",
      ] as const) {
        const kind =
          field === "conditions"
            ? "location"
            : field === "actions"
              ? "crew"
              : null;
        const { notes: said } = notes({ name: null, event: null }, [
          left(field, kind, reason),
        ]);
        const texts = JSON.stringify(said);
        assert.doesNotMatch(texts, /undefined|web\.ruleDraft/);
      }
    for (const reason of [
      ...ruleDraftRefusals,
      "secret",
      "not_a_rule",
    ] as const) {
      const text = replyText({ kind: "declined", reason });
      assert.ok(text.length > 20, reason);
      assert.doesNotMatch(text, /purchase request|webhook/i);
      const otherWords = ["safety", "secret", "not_a_rule"].includes(reason);
      assert.equal(
        /^A rule can’t [^.]+\. It can tell someone, fill in blanks or raise a work order\.$/.test(
          text,
        ),
        !otherWords,
        reason,
      );
    }
    assert.equal(
      replyText({ kind: "declined", reason: "status" }),
      "A rule can’t close work orders or change their status. It can tell someone, fill in blanks or raise a work order.",
    );
    assert.equal(
      replyText({ kind: "none", reason: "unavailable" }),
      "Hum couldn’t draft this. Build it below, or try again.",
    );
    assert.match(replyText({ kind: "none", reason: "ai_off" }), /turned off/);
  });
});

describe("drafting again", () => {
  it("asks only when it would replace what the person entered", () => {
    const blank = draftOfRule(null);
    assert.equal(replacesTyped(blank), false);
    assert.equal(replacesTyped({ ...blank, name: "Mine" }), true);
  });
  it("gives each draft its own proof and rule id", () => {
    const first = draftedFrom(reply(), CHOICES, id(20));
    const second = draftedFrom(
      { ...reply(), proof: "proof.two" },
      CHOICES,
      id(21),
    );
    const body = (d: Drafted) => confirmBody(d, d.filled, "key");
    assert.deepEqual(body(first), body(first));
    assert.notEqual(body(first).rule.id, body(second).rule.id);
    assert.notEqual(body(first).proof, body(second).proof);
  });
});

describe("a draft that was decided before", () => {
  it("goes on from its rule: as it is now, or with the person's changes over the first version", () => {
    const drafted = start(reply());
    const theirs = rule({ version: 4 });
    assert.equal(madeBy(drafted, drafted.filled, []), null);
    assert.deepEqual(madeBy(drafted, drafted.filled, [theirs]), {
      rule: theirs,
      changed: false,
    });
    assert.deepEqual(
      madeBy(drafted, with_(drafted, { name: "Mine" }), [theirs]),
      { rule: { ...theirs, version: 1 }, changed: true },
    );
  });
});

describe("the calls", () => {
  const calls: { path: string; body: unknown; signal: unknown }[] = [];
  let answer = (): Response => new Response(null, { status: 500 });
  const api = createAutomationRulesApi(
    observeWrites(async (path, init) => {
      calls.push({
        path: String(path),
        body: init?.body ? JSON.parse(String(init.body)) : null,
        signal: init?.signal,
      });
      return answer();
    }),
  );
  it("sends the words once, with a way to stop, and records no change", async () => {
    const got = reply();
    answer = () => Response.json(got);
    const { signal } = new AbortController();
    const was = writeSignal.current();
    const sent = await api.draft("s-1", "Tell Crew B", signal);
    assert.deepEqual(sent, { ok: true, value: parseRuleDraftReply(got) });
    assert.deepEqual(calls, [
      {
        path: "/api/sites/s-1/automation-rules/draft",
        body: { request: "Tell Crew B" },
        signal,
      },
    ]);
    assert.equal(writeSignal.current(), was);
  });
  it("refuses a decision for another action or rule, even with a valid list", async () => {
    const one = start(reply());
    const confirm = confirmBody(one, one.filled, "key");
    const reject = { proof: one.proof, rule: null };
    const saved = {
      decision: "accepted",
      edited: [],
      rule_id: RULE,
      rules: [],
    };
    const rejected = { ...saved, decision: "rejected", rule_id: null };
    for (const [body, response] of [
      [reject, saved],
      [confirm, rejected],
      [confirm, { ...saved, rule_id: crypto.randomUUID() }],
      [reject, { ...rejected, edited: ["name"] }],
    ] as const) {
      answer = () => Response.json(response);
      assert.deepEqual(await api.decide("s-1", body), {
        ok: false,
        error: { error: "server_error", status: 200 },
      });
    }
    answer = () =>
      Response.json({ error: "draft_decided", rule_id: RULE }, { status: 503 });
    assert.deepEqual(await api.decide("s-1", reject), {
      ok: false,
      error: { error: "server_error", status: 503 },
    });
  });
  it("doesn't take an error on the wrong status as a terminal answer", async () => {
    for (const [status, error] of [
      [400, "draft_expired"],
      [503, "not_found"],
      [401, "role_refused"],
    ] as const) {
      answer = () => Response.json({ error }, { status });
      const failed = { ok: false, error: { error: "server_error", status } };
      assert.deepEqual(
        await api.decide("s-1", { proof: "one", rule: null }),
        failed,
      );
      assert.deepEqual(await api.list("s-1"), failed);
    }
  });
  it("sends a decision, and reads the errors of both kinds", async () => {
    calls.length = 0;
    const drafted = start(reply());
    const body = confirmBody(drafted, drafted.filled, "key");
    const decided = {
      decision: "accepted",
      edited: [],
      rule_id: RULE,
      rules: [rule()],
    };
    answer = () => Response.json(decided);
    assert.deepEqual(await api.decide("s-1", body), {
      ok: true,
      value: decided,
    });
    assert.deepEqual(calls[0]?.body, {
      proof: "proof.one",
      rule: { ...reply().draft, id: RULE },
      preview_key: "key",
    });
    for (const [status, error] of [
      [
        409,
        { error: "draft_unsettled", open: [left("name", null, "missing")] },
      ],
      [409, { error: "draft_decided", rule_id: RULE }],
      [409, { error: "draft_not_found" }],
      [409, { error: "preview_needed" }],
      [403, { error: "role_refused" }],
      [400, { error: "invalid", field: "actions" }],
      [400, { error: "invalid", field: "request" }],
    ] as const) {
      answer = () => Response.json(error, { status });
      assert.deepEqual(await api.decide("s-1", body), { ok: false, error });
    }
    answer = () => Response.json({ kind: "draft", proof: 1 });
    assert.deepEqual(await api.draft("s-1", "x"), {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
  });
});

describe("the preview that came with it", () => {
  it("is for exactly the fields as filled, so it needn't be asked for again", () => {
    const got = reply();
    const { event, conditions, actions } = got.draft;
    const { filled } = start(got);
    assert.deepEqual(previewAsk(filled), { event, conditions, actions });
    // An action added by hand is another preview (#1502).
    const raise = {
      title: "Check the guard",
      work_type: "inspection",
      urgency: "normal",
    } as const;
    assert.deepEqual(previewAsk({ ...filled, raise })?.actions, [
      { kind: "raise_work_order", ...raise },
      ...actions,
    ]);
  });
});

describe("what is open here and on the server", () => {
  /** The same picks every run. */
  const picker = (seed: number) => {
    let state = seed;
    return <T>(from: readonly T[]): T => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return from[Math.floor((state / 2147483648) * from.length)] as T;
    };
  };
  it("agrees for every savable rule over thousands of drafts and edits", () => {
    const people = [MEMBER, id(6)];
    const crews = [CREW_A, CREW_B, id(7)];
    const places = [LINE_3, LINE_4, id(8)];
    const items = [
      left("name", null, "missing", null),
      left("event", null, "unconfirmed"),
      left("event", null, "any_status"),
      left("request", null, "not_used"),
      left("conditions", "location", "not_found", "a"),
      left("conditions", "location", "ambiguous", "b"),
      left("conditions", "work_type", "more_than_one", "a"),
      left("conditions", "work_type", "more_than_one", "b"),
      left("conditions", "title_words", "unconfirmed"),
      left("actions", "crew", "not_found", "a"),
      left("actions", "crew", "ambiguous", "b"),
      left("actions", "person", "not_found"),
      left("actions", "role", "unconfirmed"),
      left("actions", "notify", "missing"),
      left("actions", null, "missing", null),
      left("actions", "call_webhook", "by_hand"),
      left("actions", "fill_blanks", "not_available"),
    ];
    let open = 0;
    let settled = 0;
    for (let run = 0; run < 6000; run += 1) {
      const pick = picker(run + 1);
      const some = <T>(from: readonly T[], one: number) =>
        from.filter(() => pick([...Array(one).keys()]) === 0);
      const conditions = () => [
        ...some(places, 3).map((value) => ({
          kind: "location" as const,
          value,
        })),
        ...some(["breakdown", "inspection"] as const, 3).map((value) => ({
          kind: "work_type" as const,
          value,
        })),
        ...some(["hot bearing"], 3).map((value) => ({
          kind: "title_words" as const,
          value,
        })),
      ];
      const notify = () => {
        const told = {
          kind: "notify" as const,
          people: some(people, 3),
          roles: some(["Planner", "Admin"] as const, 3),
          crews: some(crews, 3),
        };
        return told.people.length + told.roles.length + told.crews.length
          ? [told]
          : [];
      };
      const drafted = start(
        reply(
          {
            name: pick([null, "Drafted"]),
            event: pick([null, "work_order_created" as const]),
            conditions: conditions(),
            actions: notify(),
          },
          some(items, 5),
        ),
      );
      const raise = {
        kind: "raise_work_order" as const,
        title: "Check the guard",
        work_type: "inspection" as const,
        urgency: "normal" as const,
      };
      const then = {
        name: "Confirmed",
        event: "work_order_created" as const,
        conditions: conditions(),
        actions: [...(pick([true, false]) ? [raise] : []), ...notify()],
      };
      if (then.actions.length === 0) continue;
      const draft = draftOfRule(rule(then));
      const theirs = openInRule(
        drafted.fields,
        drafted.unsettled,
        ruleInput(draft),
      );
      assert.deepEqual(
        openInDraft(drafted, draft),
        theirs,
        JSON.stringify([drafted.unsettled, then]),
      );
      if (theirs.length) open += 1;
      else settled += 1;
    }
    assert.ok(open > 500 && settled > 500, `${open} open, ${settled} settled`);
  });
});
