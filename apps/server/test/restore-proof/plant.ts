import { seedAutomation } from "../restore-automation.ts";
import type { SyncHarness } from "../sync-harness.ts";
import { seedAccess } from "./access.ts";
import { seedAutomationHistory } from "./automation.ts";
import { seedEquipment } from "./equipment.ts";
import { seedFiles } from "./files.ts";
import { HAS_OLD_WORK, HAS_UPKEEP } from "./guided.ts";
import { seedImports } from "./imports.ts";
import { seedInventory } from "./inventory.ts";
import { openMill, seedNotices } from "./notices.ts";
import { seedOldWork } from "./old-work.ts";
import { seedPartRefresh } from "./part-refresh.ts";
import { seedPrograms } from "./programs.ts";
import { seedReports } from "./reports.ts";
import { seedRestoredBefore, seedSince } from "./since.ts";
import { seedUpkeep } from "./upkeep.ts";
import { seedWork } from "./work.ts";

/**
 * One invented plant in one database (#1507). Reports sweep every site, so
 * stock comes before them. Access ends the decisions whose Undo is over at any
 * site, on a clock an hour behind, so it comes after the others. Programs end
 * theirs minutes ahead of now, short of the decisions Access leaves inside Undo.
 * Notices tell people what all of them did.
 */
export async function seedPlant(h: SyncHarness): Promise<void> {
  await seedAutomation(h);
  const mill = await openMill(h);
  await seedInventory(h);
  await seedReports(h);
  // The plant is itself a copy: it was moved to another server and given a new
  // install identity, as AGENTS.md says to, before its later work.
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await seedFiles(h);
  await seedImports(h);
  await seedEquipment(h);
  await seedWork(h);
  await seedRestoredBefore(h);
  await seedSince(h);
  if (HAS_UPKEEP) await seedUpkeep(h);
  if (HAS_OLD_WORK) await seedOldWork(h);
  const store = await h.createSite("OW Spindle Store", []);
  await seedPartRefresh(h.appPool, h.admin, store.id);
  await seedAccess(h);
  await seedPrograms(h);
  await seedAutomationHistory(h);
  await seedNotices(h, mill);
}
