import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  type AiSettingsView,
  afterFeatureSave,
  mayHere,
  type Role,
  roles,
  type Session,
} from "@hum/session";
import { aiCopy } from "../src/ai/copy.ts";
import { aiBanner } from "../src/ai/model.ts";
import { previewAs } from "../src/shell/session.ts";
import { sheetGroups } from "../src/shell/sheet.ts";
import { platforms } from "./draw-part.ts";
import {
  NOW,
  type Reply,
  type Routes,
  sent,
} from "./phone-settings-1361-draw.ts";

// A local model whose token a restore dropped (#1487): Hum sends it nothing
// until an Admin sets it up again on the web, and the phone says so. The
// screens are drawn from their shipped source with their own API client.

const freshClock = () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
};
freshClock();
const { AI, ai, showAi } = await import("./phone-settings-1361-samples.ts");

const AGAIN = "AI provider must be set up again";
const NOT_REACHED = "AI provider couldn’t be reached";
const BY_HAND = "Close-out and other work are still available by hand.";
const WEB =
  "Provider setup is on the web. Open Hum in a browser to choose or change the provider.";
const REMOVED =
  "Shed server is no longer offered on this installation, so nothing is sent. Choose another provider.";
const RETRY = "[Try again]";

const SHED = { id: "shed", label: "Shed server" };
const saved = { mode: "local", profile: SHED, secret: null } as const;
const unavailable = (reason: "unreachable" | "profile_removed") =>
  ({ kind: "unavailable", reason, provider: SHED }) as const;
const catalog = { ...ai().catalog, local_servers: [SHED] };
/** What the server answers for a local model without its token. */
const lost = ai({
  mode: "local",
  status: unavailable("unreachable"),
  saved: null,
  catalog,
});
/** The same, once this install no longer offers that server. */
const gone = { ...lost, status: unavailable("profile_removed") };
const ready = ai({
  mode: "local",
  status: { kind: "ready", provider: SHED },
  saved,
  catalog,
});
const off = ai({
  ...lost,
  mode: "off",
  resume_mode: "local",
  status: { kind: "off" },
});
const ok = (body: unknown): Reply => ({ body });

type Shown = ReturnType<typeof aiBanner>;
const again: Shown = { icon: "alert", title: AGAIN, retry: false };
const notReached: Shown = { icon: "alert", title: NOT_REACHED, retry: true };
const cases: Record<string, [AiSettingsView, Shown]> = {
  "a local model without its token": [lost, again],
  "a local model with a saved setup, not reached": [
    { ...ready, status: unavailable("unreachable") },
    notReached,
  ],
  "a local model no longer offered": [
    { ...ready, status: unavailable("profile_removed") },
    notReached,
  ],
  "a local model without its token, no longer offered": [gone, again],
  "an own key, not reached": [
    ai({ status: unavailable("unreachable") }),
    notReached,
  ],
  "Hum's own provider, not configured": [
    ai({
      install: "cloud",
      mode: "on",
      status: { kind: "unavailable", reason: "not_configured", provider: null },
      saved: null,
    }),
    notReached,
  ],
  "a local model that answers": [
    ready,
    { icon: "info", title: "AI is on", retry: false },
  ],
  "Hum's own provider": [
    ai({ install: "cloud", mode: "on", saved: null }),
    { icon: "info", title: "AI is on", retry: false },
  ],
  "AI off": [
    off,
    { icon: "info", title: "AI is off for this site", retry: false },
  ],
};

describe("The banner of Manage › AI settings on the phone", () => {
  for (const [name, [view, banner]] of Object.entries(cases)) {
    it(name, () => assert.deepEqual(aiBanner(view), banner));
    for (const platform of platforms)
      it(`${name}, drawn on ${platform}`, async () => {
        const screen = await showAi({ platform }, { [`GET ${AI}`]: ok(view) });
        const says = screen.says();
        assert.equal(says.filter((line) => line === banner.title).length, 1);
        for (const title of [AGAIN, NOT_REACHED, "AI is on"])
          assert.equal(says.includes(title), title === banner.title, title);
        assert.equal(says.includes(RETRY), banner.retry);
        assert.ok(says.includes(WEB));
      });
  }
});

/** Hum with one settings answer that can change, and a count of its reads. */
function hum(first: AiSettingsView, more: Routes = {}) {
  const state = { view: first, reads: 0 };
  const routes: Routes = {
    [`GET ${AI}`]: () => {
      state.reads++;
      return ok(state.view);
    },
    ...more,
  };
  return { state, routes };
}

describe("A local model that lost its token, on the phone", () => {
  for (const platform of platforms) {
    const look = { platform };

    it(`says setup is on the web, with no other way to it, ${platform}`, async () => {
      const says = (await showAi(look, { [`GET ${AI}`]: ok(lost) })).says();
      assert.equal(says[says.indexOf(AGAIN) + 1], BY_HAND);
      assert.deepEqual(
        says.filter((line) => /^\[.*(set ?up|again|provider)/i.test(line)),
        [],
      );
    });

    it(`reads on opening and on reconnecting, and never by itself, ${platform}`, async () => {
      // An earlier test's screen is never closed, and may still be asking.
      freshClock();
      const { state, routes } = hum(lost);
      const screen = await showAi(look, routes);
      assert.equal(state.reads, 1);
      mock.timers.tick(10 * 60_000);
      await screen.with({});
      assert.equal(state.reads, 1);
      await screen.with({ connection: "offline" });
      assert.equal(state.reads, 1);
      state.view = ready;
      await screen.with({ connection: "online" });
      assert.equal(state.reads, 2);
      const says = screen.says();
      assert.ok(says.includes("AI is on"));
      assert.ok(!says.includes(AGAIN));
      assert.deepEqual(sent, []);
    });

    it(`keeps the message after a feature save, ${platform}`, async () => {
      const next = {
        ...lost,
        version: 4,
        features: { ...lost.features, ask_hum: false },
      };
      assert.deepEqual(aiBanner(afterFeatureSave(lost, next)), again);
      const screen = await showAi(look, {
        [`GET ${AI}`]: ok(lost),
        [`PATCH ${AI}/features`]: ok(next),
      });
      const says = (await screen.tap("Ask Hum")).says();
      assert.ok(says.includes("Ask Hum turned off."));
      assert.ok(says.includes(AGAIN));
      assert.ok(!says.includes(RETRY));
      assert.equal(sent.length, 1);
    });

    it(`says why, and never asks by itself, when its server is no longer offered, ${platform}`, async () => {
      freshClock();
      const next = {
        ...gone,
        version: 4,
        features: { ...gone.features, ask_hum: false },
      };
      const { state, routes } = hum(gone, {
        [`PATCH ${AI}/features`]: ok(next),
      });
      const screen = await showAi(look, routes);
      const tells = () => {
        const says = screen.says();
        assert.equal(says[says.indexOf(AGAIN) + 1], REMOVED);
        assert.ok(!says.includes(NOT_REACHED));
        assert.ok(!says.includes(RETRY));
      };
      tells();
      mock.timers.tick(10 * 60_000);
      await screen.with({});
      assert.equal(state.reads, 1);
      await screen.tap("Ask Hum");
      tells();
      assert.equal(state.reads, 1);
    });

    it(`says AI is on once a feature save finds it set up, ${platform}`, async () => {
      const next = { ...ready, version: 5 };
      const screen = await showAi(look, {
        [`GET ${AI}`]: ok(lost),
        [`PATCH ${AI}/features`]: ok(next),
      });
      const says = (await screen.tap("Ask Hum")).says();
      assert.ok(says.includes("AI is on"));
      for (const line of [AGAIN, NOT_REACHED, RETRY])
        assert.ok(!says.includes(line), line);
    });

    it(`sends Off, and nothing for On after it, ${platform}`, async () => {
      const { state, routes } = hum(lost, {
        [`POST ${AI}/provider`]: ok(off),
      });
      const screen = await showAi(look, routes);
      await screen.tap("AI at this site");
      const turnedOff = [
        { call: `POST ${AI}/provider`, body: { version: 3, mode: "off" } },
      ];
      assert.deepEqual(sent, turnedOff);
      assert.ok(screen.says().includes("AI is off for this site"));
      const before = screen.says().filter((line) => line === WEB).length;
      const says = (await screen.tap("AI at this site")).says();
      assert.equal(says.filter((line) => line === WEB).length, before + 1);
      assert.ok(says.includes("AI is off for this site"));
      assert.deepEqual(sent, turnedOff);
      assert.equal(state.reads, 1);
    });

    it(`offers no Try again without a connection, ${platform}`, async () => {
      const screen = await showAi(look, { [`GET ${AI}`]: ok(lost) });
      const says = (await screen.with({ connection: "offline" })).says();
      assert.ok(says.includes(AGAIN));
      assert.ok(!says.includes(RETRY));
    });

    it(`still offers Try again when the settings don't load, ${platform}`, async () => {
      for (const [reply, title] of [
        [{ status: 400, body: { error: "bad_request" } }, aiCopy.loadFailed],
        ["unreachable", "No connection"],
      ] satisfies [Reply, string][]) {
        const says = (await showAi(look, { [`GET ${AI}`]: reply })).says();
        assert.ok(says.includes(title), title);
        assert.ok(says.includes(RETRY), title);
      }
    });

    it(`gives a Manager the features alone, ${platform}`, async () => {
      const { state, routes } = hum(lost);
      const says = (await showAi(look, routes, {}, "AiFeaturesScreen")).says();
      assert.ok(says.includes("# Features"));
      assert.deepEqual(
        says.filter((line) => line.startsWith("[")),
        ["[Back to Manage]"],
      );
      for (const line of [AGAIN, NOT_REACHED, WEB, "AI at this site"])
        assert.ok(!says.includes(line), line);
      assert.equal(state.reads, 0);
      assert.deepEqual(sent, []);
    });
  }

  it("opens the settings for an Admin and no AI row below a Manager", () => {
    const opens = (role: Role, over: Partial<Session> = {}) => {
      const here: Session = { ...previewAs(role), ...over };
      const row = sheetGroups(here)
        .flatMap((group) => group.rows)
        .some((each) => each.kind === "screen" && each.id === "ai");
      return row
        ? mayHere(here, "editSites")
          ? "settings"
          : "features"
        : null;
    };
    for (const role of roles)
      assert.equal(
        opens(role),
        { Admin: "settings", Manager: "features" }[role as string] ?? null,
        role,
      );
    const guest = { guest: { ends_on: "2026-12-31" }, rolesAt: {} };
    assert.equal(opens("Technician", guest), null);
  });
});
