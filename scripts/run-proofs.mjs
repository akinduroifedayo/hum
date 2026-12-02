// Runs the four throwaway proofs under proofs/ and fails if any of them fails.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const proofs = [
  [
    "parts-cost-ledger",
    "node",
    ["--test", "proofs/parts-cost-ledger/ledger.test.ts"],
  ],
  ["import", "node", ["--test", "proofs/import/import.test.ts"]],
  ["pm-scheduling", "pnpm", ["--filter", "hum-proof-pm-scheduling", "test"]],
  ["offline-sync", "pnpm", ["--filter", "hum-proof-offline-sync", "test"]],
];

const results = proofs.map(([name, command, args]) => {
  console.log(`\n=== proof: ${name} ===`);
  const { status } = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: "inherit",
  });
  return { name, passed: status === 0 };
});

console.log("\n=== proofs summary ===");
for (const { name, passed } of results)
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}`);
process.exit(results.every((r) => r.passed) ? 0 : 1);
