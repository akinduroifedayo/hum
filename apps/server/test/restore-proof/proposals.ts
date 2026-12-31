import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  parseImportPreview,
  parseImportReport,
  saidToSend,
} from "@hum/session";
import type pg from "pg";
import { createAiService, parseAiConfig } from "../../src/ai.ts";
import type { StoredFile } from "../../src/import-decisions.ts";
import { readClosedBody } from "../import-ai-closed-set.ts";
import { asked, csv, disclosureAt } from "../import-ai-harness.ts";
import { takingSuggestions } from "../import-answers.ts";
import { callHeaders, type SyncHarness } from "../sync-harness.ts";
import { Answer } from "./answer.ts";

const contents = `Type,Name,Unit,Cost,Full Name,Email,Phone,Hourly Rate,Notes
Location,Frit bay,,,IP Una Reed,una@example.test,555-0107,37.85,Private kiln note
Part,Glaze seal,each,2.50,,,,,`;
const omitted = csv("ip-spare.csv", contents);
const retained = csv("ip-kiln.csv", contents);
const proposal = (target: string, ...values: string[]) => ({
  target,
  values,
  reason: "Its heading fits.",
});

/** Only an explicit request for proposals should reach the scripted model. */
export function kilnModel() {
  const requests: string[] = [];
  let checks = 0;
  const config = parseAiConfig(
    {
      local_servers: [
        {
          id: "kiln",
          label: "Kiln model",
          base_url: "http://127.0.0.1:9",
          check_path: "/check",
          request_path: "/run",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
  );
  const fetch: typeof globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/check")) {
      checks++;
      return new Response();
    }
    requests.push(String(init?.body));
    return Response.json({
      proposals: [
        proposal("f1s1", "location"),
        proposal("f2s1", "location", "part"),
        proposal("f2s1c3", "part.stock_unit"),
        proposal("f2s1c4", "part.quantity"),
      ],
    });
  };
  return { ai: { config, fetch }, requests, checks: () => checks };
}

export async function seedProposals(
  h: SyncHarness,
  model: ReturnType<typeof kilnModel>,
) {
  const person = await h.person("IP Orla Flint");
  const { id: site } = await h.createSite("IP Glaze Kiln", [person], ["Admin"]);
  const ai = createAiService({ pool: h.appPool, ...model.ai });
  const on = await ai.setProvider(person, site, true, {
    version: 0,
    mode: "local",
    profile_id: "kiln",
  });
  assert.ok(!("error" in on));
  await ai.setFeature(person, site, "import_matching", true);
  const headers = callHeaders(h.bearer((await h.signIn(person)).token));
  const post = async (path: string, body: unknown) => {
    const response = await h.app.request(`/api/sites/${site}/imports${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
    };
  };
  const set = randomUUID();
  const request = {
    id: set,
    sends: saidToSend("import_matching"),
    disclosure: await disclosureAt(h.appPool, model.ai.config, person, site),
    files: [await asked(omitted), await asked(retained)],
  };
  assert.equal(model.requests.length, 0);
  const reply = await post("/proposals", request);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  const answer = new Answer(reply.body, "kiln proposals");
  assert.equal(answer.get("proposals").text(), set);
  assert.equal(model.requests.length, 1);
  const sent = model.requests[0] ?? "";
  const privateWords =
    /Una Reed|una@example|555-0107|37\.85|Private kiln note|ip-.*csv/i;
  assert.doesNotMatch(sent, privateWords);
  const columns = readClosedBody(sent);
  for (const sheet of ["f1s1", "f2s1"]) {
    const personal = ["full name", "email", "phone", "hourly rate", "notes"];
    assert.deepEqual(
      columns.filter((c) => c.sheet === sheet && personal.includes(c.header)),
      personal.map((header, i) => ({
        sheet,
        id: `${sheet}c${i + 5}`,
        header,
      })),
    );
  }

  // Identical bytes, different answers. Only the second upload goes forward.
  const mapping = (kind: string, unit: string | null, cost: string | null) => ({
    kind,
    identify: 1,
    columns: [null, "name", unit, cost, null, null, null, null, null],
  });
  const split = {
    column: 0,
    choices: [
      { value: "Location", kind: "location" },
      { value: "Part", kind: "part" },
    ],
  };
  const files = [
    {
      ...retained,
      sources: [
        {
          sheet: null,
          header_row: 1,
          split,
          mappings: [
            mapping("location", null, null),
            mapping("part", "stock_unit", "unit_cost"),
          ],
        },
      ],
    },
  ];
  const answers = takingSuggestions((body) => post("/preview", body));
  const preview = await answers.preview({ files });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const result = await post("", {
    ...answers.sent({ files }),
    id: randomUUID(),
    digest: parseImportPreview(preview.body).digest,
    proposals: set,
    proposal_files: ["f2"],
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const batch = parseImportReport(result.body).id;
  const digest = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const kinds = ["location", "part"];
  const divided = {
    column: "f2s1c1",
    choices: split.choices.map(({ kind }) => ({ kind, value: kind })),
  };
  return async (pool: pg.Pool) => {
    assert.equal(model.requests.length, 1);
    const sets = await pool.query<{ files: StoredFile[] }>(
      `
      SELECT files FROM import_proposal_set
      WHERE id=$1 AND site_id=$2 AND created_by=$3 AND sent_digest=$4`,
      [set, site, person, digest(sent)],
    );
    const stored = sets.rows[0]?.files;
    assert.ok(stored);
    assert.deepEqual(
      stored.map((f) => [
        f.sha256,
        f.sheets.map((s) => [s.id, s.kinds?.values]),
      ]),
      [
        [digest(contents), [["f1s1", ["location"]]]],
        [digest(contents), [["f2s1", kinds]]],
      ],
    );
    assert.doesNotMatch(JSON.stringify(stored), privateWords);
    const second = stored[1]?.sheets[0];
    assert.deepEqual(second?.split, divided);
    assert.deepEqual(
      second?.columns.flatMap((c) =>
        c.fields ? [[c.id, c.fields.values]] : [],
      ),
      [
        ["f2s1c3", ["part.stock_unit"]],
        ["f2s1c4", ["part.quantity"]],
      ],
    );
    const audit = await pool.query(
      `SELECT after_value FROM audit_entry
       WHERE table_name = 'import_proposal_decision' AND record_id IN
         (SELECT id FROM import_proposal_decision WHERE batch_id = $1)`,
      [batch],
    );
    assert.equal(audit.rowCount, 5);
    assert.doesNotMatch(JSON.stringify(audit.rows), privateWords);
    const decisions = await pool.query({
      rowMode: "array",
      text: `
      SELECT target, about, decision, proposed, used, row_count
      FROM import_proposal_decision
      WHERE set_id=$1 AND batch_id=$2 AND site_id=$3 AND created_by=$4 ORDER BY sync_seq`,
      values: [set, batch, site, person],
    });
    const unit = ["part.stock_unit"];
    assert.deepEqual(decisions.rows, [
      ["f1s1", "kinds", "rejected", ["location"], null, 2],
      ["f2s1", "kinds", "accepted", kinds, kinds, 2],
      ["f2s1", "split", "accepted", divided, divided, 2],
      ["f2s1c3", "field", "accepted", unit, unit, 1],
      ["f2s1c4", "field", "edited", ["part.quantity"], ["part.unit_cost"], 1],
    ]);
  };
}
