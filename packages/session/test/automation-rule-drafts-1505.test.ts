import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  aiFeatures,
  parseAutomationRules,
  parseRuleDraftDecided,
  parseRuleDraftError,
  parseRuleDraftReply,
  type RuleDraftReply,
} from "../src/index.ts";

const crew = randomUUID();
const open = {
  field: "conditions",
  kind: "location",
  said: "Line 9",
  reason: "not_found",
};
const draft = {
  kind: "draft",
  proof: "body.mac",
  draft: {
    name: null,
    event: "work_order_created",
    conditions: [{ kind: "work_type", value: "breakdown" }],
    actions: [{ kind: "notify", people: [], roles: [], crews: [crew] }],
  },
  unsettled: [open],
  preview: null,
};
describe("the shared contract for drafting a rule", () => {
  it("reads each reply, dropping what it doesn't know", () => {
    const replies = [
      draft,
      {
        ...draft,
        unsettled: [],
        preview: {
          key: "k",
          from: "2026-12-01",
          days: 26,
          unknown: 0,
          matches: [],
        },
      },
      { kind: "declined", reason: "status" },
      { kind: "declined", reason: "not_a_rule" },
      { kind: "none", reason: "ai_off" },
    ];
    for (const reply of replies)
      assert.deepEqual(
        parseRuleDraftReply({ ...reply, advice: "Isolate it first" }),
        reply as RuleDraftReply,
      );
  });

  it("refuses a reply that isn't one", () => {
    const of = (over: object) => ({
      ...draft,
      draft: { ...draft.draft, ...over },
    });
    for (const body of [
      null,
      {},
      { kind: "saved" },
      { kind: "declined", reason: "because" },
      { kind: "none", reason: "declined" },
      { ...draft, proof: null },
      { ...draft, preview: undefined },
      { ...draft, unsettled: [{ ...open, reason: "unknown" }] },
      { ...draft, unsettled: [{ ...open, kind: "stock" }] },
      { ...draft, unsettled: [{ ...open, field: "state" }] },
      of({ event: "stock_changed" }),
      of({ conditions: [{ kind: "stock", value: "0" }] }),
      of({ actions: [{ kind: "call_webhook", url: "x" }] }),
    ])
      assert.throws(() => parseRuleDraftReply(body), JSON.stringify(body));
  });

  it("reads a decision only with the rule it made, and none for a rejection", () => {
    const rule_id = randomUUID();
    const accepted = { decision: "accepted", edited: [], rule_id, rules: [] };
    const rejected = { ...accepted, decision: "rejected", rule_id: null };
    assert.deepEqual(parseRuleDraftDecided(accepted), accepted);
    assert.deepEqual(parseRuleDraftDecided(rejected), rejected);
    for (const body of [
      { ...accepted, rule_id: null },
      { ...rejected, rule_id },
      { ...accepted, decision: "saved" },
      { ...accepted, edited: ["state"] },
      { ...accepted, rules: null },
    ])
      assert.throws(() => parseRuleDraftDecided(body), JSON.stringify(body));
  });

  it("reads the errors only drafting gives, and leaves the rest", () => {
    for (const error of [
      { error: "draft_not_found" },
      { error: "draft_decided", rule_id: randomUUID() },
      { error: "draft_decided", rule_id: null },
      { error: "draft_expired" },
      { error: "invalid", field: "request" },
      { error: "draft_unsettled", open: [open] },
    ])
      assert.deepEqual(parseRuleDraftError(error), error);
    for (const other of [
      null,
      { error: "draft_decided" },
      { error: "draft_decided", rule_id: "bad" },
      { error: "preview_needed" },
      { error: "invalid", field: "name" },
      { error: "draft_unsettled" },
      { error: "draft_unsettled", open: [{ field: "x" }] },
    ])
      assert.equal(parseRuleDraftError(other), null);
  });

  it("says on the list whether a rule can be described", () => {
    const choices = Object.fromEntries(
      [
        "sub_type",
        "asset",
        "asset_type",
        "location",
        "crew",
        "shift",
        "raised_by",
        "person",
        "lead",
        "checklist_template",
        "meter",
        "part",
        "webhook",
      ].map((kind) => [kind, []]),
    );
    const view = (more: object) => parseAutomationRules({ rules: [], ...more });
    assert.equal(view({ choices, can_describe: true }).can_describe, true);
    assert.ok(!("can_describe" in view({ choices })));
    assert.ok(!("can_describe" in view({ choices, can_describe: false })));
    assert.throws(() => view({ choices, can_describe: "yes" }));
  });

  it("is an AI feature that names exactly what is sent", () => {
    assert.ok(aiFeatures.includes("rule_drafts"));
    const { label, sends } = AI_FEATURES.rule_drafts;
    assert.equal(label, "Rule drafts");
    assert.deepEqual(
      sends.map((s) => [s.field, s.label]),
      [
        ["request", "the words typed for the rule"],
        ["work_types", "the names of any work sub-types"],
        ["crews", "crews"],
        ["places", "places"],
        ["assets", "assets at the site that those words match"],
      ],
    );
  });
});
