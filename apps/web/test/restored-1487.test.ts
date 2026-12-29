import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Role, Session } from "@hum/session";
import {
  type AskedBy,
  createRestoredApi,
  type FullExportResult,
  RESTORED_KINDS,
  type Restored,
  type RestoredKind,
} from "../src/full-export-api.ts";
import {
  restoredView,
  siteToSettle,
  toFinish,
  toFinishText,
} from "../src/restored-model.ts";
import { createRestoredWatch, LIST_POLL_MS } from "../src/restored-watch.ts";
import { cssRules } from "./css-rules.ts";

// The list after a restore (#1487): the words of DESIGN.md, "Full export and
// restore", when the browser asks Hum for it, and which answers count.
// Invented company and times.

const NOTHING = Object.fromEntries(
  RESTORED_KINDS.map((kind) => [kind, 0]),
) as Record<RestoredKind, number>;
const siteIds = (kind: string, n = 0) =>
  Array.from({ length: Math.max(n, 0) }, (_, i) => `${kind}-site-${i + 1}`);
const restored = (
  remaining: Partial<Record<RestoredKind, number>> = {},
  over: Partial<Restored> = {},
): Restored => ({
  id: "restore-1",
  organisation: "Northfield Foods",
  made_at: "2026-12-24T08:40:00Z",
  finished_at: "2026-12-24T10:05:00Z",
  records: 512_138,
  files: 8214,
  remaining: { ...NOTHING, ...remaining },
  sites: {
    mail: siteIds("mail", remaining.mail),
    ai: siteIds("ai", remaining.ai),
    // One site can have several.
    webhooks: siteIds("webhooks", Math.min(remaining.webhooks ?? 0, 1)),
    // One site can hold several of the rules counted.
    automations: siteIds(
      "automations",
      Math.min(remaining.automations ?? 0, 2),
    ),
  },
  ...over,
});
const ALL = {
  webhooks: 2,
  automations: 4,
  agents: 5,
  invitations: 3,
  mail: 2,
  passwords: 46,
  ai: 1,
};
const clock = {
  timeZone: "Europe/Berlin",
  now: new Date("2026-12-24T11:00:00Z"),
};

describe("the list after a restore", () => {
  it("says what came back, then one line for each kind left", () => {
    const view = restoredView(restored(ALL), clock);
    assert.equal(view.title, "Northfield Foods is back");
    assert.equal(
      view.lede,
      "Hum is as it was on 24 Dec at 09:40. Nobody else has been told.",
    );
    assert.equal(
      view.back,
      "512,138 records and 8,214 files came back, all checked",
    );
    assert.equal(view.finished, "Finished at 11:05.");
    assert.deepEqual(
      view.groups.map(({ title, rows }) => [title, rows.map((r) => r.label)]),
      [
        [
          "Came back switched off",
          [
            "Webhooks, 2",
            "Automation rules, 4",
            "Agents and integrations, 5",
            "Invitations, 3",
          ],
        ],
        [
          "Set up again",
          ["Mail, 2 sites", "Passwords for everyone else, 46", "AI"],
        ],
      ],
    );
    assert.equal(toFinishText(toFinish(restored(ALL))), "7 to finish");
  });

  it("drops a kind with none, and a group with no line", () => {
    const view = restoredView(
      restored({ mail: 1 }, { records: 1, files: 1 }),
      clock,
    );
    assert.deepEqual(
      view.groups.map(({ title, rows }) => [title, rows.map((r) => r.label)]),
      [["Set up again", ["Mail"]]],
    );
    assert.equal(view.back, "1 record and 1 file came back, all checked");
    assert.equal(toFinish(restored()), 0);
    assert.equal(toFinish(null), 0);
  });
});

describe("the site where mail or AI is settled", () => {
  const session = (
    rolesAt: Record<string, Role[]>,
    currentSiteCode = "A1",
  ): Session => ({
    person: { name: "Ada Admin", initials: "AA" },
    sites: ["A1", "B2", "C3"].map((code) => ({
      id: `site-${code}`,
      code,
      name: `Yard ${code}`,
      time_zone: "Europe/Berlin",
      currency: "EUR",
    })),
    rolesAt,
    currentSiteCode,
    companyRole: null,
  });
  const all = { A1: ["Admin"], B2: ["Admin"], C3: ["Admin"] } as Record<
    string,
    Role[]
  >;

  it("is the open one while it is listed", () => {
    assert.equal(
      siteToSettle(session(all, "C3"), ["site-B2", "site-C3"]),
      "site-C3",
    );
  });

  it("is otherwise the first listed", () => {
    assert.equal(siteToSettle(session(all), ["site-B2", "site-C3"]), "site-B2");
  });

  it("passes over a site this person can't open or isn't Admin at", () => {
    const some = session({ A1: ["Admin"], B2: ["Planner"], C3: ["Admin"] });
    assert.equal(
      siteToSettle(some, ["site-hidden", "site-B2", "site-C3"]),
      "site-C3",
    );
    assert.equal(siteToSettle(some, ["site-hidden", "site-B2"]), null);
  });

  it("is none when the open site is listed but this person isn't Admin there", () => {
    assert.equal(siteToSettle(session({ A1: ["Planner"] }), ["site-A1"]), null);
  });
});

describe("a long company name", () => {
  it("breaks inside a word too long for a phone's width", () => {
    const sheet = new URL("../src/full-export.css", import.meta.url);
    const title = cssRules(readFileSync(sheet, "utf8"))
      .filter(({ selectors }) => selectors.includes(".fx-body .sites-title"))
      .flatMap(({ declarations }) => declarations);
    assert.equal(Object.fromEntries(title)["overflow-wrap"], "anywhere");
  });
});

describe("the answers Hum gives", () => {
  const api = (body: unknown, status = 200) =>
    createRestoredApi(
      async () => Response.json(body, { status }),
      async () => Response.json(body, { status }),
    );

  it("takes a list, or none", async () => {
    assert.deepEqual(await api({ restored: null }).read("person"), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await api({ restored: restored(ALL) }).read("timer"), {
      ok: true,
      value: restored(ALL),
    });
  });

  it("refuses one it can't show", async () => {
    const { ai: _, ...short } = restored(ALL).remaining;
    for (const bad of [
      {},
      { restored: { ...restored(ALL), remaining: short } },
      { restored: restored({ mail: -1 }) },
      { restored: restored({}, { made_at: "yesterday" }) },
      { restored: { ...restored(ALL), sites: undefined } },
      ...[
        { mail: ["a", "b"] },
        { mail: ["a", "b"], ai: null },
        { mail: ["a", 2], ai: ["c"] },
        { mail: ["a", ""], ai: ["c"] },
        { mail: ["a", "a"], ai: ["c"] },
        { mail: ["a"], ai: ["c"] },
        { mail: ["a", "b"], ai: ["c"], webhooks: [] },
        { mail: ["a", "b"], ai: ["c"], webhooks: ["d", "d"] },
        { mail: ["a", "b"], ai: ["c"], webhooks: ["d", "e", "f"] },
      ].map((sites) => ({
        restored: {
          ...restored(ALL),
          sites: { webhooks: ["d"], automations: ["r"], ...sites },
        },
      })),
      ...[undefined, [], ["r", "r"], [""], ["1", "2", "3", "4", "5"]].map(
        (automations) => ({
          restored: {
            ...restored(ALL),
            sites: { ...restored(ALL).sites, automations },
          },
        }),
      ),
    ])
      assert.equal((await api(bad).read("person")).ok, false);
  });

  it("closes the one it showed", async () => {
    const sent: unknown[] = [];
    const { close } = createRestoredApi(async (path, init) => {
      sent.push([path, init?.method, init?.body]);
      return Response.json({ ok: true });
    });
    assert.deepEqual(await close("restore-1"), { ok: true, value: null });
    assert.deepEqual(sent, [
      ["/api/full-exports/restored/close", "POST", '{"id":"restore-1"}'],
    ]);
  });
});

type Fails =
  | "no_connection"
  | "not_found"
  | "no_route"
  | "signed_out"
  | "not_allowed"
  | "broken"
  | "malformed";
/** Refusals that Hum words for no one here, by their status alone. */
const STATUS: Partial<Record<Fails, number>> = {
  no_route: 404,
  signed_out: 401,
  not_allowed: 403,
  broken: 503,
  malformed: 200,
};

/** One browser against an invented Hum whose answers the test lets go. */
function browser(first: Restored | null) {
  const hum = { list: first, fails: null as Fails | null };
  const waiting: (() => void)[] = [];
  const asked: (AskedBy | "close")[] = [];
  const told: string[] = [];
  let timer: { run: () => void; ms: number } | null = null;
  // The answer is settled when the request reaches Hum, then takes its time.
  function answer<T>(value: T): Promise<FullExportResult<T>> {
    const { fails } = hum;
    const status = fails && STATUS[fails];
    const result: FullExportResult<T> = !fails
      ? { ok: true, value }
      : status
        ? { ok: false, error: { error: "server_error", status } }
        : {
            ok: false,
            error: {
              error: fails === "not_found" ? "not_found" : "no_connection",
            },
          };
    return new Promise((resolve) => waiting.push(() => resolve(result)));
  }
  const watch = createRestoredWatch({
    api: {
      read: (by) => {
        asked.push(by);
        return answer(hum.list);
      },
      close: (id) => {
        asked.push("close");
        if (!hum.fails && hum.list?.id === id) hum.list = null;
        return answer(null);
      },
    },
    tell: {
      signedOut: () => told.push("signed out"),
      refused: () => told.push("refused"),
    },
    timers: {
      set: (run, ms) => {
        timer = { run, ms };
        return timer;
      },
      clear: () => {
        timer = null;
      },
    },
  });
  /** Lets Hum answer the oldest request. */
  const land = async () => {
    waiting.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    hum,
    watch,
    asked,
    told,
    land,
    shows: () => watch.snapshot().list?.remaining ?? null,
    timer: () => timer,
    async visit(page: string) {
      watch.set({ enabled: true, online: true, page });
      await land();
    },
  };
}

describe("when the browser asks", () => {
  it("asks nothing for someone who isn't an Admin of all sites, or outside settings", () => {
    const { watch, asked } = browser(restored(ALL));
    watch.set({ enabled: false, online: true, page: "sites" });
    watch.set({ enabled: true, online: true, page: null });
    assert.deepEqual(asked, []);
  });

  it("asks once for the menu when nothing was restored, and again on the page", async () => {
    const { watch, asked, visit } = browser(null);
    await visit("sites");
    await visit("ai");
    watch.saved();
    assert.deepEqual(asked, ["timer"]);
    await visit("full-export");
    assert.deepEqual(asked, ["timer", "person"]);
  });

  it("counts again after a save, on another settings page and in a tab that comes back", async () => {
    const { hum, watch, visit, land, shows } = browser(
      restored({ mail: 2, ai: 1, agents: 1 }),
    );
    await visit("full-export");
    await visit("mail-service");
    hum.list = restored({ mail: 1, ai: 1, agents: 1 });
    watch.saved();
    await land();
    assert.equal(shows()?.mail, 1);
    hum.list = restored({ ai: 1, agents: 1 });
    await visit("full-export");
    assert.equal(shows()?.mail, 0);
    watch.set({ visible: false });
    hum.list = restored({ ai: 1 });
    watch.set({ visible: true });
    await land();
    assert.equal(toFinish(watch.snapshot().list), 1);
    hum.list = restored();
    watch.saved();
    await land();
    assert.equal(shows(), null);
  });

  it("follows the list only while its page shows", async () => {
    const { visit, timer } = browser(restored(ALL));
    await visit("sites");
    assert.equal(timer(), null);
    await visit("full-export");
    assert.equal(timer()?.ms, LIST_POLL_MS);
  });

  it("keeps the last list when a read fails, and says so when there is none", async () => {
    const { hum, visit, watch, land, shows } = browser(restored(ALL));
    hum.fails = "no_connection";
    await visit("full-export");
    assert.equal(watch.snapshot().known, false);
    assert.equal(watch.snapshot().failed, true);
    hum.fails = null;
    watch.reload();
    await land();
    assert.deepEqual(shows(), ALL);
    hum.fails = "no_connection";
    watch.saved();
    await land();
    assert.deepEqual(shows(), ALL);
  });
});

describe("closing the list", () => {
  it("drops a read sent before it", async () => {
    const { visit, watch, land, shows, asked } = browser(restored(ALL));
    await visit("full-export");
    watch.reload();
    const closing = watch.close();
    void watch.close();
    watch.saved();
    await land();
    assert.deepEqual(shows(), ALL);
    await land();
    await closing;
    assert.equal(shows(), null);
    assert.deepEqual(asked, ["person", "person", "close"]);
  });

  it("offers it again when it failed, with the list as Hum has it", async () => {
    const { hum, visit, watch, land } = browser(restored(ALL));
    await visit("full-export");
    hum.fails = "no_connection";
    void watch.close();
    hum.fails = null;
    await land();
    await land();
    assert.equal(watch.snapshot().closeFailed, true);
    assert.equal(watch.snapshot().closing, false);
    // Another restore's list says nothing about closing this one.
    hum.list = restored(ALL, { id: "restore-2" });
    watch.reload();
    await land();
    assert.equal(watch.snapshot().closeFailed, false);
  });
});

describe("losing the role", () => {
  it("forgets the list, and drops what was under way", async () => {
    const { visit, watch, land, shows, told } = browser(restored(ALL));
    await visit("full-export");
    watch.reload();
    const closing = watch.close();
    watch.set({ enabled: false });
    assert.equal(shows(), null);
    await land();
    await land();
    await closing;
    assert.deepEqual(watch.snapshot(), {
      list: null,
      known: false,
      failed: false,
      closing: false,
      closeFailed: false,
    });
    assert.deepEqual(told, []);
  });

  it("checks the session when Hum refuses a list it gave before", async () => {
    const { hum, visit, watch, land, shows, told } = browser(restored(ALL));
    await visit("full-export");
    hum.fails = "not_found";
    void watch.close();
    await land();
    await land();
    assert.equal(shows(), null);
    assert.deepEqual(told, ["refused"]);
  });

  it("shows the page as it was on a server that has no list to give", async () => {
    for (const fails of ["not_found", "no_route"] as const) {
      const { hum, visit, watch, told } = browser(null);
      hum.fails = fails;
      await visit("full-export");
      assert.equal(watch.snapshot().known, true, fails);
      assert.equal(watch.snapshot().failed, false, fails);
      assert.deepEqual(told, []);
    }
  });

  it("stops asking once signed out", async () => {
    const { hum, visit, told, timer } = browser(restored(ALL));
    await visit("sites");
    hum.fails = "signed_out";
    await visit("full-export");
    assert.deepEqual(told, ["signed out"]);
    assert.equal(timer(), null);
  });
});

describe("a first read that fails (A)", () => {
  for (const fails of ["broken", "malformed", "no_connection"] as const)
    it(`goes on asking quietly after ${fails}, then takes the list`, async () => {
      const { hum, visit, watch, land, shows, timer, asked, told } = browser(
        restored(ALL),
      );
      hum.fails = fails;
      await visit("full-export");
      assert.equal(watch.snapshot().failed, true);
      assert.equal(timer()?.ms, LIST_POLL_MS);
      hum.fails = null;
      timer()?.run();
      await land();
      assert.deepEqual(asked, ["person", "timer"]);
      assert.deepEqual(shows(), ALL);
      assert.equal(watch.snapshot().failed, false);
      assert.deepEqual(told, []);
    });
});

describe("an answer that says no (B)", () => {
  const says = {
    signed_out: "signed out",
    not_allowed: "refused",
    not_found: "refused",
    no_route: "refused",
  } as const;
  for (const fails of [
    "signed_out",
    "not_allowed",
    "not_found",
    "no_route",
  ] as const) {
    it(`clears the list at once when a read gets ${fails}`, async () => {
      const { hum, visit, shows, told, timer } = browser(restored(ALL));
      await visit("sites");
      hum.fails = fails;
      await visit("full-export");
      assert.equal(shows(), null);
      assert.equal(timer(), null);
      assert.deepEqual(told, [says[fails]]);
    });

    it(`clears the list at once when Close gets ${fails}`, async () => {
      const { hum, visit, watch, land, shows, told, asked } = browser(
        restored(ALL),
      );
      await visit("full-export");
      hum.fails = fails;
      void watch.close();
      await land();
      assert.equal(shows(), null);
      assert.equal(watch.snapshot().closing, false);
      assert.equal(watch.snapshot().closeFailed, false);
      assert.deepEqual(told, [says[fails]]);
      // The one it couldn't find may have made way for a later restore's.
      const looksAgain = fails === "not_found" || fails === "no_route";
      assert.deepEqual(
        asked,
        looksAgain ? ["person", "close", "timer"] : ["person", "close"],
      );
    });
  }

  it("shows a later restore's list when Close can't find the old one", async () => {
    const { hum, visit, watch, land, shows } = browser(restored(ALL));
    await visit("full-export");
    hum.fails = "not_found";
    void watch.close();
    hum.fails = null;
    hum.list = restored({ ...ALL, agents: 1 });
    await land();
    assert.equal(shows(), null, "the old one goes at once");
    await land();
    assert.deepEqual(shows(), { ...ALL, agents: 1 });
  });

  it("checks the session when a first read is refused", async () => {
    const { hum, visit, told } = browser(restored(ALL));
    hum.fails = "not_allowed";
    await visit("sites");
    assert.deepEqual(told, ["refused"]);
  });

  it("keeps the last list when Hum is broken or out of reach", async () => {
    for (const fails of ["broken", "no_connection"] as const) {
      const { hum, visit, watch, land, shows } = browser(restored(ALL));
      await visit("full-export");
      hum.fails = fails;
      watch.reload();
      await land();
      assert.deepEqual(shows(), ALL, fails);
    }
  });
});
