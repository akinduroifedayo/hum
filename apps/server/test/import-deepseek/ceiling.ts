import assert from "node:assert/strict";
import { families } from "./corpus/registry.ts";
import type { Packet } from "./packets.ts";
import { RULE } from "./rule.ts";
import type { Route, Shown } from "./run.ts";
import { type Answered, same, scoreHumRules } from "./score.ts";
import { modelJobs, type Target } from "./targets.ts";

/**
 * What Hum shows when every answer is right. Hum hides a right answer that
 * its cells don't bear out, and one that changes nothing, so no model can
 * score those. It also tries Hum's own rules on answers they can rely on.
 *
 * This reads the keys and sends nothing: `send` answers in this process.
 */
export async function ceilingOf(
  send: { fetch: typeof fetch },
  routes: readonly Route[],
  targets: readonly Target[],
) {
  const right = ({ id, feature }: Packet) => {
    const own = targets.filter(
      (t) => t.request === id && t.answer !== null && !t.kept_back,
    );
    return feature === "ask_hum"
      ? { facts: own[0]?.answer ?? [] }
      : {
          proposals: own.map(({ target, answer }) => ({
            target,
            values: answer,
            reason: "The hand key says so.",
          })),
        };
  };
  const shown: Shown[] = [];
  for (const route of routes) {
    send.fetch = async (_url, init) =>
      init?.method === "POST"
        ? Response.json(right(route.packet))
        : new Response();
    const seen = await route.ask();
    assert.ok(seen && !seen.refused, `Hum refused the key: ${route.packet.id}`);
    shown.push({ request: route.packet.id, trial: 1, ...seen });
  }
  const answered = targets.map(
    (target): Answered => ({
      ...target,
      stray: false,
      raw: [target.answer],
      survived: [target.answer],
    }),
  );
  const isShown = ({ request, target, answer }: Target) => {
    const seen = shown.find((s) => s.request === request);
    return (
      answer !== null &&
      (seen?.facts != null || same(seen?.placed.get(target) ?? null, answer))
    );
  };
  return {
    jobs: modelJobs.flatMap((job) =>
      (["calibration", "held-out"] as const).map((group) => {
        const own = targets.filter(
          (t) => t.job === job && t.group === group && isShown(t),
        );
        const distinct_contents = new Set(own.map((t) => t.content)).size;
        return {
          job,
          group,
          can_be_shown: own.length,
          families: new Set(own.map((t) => t.family)).size,
          distinct_contents,
          short_of_149: Math.max(
            0,
            RULE.sure_answers_for_the_bound - distinct_contents,
          ),
        };
      }),
    ),
    hum_rules: scoreHumRules(families, answered, shown),
  };
}
export type Ceiling = Awaited<ReturnType<typeof ceilingOf>>;
