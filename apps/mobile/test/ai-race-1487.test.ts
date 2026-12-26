import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { AiSettingsView } from "@hum/session";
import {
  type AiRace,
  type AiShown,
  aiRaces,
} from "../../../packages/session/test/ai-race-fixture.ts";
import { platforms } from "./draw-part.ts";
import { NOW, type Reply, settle } from "./phone-settings-1361-draw.ts";

// Try again and a feature save under way together on Manage › AI settings
// (#1487). The phone keeps Try again on while a save is under way, so either
// can start first. Each answer waits until the test lets it go.

// Nothing here moves the clock, so no retry starts by itself.
mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
const { AI, showAi } = await import("./phone-settings-1361-samples.ts");

const TITLES: Record<AiShown, string> = {
  on: "AI is on",
  off: "AI is off for this site",
  unreachable: "AI provider couldn’t be reached",
  "set up again": "AI provider must be set up again",
};
const replyOf = (answer: AiRace["read"]): Reply =>
  answer === "fails"
    ? { status: 400, body: { error: "bad_request" } }
    : { body: answer };

type Call = "read" | "save";
const taps = { read: "Try again", save: "Ask Hum" } as const;

/** Starts both calls in one order and answers them in another. */
async function raced(
  open: AiSettingsView,
  replies: Record<Call, Reply>,
  look: { platform: (typeof platforms)[number] },
  starts: readonly Call[],
  answers: readonly Call[],
) {
  const lost: string[] = [];
  const screen = await showAi(
    look,
    { [`GET ${AI}`]: { body: open } },
    { onLost: (error: string) => lost.push(error) },
  );
  const held = new Map<Call, (reply: Reply) => void>();
  const hum = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init: RequestInit = {}) => {
    const { pathname } = new URL(String(input));
    const call: Call | null =
      pathname === AI ? "read" : pathname === `${AI}/features` ? "save" : null;
    if (!call) return hum(input as string, init);
    return new Promise<Response>((answer) =>
      held.set(call, (reply) => {
        assert.ok(typeof reply === "object" && "body" in reply);
        answer(Response.json(reply.body, { status: reply.status ?? 200 }));
      }),
    );
  }) as typeof fetch;
  // A lost token has no Try again: coming back online asks instead.
  const waits = open.status.kind !== "unavailable" || open.saved === null;
  for (const call of starts) {
    if (call === "read" && waits) {
      await screen.with({ connection: "offline" });
      await screen.with({ connection: "online" });
    } else await screen.tap(taps[call]);
  }
  for (const call of answers) {
    const answer = held.get(call);
    assert.ok(answer, `a ${call} is under way`);
    answer(replies[call]);
    await settle();
    await screen.with({});
  }
  return { says: screen.says(), drawn: screen.drawn(), lost };
}

const READ = ["read", "save"] as const;
const SAVE = ["save", "read"] as const;

describe("Try again with a feature save on the phone", () => {
  for (const platform of platforms)
    for (const [name, one] of Object.entries(aiRaces))
      for (const starts of [READ, SAVE])
        for (const answers of [READ, SAVE])
          it(`${name}: the ${starts[0]} starts and the ${answers[0]} answers first, ${platform}`, async () => {
            const { says, drawn, lost } = await raced(
              one.open,
              { read: replyOf(one.read), save: replyOf(one.save) },
              { platform },
              starts,
              answers,
            );
            const { end } = one;
            for (const title of Object.values(TITLES))
              assert.equal(
                says.includes(title),
                title === TITLES[end.shown],
                title,
              );
            assert.equal(
              says.includes("[Try again]"),
              end.shown === "unreachable",
            );
            const switches = Object.fromEntries(
              drawn.parts.flatMap(({ props }) => {
                const state = props.state as { checked?: boolean } | undefined;
                return state?.checked === undefined
                  ? []
                  : [[props.label, state.checked]];
              }),
            );
            if (end.shown !== "off") {
              assert.equal(switches["Ask Hum"], !end.off.includes("ask_hum"));
              assert.equal(
                switches["Week drafts"],
                !end.off.includes("week_drafts"),
              );
            }
            assert.deepEqual(lost, []);
          });

  for (const platform of platforms)
    it(`shows what a save alone was answered, from an older copy of the database, ${platform}`, async () => {
      const copy = aiRaces[
        "an older copy of the database answers, and reaches it"
      ] as AiRace;
      const { drawn } = await raced(
        copy.open,
        { read: replyOf(copy.read), save: replyOf(copy.save) },
        { platform },
        ["save"],
        ["save"],
      );
      const on = (label: string) =>
        drawn.parts.flatMap(({ props }) => {
          const state = props.state as { checked?: boolean } | undefined;
          return props.label === label && state ? [state.checked] : [];
        });
      assert.deepEqual([on("Ask Hum"), on("Week drafts")], [[false], [true]]);
    });

  const { open, save } = aiRaces["the read fails"] as AiRace;
  const refused: Reply = { status: 403, body: { error: "not_allowed" } };
  const ended: Reply = { status: 401, body: { error: "session_ended" } };
  const saved = replyOf(save);
  const settingsShown = (says: string[]) =>
    says.some((line) => line.includes("Ask Hum"));
  for (const platform of platforms)
    for (const starts of [READ, SAVE]) {
      const from = `the ${starts[0]} starts first, ${platform}`;
      for (const answers of [READ, SAVE])
        it(`takes the settings away when the save is refused and the ${answers[0]} answers first: ${from}`, async () => {
          const { says } = await raced(
            open,
            {
              read: {
                body: {
                  ...open,
                  status: {
                    kind: "ready",
                    provider: { id: "shed", label: "Shed server" },
                  },
                },
              },
              save: refused,
            },
            { platform },
            starts,
            answers,
          );
          assert.equal(settingsShown(says), false);
        });
      it(`leaves a refused read alone once the save has answered: ${from}`, async () => {
        const { says } = await raced(
          open,
          { read: refused, save: saved },
          { platform },
          starts,
          SAVE,
        );
        assert.equal(settingsShown(says), true);
      });
      it(`leaves a signed-out read alone once the save has answered: ${from}`, async () => {
        const { lost } = await raced(
          open,
          { read: ended, save: saved },
          { platform },
          starts,
          SAVE,
        );
        assert.deepEqual(lost, []);
      });
    }
});
