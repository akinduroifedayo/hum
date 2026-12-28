import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentRow, PersonRow } from "@hum/session";
import { filterAgents } from "../src/agents-model.ts";
import type { Result } from "../src/api-call.ts";
import {
  createOffSinceApi,
  type OffSince,
} from "../src/off-since-restore-api.ts";
import {
  agentOff,
  isRestoreFilter,
  landingOn,
  marksOf,
  personOff,
  restoreFilters,
  restoreMadeReadOnly,
} from "../src/off-since-restore-model.ts";
import { createOffSinceWatch } from "../src/off-since-restore-watch.ts";
import { filterPeople, NO_FILTER } from "../src/people-model.ts";

// What a restore left switched off at the open site (#1487): the answer Hum
// gives, when the browser asks for it, and what each list makes of it.
// Invented people, agents, servers and times.

const MAIL = {
  host: "mail.example.test",
  port: 587,
  security: "starttls",
  username: "mill",
  from_name: "Mill",
  from_address: "mill@example.test",
} as const;
const AI = {
  mode: "own_key",
  provider: { id: "sample", label: "Sample AI" },
} as const;
const off = (over: Partial<OffSince> = {}): OffSince => ({
  since: "2026-12-24T23:30:00Z",
  agents: [],
  invitations: [],
  passwords: [],
  mail: null,
  ai: null,
  ...over,
});

describe("the answer about one site", () => {
  const read = (body: unknown, status = 200) =>
    createOffSinceApi(async () => Response.json(body, { status })).read(
      "site 1",
    );

  it("asks about that site only", async () => {
    const asked: unknown[] = [];
    await createOffSinceApi(async (path, init) => {
      asked.push([init?.method, path]);
      return Response.json({ off: null });
    }).read("site 1");
    assert.deepEqual(asked, [["GET", "/api/sites/site%201/off-since-restore"]]);
  });

  it("takes what is off, or nothing", async () => {
    const full = off({ agents: ["a"], mail: MAIL, ai: AI });
    assert.deepEqual(await read({ off: full }), { ok: true, value: full });
    assert.deepEqual(await read({ off: null }), { ok: true, value: null });
  });

  it("keeps nothing Hum didn't promise to send", async () => {
    const answer = await read({
      off: off({ mail: { ...MAIL, password: "synthetic" } as never }),
    });
    assert.ok(answer.ok);
    assert.deepEqual(answer.value?.mail, MAIL);
  });

  it("refuses one it can't trust", async () => {
    const { since: _, ...undated } = off();
    for (const bad of [
      {},
      { off: undated },
      { off: off({ since: "soon" }) },
      { off: off({ agents: [1] as never }) },
      { off: off({ passwords: "p" as never }) },
      { off: off({ mail: { ...MAIL, security: "ssl" } as never }) },
      { off: off({ mail: { ...MAIL, port: "587" } as never }) },
      { off: off({ ai: { ...AI, mode: "off" } as never }) },
      { off: off({ ai: { mode: "local" } as never }) },
    ])
      assert.deepEqual(
        await read(bad),
        { ok: false, error: { error: "server_error", status: 200 } },
        JSON.stringify(bad),
      );
  });
});

type Answer = Result<OffSince | null, never>;

/** One browser whose requests wait until the test answers them. */
function browser() {
  const asked: string[] = [];
  const told: string[] = [];
  const waiting: ((answer: Answer) => void)[] = [];
  const watch = createOffSinceWatch({
    api: {
      read: (siteId) => {
        asked.push(siteId);
        return new Promise((resolve) => waiting.push(resolve));
      },
    },
    tell: {
      signedOut: () => told.push("signed out"),
      refused: () => told.push("refused"),
    },
  });
  const land = async (answer: Answer, which = 0) => {
    waiting.splice(which, 1)[0]?.(answer);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    watch,
    asked,
    told,
    land,
    gives: (value: OffSince | null, which = 0) =>
      land({ ok: true, value }, which),
    fails: (status: number) =>
      land({ ok: false, error: { error: "server_error", status } }),
    loses: () => land({ ok: false, error: { error: "no_connection" } }),
    open: (screen: string | null, siteId: string | null = "one") =>
      watch.set({ siteId, screen, online: true }),
    shows: () => watch.snapshot().off,
  };
}

describe("when the browser asks about a site", () => {
  it("asks once as each of the four screens opens", async () => {
    const { open, asked, gives } = browser();
    open(null);
    open("people");
    open("people");
    await gives(off());
    open("ai");
    assert.deepEqual(asked, ["one", "one"]);
  });

  it("asks nothing for someone who isn't Admin there", () => {
    const { open, asked } = browser();
    open("people", null);
    assert.deepEqual(asked, []);
  });

  it("asks once about a site no restore touched", async () => {
    const { open, asked, gives, watch } = browser();
    open("people");
    await gives(null);
    open("ai");
    watch.set({ visible: false });
    watch.set({ visible: true });
    open("ai", "two");
    await gives(null);
    open("people", "one");
    assert.deepEqual(asked, ["one", "two"]);
  });

  it("asks once when the tab comes back", async () => {
    const { open, asked, gives, watch } = browser();
    open("mail-service");
    await gives(off({ mail: MAIL }));
    watch.set({ visible: false });
    assert.equal(asked.length, 1);
    watch.set({ visible: true });
    assert.equal(asked.length, 2);
  });

  it("asks nothing as a tab comes back to another screen", async () => {
    const { open, asked, gives, watch } = browser();
    open("people");
    await gives(off());
    open(null);
    watch.set({ visible: false });
    watch.set({ visible: true });
    assert.equal(asked.length, 1);
  });

  it("waits for a connection", async () => {
    const { watch, asked } = browser();
    watch.set({ siteId: "one", screen: "ai", online: false });
    assert.deepEqual(asked, []);
    watch.set({ online: true });
    assert.deepEqual(asked, ["one"]);
  });

  it("takes a settled one off at once, and asks once more", async () => {
    const { open, asked, gives, shows, watch } = browser();
    open("people");
    await gives(off({ agents: ["a", "b"] }));
    watch.settled("agents", "a");
    assert.deepEqual(shows()?.agents, ["b"]);
    assert.equal(asked.length, 2);
    watch.settled("agents", "elsewhere");
    assert.equal(asked.length, 2);
  });

  it("drops an answer sent before something was settled", async () => {
    const { open, gives, shows, watch } = browser();
    open("mail-service");
    watch.settled("mail");
    await gives(off({ mail: MAIL }));
    assert.equal(shows(), null);
    await gives(off());
    assert.equal(shows()?.mail, null);
  });

  it("says while the answer for this screen is on its way", async () => {
    const { open, gives, watch } = browser();
    open("people");
    assert.equal(watch.snapshot().checking, true);
    await gives(off());
    assert.equal(watch.snapshot().checking, false);
  });
});

describe("the same settings read again", () => {
  it("stay the same object, so no form fills itself in twice", async () => {
    const { open, gives, shows } = browser();
    open("ai");
    await gives(off({ ai: { ...AI }, mail: { ...MAIL } }));
    const first = shows();
    open("mail-service");
    await gives(off({ ai: { ...AI }, mail: { ...MAIL, port: 25 } }));
    assert.equal(shows()?.ai, first?.ai);
    assert.equal(shows()?.mail?.port, 25);
  });
});

describe("an answer that never comes, or says no", () => {
  it("leaves the screens as they are when a first read fails", async () => {
    const { open, fails, shows, told, watch } = browser();
    open("people");
    await fails(500);
    assert.equal(shows(), null);
    assert.equal(watch.snapshot().checking, false);
    assert.deepEqual(told, []);
  });

  it("keeps the last answer when a later read fails", async () => {
    const { open, gives, fails, shows } = browser();
    open("people");
    await gives(off({ agents: ["a"] }));
    open("ai");
    await fails(503);
    assert.deepEqual(shows()?.agents, ["a"]);
  });

  for (const [status, says] of [
    [401, ["signed out"]],
    [403, ["refused"]],
    [404, []],
  ] as const)
    it(`forgets it on a ${status}`, async () => {
      const { open, gives, fails, shows, told } = browser();
      open("people");
      await gives(off({ agents: ["a"] }));
      open("ai");
      await fails(status);
      assert.equal(shows(), null);
      assert.deepEqual(told, says);
    });
});

describe("a connection that comes back", () => {
  it("fills in the mail settings after a first read that never reached Hum", async () => {
    let connected = false;
    let asked = 0;
    const watch = createOffSinceWatch({
      api: createOffSinceApi(async () => {
        asked++;
        if (!connected) throw new TypeError("Failed to fetch");
        return Response.json({ off: off({ mail: MAIL }) });
      }),
      tell: { signedOut: assert.fail, refused: assert.fail },
    });
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    watch.set({ siteId: "one", screen: "mail-service", online: true });
    watch.set({ online: false });
    await settle();
    assert.deepEqual(watch.snapshot(), {
      siteId: null,
      off: null,
      checking: false,
    });
    connected = true;
    watch.set({ online: true });
    await settle();
    assert.equal(asked, 2);
    assert.deepEqual(watch.snapshot(), {
      siteId: "one",
      off: off({ mail: MAIL }),
      checking: false,
    });
  });

  it("asks again when the read lost with it fails only afterwards", async () => {
    const { open, asked, loses, gives, shows, watch } = browser();
    open("mail-service");
    watch.set({ online: false });
    watch.set({ online: true });
    assert.equal(asked.length, 1, "never two at once");
    await loses();
    assert.equal(asked.length, 2);
    await gives(off({ mail: MAIL }));
    assert.deepEqual(shows()?.mail, MAIL);
  });

  // 200 is an answer cut off halfway; 502 is a proxy that can't reach Hum.
  for (const status of [200, 502])
    it(`asks again after a ${status} it couldn't use`, async () => {
      const { open, asked, fails, watch } = browser();
      open("people");
      watch.set({ online: false });
      await fails(status);
      watch.set({ online: true });
      assert.equal(asked.length, 2);
    });

  it("asks once each time, however often that fails", async () => {
    const { open, asked, loses, watch } = browser();
    open("ai");
    await loses();
    open("ai");
    assert.equal(asked.length, 1, "not while still connected");
    for (const count of [2, 3]) {
      watch.set({ online: false });
      watch.set({ online: true });
      assert.equal(asked.length, count);
      await loses();
      assert.equal(asked.length, count);
      assert.equal(watch.snapshot().checking, false);
    }
  });

  it("keeps the last answer until the new one, and the same settings", async () => {
    const { open, asked, gives, loses, shows, watch } = browser();
    open("mail-service");
    await gives(off({ mail: MAIL }));
    const first = shows();
    open("ai");
    watch.set({ online: false });
    await loses();
    assert.equal(shows(), first);
    watch.set({ online: true });
    assert.equal(shows(), first);
    await gives(off({ mail: { ...MAIL } }));
    assert.equal(shows()?.mail, first?.mail);
    assert.equal(asked.length, 3);
  });

  it("asks nothing more once a read was answered", async () => {
    const { open, asked, gives, watch } = browser();
    open("people");
    watch.set({ online: false });
    watch.set({ online: true });
    await gives(off());
    watch.set({ online: false });
    watch.set({ online: true });
    assert.equal(asked.length, 1);
  });

  for (const status of [401, 403, 404])
    it(`takes a ${status} for an answer`, async () => {
      const { open, asked, fails, told, watch } = browser();
      open("people");
      watch.set({ online: false });
      watch.set({ online: true });
      await fails(status);
      const says = [...told];
      watch.set({ online: false });
      watch.set({ online: true });
      assert.equal(asked.length, 1);
      assert.deepEqual(told, says);
    });

  it("asks nothing on a screen that settles none of it", async () => {
    const { open, asked, loses, watch } = browser();
    open("people");
    watch.set({ online: false });
    await loses();
    watch.set({ screen: null });
    watch.set({ online: true });
    assert.equal(asked.length, 1);
    open("people");
    assert.equal(asked.length, 2);
  });

  it("waits for a hidden tab to show, then asks once", async () => {
    const { open, asked, loses, gives, watch } = browser();
    open("people");
    watch.set({ online: false });
    await loses();
    watch.set({ visible: false });
    watch.set({ online: true });
    assert.equal(asked.length, 1);
    watch.set({ visible: true });
    assert.equal(asked.length, 2);
    await gives(off());
    assert.equal(asked.length, 2);
  });

  it("owes nothing to the site or role it left", async () => {
    const { open, asked, loses, gives, watch } = browser();
    open("people");
    watch.set({ online: false });
    watch.set({ siteId: "two" });
    await loses();
    watch.set({ online: true });
    assert.deepEqual(asked, ["one", "two"]);
    await gives(off());
    open("ai", "two");
    watch.set({ online: false });
    await loses();
    watch.set({ siteId: null });
    watch.set({ online: true });
    assert.deepEqual(asked, ["one", "two", "two"]);
  });

  it("owes nothing once everything is dropped", async () => {
    const { open, asked, loses, watch } = browser();
    open("people");
    watch.set({ online: false });
    await loses();
    watch.drop();
    watch.set({ online: true });
    assert.equal(asked.length, 1);
  });

  it("asks once about something settled meanwhile", async () => {
    const { open, asked, loses, gives, shows, watch } = browser();
    open("mail-service");
    watch.set({ online: false });
    watch.settled("mail");
    watch.set({ online: true });
    assert.equal(asked.length, 2);
    await loses();
    assert.equal(asked.length, 2, "the dropped read asks for nothing");
    await gives(off());
    assert.equal(shows()?.mail, null);
    assert.equal(asked.length, 2);
  });
});

describe("another site, another role", () => {
  it("drops one site's answer, and one still held, at the next", async () => {
    const { open, gives, shows, watch } = browser();
    open("mail-service");
    await gives(off({ mail: MAIL }));
    watch.set({ visible: false });
    watch.set({ visible: true });
    open("mail-service", "two");
    assert.equal(shows(), null);
    await gives(off({ mail: MAIL }));
    assert.equal(shows(), null);
    await gives(off({ agents: ["b"] }));
    assert.equal(watch.snapshot().siteId, "two");
    assert.deepEqual(shows()?.agents, ["b"]);
  });

  it("asks about the next site without waiting for the last", () => {
    const { open, asked } = browser();
    open("ai");
    open("ai", "two");
    assert.deepEqual(asked, ["one", "two"]);
  });

  it("drops everything with the role, a held answer too", async () => {
    const { open, gives, shows, watch, told } = browser();
    open("people");
    await gives(off({ passwords: ["p"] }));
    open("ai");
    open("ai", null);
    assert.equal(shows(), null);
    await gives(off({ passwords: ["p"] }));
    assert.equal(shows(), null);
    assert.equal(watch.snapshot().checking, false);
    assert.deepEqual(told, []);
  });

  it("forgets it when Hum refuses the list of all sites", async () => {
    const { open, gives, shows, watch } = browser();
    open("people");
    await gives(off({ agents: ["a"] }));
    open("ai");
    watch.drop();
    assert.equal(shows(), null);
    await gives(off({ agents: ["a"] }));
    assert.equal(shows(), null);
  });
});

const person = (id: string, over: Partial<PersonRow> = {}): PersonRow =>
  ({
    id,
    name: id,
    email: `${id}@example.test`,
    login: "staff",
    access: "invited",
    roles: ["Technician"],
    company_role: null,
    link: null,
    ...over,
  }) as PersonRow;
const agent = (id: string): AgentRow =>
  ({ id, name: id, acts_for: null, roles: [], company_role: null }) as never;

describe("what the lists make of it", () => {
  const marks = marksOf(
    off({
      agents: ["gauge"],
      invitations: ["ines", "gone"],
      passwords: ["rex", "back"],
    }),
    "Europe/Berlin",
  );
  const people = [
    person("ines"),
    person("rex"),
    person("new"),
    person("gone", { access: "ended" }),
    person("back", { access: "active" }),
  ];
  const shown = (access: Parameters<typeof filterPeople>[1]["access"]) =>
    filterPeople(people, { ...NO_FILTER, access }, marks).map((p) => p.id);

  it("dates it by the open site's day", () => {
    assert.equal(marks?.day, "25 Dec");
    assert.equal(marksOf(off(), "America/Chicago")?.day, "24 Dec");
    assert.equal(marksOf(null, "America/Chicago"), null);
  });

  it("marks who still has no link or password, and nobody else", () => {
    assert.deepEqual(
      people.map((p) => personOff(marks, p)),
      ["link", "password", null, null, null],
    );
    assert.equal(agentOff(marks, "gauge"), true);
    assert.equal(agentOff(marks, "new"), false);
    assert.equal(agentOff(null, "gauge"), false);
  });

  it("filters each list to them", () => {
    assert.deepEqual(shown("link_off"), ["ines"]);
    assert.deepEqual(shown("no_password"), ["rex"]);
    assert.deepEqual(
      filterAgents(
        [agent("gauge"), agent("new")],
        { ...NO_FILTER, access: "agent_off" },
        marks,
      ).map((a) => a.id),
      ["gauge"],
    );
  });

  it("counts someone without a password as that, not as invited", () => {
    assert.deepEqual(shown("invited"), ["ines", "new"]);
  });

  it("offers a filter only while something matches, or it is chosen", () => {
    const offers = (list: PersonRow[], chosen: "all" | "link_off" = "all") =>
      restoreFilters("people", list, marks, chosen).map((o) => o.value);
    assert.deepEqual(offers(people), ["link_off", "no_password"]);
    assert.deepEqual(offers([person("new")]), []);
    assert.deepEqual(offers([person("new")], "link_off"), ["link_off"]);
    assert.deepEqual(
      restoreFilters("agents", [agent("gauge")], marks, "all").map(
        (o) => o.label,
      ),
      ["Off since the restore"],
    );
    assert.deepEqual(
      restoreFilters("people", people, null, "link_off"),
      [],
      "none once Hum says no",
    );
  });

  it("knows its own filters from the ones that were there", () => {
    assert.equal(isRestoreFilter("no_password"), true);
    assert.equal(isRestoreFilter("invited"), false);
    assert.equal(isRestoreFilter("all"), false);
  });

  it("lands on the first match, or on the list as it is", () => {
    const view = { people, agents: [agent("other"), agent("gauge")] };
    assert.deepEqual(landingOn("agents", view, marks), {
      filter: "agent_off",
      id: "gauge",
    });
    assert.deepEqual(landingOn("passwords", view, marks), {
      filter: "no_password",
      id: "rex",
    });
    assert.equal(
      landingOn("invitations", { ...view, people: [person("new")] }, marks),
      null,
    );
    assert.equal(landingOn("agents", view, null), null);
  });
});

describe("an agent the restore made read-only", () => {
  const at = "2026-12-24T23:29:00.123Z";
  const choice = (read: string | null, revoked: string | null) => ({
    read_only: read ? { at: read, by_name: "Ada" } : null,
    revoked: revoked ? { at: revoked, by_name: "Ada" } : null,
  });

  it("is told from one someone switched before or since", () => {
    assert.equal(restoreMadeReadOnly(choice(at, at)), true);
    assert.equal(
      restoreMadeReadOnly(choice("2026-12-01T08:00:00.000Z", at)),
      false,
    );
    assert.equal(
      restoreMadeReadOnly(choice("2026-12-25T08:00:00.000Z", at)),
      false,
    );
    assert.equal(restoreMadeReadOnly(choice(null, at)), false);
    assert.equal(restoreMadeReadOnly(choice(at, null)), false);
  });
});
