import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  readAuditTrail,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type BacklogOrder,
  isReportBacklogChart,
  newReportChart,
  parseReportDeliveries,
  parseReportSchedule,
  parseReportSchedulePreview,
  parseReportSchedules,
  type ReportRefusal,
  type ReportScheduleSettings,
  reportBacklogResult,
  reportLink,
} from "@hum/session";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup, type MailAttemptFailure } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportOwnershipService } from "../src/report-ownership.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { createReportSharingService } from "../src/report-sharing.ts";
import { createReportTrash } from "../src/report-trash.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const PUBLIC_URL = "https://hum.example.test";
const secretKey = Buffer.alloc(32, 12);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** 07:00 on a Monday in Berlin, half an hour before the daily run. */
const MONDAY = Date.parse("2027-01-04T06:00:00Z");
const FIRST_RUN = "2027-01-04T06:30:00.000Z";
const SECOND_RUN = "2027-01-05T06:30:00.000Z";

let h: SyncHarness;
const people = { owner: "", reader: "", second: "", outsider: "" };
let plants = 0;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  people.second = await h.person("Sample Second");
  people.outsider = await h.person("Sample Outsider");
});
after(() => h?.close());

function ok<T extends object>(result: T | ReportRefusal): T {
  assert.ok(!("error" in result), JSON.stringify(result));
  return result as T;
}

const job = (code: string): BacklogOrder => ({
  id: randomUUID(),
  code,
  title: `Sample ${code}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [],
  assigned: [],
});

/** A site with mail, one shared report, and doubles for its data, AI and SMTP. */
async function plant() {
  const site = (
    await h.createSite(`Sample Plant ${++plants}`, [
      people.owner,
      people.reader,
      people.second,
    ])
  ).id;
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: async () => null,
  }).save(h.admin, site, {
    host: "smtp.example.test",
    port: 587,
    security: "starttls",
    from_name: "Sample Maintenance",
    from_address: "maintenance@example.test",
  });
  assert.ok("status" in saved);
  const builder = createReportBuilderService({ pool: h.appPool });
  const report = randomUUID();
  const name = `Backlog ${report}`;
  ok(
    await builder.save(people.owner, site, report, {
      name,
      revision: 0,
      definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
    }),
  );
  for (const person of [people.reader, people.second])
    ok(await builder.grant(people.owner, site, report, person, "viewer"));

  const state = {
    clock: MONDAY,
    /** The jobs each person may see. */
    jobs: new Map<string, BacklogOrder[]>(),
    asked: 0,
    whileWriting: async () => {},
    beforeClaim: async () => {},
    afterMaySend: async () => {},
    failure: null as MailAttemptFailure | null,
  };
  const schedules = createReportSchedules({
    pool: h.appPool,
    live: async (person, _site, { charts }) =>
      charts.map((chart) => {
        assert.ok(isReportBacklogChart(chart));
        return reportBacklogResult(chart, {
          state: "available",
          site_id: site,
          as_of: new Date().toISOString(),
          definition: "Backlog",
          orders: state.jobs.get(person) ?? [],
          limits: { count: null, hours: null },
        });
      }),
    mail: { secretKey, publicUrl: PUBLIC_URL },
    summarise: async ({ results }) => {
      state.asked += 1;
      const codes = results.flatMap((result) =>
        result.source === "backlog"
          ? result.backlog.orders.map((order) => order.code)
          : [],
      );
      await state.whileWriting();
      return `Open jobs: ${codes.sort().join(", ")}.`;
    },
    now: () => state.clock,
  });
  const link = reportLink(PUBLIC_URL, site, report);
  const sent: Parameters<MailSmtpSender>[0][] = [];
  const dispatcher = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: async (due, db, at) => {
      const allowed = await mayEmail(due, db, at);
      if (allowed && due.record_id === id) await state.afterMaySend();
      return allowed;
    },
    compose: async (due) => {
      const finish = await schedules.compose(due);
      if (due.record_id === id) await state.beforeClaim();
      return finish;
    },
    send: async (message) => {
      if (!message.text.includes(link)) return null;
      sent.push(message);
      return state.failure;
    },
  });
  const at = [people.owner, site, report] as const;
  const settings: ReportScheduleSettings = {
    cadence: { kind: "daily" },
    time: "07:30",
    recipient_ids: [people.reader],
    ai_summary: false,
  };
  const id = randomUUID();
  return {
    at,
    id,
    site,
    report,
    name,
    link,
    state,
    schedules,
    builder,
    sent,
    settings,
    create: async (over: Partial<ReportScheduleSettings> = {}) =>
      ok(
        await schedules.save(...at, id, { ...settings, ...over, revision: 0 }),
      ),
    current: async () => {
      const { schedules: all } = ok(await schedules.list(...at));
      const found = all.find((each) => each.id === id);
      assert.ok(found);
      return found;
    },
    dispatch: async () => {
      for (let pass = 0; pass < 3; pass += 1) await dispatcher.dispatch();
    },
    log: async () => ok(await schedules.deliveries(...at, id)),
    setRoles: async (person: string, roles: string[]) => {
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, person],
      );
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
      );
    },
  };
}

it("previews the next run and each summary from data both people see, and saves nothing", async () => {
  const p = await plant();
  const [shared, hidden] = [job("WO-1"), job("WO-2")];
  p.state.jobs.set(people.owner, [shared]);
  p.state.jobs.set(people.reader, [shared, hidden]);
  p.state.jobs.set(people.second, [shared]);
  const preview = ok(
    await p.schedules.preview(...p.at, {
      ...p.settings,
      ai_summary: true,
      recipient_ids: [people.reader, people.second, people.outsider],
    }),
  );
  assert.deepEqual(parseReportSchedulePreview(preview), preview);
  const summary = "Open jobs: WO-1.";
  assert.deepEqual(preview, {
    next_run_at: FIRST_RUN,
    time_zone: "Europe/Berlin",
    mail_ready: true,
    recipients: [
      {
        person_id: people.reader,
        name: "Sample Reader",
        state: "ready",
        summary,
      },
      {
        person_id: people.second,
        name: "Sample Second",
        state: "ready",
        summary,
      },
      {
        person_id: people.outsider,
        name: null,
        state: "no_access",
        summary: null,
      },
    ],
  });
  assert.equal(p.state.asked, 1);
  assert.deepEqual(ok(await p.schedules.list(...p.at)).schedules, []);
  p.state.clock = MONDAY + DAY;
  await p.schedules.sweep();
  await p.dispatch();
  assert.equal(p.sent.length, 0);
});

it("sends each person one live link a run, however often it is swept", async () => {
  const p = await plant();
  const made = await p.create({
    recipient_ids: [people.reader, people.second],
  });
  assert.equal(made.next_run_at, FIRST_RUN);
  await p.schedules.sweep();
  assert.deepEqual((await p.log()).waiting, []);

  p.state.clock = MONDAY + 31 * MINUTE;
  await Promise.all([p.schedules.sweep(), p.schedules.sweep()]);
  await p.schedules.sweep();
  assert.equal((await p.log()).waiting.length, 2);
  await p.dispatch();
  assert.deepEqual(p.sent.map((message) => message.recipient).sort(), [
    "sample.reader@example.test",
    "sample.second@example.test",
  ]);
  for (const { subject, text, html } of p.sent) {
    assert.equal(subject, `Scheduled report: ${p.name}`);
    assert.match(text, /Sample Owner sends you this report on a schedule\./);
    assert.doesNotMatch(text, /AI summary/);
    assert.equal(html, undefined);
  }
  assert.equal(p.state.asked, 0);
  const log = await p.log();
  assert.deepEqual(parseReportDeliveries(log), log);
  assert.deepEqual(
    log.delivered.map((each) => each.run_at),
    [FIRST_RUN, FIRST_RUN],
  );
  assert.equal((await p.current()).next_run_at, SECOND_RUN);

  p.state.clock = MONDAY + 4 * DAY;
  await p.schedules.sweep();
  await p.dispatch();
  assert.equal(p.sent.length, 4, "days missed together run once");
});

it("writes the summary afresh for each recipient when it sends", async () => {
  const p = await plant();
  const [first, later, readerOnly] = [job("WO-1"), job("WO-2"), job("WO-3")];
  p.state.jobs.set(people.owner, [first]);
  p.state.jobs.set(people.reader, [first]);
  await p.create({ ai_summary: true });
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  p.state.jobs.set(people.owner, [first, later]);
  p.state.jobs.set(people.reader, [first, later, readerOnly]);
  await p.dispatch();
  assert.equal(p.sent.length, 1);
  assert.match(
    p.sent[0]?.text ?? "",
    /AI summary\nOpen jobs: WO-1, WO-2\.\nAI wrote this/,
  );
});

it("sends the link without a summary whose data changed while it was written", async () => {
  const p = await plant();
  const shared = job("WO-1");
  p.state.jobs.set(people.owner, [shared]);
  p.state.jobs.set(people.reader, [shared]);
  await p.create({ ai_summary: true });
  p.state.whileWriting = async () => {
    p.state.jobs.set(people.reader, []);
  };
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.dispatch();
  assert.equal(p.sent.length, 1);
  assert.doesNotMatch(p.sent[0]?.text ?? "", /AI summary|WO-1/);
});

type Plant = Awaited<ReturnType<typeof plant>>;

const turnAiOff = (p: Plant) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_ai_setting", { site_id: p.site, mode: "off" }),
  );

const lostBeforeClaim: {
  why: string;
  given?: (p: Plant) => Promise<unknown>;
  change: (p: Plant) => Promise<unknown>;
}[] = [
  { why: "AI is turned off", change: turnAiOff },
  {
    why: "the recipient loses labour cost",
    given: (p) => p.setRoles(people.reader, ["Manager"]),
    change: (p) => p.setRoles(people.reader, ["Viewer"]),
  },
  {
    why: "the sender loses labour cost",
    given: (p) => p.setRoles(people.owner, ["Manager"]),
    change: (p) => p.setRoles(people.owner, ["Viewer"]),
  },
  {
    why: "the site closes labour cost",
    given: (p) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          `INSERT INTO site_labour_setting (site_id, categories, labour_cost_open)
           VALUES ($1, hum_default_time_categories(), true)`,
          [p.site],
        ),
      ),
    change: (p) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          "UPDATE site_labour_setting SET labour_cost_open = false WHERE site_id = $1",
          [p.site],
        ),
      ),
  },
  {
    why: "the schedule stops asking for one",
    change: async (p) => {
      const { revision } = await p.current();
      ok(await p.schedules.save(...p.at, p.id, { ...p.settings, revision }));
    },
  },
  {
    why: "the schedule moves to another time",
    change: async (p) => {
      const { revision } = await p.current();
      ok(
        await p.schedules.save(...p.at, p.id, {
          ...p.settings,
          ai_summary: true,
          time: "09:00",
          revision,
        }),
      );
    },
  },
];

for (const { why, given, change } of lostBeforeClaim)
  it(`sends only the live link when ${why} between writing and claiming`, async () => {
    const p = await plant();
    const shared = job("WO-1");
    p.state.jobs.set(people.owner, [shared]);
    p.state.jobs.set(people.reader, [shared]);
    await given?.(p);
    await p.create({ ai_summary: true });
    p.state.clock = MONDAY + 31 * MINUTE;
    await p.schedules.sweep();
    let changed = 0;
    p.state.beforeClaim = async () => {
      changed += 1;
      await change(p);
    };
    await p.dispatch();
    assert.equal(changed, 1);
    assert.equal(p.state.asked, 1, "the summary was written first");
    assert.equal(p.sent.length, 1);
    assert.ok(p.sent[0]?.text.includes(p.link));
    assert.doesNotMatch(p.sent[0]?.text ?? "", /AI summary|WO-1/);
  });

it("keeps the summary when nothing it rests on changes before the claim", async () => {
  const p = await plant();
  const shared = job("WO-1");
  p.state.jobs.set(people.owner, [shared]);
  p.state.jobs.set(people.reader, [shared]);
  await p.create({ ai_summary: true });
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  p.state.beforeClaim = async () => {
    ok(await p.builder.revoke(...p.at, people.second));
    p.state.clock += DAY;
    await p.schedules.sweep();
    p.state.beforeClaim = async () => {};
  };
  await p.dispatch();
  assert.equal(p.sent.length, 2);
  for (const { text } of p.sent)
    assert.match(text, /AI summary\nOpen jobs: WO-1\.\n/);
});

it("sends nothing when the recipient is revoked between writing and claiming", async () => {
  const p = await plant();
  const shared = job("WO-1");
  p.state.jobs.set(people.owner, [shared]);
  p.state.jobs.set(people.reader, [shared]);
  await p.create({ ai_summary: true });
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  p.state.beforeClaim = async () => {
    ok(await p.builder.revoke(...p.at, people.reader));
  };
  await p.dispatch();
  assert.equal(p.state.asked, 1);
  assert.equal(p.sent.length, 0);
});

const idOf = async (sql: string, values: string[]) => {
  const { rows } = await h.pool.query<{ id: string }>(sql, values);
  assert.ok(rows[0]);
  return rows[0].id;
};

const changeSchedule = (p: Plant, fields: Record<string, unknown>) =>
  withActor(h.appPool, people.owner, (tx) =>
    updateRecord(tx, "report_schedule", p.id, fields),
  );

let movers = 0;
const lostAfterMaySend: {
  why: string;
  change: (p: Plant, recipient: string) => Promise<unknown>;
}[] = [
  {
    why: "the recipient loses the site",
    change: (p, recipient) => p.setRoles(recipient, ["Requester"]),
  },
  {
    why: "the recipient loses the report",
    change: async (p, recipient) => {
      const grant = await idOf(
        `SELECT id FROM report_grant
         WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
        [p.report, recipient],
      );
      await withActor(h.appPool, people.owner, (tx) =>
        removeRecord(tx, "report_grant", grant),
      );
    },
  },
  {
    why: "the recipient signs in with another address",
    change: async (_p, recipient) => {
      const login = await idOf("SELECT id FROM login WHERE person_id = $1", [
        recipient,
      ]);
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "login", login, {
          email: `sample.moved.${movers}@example.test`,
        }),
      );
    },
  },
  {
    why: "the sender loses the site",
    change: (p) => p.setRoles(people.owner, ["Requester"]),
  },
  {
    why: "the schedule is paused",
    change: (p) => changeSchedule(p, { paused: "person", next_run_at: null }),
  },
  {
    why: "the schedule drops the recipient",
    change: (p) => changeSchedule(p, { recipient_ids: [people.second] }),
  },
];

for (const { why, change } of lostAfterMaySend)
  for (const ai_summary of [false, true])
    it(`sends nothing when ${why} after the send was allowed, ${ai_summary ? "with" : "without"} a summary`, async () => {
      const p = await plant();
      const recipient = await h.person(`Sample Mover ${++movers}`);
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: p.site,
          person_id: recipient,
          roles: ["Viewer"],
        }),
      );
      ok(await p.builder.grant(...p.at, recipient, "viewer"));
      const shared = job("WO-1");
      p.state.jobs.set(people.owner, [shared]);
      p.state.jobs.set(recipient, [shared]);
      await p.create({ ai_summary, recipient_ids: [recipient] });
      p.state.clock = MONDAY + 31 * MINUTE;
      await p.schedules.sweep();
      let allowed = 0;
      p.state.afterMaySend = async () => {
        allowed += 1;
        await change(p, recipient);
      };
      await p.dispatch();
      assert.equal(allowed, 1);
      assert.equal(p.state.asked, ai_summary ? 1 : 0);
      assert.equal(p.sent.length, 0);
      const { rows } = await h.pool.query(
        `SELECT m.attempt_count, q.next_attempt_at, q.payload_ciphertext
         FROM report_delivery d JOIN mail_delivery m ON m.id = d.id
         JOIN mail_queue q ON q.delivery_id = d.id WHERE d.schedule_id = $1`,
        [p.id],
      );
      assert.deepEqual(rows, [
        { attempt_count: 0, next_attempt_at: null, payload_ciphertext: null },
      ]);
    });

it("sends only the live link when AI is turned off after the send was allowed", async () => {
  const p = await plant();
  const shared = job("WO-1");
  p.state.jobs.set(people.owner, [shared]);
  p.state.jobs.set(people.reader, [shared]);
  await p.create({ ai_summary: true });
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  p.state.afterMaySend = async () => {
    await turnAiOff(p);
  };
  await p.dispatch();
  assert.equal(p.state.asked, 1);
  assert.equal(p.sent.length, 1);
  assert.ok(p.sent[0]?.text.includes(p.link));
  assert.doesNotMatch(p.sent[0]?.text ?? "", /AI summary|WO-1/);
});

async function previewDuring(change: (p: Plant) => Promise<unknown>) {
  const p = await plant();
  const [first, second] = [job("WO-1"), job("WO-2")];
  p.state.jobs.set(people.owner, [first, second]);
  p.state.jobs.set(people.reader, [first]);
  p.state.jobs.set(people.second, [first, second]);
  p.state.whileWriting = async () => {
    if (p.state.asked === 2) await change(p);
  };
  const preview = await p.schedules.preview(...p.at, {
    ...p.settings,
    ai_summary: true,
    recipient_ids: [people.reader, people.second],
  });
  assert.equal(p.state.asked, 2);
  return preview;
}

it("previews no name or summary for a person revoked while another's was written", async () => {
  const preview = ok(
    await previewDuring((p) => p.builder.revoke(...p.at, people.reader)),
  );
  assert.deepEqual(preview.recipients, [
    {
      person_id: people.reader,
      name: null,
      state: "no_access",
      summary: null,
    },
    {
      person_id: people.second,
      name: "Sample Second",
      state: "ready",
      summary: "Open jobs: WO-1, WO-2.",
    },
  ]);
});

it("refuses a preview whose owner loses the site while a summary is written", async () => {
  const preview = await previewDuring((p) =>
    p.setRoles(people.owner, ["Requester"]),
  );
  assert.deepEqual(preview, { error: "not_found" });
});

it("previews no summary once AI is turned off while one is written", async () => {
  const preview = ok(await previewDuring(turnAiOff));
  assert.deepEqual(
    preview.recipients.map(({ name, state, summary }) => [
      name,
      state,
      summary,
    ]),
    [
      ["Sample Reader", "ready", null],
      ["Sample Second", "ready", null],
    ],
  );
});

it("skips a person revoked before the run, or between the run and the send", async () => {
  const p = await plant();
  await p.create({ recipient_ids: [people.reader, people.second] });
  ok(await p.builder.revoke(...p.at, people.second));
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  ok(await p.builder.revoke(...p.at, people.reader));
  await p.dispatch();
  assert.equal(p.sent.length, 0);
  const { skipped, ...others } = await p.log();
  assert.deepEqual(
    skipped.map(({ person_id, skipped: why }) => [person_id, why]),
    [
      [people.reader, null],
      [people.second, "no_access"],
    ],
  );
  assert.deepEqual(others, { delivered: [], failed: [], waiting: [] });
  assert.deepEqual(await p.builder.open(people.reader, p.site, p.report), {
    error: "not_found",
  });
});

it("follows site-wide sharing and a block, up to the send", async () => {
  const p = await plant();
  const sharing = createReportSharingService({ pool: h.appPool });
  ok(await p.builder.revoke(...p.at, people.reader));
  ok(
    await sharing.setAudience(...p.at, {
      audience: { kind: "site" },
      access: "viewer",
    }),
  );
  await p.create({ recipient_ids: [people.reader, people.second] });
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  assert.equal((await p.log()).waiting.length, 2);
  ok(await sharing.block(...p.at, people.second));
  await p.dispatch();
  assert.deepEqual(
    p.sent.map((message) => message.recipient),
    ["sample.reader@example.test"],
  );

  p.state.clock += DAY;
  await p.schedules.sweep();
  const { skipped } = await p.log();
  assert.deepEqual(
    skipped.map(({ person_id, skipped: why }) => [person_id, why]),
    [
      [people.second, "no_access"],
      [people.second, null],
    ],
  );
});

it("rechecks a recipient's site access at the send", async () => {
  const p = await plant();
  await p.create();
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.setRoles(people.reader, ["Requester"]);
  await p.dispatch();
  assert.equal(p.sent.length, 0);
});

it("keeps failures apart from what was delivered, and retries one on its own row", async () => {
  const p = await plant();
  await p.create();
  p.state.failure = { reason: "connect", mayHaveLeft: false };
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.dispatch();
  const { failed, delivered } = await p.log();
  assert.deepEqual(delivered, []);
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.retryable, true);
  const delivery = failed[0]?.id ?? "";

  p.state.failure = null;
  ok(await p.schedules.retry(...p.at, p.id, delivery));
  await p.dispatch();
  const after = await p.log();
  assert.deepEqual(after.failed, []);
  assert.deepEqual(
    after.delivered.map((each) => each.id),
    [delivery],
  );
  assert.equal(p.sent.length, 2);
  assert.deepEqual(await p.schedules.retry(...p.at, p.id, delivery), {
    error: "not_retryable",
  });
  const trail = await readAuditTrail(h.pool, "report_delivery", delivery);
  assert.deepEqual(
    trail.map((entry) => [entry.action, entry.created_by]),
    [
      ["create", "system:reports"],
      ["update", people.owner],
    ],
  );
});

it("never sends again an email that may have arrived", async () => {
  const p = await plant();
  await p.create();
  p.state.failure = { reason: "timeout", mayHaveLeft: true };
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.dispatch();
  const [failed] = (await p.log()).failed;
  assert.equal(failed?.retryable, false);
  assert.deepEqual(await p.schedules.retry(...p.at, p.id, failed?.id ?? ""), {
    error: "not_retryable",
  });
  await h.pool.query(
    "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
    [failed?.id],
  );
  await p.dispatch();
  assert.equal(p.sent.length, 1);
});

it("edits, pauses and resumes, and audits each change", async () => {
  const p = await plant();
  const made = await p.create();
  assert.deepEqual(parseReportSchedule(made), made);
  assert.deepEqual(await p.create(), made, "a repeated save changes nothing");
  const save = (revision: number, over: Partial<ReportScheduleSettings>) =>
    p.schedules.save(...p.at, p.id, { ...p.settings, ...over, revision });
  assert.deepEqual(await save(0, { time: "08:00" }), { error: "changed" });
  assert.deepEqual(await save(1, { recipient_ids: [people.outsider] }), {
    error: "person_not_here",
  });
  const weekly = { cadence: { kind: "weekly", weekday: 3 } } as const;
  const edited = ok(await save(1, weekly));
  assert.equal(edited.next_run_at, "2027-01-06T06:30:00.000Z");

  p.state.clock = Date.parse("2027-01-06T06:31:00Z");
  await p.schedules.sweep();
  const paused = ok(await p.schedules.pause(...p.at, p.id));
  assert.deepEqual([paused.paused, paused.next_run_at], ["person", null]);
  await p.dispatch();
  assert.equal(p.sent.length, 0, "a pause stops mail already waiting");
  const kept = ok(await save(paused.revision, { ...weekly, time: "09:00" }));
  assert.equal(kept.paused, "person");
  p.state.clock += 30 * DAY;
  await p.schedules.sweep();
  assert.equal((await p.log()).waiting.length, 0);

  const resumed = ok(await p.schedules.resume(...p.at, p.id));
  assert.equal(resumed.paused, null);
  assert.ok(Date.parse(resumed.next_run_at ?? "") > p.state.clock);
  const trail = await readAuditTrail(h.pool, "report_schedule", p.id);
  assert.equal(trail[0]?.action, "create");
  assert.deepEqual(
    new Set(trail.map((entry) => entry.created_by)),
    new Set([people.owner, "system:reports"]),
  );
});

it("pauses for the trash, keeps its settings and waits for its owner to resume", async () => {
  const p = await plant();
  const made = await p.create();
  await withActor(h.appPool, people.owner, (tx) =>
    removeRecord(tx, "report", p.report),
  );
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  assert.deepEqual(await p.schedules.resume(...p.at, p.id), {
    error: "not_found",
  });
  await withActor(h.appPool, people.owner, (tx) =>
    restoreRecord(tx, "report", p.report),
  );
  await p.schedules.sweep();
  await p.dispatch();
  assert.equal(p.sent.length, 0);
  const paused = await p.current();
  assert.deepEqual(paused, {
    ...made,
    revision: paused.revision,
    next_run_at: null,
    paused: "report_deleted",
  });
  await assert.rejects(
    withActor(h.appPool, "system:reports", (tx) =>
      updateRecord(tx, "report_schedule", p.id, {
        paused: null,
        next_run_at: new Date(p.state.clock),
      }),
    ),
    /report_not_owner/,
  );
  const resumed = ok(await p.schedules.resume(...p.at, p.id));
  assert.equal(resumed.next_run_at, SECOND_RUN);
});

it("shows schedules before a deletion, then pauses or cancels each and keeps its history", async () => {
  const p = await plant();
  await p.create();
  const other = randomUUID();
  const weekly = {
    ...p.settings,
    cadence: { kind: "weekly", weekday: 1 },
    revision: 0,
  } as const;
  ok(await p.schedules.save(...p.at, other, weekly));
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();

  const trash = createReportTrash({ pool: h.appPool });
  const { revision, dependents } = ok(await trash.preview(...p.at));
  const actions = ["leave", "remove"];
  assert.deepEqual(dependents, [
    { kind: "schedule", id: p.id, name: "Every day at 07:30", actions },
    { kind: "schedule", id: other, name: "Every Monday at 07:30", actions },
  ]);
  assert.deepEqual(await trash.trash(...p.at, { revision, choices: [] }), {
    error: "changed",
  });
  ok(
    await trash.trash(...p.at, {
      revision,
      choices: [
        { kind: "schedule", id: p.id, action: "leave" },
        { kind: "schedule", id: other, action: "remove" },
      ],
    }),
  );
  await p.dispatch();
  assert.equal(p.sent.length, 0);

  ok(await trash.restore(...p.at));
  const { schedules } = ok(await p.schedules.list(...p.at));
  assert.deepEqual(
    schedules.map(({ id, paused }) => [id, paused]),
    [[p.id, "report_deleted"]],
  );
  assert.deepEqual(await p.schedules.resume(...p.at, other), {
    error: "not_found",
  });
  assert.deepEqual(await p.schedules.save(...p.at, other, weekly), {
    error: "not_found",
  });
  const kept = await h.pool.query<{ id: string }>(
    "SELECT id FROM report_delivery WHERE schedule_id = $1",
    [other],
  );
  assert.equal(kept.rows.length, 1);
  const trail = await readAuditTrail(
    h.pool,
    "report_delivery",
    kept.rows[0]?.id ?? "",
  );
  const audited = JSON.stringify(trail);
  for (const secret of [p.link, p.name, "@example.test"])
    assert.ok(!audited.includes(secret), secret);
});

it("pauses when its owner loses the site, even if they get it back at once", async () => {
  const p = await plant();
  await p.create();
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.setRoles(people.owner, ["Requester"]);
  await p.setRoles(people.owner, ["Viewer"]);
  await p.dispatch();
  assert.equal(p.sent.length, 0);
  assert.equal((await p.current()).paused, "owner_lost");
});

it("keeps settings through a transfer until the new owner resumes", async () => {
  const p = await plant();
  const made = await p.create();
  p.state.clock = MONDAY + 31 * MINUTE;
  await p.schedules.sweep();
  await p.setRoles(people.owner, ["Requester"]);
  ok(
    await createReportOwnershipService({ pool: h.appPool }).transfer(
      h.admin,
      p.site,
      p.report,
      people.second,
    ),
  );
  await p.dispatch();
  assert.equal(p.sent.length, 0);
  assert.deepEqual(await p.schedules.resume(...p.at, p.id), {
    error: "not_found",
  });
  const theirs = [people.second, p.site, p.report] as const;
  const { schedules } = ok(await p.schedules.list(...theirs));
  assert.deepEqual(schedules, [
    {
      ...made,
      revision: schedules[0]?.revision,
      next_run_at: null,
      paused: "owner_lost",
    },
  ]);
  ok(await p.schedules.resume(...theirs, p.id));
  p.state.clock += DAY;
  await p.schedules.sweep();
  await p.dispatch();
  assert.match(p.sent[0]?.text ?? "", /^Sample Second sends you/m);
});

it("answers only the report's owner, over the API", async () => {
  const p = await plant();
  await p.create();
  const call = async (
    person: string,
    method: string,
    rest = "",
    body?: unknown,
  ) => {
    const { token } = await h.signIn(person);
    const res = await h.app.request(
      `/api/sites/${p.site}/reports/${p.report}/schedules${rest}`,
      {
        method,
        headers: { ...h.bearer(token), "content-type": "application/json" },
        ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
      },
    );
    return { status: res.status, body: await res.json() };
  };
  const listed = await call(people.owner, "GET");
  assert.deepEqual(parseReportSchedules(listed.body), [await p.current()]);
  const save = { ...p.settings, revision: 1 };
  for (const [method, rest, body] of [
    ["GET", "", null],
    ["POST", "/preview", p.settings],
    ["PUT", `/${p.id}`, save],
    ["POST", `/${p.id}/pause`, null],
    ["POST", `/${p.id}/resume`, null],
    ["GET", `/${p.id}/deliveries`, null],
    ["POST", `/${p.id}/deliveries/${randomUUID()}/retry`, null],
  ] as const) {
    const reader = await call(people.reader, method, rest, body);
    assert.deepEqual(reader, {
      status: 403,
      body: { error: "access_refused" },
    });
    const outsider = await call(people.outsider, method, rest, body);
    assert.deepEqual(outsider, { status: 404, body: { error: "not_found" } });
  }
  assert.deepEqual(
    await call(people.owner, "PUT", `/${p.id}`, { ...save, time: "7am" }),
    { status: 400, body: { error: "bad_request", field: "time" } },
  );
});

it("schedules nothing when a person runs a report themselves", async () => {
  const p = await plant();
  const { token } = await h.signIn(people.reader);
  const started = await h.app.request(`/api/sites/${p.site}/report-runs`, {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify({
      id: randomUUID(),
      source: { kind: "report", report_id: p.report, view_id: null },
    }),
  });
  assert.equal(started.status, 202);
  p.state.clock = MONDAY + 2 * DAY;
  await p.schedules.sweep();
  await p.dispatch();
  assert.equal(p.sent.length, 0);
  assert.deepEqual(ok(await p.schedules.list(...p.at)).schedules, []);
});
