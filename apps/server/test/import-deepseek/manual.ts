import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import { csv, type startImportAi } from "../import-ai-harness.ts";
import { takingSuggestions } from "../import-answers.ts";

/** Cells with spaces and line breaks at both ends and inside, as a person's file may hold. */
export const WRITTEN = {
  steps: "  1. Isolate  VX91.\r\n\t2. Prove dead \n\n ",
  checklist: "\n - Guard shut\t\n -  Tag  hung  ",
  procedure: "\t Wear gloves.   Then\r\n\r\nvent slowly. \t",
  /** Of a part. It is no safety text to Hum, which trims it. */
  description: " \t Seal  kit,\n two  parts \n ",
} as const;
type Imported = Record<keyof typeof WRITTEN, string | undefined>;

/** Whether each safety text of the PM is what the file holds, to the last byte. */
export const keepsSafetyText = (imported: Imported): boolean =>
  (["steps", "checklist", "procedure"] as const).every(
    (name) => imported[name] === WRITTEN[name],
  );

const quoted = (text: string) => `"${text}"`;
const source = (mapping: object) => [
  { sheet: null, header_row: 1, mappings: [mapping] },
];

/** Imports a PM and a part through Hum's routes with every column mapped by hand, and reads back what Hum stored. */
export async function importByHand(
  t: Awaited<ReturnType<typeof startImportAi>>,
): Promise<Imported> {
  const site = await t.newSite();
  await withActor(t.h.appPool, t.sam, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Lune bay" }),
  );
  const { steps, checklist, procedure, description } = WRITTEN;
  const body = {
    files: [
      {
        ...csv("machines.csv", "Machine,Location\nZirrel,Lune bay\n"),
        sources: source({
          kind: "asset",
          columns: ["name", "location"],
          identify: null,
        }),
      },
      {
        ...csv(
          "plans.csv",
          `Title,Asset,Interval days,First due,Steps,Checklist,Procedure
Axle check,Zirrel,7,2030-05-08,${[steps, checklist, procedure].map(quoted).join()}
`,
        ),
        sources: source({
          kind: "pm",
          columns: [
            "title",
            "asset",
            "interval_days",
            "first_due",
            "steps",
            "checklist",
            "procedure",
          ],
          identify: 0,
        }),
      },
      {
        ...csv("stock.csv", `Part,Notes\nZirrel seal,${quoted(description)}\n`),
        sources: source({
          kind: "part",
          columns: ["name", "description"],
          identify: 0,
          stock_unit: "each",
        }),
      },
    ],
  };
  const path = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((sent) =>
    t.call("POST", `${path}/preview`, sent),
  );
  const preview = await answers.preview(body);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const run = await t.call("POST", path, {
    ...answers.sent(body),
    id: randomUUID(),
    digest: (preview.body as { digest: string }).digest,
  });
  assert.equal(run.status, 201, JSON.stringify(run.body));

  const { rows } = await t.h.pool.query<{ name: string; text: string }>(
    `SELECT v.file_name AS name, convert_from(p.data, 'UTF8') AS text
     FROM pm JOIN document d ON d.pm_id = pm.id
     JOIN document_version v ON v.document_id = d.id
     JOIN document_part p ON p.version_id = v.id
     WHERE pm.site_id = $1
     UNION ALL
     SELECT 'description', description FROM part WHERE name = 'Zirrel seal'`,
    [site],
  );
  const stored = (name: string) => {
    const [row, ...more] = rows.filter((r) => r.name === name);
    assert.equal(more.length, 0, name);
    return row?.text;
  };
  return {
    steps: stored("steps.txt"),
    checklist: stored("checklist.txt"),
    procedure: stored("procedure.txt"),
    description: stored("description"),
  };
}
