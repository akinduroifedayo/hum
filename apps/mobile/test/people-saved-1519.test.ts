import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it, mock, type TestContext } from "node:test";
import {
  humMarkAt,
  humMarkTiles,
  type SessionLoss,
  type SessionView,
  SYNC_IDENTITY_HEADER,
} from "@hum/session";
import { openingCostPlace } from "@hum/session/cost-page";
import type { PushRequest } from "@hum/sync";
import {
  DeviceStore,
  httpTransport,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import ts from "typescript";
import { labourSeen } from "../src/approvals/labour.ts";
import { trackWholeSites } from "../src/approvals/whole-sites.ts";
import type { Answer, PhoneSignIn } from "../src/auth/api.ts";
import * as authCopy from "../src/auth/copy.ts";
import { look } from "../src/auth/look.ts";
import * as machine from "../src/auth/machine.ts";
import { newProfile, type Profile } from "../src/auth/profile.ts";
import * as sessionLoss from "../src/auth/session-loss.ts";
import { pulledFrom } from "../src/first-week/sync.ts";
import { addLocation } from "../src/locations/store.ts";
import { type PeopleApi, peopleApi } from "../src/people/api.ts";
import { newPeopleMemory } from "../src/people/model.ts";
import { peopleShelf } from "../src/people/saved.ts";
import { type CostStore, costStore } from "../src/reports/cost-store.ts";
import { header as shellCopy } from "../src/shell/copy.ts";
import { refused } from "../src/sites/copy.ts";
import { syncLane } from "../src/sync/lane.ts";
import { fixSync } from "../src/work-orders/similar-fixes.ts";
import {
  type KeptSummaries,
  onCursorRefused,
  summaryApi,
  summaryShelf,
} from "../src/work-orders/similar-summary.ts";
import { mountPart, styleOf } from "./draw-part.ts";
import { said } from "./phone-people-sites-1361-draw.ts";
import {
  after,
  away,
  dallas,
  list,
  listed,
  no,
  ok,
  person,
  sam,
  session,
  tulsa,
} from "./phone-people-sites-1361-samples.ts";

import { h, standInHooks } from "./render-bar.ts";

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
function secureSlots() {
  const values = new Map<string, string>();
  return {
    values,
    get: (key: string) => values.get(key) ?? null,
    set: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function open(db: DatabaseSync, secure: ReturnType<typeof secureSlots>) {
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)");
  return peopleShelf(
    () => ({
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
    }),
    secure,
  );
}

it("a cold offline People list opens the saved note, then a fresh invitation closes it and replaces the saved row", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hum-people-"));
  const file = join(dir, "profile.db");
  const secure = secureSlots();
  let db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const relaunch = () => {
    db.close();
    db = new DatabaseSync(file);
    return newPeopleMemory(open(db, secure).cache(scope));
  };
  await list(
    { platform: "ios" },
    {
      props: { memory: newPeopleMemory(open(db, secure).cache(scope)) },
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
  const secure = secureSlots();
  const data = new DatabaseSync(":memory:");
  const shelf = open(data, secure);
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
  assert.equal(open(data, secure).cache(scope).read(dallas), null);
  assert.equal(cache.read(tulsa)?.at, 123);
  shelf.clear(scope.server, scope.personId);
  cache.save(tulsa, saved);
  assert.equal(open(data, secure).cache(scope).read(tulsa), null);
  const signedBackIn = shelf.cache(scope);
  signedBackIn.save(tulsa, { ...saved, at: 456 });
  cache.forget(tulsa);
  cache.save(tulsa, saved);
  assert.equal(signedBackIn.read(tulsa)?.at, 456);
  data.close();
});

it("a refusal removes the saved list and closes its offline detail", async (t) => {
  const secure = secureSlots();
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const cache = open(db, secure).cache(scope);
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
  assert.equal(open(db, secure).cache(scope).read(dallas), null);
});

it("a same-site 404 removes the list and open imported detail even after restarting offline", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hum-people-"));
  const file = join(dir, "profile.db");
  const secure = secureSlots();
  let db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const view = adminAtBoth;
  const siteA = view.sites[0];
  const siteB = view.sites[1];
  assert.ok(siteA && siteB);
  const memory = newPeopleMemory(open(db, secure).cache(scope));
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
    open(db, secure).cache(scope).read(dallas)?.view.not_invited[0]?.id,
    imported.id,
  );

  await screen.show({ connection: "offline" });
  response = () => Response.json({ error: "not_found" }, { status: 404 });
  const words = said(await screen.show({ connection: "online" })).join(" ");
  assert.doesNotMatch(words, /Kai Moss|Not invited yet|Add person/);
  assert.deepEqual(alerts, [refused.title]);
  assert.equal(memory.site(dallas).list, null);
  assert.equal(open(db, secure).cache(scope).read(dallas), null);

  // No refresh or alert acknowledgement before the phone goes offline again.
  screen.unmount();
  second.unmount();
  db.close();
  db = new DatabaseSync(file);
  const cold = newPeopleMemory(open(db, secure).cache(scope));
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
    const secure = secureSlots();
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const cache = open(db, secure).cache(scope);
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
      memory.site(dallas).list?.view.not_invited[0]?.name ?? null,
      saved,
    );
    assert.equal(cache.read(dallas)?.view.not_invited[0]?.name ?? null, saved);
  });
}

for (const change of ["site", "account"] as const) {
  it(`a late list refusal after changing ${change} leaves the active detail and cache intact`, async (t) => {
    const secure = secureSlots();
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const shelf = open(db, secure);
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
      active.site(site.id).list?.view.not_invited,
      other.not_invited,
    );
    assert.deepEqual(active.cache?.read(site.id), data);
  });
}

for (const [status, failure] of [
  [403, "none"],
  [404, "none"],
  [403, "delete"],
  [404, "busy"],
  [403, "throw"],
  [404, "throw"],
  [403, "noop"],
  [404, "noop"],
] as const) {
  for (const leave of [true, false]) {
    it(`A's ${status} ${leave ? "after leaving" : "while open"} blocks only A across restart (storage failure: ${failure})`, async (t) => {
      const file = join(mkdtempSync(join(tmpdir(), "hum-sites-")), "phone.db");
      const secure = secureSlots();
      let db = new DatabaseSync(file);
      t.after(() => db.close());
      const memory = newPeopleMemory(open(db, secure).cache(scope));
      const view = adminAtBoth;
      const site = view.sites[1];
      assert.ok(site);
      const look = { platform: "android" as const };
      const b = list(look, {
        props: { view, site, memory },
        api: { list: async () => ok(other) },
      });
      await b.show();
      const detail = person(look, sam, { props: { site, memory } });
      await detail.show();
      detail.unmount();
      assert.equal(memory.site(dallas).details.people.has(sam.id), false);
      const aDetail = person(look, sam, { props: { memory } });
      await aDetail.show();
      aDetail.unmount();
      assert.ok(memory.site(dallas).details.people.has(sam.id));
      const pending = Promise.withResolvers<Response>();
      let revoked = false;
      const api = peopleApi(scope.server, "token", {
        fetch: async (url) => {
          assert.equal(new URL(url).searchParams.get("site"), dallas);
          return revoked ? pending.promise : Response.json(before);
        },
      });
      const alert = t.mock.fn();
      const a = list(
        { ...look, extra: { Alert: { alert } } },
        { props: { view, memory }, api },
      );
      await a.show();
      assert.ok(memory.cache?.read(dallas));
      await a.show({ connection: "offline" });
      revoked = true;
      a.now({ connection: "online" });
      if (leave) a.unmount();
      const writer = new DatabaseSync(file);
      t.after(() => writer.close());
      const locked = failure !== "none" && failure !== "delete";
      if (locked) writer.exec("BEGIN IMMEDIATE");
      const set = secure.set;
      const attempts: string[] = [];
      if (failure === "throw" || failure === "noop") {
        secure.set = (_, value) => {
          attempts.push(value);
          if (failure === "throw") throw new Error("unavailable");
        };
      }
      if (failure === "delete")
        db.exec(
          "CREATE TRIGGER unavailable BEFORE DELETE ON kv BEGIN SELECT RAISE(ABORT, 'delete unavailable'); END",
        );
      const late = memory.site(dallas).beginList();
      assert.ok(late);
      pending.resolve(
        Response.json(
          { error: status === 403 ? "not_allowed" : "not_found" },
          { status },
        ),
      );
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(alert.mock.callCount(), leave ? 0 : 1);
      if (!leave) a.unmount();
      assert.equal(memory.site(dallas).details.people.has(sam.id), false);
      const rows = () => db.prepare("SELECT count(*) AS n FROM kv").get()?.n;
      assert.equal(rows(), failure === "none" ? 1 : 2);
      assert.equal(late({ view: fresh, at: 42 }), false);
      const again = newPeopleMemory(memory.cache);
      again.retain([dallas, tulsa]);
      assert.equal(again.site(dallas).read(), null);
      assert.equal(memory.site(dallas).read()?.at, undefined);
      assert.match(
        said(await b.show({ connection: "offline" })).join(" "),
        /Ren Vale/,
      );
      const offline = person(look, sam, {
        props: { site, memory, live: false },
      });
      assert.match(said(await offline.show()).join(" "), /Roles by site/);
      offline.unmount();
      b.unmount();
      db.close();
      db = new DatabaseSync(file);
      const cold = open(db, secure).cache(scope);
      assert.equal(cold.read(dallas)?.at, undefined);
      assert.equal(cold.read(tulsa)?.view.not_invited[0]?.name, "Ren Vale");
      if (failure === "throw" || failure === "noop") {
        assert.ok(attempts.includes("denied"));
        secure.set = set;
      }
      if (locked) {
        writer.exec("ROLLBACK");
        assert.equal(cold.read(dallas), null);
        assert.equal(rows(), 1);
      }
      const next = newPeopleMemory(cold);
      assert.equal(
        next.site(dallas).beginList()?.({ view: fresh, at: 73 }),
        true,
      );
      assert.equal(open(db, secure).cache(scope).read(dallas)?.at, 73);
    });
  }
}

it("returning to A before denial drops open data and pending reads until a fresh authorized GET", async (t) => {
  const file = join(mkdtempSync(join(tmpdir(), "hum-return-")), "phone.db");
  const secure = secureSlots();
  let db = new DatabaseSync(file);
  t.after(() => db.close());
  const memory = newPeopleMemory(open(db, secure).cache(scope));
  const props = { view: adminAtBoth, memory };
  const look = { platform: "ios" as const };
  const denial = Promise.withResolvers<Response>();
  const stale = Promise.withResolvers<Response>();
  const lateDetail =
    Promise.withResolvers<Awaited<ReturnType<PeopleApi["detail"]>>>();
  const responses = [
    Promise.resolve(Response.json(before)),
    denial.promise,
    stale.promise,
  ];
  const api = peopleApi(scope.server, "token", {
    fetch: async (url) => {
      assert.equal(new URL(url).searchParams.get("site"), dallas);
      const response = responses.shift();
      if (!response) throw new Error("offline");
      return response;
    },
  });
  const first = list(look, { props, api });
  await first.show();
  await first.show({ connection: "offline" });
  first.now({ connection: "online" });
  first.unmount();
  const alert = t.mock.fn();
  const returned = list(
    { ...look, extra: { Alert: { alert } } },
    {
      props: { ...props, connection: "offline" },
      api,
    },
  );
  t.after(returned.unmount);
  await after(returned, "Kai Moss, No role · no email, Not invited");
  const pending = person(look, sam, {
    props,
    api: { detail: () => lateDetail.promise },
  });
  pending.now();
  pending.unmount();
  assert.match(
    said(returned.now({ connection: "online" })).join(" "),
    /Not invited yet/,
  );
  denial.resolve(Response.json({ error: "not_found" }, { status: 404 }));
  assert.doesNotMatch(
    said(await returned.show()).join(" "),
    /Kai Moss|Not invited yet/,
  );
  assert.equal(alert.mock.callCount(), 1);
  stale.resolve(Response.json(before));
  lateDetail.resolve(ok(sam));
  assert.doesNotMatch(said(await returned.show()).join(" "), /Kai Moss/);
  assert.equal(memory.site(dallas).details.people.size, 0);
  assert.equal(memory.site(dallas).read(), null);
  await returned.show({ connection: "offline" });
  responses.push(Promise.resolve(Response.json(other)));
  assert.match(
    said(await returned.show({ connection: "online" })).join(" "),
    /Ren Vale/,
  );
  const restored = person(look, sam, { props });
  await restored.show();
  restored.unmount();
  assert.ok(memory.site(dallas).details.people.has(sam.id));
  await returned.show({ connection: "offline" });
  assert.match(
    said(await returned.show({ connection: "online" })).join(" "),
    /Ren Vale/,
  );
  db.close();
  db = new DatabaseSync(file);
  const cold = newPeopleMemory(open(db, secure).cache(scope));
  assert.equal(cold.site(dallas).read()?.view.not_invited[0]?.name, "Ren Vale");
  assert.equal(cold.site(dallas).details.people.size, 0);
});

for (const change of [
  "new list",
  "regrant",
  "retired session",
  "sign-in",
] as const) {
  it(`a delayed refusal cannot cross a ${change} at the same site`, async (t) => {
    const secure = secureSlots();
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const shelf = open(db, secure);
    const memory = newPeopleMemory(shelf.cache(scope));
    memory.retain([dallas, tulsa]);
    const look = { platform: "android" as const };
    const refusal = Promise.withResolvers<ListAnswer>();
    const old = list(look, {
      props: { memory },
      api: { list: () => refusal.promise },
    });
    old.now();
    old.unmount();
    if (change === "regrant") {
      memory.retain([tulsa]);
      memory.retain([dallas, tulsa]);
    }
    if (change === "retired session") memory.retire();
    if (change === "sign-in") shelf.clear(scope.server, scope.personId);
    const current =
      change === "sign-in" || change === "retired session"
        ? newPeopleMemory(shelf.cache(scope))
        : memory;
    const active = list(look, {
      props: { memory: current },
      api: { list: async () => ok(other) },
    });
    t.after(active.unmount);
    if (change === "new list") await active.show();
    else current.site(dallas).save({ view: other, at: 42 });
    await active.show({ connection: "offline" });
    refusal.resolve(lostSite);
    assert.match(said(await active.show()).join(" "), /Ren Vale/);
    assert.equal(
      open(db, secure).cache(scope).read(dallas)?.view.not_invited[0]?.name,
      "Ren Vale",
    );
  });
}

it("SecureStore holds opaque per-scope generations and only a matching generation permits a read", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const secure = secureSlots();
  const shelf = open(db, secure);
  const cache = shelf.cache(scope);
  const saved = { view: fresh, at: 12 };
  cache.save(dallas, saved);
  const first = [...secure.values.entries()][0];
  assert.ok(first);
  const [key, grant] = first;
  secure.values.delete(key);
  assert.equal(cache.read(dallas), null);
  secure.values.set(key, "broken");
  assert.equal(cache.read(dallas), null);
  secure.values.set(key, grant);
  assert.equal(cache.read(dallas)?.at, 12);
  const otherScopes = Object.keys(scope).map((field) =>
    shelf.cache({ ...scope, [field]: "other" }),
  );
  for (const other of otherScopes) other.save(dallas, saved);
  assert.equal(secure.values.size, 5);
  db.exec("PRAGMA query_only = ON");
  cache.forget(dallas);
  for (const other of otherScopes) assert.equal(other.read(dallas)?.at, 12);
  assert.equal(secure.values.get(key), "denied");
  for (const [slot, value] of secure.values) {
    assert.match(slot, /^hum\.people\.[0-9a-f]{64}$/);
    assert.match(value, /^(denied|[0-9a-f-]{36})$/);
  }
});

it("a failed secure write and read-only SQLite stay closed until denial can be persisted", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const secure = secureSlots();
  const shelf = open(db, secure);
  const cache = shelf.cache(scope);
  cache.save(dallas, { view: fresh, at: 12 });
  const set = secure.set;
  secure.set = () => {
    throw new Error("unavailable");
  };
  db.exec("PRAGMA query_only = ON");
  cache.forget(dallas);
  assert.equal(shelf.cache(scope).read(dallas), null);
  secure.set = set;
  assert.equal(shelf.cache(scope).read(dallas), null);
  assert.equal(open(db, secure).cache(scope).read(dallas), null);
});

it("retired grants, installs and sign-ins cannot reopen rows when pruning fails", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const secure = secureSlots();
  const shelf = open(db, secure);
  const cache = shelf.cache(scope);
  const previous = { ...scope, deviceId: "previous" };
  const saved = { view: fresh, at: 12 };
  shelf.cache(previous).save(dallas, saved);
  cache.save(dallas, saved);
  cache.save(tulsa, saved);
  db.exec("PRAGMA query_only = ON");
  cache.retain([tulsa]);
  cache.retain([dallas, tulsa]);
  const restart = () => open(db, secure);
  assert.equal(restart().cache(previous).read(dallas), null);
  assert.equal(restart().cache(scope).read(dallas), null);
  assert.equal(restart().cache(scope).read(tulsa)?.at, 12);
  shelf.clear(scope.server, scope.personId);
  assert.equal(restart().cache(scope).read(tulsa), null);
});

for (const outcome of [
  "interrupted",
  "offline",
  "503",
  "unrelated 401",
] as const) {
  it(`cold offline People after a refresh that was ${outcome}`, async (t) => {
    const file = join(mkdtempSync(join(tmpdir(), "hum-check-")), "phone.db");
    const secure = secureSlots();
    let db = new DatabaseSync(file);
    t.after(() => db.close());
    const cache = open(db, secure).cache(scope);
    cache.save(dallas, { view: before, at: 123 });
    cache.save(tulsa, { view: other, at: 456 });
    const pending = Promise.withResolvers<Response>();
    const fetch = t.mock.fn(() => pending.promise);
    const memory = newPeopleMemory(cache);
    const screen = list(
      { platform: "android" },
      { props: { memory }, api: peopleApi(scope.server, "token", { fetch }) },
    );
    screen.now();
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(memory.site(dallas).read()?.at, 123);
    screen.unmount();
    if (outcome === "offline") pending.reject(new Error("offline"));
    if (outcome === "503") pending.resolve(Response.json({}, { status: 503 }));
    if (outcome === "unrelated 401") {
      pending.resolve(
        Response.json({ error: "unauthorized" }, { status: 401 }),
      );
    }
    await new Promise((resolve) => setImmediate(resolve));
    db.close();
    db = new DatabaseSync(file);
    const cold = newPeopleMemory(open(db, secure).cache(scope));
    const props = { memory: cold, connection: "offline", view: adminAtBoth };
    const a = list({ platform: "ios" }, { props });
    const words = said(await a.show()).join(" ");
    if (outcome === "interrupted") {
      assert.doesNotMatch(words, /Kai Moss/);
      assert.match(words, /Connect to Hum to load people and agents/);
    } else {
      assert.match(words, /Kai Moss/);
      assert.equal(cold.site(dallas).read()?.at, 123);
    }
    a.unmount();
    const b = list(
      { platform: "android" },
      { props: { ...props, site: adminAtBoth.sites[1] } },
    );
    assert.match(said(await b.show()).join(" "), /Ren Vale/);
    b.unmount();
  });
}

for (const fault of ["locked", "ignored", "device"] as const) {
  it(`no list request without verified site suspension (${fault})`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const cache = open(db, secureSlots()).cache(scope);
    cache.save(dallas, { view: before, at: 123 });
    cache.save(tulsa, { view: other, at: 456 });
    if (fault === "locked") db.exec("PRAGMA query_only = ON");
    if (fault === "ignored")
      db.exec(
        "CREATE TRIGGER ignore_check BEFORE INSERT ON kv BEGIN SELECT RAISE(IGNORE); END",
      );
    const memory = newPeopleMemory(fault === "device" ? null : cache);
    const request = t.mock.fn(async () => ok(before));
    const retryDevice = fault === "device" ? t.mock.fn() : undefined;
    const screen = list(
      { platform: "ios" },
      { props: { memory, retryDevice }, api: { list: request } },
    );
    const words = said(await screen.show()).join(" ");
    assert.equal(request.mock.callCount(), 0);
    assert.match(words, /Couldn’t load people/);
    assert.doesNotMatch(words, /Kai Moss/);
    assert.equal(cache.read(tulsa)?.at, 456);
    if (retryDevice) {
      await after(screen, "Try again");
      assert.equal(retryDevice.mock.callCount(), 1);
    }
    if (fault === "locked") {
      db.exec("PRAGMA query_only = OFF");
      assert.match(
        said(await after(screen, "Try again")).join(" "),
        /Kai Moss/,
      );
      assert.equal(request.mock.callCount(), 1);
    }
    screen.unmount();
  });
}

it("a normal secure return with stale readback leaves denial queued for retry", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const secure = secureSlots();
  const cache = open(db, secure).cache(scope);
  cache.save(dallas, { view: before, at: 123 });
  const set = secure.set;
  secure.set = () => {};
  db.exec("PRAGMA query_only = ON");
  cache.forget(dallas);
  secure.set = set;
  assert.equal(cache.read(dallas), null);
  assert.deepEqual([...secure.values.values()], ["denied"]);
  assert.equal(open(db, secure).cache(scope).read(dallas), null);
});

it("older grants and detail edits wait for a later list check to settle", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const secure = secureSlots();
  const site = newPeopleMemory(open(db, secure).cache(scope)).site(dallas);
  site.save({ view: before, at: 1 });
  const first = site.beginList();
  const second = site.beginList();
  assert.ok(first && second);
  first({ view: other, at: 2 });
  site.save({ view: fresh, at: 3 });
  assert.equal(open(db, secure).cache(scope).read(dallas), null);
  second(undefined);
  assert.equal(open(db, secure).cache(scope).read(dallas)?.at, 3);
});

for (const error of ["signed_out", "session_ended"] as const) {
  it(`a People 401 after leaving ends the session and never restores the saved row (${error})`, async (t) => {
    const file = join(mkdtempSync(join(tmpdir(), "hum-check-")), "phone.db");
    const secure = secureSlots();
    let db = new DatabaseSync(file);
    t.after(() => db.close());
    const shelf = open(db, secure);
    const cache = shelf.cache(scope);
    cache.save(dallas, { view: before, at: 123 });
    const view = session("Admin");
    view.person.id = scope.personId;
    const app = appOwner(newProfile(scope.server, view), "token", shelf);
    t.after(app.unmount);
    await Promise.resolve();
    app.draw();
    const memory = newPeopleMemory(cache);
    const onLost = app.onLost;
    const pending = Array.from({ length: 2 }, () => {
      const response = Promise.withResolvers<Response>();
      const fetch = t.mock.fn(() => response.promise);
      const screen = list(
        { platform: "android" },
        {
          props: { memory, onLost },
          api: peopleApi(scope.server, "token", { fetch }),
        },
      );
      screen.now();
      assert.equal(fetch.mock.callCount(), 1);
      screen.unmount();
      return response;
    });
    secure.set = () => {};
    db.exec(`
      CREATE TRIGGER ignore_delete BEFORE DELETE ON kv BEGIN SELECT RAISE(IGNORE); END;
      CREATE TRIGGER ignore_empty BEFORE INSERT ON kv WHEN NEW.value = ''
        BEGIN SELECT RAISE(IGNORE); END;
    `);
    for (const response of pending) {
      response.resolve(Response.json({ error }, { status: 401 }));
      await new Promise((resolve) => setImmediate(resolve));
    }
    app.draw();
    db.close();
    db = new DatabaseSync(file);
    assert.deepEqual(
      [app.forgotten, open(db, secure).cache(scope).read(dallas)?.at],
      [1, undefined],
    );
  });
}

/** The page while Hum is asked why a session ended. */
const checking = "Checking your sign-in…";

function appOwner(
  profile: Profile,
  token: string,
  shelf: ReturnType<typeof open>,
  holdSignOut = async () => {},
  askHum?: (token: string, identity?: string) => Promise<Answer<SessionView>>,
  endPush = async () => {},
  runSession?: (props: SessionProps) => () => void,
  platform: "ios" | "android" = "ios",
) {
  let onLost!: (error: SessionLoss | "restored") => Promise<void>;
  let onSignOut!: () => Promise<void>;
  let screen: string;
  let ended: Profile["ended"] = null;
  let guest: string | undefined;
  const handoffs: (string | null)[] = [];
  let signIn!: (server: string, answer: PhoneSignIn) => Promise<void>;
  const forgetToken = () => {
    forgotten++;
    return Promise.resolve();
  };
  let forgotten = 0;
  const unusedShelf = { clear() {} };
  let people: ReturnType<typeof list> | null = null;
  const children = ({ children }: { children: unknown }) => children;
  /** What a screen reader's focus was moved to, in order. */
  const focused: unknown[] = [];
  const app = mountPart("../App.tsx", "App", {
    platform,
    more: ["auth/ui.tsx", "shell/mark.tsx"],
    extra: {
      ...machine,
      newProfile,
      Platform: { OS: platform },
      nativeFontFamilies: { sans: "Geist" },
      Geist_400Regular: "",
      Geist_500Medium: "",
      Geist_600SemiBold: "",
      Geist_700Bold: "",
      useFonts: () => [true, null],
      useHumAppearance: () => ({ scheme: "light", colors: {} }),
      StatusBar: () => null,
      GestureHandlerRootView: children,
      SafeAreaProvider: children,
      ShellProvider: function ShellProvider(props: { children: unknown }) {
        return props.children;
      },
      Screen: "View",
      Svg: "View",
      Path: "View",
      humMarkAt,
      look,
      signIn: authCopy.signIn,
      shellCopy,
      humMarkTiles,
      AccessibilityInfo: {
        sendAccessibilityEvent: (node: unknown, event: string) =>
          focused.push([node, event]),
      },
      SignedIn: (props: {
        token: string;
        onLost: typeof onLost;
        onSignOut: typeof onSignOut;
      }) => {
        ({ onLost, onSignOut } = props);
        screen = "signed-in";
        standInHooks.useEffect(() => {
          const stop = runSession?.({ token: props.token, onLost });
          return () => {
            stop?.();
            people?.unmount();
            people = null;
          };
        }, []);
        return h("View", {});
      },
      SignInScreen: (props: {
        onSignedIn: typeof signIn;
        state: Extract<machine.AppState, { kind: "sign-in" | "session-ended" }>;
      }) => {
        signIn = props.onSignedIn;
        ended = props.state.profile?.ended ?? null;
        guest =
          props.state.kind === "session-ended" ? props.state.guest : undefined;
        screen =
          props.state.kind === "sign-in"
            ? (props.state.notice ?? "sign-in")
            : props.state.kind;
        return h("View", {});
      },
      loadSaved: async () => ({
        profile,
        token: {
          token,
          personId: profile.view.person.id,
          server: profile.server,
        },
      }),
      saveProfile: () => {},
      saveSignIn: async () => {},
      holdSignOut,
      forgetToken,
      endPush,
      clearPushAccess: async () => {},
      phonePeople: shelf,
      phoneCompliance: unusedShelf,
      phoneWeekPms: unusedShelf,
      phoneFirstWeek: { forgetList() {} },
      phoneApprovals: unusedShelf,
      phoneSummaries: unusedShelf,
      openPhoneStore: () => ({ close() {} }),
      pendingOf: () => 0,
      REQUEST_MS: 500,
      httpTransport: ({ token }: { token: () => string | null }) => ({
        pushEndedGuest: () => handoffs.push(token()),
      }),
      keepForReview: async (_store: unknown, send: (batch: object) => void) =>
        send({}),
      authApi: () => ({ session: askHum }),
      ...sessionLoss,
      sendPendingSignOut: () => {},
      credentialFetch: () => {},
      devBuild: false,
      deviceId: async () => scope.deviceId,
      observeSession: () => ({ stop() {} }),
      humCloudUrl: "https://hum.example",
    },
  });
  let drawn!: ReturnType<typeof app.draw>;
  const draw = () => {
    drawn = app.draw({});
    const names = drawn.parts.map(
      ({ type }) => typeof type === "function" && type.name,
    );
    if (!names.includes("SignedIn") && !names.includes("SignInScreen"))
      screen = said(drawn).join(" ") || "blank";
  };
  draw();
  return {
    draw,
    get onLost() {
      return onLost;
    },
    /** The screen by name, or what a page before Hum opens says. */
    get screen() {
      return screen;
    },
    get parts() {
      return drawn.parts;
    },
    focused,
    get ended() {
      return ended;
    },
    get forgotten() {
      return forgotten;
    },
    /** Why Session ended says a guest's access ended. */
    get guest() {
      return guest;
    },
    /** The token of each hand-over of queued work to the Review queue. */
    handoffs,
    leave: () => onSignOut(),
    /** Opens the real People list, for as long as the app keeps SignedIn up. */
    openPeople(screen: ReturnType<typeof list>) {
      people = screen;
    },
    /** What the open People list says, or nothing once the app took it away. */
    people: async () => (people ? said(await people.show()).join(" ") : ""),
    signIn: (server: string, answer: PhoneSignIn) => signIn(server, answer),
    unmount: app.unmount,
  };
}

for (const { name, loss, succeeds, screen, forgotten } of [
  {
    name: "a failed manual sign-out settles the pending session loss once",
    loss: "session_ended",
    succeeds: false,
    screen: "session-ended",
    forgotten: 1,
  },
  {
    name: "a successful manual sign-out takes precedence over pending session loss",
    loss: "session_ended",
    succeeds: true,
    screen: "signed-out",
    forgotten: 0,
  },
  {
    name: "a failed manual sign-out without session loss leaves the owner active",
    loss: null,
    succeeds: false,
    screen: "signed-in",
    forgotten: 0,
  },
] as const) {
  it(name, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const view = session("Admin");
    view.person.id = scope.personId;
    const pending = Promise.withResolvers<void>();
    const hold = t.mock.fn(() => pending.promise);
    const app = appOwner(
      newProfile(scope.server, view),
      "old-token",
      open(db, secureSlots()),
      hold,
    );
    t.after(app.unmount);
    await Promise.resolve();
    app.draw();
    const onLost = app.onLost;
    const leaving = app.leave();
    await Promise.resolve();
    assert.equal(hold.mock.callCount(), 1);
    await app.leave();
    assert.equal(hold.mock.callCount(), 1);
    if (loss) {
      await onLost(loss);
      await onLost("signed_out");
    }
    app.draw();
    assert.equal(app.screen, loss ? "blank" : "signed-in");
    assert.equal(app.forgotten, 0);

    if (succeeds) {
      pending.resolve();
      await leaving;
    } else {
      const failure = new Error("local sign-out failed");
      pending.reject(failure);
      await assert.rejects(leaving, failure);
    }
    app.draw();
    assert.equal(app.screen, screen);
    assert.equal(app.forgotten, forgotten);

    await onLost("signed_out");
    app.draw();
    assert.equal(app.screen, loss ? screen : "sign-in");
    assert.equal(app.forgotten, loss ? forgotten : 1);
  });
}

for (const change of ["account", "token", "server"] as const) {
  it(`the shipped app ignores a People 401 from before the ${change} changed`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const shelf = open(db, secureSlots());
    const view = session("Admin");
    view.person.id = scope.personId;
    view.sites = view.sites.slice(0, 1);
    const app = appOwner(newProfile(scope.server, view), "old-token", shelf);
    t.after(app.unmount);
    await Promise.resolve();
    app.draw();
    const pending = Promise.withResolvers<Response>();
    const screen = list(
      { platform: "ios" },
      {
        props: {
          memory: newPeopleMemory(shelf.cache(scope)),
          onLost: app.onLost,
        },
        api: peopleApi(scope.server, "old-token", {
          fetch: () => pending.promise,
        }),
      },
    );
    screen.now();
    screen.unmount();
    await app.leave();
    app.draw();
    const newer = {
      ...scope,
      personId: change === "account" ? "p-8" : scope.personId,
      server: change === "server" ? "https://new.example" : scope.server,
    };
    await app.signIn(newer.server, {
      session: { ...view, person: { ...view.person, id: newer.personId } },
      token: change === "server" ? "old-token" : "new-token",
    });
    app.draw();
    const cache = shelf.cache(newer);
    cache.save(dallas, { view: fresh, at: 456 });
    pending.resolve(Response.json({ error: "signed_out" }, { status: 401 }));
    await new Promise((resolve) => setImmediate(resolve));
    app.draw();
    assert.equal(app.forgotten, 0);
    assert.equal(cache.read(dallas)?.at, 456);
    await Promise.all([app.onLost("session_ended"), app.onLost("signed_out")]);
    app.draw();
    assert.equal(app.forgotten, 1);
    assert.equal(cache.read(dallas), null);
  });
}

/** An Admin whose phone knows its server copy, so a loss is asked about again. */
function restorable() {
  const view = session("Admin");
  view.person.id = scope.personId;
  view.sync_identity = "before";
  return view;
}
const restored: Answer<SessionView> = {
  kind: "refused",
  error: { error: "session_ended", restored: true },
};
const settled = () => new Promise((resolve) => setImmediate(resolve));

it("a restore check closes saved People at once and can't end the next sign-in", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const shelf = open(db, secureSlots());
  const old = shelf.cache(scope);
  old.save(dallas, { view: before, at: 123 });
  const answer = Promise.withResolvers<Answer<SessionView>>();
  const ask = t.mock.fn((_token: string, _identity?: string) => answer.promise);
  const view = restorable();
  const app = appOwner(
    newProfile(scope.server, view),
    "old-token",
    shelf,
    undefined,
    ask,
  );
  t.after(app.unmount);
  await settled();
  app.draw();

  void app.onLost("signed_out");
  assert.deepEqual(ask.mock.calls[0]?.arguments, ["old-token", "before"]);
  assert.equal(shelf.cache(scope).read(dallas), null);
  app.draw();
  assert.deepEqual([app.screen, app.forgotten], [checking, 0]);

  await app.leave();
  app.draw();
  assert.equal(app.screen, "signed-out");
  await app.signIn(scope.server, { session: view, token: "new-token" });
  app.draw();
  const next = shelf.cache(scope);
  next.save(dallas, { view: fresh, at: 456 });

  answer.resolve(restored);
  await settled();
  old.save(dallas, { view: before, at: 789 });
  app.draw();
  assert.deepEqual([app.screen, app.forgotten], ["signed-in", 0]);
  assert.equal(next.read(dallas)?.at, 456);
});

for (const when of ["before", "during"] as const) {
  it(`a loss found ${when} a manual sign-out that fails still says Hum was restored`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const hold = Promise.withResolvers<void>();
    const answers = [
      Promise.withResolvers<Answer<SessionView>>(),
      Promise.withResolvers<Answer<SessionView>>(),
    ];
    let asked = 0;
    const app = appOwner(
      newProfile(scope.server, restorable()),
      "old-token",
      open(db, secureSlots()),
      () => hold.promise,
      () => {
        const answer = answers[asked++];
        assert.ok(answer);
        return answer.promise;
      },
    );
    t.after(app.unmount);
    await settled();
    app.draw();
    if (when === "before") void app.onLost("signed_out");
    const leaving = app.leave();
    if (when === "during") void app.onLost("signed_out");
    await settled();
    if (when === "before") {
      // Hum answers while the sign-out is still underway, then goes away.
      answers[0]?.resolve(restored);
      await settled();
      app.draw();
      assert.deepEqual([app.screen, app.forgotten], [checking, 0]);
      answers[1]?.resolve({ kind: "unreachable" });
    } else answers[0]?.resolve(restored);
    hold.reject(new Error("local sign-out failed"));
    await assert.rejects(leaving, /local sign-out failed/);
    await settled();
    app.draw();
    assert.deepEqual(
      [app.screen, app.ended, app.forgotten],
      ["session-ended", "restored", 1],
    );
  });
}

for (const during of ["a restore check", "a manual sign-out"] as const) {
  it(`a confirmed 401 closes open and saved People at once during ${during}`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const shelf = open(db, secureSlots());
    const cache = shelf.cache(scope);
    cache.save(dallas, { view: before, at: 123 });
    const push = Promise.withResolvers<void>();
    const check = Promise.withResolvers<Answer<SessionView>>();
    const app = appOwner(
      newProfile(scope.server, restorable()),
      "token",
      shelf,
      undefined,
      () => check.promise,
      () => push.promise,
    );
    t.after(app.unmount);
    await settled();
    app.draw();
    const memory = newPeopleMemory(cache);
    const requests: PromiseWithResolvers<Response>[] = [];
    const people = list(
      { platform: "android" },
      {
        props: { memory, onLost: app.onLost },
        api: peopleApi(scope.server, "token", {
          fetch: () => {
            const request = Promise.withResolvers<Response>();
            requests.push(request);
            return request.promise;
          },
        }),
      },
    );
    app.openPeople(people);
    assert.match(await app.people(), /Kai Moss/);
    await people.show({ connection: "offline" });
    await people.show({ connection: "online" });
    const [refusal, late] = requests;
    assert.ok(refusal && late);

    const leaving = during === "a manual sign-out" ? app.leave() : null;
    refusal.resolve(Response.json({ error: "signed_out" }, { status: 401 }));
    await settled();
    app.draw();
    assert.equal(app.screen, leaving ? "blank" : checking);
    assert.doesNotMatch(await app.people(), /Kai Moss/);
    assert.equal(shelf.cache(scope).read(dallas), null);

    // An answer already on its way reopens neither the memory nor the disk.
    late.resolve(Response.json(before));
    await settled();
    cache.save(dallas, { view: before, at: 789 });
    assert.equal(memory.site(dallas).read(), null);
    assert.equal(shelf.cache(scope).read(dallas), null);
    assert.equal(app.forgotten, 0);

    push.resolve();
    await leaving;
    check.resolve(restored);
    await settled();
    app.draw();
    assert.deepEqual(
      [app.screen, app.ended, app.forgotten],
      leaving
        ? ["signed-out", "signed_out", 0]
        : ["session-ended", "restored", 1],
    );
  });
}

for (const first of ["the check", "the restore"] as const) {
  it(`a known restore beats an unanswered check when ${first} comes first`, async (t) => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    const check = Promise.withResolvers<Answer<SessionView>>();
    const ask = t.mock.fn(() => check.promise);
    const app = appOwner(
      newProfile(scope.server, restorable()),
      "token",
      open(db, secureSlots()),
      undefined,
      ask,
    );
    t.after(app.unmount);
    await settled();
    app.draw();
    void app.onLost("signed_out");
    void app.onLost("session_ended");
    if (first === "the check") {
      check.resolve({ kind: "unreachable" });
      queueMicrotask(() => void app.onLost("restored"));
    } else {
      void app.onLost("restored");
      check.resolve({ kind: "unreachable" });
    }
    await settled();
    app.draw();
    assert.deepEqual(
      [app.screen, app.ended, app.forgotten],
      ["session-ended", "restored", 1],
    );
    assert.equal(ask.mock.callCount(), 1);
  });
}

it("a failed sign-out still settles on the check that was already running", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const check = Promise.withResolvers<Answer<SessionView>>();
  const ask = t.mock.fn(() => check.promise);
  const app = appOwner(
    newProfile(scope.server, restorable()),
    "token",
    open(db, secureSlots()),
    async () => {
      throw new Error("local sign-out failed");
    },
    ask,
  );
  t.after(app.unmount);
  await settled();
  app.draw();
  void app.onLost("session_ended");
  await assert.rejects(app.leave(), /local sign-out failed/);
  app.draw();
  assert.deepEqual([app.screen, app.forgotten], [checking, 0]);
  check.resolve({ kind: "unreachable" });
  await settled();
  app.draw();
  assert.deepEqual(
    [app.screen, app.ended, app.forgotten, ask.mock.callCount()],
    ["session-ended", "session_ended", 1, 1],
  );
});

it("a known restore ends the session without waiting for the check", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const check = Promise.withResolvers<Answer<SessionView>>();
  const app = appOwner(
    newProfile(scope.server, restorable()),
    "token",
    open(db, secureSlots()),
    undefined,
    () => check.promise,
  );
  t.after(app.unmount);
  await settled();
  app.draw();
  void app.onLost("signed_out");
  void app.onLost("restored");
  await settled();
  app.draw();
  const ended = ["session-ended", "restored", 1];
  assert.deepEqual([app.screen, app.ended, app.forgotten], ended);
  check.resolve({ kind: "unreachable" });
  await settled();
  app.draw();
  assert.deepEqual([app.screen, app.ended, app.forgotten], ended);
});

it("a sign-out that fails after an unanswered check asks Hum again", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const hold = Promise.withResolvers<void>();
  const answers: Answer<SessionView>[] = [{ kind: "unreachable" }, restored];
  const app = appOwner(
    newProfile(scope.server, restorable()),
    "token",
    open(db, secureSlots()),
    () => hold.promise,
    async () => {
      const answer = answers.shift();
      assert.ok(answer);
      return answer;
    },
  );
  t.after(app.unmount);
  await settled();
  app.draw();
  void app.onLost("signed_out");
  const leaving = app.leave();
  await settled();
  assert.equal(answers.length, 1);
  hold.reject(new Error("local sign-out failed"));
  await assert.rejects(leaving, /local sign-out failed/);
  await settled();
  app.draw();
  assert.deepEqual(
    [app.screen, app.ended, app.forgotten],
    ["session-ended", "restored", 1],
  );
});

type SessionProps = {
  token: string;
  onLost: (error: SessionLoss | "restored") => void;
};

/** A hook's function in SignedIn.tsx, as it ships: the one that calls `inside`. */
function signedInHook(
  hook: "useEffect" | "useLayoutEffect" | "useMemo" | "useState",
  inside: string,
  names: Record<string, unknown>,
) {
  const tree = ts.createSourceFile(
    "SignedIn.tsx",
    readFileSync(new URL("../src/SignedIn.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const find = (node: ts.Node): string | undefined =>
    ts.isCallExpression(node) &&
    node.expression.getText() === hook &&
    node.arguments[0]?.getText().includes(`${inside}(`)
      ? node.arguments[0].getText()
      : ts.forEachChild(node, find);
  const source = find(tree);
  assert.ok(source, `SignedIn.tsx has no ${hook} that calls ${inside}`);
  const { outputText } = ts.transpileModule(`(${source})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  const js = outputText.replace(/^"use strict";/, "").trim();
  return new Function(...Object.keys(names), `return ${js}`)(
    ...Object.values(names),
  );
}

/** SignedIn's sync and session check, running. `answer` is Hum's reply to the check it makes at boot. */
function signedInSession(standIns: Record<string, unknown> = {}) {
  const answer = Promise.withResolvers<Answer<SessionView>>();
  const nothing = () => {};
  const emptied = { clear: nothing, clearAll: nothing };
  let lane!: (error: SessionLoss | "restored" | "guest_access_ended") => void;
  let transport!: Transport;
  const start = (
    token: string,
    callbacks: { current: Pick<SessionProps, "onLost"> },
  ) => {
    const names = {
      ...sessionLoss,
      server: scope.server,
      personId: scope.personId,
      token,
      via: "boot",
      syncIdentity: "before",
      callbacks,
      authApi: () => ({ session: () => answer.promise }),
      openPhoneStore: () => ({ close: nothing }),
      store: { current: null },
      offlineAtEdit: { current: false },
      humReplies: { subscribe: () => nothing },
      trackWholeSites,
      setWholeSites: nothing,
      setStoreStatus: nothing,
      pendingOf: () => 0,
      pictureKeeper: () => nothing,
      documentKeeper: () => ({ refresh: nothing, stop: nothing }),
      refreshKeptDocuments: { current: nothing },
      credentialFetch: nothing,
      devBuild: false,
      httpTransport: () => ({}),
      onCursorRefused: (transport: object) => transport,
      phoneSummaries: emptied,
      firstWeekNow: { current: null },
      pulledFrom,
      resumeRequestSends: () => ({ stop: nothing }),
      requesterReportApi: () => ({ send: nothing }),
      reportSends: { current: null },
      syncLane: (options: { onLost: typeof lane; transport: Transport }) => {
        lane = options.onLost;
        transport = options.transport;
        return { sync: nothing, retire: nothing, serverAnswered: nothing };
      },
      readPart: nothing,
      deleteFile: nothing,
      linkUp: { current: true },
      lane: { current: null },
      AppState: { addEventListener: () => ({ remove: nothing }) },
      nextCheck: () => "done",
      refresh: { current: nothing },
      askAgain: { current: nothing },
      auditMemory: emptied,
      assetFitCache: emptied,
      assetTypeFitCache: emptied,
      recentChoices: { current: emptied },
      ...standIns,
    };
    return signedInHook("useEffect", "syncLane", names)() as () => void;
  };
  return {
    answer,
    start,
    lane: (error: Parameters<typeof lane>[0]) => lane(error),
    /** What SignedIn gives its sync lane to reach Hum with. */
    transport: () => transport,
  };
}

const guestEnd = { guest_access_ended: "end_date" } as const;
const guestRefused: Answer<SessionView> = {
  kind: "refused",
  error: { error: "guest_access_ended", reason: "end_date" },
};
/** A guest signed in as the phone starts, with SignedIn's own session check. */
async function guestApp(t: TestContext, platform?: "ios" | "android") {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const [site] = session("Admin").sites;
  assert.ok(site);
  const view: SessionView = {
    ...restorable(),
    sites: [site],
    guest: { site_id: site.id, ends_on: "2026-12-28" },
  };
  const shelf = open(db, secureSlots());
  const fallback = Promise.withResolvers<Answer<SessionView>>();
  const hold = Promise.withResolvers<void>();
  const own = signedInSession();
  const app = appOwner(
    newProfile(scope.server, view),
    "guest-token",
    shelf,
    () => hold.promise,
    () => fallback.promise,
    undefined,
    ({ token, onLost }) =>
      token === "guest-token"
        ? own.start(token, { current: { onLost } })
        : () => {},
    platform,
  );
  t.after(app.unmount);
  await settled();
  app.draw();
  return {
    app,
    view,
    shelf,
    fallback,
    hold,
    own,
    async shown() {
      await settled();
      app.draw();
      await settled();
      const { screen, ended, guest, handoffs, forgotten } = app;
      return { screen, ended, guest, handoffs, forgotten };
    },
  };
}
const keptForReview = {
  screen: "session-ended",
  ended: null,
  guest: "end_date",
  handoffs: ["guest-token"],
  forgotten: 1,
};
const backFromExport = {
  screen: "session-ended",
  ended: "restored",
  guest: undefined,
  handoffs: [],
  forgotten: 1,
};

for (const platform of ["ios", "android"] as const)
  for (const [name, reply, ended] of [
    ["a guest end", guestRefused, keptForReview],
    ["a restore", restored, backFromExport],
    [
      "no answer",
      { kind: "unreachable" },
      { ...backFromExport, ended: "session_ended" },
    ],
  ] as const)
    it(`${platform} says it is checking the sign-in until ${name} settles it`, async (t) => {
      const { app, fallback, shown } = await guestApp(t, platform);
      void app.onLost("session_ended");
      assert.equal((await shown()).screen, checking);

      // One busy status, inside the provider the signed-in screens took away.
      // The mark is drawn but is no stop: VoiceOver's focus stayed on it.
      const { tile } = humMarkTiles.auth[platform];
      assert.ok(app.parts.some((part) => styleOf(part).width === tile));
      const [status, ...more] = app.parts.filter(
        ({ props }) => props.accessible || props.accessibilityLabel,
      );
      assert.ok(status);
      assert.deepEqual(more, []);
      assert.equal(status.props.accessible, true);
      assert.equal(status.props.accessibilityLabel, checking);
      assert.deepEqual(status.props.accessibilityState, { busy: true });
      assert.match(status.path, /ShellProvider/);
      // Nothing to press while there is nothing the person can do.
      assert.ok(app.parts.every(({ props }) => !props.onPress));

      // TalkBack focuses the only stop and reads it. A live region on it, or
      // around it, made TalkBack say the same words again.
      assert.ok(app.parts.every(({ props }) => !props.accessibilityLiveRegion));
      // VoiceOver doesn't move there by itself, so Hum asks it to.
      const spoken = platform === "ios" ? 1 : 0;
      assert.equal(app.focused.length, spoken);
      void app.onLost("signed_out");
      assert.equal((await shown()).screen, checking);
      assert.equal(app.focused.length, spoken);

      fallback.resolve(reply);
      assert.deepEqual(await shown(), ended);
    });

type GuestRun = Awaited<ReturnType<typeof guestApp>>;
for (const [name, run] of Object.entries<(on: GuestRun) => void>({
  "a guest end alone": ({ app }) => {
    void app.onLost(guestEnd);
  },
  "a guest end, then a plain 401": ({ app }) => {
    void app.onLost(guestEnd);
    void app.onLost("session_ended");
  },
  "a plain 401, then a guest end": ({ app }) => {
    void app.onLost("session_ended");
    void app.onLost(guestEnd);
  },
  "a plain 401 that Hum explains when asked again": ({ app, fallback }) => {
    void app.onLost("signed_out");
    fallback.resolve(guestRefused);
  },
  "a plain 401 that SignedIn's own check explains after it closed": ({
    app,
    own,
  }) => {
    own.lane("guest_access_ended");
    void app.onLost("signed_out");
    app.draw();
    assert.equal(app.screen, checking);
    own.answer.resolve(guestRefused);
  },
  "SignedIn's own check, with the screen still open": ({ own }) => {
    own.answer.resolve(guestRefused);
  },
}))
  it(`an ended guest's queued work goes to review once after ${name}`, async (t) => {
    const on = await guestApp(t);
    const { onLost } = on.app;
    run(on);
    assert.deepEqual(await on.shown(), keptForReview);
    // Whatever arrives once the session is settled changes nothing.
    on.own.answer.resolve(guestRefused);
    on.fallback.resolve(restored);
    void onLost(guestEnd);
    void onLost("restored");
    assert.deepEqual(await on.shown(), keptForReview);
  });

for (const [name, losses, expected] of [
  ["a guest end first", [guestEnd, "session_ended"], keptForReview],
  ["a guest end last", ["session_ended", guestEnd], keptForReview],
  ["a restore first", ["restored", guestEnd], backFromExport],
  ["a restore last", [guestEnd, "restored"], backFromExport],
] as const)
  for (const succeeds of [true, false])
    it(`a manual sign-out that ${succeeds ? "succeeds" : "fails"} during ${name}`, async (t) => {
      const { app, hold, shown } = await guestApp(t);
      const leaving = app.leave();
      for (const loss of losses) void app.onLost(loss);
      const { screen, handoffs } = await shown();
      assert.deepEqual([screen, handoffs], ["blank", []]);
      if (succeeds) {
        hold.resolve();
        await leaving;
      } else {
        hold.reject(new Error("local sign-out failed"));
        await assert.rejects(leaving, /local sign-out failed/);
      }
      assert.deepEqual(
        await shown(),
        succeeds
          ? {
              screen: "signed-out",
              ended: "signed_out",
              guest: undefined,
              handoffs: [],
              forgotten: 0,
            }
          : expected,
      );
    });

it("a failed manual sign-out asks why, and keeps an ended guest's work for review", async (t) => {
  const { app, fallback, hold, shown } = await guestApp(t);
  const leaving = app.leave();
  void app.onLost("signed_out");
  hold.reject(new Error("local sign-out failed"));
  await assert.rejects(leaving, /local sign-out failed/);
  assert.equal((await shown()).screen, checking);
  fallback.resolve(guestRefused);
  assert.deepEqual(await shown(), keptForReview);
});

it("a restored Hum gets no hand-over from a guest whose session it doesn't hold", async (t) => {
  const { app, fallback, shown } = await guestApp(t);
  void app.onLost("session_ended");
  fallback.resolve(restored);
  assert.deepEqual(await shown(), backFromExport);
});

for (const [name, reply] of [
  ["guest end", guestRefused],
  ["restore", restored],
] as const)
  it(`a ${name} from the old session's check leaves the same person's next sign-in alone`, async (t) => {
    const { app, view, shelf, fallback, hold, own, shown } = await guestApp(t);
    void app.onLost("signed_out");
    hold.resolve();
    await app.leave();
    app.draw();
    await app.signIn(scope.server, { session: view, token: "new-token" });
    app.draw();
    const cache = shelf.cache(scope);
    cache.save(dallas, { view: fresh, at: 456 });
    own.answer.resolve(reply);
    fallback.resolve(reply);
    const { screen, handoffs, forgotten } = await shown();
    assert.deepEqual([screen, handoffs, forgotten], ["signed-in", [], 0]);
    assert.equal(cache.read(dallas)?.at, 456);
  });

for (const closed of [true, false])
  it(`SignedIn's check reports to the session that asked, ${closed ? "closed" : "open"}`, async () => {
    const told: string[] = [];
    const callbacks = { current: { onLost: () => void told.push("asked") } };
    const { answer, start } = signedInSession();
    const stop = start("old-token", callbacks);
    callbacks.current = { onLost: () => void told.push("next") };
    if (closed) stop();
    answer.resolve(restored);
    await settled();
    assert.deepEqual(told, ["asked"]);
  });

it("SignedIn's sync names its install, and a refused cursor forgets this person's AI lines", async () => {
  const cleared: string[][] = [];
  const identities: (string | null)[] = [];
  let pulls = 0;
  const replies = [
    Response.json({ sites: [], pages: [] }),
    Response.json(
      { error: "cursor_refused", sites: [dallas] },
      { status: 400 },
    ),
  ];
  const session = signedInSession({
    httpTransport,
    onCursorRefused,
    TransportError,
    resetApprovals: { current: null },
    phoneSummaries: { clear: (...who: string[]) => cleared.push(who) },
    firstWeekNow: { current: { pulled: () => pulls++ } },
    credentialFetch: () => async (_: string, init: RequestInit) => {
      identities.push(new Headers(init.headers).get(SYNC_IDENTITY_HEADER));
      return replies.shift();
    },
  });
  const stop = session.start("token", { current: { onLost: () => {} } });
  await session.transport().pull({ cursors: {} });
  assert.deepEqual(cleared, []);
  await assert.rejects(session.transport().pull({ cursors: {} }));
  assert.deepEqual(cleared, [[scope.server, scope.personId]]);
  assert.deepEqual(identities, ["before", "before"]);
  assert.equal(pulls, 1, "the first week hears only of what came");
  stop();
});

it("one sync tells approvals which sites are whole, the first week that it ended well and the similar fixes sheet how its own try went (#1520, #1524, #1756)", async (t) => {
  const db = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => db.close());
  db.beginSession("before");
  assert.ok(addLocation(db, dallas, "Line 3", null).ok);
  let refuses = true;
  const sent: string[] = [];
  const held: (() => void)[] = [];
  const told: string[] = [];
  const lane = { current: null };
  const session = signedInSession({
    lane,
    syncLane,
    httpTransport,
    onCursorRefused,
    TransportError,
    openPhoneStore: () => db,
    resetApprovals: { current: null },
    resumeRequestSends: () => ({ stop() {}, afterSync: async () => {} }),
    setWholeSites: (sites: string[]) => told.push(`whole: ${sites}`),
    firstWeekNow: {
      current: { pulled() {}, synced: () => told.push("first week") },
    },
    setSyncStatus: () => {},
    setRevision: () => {},
    credentialFetch: () => async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      sent.push(path);
      await new Promise<void>((go) => held.push(go));
      if (path === "/api/sync/pull")
        return Response.json({
          sites: [dallas],
          pages: [{ site_id: dallas, rows: [], cursor: "1", more: false }],
        });
      if (refuses)
        return Response.json({ error: "unavailable" }, { status: 409 });
      const { changes } = JSON.parse(String(init.body)) as PushRequest;
      return Response.json({
        receipts: changes.map(({ change_id, fields }) => ({
          change_id,
          outcome: "applied",
          record_version: 1,
          field_versions: Object.fromEntries(
            Object.keys(fields).map((field) => [field, 1]),
          ),
          conflicts: [],
        })),
      });
    },
  });
  const answer = async () => {
    for (const go of held.splice(0)) go();
    await settled();
    // The clock is a stand-in in this file; the sheet waits one turn of it.
    mock.timers.tick(1);
    await settled();
  };
  const sync = signedInHook("useState", "fixSync", { fixSync, lane })();
  const attempt = () =>
    sync(new AbortController().signal, "try-again", () =>
      told.push("refused"),
    ).then((ok: boolean | null) => told.push(`sheet: ${ok}`));

  // The phone's own first sync is still out when the sheet asks for one.
  const stop = session.start("token", {
    current: {
      onLost: () => assert.fail("lost"),
      onProfile: () => {},
    } as never,
  });
  t.after(stop);
  await settled();
  void attempt();
  await answer();
  assert.deepEqual(told, ["whole: "], "that refusal isn't the sheet's");
  await answer();
  assert.deepEqual(told.splice(0), ["whole: ", "refused", "sheet: false"]);
  assert.deepEqual(sent.splice(0), ["/api/sync/push", "/api/sync/push"]);

  refuses = false;
  void attempt();
  await settled();
  await answer();
  assert.deepEqual(told, [], "nothing is whole before the download");
  await answer();
  assert.deepEqual(told, [`whole: ${dallas}`, "first week", "sheet: true"]);
});

it("keeps AI lines only for the roles they were read under (#1520)", () => {
  const files = new Map<string, Map<string, string>>();
  const phoneSummaries = summaryShelf((name) => {
    const file = files.get(name) ?? new Map<string, string>();
    files.set(name, file);
    return {
      getItemSync: (key) => file.get(key) ?? null,
      setItemSync: (key, value) => void file.set(key, value),
      clearSync: () => file.clear(),
    };
  });
  const source = readFileSync(
    new URL("../src/SignedIn.tsx", import.meta.url),
    "utf8",
  );
  const [, access] = /const similarAccess = ([^;]+);/.exec(source) ?? [];
  assert.ok(access);
  const lines = (held: string[], guest = false) =>
    signedInHook("useMemo", "summaryApi", {
      ...scope,
      token: "token",
      siteId: dallas,
      similarAccess: new Function("guest", "held", `return ${access}`)(
        guest,
        held,
      ),
      summaryApi,
      phoneSummaries,
    })().open() as KeptSummaries;
  const kept = {
    id: "w-1",
    text: "The same roller failed twice.",
    written_at: "2026-12-20T08:00:00.000Z",
    fetched_at: "2026-12-20T08:01:00.000Z",
    copy: "[]",
  };
  lines(["Supervisor", "Technician"]).save(kept);
  assert.deepEqual(
    lines(["Supervisor", "Technician"]).read("w-1", "[]"),
    kept,
    "there with no signal",
  );
  assert.equal(lines(["Technician"]).read("w-1", "[]"), null);
  assert.equal(lines([], true).read("w-1", "[]"), null);
  assert.equal(lines([]).read("w-1", "[]"), null);
  lines([]).save(kept);
  assert.equal(lines([], true).read("w-1", "[]"), null, "now a guest");
});

it("starts Cost afresh at each site, with none of the last one's choices", async () => {
  const asked: string[] = [];
  const nothing = () => ({});
  const storeAt = (siteId: string) =>
    (
      signedInHook("useMemo", "costStore", {
        callbacks: { current: { onLost: nothing } },
        server: scope.server,
        token: "token",
        personId: scope.personId,
        siteId,
        backlogFor: "all",
        costReportApi: (_server: string, _token: string, site: string) => ({
          read: async (dates: string) => {
            asked.push(`${site}?${dates}`);
            return { kind: "unreachable" };
          },
        }),
        costStore,
        ...Object.fromEntries(
          [
            "backlogViewsApi",
            "complianceViewsApi",
            "combinedReportSource",
            "customReportApi",
            "customReportStore",
            "exportStore",
            "homePinsApi",
            "newDeviceId",
            "overviewApi",
            "overviewStore",
            "phoneArrangement",
            "reportLibraryApi",
            "shareReportCsv",
          ].map((name) => [name, nothing]),
        ),
      })() as { cost: CostStore }
    ).cost;
  const first = storeAt(dallas);
  first.choose({
    asset: "a-1",
    location: "l-1",
    view: "change",
    open: { by: "asset", key: "a-1" },
  });
  first.scroll.page.current = 400;
  const next = storeAt("another-site");
  assert.deepEqual(next.place(), openingCostPlace);
  assert.equal(next.scroll.page.current, 0);
  assert.equal(next.state().shown, null);
  await next.load();
  assert.match(asked.at(-1) ?? "", /^another-site\?/);
  // The site is one of the things the stores are made again for.
  assert.match(
    readFileSync(new URL("../src/SignedIn.tsx", import.meta.url), "utf8"),
    /cost: costStore\(\{[\s\S]{0,400}?\n {2}\}, \[[^\]]*\bsiteId\b[^\]]*\]\);/,
  );
});

it("tells Cost what this phone last synced about labour cost, as it changes", () => {
  const rows: object[] = [];
  const look = (held: string[], over: object = {}) => {
    const labour = signedInHook("useMemo", "labourSeen", {
      labourSeen,
      revision: 0,
      ready: true,
      siteId: dallas,
      store: { current: { confirmedRecords: () => rows } },
      held,
      wholeSites: [dallas],
      ...over,
    })();
    let told: unknown = "nothing";
    signedInHook("useLayoutEffect", "setLabour", {
      reportsOverview: {
        cost: { setLabour: (seen: unknown) => (told = seen) },
      },
      labour,
    })();
    return told;
  };
  const supervisor = ["Supervisor"];
  assert.equal(look(supervisor, { wholeSites: [] }), null);
  assert.equal(look(supervisor, { ready: false }), null);
  rows.push({ site_id: dallas, version: 4, data: { labour_cost_open: true } });
  assert.deepEqual(look(supervisor), { cost: true, version: 4 });
  rows[0] = { site_id: dallas, version: 5, data: { labour_cost_open: false } };
  assert.deepEqual(look(supervisor), { cost: false, version: 5 });
  assert.deepEqual(look(["Manager"]), { cost: true, version: 0 });
});

for (const [hook, made] of [
  ["useMemo", "complianceStore"],
  ["useMemo", "backlogStore"],
  ["useMemo", "backlogChangeStore"],
  ["useMemo", "overviewStore"],
  ["useMemo", "exportStore"],
  ["useMemo", "customReportStore"],
  ["useMemo", "costStore"],
  ["useEffect", "watchAwayExport"],
] as const)
  it(`${made} reports a lost session to the one it was made for`, () => {
    const told: string[] = [];
    const callbacks = { current: { onLost: () => void told.push("asked") } };
    const nothing = () => ({});
    let lose: (() => void) | undefined;
    signedInHook(hook, made, {
      callbacks,
      server: scope.server,
      token: "old-token",
      personId: scope.personId,
      siteId: dallas,
      backlogFor: "all",
      connection: "online",
      onTrail: false,
      awayExport: { siteId: dallas },
      mayFollowAway: true,
      phoneCompliance: { cache: nothing },
      newDeviceId: nothing,
      shareReportCsv: nothing,
      ...Object.fromEntries(
        [
          "auditApi",
          "costReportApi",
          "costStore",
          "backlogApi",
          "backlogViewsApi",
          "combinedReportSource",
          "complianceApi",
          "complianceViewsApi",
          "customReportApi",
          "customReportStore",
          "exportStore",
          "homePinsApi",
          "overviewApi",
          "overviewStore",
          "phoneArrangement",
          "reportLibraryApi",
        ].map((name) => [name, nothing]),
      ),
      [made]: (...given: { onLost?: () => void; lost?: () => void }[]) => {
        const options = given.at(-1);
        lose = options?.onLost ?? options?.lost;
      },
    })();
    callbacks.current = { onLost: () => void told.push("next") };
    assert.ok(lose);
    lose();
    assert.deepEqual(told, ["asked"]);
  });
