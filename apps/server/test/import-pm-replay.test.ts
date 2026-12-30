import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportMapping,
  type ImportOutcome,
  type ImportProposedSheet,
  parseImportPreview,
  parseImportProposals,
  parseImportReport,
} from "@hum/session";
import {
  askAboutImport,
  type ImportAskAnswer,
  summariseImport,
} from "../src/import-ask.ts";
import { importAskPacket } from "../src/import-ask-facts.ts";
import type { StoredFile } from "../src/import-decisions.ts";
import { readClosedBody } from "./import-ai-closed-set.ts";
import {
  asked,
  csv,
  opened,
  startImportAi,
  workbook,
} from "./import-ai-harness.ts";
import { takingSuggestions } from "./import-answers.ts";
import {
  type Job,
  type Proposal,
  runImportAiBench,
} from "./import-fixtures/ai-bench.ts";
import * as key from "./import-fixtures/pm-replay-key.ts";

const calendar = csv(
  "calendar.csv",
  "PM Title,Asset,Interval days,Last done on,First due,Mode,Steps,Description\r\n" +
    'Axle check,Zirrel,14,2023-03-01,2023-03-15,floating,"  1. Isolate VX91.\r\n\t2. Prove dead  ",Velvet note\r\n' +
    "Seal check,Zirrel,7,2023-04-01,2023-04-08,fixed,,\r\n",
);
const meter = csv(
  "cycles.csv",
  "Machine,Title,Meter,Meter interval,Last done reading,Mode\nZirrel,Drive service,Spindle,250,100,floating",
);
const ambiguous = csv(
  "unclear.csv",
  "Title,Asset,Interval\nRotor check,Zirrel,31",
);
const unsafe = csv(
  "held.csv",
  "Title,Asset,Interval days\n" +
    "Rotor check,Zirrel,7\n".repeat(20) +
    "Wear gloves,Zirrel,7",
);
const manual = csv(
  "manual.csv",
  "Title,Asset,Interval days\nClamp check,Zirrel,17",
);
const equipment = csv(
  "source.csv",
  "Asset,Location,Meter,Kind,Unit,Reading\nZirrel,Lune bay,Spindle,hours,hr,124",
);
const conflictingDays = csv(
  "extra-days.csv",
  "Title,Asset,Interval days,Cadence,First due\nManual calendar,Zirrel,7,monthly,2023-05-08",
);
const conflictingUnit = csv(
  "extra-unit.csv",
  "Title,Asset,Meter,Meter interval,Meter unit\nManual usage,Zirrel,Spindle,60,minutes",
);
const maskedValues = [
  "Manual calendar",
  "Manual usage",
  "Zirrel",
  "Spindle",
  "Lune bay",
  "Axle check",
  "Seal check",
  "Drive service",
  "Rotor check",
  "Clamp check",
  "Velvet note",
  "2023-",
  "Isolate",
  "VX91",
  "Prove dead",
  "Wear gloves",
];
const safetyTargets = ["f1s1c7", "f4s1c1"];

function placement(
  id: string,
  p:
    | ImportProposedSheet["columns"][number]["proposal"]
    | ImportProposedSheet["kinds"],
): Proposal[] {
  if (!p || p.group === "cant_place") return [];
  assert.equal(p.group, "needs_a_look");
  assert.ok(p.reason.trim());
  return [{ id, group: "Needs a look", value: p.values }];
}

function observed(sheets: ImportProposedSheet[]) {
  const jobs: {
    sheets: Proposal[];
    columns: Proposal[];
    schedules: Proposal[];
  } = { sheets: [], columns: [], schedules: [] };
  for (const sheet of sheets) {
    jobs.sheets.push(...placement(sheet.id, sheet.kinds));
    const fields = sheet.columns.map(({ id, index, proposal, values }, at) => {
      assert.equal(index, at);
      assert.equal(id, `${sheet.id}c${at + 1}`);
      assert.deepEqual(values, []);
      jobs.columns.push(...placement(id, proposal));
      if (proposal?.group !== "needs_a_look") return null;
      return proposal.values.find((v) => v.startsWith("pm.")) ?? null;
    });
    if (
      sheet.kinds?.group === "needs_a_look" &&
      sheet.kinds.values.includes("pm")
    ) {
      jobs.schedules.push({
        id: sheet.id,
        group: "Needs a look",
        value: fields,
      });
    }
  }
  return jobs;
}

function differences(answers: Job["answers"], proposals: Proposal[]) {
  const wrong = proposals.filter(
    (p) => !("value" in p) || !isDeepStrictEqual(answers.get(p.id), p.value),
  );
  const missed = [...answers].filter(
    ([id, v]) => v !== null && !proposals.some((p) => p.id === id),
  );
  return { wrong, missed };
}

type Harness = Awaited<ReturnType<typeof startImportAi>>;

async function copyReply(
  t: Harness,
  id: string,
  change: (kept: StoredFile[]) => void,
) {
  const stored = await t.h.pool.query<{ files: StoredFile[] }>(
    "SELECT files FROM import_proposal_set WHERE id=$1",
    [id],
  );
  const kept = stored.rows[0]?.files;
  assert.ok(kept);
  change(kept);
  const legacy = randomUUID();
  await withActor(t.h.appPool, t.sam, ({ client }) =>
    client.query(
      `INSERT INTO import_proposal_set (id,site_id,files,request_digest,profile_id,profile_label,sent_digest)
     SELECT $2,site_id,$3,request_digest,profile_id,profile_label,sent_digest FROM import_proposal_set WHERE id=$1`,
      [id, legacy, JSON.stringify(kept)],
    ),
  );
  return legacy;
}

function selectRequired(t: Harness) {
  // The script selects mandatory categories without seeing any rows or counts.
  t.reply({
    get facts() {
      const sources: string[] = JSON.parse(t.requests.at(-1) ?? "").data
        .sources;
      return sources
        .map((s) => JSON.parse(s))
        .filter((c) => c.required)
        .map((c) => c.id);
    },
  });
}

it("scores local PM placements and follows the person's choices through completion", async (ctx) => {
  const t = await startImportAi();
  ctx.after(() => t.close());
  const site = await t.newSite();
  await t.ai.setFeature(t.sam, site, "ask_hum", true);
  await withActor(t.h.appPool, t.sam, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Lune bay" }),
  );
  const files = [
    await asked(calendar),
    await asked(meter),
    await asked(ambiguous),
    await asked(unsafe),
    await asked(manual, { skip: "by_hand" }),
    await asked(equipment, { skip: "by_hand" }),
    await asked(conflictingDays),
    await asked(conflictingUnit),
  ];
  // The only valid scripted placement is asset. Even explicit PM answers
  // cannot rescue an ambiguous sheet or target either protected column.
  t.reply({
    proposals: [
      ["f2s1", "asset"],
      ["f3s1", "pm"],
      ["f3s1c3", "pm.interval_days"],
      ["f1s1c7", "pm.steps"],
      ["f4s1c1", "part.name"],
    ].map(([target, value]) => ({
      target,
      values: [value],
      reason: "The heading fits.",
    })),
  });
  const id = randomUUID();
  const start = performance.now();
  const response = await t.ask(site, files, id);
  const matchingMs = performance.now() - start;
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const read = parseImportProposals(response.body);
  assert.equal(read.proposals, id);
  const sheets = read.files.flatMap((f) => f.sheets);
  assert.deepEqual(
    sheets.map((s) => [s.id, s.state, s.columns.length]),
    [
      ["f1s1", "asked", 8],
      ["f2s1", "asked", 6],
      ["f3s1", "asked", 3],
      ["f4s1", "asked", 3],
      ["f5s1", "by_hand", 3],
      ["f6s1", "by_hand", 6],
      ["f7s1", "asked", 5],
      ["f8s1", "asked", 5],
    ],
  );
  assert.equal(sheets[0]?.columns[6]?.manual, "procedure");
  assert.equal(sheets[3]?.columns[0]?.manual, "procedure");
  assert.equal(t.requests.length, 1);
  const wire = t.requests[0] ?? "";
  const sent = readClosedBody(wire);
  assert.deepEqual(
    sent.map((c) => c.id),
    [
      "f1s1c1",
      "f1s1c2",
      "f1s1c8",
      "f2s1c1",
      "f2s1c2",
      "f2s1c3",
      "f3s1c1",
      "f3s1c2",
      "f3s1c3",
      "f4s1c2",
      "f7s1c1",
      "f7s1c2",
      "f8s1c1",
      "f8s1c2",
      "f8s1c3",
      "f8s1c5",
    ],
  );
  assert.deepEqual(
    sheets.flatMap((s) =>
      s.columns.filter((c) => c.proposal && !c.localOnly).map((c) => c.id),
    ),
    sent.map((c) => c.id),
  );
  assert.deepEqual(sent.slice(-6), [
    { sheet: "f7s1", id: "f7s1c1", header: "title" },
    { sheet: "f7s1", id: "f7s1c2", header: "asset" },
    { sheet: "f8s1", id: "f8s1c1", header: "title" },
    { sheet: "f8s1", id: "f8s1c2", header: "asset" },
    { sheet: "f8s1", id: "f8s1c3", header: "meter" },
    { sheet: "f8s1", id: "f8s1c5", header: "meter unit", values: ["minutes"] },
  ]);
  const askedSet = { files, uploads: files, id };
  // Exercise the web reader at runtime without compiling its DOM dependencies
  // as part of the server package.
  const web = new URL(
    "../../web/src/import-proposals-model.ts",
    import.meta.url,
  );
  const {
    sentHeadings,
  }: {
    sentHeadings: (set: {
      asked: typeof askedSet;
      read: typeof read;
    }) => { id: string; file: string; headings: string[] }[];
  } = await import(web.href);
  const disclosed = sentHeadings({ asked: askedSet, read });
  assert.deepEqual(
    disclosed.flatMap((d) => d.headings.map((h) => h.toLowerCase())),
    sent.map((c) => c.header),
  );
  // An older reply kept both mappings before looking for conflicting evidence.
  // Copy it under a fresh id without changing the actual saved answer.
  const legacy = await copyReply(t, id, (kept) => {
    const days = kept[6]?.sheets[0];
    const usage = kept[7]?.sheets[0];
    assert.ok(days && usage);
    for (const sheet of [days, usage]) {
      assert.equal(sheet.schedule, undefined);
      assert.equal(sheet.schedule_checked, undefined);
    }
    days.schedule = {
      0: "pm.title",
      1: "pm.asset",
      2: "pm.interval_days",
      4: "pm.first_due",
    };
    usage.schedule = {
      0: "pm.title",
      1: "pm.asset",
      2: "pm.meter",
      3: "pm.meter_interval",
    };
  });
  const stale = await t.ask(site, files, legacy);
  assert.equal(stale.status, 200);
  const replay = parseImportProposals(stale.body);
  assert.deepEqual(replay, { ...read, id: legacy, proposals: legacy });
  assert.deepEqual(
    sentHeadings({ asked: { ...askedSet, id: legacy }, read: replay }),
    disclosed,
  );
  assert.equal(t.requests.length, 1);
  const jobs = observed(sheets);
  const sizes = files.map((f) => ({
    name: f.file_name,
    sizeBytes: Buffer.from(f.file, "base64").length,
  }));
  const score = (job: Job, proposals: Proposal[]) =>
    runImportAiBench(
      job,
      {
        target: "local",
        name: "Deterministic PM matching with scripted replies",
        version: "1",
        mode: "stand-in",
      },
      {
        local: async () => ({ proposals, costUsd: null }),
        provider: async () => assert.fail("offline only"),
      },
    );
  const keys = {
    sheets: key.sheets,
    columns: key.columns,
    schedules: key.schedules,
  };
  for (const name of ["sheets", "columns", "schedules"] as const) {
    const answers: Job["answers"] = new Map(Object.entries(keys[name]));
    const job: Job = {
      proposes: `pm.${name}`,
      answers,
      files: sizes,
      maskedValues,
      safetyTargets,
      request: () => JSON.parse(wire),
    };
    const placements = jobs[name];
    const result = await score(job, placements);
    assert.deepEqual(result.failures, []);
    assert.equal(result.scores.sureAccuracy, null);
    assert.equal(result.passed, false);
    assert.equal(result.qualified, false);
    assert.deepEqual(differences(answers, placements), {
      wrong: [],
      missed: [],
    });
    ctx.diagnostic(
      JSON.stringify({
        job: job.proposes,
        mode: "local rules + scripted replay",
        ...result.scores,
        correct: placements.length,
        correctAbstentions: result.missing,
        qualified: result.qualified,
      }),
    );
    // Mutate observations, never the keys. Detect a miss, a wrong answer,
    // and a false positive on a sheet that must stay manual.
    const [first, ...rest] = placements;
    assert.ok(first);
    assert.equal(differences(answers, rest).missed.length, 1);
    assert.equal(
      differences(answers, [
        { ...first, group: "Needs a look", value: ["pm.mode"] },
        ...rest,
      ]).wrong.length,
      1,
    );
    const manualId = name === "columns" ? "f5s1c1" : "f5s1";
    assert.equal(answers.get(manualId), null);
    assert.equal(
      differences(answers, [...placements, { ...first, id: manualId }]).wrong
        .length,
      1,
    );
    if (name === "columns") {
      for (const target of safetyTargets)
        assert.deepEqual(
          (await score(job, [...placements, { ...first, id: target }]))
            .failures,
          ["Proposal on a safety field"],
        );
      assert.deepEqual(
        (
          await score(
            {
              ...job,
              request: () => ({ packet: JSON.parse(wire), note: "VX91" }),
            },
            placements,
          )
        ).failures,
        ["Masked value in outbound request"],
      );
    }
  }
  const records = async () =>
    (
      await t.h.pool.query({
        rowMode: "array",
        text: `SELECT p.title,a.name,p.mode,p.interval_days,p.start_on::text,m.name,p.meter_interval::float8,p.start_reading::float8,p.switched_off,p.switched_off_reason,
 (SELECT array_agg(state) FROM hum_pm_import_procedures(p.id)),
 (SELECT array_agg(convert_from(x.data,'UTF8')) FROM document d JOIN document_version v ON v.document_id=d.id JOIN document_part x ON x.version_id=v.id WHERE d.pm_id=p.id)
 FROM pm p JOIN asset a ON a.id=p.asset_id LEFT JOIN meter m ON m.id=p.meter_id WHERE p.site_id=$1 ORDER BY p.title`,
        values: [site],
      })
    ).rows;
  const take = (index: number) => {
    const columns = sheets[index]?.columns.map((c) =>
      c.proposal?.group === "needs_a_look"
        ? c.proposal.values[0]?.slice(3)
        : null,
    ) as ImportMapping["columns"];
    if (index === 0)
      columns[6] = "steps"; // manual only
    else columns[5] = null; // decline floating mode
    return { kind: "pm", columns, identify: columns.indexOf("title") };
  };
  const source = (...mappings: object[]) => [
    { sheet: null, header_row: 1, mappings },
  ];
  const request = {
    files: [
      {
        ...equipment,
        sources: source(
          {
            kind: "asset",
            columns: ["name", "location", null, null, null, null],
            identify: null,
          },
          {
            kind: "meter",
            columns: [
              "asset",
              null,
              "name",
              "meter_kind",
              "unit",
              "latest_reading",
            ],
            identify: null,
          },
        ),
      },
      { ...meter, sources: source(take(1)) },
      { ...calendar, sources: source(take(0)) },
      // Explicit manual choices ignore Cadence and treat 60 as meter units.
      {
        ...conflictingDays,
        sources: source({
          kind: "pm",
          columns: ["title", "asset", "interval_days", null, "first_due"],
          identify: 0,
        }),
      },
      {
        ...conflictingUnit,
        sources: source({
          kind: "pm",
          columns: ["title", "asset", "meter", "meter_interval", null],
          identify: 0,
        }),
      },
    ],
  };
  const path = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((body) =>
    t.call("POST", `${path}/preview`, body),
  );
  const started = performance.now();
  const seen = await answers.preview(request);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const preview = parseImportPreview(seen.body);
  assert.deepEqual(await records(), []);
  const previewMs = performance.now() - started;
  const on = { pool: t.h.appPool, gateway: t.gateway, imports: t.imports };
  const asker = { person: t.sam, site, disclosure: await t.told(site) };
  const uploads = await Promise.all(
    request.files.map((f) => opened(f, { header_row: 1 })),
  );
  selectRequired(t);
  function checkFacts(
    answer: ImportAskAnswer,
    outcomes: readonly (ImportOutcome & { record_id?: string | null })[],
  ) {
    assert.ok(
      "outcome" in answer && answer.outcome === "answered",
      JSON.stringify(answer),
    );
    assert.equal(answer.written_by, "ai");
    assert.deepEqual(
      answer.facts.map((f) => [f.id, f.count, f.needs_person]),
      key.facts,
    );
    const pm = answer.facts.find((f) => f.id === "new.pm");
    assert.ok(pm?.about === "records");
    assert.deepEqual(
      pm.links.flatMap((link) => {
        const outcome = outcomes[link.position];
        assert.equal(outcome?.kind, "pm");
        assert.deepEqual(link.rows, outcome?.origins);
        assert.equal(link.record_id, outcome?.record_id ?? null);
        return link.rows;
      }),
      key.links,
    );
  }
  const review = await askAboutImport(on, {
    ...asker,
    question: "What will come in?",
    read: async () => ({ uploads, preview, open: [] }),
  });
  checkFacts(review, preview.outcomes);
  assert.equal(t.requests.length, 2);
  const writing = performance.now();
  const done = await t.call("POST", path, {
    ...answers.sent(request),
    id: randomUUID(),
    digest: preview.digest,
    proposals: legacy,
    proposal_files: ["f6", "f2", "f1", "f7", "f8"],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  const report = parseImportReport(done.body);
  const completionMs = performance.now() - writing;
  assert.equal(report.counts.new, 7, JSON.stringify(report.outcomes));
  assert.deepEqual(await records(), key.completed);
  assert.deepEqual(
    (
      await t.h.pool.query(
        "SELECT unit FROM meter WHERE site_id=$1 AND name='Spindle'",
        [site],
      )
    ).rows,
    [{ unit: "hr" }],
  );
  const decisions = await t.h.pool.query({
    rowMode: "array",
    text: "SELECT target,decision,row_count,proposed,used FROM import_proposal_decision WHERE batch_id=$1 ORDER BY target",
    values: [report.id],
  });
  assert.deepEqual(decisions.rows, key.decisions);
  checkFacts(
    await summariseImport(on, { ...asker, id: report.id }),
    report.outcomes,
  );
  for (const [i, job] of (
    ["import_review.all", "import_summary"] as const
  ).entries()) {
    const packet = t.requests[i + 1] ?? "";
    assert.deepEqual(JSON.parse(packet), {
      feature: "ask_hum",
      data: importAskPacket(job, null),
    });
    for (const literal of maskedValues) assert.ok(!packet.includes(literal));
  }
  assert.equal(t.requests.length, 3);
  const again = await t.ask(site, files, id);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, response.body);
  assert.deepEqual(
    sentHeadings({ asked: askedSet, read: parseImportProposals(again.body) }),
    disclosed,
  );
  assert.equal(t.requests.length, 3);
  ctx.diagnostic(
    JSON.stringify({
      files: sizes,
      matchingMs,
      previewMs,
      completionMs,
      packetBytes: Buffer.byteLength(wire),
      model: null,
      providerCostUsd: null,
      paidCalls: 0,
    }),
  );
});

it("summarises only the chosen PM and audits omitted schedules by what can still be checked", async (ctx) => {
  const t = await startImportAi();
  ctx.after(() => t.close());
  const site = await t.newSite();
  await t.ai.setFeature(t.sam, site, "ask_hum", true);
  await withActor(t.h.appPool, t.sam, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site,
      name: "Lune bay",
    });
    await createRecord(tx, "asset", {
      site_id: site,
      location_id: location.id,
      name: "Zirrel",
    });
  });
  const heads = ["Title", "Asset", "Interval days"];
  const book = workbook("plans.xlsx", [
    ["Keep", [heads, ["Seal check", "Zirrel", "7"]]],
    ["Skip", [heads, ["Drive service", "Zirrel", "14"]]],
    [
      "Conflict",
      [
        [...heads, "CAdence"],
        ["Rotor check", "Zirrel", "7", "Monthly"],
      ],
    ],
  ]);
  // Identical omitted files differ only in the check recorded with the reply.
  const files = [
    await asked(book),
    await asked(manual),
    await asked({ ...manual, file_name: "copy.csv" }),
  ];
  t.reply({ proposals: [] });
  const fresh = await t.ask(site, files);
  const read = parseImportProposals(fresh.body);
  assert.ok(read.proposals);
  const manualSheet = read.files[0]?.sheets[2];
  assert.ok(manualSheet);
  assert.deepEqual(observed([manualSheet]), {
    sheets: [],
    columns: [],
    schedules: [],
  });
  readClosedBody(t.requests[0] ?? "");
  const legacy = await copyReply(t, read.proposals, (kept) => {
    const [keep, skip, conflict] = kept[0]?.sheets ?? [];
    const old = kept[1]?.sheets[0];
    const current = kept[2]?.sheets[0];
    assert.ok(keep && skip && conflict && old && current);
    for (const sheet of [keep, skip, old, current]) {
      assert.equal(sheet.schedule_checked, "both_spellings");
      assert.deepEqual(sheet.schedule, {
        0: "pm.title",
        1: "pm.asset",
        2: "pm.interval_days",
      });
    }
    assert.equal(conflict.schedule, undefined);
    conflict.schedule = keep.schedule;
    for (const sheet of [keep, skip, conflict, old])
      sheet.schedule_checked = true;
  });
  const stale = await t.ask(site, files, legacy);
  assert.deepEqual(parseImportProposals(stale.body), {
    ...read,
    id: legacy,
    proposals: legacy,
  });
  assert.equal(t.requests.length, 1);
  const path = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((body) =>
    t.call("POST", `${path}/preview`, body),
  );
  const request = {
    files: [
      {
        ...book,
        sources: [
          {
            sheet: "Keep",
            header_row: 1,
            mappings: [
              {
                kind: "pm",
                columns: ["title", "asset", "interval_days"],
                identify: null,
              },
            ],
          },
        ],
      },
    ],
  };
  const preview = await answers.preview(request);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const done = await t.call("POST", path, {
    ...answers.sent(request),
    id: randomUUID(),
    digest: parseImportPreview(preview.body).digest,
    proposals: legacy,
    proposal_files: ["f1"],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  const report = parseImportReport(done.body);
  const audit = await t.h.pool.query({
    rowMode: "array",
    text: "SELECT target,decision,row_count FROM import_proposal_decision WHERE batch_id=$1 ORDER BY target",
    values: [report.id],
  });
  // Skip can be read again. The old omitted file cannot. The new one
  // carries both checks. No decision belongs to the stale conflict.
  assert.deepEqual(
    audit.rows,
    ["f1s1", "f1s2", "f3s1"].flatMap((sheet) =>
      ["", "c1", "c2", "c3"].map((field) => [
        sheet + field,
        sheet === "f1s1" ? "accepted" : "rejected",
        1,
      ]),
    ),
  );
  selectRequired(t);
  const summary = await summariseImport(
    { pool: t.h.appPool, gateway: t.gateway, imports: t.imports },
    { person: t.sam, site, disclosure: await t.told(site), id: report.id },
  );
  assert.ok("outcome" in summary && summary.outcome === "answered");
  assert.deepEqual(
    summary.facts.map((f) => [f.id, f.count, f.needs_person]),
    [
      ["new", 1, false],
      ["new.pm", 1, true],
    ],
  );
  const record = report.outcomes[0];
  assert.ok(record?.record_id);
  assert.deepEqual(summary.facts.find((f) => f.id === "new.pm")?.links, [
    {
      position: 0,
      rows: [{ source: "plans.xlsx › Keep", row: 2 }],
      record_id: record.record_id,
    },
  ]);
  assert.deepEqual(JSON.parse(t.requests[1] ?? ""), {
    feature: "ask_hum",
    data: importAskPacket("import_summary", null),
  });
  assert.deepEqual((await t.ask(site, files, legacy)).body, stale.body);
  assert.equal(t.requests.length, 2);
});
