import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { switchLook } from "../src/primitives.ts";
import type { SyncState } from "../src/shell/sync.ts";
import { platforms } from "./draw-part.ts";
import { at } from "./phone-purchases-1357-draw.ts";
import { heard, tap, typeIn } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// The purchasing settings: what they say in every state, and what a save whose
// answer was lost, or that Hum refused, leaves behind (#1357).

const settings = (more: object = {}) => ({
  currency: "USD",
  version: 3,
  limits: null as object | null,
  escalation_person_id: null as string | null,
  managers: [
    { id: "person-1", name: "Casey Morgan" },
    { id: "person-2", name: "Robin Ellis" },
  ],
  ...more,
});
type Answer = { kind: string; value?: unknown; error?: string };
const ok = (more: object = {}): Answer => ({
  kind: "ok",
  value: settings(more),
});
const lost: Answer = { kind: "unreachable" };
const refused = (error: string): Answer => ({ kind: "refused", error });
const limits = { "person-1": { request: "50000", order: "100000" } };

/** The screen after `steps`, answered with `answers` in turn. */
async function screen(
  platform: (typeof platforms)[number],
  answers: readonly Answer[],
  ...steps: ((drawn: Drawn) => void)[]
) {
  const left = [...answers];
  const sent: { method: string; body?: Record<string, unknown> }[] = [];
  const asked: string[] = [];
  const draw = at(
    "PurchaseApprovalSettingsScreen.tsx",
    "PurchaseApprovalSettingsScreen",
    {
      platform,
      extra: {
        ...session,
        w: session.purchaseCopy,
        switchLook,
        Switch: "View",
        Alert: { alert: (title: string) => asked.push(title) },
        apiCaller: () => async (_path: string, init: (typeof sent)[number]) => {
          sent.push(init);
          return left.shift() ?? new Promise(() => {});
        },
      },
    },
  );
  let closed = 0;
  let online = true;
  const site = { id: "site-1", name: "Main Plant" };
  const show = () =>
    draw({
      server: "http://localhost",
      token: "token",
      site,
      online,
      onClose: () => {
        closed += 1;
      },
    });
  const settle = async () => {
    for (let turn = 0; turn < 5; turn++) {
      show();
      await new Promise((done) => setImmediate(done));
    }
    return show();
  };
  const act = async (step: (drawn: Drawn) => void) => {
    step(show());
    return heard(await settle());
  };
  await settle();
  for (const step of steps) await act(step);
  return {
    lines: heard(await settle()),
    act,
    sent,
    asked,
    closed: () => closed,
    signal: async (now: boolean) => {
      online = now;
      return heard(await settle());
    },
  };
}
const press = (label: string) => (drawn: Drawn) => tap(drawn, label);
const casey = press("Casey Morgan");
const save = press("Save changes");
const refresh = press("Refresh");

const head = [
  "[Back to Settings]",
  "Purchasing",
  "# Limits and escalation",
  "Main Plant · USD",
];
const unknown =
  "Hum didn’t answer, so it isn’t known whether this change was saved. Check the recorded status before you try again.";
const escalation = (chosen: number, more = "") => [
  "Escalation manager",
  ...["No escalation manager", "Casey Morgan", "Robin Ellis"].map(
    (name, i) => `[${name}]${i === chosen ? " chosen" : ""}${more}`,
  ),
];
const buttons = (on: boolean) =>
  ["[Discard]", "[Save changes]"].map((name) => (on ? name : `${name} dimmed`));

for (const platform of platforms) {
  test(`${platform}: the purchasing settings open, take a change and save it`, async () => {
    const page = await screen(platform, [
      ok(),
      ok({ version: 4, escalation_person_id: "person-1" }),
    ]);
    assert.deepEqual(page.lines, [
      ...head,
      "[Approval limits]",
      ...escalation(0),
      ...buttons(false),
    ]);
    assert.deepEqual(await page.act(casey), [
      ...head,
      "[Approval limits]",
      ...escalation(1),
      ...buttons(true),
    ]);
    assert.deepEqual(await page.act(save), [
      ...head,
      "[Approval limits]",
      ...escalation(1),
      "Changes saved",
      ...buttons(false),
    ]);
    assert.deepEqual(page.sent[1]?.body, {
      currency: "USD",
      version: 3,
      limits: null,
      escalation_person_id: "person-1",
    });
  });

  test(`${platform}: each manager's limits are named, and a wrong amount says so`, async () => {
    const page = await screen(platform, [ok({ limits })]);
    const fields = (request: string) => [
      ...head,
      "[Approval limits] chosen",
      "Casey Morgan",
      `Casey Morgan, Request limit = ${request}`,
      "Casey Morgan, Order limit = 1000.00",
      "Robin Ellis",
      "Robin Ellis, Request limit = ()",
      "Robin Ellis, Order limit = ()",
      ...escalation(0),
    ];
    assert.deepEqual(page.lines, [...fields("500.00"), ...buttons(false)]);
    assert.deepEqual(
      await page.act((drawn) =>
        typeIn(drawn, "Casey Morgan, Request limit", "5x"),
      ),
      [
        ...fields("5x"),
        "Enter a valid amount for both limits, or leave both blank.",
        "[Discard]",
        "[Save changes] dimmed",
      ],
    );
    assert.deepEqual(await page.act(press("Discard")), [
      ...fields("500.00"),
      ...buttons(false),
    ]);
  });

  test(`${platform}: the purchasing settings say when they load, didn't load, have no signal or aren't this person's`, async () => {
    const top = [...head.slice(0, 3), "Main Plant"];
    const loading = await screen(platform, []);
    assert.deepEqual(loading.lines, [...top, "Loading purchasing settings…"]);

    const failed = await screen(platform, [lost, ok()]);
    assert.deepEqual(failed.lines, [
      ...top,
      "The purchasing settings didn’t load.",
      "[Retry]",
    ]);
    assert.ok((await failed.act(press("Retry"))).includes("[Casey Morgan]"));

    const denied = await screen(platform, [refused("role_refused")]);
    assert.deepEqual(denied.lines, [
      ...top,
      "This action is unavailable.",
      "[Retry]",
    ]);

    const page = await screen(platform, [ok()], casey);
    const offline = await page.signal(false);
    assert.ok(offline.includes("Reconnect before making changes."));
    assert.ok(offline.includes("[Casey Morgan] chosen dimmed"));
    assert.ok(offline.includes("[Save changes] dimmed"));
    assert.deepEqual((await page.signal(true)).slice(-2), buttons(true));
  });

  test(`${platform}: a save whose answer was lost is read again before it can be sent again`, async () => {
    const page = await screen(
      platform,
      [ok(), lost, lost, ok(), ok({ version: 4 })],
      casey,
      save,
    );
    const waiting = [
      ...head,
      "[Approval limits] dimmed",
      ...escalation(1, " dimmed"),
      unknown,
      "[Refresh]",
      ...buttons(false),
    ];
    assert.deepEqual(page.lines, waiting);
    // Not read yet: still not known.
    assert.deepEqual(await page.act(refresh), waiting);
    // As it was before: not saved, and what was chosen is kept.
    assert.deepEqual((await page.act(refresh)).slice(-7), [
      ...escalation(1),
      "That didn’t save. Try again.",
      ...buttons(true),
    ]);
    await page.act(save);
    assert.deepEqual(
      page.sent.map(({ method }) => method),
      ["GET", "PUT", "GET", "GET", "PUT"],
    );
  });

  test(`${platform}: a save that arrived after all reads as saved, and someone else's is not overwritten`, async () => {
    const arrived = await screen(
      platform,
      [ok(), lost, ok({ version: 4, escalation_person_id: "person-1" })],
      casey,
      save,
      refresh,
    );
    assert.deepEqual(arrived.lines.slice(-3), [
      "Changes saved",
      ...buttons(false),
    ]);

    const other = await screen(
      platform,
      [ok(), lost, ok({ version: 4, escalation_person_id: "person-2" })],
      casey,
      save,
      refresh,
    );
    assert.deepEqual(other.lines.slice(-8), [
      ...escalation(1),
      "These settings changed. Reload before saving.",
      "[Discard and reload]",
      "[Discard]",
      "[Save changes] dimmed",
    ]);
  });

  test(`${platform}: a refused save says what to do, and no access leaves nothing on the page`, async () => {
    const stale = await screen(
      platform,
      [
        ok(),
        refused("version_changed"),
        ok({ version: 4, escalation_person_id: "person-2" }),
      ],
      casey,
      save,
    );
    assert.deepEqual(stale.lines.slice(-4), [
      "These settings changed. Reload before saving.",
      "[Discard and reload]",
      "[Discard]",
      "[Save changes] dimmed",
    ]);
    assert.deepEqual(await stale.act(press("Discard and reload")), [
      ...head,
      "[Approval limits]",
      ...escalation(2),
      ...buttons(false),
    ]);

    const wrong = await screen(
      platform,
      [ok(), refused("invalid_request")],
      casey,
      save,
    );
    assert.deepEqual(wrong.lines.slice(-3), [
      "This change didn’t go through. Check what you entered and try again.",
      ...buttons(true),
    ]);

    const gone = await screen(
      platform,
      [ok({ limits }), refused("role_refused")],
      casey,
      save,
    );
    assert.deepEqual(gone.lines, [
      ...head.slice(0, 3),
      "Main Plant",
      "This action is unavailable.",
      "[Retry]",
    ]);
  });

  // They lie over the shell, so they carry its status in their own bar (#241).
  test(`${platform}: the purchasing settings show the sync pill while sync needs attention`, () => {
    const bar = (sync: SyncState) =>
      heard(
        at(
          "PurchaseApprovalSettingsScreen.tsx",
          "PurchaseApprovalSettingsScreen",
          {
            platform,
            extra: {
              ...session,
              w: session.purchaseCopy,
              switchLook,
              Switch: "View",
              apiCaller: () => () => new Promise(() => {}),
              useShellStatus: () => ({ sync }),
            },
          },
        )({
          server: "http://localhost",
          token: "token",
          site: { id: "site-1", name: "Main Plant" },
          online: true,
          onClose: () => {},
        }),
      );
    const synced = bar({ kind: "synced", ago: "just-now" });
    const waiting = bar({ kind: "queued", count: 2 });
    const pill = waiting.filter((line) => !synced.includes(line));
    assert.equal(pill.length, 1, waiting.join(" | "));
    assert.match(pill[0] as string, /^\[Sync: Queued, 2 changes\]/);
  });

  test(`${platform}: leaving with unsaved purchasing settings asks first`, async () => {
    const page = await screen(platform, [ok()]);
    await page.act(press("Back to Settings"));
    assert.equal(page.closed(), 1);
    await page.act(casey);
    await page.act(press("Back to Settings"));
    assert.equal(page.closed(), 1);
    assert.deepEqual(page.asked, ["Discard unsaved purchasing settings?"]);
  });
}
