import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ImportField, ImportKind } from "@hum/session";
import { type SyncHarness, services } from "../sync-harness.ts";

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
 * from a later file. Hum records no AI decision on an import yet.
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
}
