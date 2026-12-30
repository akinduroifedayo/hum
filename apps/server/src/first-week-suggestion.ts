import { isDeepStrictEqual } from "node:util";
import {
  FIRST_WEEK_NAMED,
  type FirstWeek,
  type FirstWeekAsk,
  type FirstWeekFact,
  type FirstWeekRefusal,
  type FirstWeekStepState,
  type FirstWeekSuggestion,
  firstWeekChoice,
  firstWeekFactSteps,
  firstWeekFacts,
  firstWeekProgress,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { AiGateway } from "./ai.ts";
import { readSnapshot } from "./backlog.ts";

const NOT_FOUND: FirstWeekRefusal = { error: "not_found" };

const FEATURE = "first_week_suggestions";

/** Long enough for a slow model, whose answer a page's next check then shows: Hum's pages wait three seconds. */
const TIMEOUT_MS = 10_000;

/** How long a page's own checks leave a provider alone that failed on the same question. */
const RETRY_MS = 5 * 60_000;

type KnownStep = Extract<FirstWeekStepState, { known: true }>;

type Fact = Omit<FirstWeekSuggestion, "site_id" | "step" | "written_at"> & {
  /** Changes with any counted record's code, or its critical assets' codes and names. */
  digest: string | null;
};

/** Who asks, and from which session. A program inside Hum has none. */
interface Caller {
  person: string;
  session?: string | undefined;
}

interface Found {
  /** A restored Hum can reach the same ids and versions with other settings and records behind them. */
  install: string;
  site_id: string;
  /** Changes with the person's access here, so a role lost and given back is another one. */
  access: string;
  /** The AI settings' version, so off and on again still reads as a change. */
  settings: string;
  ask: FirstWeekAsk;
  facts: Fact[];
}

/** SQL: asset `a` is at Criticality A, which one answer of 5 sets. */
// i18n-ignore: SQL syntax
export const CRITICAL = `coalesce(jsonb_path_exists(a.criticality, '$.* ? (@ == 5)'), false)`;

/** SQL: asset `a` as the suggestion names it. */
const NAMED = `jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name)`;

/** SQL: the live PMs at site $1 that `holds`, each with its critical assets, a route's stops included. */
const pmsWhere = (holds: string) =>
  // i18n-ignore: SQL syntax
  `SELECT p.id, p.code, coalesce(on_critical.assets, '[]') AS critical
   FROM pm p LEFT JOIN asset own ON own.id = p.asset_id
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(${NAMED} ORDER BY a.id) AS assets FROM asset a
     WHERE a.id = ANY (ARRAY(
         SELECT p.asset_id UNION ALL
         SELECT (stop ->> 'asset_id')::uuid FROM jsonb_array_elements(p.checkpoints) stop))
       AND a.site_id = p.site_id AND a.deleted_at IS NULL AND a.undone_at IS NULL
       AND a.state <> 'retired'
       AND ${CRITICAL}) on_critical ON true
   WHERE p.site_id = $1 AND p.deleted_at IS NULL AND p.switched_off AND ${holds}
     AND NOT coalesce((p.schedule ->> 'ended')::boolean, false)
     AND own.state IS DISTINCT FROM 'retired' AND own.undone_at IS NULL`;

/** The records of each fact, over the same ones the list counts, and whether their number fits its counts. */
const FACTS: Record<
  FirstWeekFact,
  {
    kind: "asset" | "pm";
    records: string;
    fits: (step: KnownStep, total: number) => boolean;
  }
> = {
  assets_unlabelled: {
    kind: "asset",
    records: `SELECT a.id, a.code,
        CASE WHEN ${CRITICAL} THEN jsonb_build_array(${NAMED}) ELSE '[]' END AS critical
      FROM asset a
      WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
        AND a.state <> 'retired'
        AND (a.id::text IN (
          SELECT entry ->> 'id' FROM label_print l, jsonb_array_elements(l.entries) entry
          WHERE l.site_id = $1 AND entry ->> 'kind' = 'asset')) IS NOT TRUE`,
    fits: ({ step, counts }, total) =>
      step === "labels" && total === counts.assets - counts.labelled,
  },
  imported_pms_off: {
    kind: "pm",
    records: pmsWhere("p.switched_off_by_import"),
    fits: ({ step, counts }, total) =>
      step === "pms" && total === counts.imported_off,
  },
  copied_pms_off: {
    kind: "pm",
    records: pmsWhere("p.not_switched_on_yet"),
    fits: ({ step, counts }, total) =>
      step === "pms" && total <= counts.pms - counts.on - counts.imported_off,
  },
};

async function readFact(
  db: PoolClient,
  site: string,
  fact: FirstWeekFact,
): Promise<Fact> {
  const { kind, records } = FACTS[fact];
  const { rows } = await db.query<Omit<Fact, "fact">>(
    `WITH item AS (${records}),
     hit AS (SELECT DISTINCT asset FROM item, jsonb_array_elements(critical) asset)
     SELECT count(*)::int AS total,
       (count(*) FILTER (WHERE critical <> '[]'))::int AS critical,
       (SELECT count(*)::int FROM hit) AS critical_assets,
       (SELECT coalesce(jsonb_agg(asset ORDER BY asset ->> 'code'), '[]')
        FROM (SELECT asset FROM hit ORDER BY asset ->> 'code' LIMIT $2) named) AS assets,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', $3::text, 'id', id, 'code', code)
                 ORDER BY critical = '[]', code), '[]')
        FROM (SELECT * FROM item ORDER BY critical = '[]', code LIMIT $2) linked) AS sources,
       md5(string_agg(jsonb_build_array(id, code, critical)::text, ',' ORDER BY id)) AS digest
     FROM item`,
    [site, FIRST_WEEK_NAMED, kind],
  );
  if (!rows[0]) throw new Error("a count answered no row");
  return { fact, ...rows[0] };
}

/**
 * The versions of everything the caller's access to the site rests on, or null
 * once their session has ended. Versions only go up, and a membership given
 * back is a new row, so no two spells of access look the same.
 */
async function accessNow(
  db: PoolClient,
  { person, session }: Caller,
  site: string,
): Promise<string | null> {
  const { rows } = await db.query<{ access: string }>(
    `SELECT jsonb_build_array(p.version, s.version,
         (SELECT jsonb_agg(jsonb_build_array(m.id, m.version) ORDER BY m.id)
          FROM site_member m WHERE m.site_id = s.id AND m.person_id = p.id::text))::text AS access
     FROM person p, site s
     WHERE p.id = $1 AND s.id = $2 AND ($3::uuid IS NULL OR EXISTS (
       SELECT 1 FROM auth_session a
       WHERE a.id = $3 AND a.person_id = p.id AND a.deleted_at IS NULL))`,
    [person, site, session ?? null],
  );
  return rows[0]?.access ?? null;
}

/** The site's AI settings as they stand, or null when this feature isn't sent anywhere. */
async function settingsNow(db: PoolClient, gateway: AiGateway, site: string) {
  if (!(await gateway.ready(site, FEATURE, db))) return null;
  const { rows } = await db.query<{ settings: string }>(
    `SELECT coalesce(string_agg(id::text || ':' || version::text, ','), '') AS settings
     FROM site_ai_setting WHERE site_id = $1 AND deleted_at IS NULL`,
    [site],
  );
  return rows[0]?.settings ?? null;
}

const payloadOf = ({ step, counts, facts }: FirstWeekAsk) => ({
  step,
  counts: JSON.stringify(counts),
  facts: facts.map((fact) => JSON.stringify(fact)),
});

/**
 * The first week's AI suggestion (#1500, AI rule 15), for the first Admin
 * about their next step. It writes nothing and reorders nothing. Null, with
 * no reason given, whenever there is nothing Hum can stand behind.
 */
export function createFirstWeekSuggestions({
  pool,
  firstWeek,
  gateway,
  now = Date.now,
  timeoutMs = TIMEOUT_MS,
}: {
  pool: Pool;
  firstWeek: {
    /** The list from this transaction, only while it is the person's own, writing nothing. */
    look(client: PoolClient, person: string): Promise<FirstWeek | null>;
  };
  gateway: AiGateway;
  now?: () => number;
  timeoutMs?: number;
}) {
  /** The last answer about each site's step, with all it was asked about. */
  const answered = new Map<
    string,
    { asked: Found; suggestion: FirstWeekSuggestion | null }
  >();
  /** The last question about each site's step that got no usable answer, and when. */
  const failed = new Map<string, { asked: Found; at: number }>();
  /** What the AI is being asked now, so two open pages ask once. */
  const asking = new Set<{ asked: Found; done: Promise<void> }>();

  const questionOf = ({ site_id, ask }: Found) => `${site_id}:${ask.step}`;

  /**
   * The next step's facts that give a reason, from one moment of the database;
   * null when there are none, or no AI to pick one. It writes nothing.
   */
  async function find(
    client: PoolClient,
    caller: Caller,
  ): Promise<Found | FirstWeekRefusal | null> {
    const list = await firstWeek.look(client, caller.person);
    if (!list) return NOT_FOUND;
    const access = await accessNow(client, caller, list.site_id);
    if (access === null) return NOT_FOUND;
    if (list.hidden) return null;
    const { next } = firstWeekProgress(list.steps);
    const step = list.steps.find((each) => each.step === next);
    const kinds = firstWeekFacts.filter(
      (fact) => firstWeekFactSteps[fact] === next,
    );
    if (!step?.known || kinds.length === 0) return null;
    const settings = await settingsNow(client, gateway, list.site_id);
    if (settings === null) return null;
    const read: Fact[] = [];
    for (const kind of kinds)
      read.push(await readFact(client, list.site_id, kind));
    // A suggestion never says another number than the step's own line does.
    if (!read.every(({ fact, total }) => FACTS[fact].fits(step, total)))
      return null;
    const facts = read.filter(({ critical }) => critical > 0);
    if (facts.length === 0) return null;
    return {
      install: list.install,
      site_id: list.site_id,
      access,
      settings,
      ask: {
        step: step.step,
        counts: step.counts,
        facts: facts.map(({ fact, total, critical }) => ({
          fact,
          total,
          critical,
        })),
      },
      facts,
    };
  }
  const findNow = (caller: Caller) =>
    readSnapshot(pool, (client) => find(client, caller));

  /**
   * Has the AI pick, and keeps an answer it could give. An answer from before
   * anything changed is about a question nobody has now, so it isn't kept.
   */
  async function choose(caller: Caller, asked: Found): Promise<void> {
    const { site_id, ask, facts } = asked;
    const sent = await gateway.send(
      site_id,
      FEATURE,
      payloadOf(ask),
      AbortSignal.timeout(timeoutMs),
      undefined,
      undefined,
      undefined,
      undefined,
      async (client) => isDeepStrictEqual(await find(client, caller), asked),
    );
    // Never sent, so the AI failed at nothing.
    if (!sent.sent && sent.reason !== "unreachable") return;
    if (!isDeepStrictEqual(await findNow(caller), asked)) return;
    const body =
      sent.sent && sent.status >= 200 && sent.status < 300 ? sent.body : null;
    const choice = firstWeekChoice(body, ask);
    const chosen = facts.find(({ fact }) => fact === choice);
    if (!chosen && !isDeepStrictEqual(body, { fact: null })) {
      failed.set(questionOf(asked), { asked, at: now() });
      return;
    }
    let suggestion: FirstWeekSuggestion | null = null;
    if (chosen) {
      const { digest: _, ...fact } = chosen;
      suggestion = {
        site_id,
        step: ask.step,
        ...fact,
        written_at: new Date(now()).toISOString(),
      };
    }
    answered.set(questionOf(asked), { asked, suggestion });
  }

  /** What was kept, only where everything it was asked about is the same. */
  const keptFor = <T extends { asked: Found }>(
    kept: Map<string, T>,
    asked: Found,
  ): T | null => {
    const last = kept.get(questionOf(asked));
    return last && isDeepStrictEqual(last.asked, asked) ? last : null;
  };

  return {
    /**
     * `automatic`: a page checks by itself. It asks the AI about anything new,
     * but doesn't keep asking what the AI has just failed to answer.
     */
    async suggest(
      caller: Caller,
      { automatic = false } = {},
    ): Promise<{ suggestion: FirstWeekSuggestion | null } | FirstWeekRefusal> {
      const asked = await findNow(caller);
      if (!asked) return { suggestion: null };
      if ("error" in asked) return asked;
      const kept = keptFor(answered, asked);
      if (kept) return { suggestion: kept.suggestion };
      const failure = automatic ? keptFor(failed, asked) : null;
      if (failure && now() - failure.at < RETRY_MS) return { suggestion: null };

      let job = [...asking].find((each) =>
        isDeepStrictEqual(each.asked, asked),
      );
      if (!job) {
        job = { asked, done: choose(caller, asked) };
        asking.add(job);
      }
      try {
        await job.done;
      } finally {
        asking.delete(job);
      }
      // The answer is about what was sent, so it goes if anything changed since.
      const current = await findNow(caller);
      if (current && "error" in current) return current;
      if (!isDeepStrictEqual(current, asked)) return { suggestion: null };
      return { suggestion: keptFor(answered, asked)?.suggestion ?? null };
    },
  };
}

export type FirstWeekSuggestions = ReturnType<
  typeof createFirstWeekSuggestions
>;
