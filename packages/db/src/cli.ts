// Usage: node src/cli.ts migrate | check   (needs DATABASE_URL)
import pg from "pg";
import { migrate } from "./migrate.ts";
import { checkSchemaContract, formatViolations } from "./schema-contract.ts";

const command = process.argv[2];
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || (command !== "migrate" && command !== "check")) {
  console.error("Usage: DATABASE_URL=... node src/cli.ts migrate|check");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  if (command === "migrate") {
    const applied = await migrate(pool);
    console.log(
      applied.length
        ? `Applied: ${applied.join(", ")}`
        : "Database is up to date.",
    );
  }
  const violations = await checkSchemaContract(pool);
  if (violations.length > 0) {
    console.error(
      `Tables missing site, sync or audit fields:\n${formatViolations(violations)}`,
    );
    process.exitCode = 1;
  } else if (command === "check") {
    console.log("Every table carries its site, sync and audit fields.");
  }
} finally {
  await pool.end();
}
