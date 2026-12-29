import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ImportField,
  type ImportKind,
  type ImportSelection,
  parseImportPreview,
} from "@hum/session";
import { takingSuggestions } from "../import-answers.ts";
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
 * from a later file. The first four each send a single file. The very first goes
 * on from nothing, so it has no sources, origins or row kind, as before 0171;
 * each later one says which import it goes on from. The last three send sets of
 * files. Hum records no AI decision on an import yet.
 */
export async function seedImports(h: SyncHarness) {
  const { assets, imports, locations } = services(h.appPool);
  const admin = await h.person("IM Hanne Admin");
  const { id: site } = await h.createSite("IM Tannery Row", [admin], ["Admin"]);

  const answers = takingSuggestions(async (body) => ({
    status: 200,
    body: await imports.preview(admin, site, body),
  }));
  /** Imports `body` as its preview says, each file from the system Hum suggests. */
  const send = async (body: Record<string, unknown>) => {
    const { body: seen } = await answers.preview(body);
    const { digest } = parseImportPreview(seen);
    return done(
      await imports.run(admin, site, {
        ...answers.sent(body),
        id: randomUUID(),
        digest,
      }),
    );
  };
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
    return send(file);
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

  const vats = await load(
    "asset",
    "ID,Name,Location\nB1,Lime vat,Lime yard\nB2,Paddle,Lime yard\nB5,Hoist,Lime yard\nB6,Old vat,Lime yard\n",
  );
  // Somebody renames the hoist, so a later file leaves it alone.
  const hoist = vats.outcomes[2]?.record_id;
  assert.ok(hoist);
  done(await assets.update(admin, hoist, { name: "Chain hoist" }));
  const refreshed = await load(
    "asset",
    "ID,Name,Location\nB1,Lime vat,Lime yard\nB2,Paddle mixer,Lime yard\nB3,Drum,Drying loft\nB4,Boiler,Attic\nB5,Winch,Lime yard\n",
  );
  assert.deepEqual(
    refreshed.outcomes.map(({ result }) => result),
    ["no_change", "refreshed", "new", "error", "skipped"],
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
    return send(set);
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
    refreshed: 0,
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
  const started = await yard(
    "Y1,Hide yard\nY2,Salt store\n",
    "P1,Brine pump,Y1\nP2,Salt auger,Y2\n",
  );
  // Somebody renames the hide yard and the brine pump, so the later set skips
  // them. It also brings back a place the undo above hid, but not its drum: the
  // drum's motor still sits in the hidden bay.
  const [hides, , brine] = started.outcomes.map(({ record_id }) => record_id);
  assert.ok(hides && brine);
  done(await locations.update(admin, hides, { name: "Raw hide yard" }));
  done(await assets.update(admin, brine, { name: "Brine pump 1" }));
  const later = await yard(
    "Y1,Hides\nY2,Salt shed\nY3,Bark barn\nH1,Dye hall\nY4,\n",
    "P1,Brine pump 2,Y1\nP2,Salt screw,Y2\nP3,Bark mill,Y3\nD1,Soak drum,Y1\nP4,Lost pump,Y9\n",
  );
  assert.deepEqual(
    later.outcomes.map(({ kind, result }) => [kind, result]),
    [
      ...["skipped", "refreshed", "new", "refreshed", "error"].map((result) => [
        "location",
        result,
      ]),
      ...["skipped", "refreshed", "new", "error", "error"].map((result) => [
        "asset",
        result,
      ]),
    ],
  );
  return site;
}
