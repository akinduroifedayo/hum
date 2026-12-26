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
import { heldList, rolesAt } from "./access.ts";
import type { AiGateway } from "./ai.ts";
import { readSnapshot } from "./backlog.ts";

const NOT_FOUND: FirstWeekRefusal = { error: "not_found" };

const FEATURE = "first_week_suggestions";

/** Long enough for a slow model, which the next visit then shows at once: Hum's pages wait three seconds. */
const TIMEOUT_MS = 10_000;

type KnownStep = Extract<FirstWeekStepState, { known: true }>;

type Fact = Omit<FirstWeekSuggestion, "site_id" | "step" | "written_at"> & {
  /** Changes with any counted record's code, or its critical assets' codes and names. */
  digest: string | null;
};

interface Found {
  /** A restored Hum can reach the same ids and versions with other settings and records behind them. */
  install: string;
  site_id: string;
  /** The AI settings' version, so off and on again still reads as a change. */
  settings: string;
  ask: FirstWeekAsk;
  facts: Fact[];
}

/** SQL: asset `a` is at Criticality A, which one answer of 5 sets. */
// i18n-ignore: SQL syntax
const CRITICAL = `coalesce(jsonb_path_exists(a.criticality, '$.* ? (@ == 5)'), false)`;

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
       AND a.site_id = p.site_id AND a.deleted_at IS NULL AND a.state <> 'retired'
       AND ${CRITICAL}) on_critical ON true
   WHERE p.site_id = $1 AND p.deleted_at IS NULL AND p.switched_off AND ${holds}
     AND NOT coalesce((p.schedule ->> 'ended')::boolean, false)
     AND own.state IS DISTINCT FROM 'retired'`;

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
      WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.state <> 'retired'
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

/** Whether the list at `site` is still this person's, and they are still an Admin there. */
async function ownsList(db: PoolClient, person: string, site: string) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM first_week_list l JOIN site s ON s.id = l.site_id AND s.deleted_at IS NULL
     WHERE l.person_id::text = $1 AND l.site_id = $2 AND NOT hum_is_agent($1)`,
    [person, site],
  );
  return (
    rowCount === 1 &&
    heldList(await rolesAt(db, person, site)).includes("Admin")
  );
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
  firstWeek: { read(person: string): Promise<FirstWeek | null> };
  gateway: AiGateway;
  now?: () => number;
  timeoutMs?: number;
}) {
  /** The last answer for each site's step, so the AI isn't asked the same question again. */
  const answered = new Map<
    string,
    { asked: Found; suggestion: FirstWeekSuggestion | null }
  >();

  /** The next step's facts that give a reason; null when there are none, or no AI to pick one. */
  async function find(
    person: string,
  ): Promise<Found | FirstWeekRefusal | null> {
    const list = await firstWeek.read(person);
    if (!list) return NOT_FOUND;
    if (list.hidden) return null;
    const { next } = firstWeekProgress(list.steps);
    const step = list.steps.find((each) => each.step === next);
    const kinds = firstWeekFacts.filter(
      (fact) => firstWeekFactSteps[fact] === next,
    );
    if (!step?.known || kinds.length === 0) return null;
    const read = await readSnapshot(pool, async (client) => {
      if (!(await ownsList(client, person, list.site_id))) return NOT_FOUND;
      const settings = await settingsNow(client, gateway, list.site_id);
      if (settings === null) return null;
      const facts: Fact[] = [];
      for (const kind of kinds)
        facts.push(await readFact(client, list.site_id, kind));
      return { settings, facts };
    });
    if (!read || "error" in read) return read;
    // A number that doesn't fit the list's own means the site changed between the two reads.
    if (!read.facts.every(({ fact, total }) => FACTS[fact].fits(step, total)))
      return null;
    const facts = read.facts.filter(({ critical }) => critical > 0);
    if (facts.length === 0) return null;
    return {
      install: list.install,
      site_id: list.site_id,
      settings: read.settings,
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

  return {
    async suggest(
      person: string,
    ): Promise<{ suggestion: FirstWeekSuggestion | null } | FirstWeekRefusal> {
      const asked = await find(person);
      if (!asked) return { suggestion: null };
      if ("error" in asked) return asked;
      const { site_id, ask, facts } = asked;
      const question = `${site_id}:${ask.step}`;
      const last = answered.get(question);
      if (last && isDeepStrictEqual(last.asked, asked))
        return { suggestion: last.suggestion };

      const sent = await gateway.send(
        site_id,
        FEATURE,
        payloadOf(ask),
        AbortSignal.timeout(timeoutMs),
      );
      // The answer is about what was sent, so it goes if anything changed since.
      const current = await find(person);
      if (current && "error" in current) return current;
      if (
        !isDeepStrictEqual(current, asked) ||
        !sent.sent ||
        sent.status < 200 ||
        sent.status >= 300
      )
        return { suggestion: null };
      const choice = firstWeekChoice(sent.body, ask);
      const chosen = facts.find(({ fact }) => fact === choice);
      if (!chosen) {
        if (isDeepStrictEqual(sent.body, { fact: null }))
          answered.set(question, { asked, suggestion: null });
        return { suggestion: null };
      }
      const { digest: _, ...fact } = chosen;
      const suggestion = {
        site_id,
        step: ask.step,
        ...fact,
        written_at: new Date(now()).toISOString(),
      };
      answered.set(question, { asked, suggestion });
      return { suggestion };
    },
  };
}

export type FirstWeekSuggestions = ReturnType<
  typeof createFirstWeekSuggestions
>;
