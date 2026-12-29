import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const selfHostDir = path.join(repoRoot, "deploy/self-host");

function serviceBlock(compose: string, name: string): string {
  const lines = compose.split(/\r?\n/);
  const start = lines.indexOf(`  ${name}:`);
  assert.ok(start >= 0, `expected service ${name} in compose.yml`);
  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^ {2}\w+:/.test(line) || /^\w+:/.test(line)) break;
    body.push(line);
  }
  return body.join("\n");
}

test("root docker-compose.yml remains the development database entry point", async () => {
  const devCompose = await readFile(
    path.join(repoRoot, "docker-compose.yml"),
    "utf8",
  );
  assert.match(devCompose, /^\s+postgres:/m);
  assert.match(devCompose, /\$\{HUM_PG_PORT:-54329\}:5432/);
  assert.match(devCompose, /pg_isready/);
  assert.doesNotMatch(devCompose, /^\s+caddy:/m);
});

test("self-host compose defines internal postgres and hum behind Caddy with runtime credentials", async () => {
  const compose = await readFile(path.join(selfHostDir, "compose.yml"), "utf8");

  const postgres = serviceBlock(compose, "postgres");
  const migrate = serviceBlock(compose, "migrate");
  const hum = serviceBlock(compose, "hum");
  const caddy = serviceBlock(compose, "caddy");
  const restore = serviceBlock(compose, "restore");

  assert.doesNotMatch(
    postgres,
    /^\s+ports:/m,
    "postgres must not publish host ports in the default self-host stack",
  );
  assert.doesNotMatch(
    hum,
    /^\s+ports:/m,
    "hum must not publish host ports in the default self-host stack",
  );
  assert.match(caddy, /^\s+ports:/m, "caddy must publish the stack endpoint");

  assert.match(postgres, /postgres_data:\/var\/lib\/postgresql\/data/);
  assert.match(
    postgres,
    /target:\s*\/docker-entrypoint-initdb\.d\/01-hum-roles\.sh/,
  );
  assert.match(postgres, /\$\{HUM_PG_SUPERUSER_PASSWORD:\?/);
  assert.match(postgres, /\$\{HUM_OWNER_PASSWORD:\?/);
  assert.match(postgres, /\$\{HUM_APP_PASSWORD:\?/);

  assert.match(migrate, /profiles:\s*\n\s*-\s*tools/);
  assert.match(migrate, /image:\s*\$\{HUM_IMAGE:-hum:local\}/);
  assert.match(
    migrate,
    /DATABASE_URL:\s*postgres:\/\/hum_owner:\$\{HUM_OWNER_PASSWORD:\?/,
  );
  assert.match(migrate, /packages\/db\/src\/cli\.ts/);

  assert.match(hum, /image:\s*\$\{HUM_IMAGE:-hum:local\}/);
  assert.match(hum, /context:\s*\.\.\/\.\./);
  assert.match(hum, /restart:\s*unless-stopped/);
  assert.match(
    hum,
    /DATABASE_URL:\s*postgres:\/\/hum_app:\$\{HUM_APP_PASSWORD:\?/,
  );
  for (const [name, block] of Object.entries({ hum, caddy }))
    assert.doesNotMatch(
      block,
      /HUM_OWNER_PASSWORD|hum_owner/,
      `the ${name} container must not receive the owner's login`,
    );

  assert.match(restore, /image:\s*\$\{HUM_IMAGE:-hum:local\}/);
  assert.match(
    restore,
    /DATABASE_URL:\s*postgres:\/\/hum_owner:\$\{HUM_OWNER_PASSWORD:\?/,
  );
  assert.match(
    restore,
    /command: \["node", "apps\/server\/dist\/restore-owner\.js"\]/,
  );
  assert.match(restore, /restart:\s*unless-stopped/);
  assert.match(restore, /postgres:\n\s+condition: service_healthy/);
  assert.doesNotMatch(restore, /^\s+(?:ports|expose|profiles):/m);
  for (const block of [postgres, hum, restore]) {
    assert.match(block, /^ {6}HUM_RESTORE_DISK: \/restore-disk$/m);
    assert.match(block, /^ {6}- restore_disk:\/restore-disk:ro$/m);
  }
  for (const block of [hum, restore])
    assert.match(
      block,
      /^ {6}HUM_RESTORE_DATABASE_LIMIT: \$\{HUM_RESTORE_DATABASE_LIMIT:-\}$/m,
    );
  assert.match(hum, /HUM_TRUSTED_PROXY:\s*\$\{HUM_TRUSTED_PROXY:-1\}/);
  assert.match(hum, /http:\/\/127\.0\.0\.1:4000\/health/);

  assert.match(caddy, /image:\s*caddy:2-alpine/);
  assert.match(caddy, /target:\s*\/etc\/caddy\/Caddyfile/);
  assert.match(caddy, /caddy_data:\/data/);
  assert.match(caddy, /caddy_config:\/config/);

  assert.match(
    compose,
    /CREATE ROLE hum_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE/,
  );
  assert.match(
    compose,
    /CREATE ROLE hum_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE/,
  );
  assert.match(compose, /CREATE DATABASE :"hum_db" OWNER hum_owner/);
  assert.match(
    compose,
    /ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public/,
  );
  assert.match(compose, /\{\$\$HUM_SITE_ADDRESS::80\}/);
  assert.match(compose, /reverse_proxy\s+hum:4000/);

  assert.match(compose, /^volumes:\n[\s\S]*^\s+postgres_data:/m);
});

/** Fills in `${NAME:-other}` and `${NAME:+other}` as Compose does. */
const filledIn = (text: string, env: Readonly<Record<string, string>>) =>
  text.replace(
    /\$\{(\w+):([-+])([^}]*)\}/g,
    (_, name: string, kind: string, other: string) => {
      const value = env[name] ?? "";
      return kind === "-" ? value || other : value && other;
    },
  );

const logoMount = (source: string) =>
  [
    "    volumes:",
    "      - type: bind",
    `        source: ${source}`,
    "        target: /organisation-logos",
    "        read_only: true",
    "        bind:",
    "          create_host_path: false",
    "",
  ].join("\n");

test("self-host logos are off by default, on a host path that always exists", async () => {
  const compose = await readFile(path.join(selfHostDir, "compose.yml"), "utf8");
  const off: Record<string, string>[] = [{}, { HUM_ORGANISATION_LOGO_DIR: "" }];
  for (const env of off) {
    const hum = filledIn(serviceBlock(compose, "hum"), env);
    assert.match(hum, /^ {6}HUM_ORGANISATION_LOGO_DIR: *$/m);
    assert.ok(hum.includes(logoMount("/dev/null")), hum);
  }
});

test("self-host logos mount the chosen folder read-only and never create it", async () => {
  const compose = await readFile(path.join(selfHostDir, "compose.yml"), "utf8");
  const hum = filledIn(serviceBlock(compose, "hum"), {
    HUM_ORGANISATION_LOGO_DIR: "/srv/hum/logos",
  });
  assert.match(hum, /^ {6}HUM_ORGANISATION_LOGO_DIR: \/organisation-logos$/m);
  assert.ok(hum.includes(logoMount("/srv/hum/logos")), hum);
});

test("self-host reads the operator's config file read-only, and none by default", async () => {
  const compose = await readFile(path.join(selfHostDir, "compose.yml"), "utf8");
  const block = serviceBlock(compose, "hum");
  const mount = (source: string) =>
    `        source: ${source}\n        target: /etc/hum/ai.json\n        read_only: true`;
  const off = filledIn(block, {});
  assert.match(off, /^ {6}HUM_AI_CONFIG: *$/m);
  assert.ok(off.includes(mount("/dev/null")), off);
  const on = filledIn(block, { HUM_AI_CONFIG: "/srv/hum/install.json" });
  assert.match(on, /^ {6}HUM_AI_CONFIG: \/etc\/hum\/ai\.json$/m);
  assert.ok(on.includes(mount("/srv/hum/install.json")), on);
});

test("self-host .env.example, .dockerignore, and README match", async () => {
  const envExample = await readFile(
    path.join(selfHostDir, ".env.example"),
    "utf8",
  );
  assert.match(envExample, /^HUM_IMAGE=hum:local$/m);
  assert.match(envExample, /^HUM_PG_SUPERUSER_PASSWORD=$/m);
  assert.match(envExample, /^HUM_OWNER_PASSWORD=$/m);
  assert.match(envExample, /^HUM_APP_PASSWORD=$/m);
  assert.match(envExample, /^HUM_SITE_ADDRESS=:80$/m);
  assert.match(envExample, /^HUM_ORGANISATION_LOGO_DIR=$/m);
  assert.match(envExample, /^HUM_RESTORE_DATABASE_LIMIT=$/m);

  const dockerignore = await readFile(
    path.join(repoRoot, ".dockerignore"),
    "utf8",
  );
  assert.match(dockerignore, /^deploy$/m);

  const readme = await readFile(path.join(repoRoot, "README.md"), "utf8");
  assert.match(readme, /deploy\/self-host\/compose\.yml/);
  assert.match(readme, /deploy\/self-host\/compose\.yml pull/);
  assert.match(readme, /run --rm migrate/);
  assert.match(readme, /up -d --wait --no-build/);
  assert.match(readme, /deploy\/self-host\/\.env\.example/);
});
