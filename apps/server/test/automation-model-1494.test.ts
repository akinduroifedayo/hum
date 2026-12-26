import assert from "node:assert/strict";
import { test } from "node:test";
import type { RuleCondition } from "@hum/session";
import { matchesRule, type RuleFacts } from "../src/automation-match.ts";

/** A model of running automation rules (#1494): order, one pass, no chains. The engine must behave as it does. */

/** These raise no event at all (Event rule 5). */
const QUIET: readonly string[] = [
  "import",
  "refresh",
  "undo of an import",
  "undo of a refresh",
  "restore",
];

type Field = "crew_id" | "lead_id";
interface Rule {
  id: string;
  on: boolean;
  /** How many events had reached Hum when it was last switched on. */
  since: number;
  conditions: RuleCondition[];
  fill: [Field, string];
}
interface Event {
  id: string;
  cause: string;
  facts: RuleFacts;
  /** The device's time, on the count `since` uses. Nothing may depend on it. */
  madeAt?: number;
}
interface State {
  rules: Rule[];
  record: Record<Field, string | null>;
  /** Fields a person cleared: blank on purpose, unlike one never filled. */
  emptied: Field[];
  arrived: Event[];
  ran: string[];
  actions: string[];
  webhook: string[];
}
type Matcher = typeof matchesRule;
type Step = (state: State, matches: Matcher) => State;

const arrive =
  (event: Event): Step =>
  (state) =>
    QUIET.includes(event.cause)
      ? state
      : {
          ...state,
          arrived: [...state.arrived, event],
          webhook: [...state.webhook, event.id],
        };

/** One pass over the rules for one event; `stopAfter` that many ran, it fails and rolls back. */
const deliver =
  (id: string, stopAfter?: number): Step =>
  (state, matches) => {
    const place = state.arrived.findIndex((e) => e.id === id);
    const event = state.arrived[place];
    if (!event || event.cause === "rule") return state;
    let next = state;
    let count = 0;
    for (const rule of state.rules) {
      const run = `${id}/${rule.id}`;
      if (!rule.on || place < rule.since || state.ran.includes(run)) continue;
      if (matches(rule.conditions, event.facts) !== true) continue;
      if (count++ === stopAfter) return state;
      next = { ...next, ran: [...next.ran, run] };
      const [field, value] = rule.fill;
      if (next.record[field] !== null || next.emptied.includes(field)) continue;
      const record = { ...next.record, [field]: value };
      const actions = [...next.actions, `${run} ${field}=${value}`];
      const facts = {
        ...event.facts,
        record: { ...event.facts.record, ...record },
      };
      const filled = { ...next, record, actions };
      next = arrive({ id: run, cause: "rule", facts })(filled, matches);
    }
    return next;
  };

const turn =
  (id: string, on: boolean): Step =>
  (state) => ({
    ...state,
    rules: state.rules.map((r) =>
      r.id === id
        ? { ...r, on, since: on ? state.arrived.length : r.since }
        : r,
    ),
  });
const reorder =
  (...ids: string[]): Step =>
  (state) => ({
    ...state,
    rules: ids.flatMap((id) => state.rules.filter((r) => r.id === id)),
  });
const add =
  (rule: Rule): Step =>
  (state) => ({ ...state, rules: [...state.rules, { ...rule, on: false }] });
const edit =
  (field: Field, value: string | null): Step =>
  (state) => ({
    ...state,
    record: { ...state.record, [field]: value },
    emptied:
      value === null && state.record[field] !== null
        ? [...state.emptied, field]
        : state.emptied,
  });

/** Written apart from `matchesRule`, for the equality conditions used here. */
const tinyMatcher: Matcher = (conditions, { record }) => {
  let answer: boolean | null = true;
  for (const { kind, value } of conditions) {
    const column = kind === "crew" ? "crew_id" : kind;
    if (!(column in record)) answer = null;
    else if (record[column] !== value) return false;
  }
  return answer;
};

const breakdown: RuleCondition = { kind: "work_type", value: "breakdown" };
const safety: RuleCondition = { kind: "work_type", value: "safety" };
/** The facts below don't say the urgency, so this is unknown. */
const urgent: RuleCondition = { kind: "urgency", value: "high" };
const isCrewB: RuleCondition = { kind: "crew", value: "B" };
const happen = (id: string, cause = "person", madeAt?: number) => {
  const record = { work_type: "breakdown", crew_id: null };
  const facts = { record, asset: null, places: [], placesKnown: true };
  return arrive({ id, cause, madeAt, facts });
};

const rule = (
  id: string,
  fill: Rule["fill"],
  ...conditions: RuleCondition[]
): Rule => ({ id, on: true, since: 0, conditions, fill });
const b = rule("b", ["crew_id", "B"], breakdown);
const c = rule("c", ["crew_id", "C"], breakdown);
const lead = rule("lead", ["lead_id", "Sam"]);
const no = rule("no", ["crew_id", "X"], breakdown, safety);
const unknown = rule("unknown", ["crew_id", "Y"], breakdown, urgent);
const next = rule("next", ["lead_id", "Sam"], isCrewB);

/** Worked out by hand: the rules that ran, what they filled, what the webhook got, then crew and lead. */
type Left = [ran: string, actions: string, webhook: string, record: string];
const both: Left = [
  "e1/b, e1/lead",
  "e1/b crew_id=B, e1/lead lead_id=Sam",
  "e1, e1/b, e1/lead",
  "B, Sam",
];
const onlyB: Left = ["e1/b", "e1/b crew_id=B", "e1, e1/b", "B, -"];
const nothing: Left = ["", "", "e1", "-, -"];
const e1 = happen("e1");
const e2 = happen("e2");
const go = deliver("e1");

type Case = [name: string, rules: Rule[], steps: Step[], left: Left];
const cases: Case[] = [
  ["matching rules run in list order", [b, lead], [e1, go], both],
  ["no match, or unknown, does nothing", [no, unknown, b], [e1, go], onlyB],
  [
    "a repeated delivery adds nothing, also after a reorder",
    [b, lead],
    [e1, go, go, reorder("lead", "b"), go],
    both,
  ],
  [
    "a delivery that stopped partway leaves nothing",
    [b, lead],
    [e1, deliver("e1", 1)],
    nothing,
  ],
  [
    "its retry runs each rule once",
    [b, lead],
    [e1, deliver("e1", 1), go, go],
    both,
  ],
  ["conditions read the event, not a rule's fill", [b, next], [e1, go], onlyB],
  [
    "a rule's own event reaches the webhook and starts no rule",
    [b, next],
    [e1, go, deliver("e1/b")],
    onlyB,
  ],
  ...["person", "agent", "integration", "hum"].map(
    (by): Case => [`${by} starts rules`, [b], [happen("e1", by), go], onlyB],
  ),
  ...[
    "import",
    "refresh",
    "undo of an import",
    "undo of a refresh",
    "restore",
  ].map(
    (by): Case => [
      `${by} reaches no rule and no webhook`,
      [b],
      [happen("e1", by), go],
      ["", "", "", "-, -"],
    ],
  ),
  [
    "an event made offline before the switch-on runs when it arrives after it",
    [{ ...b, on: false }],
    [e2, turn("b", true), happen("e1", "person", -40), deliver("e2"), go],
    ["e1/b", "e1/b crew_id=B", "e2, e1, e1/b", "B, -"],
  ],
  [
    "events that arrive and are processed out of order each run",
    [b],
    [
      happen("e2", "person", 2),
      happen("e1", "person", 1),
      happen("e3", "person", 3),
      go,
      deliver("e3"),
      deliver("e2"),
    ],
    ["e1/b, e3/b, e2/b", "e1/b crew_id=B", "e2, e1, e3, e1/b", "B, -"],
  ],
  ["a new rule starts off", [], [add(b), e1, go], nothing],
  [
    "a rule switched on starts with the next event to arrive",
    [],
    [add(b), e2, turn("b", true), e1, deliver("e2"), go, deliver("e2")],
    ["e1/b", "e1/b crew_id=B", "e2, e1, e1/b", "B, -"],
  ],
  [
    "a resumed rule skips what arrived before and during its pause",
    [b],
    [e1, turn("b", false), e2, turn("b", true), go, deliver("e2")],
    ["", "", "e1, e2", "-, -"],
  ],
  [
    "a rule paused before its event is handled never runs for it, also once resumed",
    [b],
    [e1, turn("b", false), go, turn("b", true), go],
    nothing,
  ],
  [
    "after a reorder the new first rule fills the field for later events",
    [b, c],
    [reorder("c", "b"), e1, go],
    ["e1/c, e1/b", "e1/c crew_id=C", "e1, e1/c", "C, -"],
  ],
  [
    "the first rule in the list fills the field",
    [b, c],
    [e1, go],
    ["e1/b, e1/c", "e1/b crew_id=B", "e1, e1/b", "B, -"],
  ],
  [
    "the order when the event is processed applies",
    [b, c],
    [e1, reorder("c", "b"), go],
    ["e1/c, e1/b", "e1/c crew_id=C", "e1, e1/c", "C, -"],
  ],
  [
    "a match on a field a person filled counts as run, with no action and no event",
    [b, lead],
    [e1, edit("crew_id", "D"), go, go],
    ["e1/b, e1/lead", "e1/lead lead_id=Sam", "e1, e1/lead", "D, Sam"],
  ],
  [
    "a field a person set and cleared before any rule stays blank, for later events too",
    [b],
    [edit("crew_id", "D"), edit("crew_id", null), e1, go, e2, deliver("e2")],
    ["e1/b, e2/b", "", "e1, e2", "-, -"],
  ],
  [
    "clearing one field leaves a never-filled one for a rule",
    [b, lead],
    [edit("crew_id", "D"), edit("crew_id", null), e1, go],
    ["e1/b, e1/lead", "e1/lead lead_id=Sam", "e1, e1/lead", "-, Sam"],
  ],
  [
    "clearing a field that was never filled changes nothing, so a rule fills it",
    [b],
    [edit("crew_id", null), e1, go],
    onlyB,
  ],
  ...["D", null].map(
    (value): Case => [
      `a rule's value that a person ${value ? "changed" : "cleared"} stays so, for later events too`,
      [b],
      [e1, go, edit("crew_id", value), go, e2, deliver("e2")],
      ["e1/b, e2/b", "e1/b crew_id=B", "e1, e1/b, e2", `${value ?? "-"}, -`],
    ],
  ),
];

for (const [name, rules, steps, left] of cases)
  test(name, () => {
    const [tiny, real] = [tinyMatcher, matchesRule].map((matches) => {
      let state: State = {
        rules,
        record: { crew_id: null, lead_id: null },
        emptied: [],
        arrived: [],
        ran: [],
        actions: [],
        webhook: [],
      };
      return steps.map((step) => {
        state = step(state, matches);
        return state;
      });
    });
    assert.deepEqual(real, tiny, "the two matchers disagree");
    const end = tiny?.at(-1);
    assert.ok(end);
    const { crew_id, lead_id } = end.record;
    const lists = [end.ran, end.actions, end.webhook];
    assert.deepEqual(
      [...lists, [crew_id ?? "-", lead_id ?? "-"]].map((l) => l.join(", ")),
      left,
    );
  });
