import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AssetCriticality,
  answerOrigin,
  applyAssetCommands,
  assetCommandAction,
  assetFromRecord,
  type CriticalityAnswers,
  commandReason,
  criticalityLevel,
  criticalitySetBy,
  criticalityText,
  parseAssetCommand,
  parseAssetRow,
  sameAnswers,
  scoredBy,
  startingCriticality,
  type TreeAsset,
} from "../src/index.ts";

const answers = (
  safety: number,
  production: number,
  quality: number,
  repairCost: number,
): CriticalityAnswers => ({ safety, production, quality, repairCost });

test("the highest single answer sets the level: 5 is A, 4 is B, 3 is C, 1 or 2 is D, never a sum", () => {
  assert.equal(criticalityLevel(answers(1, 5, 1, 1)), "A");
  assert.equal(criticalityLevel(answers(4, 1, 1, 1)), "B");
  assert.equal(criticalityLevel(answers(2, 2, 3, 2)), "C");
  assert.equal(criticalityLevel(answers(2, 2, 2, 2)), "D");
  assert.equal(criticalityLevel(answers(1, 1, 1, 1)), "D");
  assert.equal(criticalityLevel(answers(4, 4, 4, 4)), "B");
  assert.equal(criticalityLevel(null), null);
});

test("on a tie the first question in order sets the level", () => {
  assert.equal(criticalitySetBy(answers(5, 5, 5, 5)), "safety");
  assert.equal(criticalitySetBy(answers(3, 4, 4, 1)), "production");
  assert.equal(criticalitySetBy(answers(1, 2, 4, 4)), "quality");
  assert.equal(criticalitySetBy(answers(1, 1, 1, 2)), "repairCost");
});

test("a child starts from its parent even when typed and the parent is Not scored; only a root takes its type's defaults", () => {
  const pump = { id: "t-pump", name: "Pump", defaults: answers(3, 4, 3, 3) };
  const scored = {
    id: "a-1",
    name: "Main Conveyor C-3",
    criticality: answers(2, 5, 2, 3),
  };
  const unscored = { id: "a-2", name: "Air Dryer AD-2", criticality: null };

  assert.deepEqual(startingCriticality(null, pump), {
    criticality: pump.defaults,
    criticality_source: { kind: "type", id: "t-pump", name: "Pump" },
  });
  assert.deepEqual(startingCriticality(scored, pump), {
    criticality: scored.criticality,
    criticality_source: {
      kind: "parent",
      id: "a-1",
      name: "Main Conveyor C-3",
    },
  });
  assert.deepEqual(startingCriticality(unscored, pump), {
    criticality: null,
    criticality_source: { kind: "parent", id: "a-2", name: "Air Dryer AD-2" },
  });
  assert.deepEqual(
    startingCriticality(null, { id: "t-x", name: "Custom", defaults: null }),
    { criticality: null, criticality_source: null },
  );
  assert.deepEqual(startingCriticality(null, null), {
    criticality: null,
    criticality_source: null,
  });
  const start = startingCriticality(null, pump);
  pump.defaults.safety = 5;
  assert.equal(start.criticality?.safety, 3);
});

test("each answer says where it came from; a score marks only the answers it changed", () => {
  const asset: AssetCriticality = {
    criticality: answers(3, 4, 3, 3),
    criticality_source: { kind: "type", id: "t", name: "Pump" },
    criticality_by: {},
  };
  assert.deepEqual(answerOrigin("safety", asset), {
    kind: "type",
    name: "Pump",
  });
  const by = scoredBy(asset, answers(3, 5, 3, 1), {
    person_id: "p-1",
    name: "Dana Reyes",
  });
  assert.deepEqual(Object.keys(by).sort(), ["production", "repairCost"]);
  const after = {
    ...asset,
    criticality: answers(3, 5, 3, 1),
    criticality_by: by,
  };
  assert.deepEqual(answerOrigin("production", after), {
    kind: "changed",
    name: "Dana Reyes",
  });
  assert.deepEqual(answerOrigin("quality", after), {
    kind: "type",
    name: "Pump",
  });
  const again = scoredBy(after, answers(4, 5, 3, 1), {
    person_id: "p-2",
    name: "Pat Planner",
  });
  assert.equal(again.safety?.name, "Pat Planner");
  assert.equal(again.production?.name, "Dana Reyes");
  assert.equal(
    answerOrigin("safety", { ...asset, criticality: null }),
    null,
    "no answer, no tag",
  );
});

test("score is one whole command on the scoreCriticality row, with no reason", () => {
  assert.equal(assetCommandAction.score, "scoreCriticality");
  const to = answers(2, 5, 2, 3);
  assert.deepEqual(parseAssetCommand({ kind: "score", from: null, to }), {
    kind: "score",
    from: null,
    to,
  });
  const command = parseAssetCommand({
    kind: "score",
    from: answers(3, 4, 3, 3),
    to,
  });
  assert.ok(command);
  assert.equal(commandReason(command), null);
  for (const bad of [
    { kind: "score", from: null, to: { safety: 2, production: 5, quality: 2 } },
    { kind: "score", from: null, to: answers(0, 5, 2, 3) },
    { kind: "score", from: null, to: { ...to, extra: 1 } },
    { kind: "score", to },
    { kind: "score", from: { safety: 9 }, to },
    { kind: "score", from: null, to, reason: "why" },
  ])
    assert.equal(parseAssetCommand(bad), null, JSON.stringify(bad));
});

test("a phone's queued score applies only on the answers it was made on, never on a Retired asset", () => {
  const base = {
    location_id: "l",
    parent_id: null,
    code: null,
    asset_type_id: null,
  };
  const assets: TreeAsset[] = [
    { ...base, id: "a", name: "A", state: "in_service", criticality: null },
    {
      ...base,
      id: "b",
      name: "B",
      state: "in_service",
      criticality: answers(1, 1, 1, 1),
    },
    {
      ...base,
      id: "r",
      name: "R",
      state: "retired",
      criticality: answers(1, 1, 1, 1),
    },
  ];
  const to = answers(5, 1, 1, 1);
  const shown = applyAssetCommands(assets, [
    { asset_id: "a", command: { kind: "score", from: null, to } },
    {
      asset_id: "b",
      command: { kind: "score", from: answers(2, 2, 2, 2), to },
    },
    {
      asset_id: "r",
      command: { kind: "score", from: answers(1, 1, 1, 1), to },
    },
  ]);
  assert.deepEqual(shown[0]?.criticality, to);
  assert.deepEqual(shown[1]?.criticality, answers(1, 1, 1, 1));
  assert.deepEqual(shown[2]?.criticality, answers(1, 1, 1, 1));
  assert.equal(assets[0]?.criticality, null, "the input is not changed");
});

test("rows, records and the audit text read criticality", () => {
  assert.ok(sameAnswers(null, null));
  assert.ok(!sameAnswers(null, answers(1, 1, 1, 1)));
  assert.equal(
    criticalityText(answers(3, 5, 2, 1)),
    "Crit A: Safety 3, Production 5, Quality 2, Repair cost 1",
  );
  const row = {
    id: "a",
    site_id: "s",
    location_id: "l",
    parent_id: null,
    name: "A",
    code: "AST-0001",
    state: "in_service",
    asset_type_id: null,
    version: 1,
  };
  assert.equal(parseAssetRow({ ...row, criticality: null }).criticality, null);
  assert.deepEqual(
    parseAssetRow({ ...row, criticality: answers(1, 2, 3, 4) }).criticality,
    answers(1, 2, 3, 4),
  );
  assert.throws(() => parseAssetRow({ ...row, criticality: { safety: 1 } }));
  const record = assetFromRecord({
    id: "a",
    data: {
      ...row,
      criticality: answers(1, 2, 3, 4),
      criticality_source: { kind: "parent", id: "p", name: "Parent" },
      criticality_by: {
        safety: { person_id: "x", name: "Dana Reyes" },
        bogus: { person_id: "y", name: "Nobody" },
      },
    },
  });
  assert.deepEqual(record.criticality_source, {
    kind: "parent",
    id: "p",
    name: "Parent",
  });
  assert.deepEqual(record.criticality_by, {
    safety: { person_id: "x", name: "Dana Reyes" },
  });
});
