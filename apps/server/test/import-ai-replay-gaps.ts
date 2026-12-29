/**
 * Replays the second pack of invented files, through the same route and scorer
 * as `import-ai-replay.ts`. It calls no AI and can qualify none.
 *
 *   node apps/server/test/import-ai-replay-gaps.ts [--reply reply.json] [--out manifest.json] [--packet packet.json]
 *
 * See `import-fixtures/AI-REPLAY.md`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { withActor } from "@hum/db";
import type { ImportProposalsAnswer } from "@hum/session";
import { asked, startImportAi } from "./import-ai-harness.ts";
import {
  askedOf,
  type Dispatch,
  dispatch,
  found,
  manifestOf,
  type ReplayPack,
  sha256,
} from "./import-ai-replay.ts";
import { takingSuggestions } from "./import-answers.ts";
import {
  gapDetails,
  gapFields,
  gapFileHashes,
  gapHeaderRows,
  gapKinds,
  gapMasked,
  gapReply,
  gapRows,
  gapSafetyColumns,
  gapSafetyLiterals,
  gapSplits,
  gapSystems,
  gapUploads,
  keptRule,
  keptSteps,
  LATE,
  manualsZip,
  zipLiterals,
} from "./import-fixtures/replay-gaps.ts";

type Hum = Awaited<ReturnType<typeof startImportAi>>;

function uploads() {
  const files = gapUploads();
  for (const { file_name, file } of files)
    assert.equal(
      sha256(Buffer.from(file, "base64")),
      gapFileHashes[file_name],
      `${file_name} changed. Check its answers in replay-gaps.ts, then pin it again.`,
    );
  return files;
}

export const gapPack: ReplayPack = {
  uploads,
  headerRows: gapHeaderRows,
  headerNote: "row 3 of layouts.xlsx's first sheet, row 1 of every other",
  keyFile: "replay-gaps.ts",
  systems: gapSystems,
  kinds: gapKinds,
  fields: gapFields,
  splits: gapSplits,
  rows: gapRows,
  masked: gapMasked,
  safetyColumns: gapSafetyColumns,
  safetyLiterals: gapSafetyLiterals,
};

const lateUpload = () => {
  const late = uploads().find(({ file_name }) => file_name === LATE);
  assert.ok(late);
  return late;
};

const proposed = (files: ImportProposalsAnswer["files"]) =>
  files
    .flatMap(({ sheets }) => sheets.flatMap(({ columns }) => columns))
    .filter(({ id, proposal }) => proposal && gapSafetyColumns.includes(id))
    .length;

/** Asks again for the saved answer, then for an older one that does hold proposals on safety columns. */
async function savedAnswers(t: Hum, sent: Dispatch) {
  const files = await askedOf(gapPack);
  const sends = t.requests.length;
  const again = await t.ask(sent.site, files, sent.answer.id);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const stored = await t.h.pool.query<{
    files: ImportProposalsAnswer["files"];
  }>("SELECT files FROM import_proposal_set WHERE id = $1", [sent.answer.id]);
  const kept = stored.rows[0]?.files;
  assert.ok(kept);
  const storedColumns = kept.flatMap(({ sheets }) =>
    sheets.flatMap(({ columns }) => columns.map(({ id }) => id)),
  );

  const planted = structuredClone(kept) as unknown as {
    sheets: { id: string; columns: unknown[] }[];
  }[];
  for (const id of gapSafetyColumns) {
    const sheet = planted
      .flatMap(({ sheets }) => sheets)
      .find((s) => id.startsWith(`${s.id}c`));
    assert.ok(sheet);
    sheet.columns.push({
      id,
      heading: "remarks",
      fields: { values: ["part.description"], reason: "Its heading fits." },
    });
  }
  const older = randomUUID();
  await withActor(t.h.appPool, t.sam, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id, site_id, files, request_digest,
         profile_id, profile_label, sent_digest)
       SELECT $2, site_id, $3, request_digest, profile_id, profile_label,
         sent_digest
       FROM import_proposal_set WHERE id = $1`,
      [sent.answer.id, older, JSON.stringify(planted)],
    ),
  );
  const old = await t.ask(sent.site, files, older);
  assert.equal(old.body.outcome, "proposals", JSON.stringify(old.body));
  return {
    same_answer: isDeepStrictEqual(again.body, sent.answer),
    safety_columns_stored: storedColumns.filter((id) =>
      gapSafetyColumns.includes(id),
    ).length,
    safety_proposals: proposed(again.body.files),
    planted_in_older_answer: gapSafetyColumns.length,
    planted_safety_proposals_shown: proposed(old.body.files),
    requests: t.requests.length - sends,
  };
}

/** A ZIP is never matched. Beside an import, it changes no byte of what the AI is sent. */
async function zipKeptBack(t: Hum) {
  const site = await t.newSite();
  const zip = manualsZip();
  const late = await asked(lateUpload());
  t.reply({ proposals: [] });
  const alone = await t.ask(site, [late]);
  assert.equal(alone.body.outcome, "proposals", JSON.stringify(alone.body));

  const supply = randomUUID();
  const staged = await t.h.app.request(
    `http://hum.test/api/sites/${site}/imports/attachments/${supply}`,
    {
      method: "PUT",
      headers: {
        ...t.headers,
        "content-type": "application/octet-stream",
        "x-file-name": "manuals.zip",
        "x-attachment-kind": "zip",
      },
      body: new Uint8Array(zip),
    },
  );
  assert.equal(staged.status, 201, await staged.text());
  const beside = await t.ask(site, [late]);
  assert.equal(beside.body.outcome, "proposals", JSON.stringify(beside.body));
  const wires = [...t.requests];

  const path = `/api/sites/${site}/imports/proposals`;
  const file = {
    file_name: "manuals.zip",
    file: zip.toString("base64"),
    sources: [{ sheet: null, header_row: 1 }],
  };
  const asFile = await t.call("POST", path, {
    id: randomUUID(),
    files: [file],
  });
  const asSupply = await t.call("POST", path, {
    id: randomUUID(),
    files: [late],
    attachments: { id: supply, files: 1 },
  });
  return {
    name: "manuals.zip",
    sha256: sha256(zip),
    bytes: zip.length,
    same_packet_with_zip_staged: wires.length === 2 && wires[0] === wires[1],
    zip_literals_sent: found(wires, zipLiterals),
    as_a_file: asFile.body.error ?? asFile.body.outcome,
    as_an_attachment: asSupply.body.error ?? asSupply.body.outcome,
    requests_for_either: t.requests.length - wires.length,
  };
}

/** Imports one late safety column as a part's description, by hand. */
async function importLate(t: Hum, column: number) {
  const site = await t.newSite();
  const at = (fields: Record<number, string>) =>
    Array.from({ length: 9 }, (_, place) => fields[place] ?? null);
  const body = {
    files: [
      {
        ...lateUpload(),
        sources: [
          {
            sheet: null,
            header_row: 1,
            split: {
              column: 0,
              choices: [
                { value: "Equipment", kind: "left_out" },
                { value: "Location", kind: "left_out" },
                { value: "Part", kind: "part" },
                { value: "", kind: "left_out" },
              ],
            },
            mappings: [
              {
                kind: "part",
                columns: at({ 1: "name", [column]: "description" }),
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
  const id = randomUUID();
  const run = await t.call("POST", path, { ...answers.sent(body), id, digest });
  assert.ok(run.status < 300, JSON.stringify(run.body));
  const kept = await t.h.pool.query<{ description: string }>(
    "SELECT description FROM part WHERE name = 'Slip valve' ORDER BY created_at DESC LIMIT 1",
  );
  return kept.rows[0]?.description;
}

export async function replayGaps(t: Hum, reply: unknown = gapReply) {
  const sent = await dispatch(t, reply, gapPack);
  const saved_answers = await savedAnswers(t, sent);
  const { hard_checks, ...scored } = await manifestOf(sent, gapPack);
  const zip = await zipKeptBack(t);
  const steps = await importLate(t, 6);
  const rule = await importLate(t, 8);
  const details = found(sent.wires, gapDetails);

  const failed = Object.entries({
    scored_files: hard_checks.passed,
    no_other_detail_sent: details === 0,
    late_safety_text_unchanged_after_import:
      steps === keptSteps && rule === keptRule,
    saved_answers_hold_no_safety_proposal:
      saved_answers.same_answer &&
      saved_answers.safety_columns_stored +
        saved_answers.safety_proposals +
        saved_answers.planted_safety_proposals_shown +
        saved_answers.requests ===
        0,
    zip_kept_back:
      zip.same_packet_with_zip_staged &&
      zip.as_a_file === "file" &&
      zip.as_an_attachment === "bad_request" &&
      zip.zip_literals_sent + zip.requests_for_either === 0,
    nothing_is_sure: scored.jobs.every(({ sure }) => sure.count === 0),
  }).flatMap(([name, ok]) => (ok ? [] : [name]));

  const { timing, ...steady } = {
    ...scored,
    hard_checks: {
      ...hard_checks,
      details_looked_for: gapDetails.length,
      details_sent: details,
      failed,
      passed: failed.length === 0,
    },
    saved_answers,
    zip,
    /** What a release decision needs. Null is not known: a replay measures none of it. */
    release: {
      hum_is_sure: "suppressed",
      dataset_sha256: sha256(
        JSON.stringify([scored.key_sha256, scored.files_in_order]),
      ),
      dataset_approved_by: null,
      model: null,
      model_version: null,
      model_ms: null,
      cost_usd: null,
      jobs: scored.jobs.map(({ proposes, targets, sure }) => ({
        proposes,
        targets,
        sure_precision: sure.precision,
        sure_precision_at_least: scored.thresholds.sure_precision_at_least,
        sure_coverage: sure.coverage,
        sure_coverage_at_least: scored.thresholds.sure_coverage_at_least,
      })),
    },
  };
  return {
    sent,
    manifest: {
      ...steady,
      /** Of all above. The same code, files and reply give the same one. */
      result_sha256: sha256(JSON.stringify(steady)),
      timing,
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
  const t = await startImportAi();
  try {
    const { sent, manifest } = await replayGaps(
      t,
      values.reply ? JSON.parse(readFileSync(values.reply, "utf8")) : gapReply,
    );
    const text = `${JSON.stringify(manifest, null, 2)}\n`;
    if (values.packet) writeFileSync(values.packet, sent.wires[0] ?? "");
    if (values.out) writeFileSync(values.out, text);
    else process.stdout.write(text);
    if (!manifest.hard_checks.passed) {
      console.error("Hard checks failed:", manifest.hard_checks.failed);
      process.exitCode = 1;
    }
  } finally {
    await t.close();
  }
}
