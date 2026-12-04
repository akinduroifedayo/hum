import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssetCriticality, CriticalityAnswers } from "@hum/session";
import { criticalityCopy } from "../src/assets-copy.ts";
import {
  critChip,
  draftOrigin,
  previewLine,
  scoreInfo,
  setsLevelText,
  sourcesText,
  startLine,
} from "../src/criticality-model.ts";
import { designMd } from "./glossary.ts";

const answers = (
  safety: number,
  production: number,
  quality: number,
  repairCost: number,
): CriticalityAnswers => ({ safety, production, quality, repairCost });

describe("criticality on the web asset page", () => {
  it("shows Crit and the level's one answer, or the amber Not scored", () => {
    assert.deepEqual(critChip(answers(2, 5, 2, 3)), {
      text: "Crit A",
      label: "Criticality A",
      level: "A",
    });
    assert.equal(critChip(answers(4, 4, 1, 1)).text, "Crit B");
    assert.equal(critChip(answers(3, 1, 1, 1)).text, "Crit C");
    assert.equal(critChip(answers(2, 2, 2, 2)).text, "Crit D");
    assert.deepEqual(critChip(null), {
      text: "Not scored",
      label: "Not scored",
      level: null,
    });
    assert.equal(
      setsLevelText(answers(1, 4, 4, 1)),
      "Production 4 sets the level",
    );
    assert.equal(setsLevelText(null), null);
  });

  it("names where the answers came from, and who changed each", () => {
    const child: AssetCriticality = {
      criticality: answers(2, 5, 2, 3),
      criticality_source: {
        kind: "parent",
        id: "a",
        name: "Main Conveyor C-3",
      },
      criticality_by: {
        quality: {
          person_id: "p",
          name: "Dana Reyes",
          changed_at: "2026-12-04T00:30:00Z",
        },
      },
    };
    assert.equal(
      sourcesText(child, "America/Chicago"),
      "From Main Conveyor C-3 · 1 answer changed by Dana Reyes, 3 Dec",
    );
    assert.equal(
      startLine("Drive Motor M-304", child.criticality_source),
      "Drive Motor M-304 is a child asset of Main Conveyor C-3, so its answers start from Main Conveyor C-3’s answers. Change any that differ.",
    );
    assert.match(
      scoreInfo("Drive Motor M-304", child, "America/Chicago") ?? "",
      /Dana Reyes changed Quality on 3 Dec\.$/,
    );
    assert.equal(startLine("Air Dryer AD-2", null), null);
    assert.equal(
      draftOrigin(child, { safety: 3 }, "safety", "Pat Planner"),
      "Changed by Pat Planner",
    );
    assert.equal(
      draftOrigin(child, { safety: 2 }, "safety", "Pat Planner"),
      "From Main Conveyor C-3",
    );
    assert.equal(draftOrigin(child, {}, "safety", "Pat Planner"), null);
    assert.equal(
      previewLine({ kind: "type", id: "t", name: "Pump" }),
      "Starts from the Pump type’s default answers. Score it after adding to change any.",
    );
  });

  it("keeps DESIGN.md's approved words for the card and the dialog", () => {
    assert.ok(designMd.includes(criticalityCopy.unscoredBody("<name>")));
    assert.ok(designMd.includes(criticalityCopy.unscoredTitle));
    assert.ok(designMd.includes(criticalityCopy.foot));
  });
});
