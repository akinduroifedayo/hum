import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";

export interface ManagedPostgres {
  databaseUrl: string;
  pool: Pool;
  managed: boolean;
  dataDir: string | null;
  stop: () => Promise<void>;
}

function findPostgresBinDir(): string {
  const candidates = [
    process.env.HUM_PG_BIN,
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/opt/postgresql@15/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "initdb")) &&
      fs.existsSync(path.join(dir, "pg_ctl"))
    ) {
      return dir;
    }
  }
  throw new Error(
    "PostgreSQL binaries (initdb, pg_ctl) not found. Install postgresql@16 via Homebrew or set DATABASE_URL."
  );
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not allocate ephemeral port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS work_orders (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3,
  lead_user_id TEXT,
  scheduled_shift TEXT,
  resolution_notes TEXT,
  problem TEXT,
  cause TEXT,
  remedy TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  field_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  completed_by TEXT,
  completed_at_version INTEGER,
  reopened_count INTEGER NOT NULL DEFAULT 0,
  last_reopen_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS parts_bins (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  bin_code TEXT NOT NULL,
  on_hand INTEGER NOT NULL,
  last_count_at TIMESTAMPTZ,
  needs_recount BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS meter_rules (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  meter_id TEXT NOT NULL,
  interval INTEGER NOT NULL,
  next_due_reading INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pm_triggers_fired (
  rule_id TEXT NOT NULL REFERENCES meter_rules(id),
  due_reading INTEGER NOT NULL,
  work_order_id TEXT NOT NULL,
  PRIMARY KEY (rule_id, due_reading)
);

CREATE TABLE IF NOT EXISTS guest_access (
  user_id TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS meter_readings (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  meter_id TEXT NOT NULL,
  value INTEGER NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  voided BOOLEAN NOT NULL DEFAULT FALSE,
  void_reason TEXT,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS part_movements (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  bin_id TEXT NOT NULL REFERENCES parts_bins(id),
  work_order_id TEXT,
  asset_id TEXT,
  kind TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  applied_delta INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  applied_to_on_hand BOOLEAN NOT NULL,
  charge_status TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checklist_completions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  step_id TEXT NOT NULL,
  result TEXT NOT NULL,
  value TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS time_logs (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  minutes INTEGER NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  total_bytes INTEGER NOT NULL,
  uploaded_bytes INTEGER NOT NULL DEFAULT 0,
  expected_sha256 TEXT NOT NULL,
  verified_sha256 TEXT,
  upload_state TEXT NOT NULL DEFAULT 'pending',
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  base_value JSONB,
  server_value JSONB,
  client_value JSONB,
  server_version INTEGER NOT NULL,
  client_base_version INTEGER NOT NULL,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_choice TEXT,
  resolved_value JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS review_queue (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  actor_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reasons JSONB NOT NULL,
  also_in_conflict BOOLEAN NOT NULL DEFAULT FALSE,
  physical_fact_applied BOOLEAN NOT NULL DEFAULT FALSE,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decision_reason TEXT,
  recharge_target TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS processed_mutations (
  idempotency_key TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  outcome TEXT NOT NULL,
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS change_log (
  sync_seq BIGSERIAL PRIMARY KEY,
  site_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_trail (
  id BIGSERIAL PRIMARY KEY,
  site_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  before_value JSONB,
  after_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export async function startIsolatedPostgres(): Promise<ManagedPostgres> {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(SCHEMA_SQL);
    return {
      databaseUrl: process.env.DATABASE_URL,
      pool,
      managed: false,
      dataDir: null,
      stop: async () => {
        await pool.end();
      },
    };
  }

  const binDir = findPostgresBinDir();
  const port = await getFreePort();
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-proof-15-pg-"));
  const dataDir = path.join(rootDir, "data");
  const socketDir = path.join(rootDir, "sock");
  fs.mkdirSync(socketDir, { recursive: true });
  const logFile = path.join(rootDir, "postgres.log");

  const initdb = path.join(binDir, "initdb");
  const pgCtl = path.join(binDir, "pg_ctl");
  const createdb = path.join(binDir, "createdb");
  const pgEnv = { ...process.env, LC_ALL: "C", LANG: "C" };

  let stopped = false;
  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    try {
      execFileSync(pgCtl, ["-D", dataDir, "-m", "immediate", "stop"], {
        stdio: "pipe",
        env: pgEnv,
      });
    } catch {
      // Ignore if already stopped
    }
    try {
      fs.rmSync(rootDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  };

  process.once("exit", cleanup);

  try {
    execFileSync(
      initdb,
      ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-locale", "-E", "UTF8"],
      { stdio: "pipe", env: pgEnv }
    );

    execFileSync(
      pgCtl,
      [
        "-D",
        dataDir,
        "-l",
        logFile,
        "-o",
        `-p ${port} -h 127.0.0.1 -k ${socketDir} -F`,
        "start",
      ],
      { stdio: "pipe", env: pgEnv }
    );

    execFileSync(
      createdb,
      ["-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "hum_proof_15"],
      { stdio: "pipe", env: pgEnv }
    );

    const databaseUrl = `postgres://postgres@127.0.0.1:${port}/hum_proof_15`;
    const pool = new Pool({ connectionString: databaseUrl, max: 10 });
    await pool.query(SCHEMA_SQL);

    return {
      databaseUrl,
      pool,
      managed: true,
      dataDir,
      stop: async () => {
        await pool.end();
        cleanup();
      },
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE
      audit_trail,
      change_log,
      processed_mutations,
      review_queue,
      sync_conflicts,
      attachments,
      time_logs,
      checklist_completions,
      part_movements,
      meter_readings,
      pm_triggers_fired,
      meter_rules,
      guest_access,
      parts_bins,
      work_orders,
      assets
    RESTART IDENTITY CASCADE;
  `);
}
