import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  createHomeShortcuts,
  type Role,
  type SessionView,
  sessionFromView,
} from "@hum/session";
import { createAuthApi, type Result } from "../src/auth-api.ts";
import {
  type AuthEvent,
  type AuthState,
  authReducer,
  initialAuthState,
} from "../src/auth-model.ts";
import type { CommandId } from "../src/command-menu-model.ts";
import { createHomeAccess } from "../src/home/home-access.ts";
import { siteVisitKey } from "../src/home/site-visit.ts";
import { webHomeDestinations } from "../src/home-shortcuts.ts";
import { createSessionReread } from "../src/session-reread.ts";

const viewWith = (...roles: Role[]): SessionView => ({
  person: { id: "p1", name: "Sample Person", email: "sample@example.test" },
  organisation: { id: "o1", name: "Example Foods", units: "us" },
  company_role: null,
  sites: [
    {
      id: "s1",
      code: "D02",
      name: "Example Plant",
      time_zone: "America/Chicago",
      currency: "USD",
      roles,
    },
  ],
});
const ok = (value: SessionView): Result<SessionView> => ({ ok: true, value });
const settle = () => new Promise((done) => setImmediate(done));

/** The app's session, with a server whose roles another admin can change. */
function signedIn(...held: Role[]) {
  const server = { roles: held, down: false, asked: [] as string[] };
  const api = createAuthApi(async (input) => {
    server.asked.push(String(input));
    if (server.down) throw new TypeError("Failed to fetch");
    return Response.json(viewWith(...server.roles));
  });
  let state: AuthState = authReducer(initialAuthState(null, "s1"), {
    type: "booted",
    setup: { ok: true, value: "ready" },
    session: ok(viewWith(...held)),
    defaults: { timeZone: "America/Chicago", currency: "USD" },
  });
  const reread = createSessionReread(state.signInId, (event) => {
    state = authReducer(state, event);
  });
  let refused = false;
  let checked = Promise.resolve(true);
  const access = createHomeAccess({
    confirm: () => {
      checked = reread(api.access);
      return checked;
    },
    refuse: (next) => {
      refused = next;
    },
  });
  const session = () => {
    assert.equal(state.screen.kind, "signed_in");
    const { view } = state.screen as Extract<
      AuthState["screen"],
      { kind: "signed_in" }
    >;
    const open = sessionFromView(view, "D02");
    assert.ok(open);
    return open;
  };
  const commands: CommandId[] = [
    "work-orders",
    "purchases",
    "notifications",
    "conflict-inbox",
  ];
  const shortcuts = createHomeShortcuts({
    read: () => ({
      person_id: "p1",
      session: session(),
      destinations: webHomeDestinations({
        session: session(),
        online: true,
        gates: {
          workOrders: true,
          triage: true,
          notifications: true,
          conflictInbox: true,
          notificationSettings: true,
        },
        runs: Object.fromEntries(
          commands.map((id) => [id, () => {}]),
        ) as Record<CommandId, () => void>,
        openBoard: () => {},
        settings: {},
        unread: { count: 0, more: false },
      }),
    }),
  });
  return {
    server,
    access,
    checked: async () => {
      await checked;
      await settle();
    },
    refused: () => refused,
    state: () => state,
    key: () => siteVisitKey(session(), "p1"),
    ids: () => shortcuts.list().map(({ id }) => id),
  };
}

describe("a role removed while Home is open", () => {
  it("takes its shortcuts away on the next refresh, one role at a time", async () => {
    const home = signedIn("Manager", "Supervisor", "Technician");
    const first = home.key();
    for (const id of [
      "purchase_approvals",
      "work_order_review",
      "conflict_review",
    ] as const)
      assert.ok(home.ids().includes(id), id);

    home.server.roles = ["Supervisor", "Technician"];
    home.access.refreshed();
    await home.checked();
    assert.deepEqual(home.ids(), [
      "work_order_review",
      "conflict_review",
      "inbox",
    ]);
    const second = home.key();
    assert.notEqual(second, first);

    home.server.roles = ["Technician"];
    home.access.refreshed();
    await home.checked();
    assert.deepEqual(home.ids(), ["inbox"]);
    assert.notEqual(home.key(), second);
  });

  it("asks without counting as activity, and leaves the app alone when nothing changed", async () => {
    const home = signedIn("Supervisor");
    const before = home.state();
    home.access.refreshed();
    await home.checked();
    assert.deepEqual(home.server.asked, ["/api/session/status?view=1"]);
    assert.equal(home.state(), before);
  });

  it("withholds shortcuts after a refusal until the roles are confirmed", async () => {
    const home = signedIn("Manager", "Supervisor");
    home.server.down = true;
    home.access.lost();
    assert.equal(home.refused(), true);
    await home.checked();
    assert.equal(home.refused(), true);

    home.server.down = false;
    home.server.roles = ["Supervisor"];
    home.access.refreshed();
    await home.checked();
    assert.equal(home.refused(), false);
    assert.equal(home.ids().includes("purchase_approvals"), false);
  });

  it("keeps Home as it was when a refresh fails without a refusal", async () => {
    const home = signedIn("Supervisor");
    const before = home.state();
    home.server.down = true;
    home.access.refreshed();
    await home.checked();
    assert.equal(home.refused(), false);
    assert.equal(home.state(), before);
  });
});

it("doesn't let a check asked before the refusal clear it", async () => {
  const answers: Array<(confirmed: boolean) => void> = [];
  const shown: boolean[] = [];
  const access = createHomeAccess({
    confirm: () => new Promise((resolve) => answers.push(resolve)),
    refuse: (refused) => shown.push(refused),
  });
  access.refreshed();
  access.lost();
  answers[0]?.(true);
  await settle();
  assert.deepEqual(shown, [true]);
  answers[1]?.(true);
  await settle();
  assert.deepEqual(shown, [true, false]);
});

describe("answers about the session that cross", () => {
  function crossing() {
    const answers: Array<(result: Result<SessionView>) => void> = [];
    const taken: Result<SessionView>[] = [];
    const reread = createSessionReread(1, (event) => taken.push(event.result));
    const ask = () =>
      reread(() => new Promise((resolve) => answers.push(resolve)));
    return { answers, taken, ask };
  }
  const old = ok(viewWith("Manager"));
  const current = ok(viewWith("Technician"));

  it("never brings back roles from an answer asked for earlier", async () => {
    const { answers, taken, ask } = crossing();
    const asked = [ask(), ask()];
    answers[1]?.(current);
    await asked[1];
    answers[0]?.(old);
    assert.deepEqual(await Promise.all(asked), [true, true]);
    assert.deepEqual(taken, [current]);
  });

  it("still takes the earlier answer when the later one failed", async () => {
    const { answers, taken, ask } = crossing();
    const failed: Result<SessionView> = {
      ok: false,
      error: { error: "no_connection" },
    };
    const asked = [ask(), ask()];
    answers[1]?.(failed);
    await asked[1];
    answers[0]?.(current);
    assert.deepEqual(await Promise.all(asked), [true, false]);
    assert.deepEqual(taken, [failed, current]);
  });
});

describe("an answer that outlives the sign-in that asked for it", () => {
  const sample = (person: string, sites: string[], role: Role) => {
    const base = viewWith(role);
    return {
      ...base,
      person: { ...base.person, id: person },
      sites: base.sites.flatMap((site) =>
        sites.map((id) => ({ ...site, id, code: id.toUpperCase() })),
      ),
    };
  };
  const manager = sample("sample-one", ["s1", "s2"], "Manager");
  const technician = sample("sample-two", ["s1"], "Technician");
  const sameTechnician = sample("sample-one", ["s1"], "Technician");
  const signedOut: Result<SessionView> = {
    ok: false,
    error: { error: "signed_out" },
  };

  function browser(first: SessionView) {
    let state = initialAuthState(null, "s1");
    const send = (event: AuthEvent) => {
      state = authReducer(state, event);
    };
    send({
      type: "booted",
      setup: { ok: true, value: "ready" },
      session: ok(first),
      defaults: { timeZone: "America/Chicago", currency: "USD" },
    });
    const openReread = () => {
      const reread = createSessionReread(state.signInId, send);
      return () => {
        let answer: (result: Result<SessionView>) => void = () => {};
        const done = reread(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        );
        return async (result: Result<SessionView>) => {
          answer(result);
          return done;
        };
      };
    };
    return {
      send,
      openReread,
      state: () => state,
      screen: () => {
        assert.equal(state.screen.kind, "signed_in");
        return state.screen as Extract<
          AuthState["screen"],
          { kind: "signed_in" }
        >;
      },
      signOut: () =>
        send({ type: "sign_out_answered", result: { ok: true, value: null } }),
      signIn: (view: SessionView) => {
        send({ type: "sign_in_sent" });
        send({ type: "sign_in_answered", result: ok(view) });
      },
    };
  }

  for (const [who, next] of [
    ["another person", technician],
    ["the same person", sameTechnician],
  ] as const)
    for (const [what, late] of [
      ["success", ok(manager)],
      ["failure", signedOut],
    ] as const)
      it(`leaves ${who}'s new sign-in alone on a late ${what}`, async () => {
        const app = browser(manager);
        const askOld = app.openReread();
        const beforeConfirmed = askOld();
        const afterConfirmed = askOld();
        app.signOut();
        app.signIn(next);
        const before = app.state();
        const answerNew = app.openReread()();

        await beforeConfirmed(late);
        assert.equal(app.state(), before);

        const promoted = { ...next, company_role: "Admin" as const };
        await answerNew(ok(promoted));
        assert.deepEqual(app.screen().view, promoted);

        await afterConfirmed(late);
        assert.deepEqual(app.screen().view, promoted);
      });

  it("doesn't bring a signed-out person back", async () => {
    const app = browser(manager);
    const answer = app.openReread()();
    app.signOut();
    const before = app.state();
    await answer(ok(manager));
    assert.equal(app.state(), before);
  });

  it("still takes an answer asked for before a site switch, on the new site", async () => {
    const app = browser(manager);
    const answer = app.openReread()();
    app.send({ type: "site_opened", site: "s2" });
    const demoted = sample("sample-one", ["s1", "s2"], "Technician");
    await answer(ok(demoted));
    assert.deepEqual(app.screen().view, demoted);
    assert.equal(app.screen().site, "s2");
    assert.equal(app.state().lastSite, "s2");
  });
});

describe("where Home checks access", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

  it("runs on Home's own minute and hides shortcuts once refused", () => {
    const page = read("home/HomePage.tsx");
    assert.match(page, /useHomeAccess\(props\.confirmAccess, now\)/);
    assert.match(page, /list=\{refused \? \[\] : shortcuts\.list\(\)\}/);
    assert.match(
      read("shell/Shell.tsx"),
      /confirmAccess=\{sites\.confirmAccess\}/,
    );
  });

  it("treats a cleared approval queue as lost access", () => {
    assert.match(
      read("home/HomeDuties.tsx"),
      /useLostAccess\(\s*view\?\.status === "lost" \|\|\s*\(view\?\.duty === "manager" &&\s*view\.approvals === null &&\s*mayHere\(session, "decidePurchases"\)\),/,
    );
  });
});
