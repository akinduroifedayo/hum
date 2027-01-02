import { isDeepStrictEqual } from "node:util";
import { withActor } from "@hum/db";
import { forReader, t } from "@hum/i18n/server";
import {
  type LabelRef,
  MATCH_WORDS_SHARED,
  type MatchDraft,
  matchWords,
  type RequestMatch,
  type RequestSuggestion,
  requestSuggestionOf,
  urgencySuggestionOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { type AiGateway, aiPeriod, stillUsable } from "./ai.ts";

type Db = Pool | PoolClient;

interface SourceRequest {
  id: string;
  version: number;
  description: string;
  asset_id: string | null;
  location_id: string;
  asset: string | null;
  location: string;
}

interface Compare {
  id: string;
  context: string;
}

const feature = "triage_suggestions";
const duplicateReasonKeys = {
  asset: "server.request-suggestions.duplicateReason.asset",
  location: "server.request-suggestions.duplicateReason.location",
} as const;

type DuplicateReasonKey =
  (typeof duplicateReasonKeys)[keyof typeof duplicateReasonKeys];

/**
 * Candidates sharing enough words with `source`, best first. `size` is
 * what the shared words are measured against, from both texts' word counts.
 */
function ranked<T extends Compare>(
  source: string,
  candidates: readonly T[],
  size: (a: number, b: number) => number,
  least: number,
) {
  const text = matchWords(source);
  return candidates
    .map((candidate) => {
      const words = matchWords(candidate.context);
      const shared = [...text].filter((word) => words.has(word));
      return {
        candidate,
        shared,
        score: shared.length / Math.max(size(text.size, words.size), 1),
      };
    })
    .filter(
      ({ shared, score }) =>
        shared.length >= MATCH_WORDS_SHARED && score >= least,
    )
    .sort((a, b) => b.score - a.score || b.shared.length - a.shared.length);
}

function match(source: string, candidates: readonly Compare[]) {
  const best = ranked(source, candidates, Math.max, 0.3)[0];
  return best && { id: best.candidate.id, shared: best.shared };
}

/** The most matches a draft gets. The form has to stay quick to send. */
const DRAFT_MATCHES = 3;

/**
 * The waiting requests like a draft, about the same asset, or the same place
 * when it names no asset. The caller has checked that the person may read
 * every request at the site. It uses no AI and writes nothing.
 *
 * A draft is a few words while it is typed, so the shared words are measured
 * against the shorter text: triage compares two finished ones.
 */
export async function requestsLikeDraft(
  db: Db,
  site: string,
  ref: LabelRef,
  draft: MatchDraft,
): Promise<RequestMatch[]> {
  const asset = ref.kind === "asset";
  const waiting = await db.query<Compare & { created_at: Date }>(
    `SELECT id::text, description AS context, created_at FROM request
     WHERE site_id = $1 AND ${asset ? "asset_id = $2" : "location_id = $2 AND asset_id IS NULL"}
       AND id IS DISTINCT FROM $3::uuid AND deleted_at IS NULL AND state = 'sent'
     ORDER BY created_at DESC, id LIMIT 100`,
    [site, ref.id, draft.draft_id],
  );
  return ranked(draft.description, waiting.rows, Math.min, 0.5)
    .slice(0, DRAFT_MATCHES)
    .map(({ candidate }) => ({
      id: candidate.id,
      description: candidate.context,
      sent_at: candidate.created_at.toISOString(),
    }));
}

async function sourceOf(
  db: Db,
  site: string,
  id: string,
): Promise<SourceRequest | undefined> {
  const found = await db.query<SourceRequest>(
    `SELECT r.id, r.version, r.description, r.asset_id, r.location_id, a.name AS asset, l.name AS location
       FROM request r JOIN location l ON l.id = r.location_id
       LEFT JOIN asset a ON a.id = r.asset_id AND a.site_id = r.site_id
      WHERE r.site_id = $1 AND r.id = $2 AND r.state = 'sent' AND r.deleted_at IS NULL`,
    [site, id],
  );
  return found.rows[0];
}

async function proposalOf(db: Db, site: string, source: SourceRequest) {
  const result = await db.query<{
    proposal: unknown;
    duplicate_reason_key: DuplicateReasonKey | null;
    duplicate_reason_terms: string | null;
  }>(
    `SELECT jsonb_build_object('id', p.id, 'request_id', p.request_id,
      'request_version', p.request_version,
      'urgency', CASE WHEN p.urgency IS NOT NULL THEN jsonb_build_object('value', p.urgency, 'reason', p.urgency_reason) END,
      'duplicate', CASE WHEN w.id IS NOT NULL THEN jsonb_build_object('work_order_id', w.id, 'reason', p.duplicate_reason) END,
      'related_request_id', related.id) AS proposal,
      p.duplicate_reason_key, p.duplicate_reason_terms
     FROM request_suggestion p
     LEFT JOIN work_order w ON w.id = p.duplicate_work_order_id AND w.site_id = p.site_id
       AND w.status NOT IN ('closed', 'cancelled') AND w.deleted_at IS NULL
     LEFT JOIN request related ON related.id = p.related_request_id AND related.site_id = p.site_id
       AND related.state = 'sent' AND related.deleted_at IS NULL
     WHERE p.site_id = $1 AND p.request_id = $2 AND p.request_version = $3`,
    [site, source.id, source.version],
  );
  const row = result.rows[0];
  if (!row) return null;
  const suggestion = requestSuggestionOf(row.proposal);
  if (
    suggestion?.duplicate &&
    row.duplicate_reason_key !== null &&
    row.duplicate_reason_terms !== null
  ) {
    suggestion.duplicate.reason = t(row.duplicate_reason_key, {
      shared: row.duplicate_reason_terms,
    });
  }
  return { suggestion };
}

async function duplicates(db: Db, site: string, source: SourceRequest) {
  const common = [site, source.asset_id, source.location_id];
  const works = await db.query<Compare>(
    `SELECT id, concat_ws(' ', title, description) AS context FROM work_order
     WHERE site_id = $1 AND asset_id IS NOT DISTINCT FROM $2::uuid
       AND ($2 IS NOT NULL OR location_id = $3) AND deleted_at IS NULL
       AND status NOT IN ('closed', 'cancelled')
     ORDER BY created_at DESC, id LIMIT 30`,
    common,
  );
  const duplicate = match(source.description, works.rows);
  if (!duplicate) return null;
  const waiting = await db.query<Compare>(
    `SELECT id, description AS context FROM request
     WHERE site_id = $1 AND asset_id IS NOT DISTINCT FROM $2::uuid
       AND ($2 IS NOT NULL OR location_id = $3) AND id <> $4
       AND deleted_at IS NULL AND state = 'sent'
     ORDER BY created_at DESC, id LIMIT 30`,
    [...common, source.id],
  );
  const reasonKey = source.asset_id
    ? duplicateReasonKeys.asset
    : duplicateReasonKeys.location;
  const reasonTerms = duplicate.shared.slice(0, 4).join(", ");
  return {
    work_order_id: duplicate.id,
    reasonKey,
    reasonTerms,
    reason: forReader("en", () => t(reasonKey, { shared: reasonTerms })),
    related_request_id: match(source.description, waiting.rows)?.id ?? null,
  };
}

export function createRequestSuggestions({
  pool,
  gateway,
}: {
  pool: Pool;
  gateway: AiGateway;
}) {
  const inFlight = new Map<
    string,
    Promise<{ suggestion: RequestSuggestion | null }>
  >();
  /** Why this person gets no suggestion at the site now, or null. */
  async function closed(person: string, site: string) {
    const visible = await pool.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return { error: "not_found" as const };
    if (!mayDo(await rolesAt(pool, person, site), "triageRequests"))
      return { error: "role_refused" as const };
    return (await gateway.ready(site, feature)) ? null : { suggestion: null };
  }
  return {
    async read(person: string, site: string, id: string) {
      const refused = await closed(person, site);
      if (refused) return refused;
      const source = await sourceOf(pool, site, id);
      if (!source) return { error: "not_found" as const };
      const kept = await proposalOf(pool, site, source);
      if (kept) return kept;
      // One from before AI was switched off comes to nothing: don't wait on it.
      const period = await aiPeriod(pool, site, [feature]);
      const key = `${site}/${id}/${source.version}/${period}`;
      let job = inFlight.get(key);
      if (!job) {
        // Look again inside the job: a read that checked before another
        // read saved its proposal, and reached here after that job ended,
        // finds the saved row instead of asking the gateway twice.
        job = (async () =>
          (await proposalOf(pool, site, source)) ??
          (await generate(site, source)))().finally(() => inFlight.delete(key));
        inFlight.set(key, job);
      }
      const made = await job;
      // This reader's access or the switch may have changed meanwhile.
      return (await closed(person, site)) ?? made;
    },
  };

  async function generate(site: string, source: SourceRequest) {
    const answers = await Promise.all([
      gateway.send(site, feature, {
        request_text: source.description,
        place: [source.asset, source.location].filter(
          (value): value is string => value !== null,
        ),
      }),
      duplicates(pool, site, source),
    ]);
    const [answer, duplicate] = answers;
    if (!answer.sent || answer.status < 200 || answer.status >= 300)
      return { suggestion: null };
    const urgency = urgencySuggestionOf(answer.body);
    return withActor(pool, "system:ai", async (tx) => {
      if (!(await stillUsable(answer, tx.client)).sent)
        return { suggestion: null };
      const current = await sourceOf(tx.client, site, source.id);
      if (!isDeepStrictEqual(source, current)) return { suggestion: null };
      await tx.client.query(
        `INSERT INTO request_suggestion (site_id, request_id, request_version, urgency, urgency_reason, duplicate_work_order_id, duplicate_reason, related_request_id, duplicate_reason_key, duplicate_reason_terms)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (request_id, request_version) DO NOTHING`,
        [
          site,
          source.id,
          source.version,
          urgency?.value ?? null,
          urgency?.reason ?? null,
          duplicate?.work_order_id ?? null,
          duplicate?.reason ?? null,
          duplicate?.related_request_id ?? null,
          duplicate?.reasonKey ?? null,
          duplicate?.reasonTerms ?? null,
        ],
      );
      return (
        (await proposalOf(tx.client, site, source)) ?? { suggestion: null }
      );
    });
  }
}
