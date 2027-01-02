import assert from "node:assert/strict";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { AiFeature } from "@hum/session";
import type { Pool } from "pg";
import {
  type AiReceiptGateway,
  createAiGateway,
  parseAiConfig,
} from "../src/ai.ts";

// An AI provider whose headers and body arrive apart, and the site settings
// that change in between (#1800). Nothing here waits on a clock: each change
// runs to its end at its own point in the request.

export const MANAGED = parseAiConfig(
  {
    install: "cloud",
    managed: {
      id: "sample",
      label: "Sample provider",
      base_url: "https://ai.example.test",
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    },
  },
  { HUM_AI_MANAGED_KEY: "sample-key" },
);

export type Step = () => Promise<unknown>;
export type Moment =
  /** After Hum saw AI on, before the gateway takes the settings. */
  | "beforeSend"
  /** After the headers and the end of the send's own transaction. */
  | "afterHeaders"
  /** After the gateway gave the answer back, before the caller uses it. */
  | "afterAnswer";

export function gatedAi(pool: Pool, config = MANAGED) {
  const sent: { feature: string; data: Record<string, unknown> }[] = [];
  const steps: Partial<Record<Moment, Step>> = {};
  // A body that breaks off is an answer too, so a step that fails says so here.
  const failed: unknown[] = [];
  const take = async (moment: Moment) => {
    const step = steps[moment];
    delete steps[moment];
    await step?.().catch((error) => failed.push(error));
  };
  const real = createAiGateway({
    pool,
    config,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      const reply = ai.reply(sent.at(-1)?.data ?? {});
      return new Response(
        new ReadableStream(
          {
            // Asked for only once the gateway reads the body.
            async pull(controller) {
              await take("afterHeaders");
              controller.enqueue(
                new TextEncoder().encode(JSON.stringify(reply)),
              );
              controller.close();
            },
          },
          { highWaterMark: 0 },
        ),
      );
    },
  });
  const gateway: AiReceiptGateway = {
    ready: real.ready,
    async send(...request) {
      await take("beforeSend");
      const answer = await real.send(...request);
      await take("afterAnswer");
      assert.deepEqual(failed, []);
      return answer;
    },
  };
  const ai = {
    gateway,
    sent,
    reply: (_data: Record<string, unknown>): unknown => ({}),
    at(moment: Moment, step: Step) {
      steps[moment] = step;
    },
  };
  return ai;
}

/** What an Admin saves on the AI settings page. */
export const setAi = (
  pool: Pool,
  admin: string,
  site: string,
  change: {
    mode?: "on" | "off" | "local";
    features?: Partial<Record<AiFeature, boolean>>;
  },
) =>
  withActor(pool, admin, async (tx) => {
    // The settings page's own lock, which a send shares.
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`ai_setting:${site}`],
    );
    const { rows } = await tx.client.query<{ id: string; features: object }>(
      "SELECT id, features FROM site_ai_setting WHERE site_id = $1 AND deleted_at IS NULL",
      [site],
    );
    const old = rows[0];
    const fields = {
      ...(change.mode && { mode: change.mode }),
      features: { ...old?.features, ...change.features },
    };
    if (old) await updateRecord(tx, "site_ai_setting", old.id, fields);
    else
      await createRecord(tx, "site_ai_setting", {
        site_id: site,
        mode: "on",
        ...fields,
      });
  });

export interface Caller {
  ai: ReturnType<typeof gatedAi>;
  feature: AiFeature;
  /** Another feature of the same site, which this one doesn't need. */
  other?: AiFeature;
  set: (change: Parameters<typeof setAi>[3]) => Promise<unknown>;
  /** Asks afresh, about something not asked before. */
  ask: () => Promise<unknown>;
  /** Whether what the person was given holds anything from the AI. */
  given: (result: never) => boolean;
  /**
   * False where the caller uses the answer as soon as it has it: it waits for
   * nothing in between, so nothing can change there.
   */
  waits?: boolean;
  /** How much from the AI the database holds, where the caller keeps any. */
  kept?: () => Promise<number>;
}

/**
 * Every point of one request at which AI may go off, and what the person gets.
 * Each round first asks with nothing changed, so a withheld answer is never
 * just a broken one.
 */
export async function neverLate(caller: Caller) {
  const { ai, feature, other = "ask_hum", set, ask, kept } = caller;
  const { waits = true } = caller;
  const given = caller.given as (result: unknown) => boolean;
  const on = () => set({ mode: "on", features: { [feature]: true } });
  const late: string[] = [];
  const check = async (name: string, expected: boolean) => {
    const before = (await kept?.()) ?? 0;
    const sends = ai.sent.length;
    const result = await ask();
    const after = (await kept?.()) ?? 0;
    if (given(result) !== expected)
      late.push(`${name}: ${expected ? "nothing" : "the AI's answer"} given`);
    if (kept && after > before !== expected)
      late.push(`${name}: ${expected ? "nothing" : "the AI's answer"} kept`);
    await on();
    return ai.sent.length - sends;
  };
  const offs: [string, Step][] = [
    ["site off", () => set({ mode: "off" })],
    ["feature off", () => set({ features: { [feature]: false } })],
  ];
  await on();
  assert.ok((await check("nothing changed", true)) > 0, "it asks the AI");
  for (const [name, off] of offs) {
    ai.at("beforeSend", off);
    const sends = await check(`${name} before the send`, false);
    if (sends) late.push(`${name} before the send: ${sends} sent`);
  }
  const moments: Moment[] = ["afterHeaders"];
  if (waits) moments.push("afterAnswer");
  for (const moment of moments) {
    for (const [name, off] of offs) {
      ai.at(moment, off);
      await check(`${name} ${moment}`, false);
      ai.at(moment, async () => {
        await off();
        await on();
      });
      await check(`${name} and on again ${moment}`, false);
    }
    ai.at(moment, () => set({ features: { [other]: false } }));
    await check(`another feature off ${moment}`, true);
    await set({ features: { [other]: true } });
  }
  await check("asked afresh", true);
  assert.deepEqual(late, []);
}

/** Whether `n` queries came to wait for a lock here before `task` was over. Each look is a round trip, never a sleep. */
async function waiting(
  pool: Pool,
  n: number,
  task: Promise<unknown>,
): Promise<boolean> {
  let over = false;
  const end = () => {
    over = true;
  };
  task.then(end, end);
  for (let looks = 0; looks < 20_000 && !over; looks += 1) {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) >= n) return true;
  }
  assert.ok(over, "nobody waited for a lock");
  return false;
}

/** Runs `act` while an Admin's switch holds the AI settings, unsaved; then saves it. */
export async function whileSwitching<T>(
  pool: Pool,
  admin: string,
  site: string,
  off: { mode: "on" | "off"; features?: Partial<Record<AiFeature, boolean>> },
  act: () => Promise<T>,
): Promise<T> {
  let acting: Promise<T> | undefined;
  await withActor(pool, admin, async ({ client }) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`ai_setting:${site}`],
    );
    await client.query(
      `UPDATE site_ai_setting SET mode = $2, features = features || $3::jsonb
       WHERE site_id = $1`,
      [site, off.mode, JSON.stringify(off.features ?? {})],
    );
    acting = act();
    await waiting(pool, 1, acting);
  });
  return acting as Promise<T>;
}

/**
 * Starts `act`, stops it at a row `lock` holds, and starts the switch. Gives
 * what `act` answered, and whether the switch had to wait for it.
 */
export async function beforeSwitching<T>(
  pool: Pool,
  lock: [sql: string, params: unknown[]],
  act: () => Promise<T>,
  off: () => Promise<unknown>,
): Promise<{ answer: T; waited: boolean }> {
  const holder = await pool.connect();
  let acting: Promise<T>;
  let switching: Promise<unknown>;
  let waited = false;
  try {
    await holder.query("BEGIN");
    await holder.query(...lock);
    acting = act();
    await waiting(pool, 1, acting);
    switching = off();
    waited = await waiting(pool, 2, switching);
  } finally {
    await holder.query("COMMIT");
    holder.release();
  }
  const answer = await acting;
  await switching;
  return { answer, waited };
}
