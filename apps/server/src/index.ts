import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp, createDatabaseCheck } from "./app.ts";
import { type Identify, identityFromEnv } from "./identity.ts";
import { createSyncService } from "./sync.ts";

let identify: Identify | undefined;
try {
  identify = identityFromEnv(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const port = Number(process.env.PORT ?? 4000);
const hostname = process.env.HOST ?? "127.0.0.1";
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.warn(
    "DATABASE_URL is not set; /health will report the database as unreachable.",
  );
}

const pool = new pg.Pool({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 2000,
});
// An idle client losing its connection must not crash the server.
pool.on("error", (err) => console.error("postgres pool error:", err.message));

const checkDatabase = databaseUrl
  ? createDatabaseCheck(pool)
  : () => Promise.reject(new Error("DATABASE_URL is not set"));

const sync = databaseUrl ? createSyncService({ pool }) : undefined;

const server = serve(
  { fetch: createApp({ checkDatabase, sync, identify }).fetch, port, hostname },
  (info) =>
    console.log(`hum-server listening on http://${hostname}:${info.port}`),
);

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    pool.end().finally(() => process.exit(0));
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
