import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { migrate } from "@hum/db";
import pg from "pg";
import {
  createApnsProvider,
  createFcmProvider,
  createHttp2Poster,
  createPlatformProvider,
} from "./push-relay.ts";
import { createRelayApp, loadRelayConfig } from "./relay-app.ts";
import {
  createPgRelayInstallStore,
  createPgRelayWakeReceipts,
  createRateLimiter,
  relayMigrationsDir,
} from "./relay-installs.ts";
import { relayShutdown } from "./relay-shutdown.ts";

// Starts Hum's push relay (#414). Hum Cloud runs it (step 4b, #747); a Hum
// install never does. Settings: `loadRelayConfig` in `relay-app.ts`.

const config = loadRelayConfig(process.env, (path) =>
  readFileSync(path, "utf8"),
);
const pool = new pg.Pool({ connectionString: config.databaseUrl });
await migrate(pool, relayMigrationsDir);

const http2 = createHttp2Poster();
const app = createRelayApp({
  installs: createPgRelayInstallStore(pool),
  wakeReceipts: createPgRelayWakeReceipts(pool),
  provider: createPlatformProvider({
    ...(config.apns && {
      ios: createApnsProvider(config.apns, { post: http2.post }),
    }),
    ...(config.fcm && { android: createFcmProvider(config.fcm) }),
  }),
  limiter: createRateLimiter(config.rate),
  issueLimiter: createRateLimiter(config.issueRate),
  issuing: config.issuing,
  ...(config.adminKey !== undefined && { adminKey: config.adminKey }),
});

const server = serve({ fetch: app.fetch, port: config.port });
console.log(
  `push relay listening on ${config.port} (iOS ${config.apns ? "on" : "off"}, Android ${config.fcm ? "on" : "off"})`,
);

const shutdown = relayShutdown({
  server,
  http2,
  pool,
  deadlineMs: 10_000,
  exit: (code) => process.exit(code),
});
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
