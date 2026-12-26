import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ImportField, ImportKind, ImportSelection } from "@hum/session";
import { type SyncHarness, services } from "../sync-harness.ts";
import { workbookOf } from "../workbook.ts";

const HEADS = new Map<string, ImportField>([
  ["Name", "name"],
  ["Location", "location"],
  ["Parent", "parent"],
]);

function done<T extends object>(
  answer: T | null,
): Exclude<T, { error: unknown }> {
  assert.ok(answer && !("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

/**
 * The imports of an invented tannery (#1507), through Hum's own preview, import
 * and Undo: one undone that kept what people had used since, and one refreshed
 * from a later file. The first four each send a single file as Hum did before
 * 0171, so they have no sources, origins or row kind. The last three send sets
 * of files. Hum records no AI decision on an import yet.
 */
export async function seedImports(h: SyncHarness): Promise<void> {
  const { assets, imports } = services(h.appPool);
  const admin = await h.person("IM Hanne Admin");
  const { id: site } = await h.createSite("IM Tannery Row", [admin], ["Admin"]);

  const load = async (kind: ImportKind, csv: string) => {
    const file = {
      file_name: `im-${kind}s.csv`,
      file: Buffer.from(csv).toString("base64"),
      mapping: {
        kind,
        columns: (csv.split("\n")[0] ?? "")
          .split(",")
          .map((head) => HEADS.get(head) ?? null),
        identify: 0,
      },
    };
    const { digest } = done(await imports.preview(site, file));
    return done(
      await imports.run(admin, site, { ...file, id: randomUUID(), digest }),
    );
  };

  await load("location", "ID,Name\nL1,Lime yard\nL2,Drying loft\n");
  const first = await load(
    "asset",
    "ID,Name,Location,Parent\nA1,Press,Lime yard,\nA2,Pump,Lime yard,Press\nA3,Fan,Lime yard,\n",
  );
  const [press, pump, fan] = first.outcomes.map(({ record_id }) => record_id);
  assert.ok(press && pump && fan);
  // Two are in use by the time the import is undone, so Hum keeps them.
  done(
    await assets.command(admin, pump, {
      kind: "retire",
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    }),
  );
  const plan = done(await imports.undoPlan(site, first.id));
  assert.ok(plan.state === "ready");
  const undone = done(
    await imports.undo(admin, site, first.id, { digest: plan.digest }),
  );
  assert.deepEqual(undone.kept.map(({ reason }) => reason).sort(), [
    "linked",
    "retired",
  ]);

  await load(
    "asset",
    "ID,Name,Location\nB1,Lime vat,Lime yard\nB2,Paddle,Lime yard\n",
  );
  const refreshed = await load(
    "asset",
    "ID,Name,Location\nB1,Lime vat,Lime yard\nB2,Paddle mixer,Lime yard\nB3,Drum,Drying loft\nB4,Boiler,Attic\n",
  );
  assert.deepEqual(
    refreshed.outcomes.map(({ result }) => result),
    ["no_change", "skipped", "new", "error"],
  );

  type Choices = Pick<ImportSelection, "split" | "placements">;
  /** Imports files together, each with the kinds of record it holds. */
  const loadSet = async (
    files: [name: string, bytes: Buffer, kinds: ImportKind[], Choices?][],
  ) => {
    const set = { files: [] as object[] };
    for (const [file_name, bytes, kinds, choices] of files) {
      const file = { file_name, file: bytes.toString("base64") };
      const { sources } = done(await imports.read(file));
      set.files.push({
        ...file,
        sources: sources.map(({ sheet, rows: [heads] }) => ({
          sheet,
          header_row: heads?.row,
          ...choices,
          mappings: kinds.map((kind) => ({
            kind,
            columns: heads?.cells.map((head) => HEADS.get(head) ?? null),
            identify: heads?.cells.indexOf("ID"),
          })),
        })),
      });
    }
    const { digest } = done(await imports.preview(site, set));
    return done(
      await imports.run(admin, site, { ...set, id: randomUUID(), digest }),
    );
  };

  // The hall is in both the list of halls and the workbook, so it is one record
  // from two rows. The workbook's meter and spare drum are left out.
  const dyehouse = await loadSet([
    [
      "im-halls.csv",
      Buffer.from("ID,Name,Parent\nH1,Dye hall,\nH2,Rinse bay,Dye hall\n"),
      ["location"],
    ],
    [
      "im-drums.csv",
      Buffer.from(
        "ID,Name,Location,Parent\nD1,Soak drum,Rinse bay,\nD2,Drum motor,Rinse bay,Soak drum\n",
      ),
      ["asset"],
    ],
    [
      "im-dyehouse.xlsx",
      workbookOf({
        Mixed: [
          ["Type", "ID", "Name"],
          ["Place", "H1", "Dye hall"],
          ["Machine", "D3", "Dye drum"],
          ["Machine", "D4", "Spare drum"],
          ["Meter", "M1", "Drum hours"],
        ],
      }),
      ["location", "asset"],
      {
        split: {
          column: 0,
          choices: [
            { value: "Place", kind: "location" },
            { value: "Machine", kind: "asset" },
            { value: "Meter", kind: "left_out" },
          ],
        },
        placements: [
          { row: 3, target: { source: "im-dyehouse.xlsx › Mixed", row: 2 } },
          { row: 4, target: "left_out" },
        ],
      },
    ],
  ]);
  assert.deepEqual(dyehouse.counts, {
    new: 5,
    no_change: 0,
    skipped: 0,
    left_out: 2,
    error: 0,
  });
  // The motor is Retired by the time it is undone, so Hum keeps it, hidden,
  // with the drum and both places it sits under.
  const motor = dyehouse.outcomes.find(({ source_id }) => source_id === "D2");
  assert.ok(motor?.record_id);
  done(
    await assets.command(admin, motor.record_id, {
      kind: "retire",
      reason: "Burnt out",
      children: "move_up",
      child_ids: [],
    }),
  );
  const undoing = done(await imports.undoPlan(site, dyehouse.id));
  assert.ok(undoing.state === "ready");
  const { kept } = done(
    await imports.undo(admin, site, dyehouse.id, { digest: undoing.digest }),
  );
  assert.deepEqual(kept.map(({ name, reason }) => [name, reason]).sort(), [
    ["Drum motor", "retired"],
    ["Dye hall", "linked"],
    ["Rinse bay", "linked"],
    ["Soak drum", "linked"],
  ]);

  const yard = (places: string, pumps: string) =>
    loadSet([
      ["im-yards.csv", Buffer.from(`ID,Name\n${places}`), ["location"]],
      ["im-pumps.csv", Buffer.from(`ID,Name,Location\n${pumps}`), ["asset"]],
    ]);
  await yard(
    "Y1,Hide yard\nY2,Salt store\n",
    "P1,Brine pump,Y1\nP2,Salt auger,Y2\n",
  );
  // The later set also names a place and a drum the undo above hid.
  const later = await yard(
    "Y1,Hide yard\nY2,Salt shed\nY3,Bark barn\nH1,Dye hall\n",
    "P1,Brine pump,Y1\nP2,Salt screw,Y2\nP3,Bark mill,Y3\nD1,Soak drum,Y1\n",
  );
  const each = ["no_change", "skipped", "new", "error"];
  assert.deepEqual(
    later.outcomes.map(({ kind, result }) => [kind, result]),
    [
      ...each.map((result) => ["location", result]),
      ...each.map((result) => ["asset", result]),
    ],
  );
}
