import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  dayIn,
  newReportChart,
  parseHandoverDraft,
  parseReportDeliveries,
  parseReportExport,
  parseReportRun,
  parseReportSchedules,
  parseReportSnapshot,
  parseReportSnapshots,
  projectReportChart,
  type ReportChart,
  type ReportResult,
  type Role,
  reportLink,
} from "@hum/session";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import type {
  DeliveryLogPage,
  EmailDeliveryEntry,
} from "../src/delivery-log.ts";
import { createLabourService } from "../src/labour.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { createReportHandovers } from "../src/report-handover.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import type { MailSmtpSender } from "../src/smtp-test.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const PUBLIC_URL = "https://hum.example.test";
const HOUR = 3_600_000;
const START = Date.parse("2027-01-04T00:00:00Z");
const OWNER = "sample.owner@example.test";
const READER = "sample.reader@example.test";
const SECOND = "sample.second@example.test";
const secretKey = Buffer.alloc(32, 13);
const zone = noonZone();

type Message = Parameters<MailSmtpSender>[0];

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let schedules: ReturnType<typeof createReportSchedules>;
let dispatcher: ReturnType<typeof createMailDispatcher>;
const people = { owner: "", reader: "", second: "" };
const tokens = new Map<string, string>();
/** Every attempt the mail double saw, and the addresses it can't reach. */
const attempts: Message[] = [];
const unreachable = new Set<string>();
let clock = START;
let aiOn = true;
let plants = 0;

/** Cites a handover's first figure, and answers a summary with its first total. */
const gateway: AiGateway = {
  ready: async () => aiOn,
  send: async (_site, _feature, input) => {
    if (!aiOn) return { sent: false, reason: "site_off" };
    const figures = (input.sources as string[])
      .map((source): { kind?: string; total?: { value: number | null } } =>
        JSON.parse(source),
      )
      .find(({ kind }) => kind === "figures");
    const body = figures
      ? { answer: `Total ${figures.total?.value}.` }
      : { figures: ["f1"] };
    return { sent: true, status: 200, body };
  },
};

before(async () => {
  h = await startSyncHarness();
  people.owner = await person("Sample Owner");
  people.reader = await person("Sample Reader");
  people.second = await person("Sample Second");
  tokens.set(h.admin, (await h.signIn(h.admin)).token);
  const all = services(h.appPool);
  schedules = createReportSchedules({
    pool: h.appPool,
    live: all.reportRuns.live,
    mail: { secretKey, publicUrl: PUBLIC_URL },
    summarise: createReportSummariser(gateway),
    now: () => clock,
  });
  dispatcher = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: mayEmail,
    compose: schedules.compose,
    send: async (message) => {
      attempts.push(message);
      return unreachable.has(message.recipient)
        ? { reason: "connect", mayHaveLeft: false }
        : null;
    },
  });
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      reportHandovers: createReportHandovers({
        pool: h.appPool,
        runs: all.reportRuns,
        gateway,
      }),
      reportSchedules: schedules,
    },
  });
});
after(() => h?.close());

async function person(name: string): Promise<string> {
  const id = await h.person(name);
  tokens.set(id, (await h.signIn(id)).token);
  return id;
}

const request = async (
  who: string,
  method: string,
  path: string,
  body: object = {},
): Promise<Response> =>
  app.request(path, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      "content-type": "application/json",
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
async function ok(res: Response, status = 200): Promise<unknown> {
  assert.equal(res.status, status, await res.clone().text());
  return res.json();
}
async function refused(res: Response, status: number, error: string) {
  assert.deepEqual([res.status, await res.json()], [status, { error }]);
}

async function finished<T extends { state: string }>(
  going: string,
  read: () => Promise<T>,
): Promise<T> {
  for (let tries = 0; tries < 200; tries += 1) {
    const found = await read();
    if (found.state !== going) {
      assert.equal(found.state, "ready");
      return found;
    }
    await sleep(10);
  }
  throw new Error(`still ${going}`);
}

const totals = (results: readonly ReportResult[] | null | undefined) =>
  results?.map((result) => projectReportChart(result).total.value);

const summaryTotal = ({ text }: Message) =>
  /AI summary\nTotal (\S+)\.\n/.exec(text)?.[1] ?? null;
const summaryTotals = (messages: readonly Message[]) =>
  Object.fromEntries(
    messages.map((message) => [message.recipient, summaryTotal(message)]),
  );

/** A site with mail and one saved report, driven over the API. */
async function plant(
  members: string[],
  chart: ReportChart = newReportChart(randomUUID(), "backlog_count"),
) {
  clock = START;
  aiOn = true;
  unreachable.clear();
  const { id: site } = await h.createSite(
    `Example Bottling ${++plants}`,
    [people.owner, ...members],
    ["Supervisor"],
    zone,
  );
  const mail = await createMailSetup({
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
  assert.ok("status" in mail, JSON.stringify(mail));

  const report = randomUUID();
  const name = `Report ${report}`;
  const link = reportLink(PUBLIC_URL, site, report);
  const plan = `reports/${report}/schedules`;
  const schedule = randomUUID();
  const call = (who: string, method: string, rest: string, body?: object) =>
    request(who, method, `/api/sites/${site}/${rest}`, body);
  await ok(
    await call(people.owner, "PUT", `reports/${report}`, {
      name,
      revision: 0,
      definition: { charts: [chart] },
    }),
  );

  const run = async (who: string) => {
    const id = randomUUID();
    const source = { kind: "report", report_id: report, view_id: null };
    await ok(await call(who, "POST", "report-runs", { id, source }), 202);
    return finished("running", async () =>
      parseReportRun(await ok(await call(who, "GET", `report-runs/${id}`))),
    );
  };
  /** Makes one file from a run and answers with its path. */
  const file = async (who: string, runId: string, asked: object) => {
    const id = randomUUID();
    const path = `report-runs/${runId}/exports`;
    await ok(await call(who, "POST", path, { id, ...asked }), 202);
    await finished("preparing", async () =>
      parseReportExport(await ok(await call(who, "GET", `${path}/${id}`))),
    );
    return { id, path: `${path}/${id}/file` };
  };
  const current = async () => {
    const [found] = parseReportSchedules(
      await ok(await call(people.owner, "GET", plan)),
    );
    assert.ok(found);
    return found;
  };

  return {
    site,
    report,
    name,
    chart,
    schedule,
    call,
    run,
    file,
    current,
    share: async (who: string) =>
      ok(
        await call(people.owner, "PUT", `reports/${report}/grants/${who}`, {
          access: "viewer",
        }),
      ),
    unshare: async (who: string) =>
      ok(await call(people.owner, "DELETE", `reports/${report}/grants/${who}`)),
    /** The owner keeps a dated copy and names one reader. */
    snapshotFor: async (reader: string) => {
      const { id: run_id } = await run(people.owner);
      const path = `report-snapshots/${randomUUID()}`;
      const asked = { name: "Before the shift", run_id };
      const kept = parseReportSnapshot(
        await ok(await call(people.owner, "PUT", path, asked)),
      );
      await ok(await call(people.owner, "PUT", `${path}/readers/${reader}`));
      return { path, kept };
    },
    /** A handover with one drafted line, and its PDF. */
    handover: async (who: string) => {
      const { id: runId } = await run(who);
      const handover = randomUUID();
      const path = `report-handovers/${handover}`;
      await ok(
        await call(who, "PUT", path, {
          report_id: report,
          run: null,
          revision: 0,
          commentary: "Two people short.",
          decisions: [],
        }),
      );
      const drafted = parseHandoverDraft(
        await ok(await call(who, "POST", `${path}/summary`, { run: runId })),
      );
      assert.equal(drafted.handover?.summary.length, 1);
      const pdf = await file(who, runId, {
        format: "pdf",
        handoff: "preview",
        handover,
      });
      return { path, runId, pdf };
    },
    saveSchedule: async (
      recipient_ids: string[],
      over: { ai_summary?: boolean; revision?: number } = {},
    ) =>
      ok(
        await call(people.owner, "PUT", `${plan}/${schedule}`, {
          cadence: { kind: "daily" },
          time: "07:30",
          recipient_ids,
          ai_summary: false,
          revision: 0,
          ...over,
        }),
      ),
    /** Moves the schedule's clock to its next run and queues that run. */
    comeDue: async () => {
      clock = Date.parse((await current()).next_run_at ?? "");
      await schedules.sweep();
    },
    /** Sends what waits, and answers with this report's emails. */
    dispatch: async () => {
      const from = attempts.length;
      for (let pass = 0; pass < 3; pass += 1) await dispatcher.dispatch();
      return attempts.slice(from).filter(({ text }) => text.includes(link));
    },
    /** Who is in each part of the schedule's delivery log. */
    deliveries: async () => {
      const path = `${plan}/${schedule}/deliveries`;
      const log = parseReportDeliveries(
        await ok(await call(people.owner, "GET", path)),
      );
      return Object.fromEntries(
        Object.entries(log).map(([state, rows]) => [
          state,
          rows.map(({ person_id }) => person_id),
        ]),
      );
    },
    setRoles: async (who: string, roles: Role[]) => {
      const { rows } = await h.pool.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
        [site, who],
      );
      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
      );
    },
    addOrder: (fields: object = {}) =>
      withActor(h.appPool, h.admin, async (tx) => {
        const line = await createRecord(tx, "location", {
          site_id: site,
          name: `Line ${randomUUID()}`,
        });
        const asset = await createRecord(tx, "asset", {
          site_id: site,
          location_id: line.id,
          name: "Example Pump",
        });
        return createRecord(tx, "work_order", {
          id: randomUUID(),
          site_id: site,
          asset_id: asset.id,
          title: "Sample repair",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: "2026-12-01T00:00:00Z",
          finish_by: "2026-12-31T00:00:00Z",
          ...fields,
        });
      }),
  };
}

const auditedChanges = async (exportId: string) => {
  const { rows } = await h.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_entry
     WHERE table_name = 'report_export' AND record_id = $1`,
    [exportId],
  );
  return rows[0]?.n;
};

async function pdfText(res: Response): Promise<string> {
  assert.equal(res.status, 200, await res.clone().text());
  const pdf = await getDocument({
    data: new Uint8Array(await res.arrayBuffer()),
    verbosity: 0,
  }).promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  await pdf.loadingTask.destroy();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

it("closes the report, its snapshot, a handover's PDF and a queued link with one revocation", async () => {
  const { owner, reader } = people;
  const p = await plant([reader]);
  await p.addOrder();
  await p.share(reader);
  const snapshot = await p.snapshotFor(reader);
  const handover = await p.handover(reader);
  await p.saveSchedule([reader]);
  await p.comeDue();
  const surfaces = [
    `reports/${p.report}`,
    snapshot.path,
    handover.path,
    handover.pdf.path,
  ];
  for (const path of surfaces)
    assert.equal((await p.call(reader, "GET", path)).status, 200, path);

  await p.unshare(reader);
  const logged = await auditedChanges(handover.pdf.id);
  for (const path of surfaces)
    await refused(await p.call(reader, "GET", path), 404, "not_found");
  assert.equal(
    await auditedChanges(handover.pdf.id),
    logged,
    "a refused file isn't logged as handed over",
  );
  assert.deepEqual(await p.dispatch(), []);
  const stopped = { delivered: [], failed: [], waiting: [], skipped: [reader] };
  assert.deepEqual(await p.deliveries(), stopped);
  assert.equal((await p.call(owner, "GET", snapshot.path)).status, 200);

  await p.share(reader);
  assert.equal((await p.call(reader, "GET", snapshot.path)).status, 200);
  await refused(
    await p.call(reader, "GET", handover.pdf.path),
    409,
    "run_not_ready",
  );
  assert.deepEqual(await p.dispatch(), [], "a stopped email stays stopped");
  await p.comeDue();
  assert.deepEqual(
    (await p.dispatch()).map(({ recipient }) => recipient),
    [READER],
  );
  assert.deepEqual(await p.deliveries(), { ...stopped, delivered: [reader] });
});

it("gives a run, its CSV, a handover's PDF and the emailed summary one figure while the snapshot keeps its own", async () => {
  const { reader } = people;
  const p = await plant([reader]);
  await p.addOrder();
  await p.share(reader);
  const snapshot = await p.snapshotFor(reader);
  assert.deepEqual(totals(snapshot.kept.content?.results), [1]);

  await p.addOrder();
  const live = await p.run(reader);
  assert.deepEqual(totals(live.results), [2]);
  const csv = await p.file(reader, live.id, {
    format: "summary_csv",
    handoff: "download",
    charts: [p.chart.id],
  });
  const figures = await p.call(reader, "GET", csv.path);
  assert.equal(figures.status, 200);
  assert.match(
    await figures.text(),
    /"Backlog work orders".*"2","Work orders"/,
  );
  const { pdf } = await p.handover(reader);
  assert.match(
    await pdfText(await p.call(reader, "GET", pdf.path)),
    /Backlog: 2 work orders/,
  );
  await p.saveSchedule([reader], { ai_summary: true });
  await p.comeDue();
  assert.deepEqual(summaryTotals(await p.dispatch()), { [READER]: "2" });
  const kept = parseReportSnapshot(
    await ok(await p.call(reader, "GET", snapshot.path)),
  );
  assert.deepEqual(kept, { ...snapshot.kept, mine: false });

  aiOn = false;
  await p.comeDue();
  const [plain, ...others] = await p.dispatch();
  assert.deepEqual(others, []);
  assert.ok(plain, "the link still goes out with AI off");
  assert.doesNotMatch(plain.text, /AI summary/);
});

it("cuts each recipient's cost summary to the labour both people may see at the send", async () => {
  const { owner, reader, second } = people;
  const worker = await person("Sample Worker");
  const p = await plant(
    [reader, second, worker],
    newReportChart(randomUUID(), "cost_total"),
  );
  await noCloseOutRequired(h.pool, p.site);
  await p.setRoles(owner, ["Manager"]);
  await p.setRoles(reader, ["Manager"]);
  await p.setRoles(worker, ["Technician"]);
  const order = await p.addOrder({ status: "approved", lead_id: worker });
  const labour = createLabourService({ pool: h.appPool });
  const rated = await labour.setRate(h.admin, p.site, {
    target: { kind: "site_default" },
    rate: "50.00",
    from: dayIn(zone, new Date()),
  });
  assert.ok("rates" in rated, JSON.stringify(rated));
  const thisHour = Math.floor(Date.now() / HOUR) * HOUR;
  await ok(
    await request(worker, "POST", `/api/work-orders/${order.id}/time`, {
      kind: "manual",
      started_at: new Date(thisHour - 3 * HOUR).toISOString(),
      ended_at: new Date(thisHour - 2 * HOUR).toISOString(),
    }),
    201,
  );
  const hired = await labour.addOtherCost(worker, order.id, {
    id: randomUUID(),
    description: "Example lift hire",
    amount: "90.00",
    category_key: "equipment_hire",
    receipt_media_id: null,
  });
  assert.ok("lines" in hired, JSON.stringify(hired));
  await p.share(reader);
  await p.share(second);
  await p.saveSchedule([reader, second], { ai_summary: true });

  await p.comeDue();
  assert.deepEqual(summaryTotals(await p.dispatch()), {
    [READER]: "140",
    [SECOND]: "90",
  });

  const withoutLabour = { [READER]: "90", [SECOND]: "90" };
  await p.comeDue();
  await p.setRoles(reader, ["Supervisor"]);
  assert.deepEqual(
    summaryTotals(await p.dispatch()),
    withoutLabour,
    "the recipient lost labour cost after the run",
  );

  await p.setRoles(reader, ["Manager"]);
  await p.comeDue();
  await p.setRoles(owner, ["Supervisor"]);
  assert.deepEqual(
    summaryTotals(await p.dispatch()),
    withoutLabour,
    "the sender lost labour cost after the run",
  );
});

it("sends no retry to a revoked person, and lets only an Admin search what was sent", async () => {
  const { owner, reader, second } = people;
  const p = await plant([reader, second]);
  await p.share(reader);
  await p.share(second);
  await p.saveSchedule([reader, second]);
  unreachable.add(READER);
  await p.comeDue();
  assert.deepEqual(
    (await p.dispatch()).map(({ recipient }) => recipient).sort(),
    [READER, SECOND],
  );
  unreachable.clear();

  const path = `reports/${p.report}/schedules/${p.schedule}/deliveries`;
  const { failed } = parseReportDeliveries(
    await ok(await p.call(owner, "GET", path)),
  );
  assert.equal(failed.length, 1);
  await p.unshare(reader);
  await refused(
    await p.call(owner, "POST", `${path}/${failed[0]?.id}/retry`),
    409,
    "not_retryable",
  );
  assert.deepEqual(await p.dispatch(), []);
  assert.deepEqual(await p.deliveries(), {
    delivered: [second],
    failed: [reader],
    waiting: [],
    skipped: [],
  });

  const search = async (query: string) => {
    const res = await p.call(h.admin, "GET", `delivery-log?${query}`);
    const { entries } = (await ok(res)) as DeliveryLogPage<EmailDeliveryEntry>;
    for (const hidden of [p.name, p.report])
      assert.ok(!JSON.stringify(entries).includes(hidden), hidden);
    return entries.map(({ recipient, outcome, failure }) => [
      recipient.id,
      recipient.address,
      outcome,
      failure?.reason ?? null,
    ]);
  };
  const toReader = [reader, READER, "failed", "connect"];
  const toSecond = [second, SECOND, "delivered", null];
  assert.deepEqual(await search(`channel=email&person_id=${reader}`), [
    toReader,
  ]);
  assert.deepEqual(await search("channel=email&outcome=failed"), [toReader]);
  assert.deepEqual(await search("channel=email&outcome=delivered"), [toSecond]);
  await refused(await p.call(owner, "GET", "delivery-log"), 403, "forbidden");
});

it("stops a queued link once its recipient is dropped or signs in with another address", async () => {
  const { reader } = people;
  const mover = await person("Sample Mover");
  const p = await plant([reader, mover]);
  await p.share(reader);
  await p.share(mover);
  await p.saveSchedule([reader, mover]);
  await p.comeDue();
  assert.deepEqual((await p.deliveries()).waiting, [mover, reader]);

  const { revision } = await p.current();
  await p.saveSchedule([mover], { revision });
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM login WHERE person_id = $1",
    [mover],
  );
  const email = "sample.moved@example.test";
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "login", rows[0]?.id ?? "", { email }),
  );
  assert.deepEqual(await p.dispatch(), []);
  assert.deepEqual((await p.deliveries()).skipped, [mover, reader]);

  await p.comeDue();
  assert.deepEqual(
    (await p.dispatch()).map(({ recipient }) => recipient),
    [email],
  );
});

it("keeps a former owner's snapshot with its reader and their own work from everyone after a transfer", async () => {
  const { owner, reader, second } = people;
  const p = await plant([reader, second]);
  await p.addOrder();
  await p.share(reader);
  const snapshot = await p.snapshotFor(reader);
  const handover = await p.handover(owner);

  await p.setRoles(owner, ["Requester"]);
  await ok(
    await p.call(h.admin, "PUT", `report-transfers/${p.report}`, {
      person_id: second,
    }),
  );
  await p.setRoles(owner, ["Supervisor"]);

  const kept = parseReportSnapshot(
    await ok(await p.call(reader, "GET", snapshot.path)),
  );
  assert.deepEqual(kept, { ...snapshot.kept, mine: false });
  const mine = [snapshot.path, handover.path, handover.pdf.path];
  for (const path of [`reports/${p.report}`, ...mine])
    await refused(await p.call(owner, "GET", path), 404, "not_found");

  assert.equal(
    (await p.call(second, "GET", `reports/${p.report}`)).status,
    200,
  );
  for (const path of mine)
    await refused(await p.call(second, "GET", path), 404, "not_found");
  const listed = await p.call(second, "GET", `reports/${p.report}/snapshots`);
  assert.deepEqual(parseReportSnapshots(await ok(listed)), []);
});
