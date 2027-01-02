import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { newReportChart, saidToSend } from "@hum/session";
import { createApprovalBriefs } from "../src/approval-brief.ts";
import { createRuleDrafts } from "../src/automation-draft.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createBacklogService } from "../src/backlog.ts";
import { createFirstWeekService } from "../src/first-week.ts";
import { createFirstWeekSuggestions } from "../src/first-week-suggestion.ts";
import { createImportsService } from "../src/imports.ts";
import { createNameplateService } from "../src/nameplate.ts";
import { createPmDraftsService } from "../src/pm-ai-draft.ts";
import { createPmsService } from "../src/pms.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import { createReportHandovers } from "../src/report-handover.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import { createRequestSuggestions } from "../src/request-suggestions.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import { latest } from "./approval-calls.ts";
import {
  call,
  h,
  id,
  line,
  make,
  ok,
  press,
  rule,
  setRoles,
  site,
} from "./approval-harness.ts";
import { asked, csv, disclosureAt } from "./import-ai-harness.ts";
import { gatedAi, MANAGED, neverLate, setAi } from "./late-ai-race.ts";
import { count, services } from "./sync-harness.ts";

// What each AI feature does when AI is switched off while it is being asked
// (#1800). `neverLate` goes through every point of a request; the tests after
// it are what stays: work by hand, records, and who may read them. Interval
// proposals and close-out drafts have files of their own. All names and
// figures are invented.

let ai: ReturnType<typeof gatedAi>;
let all: ReturnType<typeof services>;
type Change = Parameters<typeof setAi>[3];
const at = (where: string) => (change: Change) =>
  setAi(h.appPool, h.admin, where, change);
const set = (change: Change) => at(site)(change);
const write = (table: string, fields: Record<string, unknown>) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) => (await createRecord(tx, table, fields)).id,
  );
let serial = 0;
/** A word of letters only: some features send none that hold a digit. */
const word = () =>
  String(++serial).replace(/\d/g, (digit) => "abcdefghij"[Number(digit)] ?? "");

beforeEach(() => {
  ai = gatedAi(h.appPool);
  all = services(h.appPool);
});

/** Switches AI off when the answer's headers are in, and runs `ask`. */
async function offMeanwhile<T>(ask: () => Promise<T>): Promise<T> {
  await set({ mode: "on" });
  ai.at("afterHeaders", () => set({ mode: "off" }));
  return ask();
}

describe("the approver's brief", () => {
  const briefs = () =>
    createApprovalBriefs({ pool: h.appPool, gateway: ai.gateway });
  const waiting = async () => {
    await rule(`Everything ${word()}`);
    const order = await make({
      title: `Replace press seal ${word()}`,
      description: "The seal weeps at full pressure.",
    });
    return (await latest(order)).id;
  };
  const given = (found: object) =>
    "brief" in found && found.brief !== null && found.brief !== undefined;

  it("is never late", async () => {
    ai.reply = () => ({ work: 0, why: [1] });
    const service = briefs();
    await neverLate({
      ai,
      feature: "approver_brief",
      set,
      ask: async () => service.write(id("Manager"), await waiting()),
      waits: false,
      given,
    });
  });

  it("is not shown to a second reader while AI is off, and a new request after doesn't join the old one", async () => {
    ai.reply = () => ({ work: 0, why: [1] });
    await set({ mode: "on" });
    const service = briefs();
    const approval = await waiting();
    const manager = id("Manager");
    assert.ok(given(await service.write(manager, approval)));
    await set({ mode: "off" });
    assert.ok(!given(await service.read(h.admin, approval)));
    await set({ mode: "on" });
    assert.ok(given(await service.read(h.admin, approval)));

    const next = await waiting();
    const sends = ai.sent.length;
    let fresh: ReturnType<typeof service.write> | undefined;
    ai.at("afterHeaders", async () => {
      await set({ mode: "off" });
      await set({ mode: "on" });
      fresh = service.write(manager, next);
      // The old one stays open until the new one has left, if it ever does.
      for (let looks = 0; ai.sent.length - sends < 2 && looks < 500; looks += 1)
        await h.pool.query("SELECT 1");
    });
    await service.write(manager, next);
    assert.equal(ai.sent.length - sends, 2);
    assert.ok(fresh && given(await fresh), "the new request has its answer");
  });
});

describe("the same past fixes", () => {
  it("are never summed up late, and aren't shown while AI is off", async () => {
    ai.reply = () => ({ show: ["same_cause", "same_remedy"] });
    const service = createSimilarFixSummaries({
      pool: h.appPool,
      gateway: ai.gateway,
      similarFixes: all.workOrders.similarFixes,
      technicalDocuments: all.documents.technicalFor,
      pagesOf: async () => ({ problem: "no_text" }),
    });
    const closed = async (asset: string, on: string) => {
      const client = await h.pool.connect();
      const order = randomUUID();
      const other = (text: string) => JSON.stringify({ key: "other", text });
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");
        await client.query("SELECT set_config('hum.actor', $1, true)", [
          h.admin,
        ]);
        await client.query(
          `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
             status, status_since, urgency, priority, target_from, finish_by, created_by)
           VALUES ($1, $2, $3, $4, $5, 'Belt slips', 'breakdown', 'closed', $6, 'normal', 3, $6, $6, $7)`,
          [order, site, `OLD-${++serial}`, asset, line, on, h.admin],
        );
        await client.query(
          `INSERT INTO work_order_closeout (id, site_id, cause, remedy, parts_used)
           VALUES ($1, $2, $3, $4, '[]')`,
          [order, site, other("Worn belt"), other("Belt replaced")],
        );
        await client.query("COMMIT");
      } finally {
        client.release();
      }
    };
    const person = id("Technician");
    const open = async () => {
      const asset = await write("asset", {
        site_id: site,
        location_id: line,
        name: `Example Belt ${word()}`,
      });
      await closed(asset, "2026-11-02T10:00:00.000Z");
      await closed(asset, "2026-11-09T10:00:00.000Z");
      return make({ asset_id: asset, title: "Belt slips" });
    };
    const given = (found: object) =>
      "summary" in found && found.summary !== null;
    await neverLate({
      ai,
      feature: "similar_fixes",
      set,
      ask: async () => service.write(person, await open()),
      waits: false,
      given,
    });
    const order = await open();
    assert.ok(given(await service.write(person, order)));
    await set({ features: { similar_fixes: false } });
    assert.ok(!given(await service.read(id("Planner"), order)));
    const list = await all.workOrders.similarFixes(person, order);
    assert.ok(!("error" in list) && list.fixes.length === 2, "the list stays");
    await set({ features: { similar_fixes: true } });
    assert.ok(given(await service.read(id("Planner"), order)));
  });
});

describe("a rule draft", () => {
  it("is never late, and a rule can be made by hand", async () => {
    const said = "Example Line";
    ai.reply = () => ({
      outcome: "draft",
      name: "Line breakdowns",
      event: { value: "work_order_created", said: "is created" },
      conditions: [
        { kind: "work_type", value: "breakdown", said: "breakdown" },
        { kind: "location", said },
      ],
      actions: [
        {
          kind: "notify",
          said: "tell",
          recipients: [{ kind: "role", value: "Planner", said: "Planner" }],
        },
      ],
    });
    const rules = createAutomationRulesService({ pool: h.appPool });
    const drafts = createRuleDrafts({ gateway: ai.gateway, rules });
    const draft = () =>
      drafts.draft(
        id("Planner"),
        site,
        `When a breakdown is created on ${said}, tell the Planner`,
      );
    const given = (reply: object) => "kind" in reply && reply.kind === "draft";
    await neverLate({ ai, feature: "rule_drafts", set, ask: draft, given });

    // Switched off after the gateway answered, while Hum works out the preview.
    const slow = createRuleDrafts({
      gateway: ai.gateway,
      rules: {
        ...rules,
        preview: async (...of) => {
          const preview = await rules.preview(...of);
          await set({ mode: "off" });
          return preview;
        },
      },
    });
    assert.deepEqual(
      await slow.draft(
        id("Planner"),
        site,
        `When a breakdown is created on ${said}, tell the Planner`,
      ),
      { kind: "none", reason: "ai_off" },
    );
    const view = await rules.list(id("Planner"), site);
    assert.ok(!("error" in view) && view.choices, "the editor still opens");
  });
});

describe("the causes of a backlog change", () => {
  it("are never late, and the figures stay", async () => {
    const backlog = createBacklogService({
      pool: h.appPool,
      gateway: ai.gateway,
    });
    const { rows } = await h.pool.query<{ now: Date }>(
      "SELECT clock_timestamp() AS now",
    );
    const from = rows[0]?.now.toISOString() ?? "";
    await make({ title: "Private seal one" });
    await make({ title: "Private seal two" });
    ai.reply = () => ({ causes: [] });
    const viewer = id("Supervisor");
    await neverLate({
      ai,
      feature: "ask_hum",
      other: "pm_drafts",
      set,
      ask: () =>
        backlog.causes(viewer, site, { from, to: new Date().toISOString() }),
      given: (answer: object) =>
        "state" in answer && answer.state === "answered",
    });
    await set({ mode: "off" });
    const change = await backlog.change(viewer, site, from);
    assert.ok("after" in change && change.after.state === "available");
  });
});

describe("the first week's suggestion", () => {
  it("is never late", async () => {
    const home = (
      await h.pool.query<{ id: string }>(
        "SELECT id FROM site WHERE id <> $1 ORDER BY created_at LIMIT 1",
        [site],
      )
    ).rows[0]?.id as string;
    const place = await write("location", { site_id: home, name: "Utilities" });
    const firstWeek = createFirstWeekService({ pool: h.appPool });
    const suggestions = createFirstWeekSuggestions({
      pool: h.appPool,
      firstWeek,
      gateway: ai.gateway,
    });
    ai.reply = () => ({ fact: "assets_unlabelled" });
    await neverLate({
      ai,
      feature: "first_week_suggestions",
      set: at(home),
      async ask() {
        // One more critical asset makes it a new question.
        const asset = await write("asset", {
          site_id: home,
          location_id: place,
          name: `Boiler ${word()}`,
        });
        await withActor(h.appPool, h.admin, (tx) =>
          updateRecord(tx, "asset", asset, {
            criticality: JSON.stringify({
              safety: 1,
              production: 5,
              quality: 1,
              repairCost: 2,
            }),
          }),
        );
        return suggestions.suggest({ person: h.admin });
      },
      given: (found: object) =>
        "suggestion" in found && found.suggestion !== null,
    });
    await at(home)({ mode: "off" });
    assert.deepEqual(await suggestions.suggest({ person: h.admin }), {
      suggestion: null,
    });
    assert.ok((await firstWeek.read(h.admin))?.steps.length, "the list stays");
  });
});

describe("an import", () => {
  const places = csv("places.csv", "ID,Name\nL1,Coil Bay\nL2,Resin Annex\n");
  const imports = () =>
    createImportsService({ pool: h.appPool, gateway: ai.gateway });
  /** As the page sends it: with the disclosure shown when it opened. */
  const disclosure = () => disclosureAt(h.appPool, MANAGED, h.admin, site);
  const sets = () =>
    count(h.pool, "SELECT count(*) AS n FROM import_proposal_set");

  it("is never matched late, and a late match is never kept", async () => {
    const service = imports();
    ai.reply = () => ({
      proposals: [
        { target: "f1s1", values: ["location"], reason: "Its heading fits." },
        {
          target: "f1s1c2",
          values: ["location.name"],
          reason: "Its heading fits.",
        },
      ],
    });
    await neverLate({
      ai,
      feature: "import_matching",
      set,
      ask: async () =>
        service.propose(h.admin, site, {
          id: randomUUID(),
          disclosure: await disclosure(),
          sends: saidToSend("import_matching"),
          files: [await asked(places)],
        }),
      given: (answer: object) =>
        "outcome" in answer && answer.outcome === "proposals",
      kept: sets,
    });
  });

  it("question is never answered late, nor after the asker stops being an Admin", async () => {
    await set({ mode: "on", features: { import_matching: true } });
    const service = imports();
    ai.reply = (data) => ({
      facts: (data.sources as string[])
        .map((source) => JSON.parse(source))
        .filter(({ required }) => required)
        .map(({ id }) => id),
    });
    const person = await h.person("Sample Importer");
    await write("site_member", {
      site_id: site,
      person_id: person,
      roles: ["Admin"],
    });
    const ask = async () => {
      const file = await asked(places);
      return service.ask(person, site, {
        question: "What is left to decide?",
        disclosure: await disclosureAt(h.appPool, MANAGED, person, site),
        files: [
          {
            ...file,
            sources: file.sources.map(({ sheet }) => ({
              sheet,
              header_row: 1,
            })),
          },
        ],
        open: [
          {
            sheet: "f1s1",
            what: "identify",
            kind: "location",
            column: null,
            count: 1,
          },
        ],
        plan: null,
      });
    };
    const given = (answer: object) =>
      "outcome" in answer && answer.outcome === "answered";
    await neverLate({
      ai,
      feature: "ask_hum",
      other: "pm_drafts",
      set,
      ask,
      given,
    });
    ai.at("afterHeaders", () => set({ features: { import_matching: false } }));
    assert.ok(!given(await ask()), "it rests on import matching too");
    await set({ features: { import_matching: true } });
    ai.at("afterHeaders", () => setRoles(person, "Technician"));
    assert.ok(!given(await ask()));
  });
});

describe("a nameplate reading", () => {
  it("is never late, nor given after the person loses the role", async () => {
    const service = createNameplateService({
      pool: h.appPool,
      gateway: ai.gateway,
    });
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString(
      "base64",
    );
    ai.reply = () => ({
      outcome: "read",
      fields: [
        {
          key: "make",
          value: "Sample Pump Works",
          box: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
        },
      ],
      not_read: [],
      also_on_plate: [],
    });
    const reader = await h.person("Sample Reader");
    await write("site_member", {
      site_id: site,
      person_id: reader,
      roles: ["Planner"],
    });
    const ask = () => service.read(reader, site, photo);
    const given = (found: object) => !("error" in found);
    await neverLate({ ai, feature: "nameplate_reading", set, ask, given });
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      ai.at(moment, () => setRoles(reader, "Requester"));
      assert.ok(!given(await ask()), moment);
      await setRoles(reader, "Planner");
    }
    assert.ok(given(await ask()));
  });
});

describe("a PM draft", () => {
  it("is never late, nor kept for someone who may not build PMs any more", async () => {
    const cite = (quote: string) => ({
      page: null,
      quote,
      heading: null,
      why: "You wrote it.",
    });
    ai.reply = () => ({
      fields: {
        title: {
          value: "Check the drive belt",
          ...cite("check the drive belt"),
        },
        interval_days: { value: 30, ...cite("every month") },
      },
      checklist: [],
      parts: [],
    });
    const pms = createPmsService(h.appPool);
    const drafts = createPmDraftsService({
      pool: h.appPool,
      gateway: ai.gateway,
      pms,
      pagesOf: async () => ({ problem: "no_text" }),
    });
    const planner = await h.person("Sample PM Planner");
    await write("site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    });
    const ask = () =>
      drafts.create(planner, site, {
        asset_id: press,
        description: "Please check the drive belt every month",
        start_on: "2027-02-01",
      });
    const given = (found: object) => "draft" in found && found.draft !== null;
    const kept = () => count(h.pool, "SELECT count(*) AS n FROM pm_ai_draft");
    await neverLate({ ai, feature: "pm_drafts", set, ask, given, kept });
    const before = await kept();
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      ai.at(moment, () => setRoles(planner, "Technician"));
      assert.ok(!given(await ask()), moment);
      await setRoles(planner, "Planner");
    }
    assert.equal(await kept(), before);

    await offMeanwhile(ask);
    const made = await call("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: press,
      title: "Check the drive belt",
      interval_days: 30,
      start_on: "2027-02-01",
      lead_days: 4,
      checklist: [],
    });
    assert.equal(made.status, 201, "a PM by hand, AI off");
  });
});

describe("a report draft", () => {
  it("is never late", async () => {
    ai.reply = () => ({ kind: "draft", changes: { measure: "backlog_count" } });
    const asks = createReportDraftAsks({
      pool: h.appPool,
      gateway: ai.gateway,
    });
    await neverLate({
      ai,
      feature: "report_drafts",
      set,
      ask: () =>
        asks.ask(id("Planner"), site, {
          request: "Open work orders",
          earlier: [],
          chart: null,
          picked: { measure: null, asset_type: null },
        }),
      given: (reply: object) => "kind" in reply && reply.kind === "draft",
    });
  });
});

describe("a report's handover", () => {
  it("is never late; its lines wait while AI is off and a person's words don't", async () => {
    ai.reply = () => ({ figures: ["f1"] });
    const handovers = createReportHandovers({
      pool: h.appPool,
      runs: all.reportRuns,
      gateway: ai.gateway,
    });
    await make({ title: "Sample repair" });
    const owner = id("Planner");
    const run = randomUUID();
    await ok(
      call("Planner", "POST", `/api/sites/${site}/report-runs`, {
        id: run,
        source: {
          kind: "definition",
          name: "Handover",
          definition: {
            charts: [newReportChart(randomUUID(), "backlog_count")],
          },
        },
      }),
    );
    for (let state = "running"; state === "running"; ) {
      const read = await all.reportRuns.read(owner, site, run, 1);
      assert.ok(!("error" in read), JSON.stringify(read));
      state = read.state;
    }
    const start = async (commentary: string | null = null) => {
      const handover = randomUUID();
      const made = await handovers.save(owner, site, handover, {
        report_id: null,
        run: null,
        revision: 0,
        commentary,
        decisions: [],
      });
      assert.ok(!("error" in made), JSON.stringify(made));
      return handover;
    };
    await neverLate({
      ai,
      feature: "ask_hum",
      other: "pm_drafts",
      set,
      ask: async () => handovers.draft(owner, site, await start(), run),
      given: (found: object) => "handover" in found && found.handover !== null,
      kept: () =>
        count(h.pool, "SELECT count(*) AS n FROM report_handover_line"),
    });

    // Two lines: a person confirms the first and leaves the second.
    const words = "Two people short.";
    const mine = await start(words);
    const drafted = await handovers.draft(owner, site, mine, run);
    assert.ok("handover" in drafted && drafted.handover);
    const undecided = drafted.handover.summary[0]?.id;
    assert.ok(undecided);
    const reading = async () => {
      const read = await handovers.open(owner, site, mine, run);
      assert.ok(!("error" in read), JSON.stringify(read));
      return read;
    };
    await set({ mode: "off" });
    let read = await reading();
    assert.deepEqual([read.summary, read.commentary], [[], words]);
    const edited = await handovers.save(owner, site, mine, {
      report_id: null,
      run,
      revision: read.revision,
      commentary: "One person short.",
      decisions: [],
    });
    assert.ok(!("error" in edited), "the person's own words save, AI off");
    await set({ mode: "on" });
    read = await reading();
    assert.equal(read.summary[0]?.id, undecided, "nothing was deleted");
    const confirmed = await handovers.save(owner, site, mine, {
      report_id: null,
      run,
      revision: read.revision,
      commentary: read.commentary,
      decisions: [{ line: undecided, decision: "confirmed", note: null }],
    });
    assert.ok(!("error" in confirmed), JSON.stringify(confirmed));
    await set({ mode: "off" });
    assert.equal((await reading()).summary[0]?.decision, "confirmed");
  });
});

describe("a report's emailed summary", () => {
  it("is never late", async () => {
    ai.reply = () => ({ answer: "Nothing is late." });
    const summarise = createReportSummariser(ai.gateway);
    await neverLate({
      ai,
      feature: "ask_hum",
      other: "pm_drafts",
      set,
      ask: () =>
        summarise(
          { siteId: site, name: "Sample report", results: [] },
          AbortSignal.timeout(60_000),
        ),
      given: (summary: string | null) => summary !== null,
      waits: false,
    });
  });
});

describe("a request's suggestion", () => {
  const HEX = "0".repeat(64);
  const sent = async () => {
    const request = randomUUID();
    await withActor(h.pool, `request:${request}`, (tx) =>
      createRecord(tx, "request", {
        id: request,
        site_id: site,
        asset_id: press,
        location_id: line,
        description: `Squealing from the drive end ${word()}.`,
        token_hash: createHash("sha256").update(request).digest("hex"),
        device_hash: HEX,
        ip_hash: HEX,
      }),
    );
    return request;
  };
  const given = (found: object) =>
    "suggestion" in found && found.suggestion !== null;
  const service = () =>
    createRequestSuggestions({ pool: h.appPool, gateway: ai.gateway });
  const kept = () =>
    count(h.pool, "SELECT count(*) AS n FROM request_suggestion");

  it("is never late", async () => {
    ai.reply = () => ({ value: "high", reason: "New noise at the drive." });
    const suggestions = service();
    await neverLate({
      ai,
      feature: "triage_suggestions",
      set,
      ask: async () => suggestions.read(id("Planner"), site, await sent()),
      given,
      kept,
    });
  });

  it("is hidden from a second reader while AI is off, and from one who lost the role while waiting", async () => {
    ai.reply = () => ({ value: "high", reason: "New noise at the drive." });
    await set({ mode: "on" });
    const suggestions = service();
    const request = await sent();
    assert.ok(given(await suggestions.read(id("Planner"), site, request)));
    await set({ mode: "off" });
    const before = await kept();
    assert.ok(!given(await suggestions.read(h.admin, site, request)));
    assert.equal(await kept(), before, "the record stays");
    await set({ mode: "on" });
    assert.ok(given(await suggestions.read(id("Planner"), site, request)));

    const reader = await h.person("Sample Triager");
    await write("site_member", {
      site_id: site,
      person_id: reader,
      roles: ["Planner"],
    });
    ai.at("afterHeaders", () => setRoles(reader, "Technician"));
    assert.deepEqual(await suggestions.read(reader, site, await sent()), {
      error: "role_refused",
    });
  });
});

describe("a draft week", () => {
  const WEEK = "2027-02-01";
  it("is never late, nor given to someone who stopped being a Planner", async () => {
    const order = await make({ title: "Replace belt", estimated_hours: 2 });
    await ok(
      call("Planner", "POST", `/api/work-orders/${order}/plan`, {
        from: "approved",
      }),
    );
    ai.reply = () => ({ placements: [] });
    const weeks = createWeekDrafts({ pool: h.appPool, gateway: ai.gateway });
    const planner = await h.person("Sample Week Planner");
    await write("site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner"],
    });
    const ask = () => weeks.draft(planner, site, WEEK);
    const given = (found: object) =>
      "proposal" in found && found.proposal !== null;
    await neverLate({ ai, feature: "week_drafts", set, ask, given });
    for (const moment of ["afterHeaders", "afterAnswer"] as const) {
      ai.at(moment, () => setRoles(planner, "Technician"));
      assert.deepEqual(await ask(), { error: "role_refused" }, moment);
      await setRoles(planner, "Planner");
    }
  });

  it("says AI is off, and not that its placements were rejected, when it is withheld (#1799)", async () => {
    // Rows that Hum can't use: one names no work order here.
    ai.reply = () => ({
      placements: [
        { work_order_id: id("Planner"), day: WEEK, reason: "Fits the shift." },
      ],
    });
    await set({ mode: "on", features: { week_drafts: true } });
    const weeks = createWeekDrafts({ pool: h.appPool, gateway: ai.gateway });
    const ask = () => weeks.draft(id("Planner"), site, WEEK);
    const used = await ask();
    assert.ok("rejected_placements" in used && used.proposal === null);
    assert.equal(used.reason, "all_rejected");
    assert.equal(used.rejected_placements.total, 1);
    for (const moment of ["afterHeaders", "afterAnswer"] as const)
      for (const off of [
        { mode: "off" },
        { features: { week_drafts: false } },
      ] as const) {
        ai.at(moment, () => set(off));
        assert.deepEqual(await ask(), { proposal: null, reason: "ai_off" });
        await set({ mode: "on", features: { week_drafts: true } });
      }
  });
});
