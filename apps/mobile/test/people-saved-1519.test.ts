import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { newPeopleMemory } from "../src/people/model.ts";
import { peopleShelf } from "../src/people/saved.ts";
import { said } from "./phone-people-sites-1361-draw.ts";
import {
  after,
  dallas,
  list,
  listed,
  no,
  ok,
  tulsa,
} from "./phone-people-sites-1361-samples.ts";

const scope = {
  server: "https://plant.example",
  personId: "p-7",
  organisationId: "o-1",
  deviceId: "phone-1",
};
const imported = {
  id: "import-2",
  name: "Kai Moss",
  initials: "KM",
  email: null,
  access: "not_invited",
  import_number: 7,
  imported_at: "2026-12-25T01:00:00Z",
} as const;
const template = listed.people.find((row) => row.access === "invited");
assert.ok(template);
const invited = {
  ...template,
  id: imported.id,
  name: imported.name,
  initials: imported.initials,
  email: "kai@example.test",
  access: "invited",
  link: {
    kind: "invite",
    expires_at: "2026-12-29T00:00:00Z",
    expired: false,
    token: "never-save",
  },
} as const;
const before = { ...listed, not_invited: [imported] };
const fresh = { ...listed, people: [invited] };
function open(db: DatabaseSync) {
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)");
  return peopleShelf(() => ({
    getItemSync: (key) =>
      (db.prepare("SELECT value FROM kv WHERE key = ?").get(key)?.value as
        | string
        | undefined) ?? null,
    setItemSync: (key, value) =>
      db.prepare("INSERT OR REPLACE INTO kv VALUES (?, ?)").run(key, value),
    removeItemSync: (key) =>
      db.prepare("DELETE FROM kv WHERE key = ?").run(key),
    getAllKeysSync: () =>
      db
        .prepare("SELECT key FROM kv")
        .all()
        .map((row) => String(row.key)),
  }));
}

it("a cold offline People list opens the saved note, then a fresh invitation closes it and replaces the saved row", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hum-people-"));
  const file = join(dir, "profile.db");
  let db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const relaunch = () => {
    db.close();
    db = new DatabaseSync(file);
    return newPeopleMemory(open(db).cache(scope));
  };
  await list(
    { platform: "ios" },
    {
      props: { memory: newPeopleMemory(open(db).cache(scope)) },
      api: { list: async () => ok(before) },
    },
  ).show();
  const memory = relaunch();
  const screen = list(
    { platform: "ios" },
    {
      props: { memory, connection: "offline" },
      api: { list: async () => ok(fresh) },
    },
  );
  const note = said(
    await after(
      screen,
      "Not invited",
      "Kai Moss, No role · no email, Not invited",
    ),
  ).join(" ");
  assert.match(note, /You can invite them on a computer\./);
  const words = said(await screen.show({ connection: "online" })).join(" ");
  assert.doesNotMatch(words, /Not invited yet|Kai Moss, No role/);
  assert.match(words, /Kai Moss, .*Invited/);
  const cold = list(
    { platform: "android" },
    { props: { memory: relaunch(), connection: "offline" } },
  );
  const saved = said(await cold.show()).join(" ");
  assert.match(saved, /Kai Moss, .*Invited/);
  assert.doesNotMatch(saved, /not invited/i);
  assert.doesNotMatch(
    JSON.stringify(db.prepare("SELECT value FROM kv").all()),
    /never-save|expires_at/,
  );
});

it("isolates saved People and forgets lost sites and signed-out sessions, even after late responses", () => {
  const data = new DatabaseSync(":memory:");
  const shelf = open(data);
  const cache = shelf.cache(scope);
  const saved = { view: before, at: 123 };
  cache.save(dallas, saved);
  assert.equal(cache.read(tulsa), null);
  cache.save(tulsa, saved);
  assert.equal(cache.read(dallas)?.at, 123);
  for (const key of Object.keys(scope)) {
    assert.equal(shelf.cache({ ...scope, [key]: "other" }).read(dallas), null);
  }
  cache.retain([tulsa]);
  cache.save(dallas, saved);
  assert.equal(open(data).cache(scope).read(dallas), null);
  assert.equal(cache.read(tulsa)?.at, 123);
  shelf.clear(scope.server, scope.personId);
  cache.save(tulsa, saved);
  assert.equal(open(data).cache(scope).read(tulsa), null);
  data.close();
});

it("a refusal removes the saved list and closes its offline detail", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const cache = open(db).cache(scope);
  cache.save(dallas, { view: before, at: 123 });
  const screen = list(
    { platform: "android" },
    {
      props: { memory: newPeopleMemory(cache), connection: "offline" },
      api: { list: async () => no({ error: "not_allowed" }) },
    },
  );
  await after(screen, "Kai Moss, No role · no email, Not invited");
  const words = said(await screen.show({ connection: "online" })).join(" ");
  assert.doesNotMatch(words, /Kai Moss|Not invited yet/);
  assert.equal(open(db).cache(scope).read(dallas), null);
});
