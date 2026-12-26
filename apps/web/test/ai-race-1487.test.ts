import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { AiSettingsView } from "@hum/session";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type AiShown,
  aiRaces,
} from "../../../packages/session/test/ai-race-fixture.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

// Try again and a feature save under way together on Settings › AI (#1487).
// Each answer waits until the test lets it go; no test waits for a timer.

const { AiSettingsPage } = await import("../src/ai/AiSettingsPage.tsx");

const noop = () => {};
const SITE = {
  id: "s-1",
  code: "QX1",
  name: "Quarry Yard",
  time_zone: "Europe/Berlin",
  currency: "EUR",
};
const TITLES: Record<AiShown, string> = {
  on: "AI is on",
  off: "AI is off for this site",
  unreachable: "AI provider couldn’t be reached",
  "set up again": "AI provider must be set up again",
};
const browser = { addEventListener: noop, removeEventListener: noop };
/** The button, or null where there is none. A failed save's line says it too. */
const tryAgain = (html: string) => {
  const [, attributes] =
    /<button([^>]*)>(?:(?!<\/button>).)*Try again<\/button>/.exec(html) ?? [];
  if (attributes === undefined) return null;
  return /\bdisabled=/.test(attributes) ? "disabled" : "on";
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
type Reply = { ok: true; value: AiSettingsView } | { ok: false; error: object };
const replyOf = (answer: AiSettingsView | "refused" | "fails"): Reply =>
  answer === "refused"
    ? { ok: false, error: { error: "not_allowed" } }
    : answer === "fails"
      ? { ok: false, error: { error: "unavailable" } }
      : { ok: true, value: answer };

/** The page on `view`, with every later answer held. */
async function opened(view: AiSettingsView) {
  type Call = "read" | "save" | "provider";
  const held: { call: Call; answer: (reply: Reply) => void }[] = [];
  const hold = (call: Call) =>
    new Promise<Reply>((answer) => held.push({ call, answer }));
  let first = true;
  const refusals: string[] = [];
  const page = mount(AiSettingsPage as Drawn["type"], {
    session: {
      currentSiteCode: SITE.code,
      sites: [SITE],
      rolesAt: { [SITE.code]: ["Admin"] },
      companyRole: "Admin",
    },
    organisation: "Northfield Foods",
    online: true,
    layout: "wide",
    notify: noop,
    clearNotice: noop,
    nav: { onAssetTypes: noop },
    onDirty: noop,
    onSignedOut: () => refusals.push("signed out"),
    onRefused: () => refusals.push("refused"),
    api: {
      settings: () => {
        if (!first) return hold("read");
        first = false;
        return Promise.resolve({ ok: true, value: view });
      },
      setFeature: () => hold("save"),
      setProvider: () => hold("provider"),
    },
    sitesApi: { list: () => new Promise(() => {}) },
    acceptanceApi: { acceptance: () => new Promise(() => {}) },
  });
  Object.assign(globalThis, { window: browser });
  const overview = () => {
    const found = elements(page.tree()).find((e) => e.props.onSiteToggle);
    assert.ok(found, "the overview is on the page");
    return found;
  };
  page.tree();
  await settle();
  const answer = async (call: Call, reply: Reply) => {
    const at = held.findIndex((each) => each.call === call);
    assert.notEqual(at, -1, `a ${call} is under way`);
    held.splice(at, 1)[0]?.answer(reply);
    await settle();
    page.tree();
  };
  return {
    page,
    overview,
    answer,
    refusals,
    tryAgain: () => overview().props.onRetry(),
    save: () => overview().props.onToggle("ask_hum", false, "Ask Hum"),
    turnOff: () => overview().props.onSiteToggle(false, { id: "site" }),
    html: () => {
      const drawn = overview();
      // Drawn as the server would: React Aria reads a real window if it sees one.
      Reflect.deleteProperty(globalThis, "window");
      const html = renderToStaticMarkup(drawn as never);
      Object.assign(globalThis, { window: browser });
      return html;
    },
  };
}

afterEach(() => {
  unmountAll();
  Reflect.deleteProperty(globalThis, "window");
});

describe("Try again, then a feature save, on Settings › AI", () => {
  for (const [name, { open, save, read, end }] of Object.entries(aiRaces))
    for (const order of [
      ["read", "save"],
      ["save", "read"],
    ] as const)
      it(`${name}: the ${order[0]} answers first`, async () => {
        const shown = await opened(open);
        shown.tryAgain();
        shown.save();
        for (const call of order)
          await shown.answer(call, replyOf(call === "read" ? read : save));
        const { view } = shown.overview().props;
        assert.equal(view.version, end.version);
        assert.deepEqual(
          Object.entries(view.features)
            .filter(([, on]) => !on)
            .map(([feature]) => feature)
            .sort(),
          [...end.off].sort(),
        );
        const html = shown.html();
        for (const title of Object.values(TITLES))
          assert.equal(
            html.includes(`<strong>${title}</strong>`),
            title === TITLES[end.shown],
            title,
          );
        assert.equal(tryAgain(html) !== null, end.shown === "unreachable");
        assert.deepEqual(shown.refusals, []);
      });

  it("shows what a save alone was answered, from an older copy of the database", async () => {
    const copy =
      aiRaces["an older copy of the database answers, and reaches it"];
    assert.ok(copy);
    const shown = await opened(copy.open);
    shown.save();
    await shown.answer("save", replyOf(copy.save));
    const { view } = shown.overview().props;
    assert.equal(view.version, 2);
    assert.deepEqual(
      [view.features.ask_hum, view.features.week_drafts],
      [false, true],
    );
  });

  it("keeps a provider change that answered while a save was under way", async () => {
    const race = aiRaces["AI was turned off after the read"];
    assert.ok(race);
    const shown = await opened(race.open);
    shown.save();
    shown.turnOff();
    await shown.answer("provider", replyOf(race.save));
    await shown.answer("save", replyOf({ ...race.open, version: 4 }));
    const { view } = shown.overview().props;
    assert.deepEqual([view.version, view.mode], [5, "off"]);
  });

  it("can't start Try again while a save is under way", async () => {
    const shown = await opened(
      aiRaces["the read fails"]?.open as AiSettingsView,
    );
    assert.equal(tryAgain(shown.html()), "on");
    shown.save();
    assert.equal(tryAgain(shown.html()), "disabled");
  });

  const { open, save } = aiRaces["the read fails"] as (typeof aiRaces)[string];
  const refusedBy = async (
    first: "read" | "save",
    replies: Record<"read" | "save", Reply>,
  ) => {
    const shown = await opened(open);
    shown.tryAgain();
    shown.save();
    for (const call of [first, first === "read" ? "save" : "read"] as const)
      await shown.answer(call, replies[call]);
    const html = elements(shown.page.tree()).some((e) => e.props.onSiteToggle);
    return { settings: html, refusals: shown.refusals };
  };
  for (const first of ["read", "save"] as const) {
    it(`takes the settings away when the save is refused: the ${first} answers first`, async () => {
      const reached = replyOf(
        aiRaces["the save fails and the read reaches it"]
          ?.read as AiSettingsView,
      );
      assert.deepEqual(
        await refusedBy(first, { read: reached, save: replyOf("refused") }),
        { settings: false, refusals: ["refused"] },
      );
    });
  }
  it("takes the settings away when the read is refused before the save answers", async () => {
    assert.deepEqual(
      await refusedBy("read", {
        read: replyOf("refused"),
        save: replyOf(save),
      }),
      { settings: false, refusals: ["refused"] },
    );
  });
  it("leaves a refusal alone once a later save has answered", async () => {
    assert.deepEqual(
      await refusedBy("save", {
        read: replyOf("refused"),
        save: replyOf(save),
      }),
      { settings: true, refusals: [] },
    );
  });
});
