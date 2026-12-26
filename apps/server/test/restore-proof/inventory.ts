import type { SyncHarness } from "../sync-harness.ts";
import { inventoryPlant } from "./inventory-plant.ts";
import { seedPurchases } from "./inventory-purchases.ts";
import { seedStock } from "./inventory-stock.ts";

/**
 * The parts side of the invented plant (#1507): stock, storerooms, serial
 * spares, transfers and purchasing, each written by the service that owns it.
 */
export async function seedInventory(h: SyncHarness): Promise<void> {
  const plant = await inventoryPlant(h);
  await seedStock(plant);
  await seedPurchases(plant);
}
