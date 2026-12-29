import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AutomationRuleChoices } from "@hum/session";
import { createDevNameplateAi } from "../dev/fake-nameplate.ts";
import {
  readRuleDraftAnswer,
  readRuleRequest,
  ruleDraftPayload,
  settleRuleDraft,
} from "../src/automation-draft-answer.ts";

const named = (id: string, name: string) => ({
  id,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
});
const LINE_3 = "00000000-0000-4000-8000-000000000001";
const CREW_A = "00000000-0000-4000-8000-000000000002";
const CREW_B = "00000000-0000-4000-8000-000000000003";
const choices: AutomationRuleChoices = {
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [named(LINE_3, "Line 3")],
  crew: [named(CREW_A, "Crew A"), named(CREW_B, "Crew B")],
  shift: [],
  raised_by: [],
  lead: [],
  part: [],
  webhook: [],
  meter: [],
  checklist_template: [],
  person: [],
};

async function send(request: string) {
  const { fetch } = createDevNameplateAi({ HUM_DEV_FAKE_AI_DELAY_MS: "0" });
  return fetch("https://fake-ai.invalid/run", {
    method: "POST",
    body: JSON.stringify({
      feature: "rule_drafts",
      data: ruleDraftPayload(request, choices),
    }),
  });
}
async function settled(words: string) {
  const read = readRuleRequest(words);
  assert.ok(read && "request" in read, "Hum sends these words");
  const { request } = read;
  const answer = readRuleDraftAnswer(await (await send(request)).json());
  assert.ok(answer?.outcome === "draft", "the fake answers in Hum's contract");
  const got = settleRuleDraft(request, answer, choices);
  assert.ok(got, "and quotes the words it was sent");
  return {
    ...got,
    left: got.unsettled.map((u) => [u.field, u.kind, u.reason, u.said]),
  };
}

describe("the development rule draft fake (#1505)", () => {
  it("drafts a whole rule, the same each time", async () => {
    const words =
      "When a breakdown is created on Line 3, tell Crew B and every Planner.";
    const got = await settled(words);
    assert.deepEqual(got.left, []);
    assert.deepEqual(got.draft, {
      name: "Line 3 breakdown",
      event: "work_order_created",
      conditions: [
        { kind: "work_type", value: "breakdown" },
        { kind: "location", value: LINE_3 },
      ],
      actions: [
        { kind: "notify", people: [], roles: ["Planner"], crews: [CREW_B] },
      ],
    });
    assert.deepEqual(await settled(words), got);
  });

  it("leaves a crew, a place, spare words and a webhook for Hum to report", async () => {
    const missing = await settled(
      "When a breakdown is created on Line 9, tell Crew Z.",
    );
    assert.deepEqual(missing.left, [
      ["conditions", "location", "not_found", "Line 9"],
      ["actions", "crew", "not_found", "Crew Z"],
    ]);
    const spare = await settled(
      "When a breakdown is created on Line 3 except on weekends, tell Crew B.",
    );
    assert.deepEqual(
      spare.left.map(([field, , reason]) => [field, reason]),
      [["request", "not_used"]],
    );
    const webhook = await settled(
      "When a breakdown is created on Line 3, tell Crew B, and call Line board.",
    );
    assert.deepEqual(webhook.left, [
      ["actions", "call_webhook", "by_hand", "call Line board"],
    ]);
    const status = await settled(
      "When a work order is moved to planned, tell Crew B.",
    );
    assert.deepEqual(
      status.left.map(([field, , reason]) => [field, reason]),
      [
        ["event", "any_status"],
        ["name", "missing"],
      ],
    );
  });

  it("starts from an event of its own when the words say one", async () => {
    for (const [words, event] of [
      ["a work order is put on hold", "work_on_hold"],
      ["a work order is approved", "approval_approved"],
      ["a meter reading is confirmed", "meter_reading_confirmed"],
      ["a work order is assigned to someone or to a crew", "work_assigned"],
      ["a work order’s day or shift changes", "work_rescheduled"],
      ["a work order is due today or overdue", "work_due"],
      ["reserved parts are moved to another work order", "work_parts_moved"],
      ["there are not enough parts for a work order", "work_parts_short"],
      ["parts are issued to a work order", "work_parts_issued"],
      ["parts from a work order are returned to stock", "work_parts_returned"],
      ["parts for a work order are picked", "work_parts_picked"],
      ["a work order’s parts are ready to collect", "work_parts_kit_ready"],
    ] as const) {
      const got = await settled(`When ${words}, tell Crew B.`);
      assert.equal(got.draft.event, event);
      assert.deepEqual(got.left, [["name", null, "missing", null]]);
    }
  });

  it("declines as a provider does, and can be down", async () => {
    const declined = await send("Cuando hay una avería, cerrar la orden.");
    assert.deepEqual(readRuleDraftAnswer(await declined.json()), {
      outcome: "declined",
      reason: "status",
    });
    assert.equal((await send("Tell Crew B, no answer")).status, 503);
  });
});
