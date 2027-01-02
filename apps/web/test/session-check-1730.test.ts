import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, it } from "node:test";
import { type CostAccess, SESSION_CHECK_MS } from "@hum/session";
import { watchLabour } from "../src/labour-open.ts";
import { mount, unmountAll } from "./drive-component.ts";

// Vite finds a `.tsx` named without its ending, and Node doesn't.
registerHooks({
  resolve: (specifier, context, next) =>
    /^\.\.?\/.*\/?[A-Z]\w+$/.test(specifier)
      ? next(`${specifier}.tsx`, context)
      : next(specifier, context),
});
const { AuthApp } = await import("../src/auth/AuthApp.tsx");

// What a signed-in tab asks by itself, and when (#1730).

const SITE = "0c000000-0000-4000-8000-000000000001";
const VIEW = {
  person: {
    id: "0d000000-0000-4000-8000-000000000001",
    name: "Example Supervisor",
    email: "supervisor@example.test",
  },
  organisation: {
    id: "0e000000-0000-4000-8000-000000000001",
    name: "Example Works",
    units: "us",
  },
  company_role: null,
  sites: [
    {
      time_zone: "America/Chicago",
      currency: "USD",
      id: SITE,
      name: "Example Plant",
      code: "EP1",
      roles: ["Supervisor"],
    },
  ],
};
const globals = ["window", "document", "navigator"] as const;
const was = globals.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);
const fetched = globalThis.fetch;
let asked: { url: string; labour: string | null }[] = [];
let labour: string | null = null;
let page: EventTarget & { hidden: boolean };
let online = true;

beforeEach(() => {
  asked = [];
  labour = "cost";
  online = true;
  page = Object.assign(new EventTarget(), { hidden: false });
  const screen = Object.assign(new EventTarget(), {
    location: { pathname: "/", search: "", href: "http://hum.test/" },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  const given = {
    window: screen,
    document: page,
    navigator: {
      language: "en-US",
      get onLine() {
        return online;
      },
    },
  };
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: given[name],
    });
  globalThis.fetch = (async (url: string) => {
    const path = String(url);
    asked.push({ url: path, labour });
    if (path.startsWith("/api/session/status"))
      return new Response(null, {
        status: 204,
        headers:
          labour && path.includes("site=") ? { "x-hum-labour": labour } : {},
      });
    if (path === "/api/setup") return Response.json(SETUP);
    if (path === "/api/session") return Response.json(VIEW);
    return Response.json({ error: "not_found" }, { status: 404 });
  }) as typeof fetch;
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = fetched;
  globals.forEach((name, i) => {
    const old = was[i];
    if (old) Object.defineProperty(globalThis, name, old);
    else Reflect.deleteProperty(globalThis, name);
  });
});
const SETUP = { state: "ready" };

it("asks by itself about the site whose Cost page is on screen, and nowhere else", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const tab = mount(AuthApp as never, {});
  const settle = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise<void>((done) => setImmediate(done));
      tab.tree();
    }
  };
  const tick = async () => {
    asked = [];
    t.mock.timers.tick(SESSION_CHECK_MS);
    await settle();
    return asked.map(({ url }) => url);
  };
  await settle();
  assert.ok(
    asked.some(({ url }) => url === "/api/session/status"),
    JSON.stringify(asked),
  );
  assert.deepEqual(await tick(), ["/api/session/status"]);

  const heard: CostAccess[] = [];
  const stop = watchLabour({ siteId: SITE, hear: (said) => heard.push(said) });
  assert.deepEqual(await tick(), [`/api/session/status?site=${SITE}`]);
  labour = "none";
  assert.deepEqual(await tick(), [`/api/session/status?site=${SITE}`]);
  assert.deepEqual(heard, [
    { labour: "cost", stamp: null },
    { labour: "none", stamp: null },
  ]);
  labour = "refused";
  await tick();
  assert.equal(heard.pop(), "refused", "and that they can't have Cost");

  page.hidden = true;
  assert.deepEqual(await tick(), [], "not from a hidden tab");
  page.hidden = false;
  online = false;
  assert.deepEqual(await tick(), [], "not offline");
  online = true;
  labour = null;
  await tick();
  assert.equal(heard.length, 2, "an older server says nothing");
  stop();
  assert.deepEqual(await tick(), ["/api/session/status"]);
});
