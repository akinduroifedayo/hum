import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

test(".dockerignore excludes secrets, local state, dependencies, and unrelated packages", async () => {
  const raw = await readFile(path.join(repoRoot, ".dockerignore"), "utf8");
  const lines = new Set(
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#")),
  );

  for (const required of [
    ".git",
    ".env",
    ".env.*",
    "**/.env",
    "**/.env.*",
    ".hum",
    "apps/mobile",
  ]) {
    assert.ok(
      lines.has(required),
      `expected .dockerignore to exclude ${required}`,
    );
  }
  assert.ok(
    lines.has("node_modules") || lines.has("**/node_modules"),
    "expected .dockerignore to exclude node_modules",
  );
});

test("Dockerfile builds a non-root multi-stage production image with no baked-in secrets", async () => {
  const dockerfile = await readFile(path.join(repoRoot, "Dockerfile"), "utf8");

  const stages = dockerfile.match(/^FROM\s+/gm) ?? [];
  assert.ok(stages.length >= 2, "expected a multi-stage Dockerfile");
  assert.match(dockerfile, /^FROM\s+node:22-bookworm-slim\s+AS\s+runtime$/m);
  assert.match(dockerfile, /^USER\s+node$/m);
  assert.match(dockerfile, /\bNODE_ENV=production\b/);
  assert.match(dockerfile, /\bHOST=0\.0\.0\.0\b/);
  assert.match(dockerfile, /\bPORT=4000\b/);
  assert.match(dockerfile, /^EXPOSE\s+4000$/m);
  assert.match(
    dockerfile,
    /^CMD\s+\["node",\s*"apps\/server\/dist\/index\.js"\]$/m,
  );
  assert.match(dockerfile, /\/app\/apps\/server\/dist\b/);
  assert.match(dockerfile, /\/app\/apps\/server\/data\b/);
  assert.match(dockerfile, /\/app\/apps\/web\/dist\b/);
  assert.match(dockerfile, /\/app\/packages\/db\/migrations\b/);

  for (const forbidden of [
    /\bDATABASE_URL\b/,
    /\bHUM_AI_SECRET_KEY\b/,
    /\bHUM_MAIL_SECRET_KEY\b/,
    /\bHUM_WEBHOOK_SECRET_KEY\b/,
    /\bHUM_PUSH_RELAY_KEY\b/,
    /\bHUM_AI_MANAGED_KEY\b/,
    /postgres(?:ql)?:\/\//i,
    /\bPASSWORD\s*=/i,
  ]) {
    assert.doesNotMatch(
      dockerfile,
      forbidden,
      `Dockerfile must not bake in ${forbidden}`,
    );
  }
});

test("README documents local container build, migration, and runtime DATABASE_URL", async () => {
  const readme = await readFile(path.join(repoRoot, "README.md"), "utf8");

  assert.match(readme, /docker build -t hum:local \./);
  assert.match(readme, /docker run --rm[\s\S]*?-e DATABASE_URL=/);
  assert.match(readme, /node packages\/db\/src\/cli\.ts migrate/);
  assert.match(readme, /docker run --rm -p 4000:4000/);
});
