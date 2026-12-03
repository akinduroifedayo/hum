import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { freshDatabase } from "@hum/db/testing";
import pg from "pg";
import { databaseLoginProblem } from "../src/database-login.ts";
import type { HealthResponse } from "../src/health.ts";

const serverDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function urlOf(pool: pg.Pool): string {
  return pool.options.connectionString ?? "";
}

function startServer(databaseUrl: string) {
  const child = spawn(process.execPath, ["src/index.ts"], {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: "0" },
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

describe("the server's database login", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(12).toString("hex");
  const roles = {
    owner: `hum_owner_${suffix}`,
    member: `hum_member_${suffix}`,
    replication: `hum_replication_${suffix}`,
    createRole: `hum_create_role_${suffix}`,
  };
  const loginPool = (role: string) => {
    const url = new URL(urlOf(pool));
    url.username = role;
    url.password = password;
    return new pg.Pool({ connectionString: url.toString() });
  };
  const problemFor = async (role: string) => {
    const login = loginPool(role);
    try {
      return await databaseLoginProblem(login);
    } finally {
      await login.end();
    }
  };

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    const login = `LOGIN NOSUPERUSER PASSWORD '${password}'`;
    await pool.query(`
      CREATE ROLE ${roles.owner} ${login};
      CREATE TABLE stray (id int);
      ALTER TABLE stray OWNER TO ${roles.owner};
      CREATE ROLE ${roles.member} ${login} IN ROLE ${roles.owner};
      CREATE ROLE ${roles.replication} ${login};
      GRANT SET ON PARAMETER session_replication_role TO ${roles.replication};
      CREATE ROLE ${roles.createRole} ${login} CREATEROLE;
    `);
  });
  after(async () => {
    const all = Object.values(roles).join(", ");
    await pool.query(`DROP OWNED BY ${all}; DROP ROLE ${all}`);
    await close();
  });

  it("accepts a login with only SELECT, INSERT and UPDATE", async () => {
    assert.equal(await databaseLoginProblem(appPool), null);
  });

  it("refuses a superuser, naming the login and what to change", async () => {
    const login = new URL(urlOf(pool)).username;
    const problem = await databaseLoginProblem(pool);
    assert.match(problem ?? "", new RegExp(`"${login}" is a superuser`));
    assert.match(problem ?? "", /not a superuser and owns nothing/);
    assert.match(problem ?? "", /Host Hum yourself/);
  });

  it("refuses a login that owns a table, or belongs to a role that does", async () => {
    for (const role of [roles.owner, roles.member]) {
      assert.match(
        (await problemFor(role)) ?? "",
        new RegExp(`"${role}" owns`),
      );
    }
  });

  it("refuses a login that may set session_replication_role", async () => {
    assert.match(
      (await problemFor(roles.replication)) ?? "",
      /may set session_replication_role/,
    );
  });

  it("refuses a login that can create roles", async () => {
    assert.match(
      (await problemFor(roles.createRole)) ?? "",
      /can create roles/,
    );
  });

  it("the server exits with the message when its login is a superuser", async () => {
    const server = startServer(urlOf(pool));
    server.listening.catch(() => {});
    assert.equal(await server.exited, 1);
    assert.match(server.output().stderr, /Hum won't start: .* is a superuser/);
  });

  it("the server starts as the app login", async () => {
    const server = startServer(urlOf(appPool));
    try {
      const base = await server.listening;
      const health = (await (
        await fetch(`${base}/health`)
      ).json()) as HealthResponse;
      assert.equal(health.database, "reachable");
    } finally {
      server.child.kill("SIGTERM");
      await server.exited;
    }
  });
});
