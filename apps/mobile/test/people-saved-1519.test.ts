import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { type PeopleApi, peopleApi } from "../src/people/api.ts";
import { newPeopleMemory } from "../src/people/model.ts";
import { peopleShelf } from "../src/people/saved.ts";
import { refused } from "../src/sites/copy.ts";
import { said } from "./phone-people-sites-1361-draw.ts";
import {
  after,
  away,
  dallas,
  list,
  listed,
  no,
  ok,
  session,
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
const other = { ...listed, not_invited: [{ ...imported, name: "Ren Vale" }] };
const adminAtBoth = session(null, { D02: ["Admin"], T01: ["Admin"] });
adminAtBoth.person.id = scope.personId;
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
  const signedBackIn = shelf.cache(scope);
  signedBackIn.save(tulsa, { ...saved, at: 456 });
  cache.forget(tulsa);
  cache.save(tulsa, saved);
  assert.equal(signedBackIn.read(tulsa)?.at, 456);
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

it("a same-site 404 removes the list and open imported detail even after restarting offline", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hum-people-"));
  const file = join(dir, "profile.db");
  let db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const view = adminAtBoth;
  const siteA = view.sites[0];
  const siteB = view.sites[1];
  assert.ok(siteA && siteB);
  const memory = newPeopleMemory(open(db).cache(scope));
  let response = () => Response.json(before);
  const api = peopleApi(scope.server, "token", {
    fetch: async (url, init) => {
      assert.equal(init.method, "GET");
      assert.equal(new URL(url).pathname, "/api/people");
      assert.equal(new URL(url).searchParams.get("include"), "not_invited");
      return new URL(url).searchParams.get("site") === siteA.id
        ? response()
        : Response.json(other);
    },
  });
  const alerts: string[] = [];
  const screen = list(
    {
      platform: "android",
      extra: { Alert: { alert: (title: string) => alerts.push(title) } },
    },
    { props: { view, site: siteA, memory }, api },
  );
  const second = list(
    { platform: "android" },
    { props: { view, site: siteB, memory }, api },
  );
  assert.match(said(await second.show()).join(" "), /Ren Vale/);
  const detail = await after(
    screen,
    "Kai Moss, No role · no email, Not invited",
  );
  assert.match(said(detail).join(" "), /Not invited yet/);

  assert.match(
    said(await screen.show({ connection: "offline" })).join(" "),
    /Not invited yet/,
  );
  response = () => Response.json({ error: "not_found" }, { status: 503 });
  assert.match(
    said(await screen.show({ connection: "online" })).join(" "),
    /Not invited yet/,
  );
  assert.equal(
    open(db).cache(scope).read(dallas)?.view.not_invited[0]?.id,
    imported.id,
  );

  await screen.show({ connection: "offline" });
  response = () => Response.json({ error: "not_found" }, { status: 404 });
  const words = said(await screen.show({ connection: "online" })).join(" ");
  assert.doesNotMatch(words, /Kai Moss|Not invited yet|Add person/);
  assert.deepEqual(alerts, [refused.title]);
  assert.equal(memory.lists.has(dallas), false);
  assert.equal(open(db).cache(scope).read(dallas), null);

  // No refresh or alert acknowledgement before the phone goes offline again.
  screen.unmount();
  second.unmount();
  db.close();
  db = new DatabaseSync(file);
  const cold = newPeopleMemory(open(db).cache(scope));
  const offline = { view, memory: cold, connection: "offline" };
  const reopened = list(
    { platform: "ios" },
    { props: { ...offline, site: siteA } },
  );
  assert.doesNotMatch(said(await reopened.show()).join(" "), /Kai Moss/);
  const retained = list(
    { platform: "ios" },
    { props: { ...offline, site: siteB } },
  );
  assert.match(said(await retained.show()).join(" "), /Ren Vale/);
});

const lostSite = no({ error: "not_found" });
type ListAnswer = Awaited<ReturnType<PeopleApi["list"]>>;

for (const { name, earlier, later, saved } of [
  {
    name: "a delayed success cannot restore a refused list",
    earlier: ok(before),
    later: lostSite,
    saved: null,
  },
  {
    name: "a delayed refusal cannot delete a newer confirmed list",
    earlier: lostSite,
    later: ok(other),
    saved: "Ren Vale",
  },
  {
    name: "a transient response cannot suppress a pending site refusal",
    earlier: lostSite,
    later: away,
    saved: null,
  },
]) {
  it(name, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const cache = open(db).cache(scope);
    const memory = newPeopleMemory(cache);
    const pending = Promise.withResolvers<ListAnswer>();
    const answers = [
      Promise.resolve(ok(before)),
      pending.promise,
      Promise.resolve(later),
    ];
    const screen = list(
      { platform: "android" },
      {
        props: { view: adminAtBoth, memory },
        api: {
          list: () => {
            const answer = answers.shift();
            assert.ok(answer);
            return answer;
          },
        },
      },
    );
    t.after(screen.unmount);
    await screen.show();
    await screen.show({ connection: "offline" });
    screen.now({ connection: "online" });
    await screen.show({ connection: "offline" });
    await screen.show({ connection: "online" });
    pending.resolve(earlier);
    const words = said(await screen.show()).join(" ");
    assert.doesNotMatch(words, /Kai Moss/);
    if (saved) assert.match(words, /Ren Vale/);
    assert.equal(
      memory.lists.get(dallas)?.view.not_invited[0]?.name ?? null,
      saved,
    );
    assert.equal(cache.read(dallas)?.view.not_invited[0]?.name ?? null, saved);
  });
}

for (const change of ["site", "account"] as const) {
  it(`a late list refusal after changing ${change} leaves the active detail and cache intact`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const shelf = open(db);
    const memory = newPeopleMemory(shelf.cache(scope));
    memory.cache?.save(dallas, { view: before, at: 123 });
    const pending = Promise.withResolvers<ListAnswer>();
    const alert = t.mock.fn();
    const old = list(
      { platform: "android", extra: { Alert: { alert } } },
      {
        props: { view: adminAtBoth, memory },
        api: { list: () => pending.promise },
      },
    );
    old.now();
    old.unmount();

    const changingAccount = change === "account";
    const activeScope = changingAccount ? { ...scope, personId: "p-8" } : scope;
    if (changingAccount) shelf.clear(scope.server, scope.personId);
    const active = changingAccount
      ? newPeopleMemory(shelf.cache(activeScope))
      : memory;
    const site = adminAtBoth.sites[changingAccount ? 0 : 1];
    assert.ok(site);
    const view = {
      ...adminAtBoth,
      person: { ...adminAtBoth.person, id: activeScope.personId },
    };
    const screen = list(
      { platform: "android" },
      {
        props: { view, site, memory: active },
        api: { list: async () => ok(other) },
      },
    );
    t.after(screen.unmount);
    await after(screen, "Ren Vale, No role · no email, Not invited");
    const data = active.cache?.read(site.id);
    assert.ok(data);
    pending.resolve(lostSite);
    assert.match(
      said(await screen.show()).join(" "),
      /Ren Vale Not invited Not invited yet/,
    );
    assert.equal(alert.mock.callCount(), 0);
    assert.deepEqual(
      active.lists.get(site.id)?.view.not_invited,
      other.not_invited,
    );
    assert.deepEqual(active.cache?.read(site.id), data);
  });
}
