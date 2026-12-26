import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function generateWorkOrders(directory: string) {
  for (const [name, pageSize, pages, headings] of [
    ["split", 200, 2, "ID,Title,Status"],
    ["volume", 500, 100, "Work Order ID,Work Order Title,Work Order Status"],
  ] as const) {
    const folder = join(directory, name);
    mkdirSync(folder, { recursive: true });
    for (let page = 0; page < pages; page++) {
      const rows: string[] = [headings];
      for (let offset = 1; offset <= pageSize; offset++) {
        const id = page * pageSize + offset;
        rows.push(
          `W-${id},Inspect fixture ${id},${id % 2 === 0 ? "Signed off" : "Queued"}`,
        );
      }
      writeFileSync(
        join(folder, `work-orders-${page + 1}.csv`),
        `${rows.join("\n")}\n`,
      );
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const directory = process.argv[2];
  if (!directory)
    throw new Error("Give an output directory for the generated fixtures");
  generateWorkOrders(directory);
}
