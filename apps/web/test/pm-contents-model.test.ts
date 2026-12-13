import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChecklistStepFields, InstructionRow } from "@hum/session";
import {
  pmApplyRefusalText,
  pmContentsFailure,
  pmContentsProblemText,
  pmInstructionLines,
  pmTemplateOffered,
  pmVersionStamp,
} from "../src/pm-contents-model.ts";

const entry = (created_by_name: string | null) => ({
  id: "v3",
  number: 3,
  created_at: "2026-12-08T16:41:00Z",
  created_by: null,
  created_by_name,
});

it("stamps a version with its author and the site's own time", () => {
  assert.equal(
    pmVersionStamp(entry("Morgan Bell"), "America/Chicago"),
    "Morgan Bell · 8 Dec 2026, 10:41",
  );
  assert.equal(
    pmVersionStamp(entry(null), "Europe/London"),
    "8 Dec 2026, 16:41",
  );
});

it("finds a save refusal's checklist step or part, and names it", () => {
  const step = pmContentsFailure({
    error: "bad_request",
    field: "checklist",
    problem: "limits_reversed",
    index: 2,
  });
  assert.deepEqual(step, {
    field: "checklist",
    problem: "limits_reversed",
    index: 2,
  });
  assert.match(
    pmContentsProblemText(step ?? assert.fail()),
    /^Checklist step 3: /,
  );
  const part = pmContentsFailure({
    error: "bad_request",
    field: "parts",
    problem: "quantity",
    index: 0,
  });
  assert.match(
    pmContentsProblemText(part ?? assert.fail()),
    /^Planned part 1: /,
  );
  assert.equal(
    pmContentsFailure({ error: "bad_request", field: "title" }),
    null,
  );
  assert.equal(pmContentsFailure({ error: "pm_changed" }), null);
});

it("says why an update was refused, naming the order", () => {
  assert.match(pmApplyRefusalText("started", "WO-1182"), /WO-1182/);
  assert.match(
    pmApplyRefusalText(null, "WO-1182"),
    /Nothing changed on WO-1182/,
  );
});

it("sums up instructions by the version a work order gets", () => {
  const row = (
    title: string,
    state: InstructionRow["state"],
    archived_at: string | null = null,
  ) => ({ title, safety: true, archived_at, state }) as InstructionRow;
  const issued = { number: 2 } as never;
  const waiting = {} as never;
  assert.deepEqual(
    pmInstructionLines([
      row("Compressor intake isolation", {
        kind: "issued",
        issued,
        waiting: null,
      }),
      row("Isolate the drive", { kind: "unapproved", waiting }),
      row(
        "Old procedure",
        { kind: "issued", issued, waiting: null },
        "2026-12-01",
      ),
    ]),
    [
      { title: "Compressor intake isolation", safety: true, number: 2 },
      { title: "Isolate the drive", safety: true, number: null },
    ],
  );
});

it("offers Save as template only for saved steps and a person who may", () => {
  const steps: ChecklistStepFields[] = [
    {
      section: "",
      kind: "pass_fail",
      title: "Check intake grille",
      required: true,
      reading_min: null,
      reading_max: null,
      reading_unit: null,
    },
  ];
  const may = { templates: true };
  assert.equal(pmTemplateOffered(steps, steps, may), true);
  assert.equal(pmTemplateOffered([...steps, ...steps], steps, may), false);
  assert.equal(pmTemplateOffered(steps, steps, { templates: false }), false);
  assert.equal(pmTemplateOffered([], [], may), false);
  assert.equal(pmTemplateOffered(steps, null, may), false);
});
