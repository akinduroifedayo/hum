import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

/** Runs the real server binary against `databaseUrl` on a free port. */
export function startServer(
  databaseUrl: string,
  env: Record<string, string> = {},
) {
  const child = spawn(process.execPath, ["src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, ...env, DATABASE_URL: databaseUrl, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const exited = once(child, "exit").then(([code]) => code as number | null);
  const listening = new Promise<string>((resolve, reject) => {
    child.stdout.on("data", () => {
      const match = stdout.match(/listening on (http:\S+)/);
      if (match?.[1]) resolve(match[1]);
    });
    exited.then(() => reject(new Error(`server exited: ${stderr}`)));
  });
  return { child, exited, listening, output: () => ({ stdout, stderr }) };
}
