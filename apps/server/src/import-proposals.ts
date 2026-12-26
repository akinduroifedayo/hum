import { createHash } from "node:crypto";
import type { ActorTx } from "@hum/db";
import {
  type ImportFieldWord,
  type ImportKind,
  type ImportProposalColumn,
  type ImportProposalFile,
  type ImportProposalOffer,
  type ImportProposalSheet,
  type ImportProposalSource,
  type ImportProposalsAnswer,
  type ImportProposalsRefusal,
  type ImportSource,
  type ImportSystemHint,
  importKinds,
  importTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
} from "@hum/session";
import type { Pool } from "pg";
import type { AiReceiptGateway } from "./ai.ts";
import { importRefusal } from "./import-ai.ts";
import { fileId, importAiInput, projectHeading } from "./import-ai-input.ts";
import {
  type ImportAiUpload,
  type ImportColumnMatch,
  type ImportUploadMatch,
  kindColumn,
  matchImportSources,
  type OpenedImport,
  openImportSources,
} from "./import-ai-sources.ts";
import {
  type ImportDecision,
  importDecisions,
  type StoredFile,
  type StoredProposal,
  type StoredSheet,
  splitWords,
} from "./import-decisions.ts";
import { savedMatches } from "./import-matches.ts";
import { askOnce } from "./import-once.ts";
import { type ReadSet, readUpload } from "./import-sources.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && UUID.test(v);
export const hasOnly = (
  value: Record<string, unknown>,
  keys: readonly string[],
) => Object.keys(value).every((key) => keys.includes(key));
export const digestOf = (value: unknown) =>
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
  let confirmed: ImportKind[] | undefined;
  if (kinds !== undefined) {
    if (!Array.isArray(kinds) || new Set(kinds).size !== kinds.length)
      return null;
    confirmed = importKinds.filter((kind) => kinds.includes(kind));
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

function readAsked(body: unknown): { id: string; uploads: Upload[] } | null {
  if (!isObject(body) || !hasOnly(body, ["id", "files"])) return null;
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
  return { id: body.id.toLowerCase(), uploads };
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

const isKind = (value: string): value is ImportKind =>
  importKinds.some((kind) => kind === value);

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
                  values: sheet.kind.values.filter(isKind),
                  reason: sheet.kind.reason,
                }
              : null,
          split: sheet.split && splitWords(sheet.id, sheet.split),
          columns: columns.map(({ id, heading, decision }) => ({
            id,
            heading: projectHeading(heading).header,
            fields:
              decision?.group === "needs_a_look"
                ? {
                    values: decision.values as ImportFieldWord[],
                    reason: decision.reason,
                  }
                : null,
          })),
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

type Manual = ReadonlyMap<string, NonNullable<ImportColumnMatch["manual"]>>;

/** The answer a screen gets: the person's own files beside what Hum stored about them, if anything. */
const toFiles = (
  { files, uploads }: OpenedImport,
  stored: readonly StoredFile[] = [],
  manual: Manual = new Map(),
): ImportProposalFile[] =>
  uploads.map(({ sheets }, file): ImportProposalFile => {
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
          const split = asked?.split && table ? kindColumn(table) : null;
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
                : asked.kinds
                  ? needsALook(asked.kinds)
                  : { group: "cant_place" },
            split: split && {
              group: "needs_a_look",
              ...split,
              reason: "kind_words",
            },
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
                proposal: !column
                  ? null
                  : column.fields
                    ? needsALook(column.fields)
                    : { group: "cant_place" },
                manual: manual.get(id) ?? null,
              };
            }),
          };
        },
      ),
    };
  });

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
  return {
    async ask(person, site, body, signal) {
      const asked = readAsked(body);
      if (!asked) return refuseProposals({ error: "bad_request" });
      const { id, uploads } = asked;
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

      const answered = async (files: StoredFile[]): Promise<Asked> => {
        // It may be old or have been waited for, so both are checked again.
        const lost = await importRefusal(pool, person, site);
        if (lost) return refuseProposals(lost);
        if (!(await gateway?.ready(site, "import_matching")))
          return byHand("ai_off");
        const input = importAiInput(opened.files, {});
        const manual = new Map(input?.manual.map((c) => [c.id, c.why]));
        return {
          id,
          outcome: "proposals",
          why: null,
          proposals: id,
          offer: { try_again: false, by_hand: true },
          files: toFiles(opened, files, manual),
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
      });

      const digest = digestOf([
        site,
        person,
        read.hashes,
        uploads.map(({ choices }, file) =>
          read.sources[file]?.map(({ sheet }) => {
            const { header_row, kinds, skip, matches } =
              choices.get(sheet) ?? {};
            return [header_row, kinds ?? null, skip ?? null, matches ?? null];
          }),
        ),
      ]);

      return askOnce<StoredFile[], Asked>(
        {
          pool,
          gateway,
          person,
          site,
          id,
          digest,
          table: "import_proposal_set",
          ...(signal && { signal }),
        },
        {
          stored: answered,
          taken: () => refuseProposals({ error: "id_taken" }, plain),
          notAnswered: () => tryAgain("not_answered"),
          off: () => byHand("ai_off"),
          async ask(ai, keep) {
            const matches = await matchImportSources(
              { pool, gateway: ai, ...(limitMs && { limitMs }) },
              { person, site, uploads: chosen, ...(signal && { signal }) },
            );
            if ("error" in matches)
              return refuseProposals({ error: matches.error });
            if (matches.outcome === "by_hand") return byHand(matches.why);
            if (matches.outcome === "try_again") return tryAgain(matches.why);
            const files = toStored(read.hashes, opened, matches.uploads);
            const refused = await keep(files, matches.receipt);
            if (refused === "ai_off") return byHand("ai_off");
            return refused ? refuseProposals(refused) : answered(files);
          },
        },
      );
    },
  };
}

/** What an import made of the proposals it names, or null when they aren't about its files at this site. */
export async function decisionsFor(
  tx: ActorTx,
  site: string,
  set: string,
  file: ReadSet,
): Promise<ImportDecision[] | null> {
  const found = await tx.client.query<{ files: StoredFile[] }>(
    "SELECT files FROM import_proposal_set WHERE id = $1 AND site_id = $2",
    [set, site],
  );
  const stored = found.rows[0];
  return stored ? importDecisions(stored.files, file) : null;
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
