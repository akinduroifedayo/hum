import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ImportReport,
  parseImportAsk,
  parseImportReport,
} from "@hum/session";
import type { Pool } from "pg";
import { summaryFacts } from "../../src/import-ask-facts.ts";
import { disclosureAt } from "../import-ai-harness.ts";
import type { Upload } from "../import-runner.ts";
import { importsAt } from "../restore-imports.ts";
import { type SyncHarness, services } from "../sync-harness.ts";
import { enableMatching, mockProvider } from "./loom.ts";

function answered(body: unknown) {
  const answer = parseImportAsk(body);
  assert.ok(answer.outcome === "answered", JSON.stringify(answer));
  return answer.facts;
}

/** Ask about the six files in review, then summarise their actual batch. */
export async function askSix(h: SyncHarness, site: string, files: Upload[]) {
  const { ai, sent, checks } = mockProvider();
  const disclosure = await enableMatching(h, site, ai);
  const source = await importsAt(
    h.appPool,
    site,
    undefined,
    randomUUID(),
    undefined,
    ai,
  );
  const root = `/api/sites/${site}/imports`;
  const { digest } = await source.preview({ files });
  const question = {
    question: "What will come in?",
    disclosure,
    open: [],
    files: files.map(({ file_name, file }) => ({
      file_name,
      file,
      sources: [{ sheet: null, header_row: 1 }],
    })),
    plan: { digest, sources: files.map((f) => f.sources) },
  };
  assert.equal(sent.length, 0);
  const review = answered(await source.call(`${root}/ask`, question));
  assert.equal(sent.length, 1);
  const request = { files, id: randomUUID(), digest };
  const first = parseImportReport(await source.call(root, request, 201));
  assert.equal(sent.length, 1);
  const path = `${root}/${first.id}/summary`;
  const summary = answered(await source.call(path, { disclosure }));
  const counts = (facts: typeof review) => facts.map((f) => [f.id, f.count]);
  assert.deepEqual(counts(summary), counts(review));
  for (const kind of [
    "location",
    "asset",
    "part",
    "meter",
    "pm",
    "work_order",
  ]) {
    const fact = summary.find((f) => f.id === `new.${kind}`);
    assert.ok(fact?.about === "records" && fact.count > 0);
    assert.deepEqual(
      fact.links.map(({ position, record_id }) => {
        assert.ok(record_id);
        assert.equal(first.outcomes[position]?.kind, kind);
        return record_id;
      }),
      first.outcomes.filter((o) => o.kind === kind).map((o) => o.record_id),
    );
  }
  const quiet = () => {
    assert.equal(sent.length, 2);
    assert.equal(checks(), 1, "health checks");
    for (const text of sent)
      assert.doesNotMatch(
        text,
        /Dock|Lathe|Spares|Isolate|Repair|Red|Fix|\.csv|\d/,
      );
    assert.match(JSON.parse(sent[0] ?? "").data.question, /^import_review\./);
    assert.equal(JSON.parse(sent[1] ?? "").data.question, "import_summary");
  };
  quiet();
  async function replay(
    pool: Pool,
    password: string,
    receiver: ReturnType<typeof mockProvider>,
  ) {
    quiet();
    const restored = await importsAt(
      pool,
      site,
      password,
      randomUUID(),
      undefined,
      receiver.ai,
    );
    const read = await restored.report(first.id);
    assert.deepEqual(read.outcomes, first.outcomes);
    assert.deepEqual(await restored.look(first.id), {
      state: "unavailable",
      before_restore: true,
    });
    assert.deepEqual(
      parseImportReport(await restored.call(root, request, 201)),
      read,
    );
    assert.deepEqual(
      await restored.call(root, { ...request, digest: "0".repeat(64) }, 409),
      { error: "id_taken" },
    );
    assert.deepEqual(summaryFacts(read), summaryFacts(first));
    assert.equal(
      summaryFacts({ ...read, outcomes: read.outcomes.slice(1) }),
      null,
    );
    const fresh = await disclosureAt(pool, receiver.ai.config, h.admin, site);
    assert.notEqual(fresh, disclosure);
    assert.deepEqual(await restored.call(path, { disclosure }), {
      outcome: "not_disclosed",
    });
    assert.equal(receiver.sent.length, 0);
    assert.deepEqual(
      answered(await restored.call(path, { disclosure: fresh })),
      summary,
    );
    assert.deepEqual(receiver.sent, [sent[1]]);
    assert.deepEqual(await restored.report(first.id), read);
    quiet();
  }
  return { first, quiet, replay };
}

/** Facts are rebuilt locally, including every undone import, before sign-in. */
export async function reportEvidence(pool: Pool) {
  const { imports } = services(pool);
  const { rows } = await pool.query<{ site_id: string; id: string }>(
    "SELECT site_id,id FROM import_batch ORDER BY id",
  );
  const evidence = [];
  for (const { site_id, id } of rows) {
    const report: ImportReport | null = await imports.report(site_id, id);
    assert.ok(report);
    const facts = summaryFacts(report);
    assert.ok(facts, id);
    evidence.push({
      site_id,
      id,
      counts: report.counts,
      outcomes: report.outcomes,
      facts,
    });
  }
  return evidence;
}
