import type { SyncHarness } from "../sync-harness.ts";
import { seedAccess } from "./access.ts";
import { seedFiles } from "./files.ts";
import { seedInventory } from "./inventory.ts";
import { seedReports } from "./reports.ts";
import { seedWork } from "./work.ts";

/**
 * One invented plant in one database (#1507). Reports sweep every site, so
 * stock comes before them. Access ends the decisions whose Undo is over at any
 * site, on a clock an hour behind, so it comes last.
 */
export async function seedPlant(h: SyncHarness): Promise<void> {
  await seedInventory(h);
  await seedReports(h);
  await seedFiles(h);
  await seedWork(h);
  await seedAccess(h);
}
