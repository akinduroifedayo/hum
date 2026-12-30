import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  type AutomationRuleChoices,
  aiOverviewCopy,
} from "@hum/session";
import { ruleDraftPayload } from "../src/automation-draft-answer.ts";

const named = (name: string) => ({
  id: name,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
});
const choices: AutomationRuleChoices = {
  sub_type: [named("Lubrication"), named("Filter change")],
  asset: [named("Drive Motor M-304"), named("Palletizer PZ-1")],
  asset_type: [named("Conveyor")],
  location: [named("Line 3"), named("Dock 1")],
  crew: [named("Crew A"), named("Crew B")],
  shift: [named("Night shift")],
  raised_by: [],
  lead: [],
  part: [],
  webhook: [],
  meter: [],
  checklist_template: [],
  person: [named("Morgan Sample")],
};
const { sends } = AI_FEATURES.rule_drafts;

describe("what the settings say a rule draft sends (#1505)", () => {
  it("is the words typed, and only the names those words match", () => {
    const none = "When a breakdown is created, tell every Planner.";
    assert.deepEqual(ruleDraftPayload(none, choices), {
      request: none,
      work_types: [],
      crews: [],
      places: [],
      assets: [],
    });
    const some =
      "When lubrication is added on Line 3 for Palletizer PZ-1, tell Crew B and Morgan Sample.";
    const payload = ruleDraftPayload(some, choices);
    assert.deepEqual(payload, {
      request: some,
      work_types: ["Lubrication"],
      crews: ["Crew B"],
      places: ["Line 3"],
      assets: ["Palletizer PZ-1"],
    });
    assert.deepEqual(
      sends.map(({ field }) => field),
      Object.keys(payload),
    );
    // One sentence for all five, so a part never reads as every name at the site.
    assert.equal(
      aiOverviewCopy.sends(sends.map(({ label }) => label)),
      "Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.",
    );
  });
});
