import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { type ActorTx, withActor } from "@hum/db";
import {
  type ImportAiKind,
  type ImportFieldWord,
  type ImportProposalColumn,
  type ImportProposalFile,
  type ImportProposalOffer,
  type ImportProposalSheet,
  type ImportProposalSource,
  type ImportProposalsAnswer,
  type ImportProposalsRefusal,
  type ImportProposedType,
  type ImportSource,
  type ImportSystemHint,
  type ImportTable,
  importAiKinds,
  importTable,
  isImportAiKind,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  wordsOf,
} from "@hum/session";
import type { Pool } from "pg";
import { holdRoles } from "./access.ts";
import { type AiReceipt, type AiReceiptGateway, holdAiSettings } from "./ai.ts";
import { importRefusal } from "./import-ai.ts";
import { isFormal } from "./import-ai-formal.ts";
import {
  fileId,
  heldColumns,
  type ImportAiInput,
  importAiInput,
  offersHierarchy,
  projectHeading,
} from "./import-ai-input.ts";
import { closedValue } from "./import-ai-outputs.ts";
import {
  type ImportAiUpload,
  type ImportUploadMatch,
  matchImportSources,
  type OpenedImport,
  openImportSources,
} from "./import-ai-sources.ts";
import { canMean, equipmentWords } from "./import-ai-terms.ts";
import { liveStarterTypes } from "./import-asset-types.ts";
import {
  type ImportDecision,
  importDecisions,
  isProposable,
  proposedSplit,
  type StoredFile,
  type StoredProposal,
  type StoredSheet,
  type StoredType,
  splitWords,
} from "./import-decisions.ts";
import { savedMatches } from "./import-matches.ts";
import { type ReadSet, readUpload } from "./import-sources.ts";

/** Longer than a request can take, so only a stopped server's claim is taken over. */
const CLAIM_SECONDS = 120;
/** How long a copy of a request waits for the first one's answer. */
const WAIT_MS = 70_000;
const LOOK_MS = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DISCLOSURE = /^[0-9a-f]{64}$/;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isUuid = (v: unknown): v is string =>
  typeof v === "string" && UUID.test(v);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));
const digestOf = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

type Asked = ImportProposalsAnswer | ImportProposalsRefusal;
type Refusal = ImportProposalsRefusal extends infer R
  ? R extends unknown
    ? Omit<R, "offer" | "files">
    : never
  : never;

const OFFER: Record<ImportProposalsRefusal["error"], ImportProposalOffer> = {
  bad_request: { try_again: false, by_hand: true },
  // Hum can't import the file by hand either.
  file: { try_again: false, by_hand: false },
  not_found: { try_again: false, by_hand: false },
  role_refused: { try_again: false, by_hand: false },
  matches_taken: { try_again: false, by_hand: true },
  // With a new id.
  id_taken: { try_again: true, by_hand: true },
};

export const refuseProposals = (
  refusal: Refusal,
  files: ImportProposalFile[] = [],
) =>
  ({
    ...refusal,
    offer: OFFER[refusal.error],
    files,
  }) as ImportProposalsRefusal;

type Choices = Omit<ImportProposalSource, "sheet">;

interface Upload {
  body: Record<string, unknown>;
  choices: Map<string | null, Choices>;
}

function readChoices(value: unknown): [string | null, Choices] | null {
  if (
    !isObject(value) ||
    !hasOnly(value, ["sheet", "header_row", "kinds", "skip", "matches"])
  )
    return null;
  const { sheet, header_row, kinds, skip, matches } = value;
  if (
    (sheet !== null && typeof sheet !== "string") ||
    (header_row !== null && typeof header_row !== "number") ||
    (skip !== undefined && skip !== "by_hand" && skip !== "left_out") ||
    (matches !== undefined && !isUuid(matches)) ||
    [kinds, skip, matches].filter((choice) => choice !== undefined).length > 1
  )
    return null;
  let confirmed: ImportAiKind[] | undefined;
  if (kinds !== undefined) {
    if (!Array.isArray(kinds) || new Set(kinds).size !== kinds.length)
      return null;
    confirmed = importAiKinds.filter((kind) => kinds.includes(kind));
    if (confirmed.length === 0 || confirmed.length !== kinds.length)
      return null;
  }
  return [
    sheet,
    {
      header_row,
      ...(confirmed && { kinds: confirmed }),
      ...(skip && { skip }),
      ...(matches && { matches: matches.toLowerCase() }),
    },
  ];
}

function readAsked(
  body: unknown,
): { id: string; disclosure: string; uploads: Upload[] } | null {
  if (!isObject(body) || !hasOnly(body, ["id", "disclosure", "files"]))
    return null;
  const { disclosure } = body;
  if (typeof disclosure !== "string" || !DISCLOSURE.test(disclosure))
    return null;
  if (!isUuid(body.id) || !Array.isArray(body.files) || !body.files.length)
    return null;
  const uploads: Upload[] = [];
  for (const file of body.files) {
    if (
      !isObject(file) ||
      !hasOnly(file, ["file_name", "file", "sources"]) ||
      !Array.isArray(file.sources)
    )
      return null;
    const read = file.sources.map(readChoices);
    const choices = new Map(read.filter((entry) => entry !== null));
    if (choices.size !== read.length) return null;
    uploads.push({ body: file, choices });
  }
  return { id: body.id.toLowerCase(), disclosure, uploads };
}

interface ReadFiles {
  hashes: string[];
  sources: ImportSource[][];
}

/** The files as the import itself reads them, under the same limits. */
async function readFiles(
  uploads: readonly Upload[],
): Promise<ReadFiles | Refusal> {
  const read: ReadFiles = { hashes: [], sources: [] };
  const names = new Set<string>();
  let remaining = MAX_IMPORT_BYTES;
  let rows = 0;
  for (const { body, choices } of uploads) {
    const file = await readUpload(body, remaining);
    if ("error" in file)
      return file.error === "file" ? file : { error: "bad_request" };
    if (
      choices.size !== file.sources.length ||
      !file.sources.every(({ sheet }) => choices.has(sheet))
    )
      return { error: "bad_request" };
    remaining -= file.bytes.length;
    for (const { name, sheet, problem, rows: all } of file.sources) {
      if (problem || choices.get(sheet)?.skip === "left_out") continue;
      if (names.has(name))
        return { error: "file", source: name, problem: "duplicate_file" };
      names.add(name);
      const first = choices.get(sheet)?.header_row ?? 0;
      rows += all.filter(({ row }) => row > first).length;
      if (rows > MAX_IMPORT_ROWS)
        return { error: "file", problem: "too_many_rows" };
    }
    read.hashes.push(createHash("sha256").update(file.bytes).digest("hex"));
    read.sources.push(file.sources);
  }
  return read;
}

/** Hum's record of an answer: what was asked and proposed, in its own words. */
const toStored = (
  hashes: readonly string[],
  { files }: OpenedImport,
  uploads: readonly ImportUploadMatch[],
): StoredFile[] =>
  uploads.map(({ system, sheets }, file) => ({
    sha256: hashes[file] ?? "",
    system,
    sheets: sheets.flatMap((sheet): StoredSheet[] => {
      const table = files[file]?.sources[sheet.position];
      const columns = sheet.columns.filter(({ decision }) => decision);
      if (!table || columns.length === 0) return [];
      return [
        {
          id: sheet.id,
          header_row: table.header_row,
          rows: table.rows.length,
          kinds:
            sheet.confirmed.length === 0 && sheet.kind?.group === "needs_a_look"
              ? {
                  values: sheet.kind.values.filter(isImportAiKind),
                  reason: sheet.kind.reason,
                }
              : null,
          split: sheet.split && splitWords(sheet.id, sheet.split),
          ...(sheet.split && { split_found: true as const }),
          columns: columns.map(({ id, heading, decision, values }) => ({
            id,
            heading: projectHeading(heading).header,
            fields:
              decision?.group === "needs_a_look"
                ? {
                    values: decision.values as ImportFieldWord[],
                    reason: decision.reason,
                    formal: true,
                  }
                : null,
            values: values.map(({ id, word, field, to, reason }) => ({
              id,
              word,
              field,
              to,
              reason,
            })),
          })),
          parents: sheet.parents && {
            column: sheet.parents.column,
            reason: sheet.parents.reason,
          },
        },
      ];
    }),
  }));

/** In one order of keys: `jsonb` keeps its own. */
const needsALook = <T>({ values, reason }: StoredProposal<T>) => ({
  group: "needs_a_look" as const,
  values,
  reason,
});
const hintOf = (hint: ImportSystemHint | null = null) =>
  hint && { name: hint.name, reason: hint.reason };

/** Every way a column writes one of Hum's listed words, in any of its rows. */
const spelled = (
  rows: readonly { cells: readonly string[] }[],
  index: number,
  word: string,
): string[] => [
  ...new Set(
    rows
      .map(({ cells }) => (cells[index] ?? "").trim())
      .filter((cell) => cell !== "" && closedValue(cell) === word),
  ),
];

/**
 * The answer a screen gets: the person's own files beside what Hum stored
 * about them, if anything. `input` is what today's rules make of the same
 * files, so an answer stored under older rules shows no more than a new one.
 */
const toFiles = (
  { files, uploads }: OpenedImport,
  stored: readonly StoredFile[] = [],
  input: ImportAiInput | null = null,
): ImportProposalFile[] => {
  const manual = new Map(input?.manual.map(({ id, why }) => [id, why]));
  return uploads.map(({ sheets }, file): ImportProposalFile => {
    return {
      id: fileId(file),
      system: hintOf(stored[file]?.system),
      sheets: sheets.map(
        ({
          id,
          sheet,
          header_row,
          state,
          problem,
          confirmed,
          ...rest
        }): ImportProposalSheet => {
          const asked = stored[file]?.sheets.find((s) => s.id === id);
          const table = files[file]?.sources[rest.position];
          const held = asked && table ? heldColumns(table) : [];
          const split = asked && table ? proposedSplit(asked, table) : null;
          const tree = rest.columns.find(
            (c) =>
              c.id === asked?.parents?.column &&
              table &&
              offersHierarchy(table, c.index),
          );
          return {
            id,
            sheet,
            header_row,
            state,
            problem,
            confirmed,
            kinds:
              !asked || confirmed.length
                ? null
                : asked.kinds && isProposable(asked.kinds.values)
                  ? needsALook(asked.kinds)
                  : { group: "cant_place" },
            split: split && {
              group: "needs_a_look",
              ...split,
              reason: "kind_words",
            },
            parents:
              tree && asked?.parents
                ? {
                    group: "needs_a_look",
                    column: tree.index,
                    reason: asked.parents.reason,
                  }
                : null,
            mapped: rest.mapped && {
              mappings: rest.mapped.mappings,
              ...(rest.mapped.split && { split: rest.mapped.split }),
            },
            columns: rest.columns.map((matched): ImportProposalColumn => {
              const { index, id, heading } = matched;
              const column = asked?.columns.find((c) => c.id === id);
              return {
                index,
                id,
                heading,
                proposal:
                  !column || manual.has(id)
                    ? null
                    : column.fields &&
                        isFormal(column.fields.values, input?.formal[id])
                      ? needsALook(column.fields)
                      : { group: "cant_place" },
                values:
                  manual.has(id) || held[index]
                    ? []
                    : (column?.values ?? []).flatMap(
                        ({ word, field, to, reason }) => {
                          const from = table
                            ? spelled(table.rows, index, word).filter(
                                (cell) => cell !== to,
                              )
                            : [];
                          return from.length && canMean(word, field, to)
                            ? { group: "needs_a_look", field, from, to, reason }
                            : [];
                        },
                      ),
                manual: manual.get(id) ?? null,
                ...(held[index] &&
                  manual.get(id) !== "procedure" && { held: true as const }),
              };
            }),
          };
        },
      ),
    };
  });
};

interface StoredAnswer {
  files: StoredFile[];
  types: StoredType[];
}

interface Look {
  /** Null while nothing is stored under the id. */
  stored: ({ request_digest: string } & StoredAnswer) | null;
  /** What the request being asked now is about. */
  asking: string | null;
}

async function look(pool: Pool, id: string): Promise<Look> {
  // One statement, so the end of a claim is never seen without its answer.
  const found = await pool.query<{
    request_digest: string | null;
    files: StoredFile[] | null;
    types: StoredType[] | null;
    asking: string | null;
  }>(
    `SELECT s.request_digest, s.files, s.types, c.request_digest AS asking
     FROM (SELECT $1::uuid AS id) r
     LEFT JOIN import_proposal_set s ON s.id = r.id
     LEFT JOIN import_proposal_claim c ON c.id = r.id
       AND c.claimed_at > now() - make_interval(secs => $2)`,
    [id, CLAIM_SECONDS],
  );
  const row = found.rows[0];
  return {
    stored:
      row?.request_digest && row.files
        ? {
            request_digest: row.request_digest,
            files: row.files,
            types: row.types ?? [],
          }
        : null,
    asking: row?.asking ?? null,
  };
}

/** Takes the id for one request. Null when another is asking under it. */
async function claim(
  pool: Pool,
  id: string,
  digest: string,
): Promise<string | null> {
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

export interface ImportProposalsService {
  /** Asks the site's AI about an import's files, once for each request id. */
  ask(
    person: string,
    site: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<Asked>;
}

export function createImportProposals({
  pool,
  gateway,
  limitMs,
}: {
  pool: Pool;
  /** Null when this Hum has no AI: every answer is by hand. */
  gateway: AiReceiptGateway | null;
  limitMs?: number;
}): ImportProposalsService {
  /** Keeps the answer, unless access or the feature went away while the AI was asked. */
  const store = (
    ai: AiReceiptGateway,
    who: { person: string; site: string },
    set: { id: string; holder: string; digest: string },
    { files, types }: StoredAnswer,
    { profile, sha256 }: AiReceipt,
  ) =>
    withActor(pool, who.person, async ({ client }) => {
      await holdAiSettings(client, who.site);
      await holdRoles(client, who.person);
      const lost = await importRefusal(client, who.person, who.site);
      if (lost) return lost;
      if (!(await ai.ready(who.site, "import_matching", client)))
        return "ai_off";
      if (!(await endClaim(client, set.id, set.holder))) throw new ClaimLost();
      await client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
           profile_id, profile_label, sent_digest, types)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          set.id,
          who.site,
          JSON.stringify(files),
          set.digest,
          profile.id,
          profile.label,
          sha256,
          JSON.stringify(types),
        ],
      );
      return null;
    });

  return {
    async ask(person, site, body, signal) {
      const asked = readAsked(body);
      if (!asked) return refuseProposals({ error: "bad_request" });
      const { id, disclosure, uploads } = asked;
      const read = await readFiles(uploads);
      if ("error" in read) return refuseProposals(read);

      const wanted = uploads.some(({ choices }) =>
        [...choices.values()].some(({ matches }) => matches),
      );
      const saved = wanted ? await savedMatches(pool, site) : [];
      let unfit = false;
      const chosen = uploads.map(({ choices }, file): ImportAiUpload => {
        const sources = read.sources[file] ?? [];
        return {
          sources,
          choices: sources.map((source) => {
            const { header_row, kinds, skip, matches } = choices.get(
              source.sheet,
            ) ?? { header_row: null };
            const base = {
              header_row,
              ...(kinds && { kinds }),
              left_out: skip === "left_out",
              by_hand: skip === "by_hand",
            };
            if (!matches || source.problem || header_row === null) return base;
            const table = importTable(source.rows, header_row);
            if ("problem" in table) return base;
            const fits = saved.find(
              (set) =>
                set.id === matches &&
                JSON.stringify(set.headers) === JSON.stringify(table.headers),
            );
            unfit ||= !fits;
            if (!fits) return { ...base, by_hand: true };
            const { mappings, split } = fits;
            return { ...base, mapped: { mappings, ...(split && { split }) } };
          }),
        };
      });
      const opened = openImportSources(chosen);
      if (!opened) return refuseProposals({ error: "bad_request" });
      const plain = toFiles(opened);
      if (unfit) return refuseProposals({ error: "matches_taken" }, plain);

      const answered = async ({
        files,
        types,
      }: StoredAnswer): Promise<Asked> => {
        // It may be old or have been waited for, so both are checked again.
        const lost = await importRefusal(pool, person, site);
        if (lost) return refuseProposals(lost);
        if (!(await gateway?.ready(site, "import_matching")))
          return byHand("ai_off");
        return {
          id,
          outcome: "proposals",
          why: null,
          proposals: id,
          offer: { try_again: false, by_hand: true },
          files: toFiles(opened, files, importAiInput(opened.files, {})),
          types: await toTypes(pool, site, types.filter(named(opened, files))),
        };
      };
      const tryAgain = (
        why: Extract<ImportProposalsAnswer, { outcome: "try_again" }>["why"],
      ): Asked => ({
        id,
        outcome: "try_again",
        why,
        proposals: null,
        offer: { try_again: true, by_hand: true },
        files: plain,
        types: [],
      });
      const byHand = (
        why: Extract<ImportProposalsAnswer, { outcome: "by_hand" }>["why"],
      ): Asked => ({
        id,
        outcome: "by_hand",
        why,
        proposals: null,
        offer: { try_again: false, by_hand: true },
        files: plain,
        types: [],
      });

      const digest = digestOf([
        site,
        person,
        disclosure,
        read.hashes,
        uploads.map(({ choices }, file) =>
          read.sources[file]?.map(({ sheet }) => {
            const { header_row, kinds, skip, matches } =
              choices.get(sheet) ?? {};
            return [header_row, kinds ?? null, skip ?? null, matches ?? null];
          }),
        ),
      ]);

      /** The answer already stored under the id, or null when there is none. */
      const earlier = async (found: Look): Promise<Asked | null> => {
        const about = found.stored?.request_digest ?? found.asking;
        if (about && about !== digest)
          return refuseProposals({ error: "id_taken" }, plain);
        return found.stored ? answered(found.stored) : null;
      };

      let holder: string | null = null;
      const until = Date.now() + WAIT_MS;
      let waited = false;
      while (!holder) {
        const found = await look(pool, id);
        const known = await earlier(found);
        if (known) return known;
        if (found.asking) {
          waited = true;
          if (signal?.aborted || Date.now() > until)
            return tryAgain("not_answered");
          await sleep(LOOK_MS);
        } else if (waited) return tryAgain("not_answered");
        else {
          holder = await claim(pool, id, digest);
          // Another copy got it first. Should that one fail, this doesn't send.
          waited = !holder;
        }
      }

      let ended = false;
      try {
        // Another copy may have been answered between the look and the claim.
        const known = await earlier({
          ...(await look(pool, id)),
          asking: digest,
        });
        if (known) return known;
        if (!gateway) return byHand("ai_off");
        const matches = await matchImportSources(
          { pool, gateway, ...(limitMs && { limitMs }) },
          {
            person,
            site,
            disclosure,
            uploads: chosen,
            ...(signal && { signal }),
          },
        );
        if ("error" in matches)
          return refuseProposals({ error: matches.error });
        if (matches.outcome === "by_hand") return byHand(matches.why);
        if (matches.outcome === "try_again") return tryAgain(matches.why);
        const answer: StoredAnswer = {
          files: toStored(read.hashes, opened, matches.uploads),
          types: matches.types,
        };
        const refused = await store(
          gateway,
          { person, site },
          { id, holder, digest },
          answer,
          matches.receipt,
        );
        if (refused === "ai_off") return byHand("ai_off");
        if (refused) return refuseProposals(refused);
        ended = true;
        return answered(answer);
      } catch (err) {
        if (err instanceof ClaimLost) return tryAgain("not_answered");
        throw err;
      } finally {
        if (!ended) await endClaim(pool, id, holder);
      }
    },
  };
}

/**
 * Whether a cell of the sheets asked about holds a rule's word, in a column a
 * proposal may use. The AI never sees a name, so its rule alone is no evidence.
 */
function named(
  { files, uploads }: OpenedImport,
  stored: readonly StoredFile[],
): (rule: StoredType) => boolean {
  const tables = uploads.flatMap(({ sheets }, file): ImportTable[] =>
    sheets.flatMap(({ id, position }) => {
      const table = files[file]?.sources[position];
      return table && stored[file]?.sheets.some((s) => s.id === id)
        ? [table]
        : [];
    }),
  );
  const cells = tables.flatMap((table) => {
    const held = heldColumns(table);
    return table.rows.flatMap((row) => row.cells.filter((_, at) => !held[at]));
  });
  // As `nameContains` reads them: whole words, the last maybe a plural.
  const text = [...new Set(cells)]
    .map((cell) => ` ${wordsOf(cell).join(" ")} `)
    .join("\n");
  return ({ word }) =>
    text.includes(` ${word} `) || text.includes(` ${word}s `);
}

/** The rules a site can still use: one for a type the company archived or renamed is no longer Hum's to offer. */
async function toTypes(
  pool: Pool,
  site: string,
  types: readonly StoredType[],
): Promise<ImportProposedType[]> {
  if (types.length === 0) return [];
  const live = await liveStarterTypes(pool, site);
  return types.flatMap(({ word, type, reason }) => {
    const found = live.find(({ starter }) => starter === type);
    return found && equipmentWords.includes(word)
      ? {
          group: "needs_a_look",
          contains: word,
          type: { id: found.id, name: found.name },
          reason,
        }
      : [];
  });
}

/** What an import made of the proposals it names, or null when they aren't about its files at this site. */
export async function decisionsFor(
  tx: ActorTx,
  site: string,
  set: string,
  file: ReadSet,
): Promise<ImportDecision[] | null> {
  const found = await tx.client.query<StoredAnswer>(
    "SELECT files, types FROM import_proposal_set WHERE id = $1 AND site_id = $2",
    [set, site],
  );
  const stored = found.rows[0];
  if (!stored) return null;
  const starters = stored.types.length
    ? await liveStarterTypes(tx.client, site)
    : [];
  return importDecisions(
    stored.files,
    file,
    stored.types,
    new Map(starters.map(({ id, starter }) => [id, starter])),
  );
}

export async function writeDecisions(
  tx: ActorTx,
  site: string,
  set: string,
  batch: string,
  decisions: readonly ImportDecision[],
): Promise<void> {
  await tx.client.query(
    `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target,
       about, heading, proposed, used, decision, row_count)
     SELECT $1, $2, $3, d.target, d.about, d.heading, d.proposed,
            nullif(d.used, 'null'::jsonb), d.decision, d.row_count
     FROM jsonb_to_recordset($4::jsonb)
       AS d (position integer, target text, about text, heading text,
             proposed jsonb, used jsonb, decision text, row_count integer)
     ORDER BY d.position`,
    [
      site,
      set,
      batch,
      JSON.stringify(decisions.map((d, position) => ({ ...d, position }))),
    ],
  );
}
