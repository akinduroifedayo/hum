import { execFileSync } from "node:child_process";
import fs from "node:fs";

export function restoreApprovalBackup(
  bin: (tool: string) => string,
  archive: string,
  database: string,
) {
  const script = `${archive}.sql`;
  try {
    const said = execFileSync(bin("pg_restore"), [
      "--exit-on-error",
      "-f",
      script,
      archive,
    ]);
    // PostgreSQL 17+ emits this default, which a PostgreSQL 16 server rejects.
    const sql = fs.readFileSync(script, "utf8");
    fs.writeFileSync(
      script,
      sql.replace(/^SET transaction_timeout = 0;\n/m, ""),
    );
    execFileSync(bin("psql"), [
      "-Xq",
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      database,
      "-f",
      script,
    ]);
    return said;
  } finally {
    fs.rmSync(script, { force: true });
  }
}
