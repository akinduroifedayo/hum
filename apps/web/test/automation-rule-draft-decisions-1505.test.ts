import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  AutomationRule,
  AutomationRuleChoices,
  RuleDraftReply,
  RuleDraftUnsettled,
} from "@hum/session";
import * as model from "../src/automation-rule-draft-model.ts";
import type { RuleDraft } from "../src/automation-rules-model.ts";

const LINE_3 = "00000000-0000-4000-8000-000000000001";
const CREW_A = "00000000-0000-4000-8000-000000000003";
const CREW_B = "00000000-0000-4000-8000-000000000004";
const RULE = "00000000-0000-4000-8000-000000000009";
const named = (id: string, name: string) => ({
  id,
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
  location: [named(LINE_3, "Line 3")],
  crew: [named(CREW_A, "Crew A"), named(CREW_B, "Crew B")],
  shift: [],
  raised_by: [],
  lead: [],
  meter: [],
  checklist_template: [],
  person: [],
};
const drafted = (
  unsettled: RuleDraftUnsettled[] = [],
  crews: string[] = [CREW_B],
): model.Drafted => {
  const reply: Extract<RuleDraftReply, { kind: "draft" }> = {
    kind: "draft",
    proof: "proof.one",
    draft: {
      name: "Line 3 breakdowns",
      event: "work_order_created",
      conditions: [{ kind: "location", value: LINE_3 }],
      actions: crews.length
        ? [{ kind: "notify", people: [], roles: [], crews }]
        : [],
    },
    unsettled,
    preview: null,
  };
  return model.draftedFrom(reply, CHOICES, RULE);
};
const crewOpen: RuleDraftUnsettled = {
  field: "actions",
  kind: "crew",
  said: "Crew Z",
  reason: "not_found",
};
const withCrew = (draft: RuleDraft): RuleDraft => ({
  ...draft,
  notify: { people: [], roles: [], crews: [{ id: CREW_A, name: "Crew A" }] },
});
const answer: model.DraftPreview = {
  kind: "answer",
  answer: null,
  lines: [],
};
const facts = {
  missing: [] as string[],
  typing: false,
  online: true,
  failed: false,
  current: false,
};
const says = (over: Partial<typeof facts>) =>
  model.draftPreview({ ...facts, ...over });
const buttons = (over: Partial<Parameters<typeof model.draftButtons>[0]>) =>
  model.draftButtons({
    drafted: null,
    words: "When a breakdown is created, tell Crew B.",
    online: true,
    busy: false,
    drafting: false,
    preview: null,
    ...over,
  });

describe("one draft at a time (#1505)", () => {
  it("offers Draft it only while no draft is on screen", () => {
    assert.equal(buttons({}).draft, true);
    assert.equal(buttons({ words: "  " }).draft, false);
    assert.equal(buttons({ online: false }).draft, false);
    const one = drafted();
    assert.equal(buttons({ drafted: one, preview: answer }).draft, false);
  });
  it("holds that for a draft Hum no longer knows, which only Reject ends", () => {
    const dead = { ...drafted(), dead: true };
    const can = buttons({ drafted: dead, preview: answer });
    assert.deepEqual(can, { draft: false, reject: true, confirm: false });
  });
  it("rejects only online, known or not", () => {
    for (const dead of [false, true]) {
      const one = { ...drafted(), dead };
      const can = buttons({ drafted: one, preview: answer, online: false });
      assert.deepEqual(can, { draft: false, reject: false, confirm: false });
    }
  });
  it("asks before a draft replaces what the person filled in", () => {
    const { filled } = drafted();
    assert.equal(model.replacesTyped(filled), true);
    const none = {
      name: "",
      event: "",
      conditions: [],
      fill: null,
      readiness: null,
      checklist: null,
      raise: null,
      notify: null,
    } as const;
    assert.equal(model.replacesTyped({ ...none, conditions: [] }), false);
  });
});

describe("draft decision descriptions (#1505)", () => {
  const busy = buttons({ drafted: drafted(), busy: true });
  it("uses the sending button's label when the foot has no note", () => {
    assert.deepEqual(
      model.decisionDescriptions("r", busy, "reject", undefined),
      {
        confirm: "r-reject",
        reject: undefined,
      },
    );
    assert.deepEqual(
      model.decisionDescriptions("r", busy, "confirm", undefined),
      {
        reject: "r-confirm",
        confirm: undefined,
      },
    );
  });
  it("describes only waiting decisions with the foot's reason", () => {
    const waiting = buttons({ drafted: drafted() });
    assert.deepEqual(model.decisionDescriptions("r", waiting, null, "r-foot"), {
      confirm: "r-foot",
      reject: undefined,
    });
  });
});

describe("what a refused Reject does (#1505)", () => {
  const rule = { id: RULE, name: "Line 3 breakdowns" } as AutomationRule;
  const after = (
    error: Parameters<typeof model.afterReject>[0],
    rules: AutomationRule[] | null = null,
  ) => model.afterReject(error, drafted(), rules);
  it("asks to retry a submitted Reject only when its outcome is uncertain", () => {
    for (const failure of [
      { error: "no_connection" },
      { error: "server_error", status: 200 },
      { error: "server_error", status: 204 },
      { error: "server_error", status: 503 },
    ] as const) {
      const kept = after(failure);
      assert.ok(kept.kind === "kept");
      assert.equal(
        kept.why,
        "Hum couldn’t confirm whether the draft was rejected. Press Reject again.",
      );
      assert.deepEqual(buttons({ drafted: kept.drafted, preview: answer }), {
        draft: false,
        reject: true,
        confirm: false,
      });
    }
  });
  it("keeps the existing message for an explicit refusal", () => {
    for (const failure of [
      { error: "bad_request" },
      { error: "draft_not_found" },
      { error: "invalid", field: "request" },
      { error: "server_error", status: 409 },
      { error: "server_error", status: 429 },
    ] as const) {
      const kept = after(failure);
      assert.ok(kept.kind === "kept");
      assert.equal(kept.why, "Try again");
    }
  });
  it("offers no decision retry after losing the site, role or session", () => {
    for (const failure of [
      { error: "not_found" },
      { error: "role_refused" },
      { error: "server_error", status: 401 },
      { error: "server_error", status: 403 },
    ] as const)
      assert.equal(after(failure).kind, "refused");
  });
  it("never treats an unverified proof and an empty list as a decision", () => {
    assert.equal(after({ error: "draft_not_found" }, []).kind, "kept");
  });
  it("ends it once Hum was reached and has nothing left to record", () => {
    assert.deepEqual(after({ error: "draft_expired" }, []), { kind: "ended" });
    assert.deepEqual(after({ error: "draft_decided", rule_id: RULE }, []), {
      kind: "ended",
    });
  });
  it("keeps everything while the list can't say whether a rule was made", () => {
    for (const failure of [
      { error: "draft_expired" },
      { error: "draft_decided", rule_id: RULE },
    ] as const) {
      const kept = after(failure, null);
      assert.ok(kept.kind === "kept");
      assert.match(kept.why, /Couldn’t load the automation rules/);
    }
  });
  it("follows the recorded rule even when another tab chose its id", () => {
    const other = { ...rule, id: CREW_A };
    assert.deepEqual(
      after({ error: "draft_decided", rule_id: other.id }, [rule, other]),
      {
        kind: "made",
        rule: other,
      },
    );
  });
  it("goes to the rule an earlier Confirm made", () => {
    assert.deepEqual(after({ error: "draft_decided", rule_id: RULE }, [rule]), {
      kind: "made",
      rule,
    });
  });
});

describe("what the preview of a draft says (#1505)", () => {
  it("waits for the person first, and names what is missing", () => {
    const missing = ["Choose a crew."];
    for (const more of [
      {},
      { failed: true },
      { current: true },
      { typing: true },
      { online: false },
    ])
      assert.deepEqual(says({ missing, ...more }), {
        kind: "missing",
        answer: "Waiting for you",
        lines: missing,
      });
  });
  it("shows an answer only while it is for this very rule", () => {
    assert.equal(says({ current: true }).kind, "answer");
    assert.equal(says({ current: true, online: false }).kind, "answer");
    for (const [over, kind] of [
      [{}, "working"],
      [{ typing: true, current: true }, "typing"],
      [{ online: false }, "offline"],
      [{ failed: true }, "failed"],
    ] as const) {
      const got = says(over);
      assert.equal(got.kind, kind);
      assert.ok(got.lines.length > 0 || kind === "failed", kind);
    }
  });
  it("says it couldn't be worked out only after a real failure", () => {
    const failed = says({ failed: true });
    assert.equal(failed.answer, "Couldn’t work this out");
    for (const over of [
      { missing: ["Choose a crew."] },
      { typing: true },
      { online: false },
      {},
    ])
      assert.doesNotMatch(says(over).answer ?? "", /Couldn’t/);
  });
  it("offers Confirm only beside its answer", () => {
    const one = drafted();
    const confirm = (over: Partial<typeof facts>) =>
      buttons({ drafted: one, preview: says(over) }).confirm;
    assert.equal(confirm({ current: true }), true);
    for (const over of [
      { missing: ["Choose a crew."], current: true },
      { typing: true, current: true },
      { failed: true },
      {},
    ])
      assert.equal(confirm(over), false);
  });
});

describe("what a draft still misses (#1505)", () => {
  const missing = (one: model.Drafted, draft: RuleDraft) =>
    model.draftMissing(one, draft, CHOICES);
  it("goes from open to ready, back to open, and to ready again", () => {
    const one = drafted([crewOpen], []);
    const ready = withCrew(one.filled);
    assert.deepEqual(missing(one, one.filled), ["Choose a crew."]);
    assert.deepEqual(missing(one, ready), []);
    assert.deepEqual(missing(one, one.filled), ["Choose a crew."]);
    assert.deepEqual(missing(one, ready), []);
  });
  it("names what the person took away or left empty too", () => {
    const one = drafted();
    const { filled } = one;
    assert.deepEqual(missing(one, filled), []);
    assert.deepEqual(missing(one, { ...filled, event: "" }), [
      "Choose an event.",
    ]);
    const nobody = { people: [], roles: [], crews: [] };
    assert.deepEqual(missing(one, { ...filled, notify: nobody }), [
      "Choose who to tell.",
    ]);
    const blank = { key: "new", kind: "" as const, value: "", name: "" };
    assert.deepEqual(missing(one, { ...filled, conditions: [blank] }), [
      "Choose a condition.",
    ]);
    // A cleared name is a form error, after pressing the button.
    assert.deepEqual(missing(one, { ...filled, name: "" }), []);
  });
});

describe("a missing choice is not a problem (#1505)", () => {
  it("is a hint under its row; what doesn't fit or is gone is a warning", () => {
    const line = (over: Partial<Parameters<typeof model.rowLine>[0]>) =>
      model.rowLine({ misfit: false, gone: null, note: undefined, ...over });
    assert.equal(line({}), null);
    assert.deepEqual(line({ note: "Choose a location." }), {
      text: "Choose a location.",
      warns: false,
    });
    assert.equal(line({ misfit: true, note: "x" })?.warns, true);
    assert.deepEqual(line({ gone: "Gone.", note: "x" }), {
      text: "Gone.",
      warns: true,
    });
  });
  it("puts a crew to choose with the action where no crew can be chosen", () => {
    const one = drafted([crewOpen], []);
    const none = { ...CHOICES, crew: [] };
    const notes = model.draftNotes(one, one.filled, none);
    assert.deepEqual(notes.crews, []);
    assert.equal(notes.actions.length, 1);
  });
  it("never draws an open item with the warning's look", () => {
    const source = (file: string) =>
      readFileSync(
        new URL(`../src/automation-rules/${file}`, import.meta.url),
        "utf8",
      );
    assert.doesNotMatch(
      source("RuleDescribe.tsx"),
      /<Warning|automation-warning/,
    );
    // Only the planning overlap warns in the editor.
    assert.deepEqual(
      source("RuleEditor.tsx").match(/<Warning[^>]*>|automation-warning/g),
      ["<Warning text={text} />"],
    );
    const uses = source("RuleFields.tsx").match(
      /<Warning[^>]*text=\{[^}]*\}|automation-warning/g,
    );
    assert.deepEqual(uses, [
      "automation-warning",
      "<Warning id={`${id}-line`} text={line.text}",
      '<Warning text={t("web.automationRules.misfit")}',
      "<Warning key={kind} text={goneText(fillRefs[kind], fill[kind].name)}",
      '<Warning text={goneText("checklist_template", checklist.name)}',
      '<Warning key={id} text={goneText("crew", name)}',
      '<Warning key={id} text={goneText("person", name)}',
    ]);
  });
});
