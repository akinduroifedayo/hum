import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesRule } from "../src/automation-match.ts";
import { apply, cases, type State, tinyMatcher } from "./automation-model.ts";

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
        state = apply(step, state, matches);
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
