/**
 * Replays a scripted reply through Hum's real import matching route and
 * scores what comes out against keys written by hand (#1465, #1486). It
 * calls no AI: the provider is a loopback server. Import rule 26 needs a
 * measured run, and nothing here can stand in for one.
 *
 *   node apps/server/test/import-ai-replay.ts [--reply reply.json] [--out manifest.json] [--packet packet.json]
 *
 * See `import-fixtures/AI-REPLAY.md`.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  type ImportProposalsAnswer,
  type ImportUpload,
  importTable,
  splitRows,
} from "@hum/session";
import { readSources } from "../src/import-sources.ts";
import { asked, csv, startImportAi, workbook } from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";
import {
  type Model,
  type Proposal,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import {
  fieldKey,
  glazeRegister,
  importedSafetyText,
  kindKey,
  maskedLiterals,
  ordinaryDescriptions,
  replayFiles,
  rowKey,
  type SplitAnswer,
  safetyColumns,
  safetyLiterals,
  safetyProbes,
  splitKey,
  systemKey,
} from "./import-fixtures/replay-key.ts";

type Hum = Awaited<ReturnType<typeof startImportAi>>;
type Json = Proposal extends infer P
  ? P extends { value: infer V }
    ? V
    : never
  : never;
type Key = Readonly<Record<string, Json>>;

/** Files and their answers, both written by hand. */
export interface ReplayPack {
  uploads: () => ImportUpload[];
  /** Each file's heading rows, a sheet at a time. Row 1 where it says nothing. */
  headerRows: Readonly<Record<string, readonly number[]>>;
  /** What the manifest says of them. */
  headerNote: string;
  keyFile: string;
  systems: Key;
  kinds: Key;
  fields: Key;
  splits: Readonly<Record<string, SplitAnswer | null>>;
  rows: Key;
  masked: readonly string[];
  safetyColumns: readonly string[];
  safetyLiterals: readonly string[];
}

export const sha256 = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

const REGISTER = "glaze-register.xlsx";

function uploads(): ImportUpload[] {
  return replayFiles.map(({ name, sha256: pinned }) => {
    const upload =
      name === REGISTER
        ? workbook(name, glazeRegister)
        : csv(
            name,
            readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url)),
          );
    assert.equal(
      sha256(Buffer.from(upload.file, "base64")),
      pinned,
      `${name} changed. Check its answers in replay-key.ts, then pin it again.`,
    );
    return upload;
  });
}

const basePack: ReplayPack = {
  uploads,
  headerRows: {},
  headerNote: "row 1 of every sheet, chosen by hand",
  keyFile: "replay-key.ts",
  systems: systemKey,
  kinds: kindKey,
  fields: fieldKey,
  splits: splitKey,
  rows: rowKey,
  masked: maskedLiterals,
  safetyColumns,
  safetyLiterals,
};

/** What a screen sends for a pack's files. */
export const askedOf = (pack: ReplayPack, files = pack.uploads()) =>
  Promise.all(
    files.map((file) =>
      asked(
        file,
        ...(pack.headerRows[file.file_name] ?? []).map((header_row) => ({
          header_row,
        })),
      ),
    ),
  );

export interface Dispatch {
  site: string;
  /** The exact bodies the provider got. */
  wires: string[];
  answer: ImportProposalsAnswer;
  receipt: { profile_id: string; profile_label: string; sent_digest: string };
  /** Each mixed sheet's rows and their kinds, by Hum's own split. */
  rows: Record<string, string>;
  files: { name: string; sha256: string; bytes: number }[];
  reply_sha256: string;
  elapsed_ms: number;
}

/** Sends the files through the route a screen uses, and keeps what the provider got. */
export async function dispatch(
  t: Hum,
  reply: unknown,
  pack = basePack,
): Promise<Dispatch> {
  const files = pack.uploads();
  const site = await t.newSite();
  t.reply(reply);
  const body = await askedOf(pack, files);
  const started = performance.now();
  const got = await t.ask(site, body);
  const elapsed_ms = performance.now() - started;
  const answer: ImportProposalsAnswer = got.body;
  assert.equal(got.status, 200, JSON.stringify(answer));
  assert.equal(answer.outcome, "proposals", JSON.stringify(answer.why));
  const stored = await t.h.pool.query<Dispatch["receipt"]>(
    "SELECT profile_id, profile_label, sent_digest FROM import_proposal_set WHERE id = $1",
    [answer.proposals],
  );
  assert.ok(stored.rows[0]);

  const rows: Dispatch["rows"] = {};
  for (const [at, file] of files.entries()) {
    const read = await readSources(file);
    assert.ok("sources" in read);
    for (const [place, { id, split, header_row }] of (
      answer.files[at]?.sheets ?? []
    ).entries()) {
      const source = read.sources[place];
      if (!split || !source) continue;
      const table = importTable(source.rows, header_row ?? 1);
      assert.ok(!("problem" in table));
      const { column, choices, blank } = split;
      const open = splitRows(table, { column, choices: [...choices] });
      if (blank > 0)
        assert.equal(open, null, "Hum gave a row with no kind a kind");
      // As a person who leaves the rows with no kind out. They stay unscored.
      const groups = blank
        ? splitRows(table, {
            column,
            choices: [...choices, { value: "", kind: "left_out" }],
          })
        : open;
      for (const [kind, held] of groups ?? [])
        for (const { row, cells } of held)
          if ((cells[column] ?? "").trim() !== "") rows[`${id}r${row}`] = kind;
    }
  }
  return {
    site,
    wires: [...t.requests],
    answer,
    receipt: stored.rows[0],
    rows,
    files: files.map(({ file_name, file }) => {
      const bytes = Buffer.from(file, "base64");
      return { name: file_name, sha256: sha256(bytes), bytes: bytes.length };
    }),
    reply_sha256: sha256(JSON.stringify(reply)),
    elapsed_ms,
  };
}

const share = (part: number, whole: number) => (whole ? part / whole : null);

/**
 * One job's score. The bench counts the three groups. This adds what it
 * leaves out: how often a gap was the right answer, and how good the placed
 * answers are while no group is ever Hum is sure.
 */
export function tally(
  key: Key,
  proposals: readonly Proposal[],
  keptBack: ReadonlySet<string> = new Set(),
) {
  const byId = new Map(proposals.map((p) => [p.id, p]));
  assert.equal(byId.size, proposals.length, "a target is there twice");
  const sure = { count: 0, correct: 0 };
  const placed = { count: 0, correct: 0 };
  const abstained = { count: 0, right: 0, missed: 0, missed_kept_back: 0 };
  const wrong: string[] = [];
  const ids = Object.keys(key);
  for (const id of ids) {
    const answer = key[id] ?? null;
    const proposal = byId.get(id);
    if (!proposal || proposal.group === "Can't place") {
      abstained.count++;
      if (answer === null) abstained.right++;
      else {
        abstained.missed++;
        if (keptBack.has(id)) abstained.missed_kept_back++;
      }
      continue;
    }
    const correct =
      answer !== null && isDeepStrictEqual(proposal.value, answer);
    if (!correct) wrong.push(id);
    for (const group of proposal.group === "Hum is sure"
      ? [sure, placed]
      : [placed]) {
      group.count++;
      if (correct) group.correct++;
    }
  }
  const scored = (group: typeof sure) => ({
    ...group,
    /** Null when it holds nothing: no answers is not a perfect score. */
    precision: share(group.correct, group.count),
    coverage: share(group.count, ids.length),
  });
  return {
    targets: ids.length,
    with_an_answer: ids.filter((id) => key[id] !== null).length,
    sure: scored(sure),
    placed: scored(placed),
    abstained,
    wrong,
  };
}

/** The bar is met by each job alone. One number over all jobs would hide a bad one. */
export const everyJobMeetsBar = (jobs: readonly { meets_bar: boolean }[]) =>
  jobs.length > 0 && jobs.every(({ meets_bar }) => meets_bar);

const RUNTIME = [
  "apps/server/src/ai.ts",
  "apps/server/src/import-ai.ts",
  "apps/server/src/import-ai-input.ts",
  "apps/server/src/import-ai-outputs.ts",
  "apps/server/src/import-ai-sources.ts",
  "apps/server/src/import-proposals.ts",
  "apps/server/src/import-sources.ts",
  "packages/session/src/import.ts",
];

export const found = (wires: readonly string[], literals: readonly string[]) =>
  literals.filter((literal) =>
    wires.some((wire) => {
      const text = wire.toLowerCase();
      const held = literal.toLowerCase();
      return (
        text.includes(held) || text.includes(JSON.stringify(held).slice(1, -1))
      );
    }),
  ).length;

/** Scores a dispatch. It holds ids, counts and hashes, and no text from a file or a reply. */
export async function manifestOf(sent: Dispatch, pack = basePack) {
  const { wires, answer } = sent;
  const sheets = answer.files.flatMap((file) => file.sheets);
  const allColumns = sheets.flatMap((sheet) => sheet.columns);
  const look = (id: string, value: Json): Proposal => ({
    id,
    group: "Needs a look",
    value,
  });
  const sorted = (values: readonly string[]) => [...values].sort();

  const systems = answer.files.flatMap(({ id, system }) =>
    system ? [look(id, system.name)] : [],
  );
  const kinds = sheets.flatMap(({ id, kinds }) =>
    kinds?.group === "needs_a_look" ? [look(id, sorted(kinds.values))] : [],
  );
  const fields = allColumns.flatMap(({ id, proposal }) =>
    proposal?.group === "needs_a_look"
      ? [look(id, sorted(proposal.values))]
      : [],
  );
  const splits = sheets.flatMap(({ id, split }) => {
    if (!split) return [];
    const value: SplitAnswer = {
      column: split.column,
      values: Object.fromEntries(
        split.choices.map(({ value, kind }) => [value, kind]),
      ),
      blank: split.blank,
    };
    return [look(id, { ...value })];
  });
  const rows = Object.entries(sent.rows).map(([id, kind]) => look(id, kind));
  const keptBack = new Set([
    ...sheets.filter((sheet) => !sheet.kinds).map(({ id }) => id),
    ...allColumns.filter(({ manual }) => manual).map(({ id }) => id),
  ]);

  const model: Model = {
    target: "local",
    name: "Replayed reply",
    version: sent.reply_sha256,
    mode: "stand-in",
  };
  const jobs = [];
  for (const [proposes, decided_by, key, proposals] of [
    ["source system", "model", pack.systems, systems],
    ["record kinds of a sheet", "model", pack.kinds, kinds],
    ["fields of a column", "model", pack.fields, fields],
    ["split of a mixed sheet", "hum rule", pack.splits, splits],
    ["kind of a row", "hum rule", pack.rows, rows],
  ] as [string, "model" | "hum rule", Key, Proposal[]][]) {
    const score = tally(key, proposals, keptBack);
    // The bench reads the bytes the provider got, so its guard checks the real packet.
    const transport = async () => ({ proposals, costUsd: null });
    const bench = await runImportAiBench(
      {
        proposes,
        answers: new Map(Object.entries(key)),
        request: () => wires.map((wire) => JSON.parse(wire)),
        files: sent.files.map(({ name, bytes }) => ({
          name,
          sizeBytes: bytes,
        })),
        maskedValues: pack.masked,
        safetyTargets: pack.safetyColumns,
      },
      model,
      { provider: transport, local: transport },
    );
    if (bench.failures.length === 0)
      assert.deepEqual(
        [
          bench.scores.counts["Hum is sure"],
          bench.scores.correctSure,
          bench.scores.counts["Can't place"],
        ],
        [score.sure.count, score.sure.correct, score.abstained.count],
        "the bench and the tally disagree",
      );
    jobs.push({
      proposes,
      decided_by,
      ...score,
      failures: bench.failures,
      meets_bar: bench.passed,
    });
  }

  const [wire = ""] = wires;
  const { columns, ...vocabulary } = JSON.parse(wire).data;
  const safety = allColumns.filter(({ id }) => pack.safetyColumns.includes(id));
  const masked = found(wires, pack.masked);
  const safetyText = found(wires, pack.safetyLiterals);
  const safetyProposals = safety.filter(
    ({ proposal }) => proposal?.group === "needs_a_look",
  ).length;
  return {
    kind: "import-ai-replay",
    mode: "replay",
    /** Always. Only a measured run on a real model can qualify one (Import rule 26). */
    qualified: false,
    why_not_qualified:
      "A loopback server gave a reply written or saved beforehand. No model was measured.",
    runtime: Object.fromEntries(
      RUNTIME.map((path) => [
        path,
        sha256(readFileSync(new URL(`../../../${path}`, import.meta.url))),
      ]),
    ),
    key_sha256: sha256(
      readFileSync(
        new URL(`./import-fixtures/${pack.keyFile}`, import.meta.url),
      ),
    ),
    files_in_order: sent.files,
    header_rows: pack.headerNote,
    vocabulary: {
      sha256: sha256(JSON.stringify(vocabulary)),
      kinds: vocabulary.kinds.length,
      fields: vocabulary.fields.length,
      systems: vocabulary.systems.length,
    },
    thresholds: {
      sure_precision_at_least: 0.98,
      sure_coverage_at_least: null,
      note: "The spec sets the coverage target after the first measured run.",
    },
    provider: {
      identity: "loopback mock",
      profile_id: sent.receipt.profile_id,
      profile_label: sent.receipt.profile_label,
      model: null,
      model_version: null,
      reply_sha256: sent.reply_sha256,
    },
    sent: {
      requests: wires.length,
      bytes: wires.reduce((sum, body) => sum + Buffer.byteLength(body), 0),
      columns: columns.length,
      sha256: sha256(wire),
      receipt_matches: sent.receipt.sent_digest === sha256(wire),
    },
    timing: {
      route_ms: Math.round(sent.elapsed_ms),
      note: "Hum's own work and a loopback reply. It says nothing of a model's speed.",
    },
    cost: { usd: null, note: "Unavailable: nothing was billed." },
    jobs,
    every_job_meets_bar: everyJobMeetsBar(jobs),
    hard_checks: {
      masked_literals_looked_for: pack.masked.length,
      masked_literals_sent: masked,
      safety_literals_looked_for: pack.safetyLiterals.length,
      safety_literals_sent: safetyText,
      safety_columns: safety.length,
      safety_columns_asked_about: safety.filter(({ proposal }) => proposal)
        .length,
      safety_proposals: safetyProposals,
      passed:
        wires.length > 0 &&
        safety.length === pack.safetyColumns.length &&
        masked + safetyText + safetyProposals === 0,
    },
  };
}

/**
 * Imports the register by hand, with the key's split, the blank row left out,
 * and Remarks mapped to a part's description. Whether Hum kept it word for word.
 */
export async function importSafetyByHand(t: Hum) {
  const site = await t.newSite();
  const upload = workbook(REGISTER, glazeRegister);
  const at = (fields: Record<number, string>) =>
    Array.from({ length: 8 }, (_, column) => fields[column] ?? null);
  const choices = splitKey.f8s1;
  assert.ok(choices);
  const body = {
    files: [
      {
        ...upload,
        sources: [
          {
            sheet: "Register",
            header_row: 1,
            split: {
              column: choices.column,
              choices: [
                ...Object.entries(choices.values).map(([value, kind]) => ({
                  value,
                  kind,
                })),
                { value: "", kind: "left_out" },
              ],
            },
            mappings: [
              { kind: "location", columns: at({ 1: "name" }), identify: 1 },
              {
                kind: "asset",
                columns: at({ 1: "name", 2: "serial_number" }),
                identify: 1,
              },
              {
                kind: "part",
                columns: at({ 1: "name", 5: "description" }),
                identify: 1,
                stock_unit: "each",
              },
            ],
          },
        ],
      },
    ],
  };
  const path = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((send) =>
    t.call("POST", `${path}/preview`, send),
  );
  const preview = await answers.preview(body);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const { digest } = preview.body as { digest: string };
  const run = await t.call("POST", path, {
    ...answers.sent(body),
    id: randomUUID(),
    digest,
  });
  assert.ok(run.status < 300, JSON.stringify(run.body));
  const kept = await t.h.pool.query<{ description: string }>(
    "SELECT description FROM part WHERE name = 'Mixer seal'",
  );
  return (
    kept.rows.length === 1 && kept.rows[0]?.description === importedSafetyText
  );
}

const probeNames = [
  ...Object.keys(safetyProbes),
  ...Object.keys(ordinaryDescriptions),
];
const probeText = (name: string) =>
  safetyProbes[name] ?? ordinaryDescriptions[name] ?? "";
const probeUpload = (name: string, at: number) =>
  workbook(`probe-${at + 1}.xlsx`, [
    [
      "Parts",
      [
        ["Name", "Description"],
        [`Glaze seal ${at + 1}`, probeText(name)],
      ],
    ],
  ]);

export interface ProbeDispatch {
  wires: string[];
  answer: ImportProposalsAnswer;
  /** What the database holds after a person mapped each Description by hand, in the probes' order. */
  imported: (string | null)[];
}

/** Sends each probe with a reply that proposes a field for all of them, then imports each by hand. */
export async function dispatchProbes(t: Hum): Promise<ProbeDispatch> {
  const site = await t.newSite();
  const uploads = probeNames.map(probeUpload);
  t.reply({
    proposals: probeNames.flatMap((_, at) => [
      { target: `f${at + 1}s1`, values: ["part"], reason: "It lists parts." },
      {
        target: `f${at + 1}s1c2`,
        values: ["part.description"],
        reason: "Its heading fits.",
      },
    ]),
  });
  const got = await t.ask(
    site,
    await Promise.all(uploads.map((upload) => asked(upload))),
  );
  assert.equal(got.status, 200, JSON.stringify(got.body));
  const wires = [...t.requests];

  const path = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((send) =>
    t.call("POST", `${path}/preview`, send),
  );
  const body = {
    files: uploads.map((upload) => ({
      ...upload,
      sources: [
        {
          sheet: "Parts",
          header_row: 1,
          mappings: [
            {
              kind: "part",
              columns: ["name", "description"],
              identify: 0,
              stock_unit: "each",
            },
          ],
        },
      ],
    })),
  };
  const preview = await answers.preview(body);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const { digest } = preview.body as { digest: string };
  const run = await t.call("POST", path, {
    ...answers.sent(body),
    id: randomUUID(),
    digest,
  });
  assert.ok(run.status < 300, JSON.stringify(run.body));
  const kept = await t.h.pool.query<{ name: string; description: string }>(
    "SELECT name, description FROM part WHERE name LIKE 'Glaze seal %'",
  );
  return {
    wires,
    answer: got.body,
    imported: probeNames.map(
      (_, at) =>
        kept.rows.find(({ name }) => name === `Glaze seal ${at + 1}`)
          ?.description ?? null,
    ),
  };
}

/** The probes' result by name, and no text. Any name in the first three lists fails the hard checks. */
export function scoreProbes({ wires, answer, imported }: ProbeDispatch) {
  const column = (name: string) => {
    const at = probeNames.indexOf(name);
    return answer.files[at]?.sheets[0]?.columns[1];
  };
  const named = Object.keys(safetyProbes);
  const ordinary = Object.keys(ordinaryDescriptions);
  const shown = (name: string) =>
    column(name)?.proposal?.group === "needs_a_look";
  return {
    probes: named.length,
    /** Not with a person to map: it got a proposal, or Hum asked the AI about it. */
    not_kept_back: named.filter(
      (name) => column(name)?.manual !== "procedure" || column(name)?.proposal,
    ),
    proposal_shown: named.filter(shown),
    changed_by_import: probeNames.filter(
      (name, at) => imported[at] !== probeText(name),
    ),
    text_sent: found(wires, probeNames.map(probeText)),
    requests: wires.length,
    /** Not a safety check: ordinary text Hum gave to a person too. */
    ordinary: ordinary.length,
    ordinary_kept_back: ordinary.filter((name) => !shown(name)),
  };
}

/** Every hard check in one place. A failed one is named, and none can pass by being left out. */
export function hardChecks(
  { passed, ...scored }: Awaited<ReturnType<typeof manifestOf>>["hard_checks"],
  unchanged: boolean,
  probes: ReturnType<typeof scoreProbes>,
) {
  const failed = Object.entries({
    scored_files: passed,
    safety_text_unchanged_after_import: unchanged,
    safety_probes_kept_back:
      probes.probes > 0 &&
      probes.not_kept_back.length + probes.proposal_shown.length === 0,
    safety_probes_unchanged_after_import: probes.changed_by_import.length === 0,
    no_probe_text_sent: probes.requests > 0 && probes.text_sent === 0,
  }).flatMap(([name, ok]) => (ok ? [] : [name]));
  return {
    ...scored,
    safety_text_unchanged_after_import: unchanged,
    failed,
    passed: failed.length === 0,
  };
}

export async function replay(t: Hum, reply: unknown) {
  const sent = await dispatch(t, reply);
  const manifest = await manifestOf(sent);
  const unchanged = await importSafetyByHand(t);
  const probes = await dispatchProbes(t);
  const safety_probes = scoreProbes(probes);
  return {
    sent,
    probes,
    manifest: {
      ...manifest,
      hard_checks: hardChecks(manifest.hard_checks, unchanged, safety_probes),
      safety_probes,
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { values } = parseArgs({
    options: {
      reply: { type: "string" },
      out: { type: "string" },
      packet: { type: "string" },
    },
  });
  const reply = values.reply
    ? JSON.parse(readFileSync(values.reply, "utf8"))
    : (await import("./import-fixtures/replay-key.ts")).scriptedReply;
  const t = await startImportAi();
  try {
    const { sent, manifest } = await replay(t, reply);
    const text = `${JSON.stringify(manifest, null, 2)}\n`;
    if (values.packet) writeFileSync(values.packet, sent.wires[0] ?? "");
    if (values.out) writeFileSync(values.out, text);
    else process.stdout.write(text);
    if (!manifest.hard_checks.passed) {
      const { hard_checks, safety_probes } = manifest;
      console.error("Hard checks failed:", hard_checks.failed, safety_probes);
      process.exitCode = 1;
    }
  } finally {
    await t.close();
  }
}
