import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ImportTable } from "@hum/session";
import type {
  ImportDecision,
  ImportVerdict,
} from "../src/import-ai-proposals.ts";
import type {
  ImportReview,
  ImportReviewSheet,
} from "../src/import-ai-review.ts";
import { planImport } from "../src/import-plan.ts";
import { startImportAi } from "./import-ai-harness.ts";
import { readQuestionBody } from "./import-ai-packet-reader.ts";
import {
  asked,
  claim,
  converted,
  decide,
  mappingOf,
  open,
  question,
  table,
} from "./import-ai-review-harness.ts";

const SAFETY = "Wear gloves";
const SITE = {
  locations: [
    {
      id: "l0",
      code: "LOC-0",
      name: "Coil Bay",
      parent_id: null,
      source_ids: [],
    },
  ],
  assets: [],
};
const urgency = {
  column: 1,
  field: "work_order.urgency",
  options: ["high", "low"],
};
/** The question beside each procedure column, which the AI is still asked. */
const BESIDE = "f1s1c2:work_order.urgency:1";

interface Case {
  job: string;
  file: ImportTable;
  /** Which column, from 0, holds the safety text. */
  at: number;
  sheet: Omit<ImportReviewSheet, "id">;
  /** What a person decides by hand on each of its questions. */
  byHand: Record<string, ImportVerdict>;
  /** Asked of the AI still, without the column. */
  stillAsked?: string[];
}

const NAMED = {
  kind: "asset" as const,
  columns: [null, null, "name" as const],
  identify: 0,
};
const names = (id: string, name: string) =>
  table(
    ["ID", "Priority", "Name"],
    ["L-1", "High", "Coil pump"],
    [id, "", name],
    ["L-1-1", "", "Coil pump motor"],
  );
const pms = (heading: string, ...cells: string[]) =>
  table(
    ["ID", "Priority", heading],
    ...cells.map((cell, row) => [`P-${row}`, row ? "" : "High", cell]),
  );

const CASES: Case[] = [
  {
    job: "values",
    file: pms("Status", "Active", SAFETY),
    at: 2,
    sheet: {
      values: [
        urgency,
        { column: 2, field: "asset.state", options: ["in_service", "retired"] },
      ],
    },
    byHand: {
      "f1s1c3:asset.state:1": "leave_out",
      "f1s1c3:asset.state:2": { edit: "asset.state:retired" },
    },
  },
  {
    job: "separators",
    file: pms("Category", "Red;Blue", SAFETY),
    at: 2,
    sheet: {
      values: [
        urgency,
        {
          column: 2,
          field: "asset.category",
          options: ["Red line"],
          cells: { multiple: true, separator: ";" },
        },
      ],
    },
    byHand: { "f1s1c3:list": { edit: "list:;" } },
  },
  {
    job: "asset types and hierarchy by name",
    file: names("L-2", SAFETY),
    at: 2,
    sheet: {
      mapping: NAMED,
      values: [urgency],
      types: { names: ["Pump", "Motor"], typed: ["gloves"] },
    },
    byHand: {
      "f1s1c3:asset.type:2": { edit: "asset.type:Motor" },
      "f1s1c3:asset.type:3": { edit: "asset.type:Motor" },
      "f1s1:parent": { edit: "parent:number" },
    },
  },
  {
    job: "hierarchy by number",
    file: names(SAFETY, "Quench fan"),
    at: 0,
    sheet: { mapping: NAMED, values: [urgency] },
    byHand: { "f1s1:parent": { edit: "parent:number" } },
    stillAsked: ["f1s1:parent"],
  },
  {
    job: "PM intervals",
    file: pms("Recurrence Type", "weekly", "monthly", SAFETY),
    at: 2,
    sheet: { values: [urgency], pm: { interval_days: 2 } },
    byHand: {
      "f1s1c3:pm.interval:1": { edit: "pm.interval:7 days" },
      "f1s1c3:pm.interval:2": { convert: { word: "monthly", days: 30 } },
      "f1s1c3:pm.interval:3": { convert: { word: SAFETY, days: 7 } },
    },
  },
  {
    job: "PM modes",
    file: pms("PM Type", "fixed", SAFETY),
    at: 2,
    sheet: { values: [urgency], pm: { mode: 2 } },
    byHand: {
      "f1s1c3:pm.mode:1": { edit: "pm.mode:fixed" },
      "f1s1c3:pm.mode:2": { edit: "pm.mode:floating" },
    },
  },
  {
    job: "PM dates",
    file: pms("Next Due Date", "04/05/2026", "30/09/2026", SAFETY),
    at: 2,
    sheet: { values: [urgency], pm: { first_due: 2 } },
    byHand: { "f1s1c3:dates": { edit: "dates:day" } },
  },
];

const reviewOf = ({ file, sheet }: Pick<Case, "file" | "sheet">) =>
  open([{ sources: [file] }], { id: "f1s1", ...sheet });

/** The same sheet as if it had no such column: nothing about it may show in what is sent. */
const without = ({ file, at, sheet }: Case): Pick<Case, "file" | "sheet"> => ({
  file: {
    ...file,
    headers: file.headers.map((h, column) => (column === at ? "" : h)),
    rows: file.rows.map(({ row, cells }) => ({
      row,
      cells: cells.map((cell, column) => (column === at ? "" : cell)),
    })),
  },
  sheet: {
    values: [urgency],
    ...(sheet.mapping &&
      sheet.mapping.columns[at] !== "name" && {
        mapping: { ...sheet.mapping, identify: null },
      }),
  },
});

const handled = (review: ImportReview, by: Case["byHand"]): ImportDecision[] =>
  Object.entries(by).map(([id, verdict]) => decide(review, id, verdict));

describe("a column that looks like a procedure is a person's to match (#1495, Import rules 25 and 27)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());

  for (const one of CASES)
    it(`sends nothing about it, and takes it by hand: ${one.job}`, async () => {
      const before = JSON.stringify(one.file);
      const review = reviewOf(one);
      const site = await t.newSite();
      const ask = async (of: ImportReview) => {
        t.requests.length = 0;
        const answer = await of.ask(
          { pool: t.h.appPool, gateway: t.gateway },
          { person: t.sam, site, questions: of.questions },
        );
        assert.equal(t.requests.length, 1);
        assert.ok("outcome" in answer && answer.outcome === "proposals");
        return { body: asked(t.requests[0]), proposals: answer.proposals };
      };
      t.reply({ proposals: [claim(BESIDE, "work_order.urgency:high")] });
      const { body, proposals } = await ask(review);
      const still = [BESIDE, ...(one.stillAsked ?? [])];
      assert.deepEqual(
        readQuestionBody(body).questions.map(({ id }) => id),
        still,
      );
      assert.equal(body, (await ask(reviewOf(without(one)))).body);
      assert.deepEqual(
        proposals.flatMap((p) => (p.group === "needs_a_look" ? p.target : [])),
        [BESIDE],
      );

      const own = review.questions.filter(({ id }) => !still.includes(id));
      assert.ok(own.length > 0 || one.stillAsked);
      for (const mine of own) {
        assert.equal(mine.kept, "procedure", mine.id);
        for (const { value } of mine.options) {
          const forged = {
            ...claim(mine.id, value),
            group: "needs_a_look" as const,
            context: mine.context,
            about: mine.about,
            option: value,
            rows: mine.rows,
          };
          assert.deepEqual(review.decide(mine, forged, "accept"), {
            refused: "altered",
          });
          const told = review.read([mine], {
            proposals: [claim(mine.id, value)],
          });
          assert.ok(
            !told || told.proposals.every((p) => p.group === "cant_place"),
          );
        }
      }

      const decisions = handled(review, one.byHand);
      assert.ok(decisions.every(({ manual, decided }) => manual && decided));
      const [forged] = decisions;
      const picked = asked(forged).decided;
      const option =
        picked && "option" in picked
          ? picked.option
          : asked(question(review, asked(forged).target).options[0]).value;
      assert.deepEqual(
        review.convert([
          {
            ...asked(forged),
            manual: false,
            proposed: option,
            reason: "Fits.",
          },
        ]),
        {
          outcome: "refused",
          refusals: [{ target: asked(forged).target, why: "altered" }],
        },
      );
      if (one.job === "values")
        assert.deepEqual(
          review.convert(decisions),
          {
            outcome: "refused",
            refusals: decisions.map(({ target }) => ({
              target,
              why: "unsupported_by_importer",
            })),
          },
          "as for any state: the importer has no field for it",
        );
      else converted(review.convert(decisions));
      assert.equal(JSON.stringify(one.file), before);
    });

  it("opens the reported sheet, and the safety cell can be matched or left out", () => {
    const review = open(
      [{ sources: [table(["Priority"], ["High"], [SAFETY])] }],
      { id: "f1s1", values: [{ ...urgency, column: 0 }] },
    );
    assert.deepEqual(
      review.questions.map(({ about, kept }) => [about, kept]),
      [
        ["High", "procedure"],
        [SAFETY, "procedure"],
      ],
    );
    assert.equal(review.input(review.questions), null);
    const target = "f1s1c1:work_order.urgency:2";
    const edit = { edit: "work_order.urgency:low" };
    assert.deepEqual(decide(review, target, edit).rows, [3]);
    assert.deepEqual(decide(review, target, "leave_out").rows, [3]);
  });

  it("refuses a proposal made before the column held safety text", () => {
    const sheet = {
      id: "f1s1",
      values: [{ ...urgency, column: 0 }],
    };
    const of = (...cells: string[]) =>
      open(
        [{ sources: [table(["Priority"], ...cells.map((c) => [c]))] }],
        sheet,
      );
    const earlier = of("High", "Low");
    const id = "f1s1c1:work_order.urgency:1";
    const value = "work_order.urgency:high";
    const [proposal] = asked(
      earlier.read(earlier.questions, { proposals: [claim(id, value)] }),
    ).proposals;
    assert.equal(proposal?.group, "needs_a_look");
    const now = of("High", SAFETY);
    assert.deepEqual(now.decide(question(now, id), asked(proposal), "accept"), {
      refused: "stale",
    });
    assert.deepEqual(now.convert([decide(earlier, id, "accept", value)]), {
      outcome: "refused",
      refusals: [{ target: id, why: "stale" }],
    });
  });

  it("brings locations, dates and names in through the importer, word for word", () => {
    const name = "Wear gloves  near Fan;\n then CHECK guard";
    const file = table(
      ["ID", "Location", "Installed On", "Name"],
      ["L-1", "bay 1", "04/05/2026", "Coil pump"],
      ["L-2", SAFETY, "30/09/2026", name],
      ["L-3", "bay 1", SAFETY, "Belt"],
    );
    const review = open([{ sources: [file] }], {
      id: "f1s1",
      mapping: {
        kind: "asset",
        columns: [null, "location", "installed_on", "name"],
        identify: 0,
      },
      values: [{ column: 1, field: "asset.location", options: ["Coil Bay"] }],
    });
    assert.equal(review.questions.length, 4);
    assert.ok(review.questions.every(({ kept }) => kept === "procedure"));
    const to = { edit: "asset.location:Coil Bay" };
    const mapping = mappingOf(
      review.convert(
        handled(review, {
          "f1s1c2:asset.location:1": to,
          "f1s1c2:asset.location:2": to,
          "f1s1c3:dates": { edit: "dates:day" },
        }),
      ),
    );
    const plan = planImport(file, mapping, SITE);
    assert.deepEqual(
      plan.records.map((r) => [r.name, r.installed_on]),
      [
        ["Coil pump", "2026-05-04"],
        [name, "2026-09-30"],
      ],
    );
    assert.deepEqual(
      plan.outcomes.map(({ result }) => result),
      ["new", "new", "error"],
      "the safety text is no date, so its row is never brought in as one",
    );
  });

  it("carries steps a person puts in a PM's field exactly as the file has them", () => {
    const steps = " 1. Stop  tumbler.\n2. Check guard.\t\n";
    const file = table(
      ["Name", "Steps", "Recurrence Type"],
      ["Fan review", steps, "weekly"],
      ["Belt review", " ", "weekly"],
    );
    const review = open([{ sources: [file] }], {
      id: "f1s1",
      pm: { name: 0, title: 1, interval_days: 2 },
    });
    assert.doesNotMatch(
      JSON.stringify(asked(review.input(review.questions)).data),
      /tumbler|guard|steps|s1c2/i,
    );
    const [sheet] = converted(
      review.convert(
        handled(review, {
          "f1s1c3:pm.interval:1": { edit: "pm.interval:7 days" },
        }),
      ),
    ).sheets;
    const values = { kind: "pm", interval_days: "7" };
    assert.deepEqual(
      asked(sheet).pms.map((d) => [d.switched_off, "values" in d && d.values]),
      [
        [true, { ...values, name: "Fan review", title: steps }],
        [true, { ...values, name: "Belt review" }],
      ],
    );
  });
});
