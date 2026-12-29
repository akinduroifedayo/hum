import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ApprovalPlace,
  ApprovalRule,
  ApprovalWaiting,
} from "@hum/session";
import {
  decidesText,
  draftConditions,
  draftOfRule,
  endingWords,
  failureText,
  followRuleMove,
  goneText,
  matchesText,
  movedTo,
  overlapAbove,
  parseApprovalRulesError,
  pickedPlace,
  type RuleDraft,
  ruleInput,
  ruleProblems,
  typedPlace,
  waitingUnder,
} from "../src/approval-rules-model.ts";

const GRACE = { id: "grace", name: "Grace Sample", can_decide: true };
const SAM = { id: "sam", name: "Sam Sample", can_decide: true };
const place = (id: string, parent_id: string | null): ApprovalPlace => ({
  kind: "location",
  id,
  code: id.toUpperCase(),
  name: id === "line" ? "Line 1" : id,
  parent_id,
  location_id: null,
  retired: false,
});
const PLACES = [
  place("plant", null),
  place("line", "plant"),
  place("store", "plant"),
];
const LINE = PLACES[1] as ApprovalPlace;

const rule = (over: Partial<ApprovalRule> = {}): ApprovalRule => ({
  id: "one",
  version: 1,
  name: "Big jobs",
  enabled: true,
  work_type: null,
  cost_over: null,
  place: null,
  approver: { kind: "person", ...GRACE },
  backup: SAM,
  forbid_own_request: false,
  ...over,
});

it("says what a rule matches in one sentence", () => {
  const text = (over: Partial<ApprovalRule>) => matchesText(rule(over), "USD");
  assert.equal(text({}), "Every work order at this site");
  assert.equal(text({ cost_over: 2500 }), "Estimated cost over $2,500");
  assert.equal(text({ cost_over: 0 }), "Estimated cost over $0");
  assert.equal(
    text({ work_type: "improvement", place: LINE }),
    "Improvement work on Line 1, with anything under it",
  );
  assert.equal(
    text({ work_type: "safety", place: LINE, cost_over: 99.5 }),
    "Safety work on Line 1, with anything under it, with an estimated cost over $99.50",
  );
});

it("says who decides, and who does when they no longer can", () => {
  const supervisor = (holders: number) =>
    ({ kind: "role", role: "Supervisor", holders }) as const;
  assert.equal(
    decidesText(rule()),
    "Grace Sample decides. Sam Sample is the backup.",
  );
  assert.equal(
    decidesText(rule({ approver: supervisor(2) })),
    "Any Supervisor decides. Sam Sample is the backup.",
  );
  assert.equal(goneText(rule()), null);
  const left = { kind: "person", ...GRACE, can_decide: false } as const;
  assert.equal(
    goneText(rule({ approver: left })),
    "Grace Sample can’t approve here any more. Sam Sample decides until you choose someone.",
  );
  assert.equal(
    goneText(rule({ approver: supervisor(0) })),
    "Nobody at this site is a Supervisor. Sam Sample decides until someone is.",
  );
  assert.equal(
    goneText(rule({ approver: left, backup: { ...SAM, can_decide: false } })),
    "Nobody can decide this one. Choose an approver.",
  );
  assert.equal(
    goneText(rule({ backup: { ...SAM, can_decide: false } })),
    "Sam Sample can’t approve here any more. Choose another backup.",
  );
});

it("warns under the lower of two rules that are on and overlap", () => {
  const high = rule({ id: "high", place: LINE });
  const low = rule({ id: "low", cost_over: 100 });
  const above = (a: ApprovalRule, b: ApprovalRule) =>
    overlapAbove([a, b], b, 1, PLACES)?.id ?? null;
  assert.equal(above(high, low), "high");
  assert.equal(overlapAbove([high, low], high, 0, PLACES), null);
  assert.equal(above({ ...high, enabled: false }, low), null);
  assert.equal(above(high, { ...low, enabled: false }), null);
  const store = PLACES[2] as ApprovalPlace;
  assert.equal(above(high, { ...low, place: store }), null);
  assert.equal(
    above(high, { ...low, place: PLACES[0] as ApprovalPlace }),
    "high",
  );
});

it("moves one rule and sends the order it moved from", () => {
  const rules = ["a", "b", "c"].map((id) => rule({ id }));
  assert.deepEqual(movedTo(rules, "c", 0), {
    from: ["a", "b", "c"],
    to: ["c", "a", "b"],
  });
  assert.deepEqual(movedTo(rules, "a", 1).to, ["b", "a", "c"]);
});

describe("More after a rule moves", () => {
  function start(keyboard = true) {
    const pane = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 104, bottom: 791 }),
    };
    const more = {
      focused: keyboard,
      top: 659.5,
      matches(selector: string) {
        return selector === ":focus-visible" && this.focused;
      },
      getBoundingClientRect() {
        return { top: this.top, bottom: this.top + 32 };
      },
    };
    return { more, pane, reveal: followRuleMove(more, pane) };
  }

  it("clears the dock by the ring and leaves the visible move back alone", () => {
    const { more, pane, reveal } = start();
    more.top = 842.5;
    reveal();
    assert.equal(pane.scrollTop, 88);
    const back = followRuleMove(more, pane);
    more.top = 571.5;
    back();
    assert.equal(pane.scrollTop, 88);
  });

  it("clears the header even when only the ring is clipped", () => {
    const { more, pane } = start();
    pane.scrollTop = 200;
    const reveal = followRuleMove(more, pane);
    more.top = 106.5;
    reveal();
    assert.equal(pane.scrollTop, 198);
  });

  it("leaves pointer moves and later scroll or focus choices alone", () => {
    for (const change of ["pointer", "scroll", "focus"]) {
      const { more, pane, reveal } = start(change !== "pointer");
      more.top = 842.5;
      more.focused = change !== "focus";
      if (change === "scroll") pane.scrollTop = 45;
      reveal();
      assert.equal(pane.scrollTop, change === "scroll" ? 45 : 0, change);
    }
  });
});

it("blocks a save until the rule has a name, an approver and another backup", () => {
  const empty = draftOfRule(null);
  assert.deepEqual(ruleProblems(empty, "USD", PLACES), {
    name: "Give the rule a name.",
    approver: "Choose who decides.",
    backup: "Choose a backup.",
  });
  const draft = draftOfRule(rule({ cost_over: 2500, place: LINE }));
  assert.deepEqual(ruleProblems(draft, "USD", PLACES), {});
  assert.deepEqual(ruleProblems({ ...draft, backup: "grace" }, "USD", PLACES), {
    backup: "Choose someone other than the approver.",
  });
  assert.match(
    ruleProblems({ ...draft, cost: "lots" }, "USD", PLACES).cost_over ?? "",
    /up to two decimals/,
  );
  assert.deepEqual(ruleInput(draft), {
    name: "Big jobs",
    work_type: null,
    cost_over: 2500,
    location_id: "line",
    asset_id: null,
    approver_person_id: "grace",
    approver_role: null,
    backup_person_id: "sam",
    forbid_own_request: false,
  });
});

it("reads a limit written the way the empty field shows it", () => {
  const limit = (cost: string) =>
    draftConditions({ ...draftOfRule(null), cost })?.cost_over;
  assert.equal(limit("$2,500"), 2500);
  assert.equal(limit("CA$1,250,000.50"), 1250000.5);
  assert.equal(limit("2500"), 2500);
  assert.equal(limit("$0"), 0);
  assert.equal(limit("0"), 0);
  assert.equal(limit(""), null);
  assert.equal(limit("  "), null);
  for (const symbol of ["$", "£", " $ ", "CA$"]) {
    assert.equal(limit(symbol), undefined, symbol);
    const draft = { ...draftOfRule(rule()), cost: symbol };
    assert.ok(ruleProblems(draft, "USD", PLACES).cost_over, symbol);
  }
  for (const wrong of ["2,5", "2,50", "25,00", "1,2345"])
    assert.equal(limit(wrong), undefined, wrong);
});

describe("the place, as it is typed", () => {
  const start = draftOfRule(rule({ place: LINE }));
  const left =
    "Choose an asset or location from the list, or empty this field.";
  const after = (draft: RuleDraft, ...steps: Partial<RuleDraft>[]): RuleDraft =>
    Object.assign({}, draft, ...steps);
  const saved = (draft: RuleDraft) => ruleInput(draft).location_id;

  it("stays chosen while it is typed over, and comes back on leaving", () => {
    const typing = after(start, typedPlace("Lin"));
    assert.equal(typing.placeText, "Lin");
    assert.equal(ruleProblems(typing, "USD", PLACES).place, undefined);
    assert.equal(saved(typing), "line");
    const gone = after(typing, pickedPlace(LINE));
    assert.equal(gone.placeText, null);
    assert.equal(saved(gone), "line");
  });

  it("is any place once the field is emptied on purpose", () => {
    const emptied = after(start, typedPlace("L"), typedPlace(""));
    assert.deepEqual(ruleProblems(emptied, "USD", PLACES), {});
    assert.equal(emptied.placeText, null);
    assert.equal(saved(emptied), null);
    assert.deepEqual(typedPlace("  "), typedPlace(""));
  });

  it("blocks a save while text is left with nothing chosen", () => {
    const text = after(start, typedPlace(""), typedPlace("Lin"));
    const gone = after(text, pickedPlace(null));
    assert.equal(gone.placeText, "Lin");
    assert.deepEqual(ruleProblems(gone, "USD", PLACES), { place: left });
    assert.equal(draftConditions(gone), null);
    assert.deepEqual(
      ruleProblems(after(gone, typedPlace("")), "USD", PLACES),
      {},
    );
    const picked = after(gone, pickedPlace(LINE));
    assert.deepEqual(ruleProblems(picked, "USD", PLACES), {});
    assert.equal(saved(picked), "line");
  });
});

it("keeps a chosen place that was removed, until it is cleared or replaced", () => {
  const draft = { ...draftOfRule(rule()), ...pickedPlace(LINE) };
  const left = PLACES.filter((p) => p.id !== "line");
  const problems = (d: RuleDraft) => ruleProblems(d, "USD", left);
  assert.deepEqual(problems(draft), {
    place: "This asset or location was removed. Choose another.",
  });
  assert.equal(ruleInput(draft).location_id, "line");
  const typing = { ...draft, ...typedPlace("Li") };
  assert.ok(problems(typing).place);
  assert.deepEqual(problems({ ...draft, ...typedPlace("") }), {});
  const store = PLACES[2] as ApprovalPlace;
  const replaced = { ...draft, ...pickedPlace(store) };
  assert.deepEqual(problems(replaced), {});
  assert.equal(ruleInput(replaced).location_id, "store");
});

it("asks again for a person who can no longer decide", () => {
  const draft = draftOfRule(
    rule({ approver: { kind: "person", ...GRACE, can_decide: false } }),
  );
  assert.equal(
    ruleProblems(draft, "USD", PLACES).approver,
    "Choose who decides.",
  );
});

it("says an add went through before its last changes", () => {
  const error = parseApprovalRulesError({ error: "id_taken" });
  assert.ok(error);
  assert.equal(
    failureText(error, "America/Chicago"),
    "Hum already added this rule, without your last changes. Save again to make them.",
  );
});

it("names who changed the rule, at the site's own time", () => {
  assert.equal(
    failureText(
      {
        error: "approval_rule_changed",
        by: "Ada Admin",
        at: "2026-12-26T15:20:00.000Z",
      },
      "America/Chicago",
    ),
    "Ada Admin changed this rule at 09:20.",
  );
});

it("says which approvals a switch or a removal ends (#1481)", () => {
  const grace = { kind: "person", id: "grace", name: "Grace Sample" } as const;
  const waits = (id: string, over: Partial<ApprovalWaiting> = {}) => ({
    rule_id: "one",
    id,
    code: `WO-${id}`,
    title: "Rebuild the gearbox",
    estimated_cost: 3000,
    waits_for: grace,
    ...over,
  });
  const other = waits("9", {
    rule_id: "two",
    waits_for: { kind: "role", role: "Supervisor" },
  });
  const waiting = [waits("1"), waits("2"), other];
  const view = { on: true, currency: "USD", rules: [rule()] };
  assert.deepEqual(waitingUnder(view, rule()), [], "an older server says none");
  const under = waitingUnder({ ...view, waiting }, rule());
  assert.deepEqual(under, waiting.slice(0, 2));

  const off = endingWords({ kind: "off", rule: rule() }, under);
  assert.deepEqual(
    [off.title, off.body, off.cancel, off.confirm],
    [
      "Switch off “Big jobs”?",
      "2 work orders are waiting for Grace Sample under this rule. Their approvals end now, and the work can start once its other checks are met.",
      "Keep it on",
      "Switch off and end 2 approvals",
    ],
  );
  assert.match(
    off.keeps,
    /^What was .* its record\. Switching the rule on again/,
  );

  const gone = endingWords({ kind: "remove", rule: rule() }, [waits("1")]);
  assert.deepEqual(
    [gone.title, gone.keeps, gone.cancel, gone.confirm],
    [
      "Remove “Big jobs”?",
      "What was already approved or rejected keeps its record.",
      "Keep it",
      "Remove and end 1 approval",
    ],
  );
  const site = endingWords(
    { kind: "site", site: "Dallas Plant 02" },
    waitingUnder({ ...view, waiting }, null),
  );
  assert.equal(site.title, "Switch off approvals at Dallas Plant 02?");
  assert.match(site.body, /^3 work orders are waiting for approval\. /);
  assert.match(
    endingWords({ kind: "off", rule: rule() }, waiting).body,
    /^3 work orders are waiting for approval under this rule\. /,
    "they don't all wait for the same person",
  );
});
