import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { type ActorTx, withActor } from "@hum/db";
import type { Pool } from "pg";
import { holdRoles } from "./access.ts";
import { type AiReceipt, type AiReceiptGateway, holdAiSettings } from "./ai.ts";
import { importRefusal } from "./import-ai.ts";

/** Longer than a request can take, so only a stopped server's claim is taken over. */
const CLAIM_SECONDS = 120;
/** How long a copy of a request waits for the first one's answer. */
const WAIT_MS = 70_000;
const LOOK_MS = 200;

interface Request {
  pool: Pool;
  /** Null when this Hum has no AI. */
  gateway: AiReceiptGateway | null;
  person: string;
  site: string;
  id: string;
  /** Says what the request is about, so its id can't ask about something else. */
  digest: string;
  /** Where its answer is kept, in `files`. */
  table: "import_proposal_set" | "import_review_set";
  signal?: AbortSignal;
}

interface Look<Files> {
  /** Null while nothing is stored under the id. */
  stored: { request_digest: string; files: Files } | null;
  /** What the request being asked now is about. */
  asking: string | null;
}

async function look<Files>({ pool, table, id }: Request): Promise<Look<Files>> {
  // One statement, so the end of a claim is never seen without its answer.
  const found = await pool.query<{
    request_digest: string | null;
    files: Files | null;
    asking: string | null;
  }>(
    `SELECT s.request_digest, s.files, c.request_digest AS asking
     FROM (SELECT $1::uuid AS id) r
     LEFT JOIN ${table} s ON s.id = r.id
     LEFT JOIN import_proposal_claim c ON c.id = r.id
       AND c.claimed_at > now() - make_interval(secs => $2)`,
    [id, CLAIM_SECONDS],
  );
  const row = found.rows[0];
  return {
    stored:
      row?.request_digest && row.files
        ? { request_digest: row.request_digest, files: row.files }
        : null,
    asking: row?.asking ?? null,
  };
}

/** Takes the id for one request. Null when another is asking under it. */
async function claim({ pool, id, digest }: Request): Promise<string | null> {
  const holder = randomUUID();
  const taken = await pool.query(
    `INSERT INTO import_proposal_claim AS c (id, request_digest, holder)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE
       SET request_digest = excluded.request_digest, holder = excluded.holder,
           claimed_at = excluded.claimed_at
       WHERE c.claimed_at <= now() - make_interval(secs => $4)
     RETURNING 1`,
    [id, digest, holder, CLAIM_SECONDS],
  );
  return taken.rowCount ? holder : null;
}

async function endClaim(
  db: Pool | ActorTx["client"],
  id: string,
  holder: string,
): Promise<boolean> {
  const ended = await db.query<{ held: boolean }>(
    "SELECT hum_end_import_claim($1, $2) AS held",
    [id, holder],
  );
  return ended.rows[0]?.held === true;
}

/** Thrown to store nothing when another request took the claim over. */
class ClaimLost extends Error {}

type Lost = Awaited<ReturnType<typeof importRefusal>>;

/** Keeps the answer, unless access or the feature went away while the AI was asked. */
const keepAnswer = (
  { pool, person, site, id, digest, table }: Request,
  ai: AiReceiptGateway,
  holder: string,
  files: unknown,
  { profile, sha256 }: AiReceipt,
): Promise<Lost | "ai_off"> =>
  withActor(pool, person, async ({ client }) => {
    await holdAiSettings(client, site);
    await holdRoles(client, person);
    const lost = await importRefusal(client, person, site);
    if (lost) return lost;
    if (!(await ai.ready(site, "import_matching", client))) return "ai_off";
    if (!(await endClaim(client, id, holder))) throw new ClaimLost();
    await client.query(
      `INSERT INTO ${table} (id, site_id, files, request_digest,
         profile_id, profile_label, sent_digest)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        site,
        JSON.stringify(files),
        digest,
        profile.id,
        profile.label,
        sha256,
      ],
    );
    return null;
  });

/**
 * Asks the site's AI once for each request id. A copy sent at the same time
 * waits for the first one's answer, and a later one gets it from the table.
 */
export async function askOnce<Files, Answer>(
  request: Request,
  say: {
    /** It may be old or have been waited for, so check access and the switch again. */
    stored: (files: Files) => Promise<Answer>;
    /** The id is about something else. */
    taken: () => Answer;
    /** The copy that was asking got no answer. */
    notAnswered: () => Answer;
    off: () => Answer;
    /** `keep` stores the answer, or tells why it may not be shown. */
    ask: (
      ai: AiReceiptGateway,
      keep: (files: Files, receipt: AiReceipt) => Promise<Lost | "ai_off">,
    ) => Promise<Answer>;
  },
): Promise<Answer> {
  const { pool, gateway, id, digest, signal } = request;
  /** The answer already stored under the id, or null when there is none. */
  const earlier = async ({
    stored,
    asking,
  }: Look<Files>): Promise<Answer | null> => {
    const about = stored?.request_digest ?? asking;
    if (about && about !== digest) return say.taken();
    return stored ? say.stored(stored.files) : null;
  };

  let holder: string | null = null;
  const until = Date.now() + WAIT_MS;
  let waited = false;
  while (!holder) {
    const found = await look<Files>(request);
    const known = await earlier(found);
    if (known) return known;
    if (found.asking) {
      waited = true;
      if (signal?.aborted || Date.now() > until) return say.notAnswered();
      await sleep(LOOK_MS);
    } else if (waited) return say.notAnswered();
    else holder = await claim(request);
  }

  const mine = holder;
  let ended = false;
  try {
    // Another copy may have been answered between the look and the claim.
    const known = await earlier({
      ...(await look<Files>(request)),
      asking: digest,
    });
    if (known) return known;
    if (!gateway) return say.off();
    return await say.ask(gateway, async (files, receipt) => {
      const refused = await keepAnswer(request, gateway, mine, files, receipt);
      ended = refused === null;
      return refused;
    });
  } catch (err) {
    if (err instanceof ClaimLost) return say.notAnswered();
    throw err;
  } finally {
    if (!ended) await endClaim(pool, id, mine);
  }
}
