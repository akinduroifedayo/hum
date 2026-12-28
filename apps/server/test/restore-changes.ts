import { readFileSync } from "node:fs";

/** The columns and tables `docs/full-export.md` says a restore changes, by step. */
export function documentedChanges() {
  const doc = readFileSync(
    new URL("../../../docs/full-export.md", import.meta.url),
    "utf8",
  );
  const table = doc.split("restore-changes -->")[1] ?? "";
  const steps: Record<string, string[]> = {};
  for (const line of table.split("\n")) {
    const [, step, names] = line.split("|").map((cell) => cell.trim());
    if (!step || !names?.startsWith("`")) continue;
    const found = [...names.matchAll(/`([a-z0-9_.]+)`/g)].map((m) => m[1]);
    steps[step] = [
      ...new Set([...(steps[step] ?? []), ...(found as string[])]),
    ].sort();
  }
  return steps;
}
